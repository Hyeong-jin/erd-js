// 툴바 (SPEC-UI-001 design.md §4.1, REQ-UI-004·021, 대응표 U-01~U-14·U-17~U-20, 결정 D2·O1·O2).
// SPEC-UI-003 M4(design.md §8, REQ-TED-018~020): 툴바 위에는 묶음 넷(되돌리기·클립보드·배치·찾기, 만들기 묶음은 SPEC-CANVAS-001 §13의
// 아래 편집 도구 막대로 옮겼다)과 그 사이 구분선,
// 패널 단추 셋(보기·다이어그램·파일)만 둔다. 보기 설정은 보기 패널로, 대상 DB·주제 영역·그룹은 다이어그램 패널로, 자동 배치 두 동작은
// 자동 배치 메뉴로, 검색 입력칸은 검색 상자로 간다. 동작마다 공개 API 함수 하나를 부르는 규칙과 눌림 상태 동기화(O1)는 그대로다.
// 읽기 전용이면 구조를 바꾸는 동작(추가·실행 취소·다시 실행·붙여넣기·자동 배치·만들기)만 숨기고(D2), 보이는 컨트롤이 없는 묶음도 숨긴다.
import { DATABASE_NAMES } from '../dialects/index.js';
import { pluginUi } from '../editor/plugin-ui-host.js';
import type { RelayoutTarget, SearchResult } from '../editor/types.js';
import { DATABASES, isDatabaseId } from '../model/data-types.js';
import { createFrameBatch } from './batch.js';
import { canvasToolChannel } from '../editor/ui-host.js';
import { applyTheme, busOf } from './bus.js';
import { attachButtonTips } from './button-tips.js';
import {
  button,
  el,
  iconButton,
  isComposingKey,
  modified,
  separator,
  setIconButton,
  uniqueDomId,
  wrapIndex,
} from './dom.js';
import { icon, type IconName } from './icons.js';
import { showKey } from './keys.js';
import type { UiLabels } from './labels.js';
import { popup as menuPopup } from './menu.js';
import { foldCommand, isFoldedNow } from '../model/fold.js';
import { readModel, type Schema, type Table } from './model.js';
import { matchNames } from './name-match.js';
import { commandItems, pluginCommands, selectionTarget } from './plugin-commands.js';
import type { UiPartFactory } from './types.js';

/** 결과 목록에 그리는 줄 수. 나머지는 Enter로 돌아볼 수 있고, 목록 끝에 더 좁혀 찾으라는 줄을 둔다 */
const RESULT_ROWS = 200;

/** 항목별 보이기 순서(엔진 VISIBLE_FIELD_NAMES와 같은 이름·순서), 버튼 문구, 아이콘 */
const fieldItems = (L: UiLabels) =>
  [
    ['type', L.fieldType, 'type'],
    ['pk', L.fieldPk, 'key'],
    ['nn', L.fieldNn, 'nn'],
    ['default', L.fieldDefault, 'default'],
    ['comment', L.fieldComment, 'description'],
  ] as const;

/** 툴바 안 팝업(패널·자동 배치 메뉴·검색 상자): 닫혀도 문서에 남고 안의 컨트롤은 roving 밖이다(design.md §8.2) */
const POPUPS =
  '[data-erd-toolbar-panel],[data-erd-tool-menu],[data-erd-search],[data-erd-plugin-command-list]';

/** roving 대상인 곳인가(팝업 안과 검색 결과 목록은 아니다) */
const roving = (node: Element): boolean =>
  node.closest(POPUPS) === null && node.closest('[data-erd-results]') === null;

/** 툴바 안 팝업 하나: 여는 단추와 상자 */
interface Popup {
  readonly button: HTMLButtonElement;
  readonly box: HTMLElement;
  /** 패널(보기·다이어그램)이면 단추 왼쪽 끝 기준으로 자리를 잡는다 */
  readonly panel: boolean;
  readonly onToggle: ((open: boolean) => void) | undefined;
}

