// 인라인 편집기 (SPEC-UI-001 design.md §4.3, REQ-UI-008·009, 대응표 U-32~U-34, 결정 D3·D5) + 칸 편집기 (SPEC-UI-003 design.md §6, REQ-TED-010·011).
// 머리 이름(테이블 이름, 그룹 제목): 선택한 요소의 이름을 두 번 누르면 getNameRect 사각형을 사방으로 조금 넓게 덮는 입력칸(불투명 바탕,
// focus 색 테두리)을 띄워 원래 캔버스 글자를 가린다. Enter 확정, Escape 취소, 테이블 이름의 Tab은 확정 후 첫 컬럼 이름 칸(A1).
// 컬럼 칸: 엔진의 editrequest 알림을 받아 getCellRect 사각형을 같은 규칙으로 덮는다. Tab·Shift+Tab은 확정 뒤 엔진 칸 초점을 옆 칸으로 옮긴다.
// 확정은 명령 하나이고 입력 중에는 명령이 없다. 사각형이 없으면(멀리 단계, 접힌 컬럼 등) 열지 않는다(D3).
import type { CellField } from '../editor/types.js';
import { setBeforeAutoCommit } from '../editor/ui-host.js';
import { CELL_RING_TOP, CELL_RING_WIDTH, cellRingLeft } from '../interaction/cell-ring.js';
import type { Command } from '../model/commands/types.js';
import { addColumn } from './add-column.js';
import { canvasTextEditor } from './canvas-text-editor.js';
import { addRow } from './add-row.js';
import { createFrameBatch } from './batch.js';
import { applyTheme, busOf, type CellEditorOpen } from './bus.js';
import { columnTools, type CanvasBox } from './column-tools.js';
import { connectHandles } from './connect-handle.js';
import { el, isComposingKey, uniqueDomId } from './dom.js';
import { isDatabaseId } from '../model/data-types.js';
import { displayColumns, findElement, readModel } from './model.js';
import { stylePopover } from './style-popover.js';
import { typeList, type TypeList } from './type-list.js';
import type { UiPartFactory } from './types.js';

/** 두 번 누른 점이 이름 사각형 안인지 볼 때의 여유(CSS px) */
const HIT_SLOP = 3;
/** 입력칸 테두리 두께(CSS px). style.ts의 inlineEditor 입력칸 규칙(border:1px)과 같아야 한다 */
const BORDER = 1;
/** 이름 사각형 밖으로 넓히는 여유: 사각형 높이의 비율과 최소값(CSS px) */
const PAD_RATIO = 0.2;
const MIN_PAD = 2;
/** 칸 순서(그림의 칸 순서, render/notation.config.ts columnOrder에서 uq를 뺀 것). 엔진의 이동 칸 목록과 같은 차례다 */
const FIELDS: readonly CellField[] = [
  'key',
  'name',
  'physical',
  'type',
  'nn',
  'default',
  'comment',
];

/** 글자가 길어지면 늘어나는 너비(줄지는 않는다). scrollWidth는 테두리를 빼므로 더한다 */
const grownWidth = (input: HTMLInputElement, min: number): number =>
  Math.max(
    min,
    input.scrollWidth
      ? input.scrollWidth + (Number.parseFloat(input.style.borderWidth) || BORDER) * 2
      : 0,
  );

interface Session {
  readonly id: string;
  /** 컬럼 칸이면 그 칸, 머리 이름(테이블·그룹)이면 null */
  readonly cell: CellField | null;
  /** 확정 명령이 고치는 모델 속성 */
  readonly prop: string;
  readonly original: string;
  readonly input: HTMLInputElement;
  readonly options: CellEditorOpen;
  composing: boolean;
  closing: boolean;
  /** 거절 이유 요소(role=alert). 없으면 null */
  reason: HTMLElement | null;
  /** 타입 칸의 타입 목록(design.md §6.4). 다른 칸이면 null */
  list: TypeList | null;
}

