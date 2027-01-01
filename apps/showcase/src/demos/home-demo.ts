// 홈의 전체 편집기 데모 (SPEC-SITE-001 REQ-SITE-004, AC-SITE-004): 예제 스키마 + 내장 UI 여덟 부품.
// 내장 UI 문구는 사이트 언어를 따른다(영어면 UI_LABELS_EN을 labels로 넘긴다).
import { createErd, type ErdEditor } from '@erd-js/core';
import { erdAdapter, loadSchema } from '@erd-js/core/model';
import { erdUi } from '@erd-js/core/ui';
import type { Lang } from '../i18n/i18n';
import type { Demo } from './demo';
import { sampleErd, startViewport } from './sample-schema';
import { UI_LABELS_EN, uiLabelsFor } from './ui-labels-en';

function createHomeEditor(host: HTMLElement, lang: Lang): ErdEditor {
  const { schema } = loadSchema(sampleErd(lang), erdAdapter);
  const labels = uiLabelsFor(lang);
  const editor = createErd(host, {
    schema,
    // 사이트는 웹 글꼴을 싣지 않는다: 기다리지 않고 시스템 글꼴로 바로 그린다
    fonts: { webFonts: [] },
    ui: erdUi(labels ? { labels } : {}),
  });
  // 툴바 아래에서 100%로 연다: 전체 맞춤은 틀 크기에 따라 컬럼 행을 막대로 그리는 배율이 될 수 있다.
  // 내장 UI는 createErd 안에서 툴바가 덮는 높이를 위쪽 보기 여백으로 알렸다(SPEC-UI-005)
  const start = startViewport(editor.getContentBounds(), editor.getViewInsets(), host.clientWidth);
  if (start) editor.setViewport(start);
  return editor;
}

/** 영어 문구 표의 앞부분만 조각에 보인다(전체 표는 키 96개) */
const labelLines = (): string =>
  Object.entries(UI_LABELS_EN)
    .slice(0, 3)
    .map(([key, value]) => `      ${key}: '${value}',`)
    .join('\n');

function homeSnippet(lang: Lang): string {
  const ui =
    lang === 'en'
      ? `erdUi({
    // The built-in labels are Korean; pass English ones (every key is in UI_LABELS)
    labels: {
${labelLines()}
      // …
    },
  })`
      : 'erdUi()';
  return `import { createErd } from '@erd-js/core';
import { erdAdapter, loadSchema } from '@erd-js/core/model';
import { erdUi } from '@erd-js/core/ui';

// host needs a size and a parent element: the built-in UI is placed in the parent
const { schema } = loadSchema(erdText, erdAdapter);
const editor = createErd(host, {
  schema,
  fonts: { webFonts: [] },
  ui: ${ui},
});

// Start at 100% with the content's top-left (group titles included)
// 24 px inside the canvas,
// below the built-in toolbar, so column names are readable
const bounds = editor.getContentBounds();
if (bounds) {
  editor.setViewport({
    x: bounds.x - editor.getViewInsets().left - 24,
    y: bounds.y - editor.getViewInsets().top - 24,
    zoom: 1,
  });
}

// When you are done: remove the UI and give back the WebGL context
editor.release();`;
}

export const HOME_DEMO = {
  keyCalls: [
    'loadSchema(',
    'createErd(host, {',
    'erdUi(',
    'editor.getContentBounds()',
    'editor.getViewInsets()',
    'editor.setViewport(',
  ],
  snippet: homeSnippet,
  run: createHomeEditor,
} satisfies Demo;
