// AC-AG2-004·005 (SPEC-AGENT-002 REQ-AG2-004·005, design.md §3.1·§3.2) — 기본값 경고 둘.
// 새 경고는 CLI 안(lint.ts)에서만 나고 core 검사 결과(loadSchema)는 바뀌지 않는다(D1).
import { describe, expect, it } from 'vitest';
import { loadSchema, erdAdapter } from '@erd-js/core/model';
import { runJson } from './helpers.js';

const DEFAULTS = [
  'ACTIVE',
  'Y',
  "'EA'",
  '0',
  '-1.5',
  'true',
  'NULL',
  'current_timestamp',
  'now()',
  'SYSDATE',
  'IN PROGRESS',
  ' B ',
] as const;

/** 테이블 하나에 기본값 컬럼 12개(c1~c12). 컬럼 cN은 (N + 3)번째 줄 */
const TWELVE = [
  'erd 1',
  'table t {',
  '  id INT [pk]',
  ...DEFAULTS.map((v, i) => `  c${i + 1} VARCHAR(20) [default: "${v}"]`),
  '}',
  '',
].join('\n');

describe('AC-AG2-004 DEFAULT_UNQUOTED', () => {
  it('ACTIVE·Y·" B "의 컬럼 셋만, 그 컬럼 줄에 warning/finding/column, 힌트에 따옴표 꼴', () => {
    const { code, doc } = runJson(['t.erd'], { 't.erd': TWELVE });
    expect(code).toBe(1);
    const found = (doc.files[0]?.diagnostics ?? []).filter((d) => d.code === 'DEFAULT_UNQUOTED');
    expect(found.map((d) => d.line)).toEqual([4, 5, 15]);
    expect(found.map((d) => d.details['elementKind'])).toEqual(['column', 'column', 'column']);
    for (const d of found) {
      expect(d.severity).toBe('warning');
      expect(d.source).toBe('finding');
      expect(d.element?.kind).toBe('column');
      expect(d.details['tableId']).toBe('t');
      expect(d.details['relatedIds']).toEqual([]);
      expect(Object.keys(d.details)).toEqual(['elementKind', 'elementId', 'tableId', 'relatedIds']);
    }
    expect(found[0]?.message).toBe(
      'default value ACTIVE is a bare word; DDL reads it as a name, not as text',
    );
    expect(found[0]?.hint).toContain(`[default: "'ACTIVE'"]`);
    expect(found[1]?.hint).toContain(`[default: "'Y'"]`);
    expect(found[2]?.hint).toContain(`[default: "'B'"]`);
    expect(found[0]?.sourceLine).toBe('  c1 VARCHAR(20) [default: "ACTIVE"]');
    // 기본값 경고 말고는 아무 진단도 없다
    expect((doc.files[0]?.diagnostics ?? []).length).toBe(3);
  });

  it('JSON 형식 파일도 같은 경고를 낸다(줄은 그 컬럼의 id 줄)', () => {
    const schema = loadSchema(TWELVE, erdAdapter).schema;
    const json = JSON.stringify(schema, null, 2);
    const { code, doc } = runJson(['t.erd.json'], { 't.erd.json': json });
    expect(code).toBe(1);
    const found = (doc.files[0]?.diagnostics ?? []).filter((d) => d.code === 'DEFAULT_UNQUOTED');
    expect(found).toHaveLength(3);
    for (const d of found) expect(d.sourceLine?.trim()).toMatch(/^"id": "/);
  });

  it('core loadSchema의 검사 결과에는 새 코드가 없다(D1)', () => {
    const { findings } = loadSchema(TWELVE, erdAdapter);
    expect(findings.map((f) => f.code)).toEqual([]);
  });
});

const FOUR = ['SYSDATE', 'now()', 'NEWID()', 'true'];
const withTarget = (target: string | null): string =>
  [
    'erd 1',
    ...(target === null ? [] : [`@target ${target}`]),
    'table t {',
    '  id INT [pk]',
    ...FOUR.map((v, i) => `  c${i + 1} VARCHAR(20) [default: "${v}"]`),
    '}',
    '',
  ].join('\n');

const unsupported = (target: string | null) => {
  const { doc } = runJson(['t.erd'], { 't.erd': withTarget(target) });
  return (doc.files[0]?.diagnostics ?? []).filter((d) => d.code === 'DEFAULT_UNSUPPORTED');
};

describe('AC-AG2-005 DEFAULT_UNSUPPORTED', () => {
  it('(A) @target 없음: 0개', () => {
    expect(unsupported(null)).toEqual([]);
  });

  it('(B) postgresql: SYSDATE·NEWID() 2개, 메시지에 postgresql', () => {
    const found = unsupported('postgresql');
    expect(found.map((d) => d.sourceLine?.trim())).toEqual([
      'c1 VARCHAR(20) [default: "SYSDATE"]',
      'c3 VARCHAR(20) [default: "NEWID()"]',
    ]);
    expect(found[0]?.message).toBe(
      'default value SYSDATE is not supported by postgresql and export keeps it as written',
    );
    for (const d of found) {
      expect(d.message).toContain('postgresql');
      expect(d.severity).toBe('warning');
      expect(d.source).toBe('finding');
      expect(d.details['elementKind']).toBe('column');
      expect(d.hint).toEqual(expect.any(String));
    }
    expect(found[0]?.hint).toContain('oracle');
  });

  it('(C) oracle: NEWID() 1개 — now()·true는 바꾸기 표에 있어 경고 없음', () => {
    const found = unsupported('oracle');
    expect(found.map((d) => d.sourceLine?.trim())).toEqual(['c3 VARCHAR(20) [default: "NEWID()"]']);
    expect(found[0]?.message).toContain('oracle');
    expect(found[0]?.hint).toContain('mssql');
  });

  it('(D) mysql: SYSDATE·NEWID() 2개, 메시지에 mysql', () => {
    const found = unsupported('mysql');
    expect(found.map((d) => d.sourceLine?.trim())).toEqual([
      'c1 VARCHAR(20) [default: "SYSDATE"]',
      'c3 VARCHAR(20) [default: "NEWID()"]',
    ]);
    for (const d of found) expect(d.message).toContain('mysql');
  });
});
