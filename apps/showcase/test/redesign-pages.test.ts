// 재설계로 생긴 페이지(홈, 플레이그라운드, 시작하기, 편집 가이드, 단축키)와 하위 목차 틀. happy-dom, 진짜 엔진(그리기 없음).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_KEYMAP, type ErdEditor } from '@erd-js/core';
import { erdAdapter, loadSchema } from '@erd-js/core/model';
import { LANGS, translate, type Lang } from '../src/i18n/i18n';
import type { PageContext, PageModule } from '../src/page';
import { loadShared, playgroundErd } from '../src/demos/playground-schema';
import { THEME_DEMOS } from '../src/demos/theme-demos';
import agents from '../src/pages/agents';
import editingGuide from '../src/pages/editing-guide';
import home from '../src/pages/home';
import playground from '../src/pages/playground';
import shortcuts, { keyText } from '../src/pages/shortcuts';
import start from '../src/pages/start';
import { aliasTarget, matchRoute } from '../src/router';
import { ROUTES, routeFor } from '../src/routes';
import { SECTION_LABEL, SITE } from '../src/site-map';
import { resetLoader, useStoppedLoader } from './viewer-loaders';

const ctx = (lang: Lang): PageContext => ({
  lang,
  t: (key) => translate(lang, key),
  navigate: () => undefined,
});

const mount = (page: PageModule, lang: Lang): { main: HTMLElement; cleanup: () => void } => {
  const main = document.createElement('main');
  document.body.append(main);
  return { main, cleanup: page.mount(main, ctx(lang)) };
};

const button = (main: HTMLElement, text: string): HTMLButtonElement => {
  const found = [...main.querySelectorAll('button')].find((b) => b.textContent === text);
  if (!found) throw new Error(`no button "${text}"`);
  return found;
};

/** 페이지가 만든 편집기를 잡는다(색 계획 따르기가 편집기를 받는다) */
const captureEditor = (): (() => ErdEditor) => {
  const follow = vi.spyOn(THEME_DEMOS.follow, 'run');
  return () => follow.mock.lastCall?.[0] as ErdEditor;
};

beforeEach(() => {
  useStoppedLoader();
  sessionStorage.clear();
  window.history.replaceState(null, '', '/');
});

afterEach(() => {
  resetLoader();
  vi.restoreAllMocks();
  document.body.replaceChildren();
  document.head.querySelectorAll('style[data-erd-js-ui]').forEach((s) => s.remove());
  window.history.replaceState(null, '', '/');
});

