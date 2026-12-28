// AC-LAY-002 (SPEC-LAYOUT-001 REQ-LAY-002, design.md §7, 결정 L8) — 겹침 경고 상한 20과 OVERLAP_LIMIT 요약.
// 한 탭에서 한 겹침 코드가 20개를 넘으면 생성 차례 앞 20개만 내고, 그 코드·탭에 OVERLAP_LIMIT 하나를 더한다.
// 시험 입력의 테이블은 컬럼 하나씩이다(progress.md §E.1 N3).
import { describe, expect, it } from 'vitest';
import { lines, runJson } from './helpers.js';
import type { JsonDiagnostic } from './helpers.js';

const OVERLAP_CODES = ['TABLE_OVERLAP', 'CANVAS_OBJECT_OVER_TABLE', 'GROUP_OVER_TABLE'];
const range = (n: number): number[] => Array.from({ length: n }, (_, i) => i);

/** 컬럼 하나짜리 테이블 정의 줄 */
const tables = (names: readonly string[]): string[] =>
  names.flatMap((name) => [`table ${name} {`, '  id INT [pk]', '}']);

function check(name: string, text: string) {
  const { code, doc } = runJson([name], { [name]: text });
  const file = doc.files[0];
  if (file === undefined) throw new Error('no file');
  return { code, file, diagnostics: file.diagnostics };
}

const only = (diagnostics: readonly JsonDiagnostic[], code: string): JsonDiagnostic[] =>
  diagnostics.filter((d) => d.code === code);

const tabOf = (d: JsonDiagnostic): string =>
  d.message.endsWith('on the main canvas') ? 'main' : d.message.replace(/^.* in subject area /, '');

function lineOf(text: string, row: string): number {
  const index = text.split('\n').indexOf(row);
  if (index < 0) throw new Error(`no line ${row}`);
  return index + 1;
}

describe('AC-LAY-002 TABLE_OVERLAP 상한', () => {
  const names = range(30).map((i) => `t${i}`);
  const text = lines(
    'erd 1',
    ...tables(names),
    `area a1 "A1" { ${names.join(', ')} }`,
    '---',
    ...names.map((n) => `@pos ${n} 0 0`),
  );
  const { code, file, diagnostics } = check('thirty.erd', text);

  it('탭마다 TABLE_OVERLAP 20개와 OVERLAP_LIMIT 하나, 종료 1', () => {
    expect(code).toBe(1);
    const overlaps = only(diagnostics, 'TABLE_OVERLAP');
    expect(overlaps.filter((d) => tabOf(d) === 'main')).toHaveLength(20);
    expect(overlaps.filter((d) => tabOf(d) === '"a1"')).toHaveLength(20);
    expect(only(diagnostics, 'OVERLAP_LIMIT')).toHaveLength(2);
  });

  it('남는 20개는 생성 차례 앞 20개: j ≤ 5 쌍 15개와 j = 6, i ≤ 4 쌍 5개', () => {
    const expected: string[] = [];
    for (let j = 1; j <= 6; j++) {
      for (let i = 0; i < (j === 6 ? 5 : j); i++) expected.push(`t${j}>t${i}`);
    }
    for (const tab of ['main', '"a1"']) {
      const kept = only(diagnostics, 'TABLE_OVERLAP')
        .filter((d) => tabOf(d) === tab)
        .map((d) => `${String(d.details['elementId'])}>${String(d.details['relatedIds'])}`);
      expect(kept.sort()).toEqual([...expected].sort());
    }
  });

  it('OVERLAP_LIMIT 메시지와 모양: elementId t6, relatedIds [], @pos t6 줄', () => {
    const limits = only(diagnostics, 'OVERLAP_LIMIT');
    expect(limits.map((d) => d.message).sort()).toEqual([
      '415 more TABLE_OVERLAP warnings in subject area "a1" are not listed (limit 20 per code and tab)',
      '415 more TABLE_OVERLAP warnings on the main canvas are not listed (limit 20 per code and tab)',
    ]);
    for (const d of limits) {
      expect(d.severity).toBe('warning');
      expect(d.source).toBe('finding');
      expect(Object.keys(d.details)).toEqual(['elementKind', 'elementId', 'tableId', 'relatedIds']);
      expect(d.details['elementKind']).toBe('table');
      expect(d.details['elementId']).toBe('t6');
      expect(d.details['relatedIds']).toEqual([]);
      expect(d.line).toBe(lineOf(text, '@pos t6 0 0'));
      expect(d.hint).not.toBeNull();
    }
  });

  it('counts.warning이 낸 경고 수와 같다(겹침 + OVERLAP_LIMIT = 42)', () => {
    const warnings = diagnostics.filter((d) => d.severity === 'warning');
    expect(file.counts.warning).toBe(warnings.length);
    expect(
      diagnostics.filter((d) => [...OVERLAP_CODES, 'OVERLAP_LIMIT'].includes(d.code)),
    ).toHaveLength(42);
  });

  it('겹친 쌍이 꼭 20개면 OVERLAP_LIMIT 없이 20개', () => {
    const left = range(5).map((i) => `l${i}`);
    const right = range(5).map((i) => `r${i}`);
    const twenty = lines(
      'erd 1',
      ...tables([...left, ...right]),
      '---',
      ...left.map((n) => `@pos ${n} 0 0`),
      ...right.map((n) => `@pos ${n} 2000 0`),
    );
    const found = check('twenty.erd', twenty).diagnostics;
    expect(only(found, 'TABLE_OVERLAP')).toHaveLength(20);
    expect(only(found, 'OVERLAP_LIMIT')).toEqual([]);
  });

  it('21개면 메시지 N이 1이어도 같은 꼴', () => {
    // 일곱 테이블 쌍 21개
    const seven = range(7).map((i) => `s${i}`);
    const found = check(
      'seven.erd',
      lines('erd 1', ...tables(seven), '---', ...seven.map((n) => `@pos ${n} 0 0`)),
    ).diagnostics;
    expect(only(found, 'TABLE_OVERLAP')).toHaveLength(20);
    expect(only(found, 'OVERLAP_LIMIT').map((d) => d.message)).toEqual([
      '1 more TABLE_OVERLAP warnings on the main canvas are not listed (limit 20 per code and tab)',
    ]);
  });
});

