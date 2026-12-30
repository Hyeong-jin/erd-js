// AC-CLI-018 (1)·(3), AC-CLI-025 — 힌트 목록 덮기(REQ-CLI-016, design.md §6.1)와 README 코드 표.
// core 코드 목록은 core 시험의 메시지 틀 표(CODE_TEMPLATES, 58개 — SPEC-AREA-001 M1에서 M5 몫을 앞당겨 63·64·65 더함)에서, 검사 결과 코드는 validate.ts의 타입에서 읽는다.
// 목록 사본을 두지 않으므로 core에 코드가 늘면 이 시험이 실패한다.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CODE_TEMPLATES, corpus } from '../../core/test/formats/erd-diagnostics.cases.js';
import { A0_ERD } from '../../core/test/support/area-schema.js';
import { HINTS } from '../src/hints.js';
import { runJson } from './helpers.js';

const CLI_CODES = ['ERD00', 'ERD90', 'ERD91', 'ERD92'];
/** CLI 안 검사(lint.ts)의 코드(SPEC-AGENT-002 D3). M2가 기본값 코드 둘, M3이 겹침 코드 셋을 더한다 */
const DEFAULT_CODES = ['DEFAULT_UNQUOTED', 'DEFAULT_UNSUPPORTED'];
const OVERLAP_CODES = ['TABLE_OVERLAP', 'CANVAS_OBJECT_OVER_TABLE', 'GROUP_OVER_TABLE'];
/** SPEC-LAYOUT-001 M1(결정 L8)이 겹침 상한 요약 코드를 더한다(5 → 6) */
const LIMIT_CODES = ['OVERLAP_LIMIT'];
const LINT_CODES = [...DEFAULT_CODES, ...OVERLAP_CODES, ...LIMIT_CODES];

/** validate.ts의 `LoadFindingCode` 타입에서 검사 결과 코드를 읽는다 */
function findingCodes(): string[] {
  const source = readFileSync(new URL('../../core/src/model/validate.ts', import.meta.url), 'utf8');
  const start = source.indexOf('export type LoadFindingCode =');
  const end = source.indexOf(';', start);
  return [...source.slice(start, end).matchAll(/'([A-Z_]+)'/g)].map((m) => m[1] as string);
}

const coreCodes = [...CODE_TEMPLATES.keys()].map((code) => `ERD${code}`);
const input = (id: string): string => {
  const found = corpus.find((c) => c.id === id);
  if (found === undefined) throw new Error(`no corpus case ${id}`);
  return found.input;
};
const diagnosticsOf = (id: string) =>
  runJson(['schema.erd'], { 'schema.erd': input(id) }).doc.files[0]?.diagnostics ?? [];

describe('AC-CLI-018 (1) 힌트 목록 덮기', () => {
  // SPEC-AREA-001 M1(M5 앞당김): @apos 오류 63·64·65를 더해 core 코드 55 → 58
  // SPEC-CANVAS-001 §2.5: 캔버스 물건 오류 66~69·78·79·80을 더해 58 → 65
  // SPEC-AGENT-002 AC-AG2-007: M2가 CLI 검사(lint.ts) 코드 둘을, M3이 겹침 코드 셋을 더한다(2 → 5)
  // 부모 끝이 여럿인 관계에 컬럼을 적은 오류 81을 더해 65 → 66
  it('core 코드 66개, CLI 코드 4개, 검사 결과 코드 19개, CLI 검사 코드 6개를 모두 담고 남는 키가 없다', () => {
    expect(LINT_CODES).toHaveLength(6);
    expect(coreCodes).toHaveLength(66);
    expect(findingCodes()).toHaveLength(19);
    const expected = [...coreCodes, ...CLI_CODES, ...findingCodes(), ...LINT_CODES].sort();
    const missing = expected.filter((code) => !(code in HINTS));
    const extra = Object.keys(HINTS).filter((code) => !expected.includes(code));
    expect(missing).toEqual([]);
    expect(extra).toEqual([]);
  });

  it('항목마다 기본 안내 문장이 비어 있지 않다', () => {
    for (const [code, entry] of Object.entries(HINTS)) {
      expect(typeof entry.text === 'function' || entry.text.length > 0, code).toBe(true);
    }
  });
});