// @MX:ANCHOR: [AUTO] 내장 툴바 생성 — 대응표 U-01~U-14·U-17~U-20의 UI 쪽 진입점(AC-UI-003 감시 기록이 이 부품의 공개 API 호출을 본다)
// @MX:REASON: 버튼 하나가 공개 API 함수 하나(execute는 명령 하나)를 부른다는 대응표 계약을 바꾸면 AC-UI-003 감시·재생 비교가 깨진다
export const createToolbar: UiPartFactory = (slot, editor, subscribe, context) => {
  const doc = slot.ownerDocument;
  const win = doc.defaultView as (Window & typeof globalThis) | null;
  const bus = busOf(editor);
  const L = bus.labels;
  const FIELDS = fieldItems(L);
  const readOnly = context.readOnly;
  const bar = el(doc, 'div', {
    'data-erd-part': 'toolbar',
    'data-erd-panel': true,
    role: 'toolbar',
    'aria-label': L.toolbar,
  });
  /** 구조를 바꾸는 동작: 읽기 전용이면 숨긴다 */
  const structural = <T extends HTMLElement>(node: T): T => {
    if (readOnly) node.hidden = true;
    return node;
  };
  const group = (label?: string, role?: string): HTMLElement =>
    el(doc, 'div', { 'data-erd-group': true, role, 'aria-label': label });
  let model: Schema = readModel(editor);

  // ── 팝업(design.md §8.2): 한 번에 하나만 열린다. 열 때 다른 팝업과 가져오기·내보내기 메뉴를 닫고 첫 컨트롤에 초점을 준다 ──
  let openPopup: Popup | null = null;
  const closePopup = (returnFocus: boolean): void => {
    const p = openPopup;
    if (!p) return;
    openPopup = null;
    p.box.hidden = true;
    p.button.setAttribute('aria-expanded', 'false');
    p.onToggle?.(false);
    if (returnFocus) p.button.focus();
  };
  /** 패널 자리: 단추 왼쪽 끝 기준, 툴바 자리 오른쪽 밖으로 나가면 오른쪽 끝에 맞춘다(CSSOM, REQ-UIH-018) */
  const place = (p: Popup): void => {
    if (!p.panel) return;
    const b = p.button.getBoundingClientRect();
    const r = bar.getBoundingClientRect();
    const s = slot.getBoundingClientRect();
    let left = b.left - r.left;
    const width = p.box.offsetWidth;
    if (s.width > 0 && r.left + left + width > s.right) left = s.right - r.left - width;
    p.box.style.left = `${left}px`;
  };
  const showPopup = (p: Popup): void => {
    closePopup(false);
    bus.closeMenu?.();
    commands.close(false);
    openPopup = p;
    p.box.hidden = false;
    p.button.setAttribute('aria-expanded', 'true');
    p.onToggle?.(true);
    place(p);
    // 첫 컨트롤: 라디오 묶음이면 고른 라디오(tabindex 0), 아니면 첫 활성 컨트롤
    const first =
      p.box.querySelector<HTMLElement>('[tabindex="0"]') ??
      [...p.box.querySelectorAll<HTMLElement>('button, select, input')].find(
        (e) => !(e as HTMLButtonElement).disabled && !e.closest('[hidden]'),
      );
    first?.focus();
  };
  const popup = (
    opener: HTMLButtonElement,
    box: HTMLElement,
    panel: boolean,
    onToggle?: (open: boolean) => void,
  ): void => {
    const p: Popup = { button: opener, box, panel, onToggle };
    box.hidden = true;
    box.id = uniqueDomId('toolbar-popup');
    opener.setAttribute('aria-expanded', 'false');
    opener.setAttribute('aria-controls', box.id);
    opener.addEventListener('click', () => {
      if (openPopup === p) closePopup(false);
      else showPopup(p);
    });
    // 첫 Escape는 이 팝업만 닫고 단추로 돌아간다. 넘침 메뉴 처리기에 닿지 않게 전파를 멈춘다(design.md §8.2, N6-05)
    box.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || isComposingKey(event, false)) return;
      event.preventDefault();
      event.stopPropagation();
      closePopup(true);
    });
    // 초점이 팝업과 그 단추 밖으로 나가면 닫는다. 새 초점이 없으면(창 전환 등) 닫지 않는다 — 바깥 누름은 pointerdown이 닫는다
    const onFocusOut = (event: FocusEvent): void => {
      const to = event.relatedTarget as Node | null;
      if (openPopup === p && to && !box.contains(to) && to !== opener) closePopup(false);
    };
    box.addEventListener('focusout', onFocusOut);
    opener.addEventListener('focusout', onFocusOut);
  };
  /** 패널 단추(보이는 글자 + 아이콘 + 펼침 표시, design.md §8.1). 글자 요소는 패널의 aria-labelledby 대상이다 */
  const panelButton = (label: string, iconName: IconName): HTMLButtonElement => {
    const node = button(doc, label, () => undefined, {
      title: label,
      'data-erd-panel-button': true,
      'aria-haspopup': 'dialog',
      'aria-expanded': 'false',
    });
    const text = el(doc, 'span', { 'data-erd-text': true, id: uniqueDomId('toolbar-text') }, label);
    node.replaceChildren(icon(doc, iconName), text, icon(doc, 'dropdown'));
    return node;
  };
  const panelBox = (kind: 'view' | 'diagram', opener: HTMLButtonElement): HTMLElement =>
    el(doc, 'div', {
      role: 'dialog',
      'data-erd-toolbar-panel': kind,
      'aria-labelledby': opener.querySelector('[data-erd-text]')?.id,
    });

  // ── 1 되돌리기, 2 클립보드 (테이블 추가·그룹 만들기는 아래 편집 도구 막대로 옮겼다, SPEC-CANVAS-001 §13) ──
  const history = group(L.groupHistory, 'group');
  const undoButton = structural(iconButton(doc, L.undo, 'undo', () => editor.undo()));
  const redoButton = structural(iconButton(doc, L.redo, 'redo', () => editor.redo()));
  history.append(showKey(undoButton, editor, 'undo'), showKey(redoButton, editor, 'redo'));
  const clipboard = group(L.groupClipboard, 'group');
  const copyButton = iconButton(doc, L.copy, 'copy', () => {
    const fragment = editor.copySelection();
    if (fragment) void win?.navigator.clipboard?.writeText(fragment.text).catch(() => undefined);
  });
  const pasteButton = structural(
    iconButton(doc, L.paste, 'paste', () => {
      const read = win?.navigator.clipboard?.readText();
      void read
        ?.then((text) => {
          if (text !== '') editor.paste(text);
        })
        .catch(() => undefined);
    }),
  );
  clipboard.append(showKey(copyButton, editor, 'copy'), showKey(pasteButton, editor, 'paste'));

  // ── 4 배치: 자동 배치 ▾ → 메뉴(전체·선택, design.md §8.1, §8.2 N6-01) ──
  const arrange = group(L.groupArrange, 'group');
  const layoutButton = structural(
    iconButton(doc, L.autoLayout, 'layout', () => undefined, { 'aria-haspopup': 'menu' }),
  );
  layoutButton.appendChild(icon(doc, 'dropdown'));
  layoutButton.id = uniqueDomId('toolbar-layout');
  // 메뉴 이름은 연 단추에서 가져온다(같은 aria-label을 둘 두면 이름으로 찾기가 모호하다)
  const layoutMenu = el(doc, 'div', {
    role: 'menu',
    'aria-labelledby': layoutButton.id,
    'data-erd-tool-menu': true,
  });
  const runLayout = (scope: RelayoutTarget): void => {
    editor.relayout(scope);
    if (openPopup?.box === layoutMenu) closePopup(true);
  };
  const layoutAll = iconButton(doc, L.layoutAll, 'layout', () => runLayout('all'), {
    role: 'menuitem',
    tabindex: -1,
  });
  const layoutSelection = iconButton(
    doc,
    L.layoutSelection,
    'layout-selected',
    () => runLayout('selection'),
    { role: 'menuitem', tabindex: -1 },
  );
  // 겹침 풀기(SPEC-LAYOUT-001 REQ-LAY-032, UI-003 §8.1 0.1.27): 선택이 없어도 켜져 있다(지금 탭의 겹친 표 모두)
  const layoutOverlaps = iconButton(doc, L.layoutOverlaps, 'tables', () => runLayout('overlaps'), {
    role: 'menuitem',
    tabindex: -1,
  });
  showKey(layoutAll, editor, 'layoutAll');
  showKey(layoutSelection, editor, 'layoutSelection');
  showKey(layoutOverlaps, editor, 'fixOverlaps');
  layoutMenu.append(layoutAll, layoutSelection, layoutOverlaps);
  arrange.append(layoutButton, layoutMenu);
  popup(layoutButton, layoutMenu, false);
  // 메뉴 키(저장소의 메뉴 규칙, ui/context-menu.ts): ↓·↑는 활성 항목 사이를 돌고 Home·End는 끝으로, 비활성 "선택"은 건너뛴다
  layoutMenu.addEventListener('keydown', (event) => {
    if (modified(event)) return;
    const enabled = [layoutAll, layoutSelection, layoutOverlaps].filter((b) => !b.disabled);
    const at = enabled.indexOf(event.target as HTMLButtonElement);
    const to = wrapIndex(event.key, at, enabled.length, 'y');
    if (to < 0) return;
    event.preventDefault();
    enabled[to]?.focus();
  });

  // ── 5 찾기: 검색 열기(누르면 검색 상자), 화면 맞춤 ──
  // 검색과 이동(design.md §4.1, SPEC-UI-004): 입력은 결과 목록만 고친다. 검색칸 ↓로 결과 목록에 들어가 ↑·↓·Home·End로 옮기고,
  // 결과 항목이 그렇게 초점을 받을 때와 누르거나 Enter로 고를 때 focusElement. 고르면 목록을 닫고 초점을 검색칸에 둔다.
  // 고른 뒤에는 Enter·Shift+Enter나 이전·다음 단추로 모든 결과를 돌아본다
  const find = group(L.groupFind, 'group');
  const searchButton = iconButton(doc, L.searchOpen, 'search', () => undefined);
  const searchBox = el(doc, 'div', { 'data-erd-search': true });
  const search = el(doc, 'input', {
    type: 'search',
    'aria-label': L.search,
    placeholder: L.search,
  });
  const results = el(doc, 'ul', { 'data-erd-results': true, 'aria-label': L.searchResults });
  results.hidden = true;
  let composing = false;
  /** 지금 목록의 결과(항목 단추와 같은 순서) */
  let found: SearchResult[] = [];
  /** 지금 보고 있는 결과의 자리. 아직 고르지 않았으면 -1 */
  let at = -1;
  const count = el(doc, 'span', { 'data-erd-count': true, role: 'status' });
  const setAt = (index: number): void => {
    at = index;
    count.textContent = search.value.trim() && `${at + 1}/${found.length}`;
    prev.disabled = next.disabled = found.length === 0;
  };
  // @MX:NOTE: [AUTO] 차례로 보기(2026-12-24 사용자 요청): 끝에서 반대쪽으로 돌고, 검색 뒤 지워졌거나 숨어 갈 수 없는 결과는 건너뛴다.
  // 훑기라 접힌 그룹을 펼치지 않는다(화살표 미리 보기와 같음). 펼치는 것은 choose뿐이다
  const step = (by: 1 | -1): void => {
    results.hidden = true;
    const n = found.length;
    // 갈 수 있는 결과를 만날 때까지 많아야 한 바퀴
    found.some(() => {
      setAt((Math.max(at, by < 0 ? 0 : -1) + by + n) % n);
      return editor.focusElement((found[at] as SearchResult).id);
    });
  };
  /** 이전·다음 단추. 화살표 글자는 문구 표의 키 기호(↑·↓)를 쓴다 */
  const stepButton = (label: string, key: string, by: 1 | -1): HTMLButtonElement => {
    const node = button(doc, label, () => step(by), { title: `${label} (${key})`, disabled: true });
    node.textContent = L.keySymbols[by < 0 ? 4 : 5] ?? '';
    return node;
  };
  const prev = stepButton(L.searchPrev, 'Shift+Enter', -1);
  const next = stepButton(L.searchNext, 'Enter', 1);
  // @MX:NOTE: [AUTO] 고르기만 접힌 그룹을 펼친다(SPEC-EDIT-001 DE6, 사용자 결정 D1). 화살표·Home·End 미리 보기(moveTo)는 훑기라 펼치면
  // 실행 취소 기록이 쌓이므로 focusElement만 부른다(접힌 그룹을 가리킴). 펼침은 updateGroup 하나라 실행 취소 한 번에 다시 접힌다. 읽기 전용이면 펼치지 않는다
  /** 고르기(검색칸 Enter, 항목 누름·Enter·Space): 초점을 검색칸에 두고 목록을 닫은 뒤 이동한다(REQ-SKB-007) */
  const choose = (r: SearchResult): void => {
    search.focus();
    results.hidden = true;
    if (!readOnly && r.kind !== 'group') {
      const m = readModel(editor);
      const gid = m.tables.find((t) => t.id === r.tableId)?.groupId;
      const group = m.groups.find((g) => g.id === gid);
      if (group && isFoldedNow(m, 'group', group))
        editor.execute(foldCommand(m, 'group', group.id, false));
    }
    setAt(found.indexOf(r));
    editor.focusElement(r.id);
  };
  /** 결과 항목 단추들과 단추의 요소 ID(감싼 li의 data-id) */
  const resultButtons = (): HTMLButtonElement[] => [...results.querySelectorAll('button')];
  const idOf = (node: Element): string => (node.parentElement as HTMLElement).dataset.id as string;
  const moveTo = (node: HTMLButtonElement): void => {
    node.focus();
    // @MX:WARN: [AUTO] 화살표·Home·End로 옮길 때만 여기서 focusElement를 부른다. 결과 단추에 일반 focus 듣개를 달아 옮기지 말 것
    // @MX:REASON: Chromium은 누를 때 단추에 초점을 주므로 focus 듣개로 부르면 누름 한 번에 focusElement가 두 번 불린다(AC-SKB-007 (6)). 누름·Enter는 choose 경로다
    setAt(resultButtons().indexOf(node));
    editor.focusElement(idOf(node));
  };
  /** 찾을 이름들과 그것을 만든 모델. 모델이 바뀌면 객체가 새것이라 글자마다 다시 만들지 않는다 */
  let named: { readonly from: Schema; readonly items: readonly SearchResult[] } | undefined;
  /** 보이는 테이블·그룹·컬럼의 이름(search()와 같은 기준) */
  const namesIn = (m: Schema): readonly SearchResult[] => {
    if (named?.from === m) return named.items;
    const area = m.subjectAreas.find((a) => a.id === m.view?.subjectAreaId);
    const inArea = area && new Set(area.tableIds);
    const tables = inArea ? m.tables.filter((t) => inArea.has(t.id)) : m.tables;
    const drawn = new Set(tables.map((t) => t.groupId));
    const result = (
      kind: SearchResult['kind'],
      tableId: string,
      { id, physicalName, logicalName }: Pick<Table, 'id' | 'physicalName' | 'logicalName'>,
    ): SearchResult => ({
      kind,
      id,
      tableId,
      physicalName,
      ...(logicalName === undefined ? {} : { logicalName }),
    });
    const items = [
      ...tables.map((t) => result('table', t.id, t)),
      ...m.groups
        .filter((g) => drawn.has(g.id))
        .map((g) => result('group', g.id, { id: g.id, physicalName: g.name })),
      ...tables.flatMap((t) => t.columns.map((c) => result('column', t.id, c))),
    ];
    named = { from: m, items };
    return items;
  };
  /** search()가 찾은 것에 느슨하게 맞는 이름을 더해 차례를 매긴다. 비슷하게 맞으면 테이블·그룹이 컬럼보다 먼저다 */
  const rank = (exact: SearchResult[]): SearchResult[] => {
    if (search.value.trim() === '') return [];
    const names = matchNames(
      namesIn(readModel(editor)),
      search.value,
      (r) => [r.physicalName, r.logicalName],
      (r) => (r.kind === 'column' ? 0.5 : 0),
    );
    const same = new Set(exact.map((r) => r.id));
    const first = names.filter((r) => same.has(r.id));
    for (const r of first) same.delete(r.id);
    // same에는 이제 이름이 아닌 것(캔버스 글)만 남았다
    const rest = exact.filter((r) => same.has(r.id));
    const done = new Set(first);
    return [...first, ...rest, ...names.filter((r) => !done.has(r))];
  };
  search.addEventListener('compositionstart', () => (composing = true));
  search.addEventListener('compositionend', () => (composing = false));
  // @MX:NOTE: [AUTO] search()는 입력마다 정확히 한 번 — U-11 재생 계약(e2e/support/ui-m3-harness.ts replay)이 기록된 search 호출을 되풀이해
  // 마지막 반환을 비교한다. 소속 테이블 이름은 search를 다시 부르지 않고 툴바의 모델 사본(model)에서 tableId로 찾는다(REQ-SKB-009)
  // 목록 차례(2026-12-24 사용자 요청): 그대로 맞는 이름, 캔버스 글, 느슨하게 맞는 이름(글자 차례·오타·초성, name-match.ts). 이름끼리는 잘 맞는 것부터.
  // 메모·도형·글자는 글이 길어 느슨하게 찾으면 아무 말에나 걸리므로 search()가 찾은 것만 쓴다
  search.addEventListener('input', () => {
    found = rank(editor.search(search.value));
    const owners = new Map(model.tables.map((t) => [t.id, t]));
    results.replaceChildren(
      ...found.slice(0, RESULT_ROWS).map((r) => {
        const item = el(doc, 'li', { 'data-id': r.id });
        const text =
          r.logicalName === undefined ? r.physicalName : `${r.logicalName} (${r.physicalName})`;
        // 컬럼 결과의 소속 테이블 이름(논리명, 없으면 물리명). 모델 사본에 없으면 두지 않는다(REQ-SKB-010·011). 그룹 결과는 "그룹"(REQ-EDIT-012)
        const table = r.kind === 'column' ? owners.get(r.tableId) : undefined;
        // 캔버스 물건 결과는 종류 이름(메모·도형·글자, SPEC-CANVAS-001 REQ-CAN-021)
        const owner = table
          ? (table.logicalName ?? table.physicalName)
          : r.kind === 'group'
            ? L.group
            : r.kind === 'note'
              ? L.toolNote
              : r.kind === 'shape'
                ? L.toolShape
                : r.kind === 'text'
                  ? L.toolText
                  : '';
        const node = button(doc, owner ? `${text}, ${owner}` : text, () => choose(r), {
          tabindex: -1,
        });
        node.replaceChildren(el(doc, 'span', { 'data-erd-result': true }, text));
        // 사이 공백: 보이는 글자가 접근 이름에 들어 있게 한다(WCAG 2.5.3, axe label-content-name-mismatch). flex 안이라 그려지지 않는다
        if (owner) node.append(' ', el(doc, 'span', { 'data-erd-owner': true }, owner));
        item.appendChild(node);
        return item;
      }),
    );
    if (found.length > RESULT_ROWS)
      results.append(el(doc, 'li', { 'data-erd-area-narrow': true }, L.areaNarrow));
    results.hidden = found.length === 0;
    setAt(-1);
  });
  search.addEventListener('keydown', (event) => {
    if (isComposingKey(event, composing)) return;
    if (event.key === 'Enter') {
      // 입력한 뒤 첫 Enter는 첫 결과를 고르고, 그다음부터는 다음(Shift면 이전) 결과로 돈다
      if (at < 0 && found[0] && !event.shiftKey) choose(found[0]);
      else step(event.shiftKey ? -1 : 1);
    } else if (event.key === 'Escape') {
      results.hidden = true;
    } else if (event.key === 'ArrowDown' && found.length > 0 && !modified(event)) {
      // 닫힌 목록이면 보던 결과에서 다시 연다
      event.preventDefault();
      results.hidden = false;
      const list = resultButtons();
      moveTo(list[Math.min(Math.max(at, 0), list.length - 1)] as HTMLButtonElement);
    }
  });
  // @MX:NOTE: [AUTO] 결과 목록 키: ↑·↓·Home·End는 끝에서 멈추고(돌지 않음) 첫 항목의 ↑는 검색칸으로, Escape는 목록만 닫고 검색칸으로 가며
  // 전파를 멈춘다(상자 처리기가 상자를 닫지 않게, SPEC-UI-003 N6-05 개정 T1). 기본 동작은 초점이 옮길 때만 막고, 조합 중·수정 키는 거른다
  // (수정 키 + Escape는 상자 처리기로 올라가 지금처럼 상자를 닫는다). Enter·Space는 단추 기본 동작(click → choose)에 맡긴다
  // @MX:SPEC: SPEC-UI-004
  results.addEventListener('keydown', (event) => {
    const list = resultButtons();
    const at = list.indexOf(event.target as HTMLButtonElement);
    if (at < 0 || isComposingKey(event, false) || modified(event)) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      search.focus();
      results.hidden = true;
      return;
    }
    const to =
      { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: list.length - 1 }[event.key] ?? at;
    if (to === at || to === list.length) return;
    event.preventDefault();
    const next = list[to];
    if (next) moveTo(next);
    else search.focus();
  });
  searchBox.append(icon(doc, 'search'), search, count, prev, next, results);
  popup(searchButton, searchBox, false);
  const fit = showKey(
    iconButton(doc, L.fitAll, 'fit', () => editor.fitAll()),
    editor,
    'fitAll',
  );
  find.append(searchButton, searchBox, fit);

  // ── 보기 패널: 이름(radiogroup), 보이는 칸, 표기법(radiogroup), 그림자, 어두운 테마 ──
  // 라디오 묶음(WAI-ARIA 라디오 그룹 패턴, design.md §8.2 R4-08): 패널이 닫혀 있으면 라디오는 모두 tabindex -1, 열려 있으면 고른 라디오만 0.
  // 방향키는 옮기는 즉시 고르고 끝에서 반대쪽으로 돈다. Space·Enter는 초점 라디오를 고른다(이미 골랐으면 호출 없음)
  let viewOpen = false;
  const radios = (
    label: string,
    items: readonly (readonly [string, string, IconName])[],
    pick: (value: string) => void,
  ): { node: HTMLElement; set: (value: string) => void; tabs: () => void } => {
    const node = group(label, 'radiogroup');
    const buttons: HTMLButtonElement[] = [];
    const tabs = (): void => {
      for (const b of buttons)
        b.tabIndex = viewOpen && b.getAttribute('aria-checked') === 'true' ? 0 : -1;
    };
    const set = (value: string): void => {
      for (const b of buttons) b.setAttribute('aria-checked', String(b.dataset.value === value));
      tabs();
    };
    const choose = (b: HTMLButtonElement): void => {
      if (b.getAttribute('aria-checked') === 'true') return;
      const value = b.dataset.value ?? '';
      pick(value);
      set(value);
    };
    for (const [value, text, name] of items) {
      const b = iconButton(doc, text, name, () => choose(b), {
        role: 'radio',
        'data-value': value,
        tabindex: -1,
      });
      buttons.push(b);
      node.appendChild(b);
    }
    node.addEventListener('keydown', (event) => {
      if (modified(event)) return;
      const at = buttons.indexOf(event.target as HTMLButtonElement);
      if (at < 0) return;
      const n = buttons.length;
      let to: number;
      if (event.key === 'ArrowRight' || event.key === 'ArrowDown') to = (at + 1) % n;
      else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') to = (at - 1 + n) % n;
      else if (event.key === ' ' || event.key === 'Enter') to = at;
      else return;
      event.preventDefault();
      const b = buttons[to] as HTMLButtonElement;
      b.focus();
      choose(b);
    });
    return { node, set, tabs };
  };
  const names = radios(
    L.names,
    [
      ['logical', L.namesLogical, 'logical'],
      ['physical', L.namesPhysical, 'physical'],
      ['both', L.namesBoth, 'both'],
    ],
    (v) => editor.setView({ names: v as 'logical' }),
  );
  const notation = radios(
    L.notation,
    [
      ['ie', L.notationIe, 'ie'],
      ['idef1x', L.notationIdef1x, 'idef'],
    ],
    (v) => editor.setView({ notation: v as 'ie' }),
  );
  // 이름을 붙인 묶음은 role=group이어야 aria-label이 읽힌다(이름 없는 div에는 aria-label을 쓸 수 없다, axe aria-prohibited-attr)
  const fields = group(L.fields, 'group');
  const fieldButtons = FIELDS.map(([name, text, iconName]) => {
    const b = iconButton(
      doc,
      text,
      iconName,
      () => {
        const on = new Set(editor.getView().visibleFields);
        if (on.has(name)) on.delete(name);
        else on.add(name);
        editor.setView({ visibleFields: FIELDS.map(([f]) => f).filter((f) => on.has(f)) });
      },
      { 'aria-pressed': 'false', 'data-value': name },
    );
    fields.appendChild(b);
    return b;
  });
  const sides = iconButton(
    doc,
    L.relationshipSides,
    'sides',
    () => editor.setView({ relationshipSides: !editor.getView().relationshipSides }),
    { 'aria-pressed': 'false' },
  );
  const relNames = iconButton(
    doc,
    L.relationshipLabels,
    'line-name',
    () => editor.setView({ relationshipLabels: !editor.getView().relationshipLabels }),
    { 'aria-pressed': 'false' },
  );
  const shadow = iconButton(
    doc,
    L.shadow,
    'shadow',
    () => editor.setView({ tableShadow: !editor.getView().tableShadow }),
    { 'aria-pressed': 'false' },
  );
  // 테마: 화면 읽기 이름은 "어두운 테마" 켜기·끄기(aria-pressed), 아이콘·마우스 설명은 바꿀 테마(밝으면 달·어두운 테마, 어두우면 해·밝은 테마)
  const theme = iconButton(
    doc,
    L.darkTheme,
    'dark',
    () => {
      editor.setTheme(editor.getTheme() === 'dark' ? 'light' : 'dark');
      for (const listener of [...bus.themeListeners]) listener();
    },
    { 'aria-pressed': 'false' },
  );
  const look = group();
  look.append(sides, relNames, shadow, theme);
  const viewButton = panelButton(L.viewPanel, 'eye');
  const viewBox = panelBox('view', viewButton);
  viewBox.append(names.node, fields, notation.node, look);
  popup(viewButton, viewBox, true, (open) => {
    viewOpen = open;
    names.tabs();
    notation.tabs();
  });

  // ── 대상 DB(툴바 바로 위)와 다이어그램 패널(지금은 내용이 없어 단추를 숨긴다) ──
  // 대상 DB 선택기 (SPEC-DB-001 design.md §6.4, U-40·F-31): 지정 안 함 + 다섯 DB. 모델 대상이 다섯 밖의 값이면 맨 위에
  // "알 수 없음: <값>" 항목을 선택된 상태로 두고, 그 항목을 고르는 것은 값을 바꾸지 않는다(REQ-DB-009 보존)
  const targetSelect = el(doc, 'select', {
    'aria-label': L.targetDb,
    title: L.targetDb,
    disabled: readOnly,
  });
  /** 선택 상자 감싸개: 기본 펼침 화살표 대신 dropdown 아이콘 */
  const selectBox = (select: HTMLSelectElement): HTMLElement => {
    const box = el(doc, 'span', { 'data-erd-select': true });
    box.append(select, icon(doc, 'dropdown'));
    return box;
  };
  /** 맨 위 "알 수 없음" 항목을 보이는 중인가(항목 값은 모르는 값 그대로라 빈 글자일 수도 있어 차례로 가린다) */
  let unknownTarget = false;
  targetSelect.addEventListener('change', () => {
    if (readOnly || (unknownTarget && targetSelect.selectedIndex === 0)) return;
    const value = targetSelect.value;
    editor.execute({ type: 'updateSchema', set: { target: value === '' ? undefined : value } });
  });

  // 대상 DB는 패널 단추와 같은 단계에 둔다(2026-12-22 사용자 결정). 좁으면 이름표를 숨긴다(data-erd-compact)
  const target = el(doc, 'label', { 'data-erd-target': true });
  target.append(el(doc, 'span', { 'data-erd-text': true }, L.targetDb), selectBox(targetSelect));
  // 다이어그램 패널에 넣을 메뉴가 생기면 diagramBox에 붙인다. 비어 있는 동안 단추는 숨는다
  const diagramButton = panelButton(L.diagramPanel, 'tables');
  const diagramBox = panelBox('diagram', diagramButton);
  diagramButton.hidden = diagramBox.childElementCount === 0;
  popup(diagramButton, diagramBox, true);

  // ── 파일: 가져오기·내보내기 메뉴를 연다. 내장 메뉴이거나 호스트 부품일 때 만든다(SPEC-UI-002 DD7, REQ-UIH-011, SPEC-UI-003 개정 W4) ──
  // aria-controls는 메뉴가 열 때 단다(툴바가 메뉴보다 먼저 만들어져 메뉴 요소 ID를 아직 모른다)
  const fileButton = bus.menuBuiltin || bus.menuHost ? panelButton(L.filePanel, 'transfer') : null;
  fileButton?.addEventListener('click', () => {
    closePopup(false);
    commands.close(false);
    bus.toggleMenu?.(fileButton);
  });

  // ── 플러그인 명령 묶음(SPEC-PLUGIN-002 design.md §5.5): 명령이 하나라도 있을 때만 패널 단추 뒤에 "플러그인" 단추 하나. 목록은 파일 메뉴와
  // 같은 공통 팝업(menu.ts popup)이다. 넘침에서는 패널 단추처럼 툴바에 남고 좁으면 글자를 숨긴다(data-erd-compact). 고르면 목록을 닫고
  // (초점은 이 단추) 단독 선택 대상으로 부른다 ──
  const pluginButton = panelButton(L.pluginCommands, 'more');
  pluginButton.setAttribute('aria-haspopup', 'menu');
  pluginButton.setAttribute('data-erd-plugin-commands', '');
  const commandList = el(doc, 'div', {
    role: 'menu',
    'data-erd-pop': true,
    'data-erd-panel': true,
    'data-erd-plugin-command-list': true,
    'aria-labelledby': pluginButton.querySelector('[data-erd-text]')?.id,
    id: uniqueDomId('plugin-commands'),
  });
  commandList.hidden = true;
  const visibleCommands = () => pluginCommands(editor, 'toolbar', readOnly);
  const commands = menuPopup(
    commandList,
    commandList,
    () => {
      applyTheme(commandList, editor);
      commandList.replaceChildren(
        ...commandItems(
          doc,
          visibleCommands(),
          (c) => {
            const target = selectionTarget(editor);
            commands.close(true);
            c.run(target);
          },
          'menuitem',
        ).slice(1),
      );
    },
    () => commandList.replaceChildren(),
  );
  pluginButton.addEventListener('click', () => {
    if (!commandList.hidden) return commands.close(false);
    closePopup(false);
    bus.closeMenu?.();
    commands.open(pluginButton);
  });
  const syncCommands = (): void => {
    if (visibleCommands().length === 0) {
      commands.close(false);
      pluginButton.remove();
      commandList.remove();
    } else if (!pluginButton.isConnected) bar.insertBefore(pluginButton, viewBox);
    if (pluginButton.isConnected && !commandList.isConnected)
      bar.insertBefore(commandList, viewBox);
    batch.mark('layout');
  };

  // 넘침 메뉴: "더 보기" 버튼이 여닫는 세로 목록. 툴바 안에 있어 방향키 이동(roving)이 그 안까지 이어진다
  const overflow = el(doc, 'div', {
    'data-erd-overflow': true,
    role: 'group',
    'aria-label': L.more,
  });
  overflow.hidden = true;
  const setOpen = (open: boolean): void => {
    const was = !overflow.hidden;
    overflow.hidden = !open;
    more.setAttribute('aria-expanded', String(open));
    // 넘침 메뉴가 닫히면 한 번 다시 배치한다: 넓어질 때 초점 때문에 메뉴에 남긴 묶음이 돌아온다(design.md §8.3, N6-07)
    if (was && !open) batch.mark('layout');
  };
  const more = iconButton(
    doc,
    L.more,
    'more',
    () => {
      const open = overflow.hidden !== false;
      setOpen(open);
      if (open)
        items()
          .find((item) => overflow.contains(item))
          ?.focus();
    },
    { 'aria-haspopup': 'true', 'aria-expanded': 'false' },
  );
  more.hidden = true;
  overflow.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || isComposingKey(event, false)) return;
    event.preventDefault();
    setOpen(false);
    more.focus();
  });
  // 초점이 넘침 메뉴와 "더 보기" 밖으로 나가면 닫는다(포인터로 다른 곳을 누른 경우 포함)
  overflow.addEventListener('focusout', (event) => {
    const to = event.relatedTarget as Node | null;
    if (to !== more && !overflow.contains(to)) setOpen(false);
  });

  const groups = [history, clipboard, arrange, find];
  // 보이는 컨트롤이 하나도 없는 묶음은 숨긴다(design.md §8.1 R4-11: 읽기 전용의 만들기·되돌리기·배치)
  for (const g of groups) {
    const shown = [...g.querySelectorAll('button')].some(
      (b) => !b.closest('[hidden]') && roving(b),
    );
    if (!shown) g.hidden = true;
  }
  /** 묶음 사이 구분선(보이는 묶음 사이에만 보인다) */
  const separators = groups.slice(1).map(() => separator(doc));
  bar.append(history);
  groups.slice(1).forEach((g, i) => bar.append(separators[i] as HTMLElement, g));
  // 패널 단추 셋 뒤에 패널 상자, 맨 끝에 "더 보기"와 넘침 메뉴(오른쪽 끝 아래로 열리고 roving이 "더 보기"에서 메뉴 안으로 이어진다)
  bar.append(viewButton, diagramButton, target);
  if (fileButton) bar.append(fileButton);
  bar.append(viewBox, diagramBox, more, overflow);
  slot.appendChild(bar);
  const offTips = attachButtonTips(slot, bar, editor, 'below');

  // 팝업 밖을 누르면 닫는다(연 단추는 제 클릭으로 열고 닫는다)
  const onPointerDown = (event: Event): void => {
    const target = event.target as Node | null;
    const p = openPopup;
    if (!p || !target || p.box.contains(target) || p.button.contains(target)) return;
    closePopup(false);
  };
  doc.addEventListener('pointerdown', onPointerDown, true);

  // roving tabindex(design.md §4.1·§8.2): 방향키로 툴바 위 컨트롤 사이를 옮기고 툴바는 탭 순서에서 한 자리다. 팝업 안 컨트롤은 뺀다.
  // 비활성 컨트롤은 초점을 받을 수 없으므로 방향키 이동에서 뺀다(2026-11-21)
  const items = (): HTMLElement[] =>
    [...bar.querySelectorAll<HTMLElement>('button, select, input')].filter(
      (e) => roving(e) && !e.closest('[hidden]') && !(e as HTMLButtonElement).disabled,
    );
  const setCurrent = (current: HTMLElement): void => {
    // 숨은 컨트롤(닫힌 넘침 메뉴·읽기 전용)도 -1로 둔다: roving 버튼은 늘 보이는 하나다
    for (const item of bar.querySelectorAll<HTMLElement>('button, select, input')) {
      if (roving(item)) item.tabIndex = item === current ? 0 : -1;
    }
  };
  /** 지금 roving 컨트롤. 열린 패널의 tabindex=0 라디오는 빼고 찾는다(design.md §8.2 N5-01) */
  const current = (): HTMLElement | undefined =>
    [...bar.querySelectorAll<HTMLElement>('[tabindex="0"]')].find(roving);

  // ── 넘침(design.md §8.3) ──
  /** 메뉴에서 돌아오는 순서(되돌리기 → 클립보드 → 배치 → 찾기). 메뉴로는 뒤에서부터 간다. 만들기 묶음과 패널 단추는 남는다 */
  const movable = [history, clipboard, arrange, find];
  /** 메뉴에서 돌아올 때 그 앞에 넣을 요소(다음 묶음 앞의 구분선, 찾기는 "보기" 단추) */
  const anchors = new Map<HTMLElement, HTMLElement>([
    [history, separators[0] as HTMLElement],
    [clipboard, separators[1] as HTMLElement],
    [arrange, separators[2] as HTMLElement],
    [find, viewButton],
  ]);
  let moved = 0;
  const syncParts = (): void => {
    more.hidden = moved === 0;
    if (more.hidden) setOpen(false);
    let seen = false;
    for (const child of [...bar.children] as HTMLElement[]) {
      if (child.hasAttribute('data-erd-separator')) {
        const next = child.nextElementSibling as HTMLElement | null;
        child.hidden = !(seen && next !== null && groups.includes(next) && !next.hidden);
      } else if (groups.includes(child) && !child.hidden) seen = true;
    }
  };
  // @MX:WARN: [AUTO] 넘침 판정 — 열린 팝업은 잴 동안만 CSSOM으로 position:fixed로 바꿔 내용 폭에서 뺀다(숨기면 안의 초점이 빠져 닫힌다)
  // @MX:REASON: 툴바 오른쪽으로 나간 절대 위치 팝업이 scrollWidth를 늘려 묶음이 불필요하게 "더 보기"로 간다(design.md §8.3 R4-10)
  const overflowing = (): boolean => {
    const open = [...bar.querySelectorAll<HTMLElement>(POPUPS)].filter((e) => !e.hidden);
    for (const e of open) e.style.position = 'fixed';
    const over = bar.scrollWidth > bar.clientWidth;
    for (const e of open) e.style.position = '';
    return over;
  };
  /** 초점이 든 단위: 초점이 든 컨트롤 또는 열린 자동 배치 메뉴·검색 상자를 품은 묶음 */
  const holdsFocus = (g: HTMLElement): boolean =>
    g.contains(doc.activeElement) ||
    [...g.querySelectorAll<HTMLElement>(POPUPS)].some((e) => !e.hidden);
  /** 넓어질 때: 메뉴 앞쪽 묶음부터 시험 삼아 넣어 보고 넘치면 되돌린다. 초점이 든 단위와 그 뒤 단위는 넣어 보지 않는다(N6-07) */
  const widen = (): void => {
    while (moved > 0) {
      const g = movable[movable.length - moved] as HTMLElement;
      if (holdsFocus(g)) return;
      bar.insertBefore(g, anchors.get(g) as HTMLElement);
      moved -= 1;
      syncParts();
      if (overflowing()) {
        overflow.prepend(g);
        moved += 1;
        syncParts();
        return;
      }
    }
  };

  // @MX:NOTE: [AUTO] 넘침 배치 — 넘치면 찾기 → 배치 → 클립보드 → 되돌리기 묶음을 하나씩 "더 보기" 메뉴로 보내고, 그래도 넘치면 패널 단추
  // 글자를 숨긴다(data-erd-compact). 넓어지면 반대 순서로 돌린다. 제자리 단위는 다시 넣지 않는다 — 초점이 든 부모를 다시 끼우면
  // 초점이 빠지고 그 안 팝업이 닫힌다(design.md §8.3 N5-06). 크기 변화(ResizeObserver·창 resize)와 넘침 메뉴 닫힘 프레임마다 다시 한다.
  // 만들기 묶음과 패널 단추 셋(보기·다이어그램·파일)은 넘침 메뉴로 가지 않고 툴바에 남는다(REQ-TED-020, plan.md §H.2)
  const layout = (): void => {
    syncParts();
    if (overflowing()) {
      while (moved < movable.length && overflowing()) {
        overflow.prepend(movable[movable.length - 1 - moved] as HTMLElement);
        moved += 1;
        syncParts();
      }
      if (overflowing()) bar.setAttribute('data-erd-compact', '');
    } else if (bar.hasAttribute('data-erd-compact')) {
      bar.removeAttribute('data-erd-compact');
      if (overflowing()) bar.setAttribute('data-erd-compact', '');
      else widen();
    } else widen();
    const now = current();
    if (!now || !items().includes(now)) setCurrent(items()[0] as HTMLElement);
  };
  bar.addEventListener('focusin', (event) => {
    const target = event.target as HTMLElement;
    if (items().includes(target)) setCurrent(target);
  });
  bar.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    const target = event.target as HTMLElement;
    // 글자 입력칸 안의 방향키는 커서 이동이다. 선택 상자는 위·아래로 값을 바꾸고 좌우는 툴바 이동이다(2026-11-21)
    if (target.tagName === 'INPUT') return;
    const list = items();
    const at = list.indexOf(target);
    if (at < 0) return;
    // 끝에서는 돌지 않고 멈춘다(design.md §8.2 N5-09: 마지막 컨트롤의 ArrowRight, 첫 컨트롤의 ArrowLeft)
    const next = list[at + (event.key === 'ArrowRight' ? 1 : -1)];
    event.preventDefault();
    if (!next) return;
    setCurrent(next);
    next.focus();
  });

  const syncView = (): void => {
    const v = editor.getView();
    names.set(v.names);
    notation.set(v.notation);
    const on = new Set(v.visibleFields);
    for (const b of fieldButtons)
      b.setAttribute('aria-pressed', String(on.has(b.dataset.value ?? '')));
    sides.setAttribute('aria-pressed', String(v.relationshipSides));
    relNames.setAttribute('aria-pressed', String(v.relationshipLabels));
    shadow.setAttribute('aria-pressed', String(v.tableShadow));
    const dark = editor.getTheme() === 'dark';
    theme.setAttribute('aria-pressed', String(dark));
    setIconButton(theme, dark ? 'light' : 'dark', dark ? L.lightTheme : L.darkTheme);
    applyTheme(bar, editor);
    syncTarget();
  };
  /** 대상 선택기를 모델 대상에 맞춘다(목록이 같으면 다시 만들지 않는다) */
  const syncTarget = (): void => {
    const value = model.target;
    unknownTarget = value !== undefined && !isDatabaseId(value);
    const options: string[][] = [
      ...(unknownTarget ? [[value as string, `${L.targetUnknown}: ${value as string}`]] : []),
      ['', L.targetNone],
      ...DATABASES.map((db) => [db, DATABASE_NAMES[db]]),
    ];
    const shown = [...targetSelect.options].map((o) => [o.value, o.textContent]);
    if (JSON.stringify(shown) !== JSON.stringify(options)) {
      targetSelect.replaceChildren(
        ...options.map(([v, text]) => el(doc, 'option', { value: v }, text)),
      );
    }
    targetSelect.selectedIndex = unknownTarget
      ? 0
      : options.findIndex(([v]) => v === (value ?? ''));
  };
  const syncSelection = (): void => {
    // 자동 배치 메뉴의 "선택"은 선택이 없으면 비활성(design.md §8.1)
    layoutSelection.disabled = editor.getSelection().length === 0;
  };

  /** 실행 취소·다시 실행 단추: 되돌릴 것·다시 실행할 것이 없으면 비활성. 초점이 꺼진 단추에 남지 않게 켜진 컨트롤로 옮긴다 */
  const syncHistory = (): void => {
    const source = bus.history ?? canvasToolChannel(bus.canvasHost);
    const focused = doc.activeElement;
    undoButton.disabled = source ? !source.canUndo() : false;
    redoButton.disabled = source ? !source.canRedo() : false;
    const now = current();
    if (now && items().includes(now)) return;
    const other = focused === undoButton ? redoButton : undoButton;
    const next = other.disabled ? items()[0] : other;
    if (!next) return;
    setCurrent(next);
    if (focused === undoButton || focused === redoButton) next.focus();
  };

  const batch = createFrameBatch(win, (flags) => {
    if (flags.has('model')) model = readModel(editor);
    syncView();
    syncHistory();
    if (flags.has('selection') || flags.has('model')) syncSelection();
    if (flags.has('layout')) layout();
  });
  syncView();
  syncHistory();
  syncSelection();
  syncCommands();
  setCurrent(items()[0] as HTMLElement);
  layout();
  const offs = [
    subscribe('change', () => batch.mark('model')),
    subscribe('selectionchange', () => batch.mark('selection')),
    pluginUi(editor).subscribe(syncCommands),
    () => commands.dispose(),
    offTips,
    ...(bus.history ? [bus.history.subscribe(() => batch.mark('model'))] : []),
  ];
  const onTheme = (): void => batch.mark('theme');
  bus.themeListeners.add(onTheme);
  const onResize = (): void => batch.mark('layout');
  win?.addEventListener('resize', onResize);
  const Observer = win?.ResizeObserver;
  const observer = Observer ? new Observer(onResize) : null;
  observer?.observe(slot);
  return () => {
    for (const off of offs) off();
    bus.themeListeners.delete(onTheme);
    doc.removeEventListener('pointerdown', onPointerDown, true);
    win?.removeEventListener('resize', onResize);
    observer?.disconnect();
    batch.dispose();
    bar.remove();
  };
};
