// 성능 페이지의 데이터 준비 (SPEC-SITE-002 REQ-PERF-002·004, plan.md §D.2, 결정 D1·D4).
// @erd-js/bench-data와 @erd-js/core/layout을 import하는 유일한 모듈이다. 이 모듈은 pages/performance.ts만 가져오므로
// 벤치마크 생성기가 다른 페이지 청크에 섞이지 않는다(REQ-PERF-016, plan.md R6).
import { BENCHMARK_PROFILES, DEFAULT_SEED, generateBenchmarkSchema } from '@erd-js/bench-data';
import type { BenchmarkProfile } from '@erd-js/bench-data';
import { layoutSchema } from '@erd-js/core/layout';
import type { Schema } from '@erd-js/core/model';
import { deriveSubset } from './subset';

/** 테이블 수 프리셋. 1만 개가 생성 스키마 전체, 나머지는 그 부분 집합이다 */
export const PRESETS = [1_000, 5_000, 10_000] as const;
export type Preset = (typeof PRESETS)[number];

export const PROFILES: readonly BenchmarkProfile[] = BENCHMARK_PROFILES;
export type { BenchmarkProfile };

/** 단계별 걸린 시간(ms). generateMs가 null이면 직전 프로필의 스키마를 다시 썼다 */
export interface DatasetTimings {
  readonly generateMs: number | null;
  readonly subsetMs: number;
  readonly layoutMs: number;
}

export interface PreparedDataset {
  readonly profile: BenchmarkProfile;
  readonly preset: Preset;
  /** 위치가 채워진 스키마 */
  readonly schema: Schema;
  readonly timings: DatasetTimings;
}

export interface DatasetSource {
  prepare(profile: BenchmarkProfile, preset: Preset): PreparedDataset;
  /** 보관한 생성 스키마를 버린다(페이지 정리 때) */
  clear(): void;
}

export interface DatasetSourceOptions {
  readonly now?: () => number;
  /** 시험용 생성기. 기본값은 bench-data 생성기(고정 시드) */
  readonly generate?: (profile: BenchmarkProfile) => Schema;
}

const generateFull = (profile: BenchmarkProfile): Schema =>
  generateBenchmarkSchema({ profile, seed: DEFAULT_SEED });

/** 자동 배치 결과(인덱스 i → positions[2i], positions[2i+1])를 테이블 위치로 쓴 새 스키마. 원본 테이블은 건드리지 않는다 */
const withPositions = (schema: Schema): Schema => {
  const { positions } = layoutSchema(schema);
  return {
    ...schema,
    tables: schema.tables.map((table, i) => ({
      ...table,
      position: { x: positions[i * 2] as number, y: positions[i * 2 + 1] as number },
    })),
  };
};

// @MX:WARN: [AUTO] 동기 준비 — 1만 개 생성 + 부분 집합 + layoutSchema가 메인 스레드를 한 번에 막는다.
// @MX:REASON: plan.md R1. 페이지는 바쁨 상태를 먼저 그린 뒤 부르고, M1 측정(progress.md §E.2)으로 워커 이전 여부를 정한다.
/** 가장 최근 프로필의 1만 개 스키마를 하나만 보관하는 데이터 준비기 */
export function createDatasetSource(options: DatasetSourceOptions = {}): DatasetSource {
  const now = options.now ?? (() => performance.now());
  const generate = options.generate ?? generateFull;
  let cached: { profile: BenchmarkProfile; schema: Schema } | null = null;

  return {
    prepare(profile, preset) {
      let generateMs: number | null = null;
      if (cached?.profile !== profile) {
        const start = now();
        cached = { profile, schema: generate(profile) };
        generateMs = now() - start;
      }
      const subsetStart = now();
      const subset = deriveSubset(cached.schema, preset);
      const layoutStart = now();
      const schema = withPositions(subset);
      const end = now();
      return {
        profile,
        preset,
        schema,
        timings: { generateMs, subsetMs: layoutStart - subsetStart, layoutMs: end - layoutStart },
      };
    },
    clear() {
      cached = null;
    },
  };
}
