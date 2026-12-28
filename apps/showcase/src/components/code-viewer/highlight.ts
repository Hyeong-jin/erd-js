// 공용 HighlightStyle과 편집기 테마 (SPEC-SITE-003 REQ-DOC-006, design.md §5). 색은 모두 styles.css의 --code-* 변수다.
// 밝음·어두움은 styles.css의 어두운 색 @media 블록이 변수 값을 바꾸므로 이 파일은 색 계획을 직접 읽지 않는다.
import { HighlightStyle } from '@codemirror/language';
import { EditorView } from '@codemirror/view';
import { tags as t } from '@lezer/highlight';

/** 모든 언어가 함께 쓰는 색 규칙 하나 */
export const siteHighlight = HighlightStyle.define([
  { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], color: 'var(--code-comment)' },
  {
    tag: [
      t.keyword,
      t.controlKeyword,
      t.definitionKeyword,
      t.moduleKeyword,
      t.operatorKeyword,
      t.modifier,
      t.self,
      t.processingInstruction,
      t.separator,
      t.meta,
    ],
    color: 'var(--code-keyword)',
  },
  {
    tag: [t.string, t.special(t.string), t.regexp, t.escape, t.url],
    color: 'var(--code-string)',
  },
  { tag: [t.number, t.integer, t.float, t.bool, t.null, t.atom], color: 'var(--code-number)' },
  {
    tag: [
      t.typeName,
      t.className,
      t.namespace,
      t.definition(t.variableName),
      t.special(t.variableName),
      t.function(t.variableName),
      t.function(t.propertyName),
      t.tagName,
      t.labelName,
    ],
    color: 'var(--code-name)',
  },
  { tag: [t.attributeName, t.propertyName, t.heading], color: 'var(--code-attr)' },
  { tag: t.heading, fontWeight: '600' },
  { tag: [t.operator, t.punctuation, t.bracket, t.angleBracket], color: 'var(--code-op)' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.strong, fontWeight: '600' },
  { tag: t.link, textDecoration: 'underline' },
  { tag: t.invalid, color: 'var(--code-ink)' },
]);

/** 편집기 틀: 글꼴·바탕·줄 번호·초점·선택. 테두리와 둥근 모서리는 styles.css의 .code-viewer 규칙이 맡는다 */
export const siteTheme = EditorView.theme({
  '&': {
    color: 'var(--code-ink)',
    backgroundColor: 'var(--code-bg)',
  },
  '.cm-scroller': {
    fontFamily: 'var(--font-code)',
    lineHeight: '1.55',
  },
  '.cm-content': {
    caretColor: 'var(--code-ink)',
  },
  '.cm-cursor, .cm-dropCursor': {
    borderLeftColor: 'var(--code-ink)',
  },
  // 줄 번호 칸을 가로질러 끌어 골라도 줄 번호가 복사되지 않게 한다(plan.md R7, AC-DOC-003 (5) 실제 브라우저에서 확인)
  '.cm-gutters': {
    backgroundColor: 'var(--code-bg)',
    color: 'var(--code-gutter)',
    border: 'none',
    borderRight: '1px solid var(--rule)',
    userSelect: 'none',
    WebkitUserSelect: 'none',
  },
  '.cm-selectionBackground, &.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground':
    {
      backgroundColor: 'var(--code-selection)',
    },
  '.cm-content ::selection': {
    backgroundColor: 'var(--code-selection)',
  },
  '&.cm-focused': {
    outline: '2px solid var(--relation)',
    outlineOffset: '1px',
  },
  '.cm-placeholder': {
    color: 'var(--code-gutter)',
  },
});
