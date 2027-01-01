// 관계 테이블 목록 (SPEC-REL-001 REQ-REL-017·019, design.md §9.5, 위험 B-9).
// 엔진 알림 connectrequest(초점 테이블 ID, 물리 키 KeyR)에 "만들기" 목록을 열고, 메뉴의 부모 바꾸기·자식 바꾸기가 같은 목록을 재연결로 연다.
// 후보는 주제 영역 필터로 보이는 테이블(모델 순서)에서 만들기면 초점 테이블, 재연결이면 바꿀 끝의 지금 테이블을 뺀 것이다.
// 부모 바꾸기에서 PK가 없는 테이블은 이유와 함께 비활성이라 Enter가 명령을 내지 않는다. 검색칸(combobox)에 초점을 두고 방향키로 고를 항목을 옮긴다.
// 목록은 F6 구역이 아닌 층이다. Escape로 닫으면 DOM 초점이 캔버스 호스트로 돌아온다. 읽기 전용이면 열지 않는다.
import type { Command } from '../model/commands/types.js';
import type { ErdEditor } from '../editor/types.js';
import { applyTheme, busOf, type ConnectListRequest } from './bus.js';
import { el, isComposingKey, placeAt, uniqueDomId } from './dom.js';
import { readModel, type Schema, type Table } from './model.js';

interface Candidate {
  readonly table: Table;
  /** 고를 수 없는 이유(부모 바꾸기의 PK 없는 테이블). 고를 수 있으면 null */
  readonly reason: string | null;
}

/** 목록과 테이블, 목록과 가장자리 사이(CSS px) */
const GAP = 8;

/** 주제 영역 필터로 보이는 테이블(모델 순서) */
function visibleTables(editor: ErdEditor, schema: Schema): Table[] {
  const areaId = editor.getView().subjectAreaId;
  const area = schema.subjectAreas.find((a) => a.id === areaId);
  if (!area) return schema.tables;
  const shown = new Set(area.tableIds);
  return schema.tables.filter((t) => shown.has(t.id));
}

/** 요청의 후보. 재연결할 관계가 없으면 null */
function candidatesOf(
  editor: ErdEditor,
  request: ConnectListRequest,
  noKey: string,
): Candidate[] | null {
  const schema = readModel(editor);
  const tables = visibleTables(editor, schema);
  if (request.mode === 'create') {
    return tables.filter((t) => t.id !== request.tableId).map((table) => ({ table, reason: null }));
  }
  const rel = schema.relationships.find((r) => r.id === request.relationshipId);
  if (!rel) return null;
  const current = request.mode === 'parent' ? rel.parentTableId : rel.childTableId;
  return tables
    .filter((t) => t.id !== current)
    .map((table) => ({
      table,
      reason: request.mode === 'parent' && !table.columns.some((c) => c.primaryKey) ? noKey : null,
    }));
}

/** 보이는 이름: 논리명이 있으면 "논리명 (물리명)" */
const nameOf = (t: Table): string =>
  t.logicalName ? `${t.logicalName} (${t.physicalName})` : t.physicalName;

/** 검색어가 ID·물리명·논리명 가운데 하나에 들어 있는가(대소문자 무시) */
const matches = (t: Table, query: string): boolean =>
  query === '' ||
  [t.id, t.physicalName, t.logicalName ?? ''].some((s) => s.toLowerCase().includes(query));

/** 확정한 후보의 명령 */
function commandOf(request: ConnectListRequest, tableId: string): Command {
  if (request.mode === 'create') {
    return {
      type: 'addRelationship',
      relationship: {
        parentTableId: request.tableId,
        childTableId: tableId,
        identifying: false,
        parentCardinality: 'one',
        childCardinality: 'zeroOrMany',
      },
    };
  }
  return { type: 'reconnectRelationship', id: request.relationshipId, end: request.mode, tableId };
}

