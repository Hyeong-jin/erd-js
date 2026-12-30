// 형식·DDL 변환 (SPEC-VSCODE-001 REQ-VSC-020·022·023, design.md §5.2). 확장 호스트에서만 쓴다.
// 형식 등록부(core model의 json·erd + core yaml + @erd-js/ddl 다섯)로 문서 텍스트를 읽고 쓴다. core 루트 진입점(렌더러)은 import하지 않는다.
// 읽기 규칙(오류가 하나라도 있으면 바꾸지 않음, 부분 스키마를 쓰지 않음)과 기본 파일 이름, 빈 다이어그램, 건너뛴 문 보고 문구를 맡는다.
// 파일·대화 상자·문서 편집은 접착 모듈(src/host/commands.ts)이 한다. vscode를 import하지 않는다(REQ-VSC-024).
import {
  createFormatRegistry,
  type ErdSyntaxIssue,
  type FormatAdapter,
  type FormatReadResult,
  type Schema,
  type SubjectArea,
} from '@erd-js/core/model';
import { yamlAdapter } from '@erd-js/core/yaml';
import { mermaidAdapter } from '@erd-js/mermaid';
import { mssqlDdl, mysqlDdl, oracleDdl, postgresqlDdl, sqliteDdl } from '@erd-js/ddl';
import { blockingIssues, documentFormat, type DocumentFormat } from './format.ts';
import type { Dialect, ExportFormat, ReadIssue } from './protocol.ts';

/** 변환 실패. errors는 읽기 오류(줄 번호)가 원인일 때만 있다(design.md §5.3) */
export interface ConvertFailure {
  readonly ok: false;
  readonly reason: string;
  readonly errors?: readonly ReadIssue[];
}

export type ImportSource =
  | { readonly kind: 'ddl'; readonly dialect: Dialect }
  | { readonly kind: 'format'; readonly format: DocumentFormat };

const registry = createFormatRegistry();
for (const adapter of [
  yamlAdapter,
  mermaidAdapter,
  oracleDdl,
  mssqlDdl,
  postgresqlDdl,
  mysqlDdl,
  sqliteDdl,
]) {
  registry.register(adapter);
}

// @MX:ANCHOR: [AUTO] 형식 이름 → 어댑터 조회의 단일 입구
// @MX:REASON: 호출 2파일 7곳(convert.ts, extension.ts). 등록부에 없는 이름은 여기서 던지므로 새 형식은 등록부부터 더한다
/** 등록부에서 형식 이름(erd·json·yaml·<db>.sql)으로 어댑터를 찾는다 */
export function formatAdapter(name: string): FormatAdapter {
  return registry.get(name);
}

const message = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);
const toIssues = (errors: readonly ErdSyntaxIssue[]): ReadIssue[] =>
  errors.map((e) => ({ line: e.line, message: e.message }));

type ReadOutcome = { readonly ok: true; readonly result: FormatReadResult } | ConvertFailure;

/** 어댑터로 읽는다. read가 있으면 read(문법 오류는 목록), 없으면 parse. 던지면 errors 없이 reason만 준다 */
function read(adapter: FormatAdapter, text: string, what: string): ReadOutcome {
  try {
    return {
      ok: true,
      result: adapter.read ? adapter.read(text) : { schema: adapter.parse(text), errors: [] },
    };
  } catch (error) {
    return { ok: false, reason: `${what}을(를) 읽지 못했습니다: ${message(error)}` };
  }
}

/** 문서 형식 텍스트를 읽는다. 오류가 하나라도 있으면 부분 스키마를 쓰지 않고 실패한다 */
function readStrict(
  text: string,
  format: DocumentFormat,
  what: string,
): { readonly ok: true; readonly schema: Schema } | ConvertFailure {
  const outcome = read(formatAdapter(format), text, what);
  if (!outcome.ok) return outcome;
  const { schema } = outcome.result;
  const errors = blockingIssues(outcome.result.errors);
  if (errors.length === 0) return { ok: true, schema };
  const issues = toIssues(errors);
  return {
    ok: false,
    reason: `${what}에 읽기 오류가 ${issues.length}개 있습니다(줄 ${errors.map((e) => e.line).join(', ')})`,
    errors: issues,
  };
}

/** 문서를 스키마로 읽고 쓴다(AI 명령창). 읽기 오류가 하나라도 있으면 실패한다 */
export const readDocument = (
  text: string,
  format: DocumentFormat,
): { readonly ok: true; readonly schema: Schema } | ConvertFailure =>
  readStrict(text, format, `문서(${format})`);
/** `previous`는 지금 문서 글이다(Mermaid는 바뀐 곳만 고친다) */
export const writeDocument = (schema: Schema, format: DocumentFormat, previous?: string): string =>
  formatAdapter(format).serialize(schema, previous);