// @MX:NOTE: [AUTO] 다른 부품은 bus.openInlineEditor(머리 이름)·bus.openCellEditor(컬럼 칸)로 편집기를 연다. 읽기 전용(D2)이거나 사각형이 null(D3)이면 열지 않고 false
export const createInlineEditor: UiPartFactory = (slot, editor, subscribe, context) => {
  const doc = slot.ownerDocument;
  const win = doc.defaultView as (Window & typeof globalThis) | null;
  const bus = busOf(editor);
  const part = el(doc, 'div', { 'data-erd-part': 'inlineEditor' });
  slot.appendChild(part);
  let session: Session | null = null;
  /** 칸 편집 세션이 열리거나 닫혔다: "컬럼 추가" 줄 대상이 바뀌므로 다음 프레임에 다시 놓는다(아래 프레임 묶음이 생긴 뒤 연결) */
  let sessionChanged = (): void => {};
  const hostFocus = (): HTMLElement | null => bus.canvasHost;

  /** 캔버스(그리기 면) 왼쪽 위의 겹침 층 기준 위치 */
  const canvasOffset = (): { x: number; y: number } => {
    const host = bus.canvasHost;
    const surface = host?.querySelector('canvas') ?? host;
    const layer = slot.parentElement ?? slot;
    if (!surface) return { x: 0, y: 0 };
    const a = surface.getBoundingClientRect();
    const b = layer.getBoundingClientRect();
    return { x: a.left - b.left, y: a.top - b.top };
  };

  /**
   * 인라인 편집기 자리가 그려지는가(SPEC-UI-002 DD10 "그려지지 않은 자리는 없는 자리", ui/regions.ts의 판정과 같음). 숨김 속성
   * data-erd-ui-hide="inlineEditor"나 호스트 CSS로 자리가 display:none이면 입력칸이 초점을 받지 못하므로 칸 편집기를 열지 않는다
   */
  const drawn = (): boolean => slot.checkVisibility?.() ?? slot.getClientRects().length > 0;

  /** 세션이 덮을 사각형: 머리 이름은 getNameRect, 컬럼 칸은 getCellRect */
  const rectOf = (s: Pick<Session, 'id' | 'cell'>) =>
    s.cell ? editor.getCellRect(s.id, s.cell) : editor.getNameRect(s.id);

  // @MX:NOTE: [AUTO] 입력칸은 사각형보다 사방 pad만큼 넓다(pad = max(2, round(높이 × 0.2))). 캔버스 글자의 잉크가 사각형 밖으로 나오므로
  // 같은 크기로는 원래 글자가 비쳐 보인다(사용자 결정 "넓혀서 가리기"). 테두리(BORDER) + 안쪽 여백(pad − BORDER)만큼 안으로 들어간 내용 상자가
  // 사각형과 같다. 진짜 칸은 글자가 행 안에 다 들어 있어 이 여유 없이 초점 고리 자리만 쓴다(2026-12-22). 머리 이름은 글자 크기 = 사각형 높이, 컬럼 칸은 그 칸 글자 크기(이름 12, 그 밖 11, render/table-size.ts) × 배율
  const place = (s: Pick<Session, 'id' | 'cell' | 'input'>): boolean => {
    const r = rectOf(s);
    if (!r) return false;
    const { input } = s;
    const o = canvasOffset();
    const pad = Math.max(MIN_PAD, Math.round(r.height * PAD_RATIO));
    const font = s.cell
      ? (s.cell === 'name' || s.cell === 'physical' ? 12 : 11) * editor.getViewport().zoom
      : r.height;
    // 오른쪽에 글자 반 칸 여유: 웹 글꼴로 쓴 글자가 캔버스 글자보다 조금 넓으면 글자가 왼쪽으로 밀려 첫 글자가 잘렸다(2026-11-21)
    const minWidth = r.width + pad * 2 + Math.round(font * 0.5);
    input.style.fontSize = `${font}px`;
    // 진짜 칸: 칸 초점 고리와 같은 상자(cell-ring.ts). 글자는 캔버스 글자 자리(칸 왼쪽 끝, 세로 가운데)에 그대로 있다
    const ring = s.cell !== null && !('virtual' in r && r.virtual);
    const left = ring ? cellRingLeft(s.cell as CellField) : pad;
    const top = ring ? CELL_RING_TOP : pad;
    const min = ring ? r.width + left : minWidth;
    input.style.left = `${r.x + o.x - left}px`;
    input.style.top = `${r.y + o.y - top}px`;
    if (ring) {
      input.style.borderWidth = `${CELL_RING_WIDTH}px`;
      // 글자 가운데 = 행 가운데보다 lift/2 위(입력칸 글자는 캔버스 글자보다 조금 낮게 놓인다). 위·아래 여백의 차이로 맞춘다
      const lift = 2 * Math.round(font * 0.08);
      const skew = lift - top;
      const inner = r.height + top - CELL_RING_WIDTH * 2 - Math.abs(skew);
      input.style.height = `${r.height + top}px`;
      input.style.padding = `${Math.max(0, -skew)}px 0 ${Math.max(0, skew)}px ${Math.max(0, left - CELL_RING_WIDTH)}px`;
      input.style.lineHeight = `${inner}px`;
    } else {
      input.style.height = `${r.height + pad * 2}px`;
      input.style.padding = `${pad - BORDER}px`;
      input.style.lineHeight = `${r.height}px`;
    }
    input.dataset.minWidth = String(min);
    input.style.width = `${grownWidth(input, min)}px`;
    // 거절 이유와 타입 목록은 입력칸 바로 아래에 둔다
    for (const below of [(s as Session).reason, (s as Session).list?.node]) {
      if (!below) continue;
      below.style.left = input.style.left;
      below.style.top = `${r.y + o.y + r.height + (ring ? 0 : pad)}px`;
    }
    return true;
  };

  /** 머리 이름 칸: 그린 앞 이름(이름 표시가 물리명이거나 논리명이 없으면 물리명) */
  const headerProp = (item: {
    logicalName?: string | undefined;
    physicalName: string;
  }): 'logicalName' | 'physicalName' =>
    editor.getView().names === 'physical' ||
    item.logicalName === undefined ||
    item.logicalName === ''
      ? 'physicalName'
      : 'logicalName';

  /** 칸이 고치는 모델 속성(design.md §6.2). 이름 칸은 논리·둘 다 보기에서 논리명, 물리 보기에서 물리명 */
  const cellProp = (field: CellField): string =>
    field === 'name'
      ? editor.getView().names === 'physical'
        ? 'physicalName'
        : 'logicalName'
      : field === 'physical'
        ? 'physicalName'
        : field === 'type'
          ? 'dataType'
          : field === 'default'
            ? 'defaultValue'
            : field;

  const commandOf = (s: Session, value: string): Command | null => {
    const ref = findElement(readModel(editor), s.id);
    // 그룹 제목: 빈 이름은 확정하지 않는다(그룹 이름은 꼭 있어야 하는 칸)
    if (ref?.kind === 'group') {
      return value.trim() === ''
        ? null
        : { type: 'updateGroup', groupId: ref.group.id, set: { name: value } };
    }
    if (ref?.kind === 'table') {
      const set = { [s.prop]: s.prop === 'logicalName' && value === '' ? undefined : value };
      return { type: 'updateTable', tableId: ref.table.id, set };
    }
    if (ref?.kind !== 'column') return null;
    const target = { tableId: ref.table.id, columnId: ref.column.id };
    // 이름·물리명·타입: 비면 확정하지 않는다. 기본값·설명: 비면 값 지우기
    if (s.list) {
      const patch = s.list.patch(value);
      return patch ? { type: 'updateColumn', ...target, set: patch } : null;
    }
    if (value.trim() === '' && s.cell !== 'default' && s.cell !== 'comment') return null;
    return { type: 'updateColumn', ...target, set: { [s.prop]: value === '' ? undefined : value } };
  };

  /** 거절 이유를 입력칸 아래에 보이고 aria-describedby로 잇는다(design.md §6.3) */
  const showReason = (s: Session, message: string): void => {
    if (!s.reason) {
      s.reason = el(doc, 'div', { role: 'alert', id: uniqueDomId('cell-reason') });
      part.appendChild(s.reason);
      s.input.setAttribute('aria-describedby', s.reason.id);
    }
    s.reason.textContent = message;
    place(s);
  };

  /** 확정. 명령이 거절되면 이유를 보이고 false(편집기는 열어 둔다) */
  const commit = (s: Session): boolean => {
    const value = s.input.value;
    const tx = s.options.tx;
    // 새 컬럼(SPEC-EDIT-001 design.md §5.3): 빈 이름이면 묶음 취소(컬럼이 사라지고 기록 없음)
    if (tx && value.trim() === '') {
      tx.cancel();
      return true;
    }
    // 타입 목록은 글자가 같아도 강조 항목을 바꿨을 수 있으므로 목록이 판정한다. 새 컬럼은 column_N 그대로면 이름을 쓰지 않는다
    const command = !s.list && value === s.original ? null : commandOf(s, value);
    if (command) {
      const result = (tx ?? editor).execute(command);
      if (!result.ok) {
        showReason(s, result.reason.message);
        return false;
      }
    }
    tx?.commit();
    return true;
  };

  const close = (restore: boolean): void => {
    const s = session;
    if (!s) return;
    if (s.options.tx) setBeforeAutoCommit(editor, null);
    s.closing = true;
    session = null;
    sessionChanged();
    const target = restore ? s.options.returnFocus?.() : null;
    s.input.remove();
    s.reason?.remove();
    s.list?.node.remove();
    if (target?.isConnected) target.focus();
  };

  /**
   * 새 컬럼 버리기(SPEC-EDIT-001 REQ-EDIT-015): 묶음 취소(컬럼이 사라지고 기록 없음) 뒤 표시 순서의 앞 컬럼 이름 칸에 초점,
   * 앞 컬럼이 없으면 그 테이블에 초점
   */
  const cancelFresh = (s: Session): void => {
    const ref = findElement(readModel(editor), s.id);
    const shown = ref?.kind === 'column' ? displayColumns(ref.table) : [];
    const before = shown[shown.findIndex((c) => c.id === s.id) - 1];
    s.options.tx?.cancel();
    close(true);
    if (ref?.kind !== 'column') return;
    const tableId = ref.table.id;
    editor.setFocus(
      before
        ? { kind: 'column', id: before.id, level: 'cell', tableId, field: 'name' }
        : { kind: 'table', id: tableId, level: 'table', tableId: null },
    );
  };

  /** 이 컬럼의 이동 칸(design.md §2.2): 자리가 있는 칸을 그림 순서로, 그다음 가상 칸(기본값 → 설명) */
  const movable = (id: string): CellField[] => {
    const rects = FIELDS.map((f) => [f, editor.getCellRect(id, f)] as const);
    return [
      ...rects.filter(([, r]) => r && !r.virtual).map(([f]) => f),
      ...rects.filter(([, r]) => r?.virtual).map(([f]) => f),
    ];
  };

  /** 칸 편집기의 Tab·Shift+Tab: 엔진 칸 초점을 옆 칸으로(design.md §6.3, 끝이면 그대로) */
  const moveCell = (s: Session, backwards: boolean): void => {
    const ref = findElement(readModel(editor), s.id);
    if (ref?.kind !== 'column' || !s.cell) return;
    const fields = movable(s.id);
    const next = fields[fields.indexOf(s.cell) + (backwards ? -1 : 1)];
    if (next) {
      editor.setFocus({
        kind: 'column',
        id: s.id,
        level: 'cell',
        tableId: ref.table.id,
        field: next,
      });
    }
  };

  // @MX:WARN: [AUTO] 한글 조합 처리 — 조합 중(compositionstart~end, isComposing, keyCode 229)의 Enter·Tab·Escape는 편집기 키로 쓰지 않는다
  // @MX:REASON: 조합 중 Enter를 확정으로 쓰면 마지막 글자가 빠진 이름이 명령으로 들어간다(REQ-UI-009, AC-UI-009, AC-TED-011 (10))
  const start = (
    id: string,
    cell: CellField | null,
    prop: string,
    original: string,
    options: CellEditorOpen,
    makeList?: (s: Session) => TypeList,
  ): boolean => {
    if (session?.closing) return false;
    if (session) {
      commit(session);
      close(false);
    }
    const input = el(doc, 'input', {
      type: 'text',
      'aria-label': cell ? bus.labels.cellEditor : bus.labels.inlineEditor,
      'data-element-id': id,
      'data-field': cell ?? undefined,
    });
    const s: Session = {
      id,
      cell,
      prop,
      original,
      input,
      options,
      composing: false,
      closing: false,
      reason: null,
      list: null,
    };
    // 새 컬럼은 column_N(원래 이름)을 고른 채 연다(SPEC-EDIT-001 REQ-EDIT-013)
    input.value = options.tx ? original : (options.seed ?? original);
    // 타입 목록을 먼저 만들어야 place가 입력칸과 함께 목록도 입력칸 바로 아래에 놓는다(M2 실제 앱 결함: 연 직후 겹침 층 왼쪽 위에 떴다)
    s.list = makeList?.(s) ?? null;
    if (!place(s)) return false;
    input.addEventListener('compositionstart', () => (s.composing = true));
    input.addEventListener('compositionend', () => (s.composing = false));
    input.addEventListener('input', () => {
      input.style.width = `${grownWidth(input, Number(input.dataset.minWidth ?? 0))}px`;
    });
    input.addEventListener('keydown', (event) => {
      // 자동 확정 알림 등으로 이미 닫힌 편집기의 늦은 키는 무시한다(SPEC-EDIT-001 AC-EDIT-016 (5))
      if (s.closing || session !== s) return;
      if (isComposingKey(event, s.composing) || s.list?.key(event)) return;
      const tx = s.options.tx;
      if (event.key === 'Enter') {
        event.preventDefault();
        if (!tx) {
          if (commit(s)) close(true);
          return;
        }
        // 새 컬럼 Enter(design.md §5.3): 이름과 함께 확정한 뒤 바로 아래에 다음 새 컬럼. 빈 이름이면 Escape와 같다
        if (s.input.value.trim() === '') {
          cancelFresh(s);
          return;
        }
        const ref = findElement(readModel(editor), s.id);
        if (!commit(s)) return;
        close(false);
        if (ref?.kind === 'column') {
          addAt(ref.table.id, ref.table.columns.findIndex((c) => c.id === s.id) + 1);
        }
      } else if (event.key === 'Escape') {
        event.preventDefault();
        if (tx) cancelFresh(s);
        else close(true);
      } else if (event.key === 'Tab') {
        event.preventDefault();
        if (!commit(s)) return;
        if (s.cell) {
          close(true);
          if (findElement(readModel(editor), s.id)) moveCell(s, event.shiftKey);
          return;
        }
        // 테이블 이름의 Tab: 확정 뒤 표시 순서(PK 먼저)의 첫 컬럼 이름 칸(SPEC-UI-003 개정 A1). Shift+Tab과 그룹 제목은 닫고 돌아간다
        const ref = findElement(readModel(editor), s.id);
        const first =
          ref?.kind === 'table' && !event.shiftKey ? displayColumns(ref.table)[0] : undefined;
        close(false);
        if (!first || !openCell(first.id, 'name', s.options)) {
          const target = s.options.returnFocus?.();
          if (target?.isConnected) target.focus();
        }
      }
    });
    // 초점 이탈(다른 곳을 누름 등)은 확정하고 닫되 초점은 옮기지 않는다(design.md §4.3). 거절되면 열어 둔다
    input.addEventListener('blur', () => {
      if (s.closing || session !== s) return;
      if (commit(s)) close(false);
    });
    session = s;
    sessionChanged();
    // 테마는 mountUi의 한 곳이 붙일 때와 themechange마다 적는다. 알림을 내지 않는 WebGL2 없는 에디터를 위해 열 때도 한 번 맞춘다
    applyTheme(part, editor);
    const tx = options.tx;
    if (tx) {
      // 바깥 변경이 묶음을 자동 확정하기 직전(U16): 친 이름을 같은 묶음에 넣어 확정하고 편집기를 닫는다(연속 추가 끝)
      setBeforeAutoCommit(editor, () => {
        if (session !== s) return;
        const command =
          input.value.trim() === '' || input.value === original ? null : commandOf(s, input.value);
        if (command) tx.execute(command);
        tx.commit();
        close(false);
      });
    }
    part.appendChild(input);
    if (s.list) part.appendChild(s.list.node);
    input.focus();
    if (cell && !tx) input.setSelectionRange(input.value.length, input.value.length);
    else input.select();
    // 친 글자로 연 타입 칸: 그 글자로 목록을 거른다
    if (s.list && options.seed) input.dispatchEvent(new Event('input'));
    return true;
  };

  /** 컬럼 칸 편집기(design.md §6.1). 처음 글자: seed, 없으면 그 칸 값(이름은 그린 앞 이름) */
  const openCell = (id: string, field: CellField, options: CellEditorOpen = {}): boolean => {
    if (context.readOnly || !drawn()) return false;
    const schema = readModel(editor);
    const ref = findElement(schema, id);
    if (ref?.kind !== 'column') return false;
    const { column } = ref;
    const prop = cellProp(field);
    const original =
      field === 'name'
        ? (column[headerProp(column)] ?? '')
        : String((column as unknown as Record<string, unknown>)[prop] ?? '');
    // 타입 칸: 타입 목록. DDL 줄은 대상 DB가 있고 이름 보기가 물리·둘 다일 때만(가정 A1)
    const target =
      isDatabaseId(schema.target) && editor.getView().names !== 'logical' ? schema.target : null;
    const makeList =
      field === 'type'
        ? (s: Session) =>
            typeList(s.input, column, bus.labels, target, () => {
              if (commit(s)) close(true);
            })
        : undefined;
    return start(id, field, prop, original, options, makeList);
  };

  /** 머리 이름(테이블·그룹) 편집기. 컬럼이면 이름 칸 편집기로 연다 */
  const open = (id: string, options: CellEditorOpen = {}): boolean => {
    if (context.readOnly) return false;
    const ref = findElement(readModel(editor), id);
    if (!ref || ref.kind === 'relationship' || ref.kind === 'canvasObject') return false;
    if (ref.kind === 'column') return openCell(id, 'name', options);
    if (ref.kind === 'group') return start(id, null, 'name', ref.group.name, options);
    const prop = headerProp(ref.table);
    return start(id, null, prop, ref.table[prop] ?? '', options);
  };

  // 두 번 누름: 선택이 하나이고 그 요소의 이름 사각형 안이면 연다. 닫힐 때 초점은 캔버스 호스트로 돌아간다.
  // 고른 요소가 컬럼이면 아무것도 하지 않는다 — 엔진이 같은 두 번 누름을 칸 편집 요청(editrequest)으로 내 칸 편집기가 연다(R16, 두 번 열림 방지)
  const onDoubleClick = (event: MouseEvent): void => {
    const host = bus.canvasHost;
    if (!host) return;
    const ids = editor.getSelection();
    if (ids.length !== 1) return;
    const id = ids[0] as string;
    const r = editor.getNameRect(id);
    if (!r || findElement(readModel(editor), id)?.kind === 'column') return;
    const surface = host.querySelector('canvas') ?? host;
    const box = surface.getBoundingClientRect();
    const x = event.clientX - box.left;
    const y = event.clientY - box.top;
    if (
      x < r.x - HIT_SLOP ||
      x > r.x + r.width + HIT_SLOP ||
      y < r.y - HIT_SLOP ||
      y > r.y + r.height + HIT_SLOP
    ) {
      return;
    }
    if (open(id, { returnFocus: () => host })) event.preventDefault();
  };
  bus.canvasHost?.addEventListener('dblclick', onDoubleClick);

  /** 컬럼 추가가 거절된 이유(줄 아래, role=alert). 줄이 숨거나 다음 추가가 되면 숨긴다 */
  const addReason = el(doc, 'div', { role: 'alert', 'data-erd-add-reason': true, hidden: true });

  // @MX:NOTE: [AUTO] "컬럼 추가" 줄 누름과 엔진 컬럼 추가 요청(추가 자리 Enter, Mod+Enter)의 한 흐름(design.md §6.5): 공유 함수로 addColumn 하나
  // → 새 컬럼 이름 칸에 칸 초점(setFocus) → column_N을 고른 칸 편집기(SPEC-EDIT-001: 편집 묶음 하나). 인라인 편집기 자리가 그려지지 않으면
  // 이름을 넣을 수 없으므로 아무것도 하지 않는다. 편집기를 열지 못하면 묶음을 바로 확정한다
  const addAt = (tableId: string, index?: number): void => {
    if (context.readOnly || !drawn()) return;
    const added = addColumn(editor, bus.canvasHost, tableId, index);
    if (!added) return;
    addReason.hidden = added.result.ok;
    if (!added.result.ok) {
      addReason.textContent = added.result.reason.message;
      return;
    }
    const { id } = added.column;
    editor.setFocus({ kind: 'column', id, level: 'cell', tableId, field: 'name' });
    if (!openCell(id, 'name', { tx: added.tx, returnFocus: hostFocus })) added.tx.commit();
  };
  /** 칸 편집 세션이 열린 컬럼의 테이블 ID("컬럼 추가" 줄 대상, design.md §16.2). 머리 이름 편집이나 세션 없음이면 null */
  const editingTable = (): string | null => {
    const ref = session?.cell ? findElement(readModel(editor), session.id) : null;
    return ref?.kind === 'column' ? ref.table.id : null;
  };
  const rows = context.readOnly
    ? null
    : addRow(doc, editor, bus.labels, (id) => addAt(id), editingTable);
  if (rows) part.append(rows.node, addReason);

  // @MX:NOTE: [AUTO] 가상 칸의 떠 있는 칸(design.md §6.8, DD17): 엔진 칸 초점이 자리 없는 기본값·설명 칸(getCellRect virtual)일 때만 그 사각형에
  // 보이는 단추 하나. 누르면 같은 칸 편집기를 연다 — 가상 칸으로 가는 유일한 포인터 경로다. 읽기 전용에는 가상 칸이 없으므로 만들지 않는다
  const floating = context.readOnly
    ? null
    : el(doc, 'button', {
        type: 'button',
        'data-erd-virtual-cell': true,
        'aria-label': bus.labels.virtualCell,
        hidden: true,
      });
  let floatingAt: { id: string; field: CellField } | null = null;
  if (floating) {
    floating.addEventListener('pointerdown', (event) => event.stopPropagation());
    floating.addEventListener('click', () => {
      if (floatingAt) openCell(floatingAt.id, floatingAt.field, { returnFocus: hostFocus });
    });
    part.append(floating);
  }
  const placeFloating = (node: HTMLButtonElement): void => {
    const f = editor.getFocus();
    const r = f?.level === 'cell' && f.field ? editor.getCellRect(f.id, f.field) : null;
    node.hidden = !r?.virtual;
    floatingAt = r?.virtual && f?.field ? { id: f.id, field: f.field } : null;
    if (!r || !floatingAt) return;
    const name = floatingAt.field === 'default' ? bus.labels.defaultValue : bus.labels.comment;
    node.setAttribute('aria-label', `${bus.labels.virtualCell}: ${name}`);
    // 보이는 글자: 칸 이름(보조 글자). 뒤의 자리표시 점은 style.ts의 ::after가 그린다(이 파일은 ASCII만)
    if (node.textContent !== name) {
      node.replaceChildren(el(doc, 'span', { 'data-erd-aux': true }, name));
    }
    const o = canvasOffset();
    node.style.left = `${r.x + o.x}px`;
    node.style.top = `${r.y + o.y}px`;
    node.style.width = `${r.width}px`;
    node.style.height = `${r.height}px`;
  };

  // 컬럼 옆 도구(SPEC-UI-003 design.md §16.3): 초점 컬럼 줄의 순서 손잡이와 꾸밈·삭제 막대. 읽기 전용에는 없다.
  // 꾸밈 팝업(SPEC-STYLE-001 design.md §7)도 이 부품 안이다: 막대의 "꾸밈" 단추와 엔진 편집 요청 columnStyle이 연다
  const pop = context.readOnly ? null : stylePopover(doc, editor, bus, part);
  const tools = context.readOnly ? null : columnTools(doc, editor, bus.labels, pop);
  if (tools) part.append(...tools.nodes);
  const offHandles = context.readOnly
    ? null
    : connectHandles(part, bus.canvasHost, canvasOffset, bus.labels);
  if (pop) part.append(pop.node);
  /** 편집 요청으로 연 꾸밈 팝업 자리: 기준 컬럼 줄 띠 오른쪽 끝 + 16, 줄 아래 끝 + 4(design.md §7.3) */
  const openStyle = (columnId: string): void => {
    const r = drawn() ? editor.getElementRect(columnId) : null;
    if (!pop || !r) return;
    const o = canvasOffset();
    pop.open(r.x + r.width + 16 + o.x, r.y + r.height + 4 + o.y);
  };
  /** 열려 있는 오른쪽 패널(붙박이 배치) */
  const wing = (): HTMLElement | null =>
    bus.docked && !bus.narrow
      ? (bus.canvasHost?.parentElement?.querySelector<HTMLElement>(
          ':scope>[data-erd-wing]:not([hidden])',
        ) ?? null)
      : null;
  /** 캔버스 그리기 면(겹침 층 기준 위치와 크기). 도구가 이 밖으로 나가면 숨는다 */
  const canvasBox = (): CanvasBox => ({
    ...canvasOffset(),
    width: bus.canvasHost?.clientWidth ?? 0,
    height: bus.canvasHost?.clientHeight ?? 0,
    covered: wing()?.offsetWidth ?? 0,
  });

  // 캔버스 물건 글 편집 칸(SPEC-CANVAS-001 §4.4): 같은 겹침 층에 놓는다. 자리 요소가 그려지지 않으면 열지 않는다
  const canvasText = canvasTextEditor(
    part,
    editor,
    canvasOffset,
    hostFocus,
    bus.labels.canvasTextEditor,
  );
  const batch = createFrameBatch(win, (flags) => {
    if (flags.has('viewport') || flags.has('model')) canvasText.place();
    if (floating) placeFloating(floating);
    tools?.update(canvasBox());
    // 꾸밈 팝업: 부품이 그려지지 않으면 닫고, 모델이 바뀌면(실행 취소 포함) 상태를 다시 읽는다(대상이 없어지면 닫힘)
    if (pop && !drawn()) pop.close(false);
    else if (flags.has('model')) pop?.refresh();
    if (rows) {
      rows.update(canvasOffset());
      if (rows.node.hidden) addReason.hidden = true;
      addReason.style.left = rows.node.style.left;
      addReason.style.top = `calc(${rows.node.style.top} + ${rows.node.style.height})`;
    }
    const s = session;
    if (!s) return;
    if (flags.has('model') && !findElement(readModel(editor), s.id)) {
      close(false);
      return;
    }
    place(s);
  });
  // 엔진 선택·초점이 바뀌면 꾸밈 팝업을 닫는다(대상이 바뀜, design.md §7.5). 배열 안에 주석을 두면 dist/ui.js에 남는다
  // 오른쪽 패널을 여닫으면 가린 폭이 바뀐다
  const onCover = (): void => batch.mark('viewport');
  bus.viewListeners.add(onCover);
  const offs = [
    subscribe('viewportchange', () => batch.mark('viewport')),
    subscribe('change', () => batch.mark('model')),
    subscribe('selectionchange', () => {
      pop?.close(false);
      batch.mark('selection');
    }),
    subscribe('focuschange', () => {
      pop?.close(false);
      batch.mark('focus');
    }),
    subscribe('editrequest', (request) => {
      if (request.type === 'cell') {
        openCell(request.columnId, request.field, { seed: request.seed, returnFocus: hostFocus });
      } else if (request.type === 'addColumn') addAt(request.tableId, request.index);
      else if (request.type === 'canvasText') {
        if (!context.readOnly && drawn()) canvasText.open(request.objectId);
      } else openStyle(request.columnId);
    }),
  ];
  sessionChanged = () => batch.mark('focus');
  batch.mark('selection');
  bus.openInlineEditor = open;
  bus.openCellEditor = openCell;
  return () => {
    bus.viewListeners.delete(onCover);
    for (const off of offs) off();
    offHandles?.();
    canvasText.close(true);
    batch.dispose();
    pop?.dispose();
    bus.canvasHost?.removeEventListener('dblclick', onDoubleClick);
    if (bus.openInlineEditor === open) bus.openInlineEditor = null;
    if (bus.openCellEditor === openCell) bus.openCellEditor = null;
    session = null;
    part.remove();
  };
};
