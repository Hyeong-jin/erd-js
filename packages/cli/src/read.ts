// 형식 판정, 세 형식 읽기, 진단 모양으로 맞추기(SPEC-CLI-001 design.md §3.2~§3.5, REQ-CLI-008·009·013·015).
// 세 형식은 실패하는 방식이 다르다(research.md §2). `.erd`는 부분 스키마 + 이슈 여럿, `.erd.yaml`은 빈 스키마 + 이슈 하나,
// `.erd.json`은 던진다. 여기서 모두 같은 진단 모양(§3.3)으로 맞춘다. 파일 내용은 믿을 수 없는 입력이다: 읽기만 한다.
import { erdAdapter, jsonAdapter, loadSchema } from '@erd-js/core/model';
import type {
  ErdDropScope,
  ErdSyntaxIssue,
  FormatAdapter,
  LoadResult,
  Schema,
} from '@erd-js/core/model';
import { yamlAdapter } from '@erd-js/core/yaml';
import { annotate } from './hints.js';
import { lint } from './lint.js';
import {
  aposColumn,
  indexErd,
  indexObjectLines,
  locateErdFinding,
  locateObjectFinding,
  scanSource,
} from './locate.js';
import type { FindingRef, LineKind, SourceScan } from './locate.js';

export type Format = 'erd' | 'json' | 'yaml';
export type Severity = 'error' | 'warning';
export type Source = 'syntax' | 'format' | 'finding';

/** 진단 하나(design.md §3.3). 키 17개가 JSON 출력 v1(§4.3)의 진단 모양 그대로다. 값이 없으면 null */
export interface Diagnostic {
  readonly severity: Severity;
  readonly code: string;
  readonly source: Source;
  readonly message: string;
  readonly line: number | null;
  readonly column: number | null;
  readonly path: string | null;
  readonly drop: ErdDropScope | null;
  readonly skipped: number | null;
  readonly suppressed: number | null;
  readonly element: { readonly kind: string; readonly name: string } | null;
  readonly details: Readonly<Record<string, unknown>>;
  readonly sourceLine: string | null;
  /** 고치기 안내(hints.ts, design.md §6). 진단을 만든 뒤 annotate가 채운다 */
  readonly hint: string | null;
  /** 비슷한 이름 하나(design.md §6.2) */
  readonly suggestion: string | null;
  /** 고친 줄(원문 줄 자리에 넣는 글, 여러 줄이면 `\n`으로 잇는다) */
  readonly example: string | null;
  /** 연쇄 원인: 실패한 table 줄(design.md §6.3) */
  readonly related: { readonly line: number; readonly reason: string } | null;
}

/** `dropped:` 문장을 만들 사실들(글 출력만 쓴다, design.md §4.1) */
export interface DropFacts {
  readonly scope: ErdDropScope;
  /** 줄 종류(column, index, table, relationship, group, area, tail …) */
  readonly kind: LineKind | 'element';
  /** 요소 이름, `key`이면 키, `member`이면 구성원, `tail`이면 `@` 다음 낱말 */
  readonly name: string | null;
  readonly line: number;
  /** `block`: 건너뛴 본문 줄 수와 그 범위(첫·끝 줄) */
  readonly count: number;
  readonly first: number | null;
  readonly last: number | null;
  readonly suppressed: number;
}

export interface Entry {
  readonly diagnostic: Diagnostic;
  readonly drop: DropFacts | null;
}

const FORMAT_SUFFIXES: readonly (readonly [string, Format])[] = [
  ['.erd.json', 'json'],
  ['.erd.yaml', 'yaml'],
  ['.erd.yml', 'yaml'],
  ['.erd', 'erd'],
];

/** 이름 끝으로 형식을 정한다(대소문자 무시, design.md §3.2). 모르면 null */
export function detectFormat(path: string): Format | null {
  const lower = path.toLowerCase();
  return FORMAT_SUFFIXES.find(([suffix]) => lower.endsWith(suffix))?.[1] ?? null;
}

