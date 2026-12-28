// 불러오기 (REQ-CORE-008·020, design.md §7). 텍스트 → 스키마 + 문법 오류 + 불러오기 검사 결과.
// 검사는 불러오기를 막지 않는다. 무효 항목이 있어도 스키마를 돌려준다.
import type { ErdSyntaxIssue } from '../formats/erd/index.js';
import { jsonAdapter } from '../formats/json.js';
import type { FormatAdapter } from '../formats/registry.js';
import { normalizeSchema } from './normalize.js';
import type { Schema } from './types.js';
import { validateSchema } from './validate.js';
import type { LoadFinding } from './validate.js';

export interface LoadResult {
  /** 읽은 스키마(정규화된 모양). 문법 오류가 있으면 erd는 깨진 줄을 뺀 부분 결과, YAML은 빈 스키마다 */
  readonly schema: Schema;
  /** 문법 오류(1부터 센 줄 번호·열·이유). `read`가 없는 형식(JSON 등)은 항상 빈 목록이다 */
  readonly errors: readonly ErdSyntaxIssue[];
  /** 불러오기 검사 결과(무효 / 경고) */
  readonly findings: readonly LoadFinding[];
}

// @MX:NOTE: [AUTO] 형식별 경로 — 어댑터에 `read`(오류 목록 + 부분 결과)가 있으면 그것을 쓰고(erd, YAML),
// 없으면(JSON, 제3자 형식) adapter.parse가 던지는 오류를 그대로 호출자에게 넘긴다(읽을 수 없는 텍스트).
// 구조 오류(INVALID_SCHEMA, 모르는 열거값 등)는 어느 경로든 던진다. 마지막에 같은 validateSchema를 부른다.
/**
 * 텍스트를 형식 어댑터로 읽고 불러오기 검사를 한다. 기본 형식은 JSON이다.
 * JSON처럼 `read`가 없는 형식의 깨진 텍스트와, 어느 형식이든 구조가 틀린 텍스트는 어댑터의 오류(ErdError)를 던진다.
 */
export function loadSchema(text: string, adapter: FormatAdapter = jsonAdapter): LoadResult {
  if (adapter.read !== undefined) {
    const read = adapter.read(text);
    const schema = normalizeSchema(read.schema);
    return { schema, errors: [...read.errors], findings: validateSchema(schema) };
  }
  const schema = normalizeSchema(adapter.parse(text));
  return { schema, errors: [], findings: validateSchema(schema) };
}
