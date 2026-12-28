// 공통 레이아웃: 머리(사이트 이름, 언어 전환, 페이지 메뉴), 본문 자리(main), 바닥글.
// 요소는 한 번만 만들고 언어가 바뀌면 문구만 바꾼다(언어 버튼의 키보드 초점을 잃지 않도록).
import { LANGS, type Lang, type MessageKey, type Translate } from './i18n/i18n';
import { menuTransition, type MenuEvent } from './nav-menu';
import { TOP_NAV, type Section } from './site-map';

const SVG_NS = 'http://www.w3.org/2000/svg';

export interface Layout {
  /** 페이지가 마운트되는 자리 */
  readonly main: HTMLElement;
  /** 지금 묶음의 메뉴 링크에 aria-current를 단다. 404면 null. 좁은 화면 메뉴가 열려 있으면 닫는다. */
  setActive(section: Section | null): void;
  /** 모든 문구, 언어 버튼 상태, <html lang>을 바꾼다 */
  applyLanguage(lang: Lang, t: Translate): void;
}

export interface LayoutOptions {
  readonly onSelectLanguage: (lang: Lang) => void;
}

type Binding = readonly [element: Element, key: MessageKey, attribute?: string];

const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  return node;
};

/** 사이트 표지: 엔터티 상자 하나와 거기서 뻗는 까마귀발(다(多) 쪽 관계) 선 */
const brandMark = (): SVGSVGElement => {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 32 20');
  svg.setAttribute('width', '32');
  svg.setAttribute('height', '20');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('brand-mark');
  const box = document.createElementNS(SVG_NS, 'rect');
  for (const [k, v] of Object.entries({ x: '1', y: '3', width: '13', height: '14', rx: '1.5' }))
    box.setAttribute(k, v);
  const band = document.createElementNS(SVG_NS, 'path');
  band.setAttribute('d', 'M1 8h13');
  const link = document.createElementNS(SVG_NS, 'path');
  link.setAttribute('d', 'M14 10h17M25 10l6-6M25 10l6 6M22 6v8');
  svg.append(box, band, link);
  return svg;
};

/** 메뉴 단추 표시: 엔터티 상자의 컬럼 줄 세 개 */
const menuIcon = (): SVGSVGElement => {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', '16');
  svg.setAttribute('height', '16');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('menu-icon');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', 'M2 4h12M2 8h12M2 12h12');
  svg.append(path);
  return svg;
};

export function createLayout(root: HTMLElement, { onSelectLanguage }: LayoutOptions): Layout {
  const bindings: Binding[] = [];
  const bind = <T extends Element>(element: T, key: MessageKey, attribute?: string): T => {
    bindings.push(attribute === undefined ? [element, key] : [element, key, attribute]);
    return element;
  };

  const skip = bind(el('a', 'skip-link'), 'skip.toMain');
  skip.href = '#main';

  // 머리 첫 줄: 사이트 이름 + 언어 전환
  const brand = el('a', 'brand');
  brand.href = '/';
  brand.append(brandMark(), bind(el('span', 'brand-name'), 'site.name'));

  const langGroup = bind(el('div', 'lang-switch'), 'lang.label', 'aria-label');
  langGroup.setAttribute('role', 'group');
  const langButtons = new Map<Lang, HTMLButtonElement>();
  for (const lang of LANGS) {
    const button = bind(el('button', 'lang-option'), lang === 'en' ? 'lang.en' : 'lang.ko');
    button.type = 'button';
    // 언어 이름은 그 언어로 읽히게 한다
    button.lang = lang;
    button.addEventListener('click', () => onSelectLanguage(lang));
    langButtons.set(lang, button);
    langGroup.append(button);
  }

  // 좁은 화면 메뉴 단추. 넓은 화면에서는 CSS가 숨기고 메뉴는 늘 보인다
  const toggle = el('button', 'menu-toggle');
  toggle.type = 'button';
  toggle.setAttribute('aria-controls', 'site-nav');
  toggle.append(menuIcon(), bind(el('span'), 'nav.menu'));

  const actions = el('div', 'site-bar-actions');
  actions.append(langGroup, toggle);
  const bar = el('div', 'site-bar');

  // 페이지 메뉴 한 줄: 상위 여섯(로고가 홈). 지금 묶음에 aria-current
  const nav = bind(el('nav', 'site-nav'), 'nav.label', 'aria-label');
  nav.id = 'site-nav';
  const navLinks = new Map<Section, HTMLAnchorElement>();
  const navLabels: [HTMLAnchorElement, (typeof TOP_NAV)[number]['label']][] = [];
  const list = el('ul', 'nav-list');
  for (const item of TOP_NAV) {
    const a = el('a', 'nav-link');
    a.href = item.path;
    navLinks.set(item.section, a);
    navLabels.push([a, item.label]);
    const li = el('li');
    li.append(a);
    list.append(li);
  }
  nav.append(list);

  let menuOpen = false;
  const applyMenu = (event: MenuEvent): void => {
    const next = menuTransition(menuOpen, event);
    menuOpen = next.open;
    toggle.setAttribute('aria-expanded', String(menuOpen));
    nav.dataset.open = String(menuOpen);
    if (next.focusToggle) toggle.focus();
  };
  applyMenu('navigate');
  toggle.addEventListener('click', () => applyMenu('toggle'));
  // 지금 페이지 링크를 눌러도 닫는다(라우터는 같은 경로면 다시 그리지 않아 setActive가 불리지 않는다)
  nav.addEventListener('click', (event) => {
    if (event.target instanceof Element && event.target.closest('a')) applyMenu('navigate');
  });
  root.ownerDocument.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && menuOpen) applyMenu('escape');
  });

  const header = el('header', 'site-header');
  const headerInner = el('div', 'site-header-inner');
  bar.append(brand, nav, actions);
  headerInner.append(bar);
  header.append(headerInner);

  const main = el('main', 'site-main');
  main.id = 'main';
  // 페이지를 옮긴 뒤 초점을 본문으로 옮길 수 있게 한다(화면 낭독기가 새 페이지를 처음부터 읽는다)
  main.tabIndex = -1;

  const footer = el('footer', 'site-footer');
  const footerText = el('p');
  const changelog = el('a', 'text-link');
  changelog.href = '/docs/changelog';
  const changelogText = el('span');
  footerText.append(bind(el('span'), 'footer.text'), ' · ', changelog);
  changelog.append(changelogText);
  footer.append(footerText);

  root.replaceChildren(skip, header, main, footer);

  return {
    main,
    setActive(section) {
      applyMenu('navigate');
      for (const [key, a] of navLinks) {
        if (key === section) a.setAttribute('aria-current', 'page');
        else a.removeAttribute('aria-current');
      }
    },
    applyLanguage(lang, t) {
      document.documentElement.lang = lang;
      for (const [element, key, attribute] of bindings) {
        if (attribute === undefined) element.textContent = t(key);
        else element.setAttribute(attribute, t(key));
      }
      for (const [a, label] of navLabels) a.textContent = label[lang];
      changelogText.textContent = lang === 'ko' ? '변경 이력' : 'Changelog';
      for (const [code, button] of langButtons) {
        button.setAttribute('aria-pressed', String(code === lang));
      }
    },
  };
}
