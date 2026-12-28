// Markdown 페이지의 데모 (REQ-SITE-010, AC-SITE-010): markdown-it + erd 어댑터로 HTML을 만들고 renderErdBlocks가 erd 블록을 다이어그램 자리로 바꾼다.
// happy-dom에는 WebGL2가 없어 엔진이 붙지 않고 원문 코드 블록으로 되돌아간다. 그리기는 브라우저 확인 대상이다.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseErd } from '@erd-js/core/model';
import { translate, type Lang } from '../src/i18n/i18n';
import { MARKDOWN_DEMOS, sampleMarkdown } from '../src/demos/markdown-demos';

const t = (lang: Lang) => (key: Parameters<typeof translate>[1]) => translate(lang, key);

/** 마크다운 글 안의 ```erd 펜스 본문 */
const erdFences = (text: string): string[] =>
  [...text.matchAll(/```erd\n([\s\S]*?)```/g)].map((m) => m[1] as string);

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('sample markdown', () => {
  it('has two erd code blocks that parse without errors, and a code block in another language', () => {
    for (const lang of ['en', 'ko'] as const) {
      const text = sampleMarkdown(t(lang));
      const blocks = erdFences(text);
      expect(blocks).toHaveLength(2);
      for (const block of blocks) expect(parseErd(block).errors).toEqual([]);
      expect(text).toContain('```sql');
    }
  });

  it('writes the prose in the site language', () => {
    expect(sampleMarkdown(t('ko'))).toMatch(/[가-힣]/);
    expect(sampleMarkdown(t('en'))).not.toMatch(/[가-힣]/);
    expect(sampleMarkdown(t('ko'))).toContain(translate('ko', 'markdown.sample.title'));
  });
});

describe('markdown-it with the erd adapter', () => {
  it('turns only erd fences into placeholder elements and keeps other code blocks', () => {
    const md = MARKDOWN_DEMOS.parser.run();
    const html = md.render(sampleMarkdown(t('en')));
    expect(html.match(/data-erd-js="1"/g)).toHaveLength(2);
    expect(html).toContain('class="language-sql"');
  });

  it('escapes raw HTML in the markdown (html option off)', () => {
    const md = MARKDOWN_DEMOS.parser.run();
    const html = md.render('<img src=x onerror=alert(1)>\n\n```erd\n<script>x</script>\n```\n');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });
});

