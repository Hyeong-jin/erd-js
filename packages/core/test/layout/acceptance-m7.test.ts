// AC-CORE-022 — 자동 배치 결과, 시간 예산 대체 (REQ-CORE-022, design.md §9).
// 벤치마크 생성기의 세 프로필(고정 시드, 테이블 1만 개)로 판정한다. 기준 기기 판정은 수동 측정 기록으로 대신한다.
import { describe, expect, it } from 'vitest';
import { BENCHMARK_PROFILES, DEFAULT_SEED, generateBenchmarkSchema } from '@erd-js/bench-data';
import type { BenchmarkProfile } from '@erd-js/bench-data';
import {
  baselineGridLayout,
  buildLayoutInput,
  layoutSchema,
  layoutSelection,
} from '../../src/layout/index.js';
import type { LayoutResult } from '../../src/layout/index.js';
import type { Schema, Table } from '../../src/model/index.js';
import {
  breadthFirstSelection,
  connectedComponents,
  countOverlaps,
  meanRelationshipLength,
  relationshipEnds,
} from '../support/layout-metrics.js';

const TIMEOUT = 120_000;
const UNLIMITED = {
  layer: Infinity,
  crossing: Infinity,
  coordinate: Infinity,
  total: Infinity,
} as const;

// 프로필마다 한 번만 만든다.
const schemas = new Map<BenchmarkProfile, Schema>();
function schemaOf(profile: BenchmarkProfile): Schema {
  let schema = schemas.get(profile);
  if (!schema) {
    schema = generateBenchmarkSchema({ profile, seed: DEFAULT_SEED });
    schemas.set(profile, schema);
  }
  return schema;
}

/** 모든 결과 기록이 묶음마다 경로(A·B·C)와 이유(크기 기준 / 예산 초과)를 담는다 (design.md §9.5) */
function expectCompleteRecord(result: LayoutResult): void {
  expect(result.components.length).toBeGreaterThan(0);
  for (const record of result.components) {
    expect(['A', 'B', 'C']).toContain(record.path);
    expect(['sizeThreshold', 'budgetExceeded']).toContain(record.reason);
  }
}

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] as number;
};

const fullResults = new Map<BenchmarkProfile, LayoutResult>();

describe('AC-CORE-022 (1) 프로필마다 무제한 예산으로 위치 없이 전체 배치', () => {
  it.each(BENCHMARK_PROFILES)(
    '%s: 겹침 0, 대체 경로 0, 관계선 평균 길이가 기준 격자보다 짧다',
    (profile) => {
      const schema = schemaOf(profile);
      expect(schema.tables.every((t) => t.position === undefined)).toBe(true);
      const result = layoutSchema(schema, { budgets: UNLIMITED });
      fullResults.set(profile, result);
      const input = buildLayoutInput(schema);
      const ends = relationshipEnds(schema);

      expect(countOverlaps(result.positions, input)).toBe(0);
      expectCompleteRecord(result);
      expect(result.components.filter((c) => c.reason === 'budgetExceeded')).toEqual([]);
      expect(result.components.length).toBe(connectedComponents(schema).length);

      const layoutLength = meanRelationshipLength(result.positions, input, ends);
      const gridLength = meanRelationshipLength(baselineGridLayout(input), input, ends);
      console.info(
        `[AC-022 (1)] ${profile}: 묶음 ${result.components.length}, 경로 ${[...new Set(result.components.map((c) => c.path))].join('/')}, ` +
          `평균 길이 ${layoutLength.toFixed(0)} / 기준 격자 ${gridLength.toFixed(0)} (비 ${(layoutLength / gridLength).toFixed(3)}), ` +
          `전체 ${result.timings.total.toFixed(1)} ms`,
      );
      expect(layoutLength).toBeLessThan(gridLength);
    },
    TIMEOUT,
  );

  it(
    '같은 데이터와 옵션으로 다시 배치하면 위치가 바이트 단위로 같다(mixed, 결정성)',
    () => {
      const schema = schemaOf('mixed');
      const first = fullResults.get('mixed') ?? layoutSchema(schema, { budgets: UNLIMITED });
      const second = layoutSchema(schema, { budgets: UNLIMITED });
      expect(new Uint8Array(second.positions.buffer)).toEqual(
        new Uint8Array(first.positions.buffer),
      );
    },
    TIMEOUT,
  );
});

