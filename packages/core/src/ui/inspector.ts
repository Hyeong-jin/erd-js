// 속성 패널 (SPEC-UI-001 design.md §4.2, REQ-UI-006·007·009·022, 대응표 U-21~U-28·U-38, 결정 D2·D3).
// 선택이 하나면 그 요소의 속성 입력칸을, 여럿이면 개수를, 없으면 "선택 없음"을 보인다. 입력은 값이 확정될 때(Enter, 초점 이탈,
// 토글 변경) 명령 하나로 실행하고 입력 중 키마다 명령을 만들지 않는다. 거부되면 기호와 문장으로 이유를 입력 옆에 보이고
// aria-describedby로 잇고 값은 거부 전 값으로 되돌린다. 연쇄로 다른 요소가 바뀌면 그 결과를 기호와 문장으로 보이고, 열린 입력칸은
// 변경 알림으로 바로 고친다(REQ-UI-007). 선택 설명 알림 영역(aria-live)도 이 부품에 있다(U-38).
import { columnStyleTargets } from '../interaction/column-style.js';
import { styleControls } from './style-popover.js';
import { insertIntoAreaCommand } from '../editor/area-membership.js';
import type { CellField, FocusValue } from '../editor/types.js';
import type {
  CanvasObjectPatch,
  ChangeEvent,
  ColumnPatch,
  Command,
  RelationshipPatch,
  TablePatch,
  GroupPatch,
} from '../model/commands/types.js';
// SPEC-DB-001 design.md §6.4(plan-audit D13): 논리 타입 목록·해석과 DB별 기본 물리 글자는 공개 진입점 /model·/dialects의 함수를
// 런타임에 쓴다(엔진 공개 함수를 새로 만들지 않는다). 엔진 내부(render·editor)는 import하지 않는다
import {
  DATABASE_NAMES,
  physicalTypeText,
  REFERENTIAL_ACTIONS,
  STANDARD_ACTIONS,
} from '../dialects/index.js';
import {
  DATABASES,
  interpretColumnType,
  isDatabaseId,
  LOGICAL_TYPES,
} from '../model/data-types.js';
import {
  CANVAS_ARROWS,
  CANVAS_BORDER_WIDTHS,
  CANVAS_COLOR_NONE,
  CANVAS_DEFAULT_FONT_SIZE,
  CANVAS_FONT_SIZES,
  CANVAS_ROUTES,
  canvasAlignOf,
  canvasArrowOf,
  canvasLayerOf,
  canvasRouteOf,
  SHAPE_KINDS,
} from '../model/canvas-objects.js';
import { COLUMN_STYLE_COLORS } from '../model/column-style.js';
import { isMarkedForeignKey } from '../model/relationship-columns.js';
import { hasRoutePins, withoutRoutePins } from '../model/route-pins.js';
import type {
  CanvasAlign,
  CanvasArrow,
  CanvasBorderWidth,
  CanvasBoxObject,
  CanvasLayer,
  CanvasLineObject,
  CanvasLineRoute,
  ShapeKind,
} from '../model/types.js';
type CanvasObject = CanvasBoxObject;
import { DARK_PALETTE, LIGHT_PALETTE } from '../render/palette.js';
import type { Rgb } from '../render/colors.js';
import { canvasTextColor } from '../render/render-data/canvas-objects.js';
import { resolveTheme, type ThemeTokens } from '../render/theme.js';
import { editorHost } from '../editor/ui-host.js';
import { addColumn, focusKeepingView } from './add-column.js';
import { ROWS } from './area-list.js';
import { createFrameBatch } from './batch.js';
import { applyTheme, busOf } from './bus.js';
import {
  COLOR_PRESETS,
  colorSwatches,
  nameSwatches,
  normalizeHex,
  type ColorSwatches,
  type NameSwatches,
} from './color-picker.js';
import {
  button,
  el,
  iconButton,
  infoIcon,
  isComposingKey,
  modified,
  uniqueDomId,
  warningIcon,
  wrapIndex,
} from './dom.js';
import { groupSelection } from './edit-tools.js';
import { icon, type IconName } from './icons.js';
import { isManyToMany, junctionCommand } from './junction.js';
import type { UiLabels } from './labels.js';
import {
  displayColumns,
  findElement,
  readModel,
  type Column,
  type ElementRef,
  type Relationship,
  type Schema,
  type Table,
} from './model.js';
import { foldCommand, isFoldedNow } from '../model/fold.js';
import { emptyBlock, eraseButton, iconAction, startRow } from './panel-actions.js';
import { createPluginSections } from './plugin-sections.js';
import type { UiPartFactory } from './types.js';

type Value = string | boolean;

/** 0~1 색 → CSS rgb() (팔레트 견본 칠하기) */
const rgbCss = (c: Rgb): string => `rgb(${c.map((v) => Math.round(v * 255)).join(', ')})`;

/** 입력 요소: 글자·숫자 칸, 선택 상자, 여러 줄 칸, 체크 상자, 누름 단추(aria-pressed, SPEC-UI-003 §7.2 제약) */
type FieldInput = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | HTMLButtonElement;

/** 입력칸 하나: 모델에서 읽는 값과 확정 값으로 만드는 명령 */
interface Binding {
  readonly input: FieldInput;
  /** 이 칸을 만든 요소 ID. 확정·되돌리기는 지금 보이는 요소가 아니라 이 요소에 한다(다시 그리기로 지운 칸의 늦은 blur) */
  readonly owner: string | null;
  readonly read: (ref: ElementRef) => Value;
  /** 확정 값 → 명령. 문자열이면 명령 없이 보일 오류 문장 */
  readonly command: (value: Value, ref: ElementRef) => Command | string;
  readonly error: HTMLElement;
  readonly extraDescribedBy: string[];
  /** 값을 맞추기 전에 모델로 다시 맞출 것(선택 항목 목록·자리표시, SPEC-DB-001 §6.4) */
  refresh?: (ref: ElementRef) => void;
  /** 선택 목록 대신 보이는 단추 줄(segmented): 값을 맞춘 뒤 눌림을 맞추고, 설명·오류 연결도 이 묶음에 단다 */
  face?: { readonly node: HTMLElement; readonly show: (value: string) => void };
}

/** 아이콘 단추 줄의 항목 하나(K33): 값, 이름(aria-label·title), 아이콘. face가 있으면 아이콘 대신 그 요소를 단추 속에 넣는다 */
interface Choice {
  readonly value: string;
  readonly label: string;
  readonly icon?: IconName;
  readonly text?: string;
  readonly face?: (doc: Document) => HTMLElement;
}

const PARENT_CARDINALITIES = ['one', 'zeroOrOne', 'zeroOrMany', 'oneOrMany'] as const;
const CHILD_CARDINALITIES = ['zeroOrMany', 'oneOrMany', 'one', 'zeroOrOne'] as const;

/** 빈 글자 → 지움(선택 필드) */
const optionalText = (value: Value): string | undefined =>
  typeof value === 'string' && value.trim() !== '' ? value : undefined;

/** 정수 칸: 빈 글자는 지움, 정수가 아니면 오류 문장 */
function optionalInt(value: Value, L: UiLabels): number | undefined | string {
  if (typeof value !== 'string' || value.trim() === '') return undefined;
  const n = Number(value.trim());
  return Number.isInteger(n) ? n : L.notANumber;
}

/** 요소 ID */
const idOf = (ref: ElementRef): string =>
  ref.kind === 'table'
    ? ref.table.id
    : ref.kind === 'column'
      ? ref.column.id
      : ref.kind === 'relationship'
        ? ref.relationship.id
        : ref.kind === 'group'
          ? ref.group.id
          : ref.object.id;

const CARDINALITY_TEXT: Readonly<Record<string, string>> = {
  one: '1',
  zeroOrOne: '0..1',
  zeroOrMany: '0..N',
  oneOrMany: '1..N',
};
const cardinality = (r: Relationship): string =>
  [r.parentCardinality, r.childCardinality].map((c) => CARDINALITY_TEXT[c] ?? c).join(' : ');

/** 관계 한쪽 끝의 글자 "테이블(컬럼, …)"(논리명, 없으면 물리명. SPEC-REL-001 REQ-REL-013 알림·REQ-REL-018 요약 줄) */
function endText(schema: Schema, tableId: string, columnIds: readonly string[]): string {
  const t = schema.tables.find((x) => x.id === tableId);
  const names = columnIds.map((id) => {
    const c = t?.columns.find((x) => x.id === id);
    return c ? shownName(c) : id;
  });
  return `${t ? shownName(t) : tableId}(${names.join(', ')})`;
}

/** 관계 요약 "부모(컬럼) → 자식(컬럼)" */
const summaryOf = (schema: Schema, r: Relationship, arrow: string): string =>
  `${endText(schema, r.parentTableId, r.parentColumnIds)} ${arrow} ${endText(schema, r.childTableId, r.childColumnIds)}`;

/**
 * 식별로 바꿀 수 없는 이유(design.md §4.2): 자기 참조, 또는 자식에서 부모로 가는 식별 관계 경로가 이미 있으면 고리.
 * 일관성 규칙의 최종 판정은 명령(SPEC-CORE-001)이 한다. 이 함수는 미리 보이는 설명만 만든다
 */
function identifyingBlock(schema: Schema, rel: Relationship, L: UiLabels): string | null {
  if (rel.identifying) return null;
  if (rel.parentTableId === rel.childTableId) return L.identifyingSelf;
  const seen = new Set<string>();
  const stack = [rel.childTableId];
  while (stack.length > 0) {
    const t = stack.pop() as string;
    if (t === rel.parentTableId) return L.identifyingCycle;
    if (seen.has(t)) continue;
    seen.add(t);
    for (const r of schema.relationships)
      if (r.identifying && r.parentTableId === t) stack.push(r.childTableId);
  }
  return null;
}

/** 머리·목록의 표시 이름(SPEC-UI-003 design.md §7.1): 논리명, 없으면 물리명 */
const shownName = (x: { readonly logicalName?: string; readonly physicalName: string }): string =>
  x.logicalName || x.physicalName;

/** 인자 글자 "(길이)" 또는 "(정밀도[,소수])". 인자가 없으면 빈 글자 */
function argsText(args: {
  readonly length?: number | undefined;
  readonly precision?: number | undefined;
  readonly scale?: number | undefined;
}): string {
  if (args.length !== undefined) return `(${args.length})`;
  if (args.precision === undefined) return '';
  return `(${args.precision}${args.scale === undefined ? '' : `,${args.scale}`})`;
}

/** 컬럼 목록 항목의 타입 글자: 저장 타입에 인자가 없으면 길이·정밀도 필드를 붙인다 */
const listType = (c: Column): string =>
  c.dataType.includes('(') ? c.dataType : c.dataType + argsText(c);

/** 논리 타입별로 쓰는 인자(design.md §7.2): 길이 타입 → 길이, DECIMAL → 정밀도·소수, 그 밖 → 없음, 원문 타입 → 모두 */
const LENGTH_TYPES: readonly string[] = ['CHAR', 'NCHAR', 'VARCHAR', 'NVARCHAR', 'BINARY'];
function usedArgs(c: Column): readonly string[] {
  const t = interpretColumnType(c);
  if (t.kind === 'raw') return ['length', 'precision', 'scale'];
  if (LENGTH_TYPES.includes(t.type)) return ['length'];
  return t.type === 'DECIMAL' ? ['precision', 'scale'] : [];
}

/** "DDL 타입" 줄의 글자: 대상 DB가 있으면 그 DB의 물리 타입, 없으면 논리 해석 글자(design.md §7.2) */
function ddlText(c: Column, target: string | undefined): string {
  if (isDatabaseId(target)) return physicalTypeText(c, target);
  const t = interpretColumnType(c);
  if (t.kind === 'raw') return t.text + argsText(t.args);
  return t.type === 'DECIMAL'
    ? t.type + argsText({ ...t.args, length: undefined })
    : t.type + argsText({ length: t.args.length });
}

// @MX:NOTE: [AUTO] 컬럼 목록 끌기·Alt+방향키의 새 자리(design.md §7.3): 엔진 render/display-order.ts reorderTarget과 같은 계산을 UI 쪽에 다시 적는다
// (부품은 엔진 내부를 import하지 않는다). 다른 점은 영역 밖이면 끝에 붙이지 않고 명령이 없다는 것이다(놓을 수 없음)
/** 표시 위치 to로 옮기는 moveColumn 명령. 영역(키 / 나머지) 밖이거나 같은 자리면 null */
function moveCommand(table: Table, columnId: string, to: number): Command | null {
  const order = displayColumns(table);
  const from = order.findIndex((c) => c.id === columnId);
  if (from < 0) return null;
  const column = order[from] as Column;
  const keys = order.filter((c) => c.primaryKey).length;
  const [start, end] = column.primaryKey ? [0, keys - 1] : [keys, order.length - 1];
  if (to < start || to > end || to === from) return null;
  const area = order.slice(start, end + 1).filter((c) => c.id !== columnId);
  const at = to - start;
  area.splice(at, 0, column);
  const rest = table.columns.filter((c) => c.id !== columnId);
  const next = area[at + 1];
  const index = next ? rest.indexOf(next) : rest.indexOf(area[at - 1] as Column) + 1;
  return { type: 'moveColumn', tableId: table.id, columnId, index };
}