/** 코드별 `details` 이름(design.md §4.3). core 이슈의 `detail` 배열 순서에 이름을 붙인다 */
const DETAIL_NAMES: Readonly<Record<number, readonly string[]>> = {
  14: ['word'],
  21: ['expected'],
  22: ['expected'],
  28: ['kind'],
  31: ['key'],
  33: ['key', 'allowed'],
  34: ['key', 'valueKind'],
  40: ['table'],
  41: ['column', 'table'],
  42: ['column', 'table'],
  43: ['column', 'table'],
  47: ['table'],
  48: ['column'],
  54: ['key'],
  61: ['table'],
  62: ['key'],
  // SPEC-AREA-001 design.md §2.2: @apos 오류의 이름(core applyAreaPosition의 detail 순서)
  63: ['area'],
  64: ['table', 'area'],
  // SPEC-CANVAS-001 design.md §2.5: 캔버스 물건 오류의 이름
  66: ['object'],
  67: ['object'],
  // M6 선 끝: 선 ID, 보이지 않는 끝 이름(두 끝이 같으면 이름 없음)
  68: ['object', 'end'],
  69: ['object'],
  71: ['key'],
  73: ['key'],
  75: ['allowed'],
  78: ['id'],
  79: ['key'],
  // K30 선 모양: 키(route)와 모르는 값
  80: ['key', 'value'],
};
/** 값이 공백으로 구분된 목록인 세부 정보(배열로 바꿔 보인다) */
const LIST_DETAILS = new Set(['allowed']);

function namedDetails(code: number | undefined, detail: readonly string[] | undefined) {
  const names = code === undefined ? undefined : DETAIL_NAMES[code];
  const out: Record<string, unknown> = {};
  if (names === undefined || detail === undefined) return out;
  names.forEach((name, i) => {
    const value = detail[i];
    if (value !== undefined) out[name] = LIST_DETAILS.has(name) ? value.split(' ') : value;
  });
  return out;
}

const EMPTY = {
  path: null,
  drop: null,
  skipped: null,
  suppressed: null,
  element: null,
  details: {},
  hint: null,
  suggestion: null,
  example: null,
  related: null,
} as const;

/** 코드 번호를 CLI 코드로: 10 → ERD10. 코드 없는 이슈는 ERD00(design.md §2.6) */
export const erdCode = (code: number | undefined): string =>
  `ERD${String(code ?? 0).padStart(2, '0')}`;

function dropFacts(issue: ErdSyntaxIssue, scan: SourceScan): DropFacts | null {
  if (issue.drop === undefined) return null;
  const line = scan.info.get(issue.line);
  const kind: LineKind | 'element' =
    line === undefined || line.kind === 'header' || line.kind === 'other' ? 'element' : line.kind;
  let name = line?.name ?? null;
  if (issue.drop === 'key' || issue.drop === 'member') name = issue.detail?.[0] ?? null;
  const block = scan.tables.find((t) => t.line === issue.line);
  const body = issue.drop === 'block' ? (block?.body ?? []) : [];
  return {
    scope: issue.drop,
    kind,
    name,
    line: issue.line,
    count: issue.skipped ?? 0,
    first: body[0] ?? null,
    last: body[body.length - 1] ?? null,
    suppressed: issue.suppressed ?? 0,
  };
}

/**
 * 이슈 하나를 진단으로 맞춘다(REQ-CLI-015). 선택 필드(code, drop, skipped, suppressed, detail)가 하나도 없어도
 * 실패하지 않는다. `.erd` 이슈는 `syntax`, YAML 문법 오류는 `format` + ERD90(design.md §2.6).
 */
export function issueEntry(issue: ErdSyntaxIssue, format: Format, scan: SourceScan): Entry {
  const sourceLine = scan.lines[issue.line - 1] ?? null;
  if (format === 'yaml') {
    return {
      diagnostic: diagnostic(
        'format',
        'ERD90',
        issue.message,
        issue.line,
        issue.column,
        sourceLine,
      ),
      drop: null,
    };
  }
  const drop = dropFacts(issue, scan);
  const named =
    (issue.drop === 'element' || issue.drop === 'block') && drop !== null && drop.name !== null
      ? { kind: drop.kind, name: drop.name }
      : null;
  return {
    diagnostic: {
      ...diagnostic(
        'syntax',
        erdCode(issue.code),
        issue.message,
        issue.line,
        aposColumn(sourceLine, issue.code) ?? issue.column,
        sourceLine,
      ),
      drop: issue.drop ?? null,
      skipped: issue.skipped ?? null,
      suppressed: issue.suppressed ?? null,
      element: named,
      details: namedDetails(issue.code, issue.detail),
    },
    drop,
  };
}

