// AC-LAY-022 — erd layout 결과는 겹침 경고가 없다(SPEC-LAYOUT-001 REQ-LAY-022).
// `erd layout f > o && erd check --json o`: 바탕 탭에 TABLE_OVERLAP·GROUP_OVER_TABLE이 0개.
// `erd layout --all f > a && erd check --json a`: 모든 탭에서 두 코드가 0개. 두 실행 모두 종료 0 또는 1(다른 경고).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { run } from '../src/run.js';
import { FIXTURES, runJson } from './helpers.js';
import type { JsonDiagnostic } from './helpers.js';

const ASPECT = fileURLToPath(new URL('../../core/test/layout/fixtures/aspect/', import.meta.url));
const aspect = (name: string): string => readFileSync(`${ASPECT}${name}.erd`, 'utf8');

/** AC-LAY-012 (b) 입력(group-clusters.test.ts `threeGroups`)을 .erd로 쓴 글: 그룹 셋, 그룹 없는 테이블 셋 */
function threeGroupsErd(): string {
  const tables: [string, number, string | null][] = [
    ['a1', 4, 'A'],
    ['a2', 3, 'A'],
    ['a3', 6, 'A'],
    ['a4', 2, 'A'],
    ['b1', 5, 'B'],
    ['b2', 2, 'B'],
    ['b3', 3, 'B'],
    ['c1', 3, 'C'],
    ['c2', 7, 'C'],
    ['c3', 2, 'C'],
    ['c4', 4, 'C'],
    ['c5', 3, 'C'],
    ['u1', 3, null],
    ['u2', 5, null],
    ['u3', 2, null],
  ];
  const rels = [
    ['a1', 'a2'],
    ['a1', 'a3'],
    ['a3', 'a4'],
    ['b1', 'b2'],
    ['b1', 'b3'],
    ['c1', 'c2'],
    ['c2', 'c3'],
    ['c2', 'c4'],
    ['c1', 'c5'],
    ['u1', 'u2'],
    ['a1', 'b1'],
    ['b3', 'c1'],
    ['a4', 'c5'],
    ['u1', 'a2'],
    ['c3', 'u3'],
  ];
  const rows = ['erd 1'];
  for (const [id, columns] of tables) {
    rows.push(`table ${id} {`);
    for (let c = 0; c < columns; c++) rows.push(`  column_${c} INT${c === 0 ? ' [pk]' : ''}`);
    rows.push('}');
  }
  for (const [p, c] of rels) rows.push(`rel ${p}(column_0) ||..o{ ${c}(column_0)`);
  for (const g of ['A', 'B', 'C']) {
    const members = tables.filter(([, , group]) => group === g).map(([id]) => id);
    rows.push(`group ${g} "${g}" { ${members.join(', ')} }`);
  }
  return `${rows.join('\n')}\n`;
}

/** t5-shop에 영역 둘(소속이 겹침)을 더한 글 */
function withAreas(): string {
  const text = aspect('t5-shop');
  const names = [...text.matchAll(/^table (\S+)/gm)].map((m) => m[1] as string);
  const first = names.slice(0, Math.ceil(names.length / 2) + 1);
  const second = names.slice(Math.floor(names.length / 2));
  const areas = `area left_side "Left" { ${first.join(', ')} }\narea right_side "Right" { ${second.join(', ')} }\n`;
  return text.replace(/^---$/m, `${areas}---`);
}

const INPUTS: Record<string, string> = {
  'syntax-example.erd': aspect('syntax-example'),
  't1-order.erd': aspect('t1-order'),
  't2-academy.erd': aspect('t2-academy'),
  't5-shop.erd': aspect('t5-shop'),
  't7-blog.erd': aspect('t7-blog'),
  'three-groups.erd': threeGroupsErd(),
  'areas.erd': withAreas(),
};

const CODES = ['TABLE_OVERLAP', 'GROUP_OVER_TABLE'];
const MAIN = 'on the main canvas';

function layoutText(args: readonly string[], file: string, text: string): string {
  let stdout = '';
  let stderr = '';
  const code = run(['layout', ...args, file], {
    stdout: (t) => (stdout += t),
    stderr: (t) => (stderr += t),
    readFile: () => text,
    writeFile: () => {
      throw new Error('no write expected');
    },
  });
  expect(code, stderr).toBe(0);
  return stdout;
}

function check(text: string): { code: number; diagnostics: JsonDiagnostic[] } {
  const { code, doc } = runJson(['o.erd'], { 'o.erd': text });
  const [only] = doc.files;
  if (only === undefined) throw new Error('erd check --json gave no file');
  return { code, diagnostics: only.diagnostics };
}

describe('AC-LAY-022 배치 결과는 겹침 경고가 없다', () => {
  it('입력 묶음: 영역 둘 파일은 영역이 있고, 그룹 셋 파일은 오류 없이 읽힌다', () => {
    expect(INPUTS['areas.erd']).toMatch(/^area left_side /m);
    expect(
      check(INPUTS['three-groups.erd'] as string).diagnostics.filter((d) => d.severity === 'error'),
    ).toEqual([]);
  });

  for (const [file, text] of Object.entries(INPUTS)) {
    it(`${file}: erd layout 뒤 바탕 탭에 겹침 0, 종료 0 또는 1`, () => {
      const { code, diagnostics } = check(layoutText([], file, text));
      expect([0, 1]).toContain(code);
      const main = diagnostics.filter((d) => CODES.includes(d.code) && d.message.endsWith(MAIN));
      expect(main).toEqual([]);
    });

    it(`${file}: erd layout --all 뒤 모든 탭에 겹침 0, 종료 0 또는 1`, () => {
      const { code, diagnostics } = check(layoutText(['--all'], file, text));
      expect([0, 1]).toContain(code);
      expect(diagnostics.filter((d) => CODES.includes(d.code))).toEqual([]);
    });
  }

  it('겹친 자리가 있는 파일(overlap/s0-overlap.erd)도 --all 뒤에는 겹침 0', () => {
    const text = readFileSync(`${FIXTURES}overlap/s0-overlap.erd`, 'utf8');
    expect(check(text).diagnostics.some((d) => d.code === 'TABLE_OVERLAP')).toBe(true);
    const { diagnostics } = check(layoutText(['--all'], 's0-overlap.erd', text));
    expect(diagnostics.filter((d) => CODES.includes(d.code))).toEqual([]);
  });
});
