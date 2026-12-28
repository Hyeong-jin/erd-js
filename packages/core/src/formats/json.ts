// JSON 형식 어댑터 — 기준 형식 (설계 문서 §4.3, REQ-CORE-004·005·006).
// 신뢰할 수 없는 텍스트는 JSON.parse로만 읽는다(eval 없음).
// 출력은 들여쓰기 2칸, LF, 끝 줄바꿈 하나. 같은 모델이면 바이트 단위로 같은 텍스트가 된다.
import { checkCanvasReferences } from '../model/canvas-objects.js';
import { ErdError } from '../model/errors.js';
import { normalizeSchema } from '../model/normalize.js';
import type { Schema } from '../model/types.js';
import { decodeSchemaObject, encodeSchemaObject } from './object-codec.js';
import type { FormatAdapter } from './registry.js';

/** JSON 텍스트를 스키마로 읽는다. 읽은 뒤 ownedChildColumnIds를 정규화한다(design.md §3.3). */
export function parseJsonSchema(text: string): Schema {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    throw new ErdError('INVALID_JSON', `Invalid JSON: ${(error as Error).message}`, {
      cause: error,
    });
  }
  const schema = normalizeSchema(decodeSchemaObject(value));
  // 캔버스 물건의 ID 겹침·없는 영역도 구조 오류처럼 문서 전체를 거부한다(SPEC-CANVAS-001 design.md §2.2)
  checkCanvasReferences(schema);
  return schema;
}

/** 스키마를 결정적 JSON 텍스트로 쓴다. 정규화는 하지 않고 받은 모양 그대로 쓴다. */
export function serializeJsonSchema(schema: Schema): string {
  return `${JSON.stringify(encodeSchemaObject(schema), null, 2)}\n`;
}

export const jsonAdapter: FormatAdapter = {
  name: 'json',
  parse: parseJsonSchema,
  serialize: serializeJsonSchema,
};
