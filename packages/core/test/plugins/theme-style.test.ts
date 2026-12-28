// @vitest-environment happy-dom
// AC-PLG2-006 (SPEC-PLUGIN-002 REQ-PLG2-006, design.md §3·§5.7): web context의 테마·지역·토큰과 ui.style.
// theme()은 지금 테마를 읽고 테마 바뀜은 on('themechange')로 듣는다. ui.style은 문서마다 플러그인 id별 style 요소 하나에
// `@layer erd-plugin { … }`로 넣고, 편집기마다 참조를 세어 마지막 편집기가 떼면 뺀다.
import { afterEach, describe, expect, it } from 'vitest';
import { createErd, type ErdEditor } from '../../src/editor/create-erd.js';
import { createPluginRuntime } from '../../src/plugins/index.js';
import { UI_TOKENS } from '../../src/ui/style.js';
import { manifestOf, mountEditor } from './runtime-support.js';

const editors: ErdEditor[] = [];
afterEach(() => {
  for (const e of editors.splice(0)) e.release();
  document.body.replaceChildren();
});

function editorInDocument(): ErdEditor {
  const root = document.createElement('div');
  const host = document.createElement('div');
  root.appendChild(host);
  document.body.appendChild(root);
  const editor = createErd(host, {
    schema: { version: 1, tables: [], relationships: [], groups: [], subjectAreas: [] },
  });
  editors.push(editor);
  return editor;
}

type ThemeCtx = {
  theme(): string;
  locale: string;
  tokens: readonly string[];
  on(type: 'themechange', handler: () => void): () => void;
  ui: { style(css: string): void };
};

const styles = (): HTMLStyleElement[] => [
  ...document.querySelectorAll<HTMLStyleElement>('style[data-erd-plugin-style]'),
];

describe('테마·지역·토큰과 스타일 — AC-PLG2-006', () => {
  it("theme()은 'light' → setTheme('dark') 뒤 'dark', themechange 처리기 1회, locale 'en', tokens는 UI_TOKENS 키", async () => {
    const seen: ThemeCtx[] = [];
    let changes = 0;
    const runtime = await createPluginRuntime({
      web: true,
      locale: 'en',
      plugins: [
        {
          manifest: manifestOf('theme.test', ['theme'], { parts: { web: 'web.mjs' } }),
          module: {},
          web: {
            attach(context: ThemeCtx) {
              seen.push(context);
              context.on('themechange', () => void changes++);
              context.ui.style('.erd-p-t-x{color:red}');
            },
          },
        },
      ],
    });
    // 테마 알림은 WebGL2가 있는 편집기만 낸다(가짜 GL 호스트)
    const { editor: themed } = mountEditor();
    runtime.attach(themed);
    const [context] = seen as [ThemeCtx];
    expect(context.theme()).toBe('light');
    themed.setTheme('dark');
    expect(context.theme()).toBe('dark');
    expect(changes).toBe(1);
    expect(context.locale).toBe('en');
    expect(context.tokens).toEqual(Object.keys(UI_TOKENS.light).map((k) => `--erd-${k}`));

    // 스타일: 같은 문서의 두 편집기가 style 요소 하나를 함께 쓰고, 마지막이 떼면 빠진다
    const first = editorInDocument();
    const second = editorInDocument();
    const detachFirst = runtime.attach(first);
    const detachSecond = runtime.attach(second);
    expect(styles()).toHaveLength(1);
    const [style] = styles() as [HTMLStyleElement];
    expect(style.getAttribute('data-erd-plugin-style')).toBe('theme.test');
    expect(style.textContent?.startsWith('@layer erd-plugin')).toBe(true);
    expect(style.textContent).toContain('.erd-p-t-x{color:red}');
    detachFirst();
    expect(styles()).toHaveLength(1);
    detachSecond();
    expect(styles()).toHaveLength(0);
    expect(runtime.failures()).toEqual([]);
  });

  it("locale을 주지 않으면 'ko'다", async () => {
    let locale: string | undefined;
    const runtime = await createPluginRuntime({
      web: true,
      plugins: [
        {
          manifest: manifestOf('locale.test', [], { parts: { web: 'web.mjs' } }),
          module: {},
          web: {
            attach(context: ThemeCtx) {
              locale = context.locale;
            },
          },
        },
      ],
    });
    runtime.attach(editorInDocument());
    expect(locale).toBe('ko');
  });
});
