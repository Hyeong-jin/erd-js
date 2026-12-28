// run(argv, io) 명령 처리: 도움말, 판, 인자 해석, 읽기 실패 문장(design.md §3.1·§3.5, REQ-CLI-014).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { run } from '../src/run.js';
import { FIXTURES, runCli } from './helpers.js';

const version = (
  JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
    version: string;
  }
).version;

function runWith(argv: string[], readFile: (path: string) => string) {
  let stdout = '';
  let stderr = '';
  const code = run(argv, {
    stdout: (t) => (stdout += t),
    stderr: (t) => (stderr += t),
    readFile,
    // 쓰기 금지 가짜(SPEC-LAYOUT-001 AC-LAY-021)
    writeFile: () => {
      throw new Error('writeFile must not be called by erd check');
    },
  });
  return { code, stdout, stderr };
}

describe('run: 도움말과 판', () => {
  for (const argv of [
    ['--help'],
    ['-h'],
    ['help'],
    ['check', '--help'],
    ['check', '-h', 'x.erd'],
  ]) {
    it(`${argv.join(' ')} → 사용법을 표준 출력에, 종료 0`, () => {
      const result = runCli(argv);
      expect(result.code).toBe(0);
      expect(result.stdout).toContain(
        'Usage:\n  erd check [--json] [--format erd|json|yaml] <file>',
      );
      expect(result.stdout).toContain('Exit codes:');
      expect(result.stderr).toBe('');
    });
  }

  it('--version → 패키지 판', () => {
    expect(runCli(['--version'])).toEqual({ code: 0, stdout: `${version}\n`, stderr: '' });
  });
});

describe('run: 사용법 오류는 파일을 검사하지 않고 종료 3', () => {
  const cases: [string[], string][] = [
    [[], 'erd: missing command'],
    [['frobnicate'], 'erd: unknown command "frobnicate"'],
    [['check'], 'erd: check needs at least one file'],
    [['check', '--nope', 'clean.erd'], 'erd: unknown option "--nope"'],
    [['check', '-x', 'clean.erd'], 'erd: unknown option "-x"'],
    [['check', '--json=yes', 'clean.erd'], 'erd: option "--json" takes no value'],
    [
      ['check', '--format', 'toml', 'clean.erd'],
      'erd: --format needs erd, json or yaml, got "toml"',
    ],
    [['check', 'clean.erd', '--format'], 'erd: --format needs erd, json or yaml, got nothing'],
    [['check', '--json', '--format', 'json'], 'erd: check needs at least one file'],
  ];
  for (const [argv, message] of cases) {
    it(`${argv.join(' ') || '(인자 없음)'}`, () => {
      const result = runCli(argv);
      expect(result.code).toBe(3);
      expect(result.stdout).toBe('');
      expect(result.stderr).toBe(
        `${message} (usage: erd check [--json] [--format erd|json|yaml] <file> [<file> ...])\n`,
      );
    });
  }

  it('명령 이름의 제어 문자는 이스케이프한다', () => {
    expect(runCli(['bad\u0007']).stderr).toContain('unknown command "bad\\u0007"');
  });
});

describe('run: 파일 하나를 못 읽으면 그 파일만 failed(종료 3), 나머지는 검사한다', () => {
  it('이름 끝을 모름', () => {
    const result = runCli(['check', 'notes.txt', 'clean.erd']);
    expect(result.code).toBe(3);
    expect(result.stderr).toBe(
      'erd: cannot tell the format of "notes.txt": use a name ending in .erd, .erd.json, .erd.yaml or .erd.yml, or --format erd|json|yaml\n',
    );
    expect(result.stdout).toBe('clean.erd: ok (2 tables, 4 columns, 1 relationship)\n');
  });

  it('없는 파일·디렉터리(실제 node:fs)', () => {
    let stderr = '';
    const code = run(['check', `${FIXTURES}nope.erd`, FIXTURES.replace(/\/$/, '.erd')], {
      stdout: () => undefined,
      stderr: (t) => (stderr += t),
    });
    expect(code).toBe(3);
    expect(stderr).toContain('nope.erd": file not found');
    expect(stderr).toContain('fixtures.erd": file not found');
  });

  it('디렉터리(실제 node:fs, --format으로 형식을 줌)', () => {
    let stderr = '';
    const code = run(['check', '--format', 'erd', FIXTURES], {
      stdout: () => undefined,
      stderr: (t) => (stderr += t),
    });
    expect(code).toBe(3);
    expect(stderr).toBe(`erd: cannot check "${FIXTURES}": it is a directory\n`);
  });

  it('그 밖의 읽기 오류는 오류 코드나 문장을 쓴다', () => {
    const denied = runWith(['check', 'a.erd'], () => {
      throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
    });
    expect(denied.stderr).toBe('erd: cannot read "a.erd": EACCES\n');
    const plain = runWith(['check', 'a.erd'], () => {
      throw new Error('disk on fire');
    });
    expect(plain.stderr).toBe('erd: cannot read "a.erd": disk on fire\n');
    const odd = runWith(['check', 'a.erd'], () => {
      throw 'weird\u0007';
    });
    expect(odd.stderr).toBe('erd: cannot read "a.erd": weird\\u0007\n');
    expect(odd.code).toBe(3);
  });

  it('같은 파일을 두 번 넘기면 두 번 검사하고 두 번 출력한다', () => {
    expect(runCli(['check', 'clean.erd', 'clean.erd']).stdout).toBe(
      'clean.erd: ok (2 tables, 4 columns, 1 relationship)\n'.repeat(2),
    );
  });

  it('--json: failed 파일은 status failed, error 문장, diagnostics 빈 배열', () => {
    const result = runCli(['check', '--json', 'notes.txt']);
    const doc = JSON.parse(result.stdout) as {
      exitCode: number;
      files: { format: null; status: string; error: string }[];
    };
    expect(doc.exitCode).toBe(3);
    expect(doc.files[0]?.format).toBeNull();
    expect(doc.files[0]?.status).toBe('failed');
    expect(doc.files[0]?.error).toContain('notes.txt');
    expect(result.stderr).toContain('notes.txt');
  });
});
