// 코드 뷰어 입구(SPEC-SITE-003 design.md §2.2): 대체 요소 → 올리기, 글 읽기·쓰기, 바뀜 알림, 이름, Tab, 정리.
// happy-dom에서 붙이기·바꾸기·정리를 본다(배치·좌표·그리기는 실제 브라우저 확인, plan.md R2).
import { language as languageFacet } from '@codemirror/language';
import { EditorView, keymap } from '@codemirror/view';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCodeSnippet } from '../src/components/code-snippet';
import {
  createCodeViewer,
  createViewerScope,
  type CodeViewer,
  type CodeViewerOptions,
  type ViewerScope,
} from '../src/components/code-viewer';
import { viewForTests } from '../src/components/code-viewer/load';
import { fill, translate, type Lang, type MessageKey } from '../src/i18n/i18n';
import type { PageContext, PageModule } from '../src/page';
import builtInUi from '../src/pages/built-in-ui';
import dataFormats from '../src/pages/data-formats';
import dbDdl from '../src/pages/db-ddl';
import engineApi from '../src/pages/engine-api';
import start from '../src/pages/start';
import markdownPage from '../src/pages/markdown';
import reactPage from '../src/pages/react';
import {
  resetLoader,
  settle,
  useFailingLoader,
  useImmediateLoader,
  useStoppedLoader,
} from './viewer-loaders';

const t = (key: MessageKey): string => `[${key}]`;

const base: CodeViewerOptions = { doc: 'abc', language: 'ts', readOnly: true, wrap: true };

/** 문서에 붙인 뷰어(올리기는 문서에 붙은 root에만 일어난다) */
const attached = (options: Partial<CodeViewerOptions> = {}): CodeViewer => {
  const viewer = createCodeViewer({ ...base, ...options });
  document.body.append(viewer.root);
  return viewer;
};

const paneOptions: Partial<CodeViewerOptions> = {
  readOnly: false,
  wrap: false,
  id: 'pane-x',
  labelledBy: 'pane-x-label',
  describedBy: 'pane-x-error',
  rows: 7,
};

/** 뷰어를 붙잡아 두는 모음(조각 안의 뷰어를 시험이 다룬다) */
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