describe('AC-CLI-018 (3) 안내만 하는 최악 사례', () => {
  it('T3 DUPLICATE_TABLE_ID, I5 첫 진단, X2 ERD40 모두 hint가 있다', () => {
    const t3 = diagnosticsOf('T3').find((d) => d.code === 'DUPLICATE_TABLE_ID');
    expect(t3?.hint).toEqual(expect.any(String));
    const i5 = diagnosticsOf('I5')[0];
    expect(i5?.hint).toContain('index <name> (<columns>) [unique]');
    const x2 = diagnosticsOf('X2').filter((d) => d.code === 'ERD40');
    expect(x2).toHaveLength(2);
    for (const d of x2) expect(d.hint).toEqual(expect.any(String));
  });

  it('모든 진단에 hint가 있다(코드 없는 이슈와 형식 오류 포함)', () => {
    for (const { id } of corpus) {
      for (const d of diagnosticsOf(id))
        expect(d.hint, `${id} ${d.code}`).toEqual(expect.any(String));
    }
    const formats = runJson([
      'json-syntax.erd.json',
      'json-struct.erd.json',
      'yaml-syntax.erd.yaml',
    ]);
    for (const file of formats.doc.files) {
      for (const d of file.diagnostics) expect(d.hint, d.code).toEqual(expect.any(String));
    }
  });
});

// SPEC-AREA-001 AC-AREA-023: AC-AREA-003의 네 파일(A0_ERD 뒤에 @apos 줄 하나). 위치는 영역 이름(63)·테이블 이름(40·64)·줄 전체(65)
describe('AC-AREA-023 @apos 오류의 erd check', () => {
  const line = A0_ERD.split('\n').length;
  it.each([
    [
      '@apos zz orders 1 1',
      'ERD63',
      7,
      'No subject area "zz" is defined. Write the id used in an area line.',
    ],
    [
      '@apos a1 nope 1 1',
      'ERD40',
      10,
      'No table "nope" is defined in this file. Table names are case-sensitive; use the name written after "table".',
    ],
    [
      '@apos a1 member 1 1',
      'ERD64',
      10,
      'Table "member" is not in area "a1". Add it to the area line or remove this @apos line.',
    ],
    [
      '@apos a1 orders 9 9',
      'ERD65',
      1,
      'Only one @apos line per area and table is allowed. Remove the extra line.',
    ],
  ] as const)('%s → %s, 칸 %i, design.md §2.2 도움말, 종료 코드 2', (row, code, column, hint) => {
    const { code: exit, doc } = runJson(['schema.erd'], { 'schema.erd': `${A0_ERD}${row}\n` });
    expect(exit).toBe(2);
    const errors = (doc.files[0]?.diagnostics ?? []).filter((d) => d.severity === 'error');
    expect(errors.map((d) => [d.code, d.line, d.column, d.sourceLine, d.hint])).toEqual([
      [code, line, column, row, hint],
    ]);
  });
});

describe('AC-CLI-025 README 코드 표', () => {
  it('README 코드 표의 코드 집합이 힌트 목록 키와 같다', () => {
    const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
    // prettier가 표 칸을 맞추느라 코드 뒤에 공백을 더 둘 수 있다
    const codes = [...readme.matchAll(/^\| `([A-Z0-9_]+)` +\|/gm)].map((m) => m[1] as string);
    expect(new Set(codes).size).toBe(codes.length);
    expect(codes.sort()).toEqual(Object.keys(HINTS).sort());
  });
});

describe('AC-AG2-007 (나) M3 트리: 새 코드의 힌트와 README 행', () => {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  const row = (code: string): boolean => new RegExp(`^\\| \`${code}\` +\\|`, 'm').test(readme);

  it('기본값 코드 둘과 겹침 코드 셋, 다섯 모두 힌트 키와 README 표에 있다', () => {
    for (const code of [...DEFAULT_CODES, ...OVERLAP_CODES]) {
      expect(code in HINTS, code).toBe(true);
      expect(row(code), code).toBe(true);
    }
  });
});

describe('SPEC-LAYOUT-001 design.md §7.2 OVERLAP_LIMIT 안내(M5)', () => {
  it('상한 요약의 안내가 erd layout --all을 가리킨다', () => {
    expect(HINTS['OVERLAP_LIMIT']?.text).toContain('erd layout --all <file>');
  });
});

describe('SPEC-LAYOUT-001 AC-LAY-032 (4) 겹침 힌트의 겹침 풀기 안내(M8)', () => {
  const SENTENCE = 'Run erd layout --fix-overlaps <file> to move only the overlapping tables.';
  for (const code of ['TABLE_OVERLAP', 'CANVAS_OBJECT_OVER_TABLE', 'GROUP_OVER_TABLE']) {
    it(`${code} 힌트가 erd layout --fix-overlaps 문장으로 끝난다`, () => {
      expect(String(HINTS[code]?.text).endsWith(` ${SENTENCE}`)).toBe(true);
    });
  }
  it('OVERLAP_LIMIT 힌트는 기존 erd layout --all 안내 뒤에 같은 문장', () => {
    expect(HINTS['OVERLAP_LIMIT']?.text).toBe(
      `Run erd layout --all <file> to place every table, then run erd check again. ${SENTENCE}`,
    );
  });
});
