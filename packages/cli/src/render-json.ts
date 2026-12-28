// JSON 출력 v1(SPEC-CLI-001 design.md §4.3, REQ-CLI-012).
// @MX:ANCHOR: [AUTO] JSON 출력 v1 모양 — 최상위 `version`·`exitCode`·`files`, 파일마다 `file`·`format`·`status`·`counts`·`diagnostics`·`error`·`contents`,
// 진단마다 키 17개가 늘 있고 값이 없으면 null(`details`는 빈 객체).
// @MX:REASON: 코딩 에이전트와 스크립트(기계 소비자)가 이 키를 읽는다. 키를 빼거나 뜻을 바꾸면 `version`을 올려야 한다(더하는 것은 같은 판에서 허용).
import type { Contents, Diagnostic } from './read.js';
import type { FileReport } from './run.js';

/** JSON 출력의 판. 모양을 바꾸면(키 빼기·뜻 바꾸기) 올린다 */
export const JSON_VERSION = 1;

// 키 순서를 §4.3 표 순서로 고정한다(같은 입력이면 같은 바이트)
function diagnosticJson(d: Diagnostic): Record<string, unknown> {
  return {
    severity: d.severity,
    code: d.code,
    source: d.source,
    message: d.message,
    line: d.line,
    column: d.column,
    path: d.path,
    drop: d.drop,
    skipped: d.skipped,
    suppressed: d.suppressed,
    element: d.element === null ? null : { kind: d.element.kind, name: d.element.name },
    details: d.details,
    sourceLine: d.sourceLine,
    hint: d.hint,
    suggestion: d.suggestion,
    example: d.example,
    related: d.related === null ? null : { line: d.related.line, reason: d.related.reason },
  };
}

function contentsJson(c: Contents | null): Record<string, number> | null {
  if (c === null) return null;
  return {
    tables: c.tables,
    columns: c.columns,
    relationships: c.relationships,
    indexes: c.indexes,
    groups: c.groups,
    subjectAreas: c.subjectAreas,
    canvasObjects: c.canvasObjects,
  };
}

/** 문서 하나(들여쓰기 2칸, 끝 줄바꿈 하나) */
export function renderJson(reports: readonly FileReport[], exitCode: number): string {
  const doc = {
    version: JSON_VERSION,
    exitCode,
    files: reports.map((report) => ({
      file: report.file,
      format: report.format,
      status: report.status,
      counts: { error: report.counts.error, warning: report.counts.warning },
      diagnostics: report.entries.map((entry) => diagnosticJson(entry.diagnostic)),
      error: report.error,
      // SPEC-AGENT-002 REQ-AG2-006: 같은 판(1)에서 끝에 더한 키. 수 일곱의 차례 고정, 읽지 못했으면 null
      contents: contentsJson(report.contents ?? null),
    })),
  };
  return `${JSON.stringify(doc, null, 2)}\n`;
}
