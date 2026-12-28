// 공통 레이아웃의 내비게이션 (AC-SITE-013, 2026-12 재설계): 한 줄 메뉴, 지금 묶음 표시, 언어 단추, 좁은 화면 메뉴 단추.
// happy-dom은 미디어 쿼리로 단추를 숨기지 않으므로 단추·속성 동작만 본다. 화면 폭별 모양은 브라우저 확인 대상이다.
import { afterEach, describe, expect, it } from 'vitest';
import { translate, type Lang } from '../src/i18n/i18n';
import { createLayout } from '../src/layout';
import { TOP_NAV } from '../src/site-map';

const setup = (lang: Lang = 'en', onSelectLanguage: (lang: Lang) => void = () => undefined) => {
  const root = document.createElement('div');
  document.body.append(root);
  const layout = createLayout(root, { onSelectLanguage });
  layout.applyLanguage(lang, (key) => translate(lang, key));
  const toggle = root.querySelector('.menu-toggle') as HTMLButtonElement;
  const nav = root.querySelector('.site-nav') as HTMLElement;
  return { root, layout, toggle, nav };
};

// 링크 클릭이 happy-dom 문서를 실제로 옮기지 않게 한다(사이트에서는 router.ts가 가로챈다)
const stopNavigation = (event: Event): void => event.preventDefault();
document.addEventListener('click', stopNavigation);

afterEach(() => {
  document.body.replaceChildren();
});

describe('site navigation', () => {
  it('lists the top sections in one row, named in the chosen language', () => {
    for (const lang of ['en', 'ko'] as const) {
      const { root } = setup(lang);
      const links = [...root.querySelectorAll('.site-nav .nav-link')];
      expect(links.map((a) => [a.getAttribute('href'), a.textContent])).toEqual(
        TOP_NAV.map((item) => [item.path, item.label[lang]]),
      );
      expect(root.querySelector('a.brand')?.getAttribute('href')).toBe('/');
      document.body.replaceChildren();
    }
  });

  it('marks the section of the current page, and none on the home and 404 pages', () => {
    const { root, layout } = setup();
    const current = () =>
      [...root.querySelectorAll('[aria-current="page"]')].map((a) => a.getAttribute('href'));
    layout.setActive('integrations');
    expect(current()).toEqual(['/integrations']);
    layout.setActive('docs');
    expect(current()).toEqual(['/docs']);
    layout.setActive('home');
    expect(current()).toEqual([]);
    layout.setActive(null);
    expect(current()).toEqual([]);
  });

  it('changes every text and the pressed language button when the language changes', () => {
    const chosen: Lang[] = [];
    const { root, layout } = setup('en', (lang) => chosen.push(lang));
    const option = (lang: Lang) =>
      root.querySelector(`.lang-option[lang="${lang}"]`) as HTMLButtonElement;
    expect(option('en').getAttribute('aria-pressed')).toBe('true');
    option('ko').click();
    expect(chosen).toEqual(['ko']);
    layout.applyLanguage('ko', (key) => translate('ko', key));
    expect(option('ko').getAttribute('aria-pressed')).toBe('true');
    expect(option('en').getAttribute('aria-pressed')).toBe('false');
    expect(document.documentElement.lang).toBe('ko');
    expect(root.querySelector('.site-footer a')?.textContent).toBe('변경 이력');
    expect(root.querySelector('.site-footer a')?.getAttribute('href')).toBe('/docs/changelog');
  });

  it('has no link to the private repository', () => {
    const { root } = setup();
    expect(root.querySelector('a[href*="github.com"]')).toBeNull();
  });

  it('has a menu toggle button that controls the page list', () => {
    const { toggle, nav } = setup('ko');
    expect(toggle.type).toBe('button');
    expect(toggle.textContent).toContain(translate('ko', 'nav.menu'));
    expect(toggle.getAttribute('aria-controls')).toBe(nav.id);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(nav.dataset.open).toBe('false');
  });

  it('opens and closes with the toggle', () => {
    const { toggle, nav } = setup();
    toggle.click();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(nav.dataset.open).toBe('true');
    toggle.click();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(nav.dataset.open).toBe('false');
  });

  it('Escape closes the open menu and returns focus to the toggle', () => {
    const { toggle, nav } = setup();
    toggle.click();
    (nav.querySelector('a') as HTMLAnchorElement).focus();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(toggle);
  });

  it('Escape while the menu is closed leaves focus alone', () => {
    const { toggle, nav } = setup();
    const link = nav.querySelector('a') as HTMLAnchorElement;
    link.focus();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(document.activeElement).toBe(link);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
  });

  it('closes when a link in the menu is chosen, including the current page', () => {
    const { toggle, nav, layout } = setup();
    layout.setActive('start');
    toggle.click();
    (nav.querySelector('a[href="/start"]') as HTMLAnchorElement).click();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
  });

  it('closes when the page changes', () => {
    const { toggle, layout } = setup();
    toggle.click();
    layout.setActive('formats');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
  });
});