describe('click activation demo (SPEC-MDVIEW-001 REQ-MDV-013·024, AC-MDV-013 (다), AC-MDV-023)', () => {
  const preview = (): HTMLElement => {
    const el = document.createElement('div');
    document.body.append(el);
    return el;
  };

  it('keeps the existing render demo on the default activation with its recorded options', () => {
    const source = MARKDOWN_DEMOS.render.run.toString();
    expect(source).not.toContain('activation');
    expect(source).toContain('maxEngines: 2');
    expect(source).toContain('height: 300');
    expect(source).toMatch(/fonts: \{ webFonts: \[\] \}/);
  });

  it('passes click activation, read-only active options with the built-in UI, and hides the inspector and minimap inline', async () => {
    const demo = MARKDOWN_DEMOS.clickView;
    expect(demo.keyCalls).toContain("activation: 'click'");
    expect(demo.keyCalls).toContain('readOnly: true');
    expect(demo.keyCalls.some((c) => c.startsWith('erdUi('))).toBe(true);
    const calls: Record<string, unknown>[] = [];
    vi.resetModules();
    vi.doMock('@erd-js/markdown', async (importOriginal) => {
      const real = await importOriginal<typeof import('@erd-js/markdown')>();
      return {
        ...real,
        renderErdBlocks: (root: ParentNode, options: Record<string, unknown>) => {
          calls.push(options);
          return real.renderErdBlocks(root, options);
        },
      };
    });
    const { MARKDOWN_DEMOS: mocked } = await import('../src/demos/markdown-demos');
    const md = mocked.parser.run();
    const el = preview();
    const labels = { image: 'ERD block {n} — press to open' };
    const handle = mocked.clickView.run(md, el, sampleMarkdown(t('en')), null, labels);
    vi.doUnmock('@erd-js/markdown');
    expect(handle.blocks).toHaveLength(2);
    const options = calls[0] as {
      activation: string;
      active: { editor: { readOnly: boolean; ui: unknown }; hideInline: string[] };
      editor: { fonts: { webFonts: string[] } };
      labels: unknown;
    };
    expect(options.activation).toBe('click');
    expect(options.active.editor.readOnly).toBe(true);
    expect(typeof options.active.editor.ui).toBe('function');
    expect(options.active.hideInline).toEqual(['inspector', 'minimap']);
    expect(options.editor.fonts.webFonts).toEqual([]);
    expect(options.labels).toBe(labels);
    expect('onChange' in options).toBe(false);
    // 원문 사본 이미지 버튼에 넘긴 문구가 쓰인다
    expect(el.querySelector('.erd-js-still')?.getAttribute('aria-label')).toBe(
      'ERD block 1 — press to open',
    );
    handle.release();
  });

  it('passes the same in-memory image store and a fixed version string on every render (AC-MDV-023 M2, design.md §8)', async () => {
    expect(MARKDOWN_DEMOS.clickView.keyCalls.some((c) => c.startsWith('cache: {'))).toBe(true);
    const calls: Record<string, unknown>[] = [];
    vi.resetModules();
    vi.doMock('@erd-js/markdown', async (importOriginal) => {
      const real = await importOriginal<typeof import('@erd-js/markdown')>();
      return {
        ...real,
        renderErdBlocks: (root: ParentNode, options: Record<string, unknown>) => {
          calls.push(options);
          return real.renderErdBlocks(root, options);
        },
      };
    });
    const { MARKDOWN_DEMOS: mocked } = await import('../src/demos/markdown-demos');
    const md = mocked.parser.run();
    const el = preview();
    const first = mocked.clickView.run(md, el, sampleMarkdown(t('en')), null, {});
    const second = mocked.clickView.run(md, el, sampleMarkdown(t('ko')), first, {});
    vi.doUnmock('@erd-js/markdown');
    second.release();
    const [a, b] = calls as {
      cache?: { store: { get: unknown; set: unknown }; version: string };
    }[];
    expect(a?.cache).toBeDefined();
    expect(b?.cache?.store).toBe(a?.cache?.store);
    expect(typeof a?.cache?.store.get).toBe('function');
    expect(typeof a?.cache?.store.set).toBe('function');
    expect(b?.cache?.version).toBe(a?.cache?.version);
    expect(a?.cache?.version).toMatch(/\S/);
  });

  it('the click demo image store keeps what it was given and answers null for unknown keys', async () => {
    const calls: {
      cache: {
        store: { get(k: string): Promise<Blob | null>; set(k: string, v: Blob): Promise<void> };
      };
    }[] = [];
    vi.resetModules();
    vi.doMock('@erd-js/markdown', async (importOriginal) => {
      const real = await importOriginal<typeof import('@erd-js/markdown')>();
      return {
        ...real,
        renderErdBlocks: (root: ParentNode, options: never) => {
          calls.push(options);
          return real.renderErdBlocks(root, options);
        },
      };
    });
    const { MARKDOWN_DEMOS: mocked } = await import('../src/demos/markdown-demos');
    const handle = mocked.clickView.run(mocked.parser.run(), preview(), '', null, {});
    vi.doUnmock('@erd-js/markdown');
    handle.release();
    const store = calls[0]?.cache.store;
    const image = new Blob(['x'], { type: 'image/png' });
    expect(await store?.get('k')).toBe(null);
    await store?.set('k', image);
    expect(await store?.get('k')).toBe(image);
  });

  it('releases the previous click handle before rendering again', () => {
    const el = preview();
    const md = MARKDOWN_DEMOS.parser.run();
    const first = MARKDOWN_DEMOS.clickView.run(md, el, sampleMarkdown(t('ko')), null, {});
    const firstBlock = first.blocks[0] as HTMLElement;
    const second = MARKDOWN_DEMOS.clickView.run(md, el, sampleMarkdown(t('ko')), first, {});
    expect(first.stateOf(firstBlock)).toBe(null);
    expect(second.blocks).toHaveLength(2);
    second.release();
  });
});

