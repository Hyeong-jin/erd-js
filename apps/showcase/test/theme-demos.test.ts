// 다이어그램 편집기가 브라우저의 밝음·어두움 설정을 따른다(SPEC-SITE-003 M4 F-06). 사이트 색(REQ-DOC-006)은 CSS가 따르고,
// WebGL로 그리는 편집기는 엔진 테마라 페이지가 setTheme으로 맞춘다. happy-dom의 matchMedia를 바꿀 수 있는 대역으로 바꿔 잰다.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ErdEditor } from '@erd-js/core';
import { MARKDOWN_DEMOS } from '../src/demos/markdown-demos';
import { THEME_DEMOS } from '../src/demos/theme-demos';
import { translate, type Lang } from '../src/i18n/i18n';
import type { PageContext } from '../src/page';
import { resetLoader, useStoppedLoader } from './viewer-loaders';
import { FEATURE_PATHS } from './expected-routes';
import { loadPageModule } from './page-modules';

const QUERY = '(prefers-color-scheme: dark)';

/** 바꿀 수 있는 가짜 색 계획(MediaQueryList 대역) */
const fakeScheme = (dark: boolean) => {
  let listener: (() => void) | null = null;
  const mql = {
    matches: dark,
    media: QUERY,
    addEventListener: vi.fn((_type: string, fn: () => void) => {
      listener = fn;
    }),
    removeEventListener: vi.fn((_type: string, fn: () => void) => {
      if (listener === fn) listener = null;
    }),
  };
  const matchMedia = vi
    .spyOn(window, 'matchMedia')
    .mockReturnValue(mql as unknown as MediaQueryList);
  return {
    matchMedia,
    change(next: boolean): void {
      mql.matches = next;
      listener?.();
    },
    listening: (): boolean => listener !== null,
  };
};

const ctx = (lang: Lang): PageContext => ({
  lang,
  t: (key) => translate(lang, key),
  navigate: () => undefined,
});

const mount = async (path: string): Promise<{ main: HTMLElement; cleanup: () => void }> => {
  const page = await loadPageModule(path);
  const main = document.createElement('main');
  document.body.append(main);
  return { main, cleanup: page.mount(main, ctx('en')) };
};

afterEach(() => {
  resetLoader();
  vi.restoreAllMocks();
  document.body.replaceChildren();
  document.head.querySelectorAll('style[data-erd-js-ui]').forEach((s) => s.remove());
});

describe('the follow-the-colour-scheme demo', () => {
  it('applies the current scheme at once, follows changes, and stops on cleanup', () => {
    const scheme = fakeScheme(true);
    const editor = { setTheme: vi.fn() };
    const applied = vi.fn();
    const stop = THEME_DEMOS.follow.run(editor, applied);
    expect(scheme.matchMedia).toHaveBeenCalledWith(QUERY);
    expect(editor.setTheme).toHaveBeenLastCalledWith('dark');
    expect(applied).toHaveBeenLastCalledWith('dark');
    scheme.change(false);
    expect(editor.setTheme).toHaveBeenLastCalledWith('light');
    expect(applied).toHaveBeenLastCalledWith('light');
    stop();
    expect(scheme.listening()).toBe(false);
    scheme.change(true);
    expect(editor.setTheme).toHaveBeenCalledTimes(2);
  });
});

/** 다이어그램 편집기를 만드는 페이지(데모 run이 편집기를 안에서 만드는 React·마크다운·성능 쪽은 빠짐 — PRESERVE) */
const FOLLOWING_PAGES = [
  '/built-in-ui',
  '/data-formats',
  '/db-ddl',
  '/fit-view',
  '/ui-options',
  '/mermaid',
  '/ai-command',
] as const;