describe('AC-CORE-022 (2) mixed 배치 뒤 가장 큰 묶음에서 너비 우선으로 고른 50개를 선택 배치', () => {
  it(
    '선택하지 않은 위치는 그대로, 대체 경로 0, 선택 50개 사이 관계선 평균 길이가 그 50개만의 기준 격자보다 짧다',
    () => {
      const schema = schemaOf('mixed');
      const full = fullResults.get('mixed') ?? layoutSchema(schema, { budgets: UNLIMITED });
      const input = buildLayoutInput(schema);

      // 가장 큰 연결 묶음에서 ID 사전 순 첫 테이블부터 (열린 항목 O1: 이웃은 ID 사전 순으로 방문)
      const largest = connectedComponents(schema).reduce((a, b) => (b.length > a.length ? b : a));
      const ids = schema.tables.map((t) => t.id);
      const start = [...largest].sort((a, b) =>
        (ids[a] as string) < (ids[b] as string) ? -1 : 1,
      )[0] as number;
      const selected = breadthFirstSelection(schema, start, 50);
      expect(selected).toHaveLength(50);
      expect(new Set(selected).size).toBe(50);

      const result = layoutSelection(input, selected, full.positions, { budgets: UNLIMITED });

      // 선택하지 않은 테이블의 위치는 하나도 바뀌지 않는다
      const chosen = new Set(selected);
      let moved = 0;
      for (let i = 0; i < schema.tables.length; i++) {
        if (chosen.has(i)) continue;
        if (
          result.positions[2 * i] !== full.positions[2 * i] ||
          result.positions[2 * i + 1] !== full.positions[2 * i + 1]
        )
          moved++;
      }
      expect(moved).toBe(0);
      expect(countOverlaps(result.positions, input)).toBe(0);
      expectCompleteRecord(result);
      expect(result.components.filter((c) => c.reason === 'budgetExceeded')).toEqual([]);

      // 양 끝이 모두 선택된 관계만으로 판정한다. 기준은 그 50개만 기준 격자로 놓은 같은 값이다.
      const subset: Schema = {
        ...schema,
        tables: selected.map((i) => schema.tables[i] as Table),
        relationships: schema.relationships,
      };
      const subsetInput = buildLayoutInput(subset);
      const subsetEnds = relationshipEnds(subset);
      expect(subsetEnds.length).toBeGreaterThan(0);
      const subsetPositions = new Float32Array(100);
      selected.forEach((table, k) => {
        subsetPositions[2 * k] = result.positions[2 * table] as number;
        subsetPositions[2 * k + 1] = result.positions[2 * table + 1] as number;
      });
      const layoutLength = meanRelationshipLength(subsetPositions, subsetInput, subsetEnds);
      const gridLength = meanRelationshipLength(
        baselineGridLayout(subsetInput),
        subsetInput,
        subsetEnds,
      );
      console.info(
        `[AC-022 (2)] 선택 50개, 사이 관계 ${subsetEnds.length}개: 평균 길이 ${layoutLength.toFixed(0)} / 기준 격자 ${gridLength.toFixed(0)}`,
      );
      expect(layoutLength).toBeLessThan(gridLength);
    },
    TIMEOUT,
  );
});

describe('AC-CORE-022 (3) giant에서 모든 단계 예산 1 ms', () => {
  it(
    '예산 초과로 C를 탄 묶음이 남고 겹침 0, 전체 시간 ≤ 주입한 예산의 합 + 기준 격자 시간 × 3 (두 시간 모두 입력 준비 시작부터)',
    () => {
      const schema = schemaOf('giant');
      const stageBudgets = { layer: 1, crossing: 1, coordinate: 1 } as const;
      const injectedSum = stageBudgets.layer + stageBudgets.crossing + stageBudgets.coordinate;

      // 배치: layoutSchema가 입력 준비(크기 추정, 관계 끝점 배열)부터 끝까지 한다.
      const runLayout = (): { ms: number; result: LayoutResult } => {
        const started = performance.now();
        const result = layoutSchema(schema, { budgets: stageBudgets });
        return { ms: performance.now() - started, result };
      };
      // 기준 격자: 같은 시작점(입력 준비)부터 잰다. 어느 쪽도 입력 준비를 빼지 않는다 (design.md §9.4).
      const runGrid = (): number => {
        const started = performance.now();
        baselineGridLayout(buildLayoutInput(schema));
        return performance.now() - started;
      };

      // 같은 실행 안에서 번갈아 3번씩 재고 중앙값을 쓴다(첫 번째 실행의 JIT 준비 시간이 한쪽에만 들어가지 않게).
      const layoutTimes: number[] = [];
      const gridTimes: number[] = [];
      for (let round = 0; round < 3; round++) {
        const { ms, result } = runLayout();
        layoutTimes.push(ms);
        gridTimes.push(runGrid());

        expect(countOverlaps(result.positions, buildLayoutInput(schema))).toBe(0);
        expectCompleteRecord(result);
        expect(result.components.some((c) => c.path === 'C' && c.reason === 'budgetExceeded')).toBe(
          true,
        );
        expect(result.timings.total).toBeLessThanOrEqual(ms);
      }
      const layoutMs = median(layoutTimes);
      const gridMs = median(gridTimes);
      const bound = injectedSum + 3 * gridMs;
      console.info(
        `[AC-022 (3)] giant 1 ms 예산: 배치 ${layoutTimes.map((t) => t.toFixed(1)).join(', ')} ms (중앙값 ${layoutMs.toFixed(1)}), ` +
          `기준 격자 ${gridTimes.map((t) => t.toFixed(1)).join(', ')} ms (중앙값 ${gridMs.toFixed(1)}), 한계 ${bound.toFixed(1)} ms`,
      );
      expect(layoutMs).toBeLessThanOrEqual(bound);
    },
    TIMEOUT,
  );
});
