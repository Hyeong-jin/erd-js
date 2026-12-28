// AC-MMD-004 이슈 모양과 parse의 던짐 (REQ-MMD-004, design.md §7).
// M1은 meta-*를 뺀 종류 8개로 판정한다(plan.md §F). M2가 meta-version·meta-syntax·meta-mismatch 고정 데이터를 더해 11개로 다시 판정한다.
// 고정 데이터 첫 줄 `%% expect <종류> <줄>:<열>`이 기대 위치다(머리줄 앞 %% 주석은 판별이 건너뛴다).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ErdError } from '@erd-js/core/model';
import { mermaidAdapter } from '../src/index.js';
import { read, must } from './support.js';

const ISSUES: [string, string, boolean][] = [
  ['mermaid.syntax', 'line', true],
  ['mermaid.unclosed-block', 'block', true],
  ['mermaid.unsupported-cardinality', 'element', true],
  ['mermaid.skipped-statement', 'line', false],
  ['mermaid.skipped-subgraph', 'none', false],
  ['mermaid.class-suffix', 'key', false],
  ['mermaid.duplicate-attribute', 'element', false],
  ['mermaid.synthesized-column', 'none', false],
  // M2: 메타데이터 종류 셋을 더해 11개로 다시 판정한다
  ['mermaid.meta-version', 'line', false],
  ['mermaid.meta-syntax', 'line', false],
  ['mermaid.meta-mismatch', 'line', false],
];

const fixture = (kind: string): string =>
  readFileSync(
    new URL(`./fixtures/issue-${kind.slice('mermaid.'.length)}.mmd`, import.meta.url),
    'utf8',
  );

describe('AC-MMD-004 이슈 종류마다 고정 데이터 하나', () => {
  it.each(ISSUES)('%s (drop %s, 오류 등급 %s)', (kind, drop, error) => {
    const text = fixture(kind);
    const expected = /^%% expect (\S+) (\d+):(\d+)/.exec(text);
    expect(expected?.[1]).toBe(kind);
    const { schema, errors } = read(text);
    const hits = errors.filter((e) => e.detail?.[0] === kind);
    expect(hits).toHaveLength(1);
    const issue = must(hits[0]);
    expect([issue.line, issue.column]).toEqual([
      Number(must(expected)[2]),
      Number(must(expected)[3]),
    ]);
    expect('code' in issue).toBe(false);
    expect(issue.drop).toBe(drop);
    expect(issue.message).toMatch(/^[\x20-\x7E]+$/);
    if (error) {
      let thrown: unknown;
      try {
        mermaidAdapter.parse(text);
      } catch (e) {
        thrown = e;
      }
      expect(thrown).toBeInstanceOf(ErdError);
      expect((thrown as ErdError).code).toBe('INVALID_SCHEMA');
      expect((thrown as ErdError).cause).toEqual(errors);
    } else {
      expect(errors.every((e) => !ISSUES.some(([k, , err]) => err && k === e.detail?.[0]))).toBe(
        true,
      );
      expect(mermaidAdapter.parse(text)).toEqual(schema);
    }
  });

  it('종류마다 detail의 세부 값', () => {
    const detail = (kind: string) =>
      read(fixture(kind)).errors.find((e) => e.detail?.[0] === kind)?.detail;
    expect(detail('mermaid.syntax')).toEqual(['mermaid.syntax']);
    expect(detail('mermaid.unclosed-block')).toEqual(['mermaid.unclosed-block', 'CUSTOMER']);
    expect(detail('mermaid.unsupported-cardinality')).toEqual([
      'mermaid.unsupported-cardinality',
      'u',
    ]);
    expect(detail('mermaid.skipped-statement')).toEqual(['mermaid.skipped-statement', 'direction']);
    expect(detail('mermaid.skipped-subgraph')).toEqual(['mermaid.skipped-subgraph', 'subgraph']);
    expect(detail('mermaid.class-suffix')).toEqual(['mermaid.class-suffix', 'big']);
    expect(detail('mermaid.duplicate-attribute')).toEqual([
      'mermaid.duplicate-attribute',
      'CUSTOMER',
      'id',
    ]);
    expect(detail('mermaid.synthesized-column')).toEqual([
      'mermaid.synthesized-column',
      'CUSTOMER_id',
    ]);
    expect(detail('mermaid.meta-version')).toEqual(['mermaid.meta-version', '2']);
    expect(detail('mermaid.meta-syntax')).toEqual(['mermaid.meta-syntax']);
    expect(detail('mermaid.meta-mismatch')).toEqual(['mermaid.meta-mismatch']);
  });

  it('11개 종류가 design.md §7 표와 같다', () => {
    expect(ISSUES).toHaveLength(11);
  });

  it('닫지 않은 블록도 읽은 속성은 지킨다', () => {
    const { schema } = read(fixture('mermaid.unclosed-block'));
    expect(schema.tables[0]?.columns.map((c) => c.physicalName)).toEqual(['id']);
  });

  it('오류 등급 이슈가 없으면 parse는 read와 같은 스키마를 돌려준다', () => {
    const text = 'erDiagram\n    A ||--o{ B : x\n';
    expect(mermaidAdapter.parse(text)).toEqual(read(text).schema);
  });

  it('이슈 목록은 줄·열 순서다', () => {
    const { errors } = read(
      readFileSync(new URL('./fixtures/errors-mixed.mmd', import.meta.url), 'utf8'),
    );
    const positions = errors.map((e) => e.line * 1000 + e.column);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(errors.length).toBeGreaterThanOrEqual(6);
  });
});
