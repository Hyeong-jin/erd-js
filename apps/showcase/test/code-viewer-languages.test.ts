// 뷰어 언어 (SPEC-SITE-003 REQ-DOC-004, AC-DOC-004). 이름마다 진짜 언어 청크를 불러와 언어 이름·구문 트리를 본다.
import { language as languageFacet, ensureSyntaxTree } from '@codemirror/language';
import type { EditorView } from '@codemirror/view';
import { afterEach, describe, expect, expectTypeOf, it } from 'vitest';
import { createCodeSnippet, type CodeSnippetOptions } from '../src/components/code-snippet';
import { createCodeViewer } from '../src/components/code-viewer';
import {
  LANGUAGE_NAMES,
  normalizeLanguage,
  type LanguageName,
} from '../src/components/code-viewer/languages';
import { viewForTests } from '../src/components/code-viewer/load';
import { resetLoader, useImmediateLoader } from './viewer-loaders';

const SAMPLES: Readonly<Record<LanguageName, string>> = {
  ts: 'const a: number = 1;\n',
  tsx: 'const el = <div className="x">hi</div>;\n',
  shell: 'pnpm add @erd-js/core # install\n',
  json: '{ "a": [1, true, null] }\n',
  yaml: 'a: 1\nb: [x, y]\n',
  sql: 'CREATE TABLE a (id INT PRIMARY KEY);\n',
  markdown: '# Title\n\n```erd\nerd 1\n```\n',
  erd: 'erd 1\ntable a {\n  id INT [pk]\n}\n',
  plain: 'just text\n',
};

/** 언어 확장이 정한 언어 이름(plain은 없음 → null). lang-javascript의 tsx 방언도 이름은 typescript다(JSX는 아래 노드로 확인) */
const EXPECTED_NAME: Readonly<Record<LanguageName, string | null>> = {
  ts: 'typescript',
  tsx: 'typescript',
  shell: 'shell',
  json: 'json',
  yaml: 'yaml',
  sql: 'sql',
  markdown: 'markdown',
  erd: 'erd',
  plain: null,
};

const mount = async (name: string, doc: string): Promise<EditorView> => {
  const viewer = createCodeViewer({ doc, language: name, readOnly: true, wrap: true });
  document.body.append(viewer.root);
  await expect(viewer.ready).resolves.toBe(true);
  return viewForTests(viewer) as EditorView;
};

afterEach(() => {
  resetLoader();
  document.body.replaceChildren();
});

describe('viewer languages (AC-DOC-004)', () => {
  it('knows exactly the nine names', () => {
    expect([...LANGUAGE_NAMES]).toEqual([
      'ts',
      'tsx',
      'shell',
      'json',
      'yaml',
      'sql',
      'markdown',
      'erd',
      'plain',
    ]);
  });

  it.each(LANGUAGE_NAMES.map((name) => [name]))(
    '(1) %s loads its own language and parses the sample',
    async (name) => {
      useImmediateLoader();
      const view = await mount(name, SAMPLES[name]);
      const lang = view.state.facet(languageFacet);
      expect(lang?.name ?? null).toBe(EXPECTED_NAME[name]);
      if (lang) {
        const tree = ensureSyntaxTree(view.state, view.state.doc.length, 5000);
        expect(tree?.length).toBe(view.state.doc.length);
      }
    },
    20000,
  );

  it('(1) tsx parses JSX into a JSXElement node', async () => {
    useImmediateLoader();
    const view = await mount('tsx', SAMPLES.tsx);
    const tree = ensureSyntaxTree(view.state, view.state.doc.length, 5000);
    const names: string[] = [];
    tree?.iterate({ enter: (node) => void names.push(node.name) });
    expect(names).toContain('JSXElement');
  });

  it('(2) an unknown name reads as plain', async () => {
    expect(normalizeLanguage('cobol')).toBe('plain');
    expect(normalizeLanguage('ts')).toBe('ts');
    expect(normalizeLanguage('constructor')).toBe('plain');
    useImmediateLoader();
    const view = await mount('cobol', 'MOVE A TO B.');
    expect(view.state.facet(languageFacet)).toBeNull();
  });

  it('(3) a snippet must name its language (type test)', () => {
    expectTypeOf<CodeSnippetOptions>().toHaveProperty('language');
    expectTypeOf<undefined>().not.toExtend<CodeSnippetOptions['language']>();
    expectTypeOf<CodeSnippetOptions['language']>().toEqualTypeOf<LanguageName>();
    // 언어가 빠진 호출은 형 오류다(실행하지 않음)
    const missing = () =>
      // @ts-expect-error language is required
      createCodeSnippet({ code: 'x', t: (key) => key });
    expect(typeof missing).toBe('function');
  });
});
