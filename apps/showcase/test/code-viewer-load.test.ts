// 늦은 불러오기·대체·정리 (SPEC-SITE-003 REQ-DOC-007·008, AC-DOC-007·008). 불러오기를 멈추거나 실패시켜 경합을 재현한다.
import { EditorView } from '@codemirror/view';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  defaultLoader,
  loadCore,
  loadLanguage,
  loadViewer,
  setLoaderForTests,
} from '../src/components/code-viewer/load';
import { LANGUAGE_LOADERS } from '../src/components/code-viewer/languages';
import { translate, type Lang } from '../src/i18n/i18n';
import type { PageContext, PageModule } from '../src/page';
import dataFormats from '../src/pages/data-formats';
import home from '../src/pages/home';
import markdownPage from '../src/pages/markdown';
import notFound from '../src/pages/not-found';
import performancePage from '../src/pages/performance';
import {
  resetLoader,
  settle,
  useFailingLoader,
  useImmediateLoader,
  useStoppedLoader,
} from './viewer-loaders';

const ctx = (lang: Lang): PageContext => ({
  lang,
  t: (key) => translate(lang, key),
  navigate: () => undefined,
});

const mountPage = (page: PageModule, lang: Lang, main = document.createElement('main')) => {
  if (!main.isConnected) document.body.append(main);
  return { main, cleanup: page.mount(main, ctx(lang)) };
};