function diagnostic(
  source: Source,
  code: string,
  message: string,
  line: number | null,
  column: number | null,
  sourceLine: string | null,
): Diagnostic {
  return { severity: 'error', code, source, message, line, column, ...EMPTY, sourceLine };
}

/** 첫 공백이 아닌 글자의 열(1부터) */
const firstColumn = (text: string): number => text.length - text.trimStart().length + 1;

function findingEntry(finding: FindingRef, line: number | null, scan: SourceScan): Entry {
  const sourceLine = line === null ? null : (scan.lines[line - 1] ?? null);
  return {
    diagnostic: {
      ...diagnostic(
        'finding',
        finding.code,
        finding.message,
        line,
        sourceLine === null ? null : firstColumn(sourceLine),
        sourceLine,
      ),
      severity: finding.severity === 'invalid' ? 'error' : 'warning',
      element: { kind: finding.elementKind, name: finding.elementId },
      details: {
        elementKind: finding.elementKind,
        elementId: finding.elementId,
        tableId: finding.tableId ?? null,
        relatedIds: [...finding.relatedIds],
      },
    },
    drop: null,
  };
}

/** 줄·열(UTF-16 위치 offset의) — JSON 문법 오류의 `position N`을 원문 줄·열로 바꾼다 */
export function lineColumnAt(text: string, offset: number): { line: number; column: number } {
  const at = Math.min(Math.max(offset, 0), text.length);
  let line = 1;
  let lineStart = 0;
  for (let i = 0; i < at; i++) {
    if (text[i] === '\n') {
      line++;
      lineStart = i + 1;
    }
  }
  return { line, column: at - lineStart + 1 };
}

const SCHEMA_PREFIX = 'Invalid schema at ';
const SCHEMA_REASON = ': expected ';

/**
 * 어댑터가 던진 오류를 형식 진단 하나로 맞춘다(design.md §3.4). JSON 문법 오류의 위치는 Node 판마다 문장이 달라서
 * `position N`이 있으면 그것으로 줄·열을 셈하고, 없으면 1행 1열로 둔다(plan.md §B R7).
 */
export function errorEntry(error: unknown, scan: SourceScan, text: string): Entry {
  const code = (error as { code?: unknown } | null)?.code;
  const message = error instanceof Error ? error.message : String(error);
  if (code === 'INVALID_JSON') {
    const position = /\bposition (\d+)\b/.exec(message);
    const at = position === null ? { line: 1, column: 1 } : lineColumnAt(text, Number(position[1]));
    const sourceLine = scan.lines[at.line - 1] ?? null;
    return {
      diagnostic: diagnostic('format', 'ERD91', message, at.line, at.column, sourceLine),
      drop: null,
    };
  }
  if (code === 'INVALID_SCHEMA') {
    const reason = message.lastIndexOf(SCHEMA_REASON);
    const path =
      message.startsWith(SCHEMA_PREFIX) && reason > SCHEMA_PREFIX.length
        ? message.slice(SCHEMA_PREFIX.length, reason)
        : null;
    return {
      diagnostic: { ...diagnostic('format', 'ERD92', message, null, null, null), path },
      drop: null,
    };
  }
  return { diagnostic: diagnostic('format', 'ERD00', message, null, null, null), drop: null };
}

const ADAPTERS: Readonly<Record<Format, FormatAdapter>> = {
  erd: erdAdapter,
  json: jsonAdapter,
  yaml: yamlAdapter,
};
const SOURCE_RANK: Readonly<Record<Source, number>> = { syntax: 0, format: 1, finding: 2 };

