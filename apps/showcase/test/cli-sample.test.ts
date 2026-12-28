// CLI 페이지의 출력 예 (SPEC-SITE-003 REQ-DOC-015, AC-DOC-015 (1), plan.md R13·§I.2 5번).
// 페이지에 적은 출력 글이 CLI가 실제로 쓰는 글과 같은지, CLI 진입 함수 run(argv, io)를 대역 io로 불러 잰다.
// CLI 소스는 이 시험 파일만 가져온다(src/는 가져오지 않음 — 브라우저 번들에 CLI가 들어가지 않는다, AC-DOC-015 (4)).
import { describe, expect, it } from 'vitest';
import { run, type RunIo } from '../../../packages/cli/src/run';
import {
  CLI_EXIT_CODE,
  CLI_FILE,
  CLI_INPUT,
  CLI_JSON_OUTPUT,
  CLI_OUTPUT,
  CLI_SYNTAX,
  CLI_USAGE,
} from '../src/content/cli-sample';

interface Captured {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** 파일 이름 → 글. 없는 파일은 node:fs처럼 ENOENT 오류를 던진다 */
const runWith = (argv: readonly string[], files: Readonly<Record<string, string>>): Captured => {
  let stdout = '';
  let stderr = '';
  const io: RunIo = {
    stdout: (text) => {
      stdout += text;
    },
    stderr: (text) => {
      stderr += text;
    },
    readFile: (path) => {
      const text = files[path];
      if (text === undefined) throw Object.assign(new Error('not found'), { code: 'ENOENT' });
      return text;
    },
  };
  return { code: run(argv, io), stdout, stderr };
};

const commandLines = (snippet: string): string[][] =>
  snippet
    .split('\n')
    .filter((line) => line.startsWith('erd '))
    .map((line) => line.split(/\s+/).slice(1));

describe('the CLI page output example is what erd check prints (AC-DOC-015 (1))', () => {
  it('text output: stdout equals the shown output, nothing on stderr, exit code 2', () => {
    const result = runWith(['check', CLI_FILE], { [CLI_FILE]: CLI_INPUT });
    expect(result.stdout).toBe(CLI_OUTPUT);
    expect(result.stderr).toBe('');
    expect(result.code).toBe(CLI_EXIT_CODE);
    expect(CLI_EXIT_CODE).toBe(2);
  });

  it('the output ends with the syntax reference line and a newline (the input has an error)', () => {
    expect(CLI_OUTPUT.endsWith('\nsyntax reference: npx @erd-js/cli syntax\n')).toBe(true);
    expect(CLI_OUTPUT).toContain(`${CLI_FILE}: 1 error, 0 warnings\n`);
  });

  it('--json output: stdout equals the shown JSON document', () => {
    const result = runWith(['check', '--json', CLI_FILE], { [CLI_FILE]: CLI_INPUT });
    expect(result.stdout).toBe(CLI_JSON_OUTPUT);
    expect(result.code).toBe(CLI_EXIT_CODE);
    expect((JSON.parse(CLI_JSON_OUTPUT) as { exitCode: number }).exitCode).toBe(CLI_EXIT_CODE);
  });
});

describe('the commands and exit codes the page documents', () => {
  it('every erd command line in the usage snippet is accepted (no usage error)', () => {
    const lines = commandLines(CLI_USAGE);
    expect(lines.length).toBeGreaterThan(0);
    for (const argv of lines) {
      // 명령에 나오는 파일은 모두 같은 예제 글로 읽힌다고 친다
      const files = Object.fromEntries(argv.map((arg) => [arg, CLI_INPUT]));
      expect(runWith(argv, files).code, argv.join(' ')).not.toBe(3);
    }
  });

  it('erd syntax is a command that exits with 0', () => {
    const lines = commandLines(CLI_SYNTAX);
    expect(lines).toEqual([['syntax']]);
    expect(runWith(['syntax'], {}).code).toBe(0);
  });

  it('exit codes: 0 clean, 1 warnings only, 2 an error, 3 a file that cannot be read', () => {
    const clean = 'erd 1\ntable member {\n  member_id BIGINT [pk, auto]\n}\n';
    // 자식 FK 컬럼 타입이 부모와 다르면 경고(FK_TYPE_MISMATCH)만 난다
    const warning =
      'erd 1\ntable member {\n  member_id BIGINT [pk, auto]\n}\n' +
      'table orders {\n  order_id BIGINT [pk, auto]\n  member_id INTEGER [nn]\n}\n' +
      'rel member(member_id) ||--o{ orders(member_id)\n';
    expect(runWith(['check', 'a.erd'], { 'a.erd': clean }).code).toBe(0);
    expect(runWith(['check', 'a.erd'], { 'a.erd': warning }).code).toBe(1);
    expect(runWith(['check', 'a.erd'], { 'a.erd': CLI_INPUT }).code).toBe(2);
    expect(runWith(['check', 'missing.erd'], {}).code).toBe(3);
  });
});
