// 명령 인자 읽기와 입출력 실패 문장(erd check·erd layout 공통, SPEC-CLI-001 design.md §3.1, SPEC-LAYOUT-001 plan.md §I).
// 두 명령은 같은 규칙을 쓴다: 모르는 선택지·값을 받지 않는 선택지에 값·--format 값은 사용법 오류, -h·--help는 도움말.
import { parseArgs } from 'node:util';
import type { Format } from './read.js';
import { escapeControl } from './render-text.js';

/** 사용법 오류(종료 3, 메시지 뒤에 그 명령의 사용법) */
export class UsageError extends Error {}
/** -h·--help를 받았다(도움말을 쓰고 종료 0) */
export class HelpRequest extends Error {}

const FORMATS: readonly string[] = ['erd', 'json', 'yaml'];

export interface CommandArgs {
  /** 받은 켜고 끄는 선택지(이름 → 켬) */
  readonly flags: ReadonlySet<string>;
  readonly format: Format | null;
  readonly positionals: readonly string[];
}

/**
 * 명령 인자를 읽는다. 받는 선택지는 `flags`(값 없음), `--format <erd|json|yaml>`, `-h`·`--help`다.
 * 틀리면 UsageError, 도움말이면 HelpRequest를 던진다. 위치 인자 수는 부르는 쪽이 본다
 */
export function parseCommandArgs(args: readonly string[], flags: readonly string[]): CommandArgs {
  const names = [...flags, 'format', 'help'];
  const { values, positionals, tokens } = parseArgs({
    args: [...args],
    options: {
      ...Object.fromEntries(flags.map((name) => [name, { type: 'boolean' as const }])),
      format: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
    allowPositionals: true,
    strict: false,
    tokens: true,
  });
  for (const token of tokens) {
    if (token.kind !== 'option') continue;
    if (!names.includes(token.name)) {
      throw new UsageError(`unknown option "${token.rawName}"`);
    }
    if (token.name !== 'format' && token.inlineValue === true) {
      throw new UsageError(`option "${token.rawName}" takes no value`);
    }
  }
  if (values['help'] === true) throw new HelpRequest();
  const format = values['format'];
  if (format !== undefined && (typeof format !== 'string' || !FORMATS.includes(format))) {
    const shown = typeof format === 'string' ? `"${format}"` : 'nothing';
    throw new UsageError(`--format needs erd, json or yaml, got ${shown}`);
  }
  return {
    flags: new Set(flags.filter((name) => values[name] === true)),
    format: (format as Format | undefined) ?? null,
    positionals,
  };
}

/** 읽기·쓰기 실패를 한 줄로: `cannot <verb> "<파일>": <오류 코드 또는 메시지>`(경로는 받은 그대로, 제어 문자는 이스케이프) */
export function ioFailure(verb: string, file: string, error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  const reason =
    typeof code === 'string' ? code : error instanceof Error ? error.message : String(error);
  return `cannot ${verb} "${escapeControl(file)}": ${escapeControl(reason)}`;
}