/**
 * 진단 순서(design.md §4.1): 줄, 열, 원천(syntax → format → finding), 같은 자리면 오류가 경고보다 앞,
 * 그다음 만든 순서. 줄이 없는 진단은 끝에 만든 순서대로.
 */
function sortEntries(entries: readonly Entry[]): Entry[] {
  return entries
    .map((entry, order) => ({ entry, order }))
    .sort((x, y) => {
      const a = x.entry.diagnostic;
      const b = y.entry.diagnostic;
      if (a.line === null || b.line === null) {
        return a.line === b.line ? x.order - y.order : a.line === null ? 1 : -1;
      }
      return (
        a.line - b.line ||
        (a.column ?? 0) - (b.column ?? 0) ||
        SOURCE_RANK[a.source] - SOURCE_RANK[b.source] ||
        (a.severity === b.severity ? 0 : a.severity === 'error' ? -1 : 1) ||
        x.order - y.order
      );
    })
    .map(({ entry }) => entry);
}

/** 읽은 스키마의 수(SPEC-AGENT-002 design.md §3.3, REQ-AG2-006). JSON `contents`의 키 차례 그대로다 */
export interface Contents {
  readonly tables: number;
  readonly columns: number;
  readonly relationships: number;
  readonly indexes: number;
  readonly groups: number;
  readonly subjectAreas: number;
  readonly canvasObjects: number;
}

const sum = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0);

export function contentsOf(schema: Schema): Contents {
  return {
    tables: schema.tables.length,
    columns: sum(schema.tables.map((t) => t.columns.length)),
    relationships: schema.relationships.length,
    indexes: sum(schema.tables.map((t) => t.indexes?.length ?? 0)),
    groups: schema.groups.length,
    subjectAreas: schema.subjectAreas.length,
    canvasObjects: schema.canvasObjects?.length ?? 0,
  };
}

/** 한 파일의 검사 결과: 진단(정렬·안내 채움)과 읽은 수. `loadSchema`가 던져 스키마가 없으면 contents는 null */
export interface TextReport {
  readonly entries: Entry[];
  readonly contents: Contents | null;
}

/**
 * 한 파일의 글을 그 형식으로 읽어 진단 목록(정렬됨)과 읽은 수를 만든다. 진단마다 고치기 안내(hints.ts)를 채운다.
 * core 검사 결과 뒤에 CLI 검사(lint.ts, SPEC-AGENT-002 design.md §3.4)를 더한다. 예외를 던지지 않는다
 */
export function inspectText(text: string, format: Format): TextReport {
  const scan = scanSource(text);
  let result: LoadResult;
  try {
    result = loadSchema(text, ADAPTERS[format]);
  } catch (error) {
    const entries = annotate([errorEntry(error, scan, text)], { scan, schema: null, format });
    return { entries, contents: null };
  }
  const entries = result.errors.map((issue) => issueEntry(issue, format, scan));
  const context = { scan, schema: result.schema, format };
  const contents = contentsOf(result.schema);
  // 형식 오류(YAML 문법 오류)가 있는 파일은 빈 스키마라 검사 결과를 보이지 않는다(REQ-CLI-009)
  if (format === 'yaml' && entries.length > 0)
    return { entries: annotate(entries, context), contents };
  const findings: readonly FindingRef[] = [...result.findings, ...lint(result.schema)];
  // 원문 색인은 파일마다 한 번(SPEC-LAYOUT-001 design.md §6.2): 진단마다 원문 전체를 다시 훑지 않는다
  const erdIndex = format === 'erd' ? indexErd(scan, result.schema) : null;
  const objectIndex = format === 'erd' ? null : indexObjectLines(scan.lines, format);
  for (const finding of findings) {
    const line =
      format === 'erd'
        ? locateErdFinding(finding, result.schema, scan, erdIndex ?? undefined)
        : locateObjectFinding(finding, scan.lines, format, objectIndex ?? undefined);
    entries.push(findingEntry(finding, line, scan));
  }
  return { entries: annotate(sortEntries(entries), context), contents };
}

/** 한 파일의 진단 목록만(inspectText의 entries) */
export const checkText = (text: string, format: Format): Entry[] =>
  inspectText(text, format).entries;
