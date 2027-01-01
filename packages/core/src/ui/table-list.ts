// 오른쪽 날개의 테이블 목록 탭(2027-01-01 시안 "테이블 목록 탭"). 지금 탭(주제 영역)에 보이는 테이블을 그룹별로 보이고 테이블·컬럼 이름으로 찾는다.
// 줄을 누르면 그 요소를 고른다(이미 화면에 보이면 화면은 그대로). 왼쪽 체크 칸이나 Ctrl·Cmd·Shift+누름으로 여러 개를 고른다. 고르면 아래에 할 일이 나온다.
// 주제 영역 탭에서는 영역의 테이블과 영역 밖 테이블을 나누어 보인다(2027-01-01 사용자 요청). 밖의 테이블은 캔버스에 없어 이 목록만의 체크(outer)로 고른다.
// 줄을 끌어 다른 칸·캔버스·아래 영역 탭에 놓으면 넣거나 뺀다(area-drop.ts).
// 찾기 규칙과 줄 수 상한은 주제 영역의 테이블 목록(area-list.ts)과 같다. 탭이 숨은 동안에는 다시 그리지 않는다.
import type { ErdEditor } from '../editor/types.js';
import { canvasToolChannel } from '../editor/ui-host.js';
import type { Column, Schema, Table } from '../model/types.js';
import { focusKeepingView } from './add-column.js';
import { areaTabAt, elementAt, putInArea, takeFromArea, trackDrag } from './area-drop.js';
import { ROWS } from './area-list.js';
import { applyTheme, busOf } from './bus.js';
import { button, el, iconButton, isComposingKey, modified } from './dom.js';
import { addTableAtCenter, groupSelection } from './edit-tools.js';
import { icon } from './icons.js';
import { readModel, selectedTableIds } from './model.js';
import { matchNames } from './name-match.js';
import { emptyBlock, eraseButton, iconAction, startRow } from './panel-actions.js';
import type { UiSubscribe } from './types.js';

type Named = Pick<Table, 'id' | 'physicalName' | 'logicalName'>;
const nameOf = (x: Named): string => x.logicalName || x.physicalName;
const compare = new Intl.Collator().compare;

