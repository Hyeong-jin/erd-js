// .erd 토큰기 (SPEC-SITE-003 REQ-DOC-005, AC-DOC-005). DOM 없이 EditorState + 구문 트리로 토큰별 tag를 모은다.
import { ensureSyntaxTree } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { highlightTree, tagHighlighter, tags, type Tag } from '@lezer/highlight';
import { describe, expect, it } from 'vitest';
import { erdLanguage } from '../src/components/code-viewer/erd-language';

/** 판정에 쓰는 tag 이름. 더 구체적인 tag가 먼저 잡힌다(lineComment는 comment보다, special(variableName)은 variableName보다) */
const NAMED: readonly [Tag, string][] = [
  [tags.processingInstruction, 'processingInstruction'],
  [tags.lineComment, 'lineComment'],
  [tags.comment, 'comment'],
  [tags.keyword, 'keyword'],
  [tags.separator, 'separator'],
  [tags.meta, 'meta'],
  [tags.string, 'string'],
  [tags.special(tags.variableName), 'special(variableName)'],
  [tags.attributeName, 'attributeName'],
  [tags.operator, 'operator'],
  [tags.number, 'number'],
  [tags.typeName, 'typeName'],
  [tags.punctuation, 'punctuation'],
  [tags.variableName, 'variableName'],
  [tags.bool, 'bool'],
  [tags.null, 'null'],
];

const highlighter = tagHighlighter(NAMED.map(([tag, name]) => ({ tag, class: name })));

interface Token {
  readonly text: string;
  readonly tag: string;
  readonly from: number;
  readonly to: number;
}

const tokenize = (doc: string): Token[] => {
  const state = EditorState.create({ doc, extensions: [erdLanguage] });
  const tree = ensureSyntaxTree(state, state.doc.length, 5000);
  if (!tree) throw new Error('syntax tree did not finish');
  const out: Token[] = [];
  highlightTree(tree, highlighter, (from, to, classes) => {
    out.push({ text: state.sliceDoc(from, to), tag: classes, from, to });
  });
  return out;
};

const SAMPLE = [
  'erd 1',
  '// 주문 스키마',
  'table orders "주문" [color: "#336699"] {',
  '  id BIGINT [pk, auto]',
  '  memo VARCHAR(200) [default: "a \\"b\\" \\\\ c", note: "x"] // not a comment',
  '  index ix_a (id) [unique]',
  '}',
  'table `order item` {',
  '  ordered_at "주문 시각" TIMESTAMP [nn]',
  'rel customer ||--o{ orders [on_delete: cascade]',
  'group g "영역" [color: "#336699", fill: "#FFF3B0"] { orders }',
  'area a "영역 A" { orders }',
  '---',
  '@pos orders 120 -48.5',
  '@id orders t1',
  '@meta orders {"owner":"kim","n":3}',
  '@ext orders.memo {"style":{"bold":true}}',
  '@view names=both shadow=off',
  '@target postgresql',
  '@dbtype orders.memo postgresql text',
].join('\n');

describe('.erd tokenizer (AC-DOC-005)', () => {
  const tokens = tokenize(SAMPLE);
  /** 그 글의 모든 토큰 tag(같은 글이 여러 번 나오면 모두) */
  const tagsOf = (text: string): string[] =>
    tokens.filter((t) => t.text === text).map((t) => t.tag);
  const expectTag = (text: string, tag: string) => {
    const found = tagsOf(text);
    expect(found, `token ${JSON.stringify(text)}`).not.toHaveLength(0);
    expect(new Set(found), `token ${JSON.stringify(text)}`).toEqual(new Set([tag]));
  };

  it('marks the header line', () => {
    expectTag('erd', 'processingInstruction');
    expect(tokens[1]).toMatchObject({ text: '1', tag: 'number' });
  });

  it('marks a whole-line // comment as a line comment', () => {
    expectTag('// 주문 스키마', 'lineComment');
  });

  it('marks the five keywords', () => {
    for (const word of ['table', 'rel', 'group', 'area', 'index']) expectTag(word, 'keyword');
  });

  it('marks whole double-quoted strings with their escapes', () => {
    for (const text of [
      '"주문"',
      '"#336699"',
      '"a \\"b\\" \\\\ c"',
      '"x"',
      '"주문 시각"',
      '"영역"',
      '"#FFF3B0"',
      '"영역 A"',
      '"owner"',
      '"kim"',
      '"n"',
      '"style"',
      '"bold"',
    ])
      expectTag(text, 'string');
  });

  it('marks backtick names', () => {
    expectTag('`order item`', 'special(variableName)');
  });

  it('marks bracket attribute names, not their values', () => {
    for (const word of [
      'color',
      'pk',
      'auto',
      'default',
      'note',
      'unique',
      'on_delete',
      'fill',
      'nn',
    ])
      expectTag(word, 'attributeName');
    expectTag('cascade', 'variableName');
  });

  it('marks relationship symbols, the separator, tail directives and numbers', () => {
    expectTag('||--o{', 'operator');
    expectTag('---', 'separator');
    for (const word of ['@pos', '@id', '@meta', '@ext', '@view', '@target', '@dbtype'])
      expectTag(word, 'meta');
    for (const num of ['120', '-48.5', '200', '3']) expectTag(num, 'number');
    expectTag('true', 'bool');
  });

  it('marks the type slot after the column name, or after its logical-name string', () => {
    for (const word of ['BIGINT', 'VARCHAR', 'TIMESTAMP']) expectTag(word, 'typeName');
    for (const word of ['id', 'memo', 'ordered_at', 'orders', 'customer'])
      expect(tagsOf(word)).not.toContain('typeName');
  });

  it('does not mark // after other text as a comment', () => {
    const lines = SAMPLE.split('\n');
    const fifth = lines[4] ?? '';
    const line5 = lines.slice(0, 4).join('\n').length + 1;
    const lineEnd = line5 + fifth.length;
    const commentStart = line5 + fifth.indexOf('// not a comment');
    const onTail = tokens.filter((t) => t.from >= commentStart && t.to <= lineEnd);
    expect(onTail.map((t) => t.tag)).not.toContain('lineComment');
    expect(onTail.map((t) => t.tag)).not.toContain('comment');
  });
});

describe('.erd tokenizer never throws (AC-DOC-005)', () => {
  /** 고정 씨앗 의사 난수(mulberry32) */
  const random = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };

  const inBounds = (doc: string) => {
    const tokens = tokenize(doc);
    for (const t of tokens) {
      expect(t.from).toBeGreaterThanOrEqual(0);
      expect(t.to).toBeLessThanOrEqual(doc.length);
    }
  };

  it.each([
    ['empty text', ''],
    ['only CR LF', '\r\n'],
    ['a leading BOM', '﻿erd 1\ntable a {\n  id INT [pk]\n}\n'],
    ['a 10,000-character line', 'table '.padEnd(10000, 'x')],
    ['an unclosed string', '"abc'],
    ['an unclosed backtick and bracket', 'table `a [pk, "x'],
    ['stray symbols', '|| -- .. o{ |{ o| @ @@ [ ] , : = {}()'],
  ])('%s', (_name, doc) => {
    expect(() => inBounds(doc)).not.toThrow();
  });

  it('1,000 texts of pseudo-random bytes', () => {
    const next = random(20261203);
    for (let i = 0; i < 1000; i++) {
      const length = Math.floor(next() * 200);
      let doc = '';
      for (let j = 0; j < length; j++) doc += String.fromCharCode(Math.floor(next() * 256));
      expect(() => inBounds(doc)).not.toThrow();
    }
  });
});
