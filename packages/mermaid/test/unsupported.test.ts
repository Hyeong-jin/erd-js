// AC-MMD-009 지원하지 않는 문장 (REQ-MMD-009, design.md §7, §10.3).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mermaidAdapter } from '../src/index.js';
import { read } from './support.js';

const TEXT = readFileSync(new URL('./fixtures/unsupported.mmd', import.meta.url), 'utf8');

/** 이슈를 [종류, 줄, 열]로 */
const summary = (text: string) => read(text).errors.map((e) => [e.detail?.[0], e.line, e.column]);

const EXPECTED = [
  ['mermaid.skipped-statement', 8, 5],
  ['mermaid.skipped-statement', 12, 5],
  ['mermaid.skipped-statement', 13, 5],
  ['mermaid.skipped-statement', 14, 5],
  ['mermaid.class-suffix', 15, 5],
  ['mermaid.skipped-statement', 16, 5],
  ['mermaid.skipped-statement', 17, 5],
  ['mermaid.skipped-statement', 18, 5],
  ['mermaid.skipped-subgraph', 22, 5],
];

describe('AC-MMD-009 지원하지 않는 문장 모음', () => {
  it('이슈가 정확히 9건이고 모두 건너뜀 종류다(줄·열 = 문장 첫 낱말)', () => {
    expect(summary(TEXT)).toEqual(EXPECTED);
  });

  it('건너뜀 종류의 세부 값과 drop', () => {
    const { errors } = read(TEXT);
    expect(errors.map((e) => e.detail?.[1])).toEqual([
      'direction',
      'style',
      'classDef',
      'class',
      'big',
      'accTitle',
      'accDescr',
      'accDescr',
      'subgraph',
    ]);
    expect(errors.map((e) => e.drop)).toEqual([
      'line',
      'line',
      'line',
      'line',
      'key',
      'line',
      'line',
      'block',
      'none',
    ]);
  });

  it('subgraph 안의 엔티티·관계를 읽고 FK는 맞춤 규칙 2로 잇는다(지은 컬럼 없음)', () => {
    const { schema } = read(TEXT);
    expect(schema.tables.map((t) => t.id)).toEqual(['CUSTOMER', 'ORDER']);
    expect(schema.relationships).toHaveLength(1);
    expect([
      schema.relationships[0]?.parentColumnIds,
      schema.relationships[0]?.childColumnIds,
    ]).toEqual([['CUSTOMER.id'], ['ORDER.customer_id']]);
  });

  it('키워드를 대문자·섞은 꼴로 바꿔도 같은 결과다', () => {
    const upper = TEXT.replace('direction LR', 'DIRECTION LR')
      .replace('style CUSTOMER', 'Style CUSTOMER')
      .replace('classDef big', 'CLASSDEF big')
      .replace('class CUSTOMER big', 'CLASS CUSTOMER big')
      .replace('accTitle:', 'ACCTITLE:')
      .replace('accDescr: ', 'AccDescr: ')
      .replace('accDescr {', 'ACCDESCR {')
      .replace('subgraph S1', 'SUBGRAPH S1')
      .replace(/\n {4}end\n/, '\n    END\n');
    expect(upper).not.toBe(TEXT);
    expect(summary(upper)).toEqual(EXPECTED);
    expect(read(upper).schema).toEqual(read(TEXT).schema);
  });

  it('parse가 던지지 않는다', () => {
    expect(mermaidAdapter.parse(TEXT)).toEqual(read(TEXT).schema);
  });

  it('한 줄 {…} 꼴은 drop=line이고 다음 줄부터 다시 읽는다', () => {
    const { schema, errors } = read('erDiagram\n    accDescr { 한 줄 }\n    A\n');
    expect(errors.map((e) => [e.detail?.[0], e.drop])).toEqual([
      ['mermaid.skipped-statement', 'line'],
    ]);
    expect(schema.tables.map((t) => t.id)).toEqual(['A']);
  });

  describe("닫지 않은 '{'는 accDescr { 꼴에서만 여러 줄을 연다", () => {
    /** 건너뜀 이슈를 [세부 값, 줄, 열, drop]으로 */
    const skipped = (text: string) =>
      read(text)
        .errors.filter((e) => e.detail?.[0] === 'mermaid.skipped-statement')
        .map((e) => [e.detail?.[1], e.line, e.column, e.drop]);
    const RELATION = '    A ||--o{ B : r\n';

    it.each([
      ['accDescr: summary {draft', 'accDescr'],
      ['accTitle: t {x', 'accTitle'],
      ['classDef c fill:#f9f {', 'classDef'],
      ['style A fill:{', 'style'],
    ])('%s 줄의 { 는 글자일 뿐이고 다음 문장을 읽는다', (line, word) => {
      const text = `erDiagram\n    ${line}\n${RELATION}`;
      const { schema, errors } = read(text);
      expect(skipped(text)).toEqual([[word, 2, 5, 'line']]);
      expect(errors.filter((e) => e.detail?.[0] === 'mermaid.syntax')).toEqual([]);
      expect(schema.tables.map((t) => t.id)).toEqual(['A', 'B']);
      expect(schema.relationships).toHaveLength(1);
    });

    it.each([['accDescr {'], ['accDescr{'], ['ACCDESCR   {']])(
      '%s 는 } 까지 한 덩어리로 건너뛰고(drop=block) 그 뒤 문장을 읽는다',
      (open) => {
        const text = `erDiagram\n    ${open}\n        A ||--o{ C : 설명 안\n    }\n${RELATION}`;
        const { schema } = read(text);
        expect(skipped(text)).toEqual([[open.slice(0, 8), 2, 5, 'block']]);
        expect(schema.tables.map((t) => t.id)).toEqual(['A', 'B']);
        expect(schema.relationships).toHaveLength(1);
      },
    );

    // Mermaid는 accDescr 블록을 따옴표와 상관없이 첫 `}`에서 닫는다
    it.each([
      ['한 줄 블록에 홀수 개 "', '    accDescr { 27" monitor }\n', 'line'],
      ['안쪽 줄에 홀수 개 ", } 는 뒤 줄', '    accDescr {\n        27" monitor\n    }\n', 'block'],
      ['안쪽 줄의 " 뒤에 } ', '    accDescr {\n        a " b }\n', 'block'],
    ])('accDescr 블록 %s: 따옴표를 보지 않고 첫 } 에서 닫는다', (_name, block, drop) => {
      const text = `erDiagram\n${block}${RELATION}`;
      const { schema } = read(text);
      expect(skipped(text)).toEqual([['accDescr', 2, 5, drop]]);
      expect(schema.tables.map((t) => t.id)).toEqual(['A', 'B']);
      expect(schema.relationships).toHaveLength(1);
    });
  });

  it('관계 문장의 엔티티 :::클래스도 경고와 함께 버린다', () => {
    const { schema, errors } = read('erDiagram\n    A:::x ||--o{ B:::y : r\n');
    expect(
      errors.filter((e) => e.detail?.[0] === 'mermaid.class-suffix').map((e) => e.column),
    ).toEqual([5, 18]);
    expect(schema.relationships).toHaveLength(1);
  });
});