describe('AC-LAY-002 다른 두 코드도 상한', () => {
  it('(b) 메모 21개가 테이블 t를 덮음: CANVAS_OBJECT_OVER_TABLE 20개 + OVERLAP_LIMIT 하나, 21번째 @box 줄', () => {
    const notes = range(21).map((i) => `n${i}`);
    const text = lines(
      'erd 1',
      ...tables(['t']),
      ...notes.map((n) => `note ${n} "memo"`),
      '---',
      '@pos t 0 0',
      ...notes.map((n) => `@box ${n} 0 0 100 60`),
    );
    const { diagnostics } = check('notes.erd', text);
    expect(only(diagnostics, 'CANVAS_OBJECT_OVER_TABLE')).toHaveLength(20);
    const limits = only(diagnostics, 'OVERLAP_LIMIT');
    expect(limits.map((d) => d.message)).toEqual([
      '1 more CANVAS_OBJECT_OVER_TABLE warnings on the main canvas are not listed (limit 20 per code and tab)',
    ]);
    expect(limits[0]?.details['elementId']).toBe('t');
    expect(limits[0]?.line).toBe(lineOf(text, '@box n20 0 0 100 60'));
  });

  it('(c) 그룹 상자가 테이블 21개를 덮음: GROUP_OVER_TABLE과 TABLE_OVERLAP이 따로 상한', () => {
    const others = range(21).map((i) => `x${i}`);
    const text = lines(
      'erd 1',
      ...tables(['gm', ...others]),
      'group g1 "G" { gm }',
      '---',
      '@pos gm 0 0',
      ...others.map((n) => `@pos ${n} 0 0`),
    );
    const { diagnostics } = check('group.erd', text);
    expect(only(diagnostics, 'GROUP_OVER_TABLE')).toHaveLength(20);
    expect(only(diagnostics, 'TABLE_OVERLAP')).toHaveLength(20);
    expect(
      only(diagnostics, 'OVERLAP_LIMIT')
        .map((d) => d.message)
        .sort(),
    ).toEqual([
      '1 more GROUP_OVER_TABLE warnings on the main canvas are not listed (limit 20 per code and tab)',
      '211 more TABLE_OVERLAP warnings on the main canvas are not listed (limit 20 per code and tab)',
    ]);
  });
});
