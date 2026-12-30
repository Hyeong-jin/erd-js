// Mermaid 페이지 (SPEC-SITE-003 REQ-DOC-014, AC-DOC-014 (2)~(5)). 편집 칸의 Mermaid 글을 @erd-js/mermaid로 바꿔
// .erd 글, 다이어그램, 줄·열 이슈를 보이는지 잰다. happy-dom, 진짜 엔진(WebGL2 없음 → 그리기 없이 불러오기만 돎), 진짜 CM6.
import { EditorView } from '@codemirror/view';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ErdEditor } from '@erd-js/core';
import { createFormatRegistry, erdAdapter, loadSchema } from '@erd-js/core/model';
import { mermaidAdapter } from '@erd-js/mermaid';
import { MERMAID_DEMOS, mermaidSample } from '../src/demos/mermaid-demos';
import { MERMAID_API_SAMPLE } from '../src/content/mermaid-samples';
import { LANGS, fill, translate, type Lang, type MessageKey } from '../src/i18n/i18n';
import type { PageContext } from '../src/page';
import mermaid from '../src/pages/mermaid';
import { resetLoader, useImmediateLoader, useStoppedLoader } from './viewer-loaders';

const ctx = (lang: Lang): PageContext => ({
  lang,
  t: (key) => translate(lang, key),
  navigate: () => undefined,
});
const t = (key: MessageKey): string => translate('en', key);

/** 엔터티 둘, 관계 하나인 erDiagram */
const DIAGRAM = `erDiagram
    CUSTOMER {
        int id PK
        string name
    }
    ORDER {
        int id PK
        int customer_id FK
    }
    CUSTOMER ||..o{ ORDER : "places"
`;
/** 타입 없는 속성(`name`만 있음) — 4번째 줄 */
const BROKEN = DIAGRAM.replace('string name', 'name');

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  resetLoader();
  document.body.replaceChildren();
});

describe('Mermaid sample and API', () => {
  it('the page sample reads without issues in both languages and keeps its many-to-many line', () => {
    for (const lang of LANGS) {
      const { schema, errors } = loadSchema(mermaidSample(lang), mermaidAdapter);
      expect(errors, lang).toEqual([]);
      expect(schema.tables).toHaveLength(3);
      expect(schema.relationships.map((r) => r.parentCardinality)).toEqual(['zeroOrMany', 'one']);
    }
  });

  it('the API snippet calls exist with the types it shows (read through loadSchema, parse, serialize)', () => {
    // 조각(content/mermaid-samples.ts)과 같은 호출. 형 검사(pnpm typecheck)가 조각의 꼴을 지킨다
    const { schema, errors } = loadSchema(DIAGRAM, mermaidAdapter);
    const strict = mermaidAdapter.parse(DIAGRAM);
    const mermaid = mermaidAdapter.serialize(schema);
    expect(errors).toEqual([]);
    expect(strict.tables).toHaveLength(2);
    expect(mermaid.startsWith('erDiagram\n')).toBe(true);
    expect(() => mermaidAdapter.parse(BROKEN)).toThrow(/INVALID_SCHEMA|error/);
    expect(erdAdapter.serialize(schema)).toContain('table CUSTOMER');
    const registry = createFormatRegistry();
    registry.register(mermaidAdapter);
    expect(registry.list()).toContain('mermaid');
    for (const call of [
      'loadSchema(text, mermaidAdapter)',
      'mermaidAdapter.parse(text)',
      'mermaidAdapter.serialize(schema, text)',
      'mermaidAdapter.serialize(schema)',
      'registry.register(mermaidAdapter)',
    ]) {
      expect(MERMAID_API_SAMPLE).toContain(call);
    }
  });
});