// @MX:ANCHOR: [AUTO] 내장 속성 패널 생성 — 대응표 U-21~U-28(execute 명령 하나씩)·U-38(aria-live)의 UI 쪽 진입점
// @MX:REASON: 확정 시점(Enter·초점 이탈·토글)과 명령 한 개 규칙을 바꾸면 실행 취소 기록(AC-UI-006·023)과 AC-UI-003 재생 비교가 깨진다
export const createInspector: UiPartFactory = (slot, editor, subscribe, context) => {
  const doc = slot.ownerDocument;
  const win = doc.defaultView as (Window & typeof globalThis) | null;
  const bus = busOf(editor);
  const L = bus.labels;
  const readOnly = context.readOnly;
  // SPEC-UI-003 M3 카드(design.md §7.1): 패널 요소가 곧 카드다. 머리(종류 표·이름, 컬럼이면 경로·이웃 단추)는 본문 밖이라 고정이고
  // 본문만 세로로 스크롤한다
  const panel = el(doc, 'div', {
    'data-erd-part': 'inspector',
    'data-erd-panel': true,
    'data-erd-card': true,
    role: 'region',
    'aria-label': L.inspector,
    tabindex: -1,
  });
  const head = el(doc, 'div', { 'data-erd-head': true });
  const body = el(doc, 'div', { 'data-erd-body': true });
  const live = el(doc, 'div', { 'data-erd-live': true, 'aria-live': 'polite' });
  // 비었을 때 숨김(SPEC-UI-002 DD8): 숨긴 요소 안의 aria-live는 읽히지 않으므로 이 모드에서만 알림 영역을 패널 밖(같은 자리 안)에 둔다.
  // 기본 모드의 DOM(알림 영역이 패널 안)은 그대로다(REQ-UIH-014·015)
  const hideEmpty = bus.hideEmptyInspector;
  panel.append(head, body);
  // 초점을 받은 칸이 스크롤 본문 안에 다 보이게 한다(AC-TED-015 (2)). 브라우저의 초점 스크롤은 여러 줄 칸에서 글자 커서 줄만 보이게 맞춘다
  body.addEventListener('focusin', (event) => {
    const target = event.target as HTMLElement | null;
    target?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  });
  if (hideEmpty) slot.append(panel, live);
  else {
    panel.append(live);
    slot.appendChild(panel);
  }

  let shown = '';
  /** 보이는 요소 ID(확정은 지금 선택이 아니라 패널이 보이는 요소에 한다) */
  let shownId: string | null = null;
  let bindings: Binding[] = [];
  let cascadeNote: HTMLElement | null = null;
  let fkLines: (() => void) | null = null;
  /** 같은 요소의 모델 변경 때 다시 맞출 것(머리 글자, 이웃 단추, DDL 줄, 흐린 칸, 컬럼 목록) */
  let refreshers: ((schema: Schema) => void)[] = [];
  /** 컬럼 추가 뒤 인라인 편집기를 열지 못했으면 그 컬럼의 이름 칸에 초점(D3) */
  let pendingNameFocus: string | null = null;
  /** DB별 재정의 묶음을 펼쳤는가(다른 요소로 옮겨 패널을 다시 그려도 지킨다) */
  let physicalTypesOpen = false;

  /** 마지막 render가 본 단독 선택 캔버스 물건의 종류(아니면 null). 만들기·지우기 알림이 쓴다 */
  let selectedObjectKind: string | null = null;
  const current = (): { schema: Schema; ref: ElementRef | null } => {
    const ids = editor.getSelection();
    const schema = readModel(editor);
    return { schema, ref: ids.length === 1 ? findElement(schema, ids[0] as string) : null };
  };

  const describedBy = (b: Binding): void => {
    const ids = [...b.extraDescribedBy];
    if (!b.error.hidden) ids.push(b.error.id);
    if (cascadeNote && cascadeNote.dataset.erdFor === b.input.dataset.field)
      ids.push(cascadeNote.id);
    for (const node of b.face ? [b.input, b.face.node] : [b.input]) {
      if (ids.length > 0) node.setAttribute('aria-describedby', ids.join(' '));
      else node.removeAttribute('aria-describedby');
    }
  };
  const setValue = (b: Binding, ref: ElementRef): void => {
    b.refresh?.(ref);
    const v = b.read(ref);
    if (b.input instanceof HTMLButtonElement)
      b.input.setAttribute('aria-pressed', v === true ? 'true' : 'false');
    else if (b.input instanceof HTMLInputElement && b.input.type === 'checkbox')
      b.input.checked = v === true;
    else b.input.value = String(v);
    b.face?.show(String(v));
  };
  const showError = (b: Binding, message: string | null): void => {
    if (message === null) {
      b.error.hidden = true;
      b.error.replaceChildren();
      b.input.removeAttribute('aria-invalid');
    } else {
      b.error.replaceChildren(warningIcon(doc), el(doc, 'span', {}, message));
      b.error.hidden = false;
      b.input.setAttribute('aria-invalid', 'true');
    }
    describedBy(b);
  };

  /** 연쇄 결과(REQ-UI-007): 확정한 요소 말고 함께 바뀐 컬럼·관계를 기호와 문장으로 보인다 */
  const showCascade = (b: Binding, event: ChangeEvent | null, ref: ElementRef): void => {
    cascadeNote?.remove();
    cascadeNote = null;
    if (!event) return;
    const schema = readModel(editor);
    const own =
      ref.kind === 'column'
        ? ref.column.id
        : ref.kind === 'relationship'
          ? ref.relationship.id
          : '';
    const parts: string[] = [];
    for (const id of event.relationships.updated) {
      const r = schema.relationships.find((x) => x.id === id);
      if (r && r.id !== own) parts.push(`${L.relationship} ${r.name ?? r.id} (${cardinality(r)})`);
    }
    for (const c of event.columns.updated) {
      if (c.id === own) continue;
      const col = schema.tables.find((t) => t.id === c.tableId)?.columns.find((x) => x.id === c.id);
      if (col) {
        parts.push(
          `${L.column} ${col.physicalName} (${col.nullable ? L.tooltipNull : L.tooltipNotNull}${col.primaryKey ? ', PK' : ''})`,
        );
      }
    }
    if (parts.length === 0) return;
    cascadeNote = el(doc, 'div', {
      'data-erd-cascade': true,
      id: uniqueDomId('cascade'),
      'data-erd-for': b.input.dataset.field,
    });
    cascadeNote.append(infoIcon(doc), el(doc, 'span', {}, `${L.alsoChanged}: ${parts.join('; ')}`));
    b.error.after(cascadeNote);
    describedBy(b);
  };

  const commit = (b: Binding): void => {
    if (readOnly || b.owner === null) return;
    const ref = findElement(readModel(editor), b.owner);
    if (!ref) return;
    // 누름 단추는 지금 눌림의 반대가 확정 값이다(누를 때마다 뒤집기)
    const value: Value =
      b.input instanceof HTMLButtonElement
        ? b.input.getAttribute('aria-pressed') !== 'true'
        : b.input instanceof HTMLInputElement && b.input.type === 'checkbox'
          ? b.input.checked
          : b.input.value;
    if (value === b.read(ref)) {
      showError(b, null);
      return;
    }
    const command = b.command(value, ref);
    if (typeof command === 'string') {
      showError(b, command);
      return;
    }
    const result = editor.execute(command);
    if (!result.ok) {
      setValue(b, ref);
      showError(b, result.reason.message);
      return;
    }
    showError(b, null);
    showCascade(b, result.event, ref);
  };

  /**
   * 입력칸 하나를 만든다. kind: 글자·숫자·여러 줄(Enter·초점 이탈 확정), 체크·선택(토글 변경 확정), 누름 단추(누를 때 확정, aria-pressed).
   * 누름 단추는 label 없이 단추 자신의 글자·aria-label이 이름이다
   */
  const field = (
    label: string,
    name: string,
    kind: 'text' | 'number' | 'checkbox' | 'select' | 'textarea' | 'toggle',
    read: Binding['read'],
    command: Binding['command'],
    options: readonly string[] = [],
    refresh?: Binding['refresh'],
    /** 선택 항목의 보이는 글자(없으면 값과 같음). 값은 options */
    optionLabels?: readonly string[],
  ): HTMLElement => {
    const row = el(doc, 'label', {}, undefined);
    row.appendChild(el(doc, 'span', {}, label));
    let input: FieldInput;
    if (kind === 'toggle') {
      input = button(doc, label, () => commit(b), {
        'data-field': name,
        'aria-pressed': 'false',
        disabled: readOnly,
      });
    } else if (kind === 'textarea') {
      input = el(doc, 'textarea', { 'data-field': name, rows: 2, readonly: readOnly });
    } else if (kind === 'select') {
      const select = el(doc, 'select', { 'data-field': name, disabled: readOnly });
      options.forEach((o, k) =>
        select.appendChild(el(doc, 'option', { value: o }, optionLabels?.[k] ?? o)),
      );
      input = select;
    } else {
      input = el(doc, 'input', {
        'data-field': name,
        type: kind === 'checkbox' ? 'checkbox' : 'text',
        inputmode: kind === 'number' ? 'numeric' : undefined,
        readonly: readOnly && kind !== 'checkbox',
        disabled: readOnly && kind === 'checkbox',
      });
    }
    const error = el(doc, 'div', { 'data-erd-error': true, id: uniqueDomId('error') });
    error.hidden = true;
    const wrap = el(doc, 'div', { 'data-erd-field': name });
    if (kind === 'toggle') wrap.append(input, error);
    else {
      row.appendChild(input);
      wrap.append(row, error);
    }
    const b: Binding = {
      input,
      owner: shownId,
      read,
      command,
      error,
      extraDescribedBy: [],
      ...(refresh ? { refresh } : {}),
    };
    bindings.push(b);
    if (kind === 'toggle') return wrap;
    if (kind === 'checkbox' || kind === 'select') {
      input.addEventListener('change', () => commit(b));
    } else {
      // @MX:WARN: [AUTO] 한글 조합 처리 — 조합 중(compositionstart~end, isComposing, keyCode 229)의 Enter·Escape는 확정·되돌리기로 쓰지 않는다
      // @MX:REASON: 조합 중 Enter를 확정으로 쓰면 마지막 글자가 빠진 값이 명령으로 들어간다(REQ-UI-009, AC-UI-009)
      let composing = false;
      input.addEventListener('compositionstart', () => (composing = true));
      input.addEventListener('compositionend', () => (composing = false));
      input.addEventListener('keydown', (event) => {
        const e = event as KeyboardEvent;
        if (isComposingKey(e, composing)) return;
        if (e.key === 'Enter') {
          e.preventDefault();
          commit(b);
        } else if (e.key === 'Escape') {
          // 확정하지 않은 값을 표시 값으로 되돌린다(design.md §4.2). 막지 않고 올려 보내면 루트의 구역 처리(regions.ts)가
          // 캔버스로 초점을 돌려준다. 값이 그대로이므로 그때의 초점 이탈 확정은 명령을 만들지 않는다
          const { ref } = current();
          if (ref) setValue(b, ref);
          showError(b, null);
        }
      });
      input.addEventListener('blur', () => commit(b));
    }
    return wrap;
  };

  /**
   * 색 고르기(테이블 색, 그룹 테두리·바탕색): 색 코드 칸(Enter·초점 이탈 확정, #rgb·#rrggbb만, 빈 글자는 지움) 아래에 견본 한 줄.
   * 견본을 고르면 색 코드 칸 값을 그 색으로 두고 같은 확정 경로(commit)로 명령 하나를 낸다(거부·연쇄 표시도 같다)
   */
  const colorField = (
    label: string,
    name: string,
    read: (r: ElementRef) => string | undefined,
    set: (color: string | undefined) => Command,
    paletteLabel = L.colorPalette,
  ): HTMLElement => {
    let swatches: ColorSwatches | null = null;
    const wrap = field(
      label,
      name,
      'text',
      (r) => read(r) ?? '',
      (v) => {
        const text = String(v).trim();
        if (text === '') return set(undefined);
        const hex = normalizeHex(text);
        return hex === null ? L.colorInvalid : set(hex);
      },
      [],
      (r) => {
        const now = read(r);
        swatches?.show(now);
        if (now && !(COLOR_PRESETS as readonly string[]).includes(normalizeHex(now) ?? now))
          wrap.toggleAttribute('data-erd-open', true);
      },
    );
    wrap.setAttribute('data-erd-color', '');
    const b = bindings[bindings.length - 1] as Binding;
    swatches = colorSwatches(
      doc,
      { ...L, colorPalette: paletteLabel },
      (color) => {
        b.input.value = color ?? '';
        commit(b);
      },
      readOnly,
    );
    swatches.node
      .querySelector('[data-erd-swatch="custom"]')
      ?.addEventListener('click', () => wrap.toggleAttribute('data-erd-open', true));
    wrap.prepend(swatches.node);
    return wrap;
  };

  /** 접기 스위치(테이블·그룹): 접힘은 지금 탭에만 적용된다 */
  const foldField = (kind: 'table' | 'group', id: string): HTMLElement => {
    const wrap = field(
      L.collapsed,
      'collapsed',
      'checkbox',
      (r) =>
        r.kind === 'table'
          ? isFoldedNow(readModel(editor), 'table', r.table)
          : r.kind === 'group' && isFoldedNow(readModel(editor), 'group', r.group),
      (v) => foldCommand(readModel(editor), kind, id, v === true),
    );
    wrap.querySelector('input')?.before(el(doc, 'small', {}, L.collapsedHint));
    return wrap;
  };
  /** 지우기 단추(빨간 테두리, 휴지통 아이콘) */
  const dangerButton = (label: string, command: () => Command): HTMLButtonElement =>
    iconAction(doc, label, 'trash', () => void editor.execute(command()), {
      'data-erd-danger': true,
    });

  /** 누르면 그 요소로 가는 목록 줄: 색 점, 이름, 오른쪽 작은 글자 */
  const itemRow = (id: string, name: string, note: string, color?: string): HTMLElement => {
    const b = el(doc, 'button', { type: 'button' });
    b.addEventListener('click', () => editor.focusElement(id));
    const dot = el(doc, 'i');
    if (color) dot.style.background = color;
    b.append(
      dot,
      el(doc, 'span', { 'data-erd-name': true }, name),
      ' ',
      el(doc, 'small', {}, note),
    );
    return b;
  };

  // ── 카드 배치 도우미 (SPEC-UI-003 design.md §7.1) ─────────────────────────────

  /** 섹션: 제목(h3, 없으면 제목 없는 묶음)과 내용. 섹션 사이 구분선은 스타일이 그린다 */
  const section = (name: string, title: string | null, ...nodes: HTMLElement[]): HTMLElement => {
    const box = el(doc, 'section', { 'data-erd-section': name });
    if (title !== null) box.appendChild(el(doc, 'h3', { id: uniqueDomId('section') }, title));
    box.append(...nodes);
    return box;
  };
  /** 한 줄에 나란히 두는 칸 묶음(이름 두 칸, 타입 인자 줄). 칸 이름표는 입력 위에 놓인다 */
  const line = (kind: 'pair' | 'type-row', ...nodes: HTMLElement[]): HTMLElement => {
    const box = el(doc, 'div', { [`data-erd-${kind}`]: true });
    box.append(...nodes);
    return box;
  };
  /** 섹션 제목과 같은 이름표는 화면에서 숨기고 접근 이름으로만 남긴다(기본값·설명·그룹 제목) */
  const quiet = (wrap: HTMLElement, hint = ''): HTMLElement => {
    if (hint && !readOnly) wrap.querySelector('input, textarea')?.setAttribute('placeholder', hint);
    wrap
      .querySelector('label > span, [data-erd-choice-row] > span')
      ?.setAttribute('data-erd-sr', '');
    wrap.setAttribute('data-erd-wide', '');
    return wrap;
  };

  /**
   * 그룹: 제목, 색(테두리색 = 제목 띠·테두리, 바탕색).
   * 접기(SPEC-EDIT-001 REQ-EDIT-004): 지금 탭의 접힘(model/fold.ts). 끄면 키를 지운다(펼친 그룹 직렬화에 키가 없음).
   * 주석을 배열 글자 안에 두면 dist/ui.js에 남아 test:node 비ASCII 검사에 걸리므로 여기 둔다
   */
  const groupPanel = (ref: Extract<ElementRef, { kind: 'group' }>): HTMLElement[] => {
    const g = (r: ElementRef) => (r as Extract<ElementRef, { kind: 'group' }>).group;
    const set = (patch: GroupPatch): Command => ({
      type: 'updateGroup',
      groupId: ref.group.id,
      set: patch,
    });
    // 소속 테이블: 누르면 그 테이블로 간다. 줄 수는 테이블 목록과 같은 상한까지
    const members = section('members', L.sectionMembers);
    const rows = el(doc, 'div', { 'data-erd-members': true });
    members.append(rows);
    refreshers.push((schema) => {
      const tables = schema.tables.filter((t) => t.groupId === ref.group.id);
      members.hidden = tables.length === 0;
      const at = [...rows.children].indexOf(doc.activeElement as Element);
      rows.replaceChildren(
        ...tables.slice(0, ROWS).map((t) => {
          return itemRow(t.id, shownName(t), `${L.column} ${t.columns.length}`, t.color);
        }),
      );
      if (tables.length > ROWS) rows.append(el(doc, 'small', {}, `+${tables.length - ROWS}`));
      if (at >= 0) (rows.children[at] as HTMLElement | undefined)?.focus();
    });
    return [
      section(
        'title',
        L.groupTitle,
        quiet(
          field(
            L.groupTitle,
            'name',
            'text',
            (r) => g(r).name,
            (v) => set({ name: String(v) }),
          ),
        ),
        foldField('group', ref.group.id),
      ),
      section(
        'color',
        L.color,
        colorField(
          L.borderColor,
          'color',
          (r) => g(r).color,
          (color) => set({ color }),
          L.borderColor,
        ),
        colorField(
          L.fillColor,
          'fill',
          (r) => g(r).fill,
          (fill) => set({ fill }),
          L.fillColor,
        ),
      ),
      members,
      ...(readOnly
        ? []
        : [
            section(
              'end',
              null,
              dangerButton(L.deleteGroup, () => ({ type: 'removeGroup', groupId: ref.group.id })),
            ),
          ]),
    ];
  };

  /**
   * 물건 색 칸(SPEC-CANVAS-001 design.md §7.3): 팔레트 이름 여덟 가지 견본 줄 + 색 코드 칸. 칸에는 이름이나 #rgb·#rrggbb를 쓸 수 있고
   * 빈 글자는 지움이다. 견본을 고르면 칸 값을 그 이름으로 두고 같은 확정 경로(commit)로 명령 하나를 낸다
   */
  /** 그리기와 같은 실효 테마(호스트 테마 색 재정의 포함). 기본 견본 색에 쓴다 */
  const themeTokens = (): ThemeTokens => {
    const themeName = editor.getTheme();
    return resolveTheme(themeName, editorHost(editor)?.themeOverrides?.(themeName));
  };
  const paletteField = (
    label: string,
    name: string,
    role: 'fill' | 'text',
    read: (r: ElementRef) => string | undefined,
    set: (color: string | undefined) => Command,
    /**
     * 앞쪽 견본(K27·K29): 빗금 이름(없으면 빗금 없음)과 고르면 쓰는 값('none' = 칠하지 않음, 없으면 지움), 값이 없을 때 그리는 이름(메모 채움 yellow),
     * "기본" 견본 이름과 그 견본을 칠할 실제 기본 색(값이 없을 때 그리는 색). 기본 견본이 있으면 값 없음이 그 견본이다
     */
    none: {
      label?: string;
      value?: typeof CANVAS_COLOR_NONE;
      unset?: string;
      defaultLabel?: string;
      defaultColor?: (r: ElementRef) => Rgb;
    },
  ): HTMLElement => {
    let swatches: NameSwatches | null = null;
    const now = el(doc, 'small', { 'aria-hidden': 'true' });
    const wrap = field(
      label,
      name,
      'text',
      (r) => read(r) ?? '',
      (v) => {
        const text = String(v).trim();
        if (text === '') return set(undefined);
        if (text === none.value) return set(text);
        if ((COLUMN_STYLE_COLORS as readonly string[]).includes(text)) return set(text);
        const hex = normalizeHex(text);
        return hex === null ? L.colorInvalid : set(hex);
      },
      [],
      (r) => {
        swatches?.show(read(r) ?? none.unset);
        now.textContent =
          swatches?.node.querySelector<HTMLElement>('[aria-pressed="true"]')?.title ?? '';
        const palette = editor.getTheme() === 'dark' ? DARK_PALETTE : LIGHT_PALETTE;
        swatches?.paint(palette[role].map(rgbCss));
        if (none.defaultColor) swatches?.paintDefault(rgbCss(none.defaultColor(r)));
      },
    );
    const b = bindings[bindings.length - 1] as Binding;
    const entries = COLUMN_STYLE_COLORS.map(
      (c) => [c, L[`color${c[0]?.toUpperCase()}${c.slice(1)}` as keyof UiLabels]] as const,
    );
    swatches = nameSwatches(
      doc,
      label,
      none.label ?? '',
      entries,
      (picked) => {
        b.input.value = picked ?? '';
        commit(b);
      },
      { noneValue: none.value, noNone: none.label === undefined, defaultLabel: none.defaultLabel },
    );
    if (readOnly) for (const s of swatches.node.querySelectorAll('button')) s.disabled = true;
    wrap.setAttribute('data-erd-color', '');
    wrap.setAttribute('data-erd-open', '');
    b.input.setAttribute('placeholder', L.colorHint);
    wrap.prepend(now, swatches.node);
    return wrap;
  };

  /** 하나 고르기 단추 줄(radiogroup): 누르거나 방향키로 옮기면 pick. show가 눌림과 Tab 자리를 맞춘다(값이 없으면 첫 단추) */
  const radios = (label: string, choices: readonly Choice[], pick: (value: string) => void) => {
    const group = el(doc, 'div', {
      role: 'radiogroup',
      'aria-label': label,
      'data-erd-choices': true,
    });
    const buttons = choices.map((c) => {
      const b = el(
        doc,
        'button',
        {
          type: 'button',
          role: 'radio',
          'aria-checked': 'false',
          'aria-label': c.label,
          title: c.text === undefined ? c.label : undefined,
          'data-value': c.value,
          tabindex: -1,
          disabled: readOnly,
        },
        c.text,
      );
      if (c.face) b.append(c.face(doc));
      else if (c.icon) b.append(icon(doc, c.icon));
      b.addEventListener('click', () => pick(c.value));
      return b;
    });
    group.append(...buttons);
    group.addEventListener('keydown', (event) => {
      const at = buttons.indexOf(doc.activeElement as HTMLButtonElement);
      if (at < 0 || isComposingKey(event, false)) return;
      const to = wrapIndex(event.key, at, buttons.length, 'x');
      if (to < 0) return;
      event.preventDefault();
      const next = buttons[to] as HTMLButtonElement;
      next.focus();
      pick(next.dataset.value as string);
    });
    const show = (value: string): void => {
      const now = buttons.find((b) => b.dataset.value === value);
      for (const b of buttons) {
        b.setAttribute('aria-checked', String(b === now));
        b.tabIndex = b === (now ?? buttons[0]) ? 0 : -1;
      }
    };
    return { group, show };
  };
  /**
   * 선택 목록 칸을 단추 줄로 보인다. 목록은 숨긴 채 값·확정(commit)·오류·연쇄 표시를 그대로 맡고, 단추는 목록 값을 바꿔 확정한다.
   * 이름표의 보이는 글자는 short로 줄이고 접근 이름은 원래 이름을 쓴다
   */
  const segmented = (wrap: HTMLElement, short: string): HTMLElement => {
    const b = bindings.find((x) => wrap.contains(x.input)) as Binding;
    const select = b.input as HTMLSelectElement;
    const name = wrap.querySelector('label > span') as HTMLElement;
    const { group, show } = radios(
      name.textContent ?? '',
      [...select.options].map((o) => ({ value: o.value, label: o.text, text: o.text })),
      (value) => {
        select.value = value;
        commit(b);
        show(select.value);
      },
    );
    select.hidden = true;
    name.textContent = short;
    wrap.querySelector('label')?.after(group);
    b.face = { node: group, show };
    return wrap;
  };
  /** 섹션 제목이 이미 말한 낱말을 이름표에서 뺀다(접근 이름은 원래 이름 그대로) */
  const short = (wrap: HTMLElement, text: string): HTMLElement => {
    const name = wrap.querySelector('label > span') as HTMLElement;
    wrap.querySelector('input')?.setAttribute('aria-label', name.textContent ?? '');
    name.textContent = text;
    return wrap;
  };

  // @MX:NOTE: [AUTO] 아이콘 단추 줄(SPEC-CANVAS-001 K33): 선택 상자 대신 늘 펼친 라디오 묶음. 누름 하나 = 명령 하나(예전 선택 상자와 같은
  // 패치), 지금 값 누름은 명령 없음. Tab 자리는 지금 값 하나, ←·→(돎)·Home·End는 옮기며 고른다
  /** 물건 칸 하나를 아이콘 단추 줄로 만든다. read는 물건의 지금 값(문자열), command는 고른 값의 명령 */
  const iconChoiceField = (
    label: string,
    name: string,
    read: (o: CanvasBoxObject) => string,
    command: (value: string) => Command,
    choices: readonly Choice[],
  ): HTMLElement => {
    const owner = shownId;
    const objectOf = (): CanvasBoxObject | null => {
      const ref = owner === null ? null : findElement(readModel(editor), owner);
      return ref?.kind === 'canvasObject' ? (ref.object as CanvasBoxObject) : null;
    };
    const { group, show } = radios(label, choices, (value) => pick(value));
    const row = el(doc, 'div', { 'data-erd-choice-row': true });
    row.append(el(doc, 'span', {}, label), group);
    const wrap = el(doc, 'div', { 'data-erd-field': name });
    wrap.append(row);

    const sync = (): void => {
      const o = objectOf();
      if (o) show(read(o));
    };
    const pick = (value: string): void => {
      const o = objectOf();
      if (readOnly || !o) return;
      if (read(o) !== value) editor.execute(command(value));
      sync();
    };
    sync();
    refreshers.push(sync);
    return wrap;
  };

  /** 글자 꾸밈 한 줄(2027-01-01 시안, 예전 K32 팝업을 펼침): [굵게·기울임] 누름 단추와 [왼쪽·가운데·오른쪽] 고르기. 누름 하나 = 명령 하나 */
  const textStyleField = (set: (patch: CanvasObjectPatch) => Command): HTMLElement => {
    const wrap = iconChoiceField(
      L.objectTextStyle,
      'textStyle',
      canvasAlignOf,
      (align) => set({ align: align as CanvasAlign }),
      [
        { value: 'left', label: L.alignLeft, icon: 'align-left' },
        { value: 'center', label: L.alignCenter, icon: 'align-center' },
        { value: 'right', label: L.alignRight, icon: 'align-right' },
      ],
    );
    const flags = el(doc, 'div', {
      role: 'group',
      'aria-label': L.objectTextStyle,
      'data-erd-choices': true,
    });
    for (const [name, label, text] of [
      ['bold', L.styleBold, 'B'],
      ['italic', L.styleItalic, 'I'],
    ] as const) {
      const toggle = field(
        label,
        name,
        'toggle',
        (r) => r.kind === 'canvasObject' && (r.object as CanvasBoxObject)[name] === true,
        (v) => set({ [name]: v === true ? true : undefined }),
      ).firstElementChild as HTMLElement;
      toggle.textContent = text;
      toggle.title = label;
      flags.append(toggle);
    }
    const aligns = wrap.querySelector('[role="radiogroup"]') as HTMLElement;
    const both = el(doc, 'div', { 'data-erd-text-style': true });
    aligns.replaceWith(both);
    both.append(flags, aligns);
    return wrap;
  };

  /** 굵기 단추 항목(값이 클수록 굵은 아이콘). none이 있으면 맨 앞에 "없음"(빈 값) */
  const widthChoices = (label: string, none?: string): Choice[] => [
    ...(none === undefined ? [] : [{ value: '', label: none, text: L.objectBorderNone }]),
    ...CANVAS_BORDER_WIDTHS.map((w) => ({
      value: String(w),
      label: `${label} ${w}`,
      icon: `width-${w}` as IconName,
    })),
  ];
  /** 실선·점선 한 쌍(값 dashed: true | 지움, 예전 누름 단추와 같다) */
  const dashedField = (
    read: (o: CanvasBoxObject) => boolean | undefined,
    set: (patch: CanvasObjectPatch) => Command,
  ) =>
    quiet(
      iconChoiceField(
        L.objectDashed,
        'dashed',
        (o) => (read(o) === true ? 'dashed' : 'solid'),
        (v) => set({ dashed: v === 'dashed' ? true : undefined }),
        [
          { value: 'solid', label: L.objectSolid, text: L.objectSolid },
          { value: 'dashed', label: L.objectDashed, text: L.objectDashed },
        ],
      ),
    );

  // @MX:NOTE: [AUTO] 캔버스 물건 카드(SPEC-CANVAS-001 REQ-CAN-019, design.md §13.5): 칸 하나의 확정 = updateCanvasObject 명령 하나.
  // 종류가 받지 않는 칸은 만들지 않는다(text는 채움·테두리 없음). 선 카드(M6)는 화살촉·굵기·점선·색·층·잠금
  // 칸별 메모(호출 인자 안의 주석은 dist/ui.js에 남아 node-import 비ASCII 검사가 막으므로 여기 둔다):
  // - 선: 화살촉·모양·굵기·점선은 아이콘 단추 줄(K33, 누름 하나로 고름, 명령은 예전 선택 상자와 같다). 모양(K30)은
  //   직선(키 없음)·꺾은선·곡선. 선 색 줄(K29)은 "기본"과 팔레트만(없음 없음)
  // - 메모·도형 테두리(K33): 굵기(메모는 "테두리 없음" 먼저)와 실선·점선은 아이콘 단추 줄
  // - 도형 모양: 막대 도형 고르기와 같은 아이콘 다섯(K33)
  // - 채움(K27): 메모 '없음 (투명)'은 fill: none(값이 없으면 노랑으로 그린다), 도형은 값 없음이 곧 칠하지 않음
  // - 테두리 색(K29): "기본"(지움, 테마 기본 테두리 색) 다음 빗금 "없음"(color: none, 굵기 값은 그대로 두고 테두리를 긋지 않는다)
  // - 글자 크기(K33): 여섯은 "가" 한 글자가 단계마다 커지는 단추 줄(자리가 모자라면 이름 아래 줄로 내려간다)
  // - 글자색(K29): 빗금 없이 "기본 (자동)" 견본을 지금 바탕·테마에서 실제로 쓸 글 색으로 칠한다
  // - 글자 꾸밈(K32): 굵게·기울임·맞춤은 "글자 꾸밈" 줄 하나의 팝업으로 모았다
  const canvasPanel = (ref: Extract<ElementRef, { kind: 'canvasObject' }>): HTMLElement[] => {
    const o = (r: ElementRef) =>
      (r as Extract<ElementRef, { kind: 'canvasObject' }>).object as CanvasBoxObject;
    const set = (patch: CanvasObjectPatch): Command => ({
      type: 'updateCanvasObject',
      objectId: ref.object.id,
      set: patch,
    });
    const kind = ref.object.kind;
    const arrange = (): HTMLElement[] => [
      section(
        'layer',
        L.sectionArrange,
        segmented(
          field(
            L.objectLayer,
            'layer',
            'select',
            (r) => canvasLayerOf(o(r)),
            (v) => set({ layer: v as CanvasLayer }),
            ['front', 'back'],
            undefined,
            [L.layerFront, L.layerBack],
          ),
          L.objectLayer,
        ),
        field(
          L.objectLocked,
          'locked',
          'checkbox',
          (r) => o(r).locked === true,
          (v) => set({ locked: v === true ? true : undefined }),
        ),
      ),
      ...(readOnly
        ? []
        : [
            section(
              'end',
              null,
              dangerButton(L.menuDelete, () => ({
                type: 'removeCanvasObject',
                objectId: ref.object.id,
              })),
            ),
          ]),
    ];
    if (kind === 'line') {
      const ln = (r: ElementRef) =>
        (r as Extract<ElementRef, { kind: 'canvasObject' }>).object as CanvasLineObject;
      return [
        section(
          'line',
          L.objectLine,
          iconChoiceField(
            L.objectArrow,
            'arrow',
            (x) => canvasArrowOf(x as unknown as CanvasLineObject),
            (v) => set({ arrow: v === 'end' ? undefined : (v as CanvasArrow) }),
            CANVAS_ARROWS.map((a, i) => ({
              value: a,
              label: [L.arrowNone, L.arrowStart, L.arrowEnd, L.arrowBoth][i] as string,
              icon: `arrow-${a}` as IconName,
            })),
          ),
          iconChoiceField(
            L.objectRoute,
            'route',
            (x) => canvasRouteOf(x as unknown as CanvasLineObject),
            (v) => set({ route: v === 'straight' ? undefined : (v as CanvasLineRoute) }),
            CANVAS_ROUTES.map((r, i) => ({
              value: r,
              label: [L.routeStraight, L.routeElbow, L.routeCurve][i] as string,
              icon: `route-${r}` as IconName,
            })),
          ),
          iconChoiceField(
            L.objectLineWidth,
            'borderWidth',
            (x) => String(x.borderWidth ?? 1),
            (v) => set({ borderWidth: v === '1' ? undefined : (Number(v) as CanvasBorderWidth) }),
            widthChoices(L.objectLineWidth),
          ),
          dashedField((x) => x.dashed, set),
          paletteField(
            L.lineColor,
            'color',
            'text',
            (r) => ln(r).color,
            (color) => set({ color }),
            {
              defaultLabel: L.objectColorDefault,
              defaultColor: () => themeTokens().tableBorder,
            },
          ),
        ),
        ...arrange(),
      ];
    }
    const out: HTMLElement[] = [];
    if (kind === 'shape') {
      out.push(
        section(
          'shape',
          L.objectShape,
          quiet(
            iconChoiceField(
              L.objectShape,
              'shape',
              (x) => x.shape ?? 'rect',
              (v) => set({ shape: v === 'rect' ? undefined : (v as ShapeKind) }),
              SHAPE_KINDS.map((s, i) => ({
                value: s,
                label: [
                  L.shapeRect,
                  L.shapeRounded,
                  L.shapeEllipse,
                  L.shapeDiamond,
                  L.shapeCylinder,
                ][i] as string,
                icon: `shape-${s}` as IconName,
              })),
            ),
          ),
        ),
      );
    }
    if (kind === 'note' || kind === 'shape') {
      // 테두리 굵기: 도형은 없으면 1, 메모는 없으면 테두리 없음(design.md §2.3)
      out.push(
        section(
          'fill',
          L.objectFill,
          quiet(
            paletteField(
              L.objectFill,
              'fill',
              'fill',
              (r) => o(r).fill,
              (fill) => set({ fill }),
              kind === 'note'
                ? { label: L.objectFillNone, value: CANVAS_COLOR_NONE, unset: 'yellow' }
                : { label: L.objectFillNone },
            ),
          ),
        ),
        section(
          'border',
          L.objectBorder,
          iconChoiceField(
            L.objectBorderWidth,
            'borderWidth',
            (x) => String(x.borderWidth ?? (kind === 'shape' ? 1 : '')),
            (v) =>
              set({
                borderWidth:
                  v === '' || (kind === 'shape' && v === '1')
                    ? undefined
                    : (Number(v) as CanvasObject['borderWidth']),
              }),
            widthChoices(L.objectBorderWidth, kind === 'shape' ? undefined : L.objectBorderOff),
          ),
          dashedField((x) => x.dashed, set),
          paletteField(
            L.borderColor,
            'color',
            'text',
            (r) => o(r).color,
            (color) => set({ color }),
            {
              label: L.objectBorderColorNone,
              value: CANVAS_COLOR_NONE,
              defaultLabel: L.objectColorDefault,
              defaultColor: () => themeTokens().tableBorder,
            },
          ),
        ),
      );
    }
    out.push(
      section(
        'text',
        L.objectText,
        iconChoiceField(
          L.objectFontSize,
          'fontSize',
          (x) => String(x.fontSize ?? CANVAS_DEFAULT_FONT_SIZE),
          (v) => set({ fontSize: Number(v) as CanvasObject['fontSize'] }),
          CANVAS_FONT_SIZES.map((size, i) => ({
            value: String(size),
            label: `${L.objectFontSize} ${size}`,
            face: (d: Document) => {
              const glyph = el(d, 'span', { 'aria-hidden': 'true' }, L.fontSizeSample);
              glyph.style.fontSize = `${9 + (9 * i) / (CANVAS_FONT_SIZES.length - 1)}px`;
              return glyph;
            },
          })),
        ),
        paletteField(
          L.styleColor,
          'textColor',
          'text',
          (r) => o(r).textColor,
          (textColor) => set({ textColor }),
          {
            defaultLabel: L.objectTextColorAuto,
            defaultColor: (r) => {
              const rest = { ...o(r) };
              Reflect.deleteProperty(rest, 'textColor');
              return canvasTextColor(rest, themeTokens());
            },
          },
        ),
        textStyleField(set),
      ),
      ...arrange(),
    );
    return out;
  };

  const tablePanel = (
    schema: Schema,
    ref: Extract<ElementRef, { kind: 'table' }>,
  ): HTMLElement[] => {
    const t = (r: ElementRef) => (r as Extract<ElementRef, { kind: 'table' }>).table;
    const set = (patch: TablePatch): Command => ({
      type: 'updateTable',
      tableId: ref.table.id,
      set: patch,
    });
    const appearance = [
      colorField(
        L.color,
        'color',
        (r) => t(r).color,
        (color) => set({ color }),
      ),
      foldField('table', ref.table.id),
    ];
    // 그룹 소속(2026-11-21): 그룹이 있으면 "(그룹 없음)"과 그룹 목록에서 고른다. 값은 그룹 ID, 보이는 글자는 그룹 이름
    if (schema.groups.length > 0) {
      appearance.push(
        field(
          L.group,
          'groupId',
          'select',
          (r) => t(r).groupId ?? '',
          (v) => set({ groupId: v === '' ? undefined : String(v) }),
          ['', ...schema.groups.map((g) => g.id)],
          undefined,
          [L.groupNone, ...schema.groups.map((g) => g.name)],
        ),
      );
    }
    const nodes = [
      section(
        'name',
        L.sectionName,
        line(
          'pair',
          field(
            L.logicalName,
            'logicalName',
            'text',
            (r) => t(r).logicalName ?? '',
            (v) => set({ logicalName: optionalText(v) }),
          ),
          field(
            L.physicalName,
            'physicalName',
            'text',
            (r) => t(r).physicalName,
            (v) => set({ physicalName: String(v) }),
          ),
        ),
      ),
      section('appearance', L.sectionAppearance, ...appearance),
      section(
        'comment',
        L.comment,
        quiet(
          field(
            L.comment,
            'comment',
            'textarea',
            (r) => t(r).comment ?? '',
            (v) => set({ comment: optionalText(v) }),
          ),
          L.commentHint,
        ),
      ),
    ];
    if (schema.subjectAreas.length > 0) {
      const box = el(doc, 'fieldset', { 'data-erd-areas': true });
      box.appendChild(el(doc, 'legend', { 'data-erd-sr': true }, L.subjectAreas));
      for (const area of schema.subjectAreas) {
        const row = el(doc, 'label');
        const check = el(doc, 'input', {
          type: 'checkbox',
          'data-area-id': area.id,
          disabled: readOnly,
        });
        check.checked = area.tableIds.includes(ref.table.id);
        check.addEventListener('change', () => {
          if (readOnly) return;
          const model = readModel(editor);
          const now = model.subjectAreas.find((a) => a.id === area.id);
          if (!now) return;
          // 넣기는 넣기 규칙(바탕 자리를 탭 자리로 복사, SPEC-AREA-001 design.md §3.3 A4·§7.3)을 탄다. 이미 소속이면 명령 없음
          if (check.checked) {
            const command = insertIntoAreaCommand(model, area.id, [ref.table.id]);
            if (command) editor.execute(command);
            return;
          }
          const tableIds = now.tableIds.filter((id) => id !== ref.table.id);
          editor.execute({ type: 'updateSubjectArea', subjectAreaId: area.id, set: { tableIds } });
        });
        row.append(el(doc, 'span', {}, area.name), check);
        box.appendChild(row);
      }
      nodes.push(section('areas', L.subjectAreas, box));
    }
    // 길어질 수 있는 컬럼 목록은 맨 아래(2027-01-01 사용자 결정)
    nodes.push(columnsSection(ref.table.id));
    return nodes;
  };

  // @MX:NOTE: [AUTO] 테이블 패널 컬럼 목록(design.md §7.3): listbox 하나에 표시 순서 항목. 탭 자리는 하나(roving)이고 방향키로 항목 사이를 옮긴다.
  // 누름·Enter·Space = 그 컬럼 선택(경로 단추와 같은 화면 되돌림), Alt+↑/↓와 끌어 놓기 = 같은 영역(키 / 나머지) 안 moveColumn 하나.
  // 모델이 바뀌면 같은 패널에서 목록만 다시 만들고, 목록 안에 있던 초점은 같은 컬럼 항목으로 돌려준다(이어서 Alt+방향키를 누를 수 있게)
  /** 컬럼 목록을 접었는가. 다른 테이블을 골라도 그대로다(마운트 동안 기억) */
  let columnsFolded = false;
  /** "컬럼 N" 섹션: 접고 펴는 제목, "컬럼 추가" 단추와 컬럼 목록 */
  const columnsSection = (tableId: string): HTMLElement => {
    const box = section('columns', L.sectionColumns);
    const title = box.querySelector('h3') as HTMLElement;
    const list = el(doc, 'div', {
      role: 'listbox',
      'data-erd-column-list': true,
      'aria-labelledby': title.id,
      'aria-description': L.reorderColumn,
    });
    if (!readOnly) {
      const add = button(
        doc,
        L.addColumn,
        () => {
          // 공유 함수(SPEC-UI-003 DD10): addColumn 하나, 새 컬럼 선택, 이름이 화면 안이면 화면 되돌림
          const added = addColumn(editor, bus.canvasHost, tableId);
          if (!added?.result.ok) return;
          const { column, tx } = added;
          // REQ-UI-022·SPEC-EDIT-001 REQ-EDIT-013: 새 컬럼 이름 칸에 칸 초점을 두고 줄 누름과 같은 새 컬럼 편집기를 연다.
          // 열지 못하면(꺼짐, 칸 사각형 없음) 묶음을 바로 확정하고 속성 패널 이름 칸에 초점(D3)
          editor.setFocus({ kind: 'column', id: column.id, level: 'cell', tableId, field: 'name' });
          const opened =
            bus.openCellEditor?.(column.id, 'name', {
              tx,
              returnFocus: () => (add.isConnected ? add : entryTarget()),
            }) ?? false;
          if (!opened) {
            tx.commit();
            pendingNameFocus = column.id;
          }
        },
        { 'data-action': 'add-column' },
      );
      add.replaceChildren(icon(doc, 'plus'), el(doc, 'span', {}, L.addColumn));
      box.appendChild(add);
    }
    const count = el(doc, 'span', { 'data-erd-count': true });
    const names = el(doc, 'div', { 'aria-hidden': 'true' });
    names.append(
      ...[L.columnKey, L.sectionName, L.sectionType, 'NN'].map((x) => el(doc, 'span', {}, x)),
    );
    const grid = el(doc, 'div', { 'data-erd-columns': true, id: uniqueDomId('columns') });
    grid.append(names, list);
    box.appendChild(grid);
    const fold = button(
      doc,
      '',
      () => {
        columnsFolded = !columnsFolded;
        syncFold();
      },
      { 'aria-controls': grid.id },
    );
    fold.replaceChildren(icon(doc, 'dropdown'), el(doc, 'span', {}, L.sectionColumns), ' ', count);
    const syncFold = (): void => {
      grid.hidden = columnsFolded;
      fold.setAttribute('aria-expanded', String(!columnsFolded));
    };
    syncFold();
    title.replaceChildren(fold);

    const tableOf = (): Table | undefined => readModel(editor).tables.find((x) => x.id === tableId);
    const options = (): HTMLElement[] => [...list.querySelectorAll<HTMLElement>('[role="option"]')];
    const optionOf = (node: EventTarget | null): HTMLElement | null =>
      node instanceof Element ? node.closest<HTMLElement>('[role="option"]') : null;
    const move = (columnId: string, to: number): void => {
      const table = tableOf();
      const command = table && !readOnly ? moveCommand(table, columnId, to) : null;
      if (command) editor.execute(command);
    };
    const setStop = (to: HTMLElement): void => {
      for (const o of options()) o.tabIndex = o === to ? 0 : -1;
    };

    const fill = (schema: Schema): void => {
      const table = schema.tables.find((x) => x.id === tableId);
      if (!table) return;
      const order = displayColumns(table);
      count.textContent = String(order.length);
      fold.setAttribute('aria-label', `${L.sectionColumns} ${order.length}`);
      const focused = optionOf(doc.activeElement);
      const keep = focused && list.contains(focused) ? focused.dataset.erdColumn : undefined;
      const stop = options().find((o) => o.tabIndex === 0)?.dataset.erdColumn;
      const fks = new Set(schema.relationships.flatMap((r) => r.childColumnIds));
      list.replaceChildren(
        ...order.map((c) => {
          if (isMarkedForeignKey(c)) fks.add(c.id);
          const item = el(doc, 'div', {
            role: 'option',
            id: uniqueDomId('column'),
            'aria-selected': 'false',
            tabindex: -1,
            draggable: readOnly ? undefined : 'true',
            'data-erd-column': c.id,
          });
          const key = c.primaryKey ? 'PK' : fks.has(c.id) ? 'FK' : '';
          const nn = el(doc, 'span', { 'data-erd-nn': true });
          if (!c.nullable)
            nn.append(el(doc, 'span', { 'data-erd-sr': true }, 'NN'), icon(doc, 'check'));
          item.append(
            el(doc, 'span', { 'data-erd-key': key.toLowerCase() }, key),
            el(doc, 'span', { 'data-erd-name': true }, shownName(c)),
            el(doc, 'span', { 'data-erd-type': true }, listType(c)),
            nn,
          );
          return item;
        }),
      );
      const all = options();
      setStop(all.find((o) => o.dataset.erdColumn === (keep ?? stop)) ?? (all[0] as HTMLElement));
      if (keep) all.find((o) => o.dataset.erdColumn === keep)?.focus();
    };
    refreshers.push(fill);

    list.addEventListener('click', (event) => {
      const item = optionOf(event.target);
      if (item?.dataset.erdColumn) focusKeepingView(editor, bus.canvasHost, item.dataset.erdColumn);
    });
    list.addEventListener('keydown', (event) => {
      const item = optionOf(event.target);
      const id = item?.dataset.erdColumn;
      if (!item || !id || isComposingKey(event, false)) return;
      const all = options();
      const at = all.indexOf(item);
      if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
        event.preventDefault();
        move(id, at + (event.key === 'ArrowUp' ? -1 : 1));
        return;
      }
      if (modified(event)) return;
      const to =
        event.key === 'ArrowDown'
          ? Math.min(at + 1, all.length - 1)
          : event.key === 'ArrowUp'
            ? Math.max(at - 1, 0)
            : event.key === 'Home'
              ? 0
              : event.key === 'End'
                ? all.length - 1
                : -1;
      if (to >= 0) {
        event.preventDefault();
        const next = all[to] as HTMLElement;
        setStop(next);
        next.focus();
      } else if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        focusKeepingView(editor, bus.canvasHost, id);
      }
    });

    // 끌어 놓기(HTML 끌기): 같은 영역의 다른 항목 위에서만 놓을 수 있다(그때만 놓는 자리 표시)
    let dragging: string | null = null;
    const target = (event: Event): { item: HTMLElement; to: number } | null => {
      const item = optionOf(event.target);
      const table = tableOf();
      if (!item || !dragging || !table) return null;
      const to = options().indexOf(item);
      return moveCommand(table, dragging, to) ? { item, to } : null;
    };
    const clearMark = (): void => {
      for (const o of options()) o.removeAttribute('data-erd-drop');
    };
    list.addEventListener('dragstart', (event) => {
      const id = optionOf(event.target)?.dataset.erdColumn;
      if (readOnly || !id) return;
      dragging = id;
      const transfer = (event as DragEvent).dataTransfer;
      if (transfer) {
        transfer.effectAllowed = 'move';
        transfer.setData('text/plain', id);
      }
    });
    list.addEventListener('dragover', (event) => {
      const hit = target(event);
      clearMark();
      if (!hit) return;
      event.preventDefault();
      hit.item.setAttribute('data-erd-drop', '');
    });
    list.addEventListener('drop', (event) => {
      const hit = target(event);
      const id = dragging;
      clearMark();
      dragging = null;
      if (!hit || !id) return;
      event.preventDefault();
      move(id, hit.to);
    });
    list.addEventListener('dragend', () => {
      dragging = null;
      clearMark();
    });
    return box;
  };

  type ColumnOf = (r: ElementRef) => Column;
  type ColumnSet = (patch: ColumnPatch) => Command;

  /**
   * 논리 타입 선택기(SPEC-DB-001 design.md §6.4, U-41·F-32): §2.1 17개. 지금 컬럼이 원문 타입이면 맨 위에 "사용자 정의: <저장 타입>"(값 '')을
   * 선택된 상태로 두며 그 항목은 아무것도 바꾸지 않는다. 고르면 표준 이름을 쓰고, 저장 문자열에 인자가 있었고 그 필드가 비어 있으면 필드로 함께 옮긴다
   */
  const logicalTypeField = (c: ColumnOf, set: ColumnSet): HTMLElement => {
    const wrap = field(
      L.logicalType,
      'logicalType',
      'select',
      (r) => {
        const t = interpretColumnType(c(r));
        return t.kind === 'logical' ? t.type : '';
      },
      (v, r) => {
        const column = c(r);
        // 문자열 안 인자만(필드 없이 해석): 논리 타입이면 유효 인자 = 문자열 인자, 원문 타입이면 빈 값
        const fromText = interpretColumnType({ dataType: column.dataType }).args;
        const patch: ColumnPatch = { dataType: String(v) };
        for (const name of ['length', 'precision', 'scale'] as const) {
          if (column[name] === undefined && fromText[name] !== undefined)
            patch[name] = fromText[name];
        }
        return set(patch);
      },
      [],
      (r) => {
        const input = wrap.querySelector('select') as HTMLSelectElement;
        const t = interpretColumnType(c(r));
        const items = [
          ...(t.kind === 'raw' ? [['', `${L.customType}: ${t.text}`]] : []),
          ...LOGICAL_TYPES.map((name) => [name, name]),
        ];
        const shownItems = [...input.options].map((o) => [o.value, o.textContent]);
        if (JSON.stringify(shownItems) !== JSON.stringify(items)) {
          input.replaceChildren(
            ...items.map(([value, text]) => el(doc, 'option', { value }, text)),
          );
        }
      },
    );
    return wrap;
  };

  /**
   * DB별 재정의 입력칸(design.md §6.4, U-42·F-33): 접을 수 있는 묶음 안의 DB 다섯 칸. 자리표시는 그 DB의 기본 물리 타입 글자.
   * 새 묶음은 지금 묶음을 복사해 그 DB 키 하나만 바꿔 만든다(다섯 밖의 키 duckdb 등은 그대로 남아 명령이 거부하지 않는다, plan.md B-13).
   * 빈 칸 확정은 그 키 지우기이고, 지운 결과가 빈 묶음이면 physicalTypes: undefined로 보낸다(design.md §5.1)
   */
  const physicalTypesGroup = (c: ColumnOf, set: ColumnSet): HTMLElement => {
    const box = el(doc, 'details', { 'data-erd-physical-types': true });
    box.open = physicalTypesOpen;
    box.addEventListener('toggle', () => (physicalTypesOpen = box.open));
    box.appendChild(el(doc, 'summary', {}, L.physicalTypes));
    for (const db of DATABASES) {
      const wrap = field(
        DATABASE_NAMES[db],
        `physicalTypes.${db}`,
        'text',
        (r) => c(r).physicalTypes?.[db] ?? '',
        (v, r) => {
          // 지금 묶음의 다른 키는 그대로(순서 포함), 이 DB 키만 바꾸거나 뺀다
          const text = optionalText(v);
          const next = Object.fromEntries(
            Object.entries(c(r).physicalTypes ?? {}).filter(([key]) => key !== db),
          );
          if (text !== undefined) next[db] = text;
          return set({ physicalTypes: Object.keys(next).length > 0 ? next : undefined });
        },
        [],
        (r) => {
          // 재정의를 뺀 기본 대응 글자(빈 묶음은 재정의 없음과 같다)
          (wrap.querySelector('input') as HTMLInputElement).placeholder = physicalTypeText(
            { ...c(r), physicalTypes: {} },
            db,
          );
        },
      );
      box.appendChild(wrap);
    }
    return box;
  };

  /** 컬럼 꾸밈 섹션: 글자 모양, 글자색, 바탕색, 지우기. 캔버스의 꾸밈 팝업과 같은 단추다(2027-01-01 사용자 결정) */
  const styleSection = (ids: readonly string[]): HTMLElement => {
    const selected = ids.map((id) => ({ id }));
    const controls = styleControls(
      doc,
      editor,
      L,
      () => columnStyleTargets(readModel(editor), null, selected)?.targets ?? null,
    );
    const { flagGroup, text, fill, clear, alert } = controls;
    const named = (label: string, node: HTMLElement): HTMLElement => {
      const wrap = el(doc, 'div', { 'data-erd-style-row': true });
      wrap.append(el(doc, 'small', { 'aria-hidden': 'true' }, label), node);
      return wrap;
    };
    refreshers.push(() => void controls.refresh());
    return section(
      'style',
      L.columnStyle,
      named(L.styleText, flagGroup),
      named(L.styleColor, text.node),
      named(L.fillColor, fill.node),
      clear,
      alert,
    );
  };

  const columnPanel = (ref: Extract<ElementRef, { kind: 'column' }>): HTMLElement[] => {
    const c = (r: ElementRef) => (r as Extract<ElementRef, { kind: 'column' }>).column;
    const set = (patch: ColumnPatch): Command => ({
      type: 'updateColumn',
      tableId: ref.table.id,
      columnId: ref.column.id,
      set: patch,
    });
    const intField = (label: string, name: 'length' | 'precision' | 'scale'): HTMLElement =>
      field(
        label,
        name,
        'number',
        (r) => (c(r)[name] === undefined ? '' : String(c(r)[name])),
        (v) => {
          const n = optionalInt(v, L);
          return typeof n === 'string' ? n : set({ [name]: n } as ColumnPatch);
        },
      );
    // 타입 섹션 1줄의 인자 칸: 그 논리 타입이 쓰지 않는 칸은 흐리게(고칠 수는 있다, design.md §7.2).
    // Tab 순서 = 보이는 순서(plan-audit N5-02): 논리 타입 → 길이 → 정밀도 → 소수 자릿수 → 저장 타입.
    // 배열·호출 인자 안에는 주석을 두지 않는다(빌드 결과물에 남아 node-import 검사가 막는다)
    const args = (['length', 'precision', 'scale'] as const).map((name) => intField(L[name], name));
    const ddl = el(doc, 'div', { 'data-erd-ddl-type': true });
    refreshers.push((schema) => {
      const now = findElement(schema, ref.column.id);
      if (now?.kind !== 'column') return;
      const used = usedArgs(now.column);
      for (const wrap of args) {
        const input = wrap.querySelector('input') as HTMLInputElement;
        input.toggleAttribute('data-erd-unused', !used.includes(input.dataset.field ?? ''));
      }
      ddl.textContent = `${L.ddlType}: ${ddlText(now.column, schema.target)}`;
    });
    // 제약 단추 넷(design.md §7.2, §2.4와 같은 규칙): 기본 키를 켜는 명령에는 NOT NULL을 함께 넣고, 끄는 명령은 기본 키만 바꾼다.
    // data-field="nullable" 단추는 눌림 = NOT NULL(nullable: false)이다
    const constraints = el(doc, 'div', { 'data-erd-constraints': true });
    constraints.append(
      field(
        L.primaryKey,
        'primaryKey',
        'toggle',
        (r) => c(r).primaryKey,
        (v) => set(v === true ? { primaryKey: true, nullable: false } : { primaryKey: false }),
      ),
      field(
        L.notNull,
        'nullable',
        'toggle',
        (r) => !c(r).nullable,
        (v) => set({ nullable: v !== true }),
      ),
      field(
        L.unique,
        'unique',
        'toggle',
        (r) => c(r).unique === true,
        (v) => set({ unique: v === true }),
      ),
      field(
        L.autoIncrement,
        'autoIncrement',
        'toggle',
        (r) => c(r).autoIncrement === true,
        (v) => set({ autoIncrement: v === true }),
      ),
    );
    const nodes = [
      section(
        'name',
        L.sectionName,
        line(
          'pair',
          field(
            L.logicalName,
            'logicalName',
            'text',
            (r) => c(r).logicalName ?? '',
            (v) => set({ logicalName: optionalText(v) }),
          ),
          field(
            L.physicalName,
            'physicalName',
            'text',
            (r) => c(r).physicalName,
            (v) => set({ physicalName: String(v) }),
          ),
        ),
      ),
      section(
        'type',
        L.sectionType,
        line('type-row', logicalTypeField(c, set), ...args),
        field(
          L.typeText,
          'dataType',
          'text',
          (r) => c(r).dataType,
          (v) => set({ dataType: String(v) }),
        ),
        ddl,
        physicalTypesGroup(c, set),
      ),
      section('constraints', L.sectionConstraints, constraints),
      section(
        'default',
        L.defaultValue,
        quiet(
          field(
            L.defaultValue,
            'defaultValue',
            'text',
            (r) => c(r).defaultValue ?? '',
            (v) => set({ defaultValue: optionalText(v) }),
          ),
          L.defaultHint,
        ),
      ),
      section(
        'comment',
        L.comment,
        quiet(
          field(
            L.comment,
            'comment',
            'textarea',
            (r) => c(r).comment ?? '',
            (v) => set({ comment: optionalText(v) }),
          ),
          L.commentHint,
        ),
      ),
    ];
    if (!readOnly) nodes.push(styleSection([ref.column.id]));
    const end = section('end', null);
    nodes.push(end);
    // 이 컬럼을 FK로 가진 관계의 카디널리티(연쇄로 바뀌면 다시 열지 않아도 바뀐다, REQ-UI-007)
    const fk = el(doc, 'div', { 'data-erd-fk': true });
    fkLines = () => {
      const s = readModel(editor);
      const rels = s.relationships.filter((r) => r.childColumnIds.includes(ref.column.id));
      fk.hidden = rels.length === 0;
      fk.textContent = rels
        .map((r) => {
          const end = (id: string): string => {
            const table = s.tables.find((t) => t.id === id);
            return table ? shownName(table) : id;
          };
          return `${L.foreignKeyOf} ${end(r.parentTableId)} ${L.relationshipArrow} ${end(r.childTableId)} (${cardinality(r)})`;
        })
        .join('; ');
    };
    fkLines();
    end.appendChild(fk);
    if (!readOnly) {
      end.appendChild(
        dangerButton(L.deleteColumn, () => ({
          type: 'removeColumn',
          tableId: ref.table.id,
          columnId: ref.column.id,
        })),
      );
    }
    return nodes;
  };

  // ── 관계 요약·대응 표·동사구 (SPEC-REL-001 REQ-REL-018, design.md §9.7) ──────────

  /** 끝으로 이동 버튼 "부모로"·"자식으로": 그 끝 테이블을 고른다(공개 API focusElement). 읽기 전용에서도 둔다(모델을 바꾸지 않음) */
  const endButtons = (rel: Relationship): HTMLElement[] => {
    const row = el(doc, 'div', { 'data-erd-ends': true });
    row.append(
      button(doc, L.goToParent, () => editor.focusElement(rel.parentTableId), {
        'data-action': 'go-parent',
      }),
      button(doc, L.goToChild, () => editor.focusElement(rel.childTableId), {
        'data-action': 'go-child',
      }),
    );
    return [row];
  };

  // @MX:NOTE: [AUTO] 컬럼 대응 표 — 행마다 자식 컬럼 선택(자식 테이블의 컬럼, 모델 순서 + 새 컬럼)과 소유·연결 표시. 바꾸면 그 행만 바꾼
  // 쌍 전체로 remapRelationship 하나를 낸다(새 컬럼 = null). 거부되면 commit이 선택을 모델 값으로 되돌리고 이유를 보인다
  /** 컬럼 대응 표의 행들 */
  const mappingRows = (rr: (r: ElementRef) => Relationship, rel: Relationship): HTMLElement[] => {
    // 다대다처럼 컬럼 쌍이 없는 관계는 대응 표를 두지 않는다
    if (rel.parentColumnIds.length === 0) return [];
    const parent = readModel(editor).tables.find((t) => t.id === rel.parentTableId);
    const rows = rel.parentColumnIds.map((parentColumnId, i) => {
      const parentColumn = parent?.columns.find((c) => c.id === parentColumnId);
      const mark = el(doc, 'span', { 'data-erd-ownership': true });
      const wrap = field(
        parentColumn ? shownName(parentColumn) : parentColumnId,
        `pair-${i}`,
        'select',
        (r) => rr(r).childColumnIds[i] ?? '',
        (v, r) => ({
          type: 'remapRelationship',
          id: rr(r).id,
          pairs: rr(r).parentColumnIds.map((p, j) => ({
            parentColumnId: p,
            childColumnId:
              j === i ? (v === '' ? null : String(v)) : (rr(r).childColumnIds[j] ?? null),
          })),
        }),
        [],
        (r) => {
          const now = rr(r);
          const select = wrap.querySelector('select') as HTMLSelectElement;
          const child = readModel(editor).tables.find((t) => t.id === now.childTableId);
          const items: [string, string][] = [
            ...(child?.columns ?? []).map((c): [string, string] => [c.id, shownName(c)]),
            ['', L.newColumn],
          ];
          const shownItems = [...select.options].map((o) => [o.value, o.textContent]);
          if (JSON.stringify(shownItems) !== JSON.stringify(items)) {
            select.replaceChildren(
              ...items.map(([v, text]) => el(doc, 'option', { value: v }, text)),
            );
          }
          const columnId = now.childColumnIds[i];
          const owned = (now.ownedChildColumnIds ?? now.childColumnIds).includes(columnId ?? '');
          mark.textContent = owned ? L.ownedColumn : L.linkedColumn;
        },
      );
      wrap.setAttribute('data-erd-map-row', String(i));
      wrap.querySelector('label > span')?.setAttribute('data-erd-parent-column', '');
      wrap.querySelector('label')?.appendChild(mark);
      return wrap;
    });
    return rows;
  };

  /** 동사구 한 칸(부모 → 자식 = parent, 자식 → 부모 = child). 빈 값은 그 칸을 지우고, 두 칸이 모두 비면 phrase를 지운다 */
  const phraseField = (
    rr: (r: ElementRef) => Relationship,
    side: 'parent' | 'child',
    label: string,
  ): HTMLElement =>
    field(
      label,
      side === 'parent' ? 'phraseParent' : 'phraseChild',
      'text',
      (r) => rr(r).phrase?.[side] ?? '',
      (v, r) => {
        const phrase = { ...rr(r).phrase, [side]: optionalText(v) };
        const clean = Object.fromEntries(
          Object.entries(phrase).filter(([, text]) => text !== undefined),
        );
        return {
          type: 'updateRelationship',
          relationshipId: rr(r).id,
          set: { phrase: Object.keys(clean).length === 0 ? undefined : clean },
        };
      },
    );

  // @MX:NOTE: [AUTO] 경로 옆면(SPEC-REL-001 design.md §9.7·§10.3): 두 끝을 같은 쪽으로 함께 정한다(겹침 배치에서 합법인 쌍은 같은 쪽뿐).
  // 부품은 공개 API만 쓰므로 지금 배치가 겹침인지 알 수 없다: 항목을 막지 않고 "겹칠 때만 적용" 이유 글자를 붙인다(마주 보기면 엔진이 무시)
  /** 경로 옆면 선택과 경로 초기화 버튼(SPEC-REL-001 REQ-REL-018 (5)). 바꿀 때마다 updateRelationship 하나 */
  const routeFields = (rr: (r: ElementRef) => Relationship, id: string): HTMLElement[] => {
    const update = (route: NonNullable<Relationship['route']>): Command => ({
      type: 'updateRelationship',
      relationshipId: id,
      set: { route: Object.keys(route).length === 0 ? undefined : route },
    });
    // 초기화 버튼은 늘 활성이다(속성 패널의 모든 입력이 키보드로 닿는다, AC-REL-018). 경로 고정값이 없으면 눌러도 명령이 없다
    const reset = readOnly
      ? null
      : button(
          doc,
          L.resetRoute,
          () => {
            const route = readModel(editor).relationships.find((r) => r.id === id)?.route;
            const sides = editor.getView().relationshipSides;
            if (hasRoutePins(route, sides)) {
              editor.execute(update(withoutRoutePins(route, sides) ?? {}));
            }
          },
          { 'data-action': 'reset-route' },
        );
    const wrap = field(
      L.routeSide,
      'routeSide',
      'select',
      (r) => {
        const route = rr(r).route;
        // 꺾임이 넷인 고정 경로의 옆면은 두 끝이 다를 수 있어 여기서 고르는 값이 아니다
        const side = route?.crossOffset === undefined && (route?.parentSide ?? route?.childSide);
        return side === 'left' || side === 'right' ? side : '';
      },
      (v, r) => {
        const route = { ...rr(r).route };
        delete route.parentSide;
        delete route.childSide;
        if (route.crossOffset !== undefined) delete route.laneOffset;
        delete route.crossOffset;
        delete route.childLaneOffset;
        if (v !== '') route.parentSide = route.childSide = String(v);
        return update(route);
      },
      [],
      () => {
        // 네 변에 나눠 붙이면 옆면 선택은 뜻이 없다
        wrap.hidden = editor.getView().relationshipSides;
      },
    );
    wrap
      .querySelector('select')
      ?.append(
        el(doc, 'option', { value: '' }, L.routeSideAuto),
        el(doc, 'option', { value: 'left' }, L.routeSideLeft),
        el(doc, 'option', { value: 'right' }, L.routeSideRight),
      );
    const hint = el(
      doc,
      'div',
      { 'data-erd-hint': true, 'data-erd-route-hint': true, id: uniqueDomId('hint') },
      L.routeSideHint,
    );
    segmented(wrap, L.routeSide).appendChild(hint);
    const binding = bindings.find((b) => b.input.dataset.field === 'routeSide');
    if (binding) {
      binding.extraDescribedBy.push(hint.id);
      describedBy(binding);
    }
    return reset ? [wrap, reset] : [wrap];
  };

  const relationshipPanel = (
    schema: Schema,
    ref: Extract<ElementRef, { kind: 'relationship' }>,
  ): HTMLElement[] => {
    const rr = (r: ElementRef) => (r as Extract<ElementRef, { kind: 'relationship' }>).relationship;
    const set = (patch: RelationshipPatch): Command => ({
      type: 'updateRelationship',
      relationshipId: ref.relationship.id,
      set: patch,
    });
    const phraseEnds = (from: string, to: string): string => `${from} ${L.relationshipArrow} ${to}`;
    const identifying = field(
      L.identifying,
      'identifying',
      'checkbox',
      (r) => rr(r).identifying,
      (v) => set({ identifying: v === true }),
    );
    /**
     * 참조 동작 선택 목록(SPEC-REL-001 design.md §6, REQ-REL-018): 지정 안 함 + 표준 다섯 동작. 대상 DB 표(core dialects, REQ-REL-004)에
     * 없는 동작은 비활성이고 이유를 항목 글자에 붙인다(대상이 지정 안 함·다섯 밖이면 다섯 모두 활성). 모델 값이 활성 항목 값과 같지 않으면
     * 맨 위에 "(그대로 둠)" 항목을 두어 선택해 둔다(고르면 명령 없음, 표 밖 값은 모델에 그대로). 글자는 텍스트 노드로만 넣는다
     */
    const actionField = (name: 'onDelete' | 'onUpdate'): HTMLElement => {
      const wrap = field(
        L[name],
        name,
        'select',
        (r) => rr(r)[name] ?? '',
        (v) => set({ [name]: v === '' ? undefined : String(v) }),
        [],
        (r) => {
          const input = wrap.querySelector('select') as HTMLSelectElement;
          const target = readModel(editor).target;
          const allowed = isDatabaseId(target) ? REFERENTIAL_ACTIONS[target] : STANDARD_ACTIONS;
          const value = rr(r)[name];
          const items: [string, string, boolean][] = [
            ...(value !== undefined && !allowed.includes(value)
              ? [[value, `${value} (${L.actionKeep})`, false] as [string, string, boolean]]
              : []),
            ['', L.actionNone, false],
            ...STANDARD_ACTIONS.map((a): [string, string, boolean] =>
              allowed.includes(a) ? [a, a, false] : [a, `${a} (${L.actionUnsupported})`, true],
            ),
          ];
          const shownItems = [...input.options].map((o) => [o.value, o.textContent, o.disabled]);
          if (JSON.stringify(shownItems) !== JSON.stringify(items)) {
            input.replaceChildren(
              ...items.map(([v, text, disabled]) =>
                el(doc, 'option', { value: v, disabled }, text),
              ),
            );
          }
        },
      );
      return wrap;
    };
    // 제약 이름은 DDL 쪽 값이라 참조 동작 뒤에 둔다. 기존 칸의 Tab 순서(이름 → 카디널리티)를 바꾸지 않는다(AC-UI-012 (2)).
    // SPEC-UI-003 M3(design.md §7.4): 컨트롤과 접근 이름·순서는 그대로 두고 섹션으로만 묶는다(SPEC-REL-001 U-43~U-54가 찾는 이름 그대로).
    // 제목 문구가 있는 섹션(이름)만 제목을 달고, 카디널리티·참조 동작·대응·동사구·경로는 구분선만 둔다(§11에 그 제목 문구가 없다)
    const nodes = [
      section(
        'name',
        L.sectionName,
        quiet(
          field(
            L.name,
            'name',
            'text',
            (r) => rr(r).name ?? '',
            (v) => set({ name: optionalText(v) }),
          ),
        ),
      ),
      section(
        'cardinality',
        L.sectionCardinality,
        segmented(
          field(
            L.parentCardinality,
            'parentCardinality',
            'select',
            (r) => rr(r).parentCardinality,
            (v) => set({ parentCardinality: v as Relationship['parentCardinality'] }),
            PARENT_CARDINALITIES,
            undefined,
            PARENT_CARDINALITIES.map((x) => CARDINALITY_TEXT[x] as string),
          ),
          L.tooltipParent,
        ),
        segmented(
          field(
            L.childCardinality,
            'childCardinality',
            'select',
            (r) => rr(r).childCardinality,
            (v) => set({ childCardinality: v as Relationship['childCardinality'] }),
            CHILD_CARDINALITIES,
            undefined,
            CHILD_CARDINALITIES.map((x) => CARDINALITY_TEXT[x] as string),
          ),
          L.tooltipChild,
        ),
        identifying,
      ),
      section(
        'actions',
        L.sectionActions,
        line('pair', actionField('onDelete'), actionField('onUpdate')),
        field(
          L.constraintName,
          'constraintName',
          'text',
          (r) => rr(r).constraintName ?? '',
          (v) => set({ constraintName: optionalText(v) }),
        ),
      ),
      section(
        'mapping',
        ref.relationship.parentColumnIds.length === 0 ? null : L.columnMapping,
        ...endButtons(ref.relationship),
        ...mappingRows(rr, ref.relationship),
      ),
      section(
        'phrase',
        L.sectionPhrase,
        short(
          phraseField(rr, 'parent', L.phraseParent),
          phraseEnds(L.tooltipParent, L.tooltipChild),
        ),
        short(phraseField(rr, 'child', L.phraseChild), phraseEnds(L.tooltipChild, L.tooltipParent)),
      ),
      section('route', L.sectionRoute, ...routeFields(rr, ref.relationship.id)),
    ];
    // 식별로 바꾸면 거부될 조건이면 미리 설명을 보인다(design.md §4.2). 입력은 막지 않는다: 눌러 보면 명령이 거부하고
    // 그 이유를 입력 옆에 보인다(AC-UI-007 "첫 시도는 거부"). aria-disabled를 달면 시도 자체가 막혀 AC와 맞지 않는다
    const block = identifyingBlock(schema, ref.relationship, L);
    const binding = bindings.find((b) => b.input.dataset.field === 'identifying');
    if (block && binding) {
      const hint = el(doc, 'div', { 'data-erd-hint': true, id: uniqueDomId('hint') }, block);
      identifying.appendChild(hint);
      binding.extraDescribedBy.push(hint.id);
      describedBy(binding);
    }
    if (!readOnly) {
      if (isManyToMany(ref.relationship)) {
        nodes.push(
          section(
            'junction',
            null,
            button(
              doc,
              L.resolveManyToMany,
              () => {
                const junction = junctionCommand(editor, ref.relationship.id);
                if (junction && editor.execute(junction.command).ok)
                  editor.focusElement(junction.tableId);
              },
              { 'data-action': 'junction' },
            ),
          ),
        );
      }
      nodes.push(
        section(
          'end',
          null,
          line(
            'pair',
            button(doc, L.reverseRelationship, () => {
              editor.execute({ type: 'reverseRelationship', id: ref.relationship.id });
            }),
            dangerButton(L.deleteRelationship, () => ({
              type: 'removeRelationship',
              relationshipId: ref.relationship.id,
            })),
          ),
        ),
      );
    }
    return nodes;
  };

  /** 속성 패널 구역의 진입 대상(design.md §4.6.1): 선택이 하나면 첫 입력칸, 아니면 패널 틀 */
  const entryTarget = (): HTMLElement =>
    panel.querySelector<HTMLElement>('[data-erd-body] input, [data-erd-body] select') ?? panel;

  /** 머리의 종류 표와 이름(design.md §7.1). data-erd-kind 요소의 글자는 "<종류> <이름>"이다 */
  const kindLine = (ref: ElementRef, tag: string): HTMLElement => {
    const endNames = (rel: Relationship): string => {
      const { tables } = readModel(editor);
      const [from, to] = [rel.parentTableId, rel.childTableId].map((id) => {
        const t = tables.find((x) => x.id === id);
        return t ? shownName(t) : id;
      });
      return `${from} ${L.relationshipArrow} ${to}`;
    };
    const name = (r: ElementRef): string =>
      r.kind === 'table'
        ? shownName(r.table)
        : r.kind === 'column'
          ? shownName(r.column)
          : r.kind === 'relationship'
            ? endNames(r.relationship)
            : r.kind === 'group'
              ? r.group.name
              : (r.object.kind !== 'line' && r.object.text?.split('\n', 1)[0]) || tag;
    const box = el(doc, 'div', { 'data-erd-kind': ref.kind });
    const label = el(doc, 'span', { 'data-erd-name': true }, name(ref));
    const kindTag = el(doc, 'span', { 'data-erd-tag': true }, tag);
    kindTag.hidden = label.textContent === tag;
    box.append(kindTag, doc.createTextNode(' '), label);
    refreshers.push((schema) => {
      const now = findElement(schema, idOf(ref));
      const text = now?.kind === ref.kind ? name(now) : null;
      if (text !== null && label.textContent !== text) label.textContent = text;
      kindTag.hidden = label.textContent === tag;
    });
    return box;
  };

  /**
   * 컬럼 머리 위 줄(design.md §7.1): 테이블 경로 단추("<테이블 이름> ›", 접근 이름 backToTable)와 이전·다음 컬럼 단추(표시 순서, 끝이면 비활성).
   * 누르면 그 요소를 고르고, 누르기 전에 그 이름이 화면 안이었으면 화면을 되돌린다(focusKeepingView)
   */
  const columnNav = (ref: Extract<ElementRef, { kind: 'column' }>): HTMLElement => {
    const nav = el(doc, 'div', { 'data-erd-nav': true });
    const tableName = el(doc, 'span', {}, shownName(ref.table));
    const path = button(
      doc,
      L.backToTable,
      () => focusKeepingView(editor, bus.canvasHost, ref.table.id),
      { title: L.backToTable, 'data-action': 'back-to-table' },
    );
    path.replaceChildren(tableName);
    // 접근 이름은 "테이블로: <테이블 이름>"이다. 보이는 글자(테이블 이름)를 접근 이름에 담아야 WCAG 2.5.3(axe label-content-name-mismatch)을 지킨다
    const pathName = (name: string): void => {
      tableName.textContent = name;
      path.setAttribute('aria-label', `${L.backToTable}: ${name}`);
    };
    let neighbors: { prev?: string | undefined; next?: string | undefined } = {};
    const step = (which: 'prev' | 'next', label: string): HTMLButtonElement => {
      const b = button(
        doc,
        label,
        () => {
          const id = neighbors[which];
          if (id) focusKeepingView(editor, bus.canvasHost, id);
        },
        { title: label, 'data-action': `${which}-column`, 'data-erd-step': which },
      );
      b.replaceChildren(el(doc, 'span', { 'data-erd-label': true }, label));
      return b;
    };
    const prev = step('prev', L.prevColumn);
    const next = step('next', L.nextColumn);
    const here = el(doc, 'span', { 'data-erd-name': true, 'aria-hidden': 'true' });
    const place = el(doc, 'span', {});
    nav.append(path, here, place, prev, next);
    refreshers.push((schema) => {
      const table = schema.tables.find((t) => t.id === ref.table.id);
      if (!table) return;
      pathName(shownName(table));
      const order = displayColumns(table);
      const at = order.findIndex((col) => col.id === ref.column.id);
      here.textContent = order[at] ? shownName(order[at]) : '';
      place.textContent = `${at + 1} / ${order.length}`;
      neighbors = { prev: order[at - 1]?.id, next: at < 0 ? undefined : order[at + 1]?.id };
      prev.disabled = neighbors.prev === undefined;
      next.disabled = neighbors.next === undefined;
    });
    return nav;
  };

  /** 머리 한 줄: 종류 아이콘, 글, 선택 해제 단추 */
  const titleRow = (kind: string, mark: IconName, ...words: HTMLElement[]): HTMLElement => {
    const box = el(doc, 'span', { 'data-erd-mark': kind });
    box.append(icon(doc, mark));
    const text = el(doc, 'div');
    text.append(...words);
    const title = el(doc, 'div', { 'data-erd-title': true });
    title.append(
      box,
      text,
      iconButton(doc, L.clearSelection, 'close', () => editor.clearSelection()),
    );
    return title;
  };

  /** 고른 요소의 머리 내용(종류 표·이름, 컬럼이면 경로·이웃 단추, 관계면 요약 줄) */
  const headOf = (schema: Schema, ref: ElementRef): HTMLElement[] => {
    const kind = ref.kind === 'canvasObject' ? ref.object.kind : ref.kind;
    const [tag, mark] = (
      {
        table: [L.table, 'table'],
        column: [L.column, 'column'],
        relationship: [L.relationship, 'link'],
        group: [L.group, 'group'],
        note: [L.toolNote, 'note'],
        shape: [L.toolShape, 'shape-rect'],
        line: [L.toolLine, 'line-arrow'],
        text: [L.toolText, 'text'],
      } as const
    )[kind];
    // 아래 줄: 테이블·컬럼은 물리명(이름과 다를 때만), 관계는 양 끝 요약, 그룹은 테이블 수
    const subText = (s: Schema, r: ElementRef): string => {
      if (r.kind === 'relationship') return summaryOf(s, r.relationship, L.relationshipArrow);
      if (r.kind === 'group')
        return `${L.table} ${s.tables.filter((t) => t.groupId === r.group.id).length}`;
      const named = r.kind === 'table' ? r.table : r.kind === 'column' ? r.column : null;
      return named?.logicalName ? named.physicalName : '';
    };
    const sub = el(doc, 'div', {
      'data-erd-sub': true,
      'data-erd-summary': ref.kind === 'relationship',
    });
    const showSub = (s: Schema): void => {
      const now = findElement(s, idOf(ref));
      if (now) sub.textContent = subText(s, now);
      sub.hidden = sub.textContent === '';
    };
    showSub(schema);
    refreshers.push(showSub);
    const title = titleRow(kind, mark, kindLine(ref, tag), sub);
    return ref.kind === 'column' ? [columnNav(ref), title] : [title];
  };

  /** 여러 개의 머리: "N개 선택" */
  const multiHead = (count: number): HTMLElement => {
    const line = el(doc, 'div', { 'data-erd-kind': 'multi' });
    line.append(
      el(doc, 'span', { 'data-erd-tag': true }, L.multiTag),
      ' ',
      el(doc, 'span', { 'data-erd-name': true }, L.multiTitle.replace('{n}', String(count))),
    );
    return titleRow('multi', 'group', line);
  };
  // @MX:NOTE: [AUTO] 여러 개 선택: 끌어 고르는 동안 프레임마다 다시 그리므로 목록은 MULTI_ROWS줄까지만 만들고 이름은 모델을 한 번만 훑어 찾는다.
  // 한꺼번에 바꾸기는 고른 테이블에만 batch 하나로 한다(실행 취소 한 번). 지우기는 Delete 키와 같은 동작이라 영역 탭에서는 그 탭에서 뺀다
  const MULTI_ROWS = 50;
  /** 여러 개 선택: 고른 항목, 테이블 색·그룹 한꺼번에 바꾸기, 자동 배치·그룹 만들기, 지우기 */
  const multiPanel = (schema: Schema, ids: readonly string[]): HTMLElement[] => {
    const wanted = new Set(ids);
    const tables = schema.tables.filter((t) => wanted.has(t.id));
    const rows: HTMLElement[] = [];
    const list = <T extends { readonly id: string }>(
      items: readonly T[],
      row: (item: T) => HTMLElement,
    ): void => {
      for (const item of items) {
        if (rows.length >= MULTI_ROWS) return;
        if (wanted.has(item.id)) rows.push(row(item));
      }
    };
    list(tables, (t) => itemRow(t.id, shownName(t), L.table, t.color));
    list(schema.groups, (g) => itemRow(g.id, g.name, L.group, g.color));
    list(schema.relationships, (x) => itemRow(x.id, x.name ?? x.id, L.relationship));
    list(schema.canvasObjects ?? [], (x) => {
      const tag = { note: L.toolNote, shape: L.toolShape, line: L.toolLine, text: L.toolText }[
        x.kind
      ];
      return itemRow(x.id, (x.kind !== 'line' && x.text?.split('\n', 1)[0]) || tag, tag);
    });
    const box = el(doc, 'div', { 'data-erd-members': true });
    box.append(...rows);
    if (ids.length > rows.length) box.append(el(doc, 'small', {}, `+${ids.length - rows.length}`));
    const nodes = [section('items', L.multiItems, box)];
    if (readOnly) return nodes;

    const first = tables[0];
    if (first) {
      const update = (set: TablePatch): void => {
        const commands = tables.map((t): Command => ({ type: 'updateTable', tableId: t.id, set }));
        editor.execute({ type: 'batch', commands });
      };
      const same = (key: 'color' | 'groupId') => tables.every((t) => t[key] === first[key]);
      const color = el(doc, 'div', { 'data-erd-color': true });
      const swatches = colorSwatches(doc, { ...L, colorPalette: L.multiColor }, (c) =>
        update({ color: c }),
      );
      swatches.show(same('color') ? first.color : null);
      color.append(el(doc, 'small', { 'aria-hidden': 'true' }, L.multiColor), swatches.node);
      const edit = section('together', L.multiEdit, color);
      if (schema.groups.length > 0) {
        const select = el(doc, 'select', { 'data-field': 'groupId' });
        const option = (value: string, text: string, disabled = false): void =>
          void select.append(el(doc, 'option', { value, disabled }, text));
        if (!same('groupId')) option('~', L.multiMixed, true);
        option('', L.groupNone);
        for (const g of schema.groups) option(g.id, g.name);
        select.value = same('groupId') ? (first.groupId ?? '') : '~';
        select.addEventListener('change', () => update({ groupId: select.value || undefined }));
        const row = el(doc, 'label');
        row.append(el(doc, 'span', {}, L.group), select);
        edit.append(row);
      }
      edit.append(
        line(
          'pair',
          ...(tables.length > 1
            ? [button(doc, L.layoutSelection, () => editor.relayout('selection'))]
            : []),
          iconAction(doc, L.newGroup, 'group', () => groupSelection(editor)),
        ),
      );
      nodes.push(edit);
    }
    if (
      columnStyleTargets(
        schema,
        null,
        [...wanted].map((id) => ({ id })),
      )
    )
      nodes.push(styleSection(ids));
    nodes.push(section('end', null, eraseButton(doc, editor, ids.length, first !== undefined)));
    return nodes;
  };

  /** 선택 없음: 안내, 다이어그램의 수 셋, 테이블 추가·가져오기(파일 메뉴가 있을 때만) */
  const emptyPanel = (schema: Schema): HTMLElement[] => {
    const intro = emptyBlock(doc, 'table', L.emptyTitle, L.emptyHint);
    const stats = el(doc, 'div', { 'data-erd-stats': true });
    for (const [label, items] of [
      [L.table, schema.tables],
      [L.relationship, schema.relationships],
      [L.group, schema.groups],
    ] as const) {
      const cell = el(doc, 'div');
      cell.append(el(doc, 'b', {}, String(items.length)), ' ', label);
      stats.append(cell);
    }
    const nodes = [intro, section('stats', L.emptyStats, stats)];
    if (!readOnly) nodes[1]?.append(startRow(slot, editor));
    return nodes;
  };

  const render = (): void => {
    const ids = editor.getSelection();
    const { schema, ref } = current();
    // 알림이 쓸 단독 선택 물건 종류(선택 알림은 같은 프레임의 render 뒤에 온다)
    selectedObjectKind = ref?.kind === 'canvasObject' ? ref.object.kind : null;
    /** 비었을 때 숨김 모드(기본, 'show'가 아닐 때)에서 선택이 비었다(REQ-UIH-012) */
    const hide = ids.length === 0 && hideEmpty;
    // 관계는 끝 테이블과 쌍 수가 바뀌면(재연결·뒤집기) 대응 표의 행이 달라지므로 다시 그린다. 같으면 값만 맞춘다(선택 칸의 초점 유지)
    const shape =
      ref?.kind === 'relationship'
        ? `:${ref.relationship.parentTableId}>${ref.relationship.childTableId}:${ref.relationship.parentColumnIds.length}`
        : '';
    const key = ref ? `${ref.kind}:${idOf(ref)}${shape}` : `n:${ids.length}`;
    if (key === shown && ref) {
      // 같은 요소: 열린 입력칸 값을 모델에 맞춘다(연쇄 반영, 초점이 있는 글자 칸의 확정 안 한 글자는 둔다)
      for (const b of bindings) {
        const typing =
          b.input instanceof HTMLTextAreaElement ||
          (b.input instanceof HTMLInputElement && b.input.type !== 'checkbox');
        if (doc.activeElement === b.input && typing) continue;
        setValue(b, ref);
      }
      fkLines?.();
      for (const refresh of refreshers) refresh(schema);
      pluginSections.sync(body, ref);
      return;
    }
    shown = key;
    shownId = ref === null ? null : idOf(ref);
    bindings = [];
    refreshers = [];
    cascadeNote = null;
    fkLines = null;
    const nodes: HTMLElement[] = [];
    const heads: HTMLElement[] = ref ? headOf(schema, ref) : [];
    if (!ref) {
      if (ids.length === 0) nodes.push(...emptyPanel(schema));
      else {
        heads.push(multiHead(ids.length));
        nodes.push(...multiPanel(schema, ids));
      }
    } else if (ref.kind === 'table') {
      nodes.push(...tablePanel(schema, ref));
    } else if (ref.kind === 'column') {
      nodes.push(...columnPanel(ref));
    } else if (ref.kind === 'relationship') {
      nodes.push(...relationshipPanel(schema, ref));
    } else if (ref.kind === 'group') {
      nodes.push(...groupPanel(ref));
    } else {
      nodes.push(...canvasPanel(ref));
    }
    // 패널 안에 초점이 있었으면(구역 진입·테이블 수준 Tab 경계 이탈 직후 등) 다시 그린 뒤에도 구역 안에 둔다. 지운 입력칸과 함께
    // 초점이 문서 본문으로 빠지면 키보드 사용자가 자리를 잃는다(design.md §4.6.1 진입 대상)
    const hadFocus = head.contains(doc.activeElement) || body.contains(doc.activeElement);
    const panelFocus = panel.contains(doc.activeElement);
    head.replaceChildren(...heads);
    head.hidden = heads.length === 0;
    body.replaceChildren(...nodes);
    // 플러그인 섹션은 내장 본문 뒤(SPEC-PLUGIN-002 §5.1)
    // @MX:NOTE: [AUTO] 섹션 붙이기는 두 갈래 모두 sync 하나를 지난다 — 대상과 섹션 목록이 같으면 본문을 새로 만들었어도 같은 섹션
    // 요소를 끝에 다시 붙이고 update만 부른다(입력칸 초점·값 유지). 대상이나 목록이 바뀌면 destroy 뒤 render(plan.md R3, plugin-sections.ts)
    pluginSections.sync(body, ref);
    if (ref) for (const b of bindings) setValue(b, ref);
    for (const refresh of refreshers) refresh(schema);
    // 선택이 생긴 이 프레임에 내용과 함께 보인다. 숨을 때 초점이 패널 안이었으면 캔버스 호스트로 옮긴다(선택 API는 부르지 않음, design.md §6.2)
    panel.hidden = hide;
    if (hide) {
      if (panelFocus) bus.canvasHost?.focus();
    } else if (ref?.kind === 'column' && pendingNameFocus === ref.column.id) {
      pendingNameFocus = null;
      bindings.find((b) => b.input.dataset.field === 'physicalName')?.input.focus();
    } else if (hadFocus && !panel.contains(doc.activeElement)) {
      entryTarget().focus();
    }
  };

  /** 직전 변경에서 명령 하나로 만든 관계 ID(만든 뒤 알림, SPEC-REL-001 REQ-REL-013). 다음 알림 때 비운다 */
  let created: string | null = null;
  /** "관계를 만들었습니다: 부모(컬럼) → 자식(컬럼)" — 만든 관계 하나만 선택되어 있을 때. 아니면 null */
  const createdText = (): string | null => {
    const ids = editor.getSelection();
    if (created === null || ids.length !== 1 || ids[0] !== created) return null;
    const schema = readModel(editor);
    const r = schema.relationships.find((x) => x.id === created);
    if (!r) return null;
    return `${L.relationshipCreated}: ${summaryOf(schema, r, L.relationshipArrow)}`;
  };

  // 캔버스 물건 만들기·지우기 알림(SPEC-CANVAS-001 design.md §7.2): "<종류>를 만들었습니다", "<종류>를 지웠습니다".
  // 종류는 render가 이미 읽은 단독 선택 요소에서 얻는다(모델을 따로 다시 읽지 않는다). 문장은 문구 표에 있다(선은 알리지 않는다).
  // 지운 물건은 모델에 없으므로 직전에 단독 선택했을 때 읽어 둔 종류를 쓴다(ID가 같을 때만)
  const CREATED_TEXT: Readonly<Record<string, string>> = {
    note: L.objectCreatedNote,
    shape: L.objectCreatedShape,
    text: L.objectCreatedText,
  };
  const REMOVED_TEXT: Readonly<Record<string, string>> = {
    note: L.objectRemovedNote,
    shape: L.objectRemovedShape,
    text: L.objectRemovedText,
  };
  /** 직전 변경에서 명령 하나로 만든 물건 ID(만든 뒤 고르면 알린다) */
  let createdObject: string | null = null;
  /** 직전에 단독으로 고른 요소와 그 물건 종류(물건이 아니면 null) */
  let lastSingle: { id: string; kind: string | null } | null = null;
  /** 직전 변경에서 지운 물건 알림 문장 */
  let removedText: string | null = null;

  const announce = (): void => {
    const ids = editor.getSelection();
    const text = editor.describeSelection();
    lastSingle = ids.length === 1 ? { id: ids[0] as string, kind: selectedObjectKind } : null;
    const kind =
      createdObject !== null && lastSingle?.id === createdObject ? lastSingle.kind : null;
    live.textContent = createdText() ?? (kind ? (CREATED_TEXT[kind] ?? text) : text);
    created = null;
    createdObject = null;
  };

  /**
   * 칸 알림(SPEC-UI-003 design.md §6.7, AC-TED-021 (4)): "<컬럼 표시 이름>, <칸 이름>: <값>". 표시 이름은 그 보기의 앞 이름, 타입 값은
   * 캔버스가 그리는 글자(getHoverInfo의 displayType), 키·NN은 켬·끔, 빈 값은 emptyValue. 칸 수준이 아니거나 컬럼이 없으면 null
   */
  const cellText = (focus: FocusValue | null): string | null => {
    if (focus?.level !== 'cell' || !focus.field) return null;
    const ref = findElement(readModel(editor), focus.id);
    if (ref?.kind !== 'column') return null;
    const c = ref.column;
    const shown =
      editor.getView().names === 'physical' || !c.logicalName ? c.physicalName : c.logicalName;
    const toggle = (on: boolean): string => (on ? L.toggleOn : L.toggleOff);
    const info = editor.getHoverInfo(c.id);
    const cells: Record<CellField, [string, string | undefined]> = {
      key: [L.cellKey, toggle(c.primaryKey)],
      name: [L.name, shown],
      physical: [L.physicalName, c.physicalName],
      type: [L.dataType, (info?.kind === 'column' && info.displayType) || c.dataType],
      nn: [L.cellNn, toggle(!c.nullable)],
      default: [L.defaultValue, c.defaultValue],
      comment: [L.comment, c.comment],
    };
    const [name, value] = cells[focus.field];
    return `${shown}, ${name}: ${value || L.emptyValue}`;
  };
  /** 알릴 칸 글자(다음 프레임에 쓴다)와 직전 엔진 초점(같은 칸이면 다시 알리지 않는다) */
  let pendingCell: string | null = null;
  let lastFocus: FocusValue | null = null;

  const pluginSections = createPluginSections(editor, (name, title) => section(name, title));
  render();
  applyTheme(panel, editor);
  const batch = createFrameBatch(win, (flags) => {
    // 테마가 바뀌면 꾸밈 견본 색도 다시 칠한다
    if (flags.has('selection') || flags.has('model') || flags.has('theme')) render();
    if (flags.has('selection')) announce();
    // 칸 알림은 같은 프레임의 선택 알림 뒤에 써서 앞선다(칸 누름은 선택과 칸 초점을 함께 바꾼다)
    if (pendingCell !== null) live.textContent = pendingCell;
    pendingCell = null;
    if (removedText !== null) live.textContent = removedText;
    removedText = null;
    // 만든 관계가 같은 묶음에서 선택되지 않았으면(API로 만든 경우 등) 알림 대상이 아니다
    created = null;
    createdObject = null;
    applyTheme(panel, editor);
  });
  const offs = [
    subscribe('selectionchange', () => batch.mark('selection')),
    subscribe('focuschange', (focus) => {
      const moved = focus?.id !== lastFocus?.id || focus?.field !== lastFocus?.field;
      lastFocus = focus;
      const text = moved ? cellText(focus) : null;
      if (text === null) return;
      pendingCell = text;
      batch.mark('focus');
    }),
    subscribe('change', (event) => {
      const added = event.relationships.added;
      created = event.cause === 'command' && added.length === 1 ? (added[0] as string) : null;
      const objects = event.canvasObjects;
      if (event.cause === 'command' && objects.removed.length === 1) {
        const last = lastSingle;
        const kind = last !== null && last.id === objects.removed[0] ? last.kind : null;
        removedText = kind ? (REMOVED_TEXT[kind] ?? null) : null;
      }
      createdObject =
        event.cause === 'command' && objects.added.length === 1
          ? (objects.added[0] as string)
          : null;
      batch.mark('model');
    }),
  ];
  const onTheme = (): void => batch.mark('theme');
  bus.themeListeners.add(onTheme);
  // 좁은 배치가 바뀌면 빈 선택의 숨김을 다시 정한다(SPEC-EDIT-001 REQ-EDIT-019)
  const onNarrow = (): void => batch.mark('model');
  bus.narrowListeners.add(onNarrow);
  // 플러그인 등록이 바뀌면 다음 프레임에 섹션만 다시 맞춘다(같은 요소면 내장 칸은 값만 맞춤)
  offs.push(pluginSections.watch(() => batch.mark('model')));
  const entry = {
    panel,
    target: (): HTMLElement => {
      batch.flush();
      return entryTarget();
    },
  };
  bus.inspectorEntry = entry;
  return () => {
    for (const off of offs) off();
    bus.themeListeners.delete(onTheme);
    bus.narrowListeners.delete(onNarrow);
    if (bus.inspectorEntry === entry) bus.inspectorEntry = null;
    batch.dispose();
    pluginSections.dispose();
    panel.remove();
    live.remove();
  };
};
