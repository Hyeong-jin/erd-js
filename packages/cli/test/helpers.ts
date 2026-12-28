// 시험 도우미: run(argv, io)를 부르고 표준 출력·표준 오류·종료 코드를 모은다(plan.md §B R8).
// 파일 읽기는 test/fixtures/ 기준이다. 형식 검사(prettier)를 통과할 수 없는 깨진 JSON·YAML 표본은
// 파일 대신 메모리 표본(fixtures/virtual.ts)으로 같은 이름에 내어 준다.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { run } from '../src/run.js';
import { VIRTUAL_FIXTURES } from './fixtures/virtual.js';

export const FIXTURES = fileURLToPath(new URL('./fixtures/', import.meta.url));

export interface CliResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** 표본 디렉터리 기준으로 읽는다. `extra`는 이름 → 내용(시험이 직접 만든 입력) */
export function fixtureReader(extra: Readonly<Record<string, string>> = {}) {
  return (path: string): string => {
    const own = extra[path] ?? VIRTUAL_FIXTURES[path];
    if (own !== undefined) return own;
    return readFileSync(`${FIXTURES}${path}`, 'utf8');
  };
}

export function runCli(
  argv: readonly string[],
  extra: Readonly<Record<string, string>> = {},
): CliResult {
  let stdout = '';
  let stderr = '';
  let writes = 0;
  const code = run(argv, {
    stdout: (text) => {
      stdout += text;
    },
    stderr: (text) => {
      stderr += text;
    },
    readFile: fixtureReader(extra),
    // 쓰기 금지 가짜(SPEC-LAYOUT-001 AC-LAY-021): erd check·erd syntax는 파일을 쓰지 않는다. 불리면 시험이 실패한다
    writeFile: () => {
      writes += 1;
      throw new Error('writeFile must not be called by erd check or erd syntax');
    },
  });
  if (writes > 0)
    throw new Error(`writeFile was called ${writes} time(s) for: erd ${argv.join(' ')}`);
  return { code, stdout, stderr };
}

/** `erd check --json`의 출력을 읽는다 */
export function runJson(
  files: readonly string[],
  extra: Readonly<Record<string, string>> = {},
): { code: number; doc: JsonDoc; stderr: string } {
  const result = runCli(['check', '--json', ...files], extra);
  return { code: result.code, doc: JSON.parse(result.stdout) as JsonDoc, stderr: result.stderr };
}

export interface JsonDiagnostic {
  severity: string;
  code: string;
  source: string;
  message: string;
  line: number | null;
  column: number | null;
  path: string | null;
  drop: string | null;
  skipped: number | null;
  suppressed: number | null;
  element: { kind: string; name: string } | null;
  details: Record<string, unknown>;
  sourceLine: string | null;
  hint: string | null;
  suggestion: string | null;
  example: string | null;
  related: { line: number; reason: string } | null;
}

export interface JsonFile {
  file: string;
  format: string | null;
  status: string;
  counts: { error: number; warning: number };
  diagnostics: JsonDiagnostic[];
  error: string | null;
  contents: Record<string, number> | null;
}

export interface JsonDoc {
  version: number;
  exitCode: number;
  files: JsonFile[];
}

/** 줄 배열을 LF로 잇는다(끝 줄바꿈 하나) */
export function lines(...rows: string[]): string {
  return `${rows.join('\n')}\n`;
}
