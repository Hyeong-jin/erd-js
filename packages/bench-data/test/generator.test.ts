// AC-CORE-023 — 벤치마크 데이터 생성기 (REQ-CORE-023, design.md §10, plan.md §C.2).
// 판정용 계산(연결 묶음, 유효성)은 생성기 구현과 따로 이 파일에서 다시 한다.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { parseJsonSchema, serializeJsonSchema } from '@erd-js/core/model';
import type { Schema } from '@erd-js/core/model';
import {
  BENCHMARK_PROFILES,
  createXorshift32,
  generateBenchmarkJson,
  generateBenchmarkSchema,
} from '../src/index.js';
import type { BenchmarkProfile } from '../src/index.js';

const SEED = 20261105;
const HANGUL = /[가-힣]/;

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

// 프로필마다 한 번만 만든다 (테스트 시간 제한).
const cache = new Map<BenchmarkProfile, { text: string; schema: Schema }>();
function load(profile: BenchmarkProfile): { text: string; schema: Schema } {
  let entry = cache.get(profile);
  if (!entry) {
    const text = generateBenchmarkJson({ profile, seed: SEED });
    entry = { text, schema: parseJsonSchema(text) };
    cache.set(profile, entry);
  }
  return entry;
}

/** 관계(자기 참조 포함)를 간선으로 본 연결 묶음 크기 목록 */
function componentSizes(schema: Schema): number[] {
  const index = new Map(schema.tables.map((t, i) => [t.id, i]));
  const parent = schema.tables.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      const p = parent[i] as number;
      parent[i] = parent[p] as number;
      i = p;
    }
    return i;
  };
  for (const r of schema.relationships) {
    const a = find(index.get(r.parentTableId) as number);
    const b = find(index.get(r.childTableId) as number);
    if (a !== b) parent[a] = b;
  }
  const sizes = new Map<number, number>();
  for (let i = 0; i < schema.tables.length; i++) {
    const root = find(i);
    sizes.set(root, (sizes.get(root) ?? 0) + 1);
  }
  return [...sizes.values()].sort((a, b) => b - a);
}

/** 유효성 문제 목록. 비어 있으면 유효하다 (spec.md §2 "유효한 스키마" + 생성기 추가 조건). */
function validityProblems(schema: Schema): string[] {
  const problems: string[] = [];
  const tables = new Map(schema.tables.map((t) => [t.id, t]));
  const tableNames = new Set<string>();
  for (const t of schema.tables) {
    if (tableNames.has(t.physicalName)) problems.push(`duplicate table name ${t.physicalName}`);
    tableNames.add(t.physicalName);
    const columnNames = new Set<string>();
    for (const c of t.columns) {
      if (columnNames.has(c.physicalName))
        problems.push(`duplicate column name ${t.physicalName}.${c.physicalName}`);
      columnNames.add(c.physicalName);
    }
  }
  const childUse = new Map<string, number>();
  for (const r of schema.relationships) {
    const parent = tables.get(r.parentTableId);
    const child = tables.get(r.childTableId);
    if (!parent || !child) {
      problems.push(`missing table ref ${r.id}`);
      continue;
    }
    if (r.parentColumnIds.length === 0 || r.parentColumnIds.length !== r.childColumnIds.length)
      problems.push(`column count mismatch ${r.id}`);
    const parentCols = new Map(parent.columns.map((c) => [c.id, c]));
    const childCols = new Map(child.columns.map((c) => [c.id, c]));
    r.parentColumnIds.forEach((id, i) => {
      const pc = parentCols.get(id);
      const cc = childCols.get(r.childColumnIds[i] as string);
      if (!pc) problems.push(`missing parent column ${r.id}`);
      if (!cc) problems.push(`missing child column ${r.id}`);
      if (pc && cc && pc.dataType !== cc.dataType) problems.push(`fk type mismatch ${r.id}`);
      if (pc && !pc.primaryKey) problems.push(`fk target is not a key ${r.id}`);
    });
    for (const id of r.childColumnIds) childUse.set(id, (childUse.get(id) ?? 0) + 1);
    if (r.ownedChildColumnIds !== undefined) problems.push(`not normalized owned ${r.id}`);
    if (r.identifying) {
      if (r.parentTableId === r.childTableId) problems.push(`identifying self ref ${r.id}`);
      for (const id of r.childColumnIds) {
        const cc = childCols.get(id);
        if (cc && (!cc.primaryKey || cc.nullable)) problems.push(`identifying fk not pk ${r.id}`);
      }
    }
  }
  for (const [id, uses] of childUse) if (uses > 1) problems.push(`fk column shared ${id}`);
  // 식별 관계만으로 이루어진 그래프에 고리가 없다 (plan.md P3)
  const outgoing = new Map<string, string[]>();
  for (const r of schema.relationships) {
    if (!r.identifying) continue;
    const list = outgoing.get(r.parentTableId) ?? [];
    list.push(r.childTableId);
    outgoing.set(r.parentTableId, list);
  }
  const state = new Map<string, 1 | 2>();
  for (const start of tables.keys()) {
    if (state.has(start)) continue;
    const stack: [string, number][] = [[start, 0]];
    state.set(start, 1);
    while (stack.length > 0) {
      const top = stack[stack.length - 1] as [string, number];
      const next = (outgoing.get(top[0]) ?? [])[top[1]++];
      if (next === undefined) {
        state.set(top[0], 2);
        stack.pop();
      } else if (state.get(next) === 1) {
        problems.push(`identifying cycle at ${next}`);
        return problems;
      } else if (!state.has(next)) {
        state.set(next, 1);
        stack.push([next, 0]);
      }
    }
  }
  return problems;
}

