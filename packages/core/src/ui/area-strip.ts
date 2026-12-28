// 아래 탭 띠 (SPEC-AREA-001 REQ-AREA-014~017·021, design.md §4.1·§4.4·§6). "전체 | 영역… | +"를 루트 아래 32 px에 둔다.
// 탭 바꾸기는 setView({ subjectAreaId })(기록 없음), 만들기·이름·지우기·복제·순서는 공개 API execute 명령 하나(실행 취소 한 번)다.
// 탭마다 마지막 화면을 마운트 동안 기억하고(처음 가는 탭은 fitAll), 탭 메뉴와 테이블 목록(area-list.ts)은 띠 위에 뜬다.
import type { ErdEditor } from '../editor/types.js';
import type { SubjectArea, Viewport } from '../model/types.js';
import { openAreaList } from './area-list.js';
import { applyTheme, busOf } from './bus.js';
import { el, iconButton, isComposingKey, modified, uniqueDomId, wrapIndex } from './dom.js';
import { freeId, freeNumber, readModel } from './model.js';

/** "전체" 탭의 키 */
const ALL = '';
const KEYS = 'F2 Delete Alt+Shift+ArrowLeft Alt+Shift+ArrowRight';
/** 끌기로 보는 움직임(CSS px) */
const DRAG = 4;