afterEach(() => {
  resetLoader();
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('load cache (design.md §3.1)', () => {
  it('forgets a failed language load so the next page tries again', async () => {
    const spy = vi
      .spyOn(LANGUAGE_LOADERS as Record<string, () => Promise<unknown>>, 'yaml')
      .mockRejectedValueOnce(new Error('chunk load failed (test)'));
    await expect(loadLanguage('yaml')).rejects.toThrow('chunk load failed');
    await Promise.resolve();
    await expect(loadLanguage('yaml')).resolves.toBeDefined();
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('loads the CM6 bundle once and returns the same promise afterwards', async () => {
    const first = loadCore();
    expect(loadCore()).toBe(first);
    const cm = await first;
    expect(typeof cm.createView).toBe('function');
  });

  it('loads each language once; ts and tsx share one chunk', async () => {
    const ts = loadLanguage('ts');
    expect(loadLanguage('ts')).toBe(ts);
    expect(loadLanguage('tsx')).not.toBe(ts);
    await expect(Promise.all([ts, loadLanguage('tsx')])).resolves.toHaveLength(2);
  });

  it('the default loader gives no language extension for plain', async () => {
    const modules = await defaultLoader('plain');
    expect(modules.language).toBeNull();
    expect(typeof modules.cm.createView).toBe('function');
  });

  it('loadViewer goes through the test hook and back to the default loader', async () => {
    const fake = vi.fn(() => Promise.reject(new Error('x')));
    setLoaderForTests(fake);
    await expect(loadViewer('ts')).rejects.toThrow('x');
    expect(fake).toHaveBeenCalledWith('ts');
    setLoaderForTests(null);
    await expect(loadViewer('plain')).resolves.toHaveProperty('language', null);
  });
});

describe('AC-DOC-007 data formats page with a late load', () => {
  it('(1) mount returns synchronously with three fallback text areas holding the sample', () => {
    useStoppedLoader();
    const { main, cleanup } = mountPage(dataFormats, 'en');
    const areas = [...main.querySelectorAll('.format-pane textarea')] as HTMLTextAreaElement[];
    expect(areas.map((a) => a.id)).toEqual(['format-erd', 'format-json', 'format-yaml']);
    expect(areas[0]?.value).toMatch(/^erd 1/);
    expect(JSON.parse(areas[1]?.value ?? '').tables).toHaveLength(4);
    expect(areas[2]?.value).toContain('physicalName: customer');
    expect(main.querySelector('.cm-editor')).toBeNull();
    cleanup();
  });

  it('(2) carries text typed into the fallback, the focus and the caret into the editor', async () => {
    const { release } = useStoppedLoader();
    const { main, cleanup } = mountPage(dataFormats, 'en');
    const area = main.querySelector('#format-erd') as HTMLTextAreaElement;
    area.value += '\n// typed';
    area.dispatchEvent(new Event('input'));
    area.focus();
    area.setSelectionRange(area.value.length, area.value.length);
    expect(document.activeElement).toBe(area);
    release();
    await vi.waitFor(() =>
      expect(main.querySelectorAll('.format-pane .cm-editor')).toHaveLength(3),
    );
    const content = main.querySelector('#format-erd') as HTMLElement;
    expect(content.classList.contains('cm-content')).toBe(true);
    const view = EditorView.findFromDOM(content) as EditorView;
    expect(view.state.doc.toString().endsWith('// typed')).toBe(true);
    expect(document.activeElement).toBe(content);
    expect(view.state.selection.main.head).toBe(view.state.doc.length);
    cleanup();
  });

  it('(3) a failed load keeps the page working on the fallback and leaks no error', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    useFailingLoader();
    const { main, cleanup } = mountPage(dataFormats, 'en');
    await Promise.resolve();
    await Promise.resolve();
    const pane = (name: string) => main.querySelector(`#format-${name}`) as HTMLTextAreaElement;
    pane('erd').value = pane('erd').value.replace(
      'rel customer',
      'table note {\n  id BIGINT [pk]\n}\nrel customer',
    );
    pane('erd').dispatchEvent(new Event('input'));
    vi.advanceTimersByTime(400);
    expect(JSON.parse(pane('json').value).tables).toHaveLength(5);
    expect(pane('yaml').value).toContain('physicalName: note');
    expect(main.querySelector('.cm-editor')).toBeNull();
    cleanup();
  });

  it('(5) the performance page and the not-found page never call the loader', () => {
    const loader = vi.fn(() => new Promise<never>(() => undefined));
    setLoaderForTests(loader);
    for (const page of [performancePage, notFound]) {
      const { cleanup } = mountPage(page, 'en');
      cleanup();
    }
    expect(loader).not.toHaveBeenCalled();
  });
});

describe('AC-DOC-008 clean-up and remount', () => {
  it('(1) a load that lands after clean-up creates no view and changes nothing', async () => {
    for (const page of [dataFormats, markdownPage, home]) {
      const { release } = useStoppedLoader();
      const { main, cleanup } = mountPage(page, 'en');
      cleanup();
      const after = main.innerHTML;
      release();
      await settle();
      expect(main.querySelectorAll('.cm-editor')).toHaveLength(0);
      expect(document.querySelectorAll('.cm-editor')).toHaveLength(0);
      expect(main.innerHTML).toBe(after);
      document.body.replaceChildren();
    }
  });

  it('(2) clean-up after the upgrade destroys every view of the page', async () => {
    for (const page of [dataFormats, markdownPage, home]) {
      useImmediateLoader();
      const { main, cleanup } = mountPage(page, 'ko');
      await vi.waitFor(
        () => expect(main.querySelector('.code-viewer > pre, .code-viewer > textarea')).toBeNull(),
        { timeout: 15000, interval: 20 },
      );
      const count = main.querySelectorAll('.cm-editor').length;
      expect(count).toBe(main.querySelectorAll('.code-viewer').length);
      const destroy = vi.spyOn(EditorView.prototype, 'destroy');
      cleanup();
      expect(destroy).toHaveBeenCalledTimes(count);
      expect(document.querySelectorAll('.cm-editor')).toHaveLength(0);
      destroy.mockRestore();
      document.body.replaceChildren();
    }
  }, 30000);

  it('(3) a language switch remount ends with exactly the new page’s views', async () => {
    const { release } = useStoppedLoader();
    const main = document.createElement('main');
    document.body.append(main);
    const en = dataFormats.mount(main, ctx('en'));
    en();
    main.replaceChildren();
    const ko = dataFormats.mount(main, ctx('ko'));
    const viewers = main.querySelectorAll('.code-viewer').length;
    release();
    await vi.waitFor(() => expect(document.querySelectorAll('.cm-editor')).toHaveLength(viewers), {
      timeout: 15000,
      interval: 20,
    });
    await settle();
    expect(document.querySelectorAll('.cm-editor')).toHaveLength(viewers);
    ko();
  }, 30000);
});
