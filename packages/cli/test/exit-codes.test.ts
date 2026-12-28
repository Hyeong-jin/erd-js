// AC-CLI-012 — 종료 코드 표(design.md §3.5): 0 깨끗 / 1 경고만 / 2 오류 / 3 사용법·입출력 실패, 파일 여럿이면 최댓값.
import { describe, expect, it } from 'vitest';
import { runCli } from './helpers.js';

describe('AC-CLI-012 종료 코드', () => {
  const cases: [string, string[], number][] = [
    ['(1) 깨끗한 파일', ['clean.erd'], 0],
    ['(2) 경고만 있는 파일', ['warn-only.erd'], 1],
    ['(3) 오류가 있는 파일', ['i2-unique-index.erd'], 2],
    ['(4) 깨끗 + 경고', ['clean.erd', 'warn-only.erd'], 1],
    ['(5) 경고 + 오류', ['warn-only.erd', 'i2-unique-index.erd'], 2],
    ['(6) 깨끗 + 없는 경로', ['clean.erd', 'missing.erd'], 3],
    ['(7) 오류 + 없는 경로', ['i2-unique-index.erd', 'missing.erd'], 3],
  ];

  for (const [name, files, expected] of cases) {
    it(`${name} → 종료 ${expected}`, () => {
      expect(runCli(['check', ...files]).code).toBe(expected);
    });
  }

  it('(6) 없는 경로가 있어도 있는 파일의 요약 줄이 나온다', () => {
    const result = runCli(['check', 'clean.erd', 'missing.erd']);
    expect(result.stdout).toContain('clean.erd: ok (2 tables, 4 columns, 1 relationship)\n');
    expect(result.stderr).toContain('missing.erd');
  });

  it('(7) 없는 경로가 있어도 있는 파일의 진단과 요약 줄이 나온다', () => {
    const result = runCli(['check', 'i2-unique-index.erd', 'missing.erd']);
    expect(result.stdout).toContain(
      'i2-unique-index.erd:6:16: error ERD20: unexpected "ux_member_"',
    );
    expect(result.stdout).toContain('i2-unique-index.erd: 1 error, 0 warnings\n');
  });

  it('JSON 출력의 exitCode가 실제 종료 코드와 같다', () => {
    const result = runCli(['check', '--json', 'warn-only.erd']);
    expect(result.code).toBe(1);
    expect(JSON.parse(result.stdout).exitCode).toBe(1);
  });

  it('경고만 있는 파일의 진단은 warning이고 오류는 0개다', () => {
    const result = runCli(['check', 'warn-only.erd']);
    expect(result.stdout).toMatch(/^warn-only\.erd:\d+:\d+: warning FK_NULL_RULE: /m);
    expect(result.stdout).toContain('warn-only.erd: 0 errors, 1 warning\n');
  });
});
