// @erd-js/bench-data — 벤치마크 데이터 생성기 (SPEC-CORE-001 REQ-CORE-023).
// 저장소 안 도구 전용 패키지다(private). @erd-js/core 소스는 이 패키지를 import하지 않는다.
import { serializeJsonSchema } from '@erd-js/core/model';
import { generateBenchmarkSchema } from './generator.js';
import type { BenchmarkOptions } from './generator.js';

export {
  BENCHMARK_PROFILES,
  BENCHMARK_SIZE,
  DEFAULT_SEED,
  generateBenchmarkSchema,
} from './generator.js';
export type { BenchmarkOptions, BenchmarkProfile } from './generator.js';
export { createXorshift32 } from './rng.js';
export type { Rng } from './rng.js';

/** 벤치마크 스키마를 JSON 형식 어댑터 텍스트로 만든다. 같은 옵션이면 바이트 단위로 같다. */
export function generateBenchmarkJson(options: BenchmarkOptions = {}): string {
  return serializeJsonSchema(generateBenchmarkSchema(options));
}