describe('xorshift32 의사 난수', () => {
  it('같은 시드는 같은 수열을, 다른 시드는 다른 수열을 만든다', () => {
    const a = createXorshift32(7);
    const b = createXorshift32(7);
    const c = createXorshift32(8);
    const sa = Array.from({ length: 5 }, () => a.next());
    const sb = Array.from({ length: 5 }, () => b.next());
    const sc = Array.from({ length: 5 }, () => c.next());
    expect(sa).toEqual(sb);
    expect(sa).not.toEqual(sc);
    for (const v of sa) expect(v >= 0 && v < 1).toBe(true);
  });

  it('시드 0도 멈춘 수열(전부 0)을 만들지 않는다', () => {
    const r = createXorshift32(0);
    const values = new Set(Array.from({ length: 10 }, () => r.next()));
    expect(values.size).toBe(10);
  });
});

describe('AC-CORE-023 벤치마크 데이터 생성기', () => {
  it('세 프로필 이름은 islands, giant, mixed이고 기본 프로필은 mixed다', () => {
    expect([...BENCHMARK_PROFILES]).toEqual(['islands', 'giant', 'mixed']);
    const small = generateBenchmarkSchema({ seed: SEED });
    expect(serializeJsonSchema(small)).toBe(load('mixed').text);
  });

  it.each(BENCHMARK_PROFILES)(
    '%s: 같은 시드로 두 번 만들면 해시가 같고, 다른 시드면 다르다',
    (profile) => {
      const first = load(profile).text;
      const second = generateBenchmarkJson({ profile, seed: SEED });
      expect(sha256(second)).toBe(sha256(first));
      expect(sha256(generateBenchmarkJson({ profile, seed: SEED + 1 }))).not.toBe(sha256(first));
    },
  );

  it.each(BENCHMARK_PROFILES)(
    '%s: 테이블 10,000개, 컬럼 100,000개(테이블당 1~60개), 관계 12,000개',
    (profile) => {
      const { schema } = load(profile);
      expect(schema.tables).toHaveLength(10_000);
      expect(schema.relationships).toHaveLength(12_000);
      const counts = schema.tables.map((t) => t.columns.length);
      expect(counts.reduce((a, b) => a + b, 0)).toBe(100_000);
      expect(Math.min(...counts)).toBeGreaterThanOrEqual(1);
      expect(Math.max(...counts)).toBeLessThanOrEqual(60);
    },
  );

  it.each(BENCHMARK_PROFILES)('%s: 모든 테이블과 컬럼에 한글 논리명이 있다', (profile) => {
    const { schema } = load(profile);
    const missing: string[] = [];
    for (const t of schema.tables) {
      if (!HANGUL.test(t.logicalName ?? '')) missing.push(t.id);
      for (const c of t.columns) if (!HANGUL.test(c.logicalName ?? '')) missing.push(c.id);
    }
    expect(missing).toEqual([]);
  });

  it.each(BENCHMARK_PROFILES)(
    '%s: 식별 관계 약 30%, 복합 FK 약 5%, 비식별 자기 참조 약 1%',
    (profile) => {
      const rels = load(profile).schema.relationships;
      const ratio = (n: number): number => n / rels.length;
      const identifying = rels.filter((r) => r.identifying).length;
      const composite = rels.filter((r) => r.childColumnIds.length >= 2).length;
      const selfRefs = rels.filter((r) => r.parentTableId === r.childTableId);
      expect(ratio(identifying)).toBeGreaterThanOrEqual(0.28);
      expect(ratio(identifying)).toBeLessThanOrEqual(0.32);
      expect(ratio(composite)).toBeGreaterThanOrEqual(0.04);
      expect(ratio(composite)).toBeLessThanOrEqual(0.06);
      expect(ratio(selfRefs.length)).toBeGreaterThanOrEqual(0.008);
      expect(ratio(selfRefs.length)).toBeLessThanOrEqual(0.012);
      expect(selfRefs.every((r) => !r.identifying)).toBe(true);
    },
  );

  it('islands: 최대 연결 묶음이 50 이하이고, 관계가 하나도 없는 고립 테이블이 있다', () => {
    const { schema } = load('islands');
    const sizes = componentSizes(schema);
    expect(sizes[0]).toBeLessThanOrEqual(50);
    const touched = new Set(schema.relationships.flatMap((r) => [r.parentTableId, r.childTableId]));
    expect(schema.tables.some((t) => !touched.has(t.id))).toBe(true);
  });

  it('giant: 연결 묶음이 정확히 1개다', () => {
    expect(componentSizes(load('giant').schema)).toEqual([10_000]);
  });

  it('mixed: 가장 큰 연결 묶음이 약 40%이고 묶음이 여러 개다', () => {
    const sizes = componentSizes(load('mixed').schema);
    expect(sizes[0]).toBeGreaterThanOrEqual(3_500);
    expect(sizes[0]).toBeLessThanOrEqual(4_500);
    expect(sizes.length).toBeGreaterThan(10);
  });

  it.each(BENCHMARK_PROFILES)('%s: 유효한 스키마다', (profile) => {
    expect(validityProblems(load(profile).schema)).toEqual([]);
  });

  it.each(BENCHMARK_PROFILES)(
    '%s: 출력은 JSON 어댑터 텍스트이고 위치가 없다 (읽고 다시 쓰면 바이트가 같다)',
    (profile) => {
      const { text, schema } = load(profile);
      expect(serializeJsonSchema(schema)).toBe(text);
      expect(schema.tables.every((t) => t.position === undefined)).toBe(true);
    },
  );
});