describe('home', () => {
  /** 홈은 글을 먼저 그리고 편집기 코드를 나중에 받는다 */
  const started = (main: HTMLElement): Promise<void> =>
    vi.waitFor(() => expect(main.querySelector('[data-erd-slot]')).not.toBeNull(), 10000);

  it('starts the editor by itself, with every built-in part, and removes it on cleanup', async () => {
    const { main, cleanup } = mount(home, 'en');
    expect(main.querySelector('h1')?.textContent).toBe('An ERD editor for your web page');
    await started(main);
    const slots = [...main.querySelectorAll<HTMLElement>('[data-erd-slot]')];
    expect(slots.map((s) => s.dataset.erdSlot)).toEqual(
      expect.arrayContaining(['toolbar', 'inspector', 'minimap']),
    );
    // 영어 사이트: 내장 UI 문구도 영어다
    expect(slots.map((s) => s.textContent).join(' ')).not.toMatch(/[가-힣]/);
    cleanup();
    expect(main.querySelectorAll('[data-erd-slot]')).toHaveLength(0);
  });

  it('starts nothing when the visitor leaves before the editor code arrives', async () => {
    const follow = vi.spyOn(THEME_DEMOS.follow, 'run');
    const { main, cleanup } = mount(home, 'ko');
    cleanup();
    await import('../src/demos/playground-editor');
    await Promise.resolve();
    expect(follow).not.toHaveBeenCalled();
    expect(main.querySelector('[data-erd-slot]')).toBeNull();
    expect(loadShared('ko')).toBeNull();
  });

  it('lets the wheel scroll the page until the editor is clicked, and again after a click outside', () => {
    const { main, cleanup } = mount(home, 'en');
    const host = main.querySelector('.erd-canvas') as HTMLElement;
    const reached = vi.fn();
    host.addEventListener('wheel', reached);
    // happy-dom의 WheelEvent는 ctrlKey를 받지 않아 직접 붙인다
    const wheel = (ctrlKey = false) =>
      host.dispatchEvent(Object.assign(new Event('wheel', { bubbles: true }), { ctrlKey }));
    const press = (target: Element) =>
      target.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    wheel();
    expect(reached).not.toHaveBeenCalled();
    expect((main.querySelector('.wheel-hint') as HTMLElement).hidden).toBe(false);
    // 확대·축소(Ctrl+휠, 핀치)는 클릭 전에도 편집기로 간다
    wheel(true);
    expect(reached).toHaveBeenCalledTimes(1);
    press(host);
    wheel();
    expect(reached).toHaveBeenCalledTimes(2);
    press(main.querySelector('h1') as Element);
    wheel();
    expect(reached).toHaveBeenCalledTimes(2);
    cleanup();
  });

  it('the full screen button opens the editor frame and moves focus to the canvas', async () => {
    Object.defineProperty(document, 'fullscreenEnabled', { value: true, configurable: true });
    const { main, cleanup } = mount(home, 'en');
    const frame = main.querySelector('.erd-frame') as HTMLElement;
    const request = vi.fn(() => Promise.resolve());
    frame.requestFullscreen = request;
    const focus = vi.spyOn(main.querySelector('.erd-canvas') as HTMLElement, 'focus');
    expect((main.querySelector('.home-fullscreen') as HTMLElement).hidden).toBe(false);
    button(main, 'View full screen').click();
    await vi.waitFor(() => expect(focus).toHaveBeenCalled());
    expect(request).toHaveBeenCalledTimes(1);
    cleanup();
    Reflect.deleteProperty(document, 'fullscreenEnabled');
  });

  it('carries an edit over to the playground, in the same language only', async () => {
    const editorOf = captureEditor();
    const { main, cleanup } = mount(home, 'ko');
    await started(main);
    editorOf().execute({ type: 'removeTable', tableId: 'product' });
    cleanup();
    expect(loadShared('ko')).not.toContain('table product');
    expect(loadShared('en')).toBeNull();
    const next = mount(playground, 'ko');
    expect(editorOf().serialize('erd')).not.toContain('table product');
    button(next.main, '예제 다시 불러오기').click();
    expect(editorOf().serialize('erd')).toContain('table product');
    next.cleanup();
  });
});

describe('playground', () => {
  it('the example reads without errors in both languages and lacks the customer relationship', () => {
    for (const lang of LANGS) {
      const { schema, errors } = loadSchema(playgroundErd(lang), erdAdapter);
      expect(errors).toEqual([]);
      expect(schema.relationships).toHaveLength(2);
      expect(schema.subjectAreas).toHaveLength(2);
    }
  });

  it('the address hash picks the task, and an unknown hash shows the first one', () => {
    window.history.replaceState(null, '', '/playground#style');
    const { main, cleanup } = mount(playground, 'en');
    const title = () => main.querySelector('.task-guide h2')?.textContent;
    expect(title()).toBe('Column style');
    expect(main.querySelector('[aria-current="step"]')?.getAttribute('href')).toBe('#style');
    window.history.replaceState(null, '', '/playground#nope');
    window.dispatchEvent(new Event('hashchange'));
    expect(title()).toBe('Relationships and FK columns');
    cleanup();
    window.history.replaceState(null, '', '/playground#style');
    window.dispatchEvent(new Event('hashchange'));
    expect(title()).toBe('Relationships and FK columns');
  });

  it('the model panel follows a new relationship and its undo', async () => {
    const editorOf = captureEditor();
    const { main, cleanup } = mount(playground, 'en');
    const text = () => main.querySelector('.model-check-text')?.textContent ?? '';
    const before = text();
    expect(before).toContain('table orders');
    expect(before).not.toContain('customer_id');
    const { ok } = editorOf().execute({
      type: 'addRelationship',
      relationship: {
        parentTableId: 'customer',
        childTableId: 'orders',
        identifying: false,
        parentCardinality: 'one',
        childCardinality: 'zeroOrMany',
      },
    });
    expect(ok).toBe(true);
    await vi.waitFor(() => expect(text()).toContain('customer_id'));
    editorOf().undo();
    await vi.waitFor(() => expect(text()).toBe(before));
    cleanup();
  });
});

