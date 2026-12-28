// erd 명령 처리(SPEC-CLI-001 design.md §3.1·§3.5, REQ-CLI-008·010·014). 입출력은 주입해 단위 시험한다(plan.md §B R8).
// @MX:NOTE: [AUTO] 종료 코드 표(design.md §3.5) — 0 모든 파일에 진단 없음, 1 가장 나쁜 진단이 경고, 2 오류가 하나 이상,
// 3 사용법 오류 또는 읽을 수 없는 파일(디렉터리, 형식을 모름 포함). 값이 클수록 나쁘므로 파일 여럿이면 최댓값 하나로 모은다.
// 사용법 오류(인자 자체가 틀림)는 아무 파일도 검사하지 않고, 파일 하나를 못 읽으면 그 파일만 빼고 나머지는 검사·출력한다.
// 문제 문장은 표준 오류에 한 줄로 쓰고 스택은 쓰지 않는다. 셸을 부르지 않는다. 파일은 `erd layout --write`만 쓴다(주입한 writeFile, SPEC-LAYOUT-001 L1).
import { readFileSync } from 'node:fs';
import { HelpRequest, ioFailure, parseCommandArgs, UsageError } from './args.js';
import { LAYOUT_USAGE, runLayout } from './layout-command.js';
import type { ReadOutcome } from './layout-command.js';
import { detectFormat, inspectText } from './read.js';
import type { Contents, Entry, Format } from './read.js';

export { LAYOUT_USAGE };
import { renderJson } from './render-json.js';
import { escapeControl, renderText, syntaxReference } from './render-text.js';
import { SUMMARY } from './syntax.js';

export interface RunIo {
  stdout(text: string): void;
  stderr(text: string): void;
  /** 파일을 UTF-8 글로 읽는다(기본: node:fs). 실패하면 `code`(ENOENT 등)가 있는 오류를 던진다 */
  readFile?(path: string): string;
  /**
   * 파일에 글을 쓴다(SPEC-LAYOUT-001 design.md §8.2). `erd layout --write`만 부르고 `erd check`·`erd syntax`는 부르지 않는다.
   * 실제 구현(cli.ts)은 같은 디렉터리 임시 파일에 쓰고 이름을 바꾼다. 실패하면 던진다. 없으면 쓰기 실패로 본다
   */
  writeFile?(path: string, text: string): void;
}

export type FileStatus = 'clean' | 'warnings' | 'errors' | 'failed';

/** 파일 하나의 결과. `failed`이면 entries는 비고 error에 문장 하나가 있으며 contents는 null이다 */
export interface FileReport {
  readonly file: string;
  readonly format: Format | null;
  readonly status: FileStatus;
  readonly counts: { readonly error: number; readonly warning: number };
  readonly entries: readonly Entry[];
  readonly error: string | null;
  /**
   * 읽은 스키마의 수(SPEC-AGENT-002 design.md §3.3). `failed`와 `loadSchema` 예외 경로는 null(0으로 채우지 않음).
   * checkFile은 늘 채운다. 없음(undefined)은 null과 같게 그린다
   */
  readonly contents?: Contents | null;
}

const USAGE = 'erd check [--json] [--format erd|json|yaml] <file> [<file> ...]';
const HELP = `Usage:
  ${USAGE}
  erd syntax         print the .erd syntax summary for coding agents
  ${LAYOUT_USAGE}
  erd --help
  erd --version

Checks .erd, .erd.json, .erd.yaml and .erd.yml files and reports syntax errors,
structural errors, and load findings.

Options:
  --json             print one JSON document (version 1) instead of text
  --format <format>  read every file as erd, json or yaml (default: by name suffix)

Exit codes:
  0  no file has a diagnostic
  1  the worst diagnostic is a warning
  2  at least one error
  3  usage error, or a file could not be checked
`;

const STATUS_EXIT: Readonly<Record<FileStatus, number>> = {
  clean: 0,
  warnings: 1,
  errors: 2,
  failed: 3,
};
interface CheckOptions {
  readonly json: boolean;
  readonly format: Format | null;
  readonly files: readonly string[];
}

function parseCheck(args: readonly string[]): CheckOptions {
  const { flags, format, positionals } = parseCommandArgs(args, ['json']);
  if (positionals.length === 0) throw new UsageError('check needs at least one file');
  return { json: flags.has('json'), format, files: positionals };
}

function readVersion(): string {
  const url = new URL('../package.json', import.meta.url);
  return (JSON.parse(readFileSync(url, 'utf8')) as { version: string }).version;
}