describe('pages with a diagram editor follow the colour scheme (M4 F-06)', () => {
  for (const path of FOLLOWING_PAGES) {
    it(`${path}: the editor opens in the dark theme on a dark page and stops following on cleanup`, async () => {
      useStoppedLoader();
      const scheme = fakeScheme(true);
      const follow = vi.spyOn(THEME_DEMOS.follow, 'run');
      const { cleanup } = await mount(path);
      expect(follow).toHaveBeenCalledOnce();
      const editor = follow.mock.calls[0]?.[0] as ErdEditor;
      expect(editor.getTheme()).toBe('dark');
      scheme.change(false);
      expect(editor.getTheme()).toBe('light');
      cleanup();
      expect(scheme.listening()).toBe(false);
    });
  }

  it('/engine-api: the theme radio shows the followed theme, also after the editor is made read-only', async () => {
    useStoppedLoader();
    const scheme = fakeScheme(true);
    const { main, cleanup } = await mount('/engine-api');
    const radio = (value: string) =>
      main.querySelector(`input[name="engine-theme"][value="${value}"]`) as HTMLInputElement;
    expect(radio('dark').checked).toBe(true);
    // 읽기 전용 전환은 편집기를 새로 만든다. 새 편집기도 설정을 따른다
    (main.querySelector('.demo-check input') as HTMLInputElement).click();
    scheme.change(false);
    expect(radio('light').checked).toBe(true);
    // 고른 테마는 그대로 쓸 수 있다(라디오가 setTheme 데모를 부른다)
    radio('dark').click();
    expect(radio('dark').checked).toBe(true);
    // 조각: 설정을 따르는 코드가 테마 블록에 보인다
    const themeBlock = main.querySelector('[aria-labelledby="engine-theme"]') as HTMLElement;
    const codes = [...themeBlock.querySelectorAll('.snippet code')].map((c) => c.textContent ?? '');
    expect(codes.some((code) => code.includes(QUERY))).toBe(true);
    cleanup();
    expect(scheme.listening()).toBe(false);
  });

  // sync 감사 F1(REQ-DOC-014 "its snippet shall show every public call the demo makes"): 새 기능 쪽 데모가 색 계획 따르기로
  // 부르는 editor.setTheme 등이 그 쪽 조각에도 보인다. 조각 글은 THEME_DEMOS.follow.snippet 그대로다(snippets.test.ts가 run과 맞춤)
  for (const path of FEATURE_PATHS) {
    it(`${path}: if the page follows the colour scheme, its snippets show the follow code`, async () => {
      useStoppedLoader();
      fakeScheme(true);
      const follow = vi.spyOn(THEME_DEMOS.follow, 'run');
      const { main, cleanup } = await mount(path);
      if (follow.mock.calls.length > 0) {
        const codes = [...main.querySelectorAll('.snippet code')].map((c) => c.textContent ?? '');
        expect(codes).toContain(THEME_DEMOS.follow.snippet);
      }
      cleanup();
    });
  }

  // F-06 나머지: 마크다운 쪽은 블록 엔진을 renderErdBlocks가 만든다. 테마를 엔진 옵션으로 넘기고, 바뀌면 다시 그린다
  it('/markdown: both previews render with the current theme and render again when it changes', async () => {
    useStoppedLoader();
    const scheme = fakeScheme(true);
    const render = vi.spyOn(MARKDOWN_DEMOS.render, 'run');
    const click = vi.spyOn(MARKDOWN_DEMOS.clickView, 'run');
    const { cleanup } = await mount('/markdown');
    expect(render).toHaveBeenCalledOnce();
    expect(render.mock.calls[0]?.[5]).toBe('dark');
    expect(click.mock.calls[0]?.[5]).toBe('dark');
    scheme.change(false);
    expect(render).toHaveBeenCalledTimes(2);
    expect(render.mock.calls[1]?.[5]).toBe('light');
    expect(click.mock.calls[1]?.[5]).toBe('light');
    cleanup();
    expect(scheme.listening()).toBe(false);
  });

  // sync 감사 F5: 라디오로 고른 테마는 사용자가 다시 바꿀 때까지 남는다. 시스템 색 설정이 바뀌어도 덮지 않는다
  it('/engine-api: a theme picked with the radio stays when the colour scheme changes later', async () => {
    useStoppedLoader();
    const scheme = fakeScheme(true);
    const { main, cleanup } = await mount('/engine-api');
    const radio = (value: string) =>
      main.querySelector(`input[name="engine-theme"][value="${value}"]`) as HTMLInputElement;
    expect(radio('dark').checked).toBe(true);
    radio('light').click();
    expect(radio('light').checked).toBe(true);
    // 시스템이 밝음 → 어두움으로 바뀌어도 고른 밝음이 남고, 색 계획 듣기는 멈춘다
    scheme.change(false);
    scheme.change(true);
    expect(radio('light').checked).toBe(true);
    expect(radio('dark').checked).toBe(false);
    expect(scheme.listening()).toBe(false);
    cleanup();
  });
});