describe('Mermaid page (AC-DOC-014 (2)~(5))', () => {
  /** 뷰어가 모두 올라간 뒤(진짜 타이머) 대기 타이머만 가짜로 */
  const mountUpgraded = async (lang: Lang) => {
    useImmediateLoader();
    const page = mermaid;
    const main = document.createElement('main');
    document.body.append(main);
    const cleanup = page.mount(main, ctx(lang));
    await vi.waitFor(
      () => {
        expect(main.querySelectorAll('.cm-editor').length).toBeGreaterThan(0);
        expect(main.querySelector('.code-viewer > pre, .code-viewer > textarea')).toBeNull();
      },
      { timeout: 15000, interval: 20 },
    );
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    return { main, cleanup };
  };
  const viewAt = (main: HTMLElement, selector: string): EditorView => {
    const view = EditorView.findFromDOM(main.querySelector(selector) as HTMLElement);
    if (!view) throw new Error(`no editor at ${selector}`);
    return view;
  };
  const sourceView = (main: HTMLElement): EditorView => viewAt(main, '#mermaid-source');
  /** 사용자 입력 거래로 문서 전체를 바꾼다 */
  const replaceAll = (view: EditorView, text: string) =>
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: text },
      userEvent: 'input',
    });
  const status = (main: HTMLElement): string =>
    (main.querySelector('.mermaid-status') as HTMLElement).textContent ?? '';
  const issues = (main: HTMLElement): string[] =>
    [...main.querySelectorAll('.mermaid-issues li')].map((li) => li.textContent ?? '');

  it('(2)(3)(4) loads on edit: tables, issues with line and column, and the not-an-erDiagram message', async () => {
    const load = vi.spyOn(MERMAID_DEMOS.load, 'run');
    const { main, cleanup } = await mountUpgraded('en');
    const view = sourceView(main);
    // 처음 글도 불러와 보인다
    expect(status(main)).toBe(fill(t('mermaid.status.converted'), { issues: 0 }));

    // (2) 예제 erDiagram
    replaceAll(view, DIAGRAM);
    vi.advanceTimersByTime(300);
    expect(status(main)).toBe(fill(t('mermaid.status.converted'), { issues: 0 }));
    expect(issues(main)).toEqual([]);

    // (3) 타입 없는 속성 줄
    replaceAll(view, BROKEN);
    vi.advanceTimersByTime(300);
    expect(issues(main)[0]).toMatch(/^Line [45], column \d+: .+ \(mermaid\.syntax\)$/);

    // (4) erDiagram이 아닌 글: 문구만 바뀌고 다이어그램은 그대로다
    replaceAll(view, 'graph TD\nA-->B');
    vi.advanceTimersByTime(300);
    expect(load.mock.results.at(-1)?.value).toMatchObject({ ok: false });
    expect(status(main)).toBe(t('mermaid.status.notErDiagram'));
    expect(issues(main)).toEqual([]);
    cleanup();
  });

  it('an edit in the diagram rewrites only the changed part of the text', async () => {
    const create = vi.spyOn(MERMAID_DEMOS.create, 'run');
    const { main, cleanup } = await mountUpgraded('en');
    const editor = create.mock.results[0]?.value as ErdEditor;
    const view = sourceView(main);
    const before = view.state.doc.toString();
    editor.execute({ type: 'updateTable', tableId: 'COURSE', set: { physicalName: 'CLASS_' } });
    expect(view.state.doc.toString()).toBe(before.replaceAll('COURSE', 'CLASS_'));
    editor.undo();
    expect(view.state.doc.toString()).toBe(before);
    cleanup();
  });

  it('(5) an edit right before cleanup is dropped: no load after cleanup', async () => {
    const { main, cleanup } = await mountUpgraded('ko');
    const load = vi.spyOn(MERMAID_DEMOS.load, 'run');
    // 정리는 조각에 보이는 release 데모로 엔진을 놓는다(REQ-DOC-014)
    const release = vi.spyOn(MERMAID_DEMOS.release, 'run');
    replaceAll(sourceView(main), DIAGRAM);
    cleanup();
    vi.advanceTimersByTime(300);
    expect(load).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledOnce();
    expect(document.querySelectorAll('.cm-editor')).toHaveLength(0);
  });

  it('before CodeMirror loads, typing into the fallback text area converts the same way', async () => {
    useStoppedLoader();
    const page = mermaid;
    const main = document.createElement('main');
    document.body.append(main);
    const cleanup = page.mount(main, ctx('en'));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const area = main.querySelector('#mermaid-source') as HTMLTextAreaElement;
    expect(area.tagName).toBe('TEXTAREA');
    area.value = 'graph TD\nA-->B';
    area.dispatchEvent(new Event('input'));
    vi.advanceTimersByTime(300);
    expect(status(main)).toBe(t('mermaid.status.notErDiagram'));
    area.value = BROKEN;
    area.dispatchEvent(new Event('input'));
    vi.advanceTimersByTime(300);
    expect(issues(main).length).toBeGreaterThan(0);
    cleanup();
  });
});