// @MX:NOTE: [AUTO] 띠는 내장 툴바가 붙을 때만 mount.ts가 만든다(design.md §4.1). 숨김은 CSS([data-erd-ui-hide~="toolbar"])가 맡고,
// 바뀌는 항목은 읽기 전용이면 모두 아무것도 하지 않는다(탭 바꾸기만 된다, §6.2). 모든 키는 처리 뒤 preventDefault로 캔버스로 새지 않는다
/** 띠를 만든다. 넣기는 부르는 쪽(mount.ts)이 한다. dispose는 듣개·메뉴·목록을 뗀다 */
export function attachAreaStrip(
  canvasHost: HTMLElement,
  editor: ErdEditor,
  readOnly: boolean,
): { readonly strip: HTMLElement; readonly dispose: () => void } {
  const doc = canvasHost.ownerDocument;
  const L = busOf(editor).labels;
  const strip = el(doc, 'div', { 'data-erd-area-strip': true });
  const list = el(doc, 'div', {
    role: 'tablist',
    'aria-label': L.areaTabs,
    'aria-orientation': 'horizontal',
  });
  const add = iconButton(doc, L.areaAdd, 'plus', () => create(), { 'data-erd-area-add': true });
  add.hidden = readOnly;
  const menu = el(doc, 'div', {
    role: 'menu',
    'aria-label': L.areaMenu,
    'data-erd-area-menu': true,
    'data-erd-pop': true,
    'data-erd-panel': true,
  });
  menu.hidden = true;
  strip.append(list, add, menu);
  const ownId = canvasHost.id === '';
  if (ownId) canvasHost.id = uniqueDomId('canvas');

  const views = new Map<string, Viewport>();
  let drawn = '';
  let menuFor: string | null = null;
  let closeList: (() => void) | null = null;
  let drag: { key: string; x: number; y: number; moved: boolean } | null = null;
  let swallowClick = false;

  const areas = (): SubjectArea[] => readModel(editor).subjectAreas;
  const activeKey = (): string => editor.getView().subjectAreaId ?? ALL;
  const tabs = (): HTMLElement[] => [...list.querySelectorAll<HTMLElement>('[role="tab"]')];
  const tabOf = (key: string): HTMLElement | undefined =>
    tabs().find((t) => t.dataset.erdArea === key);
  const tabFrom = (target: EventTarget | null): HTMLElement | null =>
    target instanceof Element ? target.closest<HTMLElement>('[role="tab"]') : null;
  const focusTab = (key: string): void => (tabOf(key) ?? tabOf(activeKey()))?.focus();

  const render = (): void => {
    const active = activeKey();
    const all = areas();
    const next = JSON.stringify([active, all.map((a) => [a.id, a.name])]);
    if (next === drawn) return;
    drawn = next;
    const now = doc.activeElement;
    const had = now instanceof HTMLElement && list.contains(now) ? now.dataset.erdArea : undefined;
    // 탭은 div(role=tab)다: 이름이 사용자 문자열이라 내장 단추 문구 규칙(aria-label 한국어, labels.test)에 들지 않는다
    list.replaceChildren(
      ...[[ALL, L.areaAll], ...all.map((a) => [a.id, a.name])].map(([key = '', name = '']) =>
        el(
          doc,
          'div',
          {
            role: 'tab',
            'data-erd-area': key,
            title: name,
            'aria-selected': String(key === active),
            tabindex: key === active ? 0 : -1,
            'aria-controls': canvasHost.id,
            'aria-keyshortcuts': key === ALL ? undefined : KEYS,
          },
          name,
        ),
      ),
    );
    if (had !== undefined) focusTab(had);
  };

  /** 탭을 바꾼다: 지금 화면을 기억하고, 새 탭은 기억한 화면이나(처음이면) fitAll */
  const activate = (key: string): void => {
    const now = activeKey();
    if (key === now) return;
    views.set(now, editor.getViewport());
    editor.setView({ subjectAreaId: key === ALL ? null : key });
    if (activeKey() !== key) return;
    const saved = views.get(key);
    if (saved) editor.setViewport(saved);
    else editor.fitAll();
  };

  const create = (): void => {
    if (readOnly) return;
    const schema = readModel(editor);
    const n = freeNumber(
      schema.subjectAreas.map((a) => a.name),
      `${L.subjectAreaName} `,
    );
    const id = freeId(schema, `subject_area_${n}`);
    const area = { id, name: `${L.subjectAreaName} ${n}`, tableIds: [] };
    if (!editor.execute({ type: 'addSubjectArea', subjectArea: area }).ok) return;
    activate(id);
    openList(id);
  };

  // 탭에 물건이 있으면 지우기 전에 메뉴 자리에서 묻는다(SPEC-CANVAS-001 design.md §13.7, "물건 N개"). 물건이 없으면 지금처럼 바로 지운다.
  // 지우기는 그대로 removeSubjectArea 하나다(처리기가 그 탭 물건을 같은 명령에서 지우므로 실행 취소 한 번이 모두 되살린다)
  const remove = (key: string, confirmed = false): void => {
    if (readOnly || key === ALL) return;
    const objects = (readModel(editor).canvasObjects ?? []).filter((o) => o.area === key).length;
    if (objects > 0 && !confirmed) {
      askRemove(key, objects);
      return;
    }
    if (!editor.execute({ type: 'removeSubjectArea', subjectAreaId: key }).ok) return;
    views.delete(key);
    focusTab(activeKey());
  };

  /** 영역 key를 영역 차례 to 자리로 옮긴다(명령 하나) */
  const move = (key: string, to: number): void => {
    const all = areas();
    if (readOnly || to < 0 || to >= all.length || all[to]?.id === key) return;
    if (editor.execute({ type: 'moveSubjectArea', subjectAreaId: key, index: to }).ok)
      focusTab(key);
  };

  const duplicate = (key: string): void => {
    const schema = readModel(editor);
    const at = schema.subjectAreas.findIndex((a) => a.id === key);
    const src = schema.subjectAreas[at];
    if (readOnly || !src) return;
    const names = new Set(schema.subjectAreas.map((a) => a.name));
    let m = 2;
    while (names.has(`${src.name} ${m}`)) m++;
    const id = freeId(schema, src.id);
    const copy: SubjectArea = { ...src, id, name: `${src.name} ${m}`, tableIds: [...src.tableIds] };
    if (src.positions)
      copy.positions = Object.fromEntries(
        Object.entries(src.positions).map(([t, p]) => [t, { x: p.x, y: p.y }]),
      );
    if (!editor.execute({ type: 'addSubjectArea', subjectArea: copy, index: at + 1 }).ok) return;
    activate(id);
    focusTab(id);
  };

  /** 이름 편집기: 탭 자리에 입력칸. Enter·blur 확정, Escape 취소. 빈 이름·다른 영역과 같은 이름은 옛 이름 그대로 */
  const rename = (key: string): void => {
    const area = areas().find((a) => a.id === key);
    const tab = tabOf(key);
    if (readOnly || !area || !tab) return;
    const input = el(doc, 'input', { type: 'text', 'aria-label': L.areaRename, value: area.name });
    let done = false;
    const finish = (commit: boolean, refocus: boolean): void => {
      if (done) return;
      done = true;
      const name = input.value.trim();
      input.remove();
      tab.hidden = false;
      const taken = areas().some((a) => a.id !== key && a.name === name);
      if (commit && name !== '' && !taken && name !== area.name)
        editor.execute({ type: 'updateSubjectArea', subjectAreaId: key, set: { name } });
      if (refocus) focusTab(key);
    };
    input.addEventListener('keydown', (event) => {
      if (isComposingKey(event, false)) return;
      if (event.key !== 'Enter' && event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      finish(event.key === 'Enter', true);
    });
    input.addEventListener('blur', () => finish(true, false));
    tab.hidden = true;
    tab.after(input);
    input.focus();
    input.select();
  };

  const openList = (key: string, returnFocus = (): void => focusTab(key)): void => {
    closeMenu(false);
    closeList?.();
    closeList = openAreaList(strip, editor, key, readOnly, (refocus) => {
      closeList = null;
      if (refocus) returnFocus();
    });
  };
  const openTables = (): void => openList(activeKey(), () => canvasHost.focus());
  busOf(editor).openAreaTables = openTables;

  // ── 탭 메뉴(design.md §6.2): 이름 바꾸기·복제·지우기·테이블 넣기·빼기…. 모두 바꾸는 항목이라 읽기 전용·"전체"에서는 열지 않는다 ──
  const closeMenu = (refocus: boolean): void => {
    if (menu.hidden) return;
    menu.hidden = true;
    menu.replaceChildren();
    if (refocus && menuFor !== null) focusTab(menuFor);
    menuFor = null;
  };
  const openMenu = (key: string): void => {
    closeMenu(false);
    const tab = tabOf(key);
    if (readOnly || key === ALL || !tab) return;
    menuFor = key;
    const items: [string, () => void][] = [
      [L.areaMenuRename, () => rename(key)],
      [L.areaDuplicate, () => duplicate(key)],
      [L.areaDelete, () => remove(key)],
      [L.areaTables, () => openList(key)],
    ];
    menu.replaceChildren(
      ...items.map(([label, run], i) => {
        const item = el(doc, 'button', { type: 'button', role: 'menuitem', tabindex: i ? -1 : 0 });
        item.textContent = label;
        item.addEventListener('click', () => {
          closeMenu(false);
          run();
        });
        return item;
      }),
    );
    showMenu(tab);
  };
  const showMenu = (tab: HTMLElement): void => {
    applyTheme(menu, editor);
    menu.hidden = false;
    const left = tab.getBoundingClientRect().left - strip.getBoundingClientRect().left;
    menu.style.left = `${Math.max(0, Math.min(left, strip.clientWidth - menu.offsetWidth))}px`;
    menu.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  };
  /** 지우기 확인: 문장 하나와 확인·취소 두 항목. Escape·취소는 탭으로 돌아간다 */
  const askRemove = (key: string, objects: number): void => {
    closeMenu(false);
    const tab = tabOf(key);
    if (!tab) return;
    menuFor = key;
    const message = el(
      doc,
      'div',
      { 'data-erd-area-ask': true },
      `${L.areaDeleteAsk} ${L.areaDeleteObjects} ${objects}${L.areaDeleteObjectsUnit}`,
    );
    const ok = el(doc, 'button', { type: 'button', role: 'menuitem', tabindex: 0 }, L.areaConfirm);
    const cancel = el(
      doc,
      'button',
      { type: 'button', role: 'menuitem', tabindex: -1 },
      L.areaCancel,
    );
    ok.addEventListener('click', () => {
      closeMenu(false);
      remove(key, true);
    });
    cancel.addEventListener('click', () => closeMenu(true));
    menu.replaceChildren(message, ok, cancel);
    showMenu(tab);
  };
  menu.addEventListener('keydown', (event) => {
    const all = [...menu.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    const at = all.indexOf(doc.activeElement as HTMLElement);
    const to = wrapIndex(event.key, at, all.length, 'y');
    if (event.key === 'Escape' && !event.isComposing) closeMenu(true);
    else if (to < 0) return;
    else {
      all.forEach((b, i) => b.setAttribute('tabindex', i === to ? '0' : '-1'));
      all[to]?.focus();
    }
    event.preventDefault();
    event.stopPropagation();
  });

  // ── 키(design.md §6.2) ──
  list.addEventListener('keydown', (event) => {
    const tab = tabFrom(event.target);
    if (!tab || event.isComposing) return;
    const key = tab.dataset.erdArea ?? ALL;
    const all = tabs();
    const i = all.indexOf(tab);
    const arrow = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
    if (arrow !== 0 && event.altKey && event.shiftKey) {
      if (key !== ALL) move(key, i - 1 + arrow);
    } else if (modified(event)) return;
    else if (arrow !== 0) all[i + arrow]?.focus();
    else if (event.key === 'Home') all[0]?.focus();
    else if (event.key === 'End') all[all.length - 1]?.focus();
    else if (event.key === 'Enter' || event.key === ' ') activate(key);
    else if (event.key === 'F2') rename(key);
    else if (event.key === 'Delete') remove(key);
    else if ((event.key === 'F10' && event.shiftKey) || event.key === 'ContextMenu') openMenu(key);
    else return;
    event.preventDefault();
    event.stopPropagation();
  });
  // 초점이나 활성이 바뀌면 그 탭이 보이게(좁은 폭, design.md §4.4)
  list.addEventListener('focusin', (event) => {
    (event.target as HTMLElement).scrollIntoView?.({ inline: 'nearest', block: 'nearest' });
  });

  // ── 누르기·두 번 누르기·오른쪽 누르기·끌기 ──
  list.addEventListener('click', (event) => {
    const tab = tabFrom(event.target);
    if (swallowClick || !tab) return;
    activate(tab.dataset.erdArea ?? ALL);
  });
  list.addEventListener('dblclick', (event) => {
    const key = tabFrom(event.target)?.dataset.erdArea;
    if (key) rename(key);
  });
  list.addEventListener('contextmenu', (event) => {
    const tab = tabFrom(event.target);
    if (!tab) return;
    event.preventDefault();
    tab.focus();
    openMenu(tab.dataset.erdArea ?? ALL);
  });
  // 끄는 동안은 화면의 탭 차례만 바꿔 놓일 자리를 보이고, 모델은 놓을 때 한 번 바꾼다. 끄는 탭이 아니라 이웃을 옮겨야 초점이 남는다
  /** 끄는 탭을 x 자리로: 가운데가 x보다 왼쪽인 다른 영역 탭 수가 새 차례다. 끄는 탭이 없으면 -1 */
  const place = (key: string, x: number): number => {
    const all = tabs().slice(1);
    const tab = tabOf(key);
    if (!tab) return -1;
    const to = all.filter((other) => {
      const r = other.getBoundingClientRect();
      return other !== tab && r.left + r.width / 2 <= x;
    }).length;
    const at = all.indexOf(tab);
    if (to > at) tab.before(...all.slice(at + 1, to + 1));
    else tab.after(...all.slice(to, at));
    tab.setAttribute('data-erd-area-dragging', '');
    tab.scrollIntoView?.({ inline: 'nearest', block: 'nearest' });
    return to;
  };
  /** 마지막으로 본 포인터 가로 자리(놓음을 받지 못하면 여기서 놓는다) */
  let lastX = 0;
  const win = doc.defaultView;
  const onMove = (event: PointerEvent): void => {
    lastX = event.clientX;
    if (drag && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > DRAG)
      drag.moved = true;
    if (drag?.moved) place(drag.key, lastX);
  };
  /** 끌기 끝: drop이면 x에 놓는다. 끄는 중이 아니면 아무것도 하지 않는다 */
  const finishDrag = (x: number, drop: boolean): void => {
    doc.removeEventListener('pointermove', onMove);
    doc.removeEventListener('pointerup', onUp);
    doc.removeEventListener('pointercancel', onCancel);
    doc.removeEventListener('keydown', onEscape, true);
    win?.removeEventListener('blur', onBlur);
    const now = drag;
    drag = null;
    if (!now?.moved) return;
    swallowClick = true;
    if (drop) move(now.key, place(now.key, x));
    // 끌며 바꾼 탭 차례와 표시를 모델대로 되돌린다
    drawn = '';
    render();
  };
  const onUp = (event: PointerEvent): void => finishDrag(event.clientX, true);
  // 웹뷰(VS Code)는 마우스 놓음 대신 pointercancel·창 초점 잃음만 보내기도 한다: 마지막 점에서 놓는다. 터치 취소만 되돌린다
  const onCancel = (event: PointerEvent): void => finishDrag(lastX, event.pointerType !== 'touch');
  const onBlur = (): void => finishDrag(lastX, true);
  const onEscape = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || !drag?.moved) return;
    event.preventDefault();
    event.stopPropagation();
    finishDrag(lastX, false);
  };
  list.addEventListener('pointerdown', (event) => {
    swallowClick = false;
    // 앞 끌기의 놓음을 받지 못했다: 마지막 점에서 놓는다
    if (drag) finishDrag(lastX, true);
    const key = tabFrom(event.target)?.dataset.erdArea;
    if (readOnly || event.button !== 0 || !key) return;
    drag = { key, x: event.clientX, y: event.clientY, moved: false };
    lastX = event.clientX;
    doc.addEventListener('pointermove', onMove);
    doc.addEventListener('pointerup', onUp);
    doc.addEventListener('pointercancel', onCancel);
    doc.addEventListener('keydown', onEscape, true);
    win?.addEventListener('blur', onBlur);
  });
  // 메뉴 밖을 누르면 메뉴를 닫는다
  const onOutside = (event: Event): void => {
    if (!menu.contains(event.target as Node | null)) closeMenu(false);
  };
  doc.addEventListener('pointerdown', onOutside, true);

  const off = editor.on('change', render);
  render();
  return {
    strip,
    dispose: () => {
      off();
      closeList?.();
      if (busOf(editor).openAreaTables === openTables) busOf(editor).openAreaTables = null;
      doc.removeEventListener('pointerdown', onOutside, true);
      finishDrag(lastX, false);
      if (ownId) canvasHost.removeAttribute('id');
    },
  };
}
