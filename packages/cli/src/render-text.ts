// 글 출력(SPEC-CLI-001 design.md §4.1, REQ-CLI-011). 머리줄, 원문 줄, `dropped:`, 줄 없는 진단의 `at:`,
// 안내(hint), 비슷한 이름(did you mean), 고친 예(example), 연쇄 원인(caused by), 파일 요약.
// 보조 줄은 값이 있을 때만, §4.1 순서로 쓴다. 여러 줄 예는 `example:` 다음 줄부터 4칸 들여 쓴다.
// 색이 없고, 시각·절대 경로를 쓰지 않으며, 같은 입력이면 출력 바이트가 같다. 제어 문자는 `\uXXXX`로 쓴다.
// 원문 줄은 앞뒤 공백을 그대로 둔다(§4.1 규칙, 사용자 결정 2026-11-21: §4.2 예시의 들여쓰기 지움은 틀린 것).
import type { Contents, DropFacts, Entry } from './read.js';
import type { FileReport } from './run.js';

/** 원문 줄 보조 줄의 최대 글자 수(코드 포인트) */
const SOURCE_LINE_LIMIT = 120;

/** 제어 문자(U+0000~U+001F, U+007F, U+2028, U+2029)를 `\uXXXX`로 쓴다. 출력이 줄 단위로 안전해진다 */
export function escapeControl(text: string): string {
  let out = '';
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    const control = code <= 0x1f || code === 0x7f || code === 0x2028 || code === 0x2029;
    out += control ? `\\u${code.toString(16).padStart(4, '0')}` : ch;
  }
  return out;
}