afterEach(() => {
  resetLoader();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('fallback before the load (loading stopped)', () => {
  it('a read-only view starts as div.code-viewer > pre[tabindex=0] > code holding the text as text', () => {
    useStoppedLoader();
    const viewer = attached({ doc: '<b>not html</b>' });
    expect(viewer.root.classList.contains('code-viewer')).toBe(true);
    const code = viewer.root.querySelector('pre[tabindex="0"] > code');
    expect(code?.textContent).toBe('<b>not html</b>');
    expect(viewer.root.querySelector('b')).toBeNull();
    expect(viewer.getText()).toBe('<b>not html</b>');
  });

  it('an editable pane starts as textarea.code-area with its id, rows and names', () => {
    useStoppedLoader();
    const viewer = attached({ ...paneOptions, doc: 'erd 1\n' });
    const area = viewer.root.querySelector('textarea') as HTMLTextAreaElement;
    expect(area.className).toBe('code-area');
    expect(area.id).toBe('pane-x');
    // happy-dom은 rows를 글로 돌려준다
    expect(Number(area.rows)).toBe(7);
    expect(area.readOnly).toBe(false);
    expect(area.getAttribute('aria-labelledby')).toBe('pane-x-label');
    expect(area.getAttribute('aria-describedby')).toBe('pane-x-error');
    expect(area.value).toBe('erd 1\n');
  });

  it('a read-only pane (DDL output) starts as textarea[readonly] with its placeholder', () => {
    useStoppedLoader();
    const viewer = attached({
      ...paneOptions,
      readOnly: true,
      doc: '',
      placeholder: 'nothing yet',
    });
    const area = viewer.root.querySelector('textarea') as HTMLTextAreaElement;
    expect(area.readOnly).toBe(true);
    expect(area.placeholder).toBe('nothing yet');
  });

  it('reads and replaces the text; typing calls onChange, setText does not', () => {
    useStoppedLoader();
    const onChange = vi.fn();
    const viewer = attached({ ...paneOptions, doc: 'a', onChange });
    viewer.setText('b');
    expect(viewer.getText()).toBe('b');
    expect(onChange).not.toHaveBeenCalled();
    const area = viewer.root.querySelector('textarea') as HTMLTextAreaElement;
    area.value = 'typed';
    area.dispatchEvent(new Event('input'));
    expect(onChange).toHaveBeenCalledExactlyOnceWith('typed');
    expect(viewer.getText()).toBe('typed');
    // 읽기 전용 조각도 setText로 글이 바뀐다
    const snippet = attached({ doc: 'x' });
    snippet.setText('y');
    expect(snippet.root.querySelector('code')?.textContent).toBe('y');
  });

  it('selectAll selects the whole text of a pre fallback and of a textarea fallback', () => {
    useStoppedLoader();
    const snippet = attached({ doc: 'line 1\nline 2' });
    snippet.selectAll();
    expect(window.getSelection()?.toString()).toBe('line 1\nline 2');
    const pane = attached({ ...paneOptions, doc: 'select me' });
    pane.selectAll();
    const area = pane.root.querySelector('textarea') as HTMLTextAreaElement;
    expect([area.selectionStart, area.selectionEnd]).toEqual([0, 'select me'.length]);
  });

  it('setInvalid marks the fallback with aria-invalid and clears it', () => {
    useStoppedLoader();
    const pane = attached(paneOptions);
    pane.setInvalid(true);
    const area = pane.root.querySelector('textarea') as HTMLTextAreaElement;
    expect(area.getAttribute('aria-invalid')).toBe('true');
    pane.setInvalid(false);
    expect(area.hasAttribute('aria-invalid')).toBe(false);
  });

  it('unknown and missing rows fall back to the text-area default without throwing', () => {
    useStoppedLoader();
    const pane = attached({ readOnly: false, wrap: false, id: 'no-rows', doc: '' });
    expect(
      Number((pane.root.querySelector('textarea') as HTMLTextAreaElement).rows),
    ).toBeGreaterThan(0);
  });
});

describe('upgrade to CodeMirror 6 (loading immediate)', () => {
  it('replaces the fallback in place with one .cm-editor and resolves ready to true', async () => {
    useImmediateLoader();
    const viewer = attached({ doc: 'const a = 1;\n' });
    const root = viewer.root;
    await expect(viewer.ready).resolves.toBe(true);
    expect(viewer.root).toBe(root);
    expect(root.querySelectorAll('.cm-editor')).toHaveLength(1);
    expect(root.querySelector('pre, textarea')).toBeNull();
    expect(viewer.getText()).toBe('const a = 1;\n');
    expect(viewForTests(viewer)).toBeInstanceOf(EditorView);
  });

  it('starts from the fallback text at upgrade time and keeps reading and writing through CM6', async () => {
    const { release } = useStoppedLoader();
    const onChange = vi.fn();
    const viewer = attached({ ...paneOptions, doc: 'first', onChange });
    viewer.setText('set before');
    release();
    await expect(viewer.ready).resolves.toBe(true);
    expect(viewer.getText()).toBe('set before');
    viewer.setText('set after');
    expect(viewForTests(viewer)?.state.doc.toString()).toBe('set after');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('calls onChange only for transactions that are not the viewer’s own setText', async () => {
    useImmediateLoader();
    const onChange = vi.fn();
    const viewer = attached({ ...paneOptions, doc: 'ab', onChange });
    await viewer.ready;
    const view = viewForTests(viewer) as EditorView;
    view.dispatch({ changes: { from: 2, insert: 'c' }, userEvent: 'input' });
    expect(onChange).toHaveBeenCalledExactlyOnceWith('abc');
    viewer.setText('zzz');
    expect(onChange).toHaveBeenCalledTimes(1);
    view.dispatch({ selection: { anchor: 1 } });
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('an editable pane carries its names on the content element and has no wrapping', async () => {
    useImmediateLoader();
    const viewer = attached({ ...paneOptions, language: 'erd' });
    await viewer.ready;
    const content = viewer.root.querySelector('.cm-content') as HTMLElement;
    expect(content.id).toBe('pane-x');
    expect(content.getAttribute('aria-labelledby')).toBe('pane-x-label');
    expect(content.getAttribute('aria-describedby')).toBe('pane-x-error');
    expect(content.hasAttribute('aria-readonly')).toBe(false);
    expect(content.hasAttribute('inputmode')).toBe(false);
    expect(viewer.root.querySelector('.cm-lineWrapping')).toBeNull();
    expect(viewer.root.querySelector('.cm-gutters .cm-lineNumbers')).not.toBeNull();
    viewer.setInvalid(true);
    expect(content.getAttribute('aria-invalid')).toBe('true');
    viewer.setInvalid(false);
    expect(content.hasAttribute('aria-invalid')).toBe(false);
  });

  it('a read-only pane (DDL output) is read-only with inputmode none and keeps its id and label', async () => {
    useImmediateLoader();
    const viewer = attached({ ...paneOptions, readOnly: true, language: 'sql', doc: '' });
    await viewer.ready;
    const content = viewer.root.querySelector('.cm-content') as HTMLElement;
    expect(content.getAttribute('aria-readonly')).toBe('true');
    expect(content.getAttribute('inputmode')).toBe('none');
    expect(content.getAttribute('aria-labelledby')).toBe('pane-x-label');
    viewer.setText('CREATE TABLE a (id INT);');
    expect(viewer.getText()).toBe('CREATE TABLE a (id INT);');
  });

  // M4 F-16 확인: <label for>는 CM 내용 div를 가리켜 브라우저가 초점을 옮기지 않는다. 뷰어가 단 클릭 처리기가 옮긴다
  it('clicking the pane label focuses the editor, and stops after destroy (M4 F-16)', async () => {
    useImmediateLoader();
    const label = document.createElement('label');
    label.id = 'pane-x-label';
    label.htmlFor = 'pane-x';
    document.body.append(label);
    const viewer = attached(paneOptions);
    await viewer.ready;
    const focus = vi.spyOn(viewForTests(viewer) as EditorView, 'focus');
    label.click();
    expect(focus).toHaveBeenCalledOnce();
    viewer.destroy();
    label.click();
    expect(focus).toHaveBeenCalledOnce();
  });

  it('binds no Tab or Shift-Tab key in editable or read-only views (AC-DOC-009 (3))', async () => {
    useImmediateLoader();
    const pane = attached(paneOptions);
    const snippet = attached();
    await Promise.all([pane.ready, snippet.ready]);
    for (const viewer of [pane, snippet]) {
      const bindings = (viewForTests(viewer) as EditorView).state.facet(keymap).flat();
      const keys = bindings.flatMap((b) => [b.key, b.mac, b.win, b.linux]).filter(Boolean);
      expect(keys).not.toContain('Tab');
      expect(keys).not.toContain('Shift-Tab');
      expect(keys.some((key) => /(^|-)Tab$/.test(key as string))).toBe(false);
    }
  });

  it('uses plain for an unknown language name without throwing (AC-DOC-004 (2))', async () => {
    useImmediateLoader();
    const viewer = attached({ language: 'cobol', doc: 'MOVE A TO B.' });
    await expect(viewer.ready).resolves.toBe(true);
    expect((viewForTests(viewer) as EditorView).state.facet(languageFacet)).toBeNull();
  });

  it('selectAll selects the whole document in CM6', async () => {
    useImmediateLoader();
    const viewer = attached({ doc: 'abc\ndef' });
    await viewer.ready;
    viewer.selectAll();
    const { state } = viewForTests(viewer) as EditorView;
    expect(state.selection.ranges).toHaveLength(1);
    expect([state.selection.main.from, state.selection.main.to]).toEqual([0, 7]);
  });

  it('holds setText back while a composition is in progress and applies it afterwards (REQ-DOC-010)', async () => {
    useImmediateLoader();
    const viewer = attached({ ...paneOptions, doc: 'before' });
    await viewer.ready;
    const view = viewForTests(viewer) as EditorView;
    let composing = true;
    Object.defineProperty(view, 'composing', { get: () => composing, configurable: true });
    viewer.setText('after');
    expect(view.state.doc.toString()).toBe('before');
    composing = false;
    view.dispatch({});
    await settle(2);
    expect(view.state.doc.toString()).toBe('after');
  });
});

describe('load failure, clean-up and detached roots', () => {
  it('a failed load resolves ready to false and leaves a working fallback (AC-DOC-007 (3))', async () => {
    useFailingLoader();
    const onChange = vi.fn();
    const viewer = attached({ ...paneOptions, onChange });
    await expect(viewer.ready).resolves.toBe(false);
    const area = viewer.root.querySelector('textarea') as HTMLTextAreaElement;
    area.value = 'still works';
    area.dispatchEvent(new Event('input'));
    expect(onChange).toHaveBeenCalledWith('still works');
    expect(viewer.root.querySelector('.cm-editor')).toBeNull();
  });

  it('destroy before the load lands discards the result; destroy twice is fine (AC-DOC-008 (1)(4))', async () => {
    const { release } = useStoppedLoader();
    const viewer = attached();
    viewer.destroy();
    viewer.destroy();
    release();
    await expect(viewer.ready).resolves.toBe(false);
    await settle();
    expect(document.querySelector('.cm-editor')).toBeNull();
    expect(viewForTests(viewer)).toBeNull();
  });

  it('destroy after the upgrade destroys the CM6 view', async () => {
    useImmediateLoader();
    const viewer = attached();
    await viewer.ready;
    const destroy = vi.spyOn(viewForTests(viewer) as EditorView, 'destroy');
    viewer.destroy();
    viewer.destroy();
    expect(destroy).toHaveBeenCalledTimes(1);
    expect(document.querySelector('.cm-editor')).toBeNull();
    expect(viewForTests(viewer)).toBeNull();
  });

  it('does not upgrade a root that has left the document (safety net, design.md §3.3)', async () => {
    useImmediateLoader();
    const viewer = createCodeViewer(base);
    await expect(viewer.ready).resolves.toBe(false);
    expect(viewer.root.querySelector('.cm-editor')).toBeNull();
    expect(viewer.root.querySelector('pre > code')?.textContent).toBe('abc');
  });

  it('a scope destroys every tracked viewer once', async () => {
    useImmediateLoader();
    const scope = createViewerScope();
    const viewers = [attached(), attached({ doc: 'b' })].map((v) => scope.track(v));
    await Promise.all(viewers.map((v) => v.ready));
    expect(document.querySelectorAll('.cm-editor')).toHaveLength(2);
    scope.destroyAll();
    scope.destroyAll();
    expect(document.querySelectorAll('.cm-editor')).toHaveLength(0);
  });
});

describe('AC-DOC-001 read-only snippet in CM6', () => {
  const C = 'const erd = createErd(el, { schema });\n<b>not html</b>\n' + 'x'.repeat(400) + '\n';

  const mounted = async () => {
    useImmediateLoader();
    const scope = capturingScope();
    const figure = createCodeSnippet({ code: C, caption: 'main.ts', language: 'ts', t, scope });
    document.body.append(figure);
    const viewer = scope.viewers[0] as CodeViewer;
    await expect(viewer.ready).resolves.toBe(true);
    return { figure, viewer, view: viewForTests(viewer) as EditorView };
  };

  it('(2) shows one read-only CM6 view with line numbers, wrapping and inputmode none', async () => {
    const { figure, viewer, view } = await mounted();
    expect(figure.querySelectorAll('.cm-editor')).toHaveLength(1);
    expect(figure.querySelector('pre')).toBeNull();
    expect(viewer.getText()).toBe(C);
    const numbers = figure.querySelector('.cm-gutters .cm-lineNumbers') as HTMLElement;
    expect(numbers).not.toBeNull();
    expect(numbers.textContent).not.toBe('');
    expect(viewer.getText()).not.toContain(numbers.textContent);
    const content = figure.querySelector('.cm-content') as HTMLElement;
    expect(content.getAttribute('aria-readonly')).toBe('true');
    expect(content.getAttribute('inputmode')).toBe('none');
    expect(content.getAttribute('contenteditable')).not.toBe('false');
    expect(content.getAttribute('aria-label')).toBe('main.ts');
    expect(figure.querySelector('.cm-lineWrapping')).not.toBeNull();
    expect(figure.querySelector('b')).toBeNull();
    expect(view.state.readOnly).toBe(true);
  });

  it('(3) drops document changes that do not come from the viewer’s own setText', async () => {
    const { viewer, view } = await mounted();
    view.dispatch({ changes: { from: 0, insert: 'z' }, userEvent: 'input' });
    expect(view.state.doc.toString()).toBe(C);
    view.dispatch({ changes: { from: 0, to: 5, insert: '' } });
    expect(view.state.doc.toString()).toBe(C);
    viewer.setText('D');
    expect(viewer.getText()).toBe('D');
  });

  it('(4) keeps the caption, the copy button and the status line in place', async () => {
    const { figure, viewer } = await mounted();
    const children = [...figure.children];
    expect(children.map((c) => c.className)).toEqual([
      'snippet-bar',
      'code-viewer',
      'snippet-status',
    ]);
    expect(children[1]).toBe(viewer.root);
    expect(figure.querySelector('.snippet-caption')?.textContent).toBe('main.ts');
    expect(figure.querySelector('button')?.className).toBe('snippet-copy');
    expect(figure.querySelector('p[role="status"]')).not.toBeNull();
  });
});

describe('AC-DOC-009 accessible names on every page', () => {
  const ctx = (lang: Lang): PageContext => ({
    lang,
    t: (key) => translate(lang, key),
    navigate: () => undefined,
  });

  /** 접근 가능한 이름: aria-labelledby가 가리키는 요소들의 글, 없으면 aria-label */
  const nameOf = (content: Element): string => {
    const ids = content.getAttribute('aria-labelledby');
    if (ids)
      return ids
        .split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent ?? '')
        .join(' ');
    return content.getAttribute('aria-label') ?? '';
  };

  const upgraded = async (main: HTMLElement): Promise<void> => {
    await vi.waitFor(
      () => {
        expect(main.querySelectorAll('.code-viewer').length).toBeGreaterThan(0);
        expect(main.querySelector('.code-viewer > pre, .code-viewer > textarea')).toBeNull();
      },
      { timeout: 15000, interval: 20 },
    );
  };

  const PAGES: readonly [string, PageModule][] = [
    ['start', start],
    ['engine-api', engineApi],
    ['built-in-ui', builtInUi],
    ['data-formats', dataFormats],
    ['db-ddl', dbDdl],
    ['react', reactPage],
    ['markdown', markdownPage],
  ];

  for (const lang of ['ko', 'en'] as const) {
    for (const [name, page] of PAGES) {
      it(`(1) ${lang} ${name}: every view has a non-empty name from its label or caption`, async () => {
        (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
        useImmediateLoader();
        const main = document.createElement('main');
        document.body.append(main);
        let cleanup!: () => void;
        await act(async () => {
          cleanup = page.mount(main, ctx(lang));
        });
        await upgraded(main);
        const contents = [...main.querySelectorAll('.cm-content')];
        expect(contents.length).toBeGreaterThan(0);
        for (const content of contents) {
          const label = nameOf(content);
          expect(label, content.outerHTML.slice(0, 120)).not.toBe('');
          const labelledBy = content.getAttribute('aria-labelledby');
          if (labelledBy) {
            // 입력칸: 지금 그 칸의 <label> 글
            const labelEl = document.getElementById(labelledBy) as HTMLElement;
            expect(labelEl.tagName).toBe('LABEL');
            expect(label).toBe(labelEl.textContent);
            continue;
          }
          // 코드 조각: 제목줄 글, 없으면 그 언어의 codeViewer.label
          const caption = content.closest('figure.snippet')?.querySelector('.snippet-caption');
          expect(label).toBe(caption?.textContent ?? translate(lang, 'codeViewer.label'));
        }
        if (name === 'react') expect(contents.map(nameOf)).toEqual(['TSX', 'TSX']);
        if (name === 'data-formats')
          expect(nameOf(main.querySelector('#format-json') as Element)).toBe('JSON');
        act(() => cleanup());
      }, 30000);
    }

    it(`(2) ${lang} DB DDL: input pane names follow the label after switching the target`, async () => {
      useImmediateLoader();
      const main = document.createElement('main');
      document.body.append(main);
      const cleanup = dbDdl.mount(main, ctx(lang));
      await upgraded(main);
      const tr = ctx(lang).t;
      (main.querySelector('input[name="ddl-target"][value="oracle"]') as HTMLInputElement).click();
      (
        main.querySelector('input[name="ddl-target"][value="postgresql"]') as HTMLInputElement
      ).click();
      const exportButton = [...main.querySelectorAll('button')].find(
        (b) => b.textContent === tr('ddl.export.button'),
      ) as HTMLButtonElement;
      exportButton.click();
      expect(nameOf(main.querySelector('#ddl-import-sql') as Element)).toBe(
        fill(tr('ddl.import.label'), { db: 'PostgreSQL' }),
      );
      expect(nameOf(main.querySelector('#ddl-output') as Element)).toBe(
        fill(tr('ddl.export.outputLabel'), { db: 'PostgreSQL' }),
      );
      expect(
        (main.querySelector('#ddl-import-sql') as Element).classList.contains('cm-content'),
      ).toBe(true);
      cleanup();
    }, 30000);
  }
});
