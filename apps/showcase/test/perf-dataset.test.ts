// 성능 페이지의 데이터 준비 (SPEC-SITE-002 REQ-PERF-002·003·004, AC-PERF-002·004).
// 프로필마다 1만 개 스키마를 한 번만 만들고(beforeAll) 세 프리셋을 모두 준비해 둔 뒤 확인한다(plan.md R9).
import { BENCHMARK_PROFILES, DEFAULT_SEED, generateBenchmarkSchema } from '@erd-js/bench-data';
import type { BenchmarkProfile } from '@erd-js/bench-data';
import { validateSchema, type Schema } from '@erd-js/core/model';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  PRESETS,
  PROFILES,
  createDatasetSource,
  type Preset,
  type PreparedDataset,
} from '../src/perf/dataset';

const ids = (items: readonly { id: string }[]): string[] => items.map((item) => item.id);

describe('presets and profiles (AC-PERF-002)', () => {
  it('offers exactly 1,000 / 5,000 / 10,000 tables and the three bench-data profiles', () => {
    expect(PRESETS).toEqual([1_000, 5_000, 10_000]);
    expect(PROFILES).toEqual(['islands', 'giant', 'mixed']);
    expect(PROFILES).toEqual(BENCHMARK_PROFILES);
    expect(DEFAULT_SEED).toBe(20261105);
  });
});

describe('prepared datasets for every preset × profile (AC-PERF-002, AC-PERF-004)', () => {
  const reference = new Map<BenchmarkProfile, Schema>();
  const prepared = new Map<string, PreparedDataset>();
  const key = (profile: BenchmarkProfile, preset: Preset): string => `${profile}/${preset}`;

  beforeAll(() => {
    const source = createDatasetSource();
    for (const profile of PROFILES) {
      reference.set(profile, generateBenchmarkSchema({ profile, seed: DEFAULT_SEED }));
      for (const preset of PRESETS)
        prepared.set(key(profile, preset), source.prepare(profile, preset));
    }
  }, 120_000);

  for (const profile of PROFILES) {
    it(`${profile}: the 10,000 preset is the generated schema in full`, () => {
      const full = reference.get(profile) as Schema;
      const { schema } = prepared.get(key(profile, 10_000)) as PreparedDataset;
      expect(ids(schema.tables)).toEqual(ids(full.tables));
      expect(ids(schema.relationships)).toEqual(ids(full.relationships));
    });

    it(`${profile}: the 1,000 and 5,000 presets are subsets of the 10,000 preset`, () => {
      const all = new Set(
        ids((prepared.get(key(profile, 10_000)) as PreparedDataset).schema.tables),
      );
      for (const preset of [1_000, 5_000] as const) {
        const { schema } = prepared.get(key(profile, preset)) as PreparedDataset;
        expect(schema.tables).toHaveLength(preset);
        expect(ids(schema.tables).every((id) => all.has(id))).toBe(true);
      }
    });

    for (const preset of PRESETS) {
      it(`${profile} × ${preset}: validateSchema reports no invalid finding (AC-PERF-004)`, () => {
        const { schema } = prepared.get(key(profile, preset)) as PreparedDataset;
        const invalid = validateSchema(schema).filter((f) => f.severity === 'invalid');
        expect(invalid).toEqual([]);
      });

      it(`${profile} × ${preset}: every table carries a finite layout position`, () => {
        const {
          schema,
          profile: p,
          preset: n,
        } = prepared.get(key(profile, preset)) as PreparedDataset;
        expect([p, n]).toEqual([profile, preset]);
        const unplaced = schema.tables.filter(
          (t) => !t.position || !Number.isFinite(t.position.x) || !Number.isFinite(t.position.y),
        );
        expect(unplaced).toEqual([]);
      });
    }
  }
});

describe('data-preparation timings and the per-profile cache (REQ-PERF-004)', () => {
  // 작은 가짜 생성기와 가짜 시계: 단계마다 시계가 정해진 만큼 흐른다
  const tiny = (profile: BenchmarkProfile): Schema => ({
    version: 1,
    tables: Array.from({ length: 12 }, (_, i) => ({
      id: `${profile}${i}`,
      physicalName: `${profile}${i}`,
      columns: [],
    })),
    relationships: [],
    groups: [],
    subjectAreas: [],
  });

  const setup = () => {
    let clock = 0;
    const generated: BenchmarkProfile[] = [];
    const made: Schema[] = [];
    const source = createDatasetSource({
      now: () => (clock += 10),
      generate: (profile) => {
        generated.push(profile);
        const schema = tiny(profile);
        made.push(schema);
        return schema;
      },
    });
    return { source, generated, made };
  };

  it('reports generation, subset, and layout times separately', () => {
    const { source } = setup();
    const result = source.prepare('mixed', 1_000);
    // 시계는 호출마다 10씩 흐른다: 생성·부분 집합·배치 각 단계 = 10
    expect(result.timings).toEqual({ generateMs: 10, subsetMs: 10, layoutMs: 10 });
    expect(result.schema.tables).toHaveLength(12);
  });

  it('reuses the most recent profile and marks the generation as reused (null)', () => {
    const { source, generated } = setup();
    source.prepare('islands', 1_000);
    const again = source.prepare('islands', 5_000);
    expect(generated).toEqual(['islands']);
    expect(again.timings.generateMs).toBeNull();
  });

  it('regenerates when the profile changes and after clear()', () => {
    const { source, generated } = setup();
    source.prepare('islands', 1_000);
    source.prepare('giant', 1_000);
    source.prepare('islands', 1_000);
    source.clear();
    source.prepare('islands', 1_000);
    expect(generated).toEqual(['islands', 'giant', 'islands', 'islands']);
  });

  it('does not write positions into the cached full schema', () => {
    const { source, made } = setup();
    const first = source.prepare('mixed', 10_000);
    const second = source.prepare('mixed', 10_000);
    expect(second.timings.generateMs).toBeNull();
    expect(first.schema.tables.every((t) => t.position !== undefined)).toBe(true);
    expect(second.schema.tables.every((t) => t.position !== undefined)).toBe(true);
    // 캐시된 원본 테이블에는 위치를 쓰지 않는다
    expect(made[0]?.tables.every((t) => t.position === undefined)).toBe(true);
  });
});
