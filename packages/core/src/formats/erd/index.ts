// erd 형식 어댑터 (REQ-CORE-004·005·006·008, design.md §4).
// 어댑터 계약의 parse는 "읽을 수 없으면 오류를 던진다"이므로, 문법 오류가 하나라도 있으면 INVALID_ERD 오류를 던진다.
// 오류 목록과 부분 결과가 필요한 호출자(블록 불러오기, 붙여넣기)는 parseErd를 직접 쓴다.
import { ErdError } from '../../model/errors.js';
import type { Schema } from '../../model/types.js';
import type { FormatAdapter } from '../registry.js';
import { parseErd } from './parse.js';
import type { ErdSyntaxIssue } from './parse.js';
import { createErdWriter, serializeErd } from './serialize.js';

export { createErdWriter, parseErd, serializeErd };
export type { ErdDropScope, ErdParseResult, ErdSyntaxIssue } from './parse.js';

function parseOrThrow(text: string): Schema {
  const { schema, errors } = parseErd(text);
  if (errors.length > 0) {
    const shown = errors.slice(0, 5).map(describeIssue).join('; ');
    const more = errors.length > 5 ? ` (+${errors.length - 5} more)` : '';
    throw new ErdError('INVALID_ERD', `Invalid erd text: ${shown}${more}`, { cause: errors });
  }
  return schema;
}

function describeIssue(issue: ErdSyntaxIssue): string {
  return `line ${issue.line}, column ${issue.column}: ${issue.message}`;
}

export const erdAdapter: FormatAdapter = {
  name: 'erd',
  parse: parseOrThrow,
  serialize: serializeErd,
  // 오류 목록 + 부분 결과 경로(REQ-CORE-008). loadSchema가 쓴다.
  read: parseErd,
};
