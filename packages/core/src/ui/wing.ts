// 오른쪽 날개 (옵션 arrangement 'docked'). 속성 패널 자리 하나를 [속성 | 테이블 목록 | 호스트 탭…]으로 나누고, 툴바 오른쪽 끝 단추로 여닫는다.
// 선택이 바뀌어도 저절로 열리거나 닫히지 않는다(2027-01-01 사용자 결정). 속성 탭의 내용은 이 자리에 이미 붙은 속성 패널·플러그인 패널 모음이고
// 탭이 아닐 때는 CSS([data-erd-wing])로 숨긴다. 그래서 선택 알림(aria-live)은 계속된다.
import type { ErdEditor } from '../editor/types.js';
import { busOf } from './bus.js';
import { el, modified, wrapIndex } from './dom.js';
import { iconAction } from './panel-actions.js';
import type { IconName } from './icons.js';
import { createTableList } from './table-list.js';
import type { UiSubscribe, UiWingTab } from './types.js';

/** 속성 탭의 ID. 호스트 탭은 이 값과 'tables'를 쓰지 않는다 */
const PROPS = 'props';

/** 속성 패널 자리 slot을 날개로 만든다. 돌려준 함수를 부르면 떼고, 호스트 탭의 내용 요소는 문서에서 빼기만 한다 */
export function attachWing(
  slot: HTMLElement,
  root: HTMLElement,
  editor: ErdEditor,
  subscribe: UiSubscribe,
  hostTabs: readonly UiWingTab[],
  open: boolean,
  readOnly: boolean,
): () => void {
  const doc = slot.ownerDocument;
  const bus = busOf(editor);
  const L = bus.labels;
  const list = el(doc, 'div', { role: 'tablist', 'aria-label': L.wing });
  const page = el(doc, 'div');
  const tables = createTableList(page, editor, subscribe, readOnly);
  const all: UiWingTab[] = [];
  const tabs: HTMLElement[] = [];
  let now = PROPS;
  const put = (info: UiWingTab): void => {
    const tab = el(doc, 'button', { type: 'button', role: 'tab' }, info.title);
    tab.addEventListener('click', () => show(info.id));
    list.append(tab);
    info.content?.setAttribute('data-erd-wing-page', '');
    if (info.content) slot.append(info.content);
    all.push(info);
    tabs.push(tab);
  };
  /** 여닫이와 고른 탭을 화면에 맞춘다 */
  const sync = (): void => {
    slot.hidden = !open;
    slot.dataset.erdWing = now;
    root.toggleAttribute('data-erd-wing-open', open);
    bus.wingToggle?.setAttribute('aria-expanded', String(open));
    all.forEach(({ id, content }, i) => {
      const on = id === now;
      tabs[i]?.setAttribute('aria-selected', String(on));
      if (tabs[i]) tabs[i].tabIndex = on ? 0 : -1;
      if (content) content.hidden = !on;
    });
  };
  /** 탭을 보인다(닫혀 있으면 연다). 모르는 탭이면 false */
  const show = (id: string): boolean => {
    const tab = all.find((t) => t.id === id);
    if (!tab) return false;
    const shown = open && now === id;
    now = id;
    open = true;
    sync();
    if (!shown) tab.onShow?.();
    return true;
  };
  const toggle = (): void => {
    if (!open) {
      show(now);
      return;
    }
    const had = slot.contains(doc.activeElement);
    open = false;
    sync();
    if (had) bus.canvasHost?.focus();
  };
  list.addEventListener('keydown', (event) => {
    const to = wrapIndex(event.key, tabs.indexOf(event.target as HTMLElement), tabs.length, 'x');
    if (to < 0 || modified(event)) return;
    event.preventDefault();
    tabs[to]?.focus();
  });
  slot.prepend(list);
  for (const info of [
    { id: PROPS, title: L.wingProps, content: null },
    { id: 'tables', title: L.wingTables, content: page, onShow: tables.show },
    ...hostTabs,
  ])
    put(info);
  const add = (info: UiWingTab, mark?: IconName): (() => void) => {
    put(info);
    sync();
    const shown = (): boolean => open && now === info.id;
    const opener =
      mark && iconAction(doc, info.title, mark, () => void (shown() ? toggle() : show(info.id)));
    opener?.setAttribute('data-erd-panel-button', '');
    if (opener) bus.wingToggle?.before(opener);
    return () => {
      const at = all.indexOf(info);
      if (at < 0) return;
      all.splice(at, 1);
      tabs.splice(at, 1)[0]?.remove();
      info.content?.remove();
      opener?.remove();
      if (now === info.id) now = PROPS;
      sync();
    };
  };
  bus.wing = { show, toggle, add };
  sync();
  return () => {
    bus.wing = null;
    root.removeAttribute('data-erd-wing-open');
    tables.dispose();
    for (const { content } of all.splice(0)) content?.remove();
    list.remove();
  };
}

/**
 * 오른쪽 날개의 탭을 연다(닫혀 있으면 날개도 연다): `'props'`(속성), `'tables'`(테이블 목록) 또는 호스트가 `wingTabs`로 넣은 탭 ID.
 * 날개가 없거나(`arrangement: 'floating'`) 모르는 탭이면 false
 */
export const showWingTab = (editor: ErdEditor, id: string): boolean =>
  busOf(editor).wing?.show(id) ?? false;

/**
 * 오른쪽 날개에 탭을 더한다(에디터를 만든 뒤에도 된다). icon을 주면 툴바의 날개 단추 앞에 그 탭을 여닫는 단추도 둔다.
 * 떼는 함수를 돌려준다. 날개가 없으면(`arrangement: 'floating'` 등) null
 */
export const addWingTab = (
  editor: ErdEditor,
  tab: UiWingTab & { readonly icon?: IconName },
): (() => void) | null => busOf(editor).wing?.add(tab, tab.icon) ?? null;