describe('text pages', () => {
  const PAGES: readonly [string, PageModule][] = [
    ['/start', start],
    ['/start/agents', agents],
    ['/docs/editing', editingGuide],
  ];
  for (const [path, page] of PAGES) {
    it(`${path}: the same sections in both languages, each with a title and text, and no draft marks`, () => {
      const ids = LANGS.map((lang) => {
        const { main, cleanup } = mount(page, lang);
        const sections = [...main.querySelectorAll('section.doc-page-section')];
        for (const section of sections) {
          expect(section.querySelector('h2')?.textContent?.trim()).not.toBe('');
          expect(section.querySelector('p')?.textContent?.trim()).not.toBe('');
        }
        expect(main.textContent).not.toMatch(/시안|Draft|`/);
        cleanup();
        main.remove();
        return sections.map((s) => s.id);
      });
      expect(ids[0]?.length).toBeGreaterThan(0);
      expect(ids[0]).toEqual(ids[1]);
    });
  }

  it('/docs/shortcuts: shows every action of the default keymap once, with its keys', () => {
    for (const lang of LANGS) {
      const { main, cleanup } = mount(shortcuts, lang);
      const rows = [...main.querySelectorAll('.shortcut-table tr')];
      expect(rows).toHaveLength(Object.keys(DEFAULT_KEYMAP).length);
      const keys = [...main.querySelectorAll('kbd')].map((k) => k.textContent).sort();
      expect(keys).toEqual(Object.values(DEFAULT_KEYMAP).flat().map(keyText).sort());
      cleanup();
      main.remove();
    }
  });
});

describe('section pages', () => {
  it('show the list of their section, mark the current page, and head the page with its menu name', async () => {
    for (const route of ROUTES) {
      if (['home', 'playground', 'performance'].includes(route.section)) continue;
      const { main, cleanup } = mount(await route.load(), 'en');
      const nav = main.querySelector('.section-nav') as HTMLElement;
      expect(nav.getAttribute('aria-label')).toBe(SECTION_LABEL[route.section].en);
      expect([...nav.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(
        SITE.filter((e) => e.section === route.section).map((e) => e.path),
      );
      const current = [...nav.querySelectorAll('[aria-current="page"]')];
      expect(current.map((a) => a.getAttribute('href'))).toEqual([route.path]);
      expect(main.querySelector('h1')?.textContent).toBe(route.label.en);
      cleanup();
      main.remove();
    }
  }, 60000);
});

describe('links inside the site', () => {
  it('lead to a page, and to an existing part of the editing guide or playground', async () => {
    const guide = mount(editingGuide, 'en');
    const guideIds = [...guide.main.querySelectorAll('section[id]')].map((s) => s.id);
    guide.cleanup();
    guide.main.remove();
    const play = mount(playground, 'en');
    const taskIds = [...play.main.querySelectorAll('.task-list a')].map((a) =>
      (a.getAttribute('href') as string).slice(1),
    );
    const taskDocs: string[] = [];
    for (const id of taskIds) {
      window.history.replaceState(null, '', `/playground#${id}`);
      window.dispatchEvent(new Event('hashchange'));
      taskDocs.push(play.main.querySelector('.task-actions a')?.getAttribute('href') as string);
    }
    play.cleanup();
    play.main.remove();
    window.history.replaceState(null, '', '/');

    const hrefs = new Set(taskDocs);
    // 성능 쪽은 측정 준비를 피하려 뺀다(install-command.test.ts와 같다)
    for (const route of ROUTES.filter((r) => r.path !== '/performance')) {
      const { main, cleanup } = mount(await route.load(), 'en');
      // 내려받기 링크는 페이지가 아니라 파일로 간다(docs-pages.test.ts /vscode가 본다)
      for (const a of main.querySelectorAll('a[href^="/"]:not([download])'))
        hrefs.add(a.getAttribute('href') as string);
      cleanup();
      main.remove();
    }
    for (const href of hrefs) {
      const url = new URL(href, 'https://x.test');
      const target = new URL(aliasTarget(url.pathname, url.search, url.hash) ?? href, url);
      expect(matchRoute(target.pathname), href).not.toBeNull();
      const id = target.hash.slice(1);
      if (id && target.pathname === '/docs/editing') expect(guideIds, href).toContain(id);
      if (id && target.pathname === '/playground') expect(taskIds, href).toContain(id);
    }
    expect(routeFor('/nope')).toBeNull();
  }, 60000);
});
