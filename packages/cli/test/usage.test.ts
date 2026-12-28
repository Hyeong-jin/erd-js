// AC-CLI-016 — 사용법·입출력 오류(REQ-CLI-014). 빌드한 erd(dist/cli.js)를 자식 프로세스로 띄운다(셸 없음).
// dist/cli.js는 test/global-setup.ts가 시험 전에 지금 소스로 빌드한다.
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const PACKAGE = fileURLToPath(new URL('..', import.meta.url));
const REPO = fileURLToPath(new URL('../../..', import.meta.url));
const CLI = `${PACKAGE}dist/cli.js`;

function erd(args: readonly string[], cwd = REPO) {
  const result = spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8' });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
}

describe('AC-CLI-016 사용법·입출력 오류', () => {
  const cases: [string, string[], string | null][] = [
    ['(1) 인자 없음', [], null],
    ['(2) frobnicate', ['frobnicate'], null],
    ['(3) check', ['check'], null],
    ['(4) check --nope x.erd', ['check', '--nope', 'x.erd'], null],
    ['(5) check --format toml x.erd', ['check', '--format', 'toml', 'x.erd'], null],
    ['(6) 디렉터리', ['check', 'packages/cli/test/fixtures'], 'packages/cli/test/fixtures'],
    ['(7) 이름 끝을 모름', ['check', 'notes.txt'], 'notes.txt'],
    ['(8) 없는 파일', ['check', 'missing.erd'], 'missing.erd'],
  ];

  for (const [name, args, file] of cases) {
    it(`${name}: 종료 3, 표준 오류 한 줄, 스택 없음`, () => {
      const result = erd(args);
      expect(result.code).toBe(3);
      const rows = result.stderr.replace(/\n$/, '').split('\n');
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatch(/^erd: /);
      expect(result.stderr).not.toMatch(/^\s+at /m);
      if (file === null) expect(result.stdout).toBe('');
      else expect(rows[0]).toContain(file);
    });
  }

  it('(6)~(8) 문장이 문제를 이름 짓는다: 디렉터리, 형식을 모름, 없음', () => {
    expect(erd(['check', 'packages/cli/test/fixtures']).stderr).toBe(
      'erd: cannot check "packages/cli/test/fixtures": it is a directory\n',
    );
    expect(erd(['check', 'notes.txt']).stderr).toMatch(
      /^erd: cannot tell the format of "notes\.txt": /,
    );
    expect(erd(['check', 'missing.erd']).stderr).toBe(
      'erd: cannot read "missing.erd": file not found\n',
    );
  });

  it('(SPEC-AGENT-001 AC-AGT-004 (2)(3)) syntax에 인자 → 종료 3, 표준 오류 한 줄, 표준 출력 없음', () => {
    for (const extra of ['extra', '--json']) {
      const result = erd(['syntax', extra]);
      expect(result.code, extra).toBe(3);
      expect(result.stdout, extra).toBe('');
      expect(result.stderr, extra).toBe(
        `erd: unexpected argument "${extra}" (usage: erd check [--json] [--format erd|json|yaml] <file> [<file> ...])\n`,
      );
    }
  });

  it('--json과 사용법 오류가 함께면 표준 출력은 비고 표준 오류만 쓴다', () => {
    const result = erd(['check', '--json', '--nope', 'x.erd']);
    expect(result.code).toBe(3);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('"--nope"');
  });
});

// SPEC-AGENT-001 AC-AGT-004 (1)·005 (1)·007 (1): 빌드한 실행 파일이 요약을 번들 안에 담아 낸다.
describe('AC-AGT-004·005·007 erd syntax (실행 파일)', () => {
  const SUMMARY_PATH = `${PACKAGE}erd-syntax.txt`;
  const summary = readFileSync(SUMMARY_PATH, 'utf8');

  it('AC-AGT-004 (1) syntax → 표준 출력이 요약과 바이트가 같고 종료 0, 표준 오류 없음', () => {
    expect(erd(['syntax'])).toEqual({ code: 0, stdout: summary, stderr: '' });
  });

  it('AC-AGT-005 (1) --help에 두 칸 들여 쓴 erd syntax 줄이 있다', () => {
    const help = erd(['--help']);
    expect(help.code).toBe(0);
    expect(help.stdout).toMatch(/^ {2}erd syntax +\S/m);
  });

  it('SPEC-LAYOUT-001 AC-LAY-023 --help에 두 칸 들여 쓴 erd layout 줄이 하나 있다', () => {
    const help = erd(['--help']);
    expect(help.code).toBe(0);
    expect(help.stdout.match(/^ {2}erd layout +\S/gm)).toHaveLength(1);
  });

  it('AC-AGT-007 (1) 번들에 요약 첫 줄이 그대로 들고, dist에 erd-syntax.txt 사본이 없다', () => {
    const firstRow = summary.split('\n')[0] as string;
    expect(firstRow).toMatch(/^[^"'`\\$]+$/);
    expect(readFileSync(CLI, 'utf8').split(firstRow).length - 1).toBeGreaterThanOrEqual(1);
    expect(readdirSync(`${PACKAGE}dist`)).not.toContain('erd-syntax.txt');
  });
});
