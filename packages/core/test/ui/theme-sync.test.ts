// @vitest-environment happy-dom
// SPEC-UI-003 M5 테마 재현 (REQ-TED-021, design.md §16.4, AC-TED-021 (5)).
// 가설 셋을 따로 단정한다: (가) 처음부터 어두운 에디터의 인라인 편집기 부품 data-erd-theme, (나) 호스트 setTheme 뒤 부품들의
// data-erd-theme, (다) 호스트 부품이 든 메뉴 자리 단추의 테마 규칙(data-erd-theme와 선택자 일치). 계산 색은 e2e가 본다.
import { afterEach, describe, expect, it } from 'vitest';
import { createErd, type ErdEditor } from '../../src/editor/create-erd.js';
import { mountUi, type UiHandle, type UiOptions } from '../../src/ui/index.js';
import { UI_STYLE_TEXT } from '../../src/ui/style.js';
import type { UiPartFactory } from '../../src/ui/types.js';
import { s0Schema } from './kit.js';

interface Mounted {
  readonly root: HTMLElement;
  readonly editor: ErdEditor;
  readonly ui: UiHandle;
}
let mounted: Mounted[] = [];
afterEach(() => {
  for (const m of mounted) {
    m.ui.destroy();
    m.editor.release();
    m.root.remove();
  }
  mounted = [];
});

/**
 * S0 에디터를 주어진 테마로 만들고 내장 부품을 붙인다. happy-dom은 WebGL2가 없어 엔진 없는 에디터이고, 그 에디터는 계약대로 change만 낸다
 * (SPEC-ENGINE-001 개정 E10). 그래서 WebGL2 엔진의 themechange(테마가 실제로 바뀔 때 한 번, 값은 새 이름)를 같은 객체 위에 흉내 낸다
 */
function mount(theme: 'light' | 'dark', ui: UiOptions = {}): Mounted {
  const root = document.createElement('div');
  const host = document.createElement('div');
  root.appendChild(host);
  document.body.appendChild(root);
  Object.defineProperty(host, 'clientWidth', { value: 1000, configurable: true });
  Object.defineProperty(host, 'clientHeight', { value: 700, configurable: true });
  const editor = createErd(host, { schema: s0Schema(), theme });
  const themeListeners = new Set<(value: 'light' | 'dark') => void>();
  const realOn = editor.on.bind(editor);
  const realSetTheme = editor.setTheme.bind(editor);
  editor.on = ((type: string, listener: (value: never) => void) => {
    if (type !== 'themechange') return realOn(type as 'change', listener as never);
    const fn = listener as (value: 'light' | 'dark') => void;
    themeListeners.add(fn);
    return () => themeListeners.delete(fn);
  }) as ErdEditor['on'];
  editor.setTheme = (name) => {
    const before = editor.getTheme();
    realSetTheme(name);
    const after = editor.getTheme();
    if (after !== before) for (const fn of [...themeListeners]) fn(after);
  };
  const m = { root, editor, ui: mountUi(editor, ui) };
  mounted.push(m);
  return m;
}

const frame = (): Promise<void> => new Promise((r) => window.requestAnimationFrame(() => r()));
const settle = async (): Promise<void> => {
  await frame();
  await frame();
};

/** 숨지 않은 내장 부품 요소(자신이나 조상에 hidden이 없음)와 그 테마 표시 */
const partThemes = (root: HTMLElement): Record<string, string | undefined> =>
  Object.fromEntries(
    [...root.querySelectorAll<HTMLElement>('[data-erd-part]')]
      .filter((p) => !p.closest('[hidden]'))
      .map((p) => [p.dataset.erdPart ?? '', p.dataset.erdTheme]),
  );
const allAre = (root: HTMLElement, theme: string): Record<string, string> =>
  Object.fromEntries(Object.keys(partThemes(root)).map((name) => [name, theme]));

/** 시험용 호스트 가져오기·내보내기 부품: 메뉴 자리에 div[data-host-part]와 단추 둘 */
const hostMenu: UiPartFactory = (slot) => {
  const box = document.createElement('div');
  box.dataset.hostPart = 'importExportMenu';
  for (const text of ['가져오기…', '내보내기…']) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    box.appendChild(b);
  }
  slot.appendChild(box);
  return () => box.remove();
};

/** 공유 스타일 규칙 가운데 바탕을 --erd-bg로 칠하는 규칙의 선택자들(단추 색 규칙) */
const bgRuleSelectors = (): string[] =>
  UI_STYLE_TEXT.split('\n')
    .filter((rule) => rule.includes('background:var(--erd-bg)'))
    .map((rule) => rule.split('{')[0] ?? '')
    .filter((s) => s !== '' && !s.startsWith('@'));

describe('AC-TED-021 (5) 테마 (REQ-TED-021, design.md §16.4)', () => {
  it('가설 1 (가): createErd({ theme: "dark" })로 만든 에디터는 붙인 직후 인라인 편집기 부품도 data-erd-theme="dark"다(편집기를 열지 않음)', async () => {
    const m = mount('dark');
    await settle();
    const inline = m.root.querySelector<HTMLElement>('[data-erd-part="inlineEditor"]');
    expect(inline?.dataset.erdTheme).toBe('dark');
    expect(partThemes(m.root)).toEqual(allAre(m.root, 'dark'));
  });

  it('가설 2 (나): 호스트가 setTheme("light")·setTheme("dark")를 부르면 다음 프레임에 보이는 부품 모두가 getTheme()을 따른다', async () => {
    const m = mount('dark');
    await settle();
    m.editor.setTheme('light');
    await settle();
    expect(m.editor.getTheme()).toBe('light');
    expect(partThemes(m.root)).toEqual(allAre(m.root, 'light'));
    m.editor.setTheme('dark');
    await settle();
    expect(partThemes(m.root)).toEqual(allAre(m.root, 'dark'));
  });

  it('AC (다): 보기 패널의 "어두운 테마"로 밝게·다시 어둡게 바꾸면 보이는 부품 모두(인라인 편집기 부품 포함)가 따른다', async () => {
    const m = mount('dark');
    await settle();
    m.root
      .querySelector<HTMLButtonElement>('[data-erd-part="toolbar"] [aria-label="보기"]')
      ?.click();
    const themeButton = m.root.querySelector<HTMLButtonElement>(
      '[data-erd-part="toolbar"] button[aria-pressed][aria-label="어두운 테마"]',
    );
    expect(themeButton).not.toBeNull();
    themeButton?.click();
    await settle();
    expect(m.editor.getTheme()).toBe('light');
    expect(partThemes(m.root)).toEqual(allAre(m.root, 'light'));
    themeButton?.click();
    await settle();
    expect(partThemes(m.root)).toEqual(allAre(m.root, 'dark'));
  });

  it('가설 3 (다): 호스트 부품이 든 메뉴 자리는 테마 표시를 갖고, 그 안 단추는 --erd-bg 바탕 규칙의 선택자에 맞는다', async () => {
    const m = mount('dark', { importExportMenu: hostMenu });
    await settle();
    const button = m.root.querySelector<HTMLButtonElement>('[data-host-part] button');
    expect(button).not.toBeNull();
    const themed = button?.closest<HTMLElement>('[data-erd-theme]');
    expect(themed?.dataset.erdTheme).toBe('dark');
    const matched = bgRuleSelectors().filter((s) => button?.matches(s));
    expect(matched.length).toBeGreaterThan(0);
  });
});