// @MX:NOTE: [AUTO] 확정은 공개 API execute 하나다. 만들기가 성공하면 focusElement로 새 관계를 고른다(AC-REL-017). 거부되면 목록 안에 이유를 보이고 닫지 않는다
/** 겹침 층(layer)에 관계 테이블 목록을 단다. 돌려준 함수를 부르면 뗀다 */
export function attachConnectList(
  layer: HTMLElement,
  editor: ErdEditor,
  readOnly: boolean,
): () => void {
  const doc = layer.ownerDocument;
  const bus = busOf(editor);
  const L = bus.labels;
  const box = el(doc, 'div', {
    'data-erd-connect-list': true,
    'data-erd-pop': true,
    'data-erd-panel': true,
    role: 'dialog',
  });
  box.hidden = true;
  const listId = uniqueDomId('connect-list');
  const input = el(doc, 'input', {
    type: 'text',
    role: 'combobox',
    'aria-expanded': 'true',
    'aria-autocomplete': 'list',
    'aria-controls': listId,
    'aria-label': L.findTable,
  });
  const listbox = el(doc, 'ul', { role: 'listbox', id: listId });
  const empty = el(doc, 'div', {}, L.noTableMatch);
  const alert = el(doc, 'div', { role: 'alert' });
  box.append(input, listbox, empty, alert);
  layer.appendChild(box);

  let request: ConnectListRequest | null = null;
  let candidates: Candidate[] = [];
  let shown: Candidate[] = [];
  let active = -1;
  let composing = false;

  const render = (): void => {
    const query = input.value.trim().toLowerCase();
    shown = candidates.filter((c) => matches(c.table, query));
    active = shown.length === 0 ? -1 : Math.min(Math.max(active, 0), shown.length - 1);
    listbox.replaceChildren(
      ...shown.map((c, i) => {
        const option = el(doc, 'li', {
          role: 'option',
          id: `${listId}-${i}`,
          'data-table-id': c.table.id,
          'aria-selected': i === active ? 'true' : 'false',
          'aria-disabled': c.reason === null ? undefined : 'true',
        });
        option.textContent =
          c.reason === null ? nameOf(c.table) : `${nameOf(c.table)} (${c.reason})`;
        // 누르면 그 항목을 고르고 확정한다(검색칸이 초점을 잃지 않게 기본 동작을 막는다)
        option.addEventListener('pointerdown', (event) => {
          event.preventDefault();
          active = i;
          confirm();
        });
        return option;
      }),
    );
    empty.hidden = shown.length > 0;
    if (active < 0) input.removeAttribute('aria-activedescendant');
    else input.setAttribute('aria-activedescendant', `${listId}-${active}`);
  };

  const close = (returnFocus: boolean): void => {
    if (box.hidden) return;
    box.hidden = true;
    request = null;
    listbox.replaceChildren();
    if (returnFocus) bus.canvasHost?.focus();
  };

  const confirm = (): void => {
    const pick = shown[active];
    if (!request || !pick || pick.reason !== null) return;
    const mode = request.mode;
    const result = editor.execute(commandOf(request, pick.table.id));
    if (!result.ok) {
      alert.textContent = result.reason.message;
      alert.hidden = false;
      return;
    }
    const created = mode === 'create' ? result.event?.relationships.added[0] : undefined;
    close(true);
    if (created !== undefined) editor.focusElement(created);
  };

  /** 그 테이블(재연결이면 바꿀 끝의 지금 테이블) 오른쪽에 둔다. 툴바·패널에 막히면 왼쪽, 둘 다 좁으면 빈 칸 안으로 당긴다 */
  const place = (next: ConnectListRequest): void => {
    const host = bus.canvasHost;
    let id: string | undefined;
    if (next.mode === 'create') id = next.tableId;
    else {
      const rel = readModel(editor).relationships.find((r) => r.id === next.relationshipId);
      id = next.mode === 'parent' ? rel?.parentTableId : rel?.childTableId;
    }
    const at = id === undefined ? null : editor.getElementRect(id);
    const inset = editor.getViewInsets();
    const minX = inset.left + GAP;
    const maxX = (host?.clientWidth ?? 0) - inset.right - GAP - box.offsetWidth;
    const minY = inset.top + GAP;
    const maxY = (host?.clientHeight ?? 0) - inset.bottom - GAP - box.offsetHeight;
    let x = at ? at.x + at.width + GAP : minX;
    if (at && x > maxX && at.x - GAP - box.offsetWidth >= minX) x = at.x - GAP - box.offsetWidth;
    placeAt(
      box,
      layer,
      host,
      Math.max(minX, Math.min(x, maxX)),
      Math.max(minY, Math.min(at?.y ?? minY, maxY)),
    );
  };

  const open = (next: ConnectListRequest): void => {
    if (readOnly) return;
    const found = candidatesOf(editor, next, L.noPrimaryKey);
    if (!found) return;
    request = next;
    candidates = found;
    active = 0;
    input.value = '';
    alert.hidden = true;
    alert.textContent = '';
    const title =
      next.mode === 'create'
        ? L.connectList
        : next.mode === 'parent'
          ? L.newParentList
          : L.newChildList;
    box.setAttribute('aria-label', title);
    render();
    applyTheme(box, editor);
    box.hidden = false;
    place(next);
    input.focus();
  };

  input.addEventListener('compositionstart', () => {
    composing = true;
  });
  input.addEventListener('compositionend', () => {
    composing = false;
  });
  input.addEventListener('input', () => {
    active = 0;
    render();
  });
  // 방향키로 고를 항목을 돈다. Enter는 확정, Escape는 명령 없이 닫고 캔버스로 돌아간다. 조합 중이면 건드리지 않는다
  input.addEventListener('keydown', (event) => {
    if (isComposingKey(event, composing)) return;
    const n = shown.length;
    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && n > 0) {
      event.preventDefault();
      active = (active + (event.key === 'ArrowDown' ? 1 : n - 1)) % n;
      render();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      confirm();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      close(true);
    }
  });
  // 목록 밖을 누르면 닫는다
  const onPointerDown = (event: Event): void => {
    const target = event.target as Node | null;
    if (!box.hidden && target && !box.contains(target)) close(false);
  };
  doc.addEventListener('pointerdown', onPointerDown, true);
  bus.openConnectList = open;
  const off = editor.on('connectrequest', (tableId) => open({ mode: 'create', tableId }));
  return () => {
    off();
    if (bus.openConnectList === open) bus.openConnectList = null;
    doc.removeEventListener('pointerdown', onPointerDown, true);
    box.remove();
  };
}
