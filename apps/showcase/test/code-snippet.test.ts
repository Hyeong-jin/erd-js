import type { EditorView } from '@codemirror/view';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { copyText, createCodeSnippet } from '../src/components/code-snippet';
import {
  createViewerScope,
  type CodeViewer,
  type ViewerScope,
} from '../src/components/code-viewer';
import { viewForTests } from '../src/components/code-viewer/load';
import type { MessageKey } from '../src/i18n/i18n';
import { resetLoader, useImmediateLoader, useStoppedLoader } from './viewer-loaders';

const t = (key: MessageKey): string => `[${key}]`;

const flush = async (): Promise<void> => {
  await Promise.resolve();
  await Promise.resolve();
};

describe('copyText (AC-SITE-014)', () => {
  it('reports copied when the clipboard accepts the text', async () => {
    const writeText = vi.fn(async () => undefined);
    await expect(copyText('pnpm add @erd-js/core', { writeText })).resolves.toBe('copied');
    expect(writeText).toHaveBeenCalledWith('pnpm add @erd-js/core');
  });

  it('reports failed when the clipboard rejects', async () => {
    const writeText = vi.fn(async () => {
      throw new Error('NotAllowedError');
    });
    await expect(copyText('x', { writeText })).resolves.toBe('failed');
  });

  it('reports failed when there is no clipboard (insecure context)', async () => {
    await expect(copyText('x', undefined)).resolves.toBe('failed');
  });
});

// SPEC-SITE-003 §D.2: 조각은 이제 코드 뷰어(CM6)를 늦게 올린다. 아래 기존 단언은 불러오기를 멈춘 대체 요소(pre>code) 상태에서 같은 뜻을 잰다
describe('createCodeSnippet', () => {
  beforeEach(() => {
    useStoppedLoader();
  });

  afterEach(() => {
    resetLoader();
    vi.useRealTimers();
    document.body.replaceChildren();
  });

  it('shows the code verbatim with a caption and a copy button', () => {
    const code = 'const erd = createErd(el, { schema });\n<b>not html</b>';
    const el = createCodeSnippet({ code, caption: 'main.ts', language: 'ts', t });
    expect(el.querySelector('code')?.textContent).toBe(code);
    expect(el.querySelector('code b')).toBeNull();
    expect(el.textContent).toContain('main.ts');
    const button = el.querySelector('button');
    expect(button?.textContent).toBe('[snippet.copy]');
    expect(button?.type).toBe('button');
  });

  // SPEC-SITE-003 M3: 페이지 시험(AC-DOC-015 (3))과 실제 브라우저 확인이 조각 언어를 DOM에서 읽는다
  it('names its language on the figure (data-language)', () => {
    expect(
      createCodeSnippet({ code: 'erd check a.erd', language: 'shell', t }).dataset.language,
    ).toBe('shell');
    expect(createCodeSnippet({ code: 'x', language: 'plain', t }).dataset.language).toBe('plain');
  });

  it('confirms a successful copy, then restores the button label', async () => {
    vi.useFakeTimers();
    const writeText = vi.fn(async () => undefined);
    const el = createCodeSnippet({ code: 'abc', language: 'ts', t, clipboard: { writeText } });
    document.body.append(el);
    const button = el.querySelector('button');
    button?.click();
    await flush();
    expect(writeText).toHaveBeenCalledWith('abc');
    expect(button?.textContent).toBe('[snippet.copied]');
    expect(el.querySelector('[role="status"]')?.textContent).toBe('[snippet.copied]');
    vi.advanceTimersByTime(2000);
    expect(button?.textContent).toBe('[snippet.copy]');
    expect(el.querySelector('[role="status"]')?.textContent).toBe('');
  });

  it('falls back to a manual-copy message and selects the code when copying fails', async () => {
    const el = createCodeSnippet({ code: 'abc', language: 'ts', t, clipboard: undefined });
    document.body.append(el);
    el.querySelector('button')?.click();
    await flush();
    expect(el.querySelector('[role="status"]')?.textContent).toBe('[snippet.copyFailed]');
    expect(window.getSelection()?.toString()).toBe('abc');
  });
});

/** AC-DOC-001·003의 C: HTML처럼 보이는 줄, 400자 줄, 끝 줄바꿈 */
const C = 'const erd = createErd(el, { schema });\n<b>not html</b>\n' + 'x'.repeat(400) + '\n';

/** 조각 안의 뷰어를 시험이 다루도록 붙잡는 모음 */
const capturingScope = (): ViewerScope & { viewers: CodeViewer[] } => {
  const inner = createViewerScope();
  const viewers: CodeViewer[] = [];
  return {
    viewers,
    track(viewer) {
      viewers.push(viewer);
      return inner.track(viewer);
    },
    destroyAll: () => inner.destroyAll(),
  };
};

describe('AC-DOC-001 (1) snippet before the load (loading stopped)', () => {
  afterEach(() => {
    resetLoader();
    document.body.replaceChildren();
  });

  it('shows pre[tabindex=0] > code with the code as text, the caption, the copy button first and a status line', () => {
    useStoppedLoader();
    const scope = createViewerScope();
    const figure = createCodeSnippet({ code: C, caption: 'main.ts', language: 'ts', t, scope });
    expect(figure.matches('figure.snippet')).toBe(true);
    const code = figure.querySelector('pre[tabindex="0"] > code');
    expect(code?.textContent).toBe(C);
    expect(figure.querySelector('code b')).toBeNull();
    expect(figure.querySelector('.snippet-caption')?.textContent).toBe('main.ts');
    expect(figure.querySelector('button')?.className).toBe('snippet-copy');
    expect(figure.querySelector('p[role="status"]')).not.toBeNull();
    scope.destroyAll();
  });
});

describe('AC-DOC-003 copy', () => {
  afterEach(() => {
    resetLoader();
    document.body.replaceChildren();
  });

  const upgraded = async (
    clipboard: { writeText: (text: string) => Promise<void> } | undefined,
  ) => {
    useImmediateLoader();
    const scope = capturingScope();
    const figure = createCodeSnippet({ code: C, language: 'ts', t, clipboard, scope });
    document.body.append(figure);
    const viewer = scope.viewers[0] as CodeViewer;
    await expect(viewer.ready).resolves.toBe(true);
    return { figure, view: viewForTests(viewer) as EditorView };
  };

  it('(1) writes exactly the original code (with its final newline) once and says so', async () => {
    const writeText = vi.fn(async () => undefined);
    const { figure } = await upgraded({ writeText });
    figure.querySelector('button')?.click();
    await flush();
    expect(writeText).toHaveBeenCalledExactlyOnceWith(C);
    expect(figure.querySelector('[role="status"]')?.textContent).toBe('[snippet.copied]');
  });

  it('(2) without a clipboard, selects the whole document in CM6 and shows the manual-copy message', async () => {
    const { figure, view } = await upgraded(undefined);
    figure.querySelector('button')?.click();
    await flush();
    expect(figure.querySelector('[role="status"]')?.textContent).toBe('[snippet.copyFailed]');
    const { ranges, main } = view.state.selection;
    expect(ranges).toHaveLength(1);
    expect([main.from, main.to]).toEqual([0, C.length]);
    expect(view.state.sliceDoc(main.from, main.to)).toBe(C);
  });

  it('(3) without a clipboard before the load, the page selection is the original code', async () => {
    useStoppedLoader();
    const figure = createCodeSnippet({ code: C, language: 'ts', t, clipboard: undefined });
    document.body.append(figure);
    figure.querySelector('button')?.click();
    await flush();
    expect(window.getSelection()?.toString()).toBe(C);
  });
});