/** 내보내기(REQ-VSC-022): 문서 텍스트를 문서 형식으로 읽어 대상 형식으로 쓴다. 읽기 오류가 있으면 쓰지 않는다 */
export function exportDocument(
  text: string,
  from: DocumentFormat,
  to: ExportFormat,
): { readonly ok: true; readonly text: string } | ConvertFailure {
  const read = readStrict(text, from, `문서(${from})`);
  if (!read.ok) return read;
  // 같은 형식이면 원문을 지킨다(Mermaid의 주석·꾸밈)
  return {
    ok: true,
    text: formatAdapter(to).serialize(read.schema, from === to ? text : undefined),
  };
}

/**
 * 가져오기(REQ-VSC-023, design.md §5.2 표): 원본을 읽어 문서 형식 텍스트로 만든다.
 * DDL은 건너뛴 문(errors)을 보고만 하고 진행하며, CREATE TABLE이 없어 던지면 실패한다.
 * erd·yaml은 오류가 하나라도 있으면, json은 읽지 못하면 실패한다.
 */
export function importDocument(
  sourceText: string,
  source: ImportSource,
  into: DocumentFormat,
):
  | { readonly ok: true; readonly text: string; readonly skipped: readonly ReadIssue[] }
  | ConvertFailure {
  let schema: Schema;
  let skipped: readonly ReadIssue[] = [];
  if (source.kind === 'ddl') {
    const outcome = read(
      formatAdapter(`${source.dialect}.sql`),
      sourceText,
      `${source.dialect} DDL`,
    );
    if (!outcome.ok) return outcome;
    schema = outcome.result.schema;
    skipped = toIssues(outcome.result.errors);
  } else {
    const outcome = readStrict(sourceText, source.format, `가져올 파일(${source.format})`);
    if (!outcome.ok) return outcome;
    schema = outcome.schema;
  }
  return { ok: true, text: formatAdapter(into).serialize(schema), skipped };
}

/** 가져올 파일의 종류: `.sql`이면 DDL, 아니면 REQ-VSC-003 형식 판정. 둘 다 아니면 null */
export function importSourceOf(fileName: string): 'ddl' | DocumentFormat | null {
  if (/\.sql$/i.test(fileName)) return 'ddl';
  return documentFormat(fileName);
}

const baseName = (fileName: string): string => fileName.split(/[\\/]/).pop() ?? '';

/** 내보내기 기본 이름: ERD·JSON·YAML 확장자를 뗀 `<base>`에 대상 형식을 붙인다. 남는 이름이 없으면 diagram */
export function defaultExportName(fileName: string, to: ExportFormat): string {
  const base = baseName(fileName).replace(/(\.erd)?\.(json|ya?ml)$|\.(erd|mmd|mermaid)$/i, '');
  return `${base === '' ? 'diagram' : base}.${to === 'mermaid' ? 'mmd' : to}`;
}

/** PNG 이름의 `<base>`(내보내기 기본 이름과 같은 규칙) */
export const imageBaseName = (fileName: string): string =>
  defaultExportName(fileName, 'erd').replace(/\.erd$/, '');

/** 문서의 주제 영역 목록(PNG로 내보낼 범위 고르기). 읽기 오류가 있으면 실패 */
export function documentAreas(
  text: string,
  from: DocumentFormat,
): { readonly ok: true; readonly areas: readonly SubjectArea[] } | ConvertFailure {
  const read = readStrict(text, from, `문서(${from})`);
  return read.ok ? { ok: true, areas: read.schema.subjectAreas } : read;
}

/** 새 다이어그램 이름: `.erd`·`.erd.json`·`.erd.yaml`·`.erd.yml`·`.mmd`·`.mermaid`만 받는다. 그 밖은 null */
export function newDiagramFormat(fileName: string): DocumentFormat | null {
  const base = baseName(fileName);
  if (!/.\.(erd(\.(json|ya?ml))?|mmd|mermaid)$/i.test(base)) return null;
  return documentFormat(base);
}

/** 빈 다이어그램의 표준 텍스트(빈 스키마를 그 형식으로 직렬화. 표준 모양이라 열 때 알림이 없다) */
export function emptyDiagramText(format: DocumentFormat): string {
  const empty: Schema = { version: 1, tables: [], relationships: [], groups: [], subjectAreas: [] };
  return formatAdapter(format).serialize(empty);
}

/** 건너뛴 문 보고 문구: 문 하나에 한 줄, 줄 번호를 담는다. 출력 채널 "erd-js"에 쓴다 */
export function skippedReport(skipped: readonly ReadIssue[]): string {
  return skipped
    .map((s) =>
      s.line === undefined ? `건너뜀: ${s.message}` : `건너뜀(${s.line}행): ${s.message}`,
    )
    .join('\n');
}
