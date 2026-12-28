// 화면 맞춤 페이지의 데모 (SPEC-SITE-003 REQ-DOC-014, 근거 SPEC-UI-005). 내장 UI 없는 엔진에 보기 여백을 주고 맞추며,
// 내용 범위를 읽는다. run과 snippet은 같은 호출을 한다(test/snippets.test.ts).
import { createErd, type ErdEditor, type ViewInsets, type WorldRect } from '@erd-js/core';
import type { Lang } from '../i18n/i18n';
import type { Demo } from './demo';
import { loadSampleSchema } from './sample-schema';

const create = {
  keyCalls: ['createErd(host, { schema'],
  snippet: `import { createErd } from '@erd-js/core';

// Without the built-in UI nothing covers the canvas, so the
// insets start at 0 and the editor opens fitted to the diagram
const editor = createErd(host, { schema, fonts: { webFonts: [] } });`,
  run(host: HTMLElement, lang: Lang): ErdEditor {
    return createErd(host, { schema: loadSampleSchema(lang), fonts: { webFonts: [] } });
  },
} satisfies Demo;

const insets = {
  keyCalls: ['editor.setViewInsets({ top })', 'editor.fitAll()', 'editor.getViewInsets()'],
  snippet: `// Your own bar covers the top 96 px of the canvas
editor.setViewInsets({ top });

// Fit into the rest, with a 24 px margin
editor.fitAll();

// A copy of all four sides: { top, right, bottom, left }
const now = editor.getViewInsets();`,
  run(editor: ErdEditor, top: number): ViewInsets {
    editor.setViewInsets({ top });
    editor.fitAll();
    return editor.getViewInsets();
  },
} satisfies Demo;

const bounds = {
  keyCalls: ['editor.getContentBounds()'],
  snippet: `// World rectangle around the visible tables and groups
// (group title bands included), or null when nothing is drawn
const bounds = editor.getContentBounds();`,
  run(editor: ErdEditor): WorldRect | null {
    return editor.getContentBounds();
  },
} satisfies Demo;

/** 페이지를 떠날 때(정리) 엔진을 놓는다(M4 F-10, 컬럼 꾸밈·Mermaid 페이지와 같은 꼴) */
const release = {
  keyCalls: ['editor.release()'],
  snippet: `// When you are done: give back the WebGL context
editor.release();`,
  run(editor: ErdEditor): void {
    editor.release();
  },
} satisfies Demo;

export const FIT_VIEW_DEMOS = { create, insets, bounds, release };