/** 읽기 실패를 사람이 읽을 한 줄로(경로는 받은 그대로, 제어 문자는 이스케이프) */
function readFailure(file: string, error: unknown): string {
  const name = `"${escapeControl(file)}"`;
  const code = (error as { code?: unknown } | null)?.code;
  if (code === 'ENOENT') return `cannot read ${name}: file not found`;
  if (code === 'EISDIR') return `cannot check ${name}: it is a directory`;
  return ioFailure('read', file, error);
}

/**
 * 파일 하나를 읽고 형식을 정한다. 실패 문장은 `erd check`와 `erd layout`이 같이 쓴다(SPEC-LAYOUT-001 plan.md §I)
 */
function readInput(
  file: string,
  forced: Format | null,
  readFile: (path: string) => string,
): ReadOutcome {
  const format = forced ?? detectFormat(file);
  let text: string | null = null;
  let readError: unknown = null;
  try {
    text = readFile(file);
  } catch (error) {
    readError = error;
  }
  // 이름 끝을 모르면 형식 문장을 쓴다. 단 디렉터리는 이름 끝과 무관하게 "디렉터리" 문장을 받는다(AC-CLI-016 (6)·(7))
  const isDirectory = (readError as { code?: unknown } | null)?.code === 'EISDIR';
  if (format === null && !isDirectory) {
    return {
      ok: false,
      error: `cannot tell the format of "${escapeControl(file)}": use a name ending in .erd, .erd.json, .erd.yaml or .erd.yml, or --format erd|json|yaml`,
    };
  }
  if (text === null || format === null) return { ok: false, error: readFailure(file, readError) };
  return { ok: true, text, format };
}

function checkFile(
  file: string,
  forced: Format | null,
  readFile: (path: string) => string,
): FileReport {
  const input = readInput(file, forced, readFile);
  if (!input.ok) {
    return {
      file,
      format: forced ?? detectFormat(file),
      status: 'failed',
      counts: { error: 0, warning: 0 },
      entries: [],
      error: input.error,
      contents: null,
    };
  }
  const { text, format } = input;
  const { entries, contents } = inspectText(text, format);
  const error = entries.filter((e) => e.diagnostic.severity === 'error').length;
  const warning = entries.length - error;
  const status: FileStatus = error > 0 ? 'errors' : warning > 0 ? 'warnings' : 'clean';
  return { file, format, status, counts: { error, warning }, entries, error: null, contents };
}

const defaultReadFile = (path: string): string => readFileSync(path, 'utf8');

/** `erd <argv>`를 처리하고 종료 코드를 돌려준다. 예외를 던지지 않는다 */
export function run(argv: readonly string[], io: RunIo): number {
  const fail = (problem: string): number => {
    io.stderr(`erd: ${problem} (usage: ${USAGE})\n`);
    return 3;
  };
  const [command, ...rest] = argv;
  if (command === undefined) return fail('missing command');
  if (command === '--help' || command === '-h' || command === 'help') {
    io.stdout(HELP);
    return 0;
  }
  if (command === '--version') {
    io.stdout(`${readVersion()}\n`);
    return 0;
  }
  // `erd syntax`(SPEC-AGENT-001 REQ-AGT-004, design.md D-k): 인자가 없으면 요약을 그대로 쓰고 0, 인자가 있으면 사용법 오류 3
  if (command === 'syntax') {
    const [extra] = rest;
    if (extra !== undefined) return fail(`unexpected argument "${escapeControl(extra)}"`);
    io.stdout(SUMMARY);
    return 0;
  }
  // `erd layout`(SPEC-LAYOUT-001 REQ-LAY-016~021, design.md §8): 파일 하나에 자리를 채운다. 사용법 오류는 layout 사용법 꼬리를 쓴다
  if (command === 'layout') {
    const readFile = io.readFile ?? defaultReadFile;
    return runLayout(rest, io, {
      read: (file, forced) => readInput(file, forced, readFile),
      help: () => {
        io.stdout(HELP);
        return 0;
      },
    });
  }
  if (command !== 'check') return fail(`unknown command "${escapeControl(command)}"`);

  let options: CheckOptions;
  try {
    options = parseCheck(rest);
  } catch (error) {
    if (error instanceof HelpRequest) {
      io.stdout(HELP);
      return 0;
    }
    return fail(escapeControl((error as Error).message));
  }

  const readFile = io.readFile ?? defaultReadFile;
  const reports = options.files.map((file) => checkFile(file, options.format, readFile));
  for (const report of reports) {
    if (report.error !== null) io.stderr(`erd: ${report.error}\n`);
  }
  const exitCode = Math.max(...reports.map((report) => STATUS_EXIT[report.status]));
  io.stdout(
    options.json ? renderJson(reports, exitCode) : renderText(reports) + syntaxReference(reports),
  );
  return exitCode;
}