export function createTableList(
  page: HTMLElement,
  editor: ErdEditor,
  subscribe: UiSubscribe,
  readOnly: boolean,
): { readonly show: () => void; readonly dispose: () => void } {
  const doc = page.ownerDocument;
  const bus = busOf(editor);
  const L = bus.labels;
  const part = el(doc, 'div', { 'data-erd-part': 'tableList' });
  const search = el(doc, 'input', {
    type: 'text',
    'aria-label': L.listSearch,
    placeholder: L.listSearch,
  });
  const clear = iconButton(doc, L.listClear, 'close', () => {
    search.value = '';
    draw();
    search.focus();
  });
  const find = el(doc, 'div', { 'data-erd-find': true });
  find.append(icon(doc, 'search'), search, clear);
  const count = el(doc, 'span', { role: 'status' });
  const sort = el(doc, 'select', { 'aria-label': L.listSort });
  sort.append(
    el(doc, 'option', { value: 'name' }, L.listByName),
    el(doc, 'option', { value: 'model' }, L.listByModel),
  );
  const none = button(doc, L.listUnselect, () => pickOuter([]));
  const bar = el(doc, 'div', { 'data-erd-bar': true });
  bar.append(count, sort, none);
  const rows = el(doc, 'div', { 'data-erd-table-rows': true });
  const foot = el(doc, 'div', { 'data-erd-foot': true });
  part.append(find, bar, rows, foot);
  page.append(part);

  /** 접은 묶음(그룹 ID, 그룹 없음은 빈 글자). 문서에 저장하지 않는다 */
  const folded = new Set<string>();
  /** 화면에 있는 테이블 줄의 차례(Shift+누름의 범위) */
  let order: string[] = [];
  /** Shift 범위의 시작 */
  let anchor: string | null = null;
  let summary = '';
  /** 체크한 영역 밖 테이블. 캔버스 선택과 함께 있지 않는다 */
  const outer = new Set<string>();
  /** 지금 영역 탭의 ID와 그 테이블 */
  let areaId: string | null = null;
  let members: ReadonlySet<string> = new Set();
  const outside = (id: string): boolean => areaId !== null && !members.has(id);

  const picked = (): string[] => selectedTableIds(readModel(editor), editor.getSelection());
  const choose = (ids: readonly string[]): void =>
    canvasToolChannel(bus.canvasHost)?.selectTables(ids);
  const pickOuter = (ids: readonly string[]): void => {
    editor.clearSelection();
    outer.clear();
    for (const id of ids) outer.add(id);
    mark();
  };
  const toggle = (id: string): void => {
    const now = outside(id) ? [...outer] : picked();
    anchor = id;
    (outside(id) ? pickOuter : choose)(
      now.includes(id) ? now.filter((x) => x !== id) : [...now, id],
    );
  };
  /** 지금 영역에 넣는다. 영역 밖 체크는 넣은 테이블의 캔버스 선택으로 바뀐다 */
  const put = (ids: readonly string[]): void => {
    outer.clear();
    if (areaId !== null) putInArea(editor, areaId, ids);
  };

  /** 찾은 글자를 도드라지게 한 이름 */
  const marked = (text: string): HTMLElement => {
    const node = el(doc, 'span', { 'data-erd-name': true });
    const lower = text.toLowerCase();
    let at = 0;
    while (at < text.length) {
      const next = tokens()
        .map((token) => ({ token, from: lower.indexOf(token, at) }))
        .filter((m) => m.from >= 0)
        .sort((a, b) => a.from - b.from || b.token.length - a.token.length)[0];
      if (!next) break;
      node.append(
        text.slice(at, next.from),
        el(doc, 'mark', {}, text.slice(next.from, next.from + next.token.length)),
      );
      at = next.from + next.token.length;
    }
    node.append(text.slice(at));
    return node;
  };
  const tokens = (): string[] => search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);

  const tableRow = (t: Table, note: string): HTMLElement => {
    const row = el(doc, 'div', { 'data-erd-row': t.id });
    const main = el(doc, 'button', { type: 'button', 'data-table-id': t.id });
    const box = el(doc, 'i', { 'data-erd-box': true });
    box.append(icon(doc, 'check'));
    const names = el(doc, 'span');
    names.append(marked(nameOf(t)));
    // 사이 공백: 읽는 이름에서 두 낱말이 붙지 않게 한다
    if (t.logicalName) names.append(' ', el(doc, 'small', {}, t.physicalName));
    main.append(box, names, ' ', el(doc, 'small', {}, note));
    main.addEventListener('click', (event) => {
      if (event.shiftKey && anchor !== null && order.includes(anchor)) {
        const ends = [order.indexOf(anchor), order.indexOf(t.id)].sort((a, b) => a - b);
        const range = order.slice(ends[0], (ends[1] as number) + 1);
        const far = outside(t.id);
        (far ? pickOuter : choose)(range.filter((id) => outside(id) === far));
      } else if (
        event.ctrlKey ||
        event.metaKey ||
        outside(t.id) ||
        box.contains(event.target as Node)
      ) {
        toggle(t.id);
      } else {
        anchor = t.id;
        focusKeepingView(editor, bus.canvasHost, t.id);
      }
    });
    const open = (): void => {
      focusKeepingView(editor, bus.canvasHost, t.id);
      const host = bus.canvasHost?.getBoundingClientRect();
      const at = row.getBoundingClientRect();
      if (host) bus.openContextMenu?.(t.id, at.left - host.left - 236, at.top - host.top);
    };
    row.append(main);
    const tools = el(doc, 'span', { 'data-erd-row-tools': true });
    row.append(tools);
    if (outside(t.id)) {
      const add = iconButton(doc, L.listPut, 'plus', () => put([t.id]));
      add.tabIndex = -1;
      tools.append(add);
      return row;
    }
    const eye = iconButton(doc, L.listReveal, 'eye', () => editor.focusElement(t.id));
    eye.tabIndex = -1;
    tools.append(eye);
    if (bus.openContextMenu) {
      const more = iconButton(doc, L.listMore, 'more', open);
      more.tabIndex = -1;
      tools.append(more);
      row.addEventListener('contextmenu', (event) => {
        event.preventDefault();
        open();
      });
    }
    return row;
  };
  const columnRow = (c: Column): HTMLElement => {
    const main = el(doc, 'button', { type: 'button', 'data-erd-column-row': c.id });
    const names = el(doc, 'span');
    names.append(marked(nameOf(c)));
    if (c.logicalName) names.append(' ', el(doc, 'small', {}, c.physicalName));
    main.append(names, ' ', el(doc, 'small', {}, c.dataType));
    main.addEventListener('click', () => focusKeepingView(editor, bus.canvasHost, c.id));
    return main;
  };

  /** 차례대로 놓은 테이블(지금 탭의 것과 영역 밖의 것). 모델·탭·차례가 그대로면 앞의 것을 다시 쓴다 */
  let cache: { schema: Schema; key: string; lists: [Table[], Table[]] } | null = null;
  const sorted = (schema: Schema): [Table[], Table[]] => {
    const area = schema.subjectAreas.find((a) => a.id === editor.getView().subjectAreaId);
    areaId = area?.id ?? null;
    const key = `${sort.value}:${areaId ?? ''}`;
    if (cache?.schema === schema && cache.key === key) return cache.lists;
    members = new Set(area?.tableIds);
    const tables = [...schema.tables];
    if (sort.value === 'name') tables.sort((a, b) => compare(nameOf(a), nameOf(b)));
    const lists: [Table[], Table[]] = [[], []];
    for (const t of tables) lists[outside(t.id) ? 1 : 0].push(t);
    for (const id of outer) if (!outside(id) || !tables.some((t) => t.id === id)) outer.delete(id);
    cache = { schema, key, lists };
    return lists;
  };

  let hitTables = 0;
  let hitColumns = 0;
  /** 찾은 결과 줄: 테이블마다 그 아래에 맞은 컬럼 */
  const resultLines = (tables: readonly Table[]): HTMLElement[] => {
    const items = tables.flatMap((t): { t: Table; c?: Column }[] => [
      { t },
      ...t.columns.map((c) => ({ t, c })),
    ]);
    const hits = matchNames(
      items,
      search.value,
      ({ t, c }) => [(c ?? t).physicalName, (c ?? t).logicalName],
      ({ c }) => (c ? 0.5 : 0),
    );
    const found = new Map<Table, Column[]>();
    let columns = 0;
    for (const { t, c } of hits) {
      const list = found.get(t) ?? [];
      found.set(t, list);
      if (!c) continue;
      list.push(c);
      columns++;
    }
    hitTables += found.size;
    hitColumns += columns;
    summary = `${L.table} ${hitTables}${L.listDot}${L.column} ${hitColumns}`;
    const lines: HTMLElement[] = [];
    for (const [t, list] of found) {
      if (lines.length >= ROWS) break;
      order.push(t.id);
      lines.push(
        tableRow(
          t,
          list.length > 0
            ? L.listMatches.replace('{n}', String(list.length))
            : `${L.column} ${t.columns.length}`,
        ),
        ...list.slice(0, ROWS - lines.length).map(columnRow),
      );
    }
    return lines;
  };
  /** 전체 줄: 그룹이 있으면 그룹마다 접을 수 있는 머리줄 */
  const allLines = (schema: Schema, tables: readonly Table[], far = ''): HTMLElement[] => {
    const byGroup = new Map<string, Table[]>();
    for (const t of tables) {
      const key = t.groupId ?? '';
      const list = byGroup.get(key);
      if (list) list.push(t);
      else byGroup.set(key, [t]);
    }
    const groups = schema.groups.filter((g) => byGroup.has(g.id));
    if (!far)
      summary = `${L.table} ${tables.length}${groups.length > 0 ? `${L.listDot}${L.group} ${groups.length}` : ''}`;
    const lines: HTMLElement[] = [];
    const push = (list: readonly Table[]): void => {
      for (const t of list) {
        if (lines.length >= ROWS) return;
        order.push(t.id);
        lines.push(tableRow(t, `${L.column} ${t.columns.length}`));
      }
    };
    if (groups.length === 0) push(tables);
    else
      for (const { id, name } of [...groups, { id: '', name: L.listNoGroup }]) {
        const list = byGroup.get(id);
        if (!list || lines.length >= ROWS) continue;
        const head = el(doc, 'button', {
          type: 'button',
          'data-erd-group-row': id,
          'aria-expanded': String(!folded.has(far + id)),
        });
        head.append(
          icon(doc, 'dropdown'),
          icon(doc, 'folder'),
          el(doc, 'span', { 'data-erd-name': true }, name),
          ' ',
          el(doc, 'small', {}, String(list.length)),
        );
        head.addEventListener('click', () => {
          if (!folded.delete(far + id)) folded.add(far + id);
          draw();
        });
        lines.push(head);
        if (!folded.has(far + id)) push(list);
      }
    return lines;
  };

  /** 영역 탭의 한 칸(영역의 테이블, 또는 영역 밖 테이블): 제목과 수, 그 아래 줄들. 끌어 놓는 자리이기도 하다 */
  const section = (far: boolean, size: number, lines: readonly HTMLElement[]): HTMLElement => {
    const title = el(doc, 'div', { 'data-erd-side-head': true });
    title.append(el(doc, 'b', {}, far ? L.listOutside : L.listInside), ' ', String(size));
    const box = el(doc, 'div', { 'data-erd-side': far ? 'out' : 'in' });
    box.append(title, ...lines);
    if (lines.length >= ROWS) box.append(el(doc, 'p', {}, L.areaNarrow));
    else if (!far && size === 0) box.append(el(doc, 'p', {}, L.listInsideEmpty));
    return box;
  };

  /** 고른 줄 표시, 여러 개일 때의 윗줄과 아래 단추(줄은 다시 만들지 않는다) */
  const mark = (): void => {
    if (page.hidden) return;
    const ids = picked();
    const selected = new Set(editor.getSelection());
    if (selected.size > 0) outer.clear();
    for (const id of outer) selected.add(id);
    const size = outer.size || ids.length;
    const many = size > 1;
    for (const b of rows.querySelectorAll<HTMLElement>('[data-table-id],[data-erd-column-row]')) {
      const on = selected.has((b.dataset.tableId ?? b.dataset.erdColumnRow) as string);
      b.setAttribute('aria-current', String(on));
    }
    count.textContent = many ? L.multiTitle.replace('{n}', String(size)) : summary;
    none.hidden = !many;
    sort.hidden = many || search.value.trim() !== '' || order.length === 0;
    foot.hidden = size === 0 || readOnly;
    if (foot.hidden) return;
    if (outer.size > 0) {
      foot.replaceChildren(
        iconAction(doc, L.listPut, 'plus', () => put([...outer]), { 'data-erd-wide': true }),
      );
      return;
    }
    const schema = readModel(editor);
    const actions: HTMLElement[] = [
      iconAction(doc, L.newGroup, 'group', () => groupSelection(editor)),
    ];
    const areas = schema.subjectAreas.filter((a) => a.id !== editor.getView().subjectAreaId);
    if (areas.length > 0) {
      const add = el(doc, 'select', { 'aria-label': L.listAddToArea });
      add.append(
        el(doc, 'option', { value: '' }, L.listAddToArea),
        ...areas.map((a) => el(doc, 'option', { value: a.id }, a.name)),
      );
      add.addEventListener('change', () => {
        putInArea(editor, add.value, ids);
        add.value = '';
      });
      actions.push(add);
    }
    const arrange = button(doc, L.layoutSelection, () => editor.relayout('selection'));
    arrange.disabled = !many;
    actions.push(arrange, eraseButton(doc, editor, ids.length, true));
    foot.replaceChildren(...actions);
  };
  const draw = (): void => {
    const schema = readModel(editor);
    const [tables, far] = sorted(schema);
    const query = search.value.trim();
    clear.hidden = search.value === '';
    order = [];
    summary = '';
    hitTables = hitColumns = 0;
    const focus = doc.activeElement as HTMLElement | null;
    const at = [...rows.querySelectorAll('button')].indexOf(focus as HTMLButtonElement);
    let lines: HTMLElement[];
    if (schema.tables.length === 0) {
      lines = [emptyBlock(doc, 'table', L.listEmpty, L.listEmptyHint)];
      if (!readOnly) lines.push(startRow(page.parentElement ?? page, editor));
    } else {
      lines = query === '' ? allLines(schema, tables) : resultLines(tables);
      if (areaId !== null && !readOnly) {
        const found = hitTables;
        const rest = query === '' ? allLines(schema, far, '/') : resultLines(far);
        const sizes = query === '' ? [tables.length, far.length] : [found, hitTables - found];
        if (query === '' || hitTables > 0)
          lines = [
            section(false, sizes[0] as number, lines),
            section(true, sizes[1] as number, rest),
          ];
      }
      if (query !== '' && lines.length === 0) {
        summary = '';
        lines = [
          emptyBlock(doc, 'search', L.listNotFound, L.listNotFoundHint.replace('{q}', query)),
        ];
        if (!readOnly)
          lines[0]?.append(
            iconAction(doc, L.listCreate.replace('{q}', query), 'plus', () => {
              const id = addTableAtCenter(
                editor,
                /^[\w$]+$/.test(query) ? { physicalName: query } : { logicalName: query },
              );
              search.value = '';
              draw();
              if (id !== undefined) editor.focusElement(id);
            }),
          );
      }
      if (lines.length >= ROWS) lines.push(el(doc, 'p', {}, L.areaNarrow));
    }
    const { scrollTop } = rows;
    rows.replaceChildren(...lines);
    rows.scrollTop = scrollTop;
    if (at >= 0) rows.querySelectorAll('button')[at]?.focus();
    mark();
  };
  const refresh = (): void => {
    if (!page.hidden) draw();
  };
  search.addEventListener('input', () => {
    rows.scrollTop = 0;
    draw();
  });
  sort.addEventListener('change', draw);
  // 위아래 방향키로 찾기 칸과 줄 사이를 옮긴다. Space는 줄의 네모를 누른 것과 같다
  part.addEventListener('keydown', (event) => {
    const target = event.target as HTMLElement;
    if (isComposingKey(event, false) || modified(event) || target.tagName === 'SELECT') return;
    if (event.key === ' ' && target.dataset.tableId) {
      event.preventDefault();
      toggle(target.dataset.tableId);
      return;
    }
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!step || foot.contains(target)) return;
    const stops = [
      search,
      ...rows.querySelectorAll<HTMLElement>('button:not([tabindex="-1"])'),
    ] as HTMLElement[];
    event.preventDefault();
    stops[stops.indexOf(target) + step]?.focus();
  });
  // ── 줄 끌기: 영역 탭, 영역 안팎 칸, 영역을 보는 캔버스에 놓는다. 고른 줄을 끌면 고른 것 모두가 간다 ──
  let swallowClick = false;
  let endDrag: ((drop?: boolean) => void) | null = null;
  /** 그 점에 놓으면 할 일과 밝힐 자리. 바뀔 것이 없으면 null */
  const dropAt = (
    ids: readonly string[],
    x: number,
    y: number,
  ): { where: HTMLElement | null; run: () => void } | null => {
    const schema = readModel(editor);
    const tab = areaTabAt(part, x, y);
    if (tab) {
      const key = tab.dataset.erdArea as string;
      const has = schema.subjectAreas.find((a) => a.id === key)?.tableIds ?? [];
      if (ids.every((id) => has.includes(id))) return null;
      return { where: tab, run: () => void putInArea(editor, key, ids) };
    }
    const here = areaId;
    const at = elementAt(part, x, y);
    if (here === null || !at) return null;
    const side = at.closest<HTMLElement>('[data-erd-side]');
    const far = ids.every(outside);
    if (side && (side.dataset.erdSide === 'in') === far)
      return { where: side, run: () => (far ? put(ids) : takeFromArea(editor, here, ids)) };
    const host = bus.canvasHost;
    if (!far || !host?.contains(at)) return null;
    const box = host.getBoundingClientRect();
    const v = editor.getViewport();
    const point = { x: v.x + (x - box.left) / v.zoom, y: v.y + (y - box.top) / v.zoom };
    return {
      where: null,
      run: () => {
        outer.clear();
        putInArea(editor, here, ids, point);
      },
    };
  };
  rows.addEventListener('pointerdown', (event) => {
    swallowClick = false;
    endDrag?.();
    const id = (event.target as Element).closest<HTMLElement>('[data-table-id]')?.dataset.tableId;
    if (readOnly || event.button !== 0 || !id) return;
    const chosen = outside(id) ? [...outer] : picked();
    const ids = chosen.includes(id) ? chosen : [id];
    const table = readModel(editor).tables.find((t) => t.id === id) as Table;
    const ghost = el(
      doc,
      'div',
      { 'data-erd-ghost': true },
      ids.length > 1 ? `${L.table} ${ids.length}` : nameOf(table),
    );
    let lit: HTMLElement | null = null;
    const light = (next: HTMLElement | null): void => {
      lit?.removeAttribute('data-erd-drop');
      next?.setAttribute('data-erd-drop', '');
      lit = next;
    };
    endDrag = trackDrag(
      event,
      (x, y) => {
        part.append(ghost);
        ghost.style.transform = `translate(${x + 12}px,${y + 8}px)`;
        const drop = dropAt(ids, x, y);
        ghost.toggleAttribute('data-erd-ok', drop !== null);
        light(drop?.where ?? null);
      },
      (x, y, drop) => {
        swallowClick = true;
        ghost.remove();
        light(null);
        if (drop) dropAt(ids, x, y)?.run();
      },
    );
  });
  rows.addEventListener(
    'click',
    (event) => {
      if (swallowClick) event.stopPropagation();
      swallowClick = false;
    },
    true,
  );
  const onTheme = (): void => applyTheme(part, editor);
  onTheme();
  bus.themeListeners.add(onTheme);
  const offs = [subscribe('change', refresh), subscribe('selectionchange', mark)];
  return {
    show: draw,
    dispose: () => {
      bus.themeListeners.delete(onTheme);
      endDrag?.(false);
      for (const off of offs) off();
    },
  };
}
