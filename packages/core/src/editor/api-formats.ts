// 공개 API 형식 항목 (SPEC-ENGINE-001 T-055, design.md §8.1 "형식", REQ-ENG-021): listFormats·serialize와
// load(T-054 replace.ts)가 쓰는 에디터별 형식 등록부. 기본 등록부(json·erd, SPEC-CORE-001)에 호스트가 넘긴 어댑터(예: YAML)를 더한다.
// 등록부는 에디터마다 따로 만든다(모듈 전역 등록부 없음, SPEC-CORE-001 registry.ts). 순수 계산만 둔다(REQ-ENG-024).
import { createErdWriter, erdAdapter } from '../formats/erd/index.js';
import { jsonAdapter } from '../formats/json.js';
import {
  createFormatRegistry,
  type FormatAdapter,
  type FormatRegistry,
} from '../formats/registry.js';
import type { Schema } from '../model/types.js';

/** 에디터 형식 등록부: 기본(json·erd) + 호스트 어댑터(등록 순서). 같은 이름이면 SPEC-CORE-001 등록부가 오류를 던진다 */
export function createEditorFormats(extra: readonly FormatAdapter[] = []): FormatRegistry {
  // 에디터는 늘 저장소의 스키마를 쓰므로(바뀐 객체만 새것) 앞에서 쓴 줄을 다시 쓸 수 있다
  const registry = createFormatRegistry([
    jsonAdapter,
    { ...erdAdapter, serialize: createErdWriter() },
  ]);
  for (const adapter of extra) registry.register(adapter);
  return registry;
}

/**
 * 지금 모델을 형식 텍스트로 쓴다. 등록되지 않은 형식이면 SPEC-CORE-001 ErdError(ADAPTER_NOT_REGISTERED)를 던진다
 * (형식 이름은 호스트 코드가 정하는 값이라 잘못이면 프로그램 오류다. 사용자 텍스트를 읽는 load는 던지지 않는다)
 */
export function serializeWith(
  registry: FormatRegistry,
  format: string,
  schema: Schema,
  previous?: string,
): string {
  return registry.get(format).serialize(schema, previous);
}