const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? '' : 's'}`;

/** `dropped:` 문장(design.md §4.1) */
export function droppedText(facts: DropFacts): string {
  const name = facts.name === null ? null : escapeControl(facts.name);
  let text: string;
  switch (facts.scope) {
    case 'none':
      text = 'nothing';
      break;
    case 'key':
      text = `the value of "${name ?? ''}" only`;
      break;
    case 'element':
      text = `this ${facts.kind} (line ${facts.line})`;
      break;
    case 'block': {
      const range =
        facts.first === null || facts.last === null
          ? ''
          : facts.first === facts.last
            ? ` (line ${facts.first})`
            : ` (lines ${facts.first}-${facts.last})`;
      const table = name === null ? 'this table' : `table "${name}"`;
      text = `${table} and its ${plural(facts.count, 'body line')}${range}`;
      break;
    }
    case 'member':
      text = `member "${name ?? ''}" of this ${facts.kind === 'area' ? 'area' : 'group'}`;
      break;
    case 'tail':
      text = `this @${name ?? ''} line`;
      break;
    case 'line':
      text = 'this line';
      break;
  }
  if (facts.suppressed > 0) {
    text += `; ${plural(facts.suppressed, 'more problem')} on this line not shown, fix this one and run again`;
  }
  return text;
}

function block(file: string, entry: Entry): string[] {
  const d = entry.diagnostic;
  const where = d.line === null ? '' : `:${d.line}:${d.column ?? 1}`;
  const out = [
    `${escapeControl(file)}${where}: ${d.severity} ${d.code}: ${escapeControl(d.message)}`,
  ];
  if (d.line !== null && d.sourceLine !== null) {
    out.push(`  > ${escapeControl(Array.from(d.sourceLine).slice(0, SOURCE_LINE_LIMIT).join(''))}`);
  }
  if (d.line === null) {
    if (d.path !== null) out.push(`  at: ${escapeControl(d.path)}`);
    else if (d.element !== null) {
      out.push(`  at: ${d.element.kind} "${escapeControl(d.element.name)}" (line not found)`);
    }
  }
  if (entry.drop !== null) out.push(`  dropped: ${droppedText(entry.drop)}`);
  if (d.hint !== null) out.push(`  hint: ${escapeControl(d.hint)}`);
  if (d.suggestion !== null) out.push(`  did you mean: ${escapeControl(d.suggestion)}?`);
  if (d.example !== null) {
    const rows = d.example.split('\n');
    if (rows.length === 1) out.push(`  example: ${escapeControl(d.example)}`);
    else out.push('  example:', ...rows.map((row) => `    ${escapeControl(row)}`));
  }
  if (d.related !== null) {
    out.push(`  caused by: line ${d.related.line} (${escapeControl(d.related.reason)})`);
  }
  return out;
}

/** 읽은 수 글(SPEC-AGENT-002 design.md §3.3): 테이블·컬럼·관계는 늘, 인덱스·그룹·주제 영역·캔버스 물건은 0이 아닐 때만 */
export function contentsText(c: Contents): string {
  const parts = [
    plural(c.tables, 'table'),
    plural(c.columns, 'column'),
    plural(c.relationships, 'relationship'),
  ];
  if (c.indexes > 0) parts.push(c.indexes === 1 ? '1 index' : `${c.indexes} indexes`);
  if (c.groups > 0) parts.push(plural(c.groups, 'group'));
  if (c.subjectAreas > 0) parts.push(plural(c.subjectAreas, 'subject area'));
  if (c.canvasObjects > 0) parts.push(plural(c.canvasObjects, 'canvas object'));
  return parts.join(', ');
}

/**
 * 파일 요약 줄: `<file>: ok (<읽은 수>)` 또는 `<file>: <n> error(s), <m> warning(s)`.
 * 읽은 수는 진단이 없는 ok 줄에만 붙인다(SPEC-AGENT-002 Q6). 수가 없으면(null) `<file>: ok`
 */
export function summaryLine(
  file: string,
  errors: number,
  warnings: number,
  contents: Contents | null = null,
): string {
  const name = escapeControl(file);
  if (errors + warnings > 0) {
    return `${name}: ${plural(errors, 'error')}, ${plural(warnings, 'warning')}`;
  }
  return contents === null ? `${name}: ok` : `${name}: ok (${contentsText(contents)})`;
}

/** 검사한 파일들의 글 출력. 읽지 못한 파일(failed)은 표준 오류에만 쓰므로 여기에는 없다 */
export function renderText(reports: readonly FileReport[]): string {
  const out: string[] = [];
  for (const report of reports) {
    if (report.status === 'failed') continue;
    for (const entry of report.entries) out.push(...block(report.file, entry));
    const { error, warning } = report.counts;
    out.push(summaryLine(report.file, error, warning, report.contents ?? null));
  }
  return out.length === 0 ? '' : `${out.join('\n')}\n`;
}

/** 오류 진단을 찍었을 때 글 출력 끝에 한 번 쓰는 안내 줄(SPEC-AGENT-001 REQ-AGT-006, 사용자 결정 10) */
export const SYNTAX_REFERENCE = 'syntax reference: npx @erd-js/cli syntax';

// @MX:NOTE: [AUTO] 안내 줄은 글 출력에 오류 진단을 하나라도 찍었을 때만, 모든 파일 출력(renderText) 뒤 한 번 쓴다(design.md D-c).
// 경고만 있거나 진단이 없으면 쓰지 않는다. 읽지 못한 파일(failed)은 표준 오류에만 가므로 세지 않는다.
// --json(render-json.ts)에는 넣지 않는다(JSON 판 1 그대로). 남의 저장소에서는 erd가 PATH에 없으므로 npx 꼴로 쓴다.
// renderText와 따로 둔 까닭: renderText의 출력 전체를 단정하는 기존 단위 시험(read.test.ts AC-CLI-017)을 바꾸지 않기 위함.
// @MX:SPEC: SPEC-AGENT-001
/** 글 출력 끝에 붙일 안내 줄(끝 줄바꿈 포함). 글 출력에 오류 진단이 없으면 빈 글 */
export function syntaxReference(reports: readonly FileReport[]): string {
  const printedError = reports.some((r) => r.status !== 'failed' && r.counts.error > 0);
  return printedError ? `${SYNTAX_REFERENCE}\n` : '';
}
