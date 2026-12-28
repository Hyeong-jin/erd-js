// 편집 가이드의 툴바 검색 조각 (SPEC-SITE-003 REQ-DOC-014, 근거 SPEC-UI-004). 내장 툴바 검색이 쓰는 엔진 검색을 코드로 부르고
// 첫 결과로 화면을 옮긴다. run과 snippet은 같은 호출을 한다(test/snippets.test.ts).
import type { ErdEditor } from '@erd-js/core';
import type { Demo } from './demo';

export type SearchResult = ReturnType<ErdEditor['search']>[number];

const search = {
  keyCalls: ['editor.search(query)', 'editor.focusElement(first.id)'],
  snippet: `// Tables and columns, by logical and physical name
// (case-insensitive, partial match, model order).
// A column result carries tableId: the table it belongs to
const results = editor.search(query);
const first = results[0];
if (first) {
  // Select it and centre its table, as the toolbar list does
  editor.focusElement(first.id);
}`,
  run(editor: ErdEditor, query: string): readonly SearchResult[] {
    const results = editor.search(query);
    const first = results[0];
    if (first) {
      editor.focusElement(first.id);
    }
    return results;
  },
} satisfies Demo;

export const TOOLBAR_SEARCH_DEMOS = { search };