describe('rendering the preview', () => {
  const preview = (): HTMLElement => {
    const el = document.createElement('div');
    document.body.append(el);
    return el;
  };

  it('renders the markdown and gives each erd block a diagram frame', () => {
    const el = preview();
    const md = MARKDOWN_DEMOS.parser.run();
    const handle = MARKDOWN_DEMOS.render.run(md, el, sampleMarkdown(t('en')), null, () => {});
    expect(handle.blocks).toHaveLength(2);
    expect(el.querySelectorAll('.erd-js-frame')).toHaveLength(2);
    expect(el.querySelector('h2')).not.toBe(null);
    handle.release();
    expect(el.querySelectorAll('.erd-js-frame')).toHaveLength(0);
  });

  it('creates the block engines through the 100% wrapper; without WebGL2 the source stays', async () => {
    // happy-dom의 IntersectionObserver는 배치를 계산하지 않아 알리지 않는다. 관찰자가 없으면 renderErdBlocks는 모든 블록을 보이는 것으로 본다
    vi.stubGlobal('IntersectionObserver', undefined);
    const el = preview();
    const md = MARKDOWN_DEMOS.parser.run();
    const handle = MARKDOWN_DEMOS.render.run(md, el, sampleMarkdown(t('en')), null, () => {});
    // 붙이기는 다음 프레임에 한 블록씩 일어난다
    for (let i = 0; i < 4; i += 1) await new Promise((r) => requestAnimationFrame(r));
    for (const block of handle.blocks) expect(handle.stateOf(block)).toBe('unsupported');
    // happy-dom에는 캔버스가 없어 엔진을 해제하고 원문 코드 블록을 다시 보인다(O8)
    expect(el.querySelectorAll('.erd-js-frame')).toHaveLength(0);
    expect(el.querySelectorAll('pre code.language-erd')).toHaveLength(2);
    handle.release();
  });

  it('releases the previous handle before rendering again', () => {
    const el = preview();
    const md = MARKDOWN_DEMOS.parser.run();
    const first = MARKDOWN_DEMOS.render.run(md, el, sampleMarkdown(t('en')), null, () => {});
    const firstBlock = first.blocks[0] as HTMLElement;
    const second = MARKDOWN_DEMOS.render.run(
      md,
      el,
      '```erd\nerd 1\ntable a {\n  id INT [pk]\n}\n```\n',
      first,
      () => {},
    );
    // 앞 손잡이는 해제되어 자기 블록을 더 모른다
    expect(first.stateOf(firstBlock)).toBe(null);
    expect(second.blocks).toHaveLength(1);
    expect(el.querySelectorAll('.erd-js-frame')).toHaveLength(1);
    second.release();
  });
});

// SPEC-UI-005 AC-FIT-011 (8): 그리기 데모의 createEditor 감싸개가 처음 화면을 내용 범위와 보기 여백으로 계산한다.
// 예제 원문에는 그룹이 없지만(BT) 사용자가 그룹을 쓸 수 있으므로(BG) 같은 규칙으로 맞는지 둘 다 본다
describe('render demo start view (SPEC-UI-005 AC-FIT-011 (8))', () => {
  const BT = { x: 0, y: 0, width: 500, height: 200 };
  const BG = { x: 0, y: -48, width: 600, height: 500 };

  it('opens each block at 100% with the content top-left 24 px inside, with and without a group', async () => {
    const setViewport = vi.fn();
    let bounds: typeof BT | null = BT;
    type Captured = { createEditor?: (host: HTMLElement, options: object) => unknown };
    const seen: { options: Captured | null } = { options: null };
    vi.resetModules();
    vi.doMock('@erd-js/core', async (importOriginal) => ({
      ...(await importOriginal<typeof import('@erd-js/core')>()),
      createErd: () => ({
        setViewport,
        getContentBounds: () => (bounds ? { ...bounds } : null),
        getViewInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
      }),
    }));
    vi.doMock('@erd-js/markdown', async (importOriginal) => ({
      ...(await importOriginal<typeof import('@erd-js/markdown')>()),
      renderErdBlocks: (_root: ParentNode, options: Captured) => {
        seen.options = options;
        return { blocks: [], release: () => {}, stateOf: () => null };
      },
    }));
    const { MARKDOWN_DEMOS: mocked } = await import('../src/demos/markdown-demos');
    vi.doUnmock('@erd-js/core');
    vi.doUnmock('@erd-js/markdown');
    mocked.render.run(mocked.parser.run(), document.createElement('div'), '', null, () => {});
    const createEditor = seen.options?.createEditor;
    if (!createEditor) throw new Error('no createEditor');
    createEditor(document.createElement('div'), {});
    expect(setViewport).toHaveBeenLastCalledWith({ x: -24, y: -24, zoom: 1 });
    bounds = BG;
    createEditor(document.createElement('div'), {});
    expect(setViewport).toHaveBeenLastCalledWith({ x: -24, y: -72, zoom: 1 });
    // 내용 범위가 없으면 엔진 화면을 그대로 둔다
    bounds = null;
    createEditor(document.createElement('div'), {});
    expect(setViewport).toHaveBeenCalledTimes(2);
  });
});
