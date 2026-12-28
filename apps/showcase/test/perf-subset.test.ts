// 관계를 보존하는 결정적 부분 집합 (SPEC-SITE-002 REQ-PERF-003, AC-PERF-003).
// 작은 손 스키마로 방문 순서 규칙을 고정하고, 실제 1만 개 스키마 세 프로필로 성질을 확인한다.
import { BENCHMARK_PROFILES, DEFAULT_SEED, generateBenchmarkSchema } from '@erd-js/bench-data';
import type { BenchmarkProfile } from '@erd-js/bench-data';
import type { Relationship, Schema, Table } from '@erd-js/core/model';
import { beforeAll, describe, expect, it } from 'vitest';
import { deriveSubset } from '../src/perf/subset';

const table = (id: string): Table => ({
  id,
  physicalName: id,
  columns: [
    { id: `${id}.id`, physicalName: 'id', dataType: 'int', nullable: false, primaryKey: true },
  ],
});

const rel = (parent: string, child: string): Relationship => ({
  id: `${parent}-${child}`,
  parentTableId: parent,
  parentColumnIds: [`${parent}.id`],
  childTableId: child,
  childColumnIds: [`${child}.id`],
  identifying: false,
  parentCardinality: 'one',
  childCardinality: 'zeroOrMany',
});

const schemaOf = (ids: string[], edges: [string, string][]): Schema => ({
  version: 1,
  tables: ids.map(table),
  relationships: edges.map(([p, c]) => rel(p, c)),
  groups: [],
  subjectAreas: [],
});

const tableIds = (schema: Schema): string[] => schema.tables.map((t) => t.id);

/** 자기 참조를 뺀 무향 그래프의 연결 묶음(테이블 ID 집합 목록) */
const components = (schema: Schema): Set<string>[] => {
  const parent = new Map(schema.tables.map((t) => [t.id, t.id]));
  const find = (id: string): string => {
    let root = id;
    while (parent.get(root) !== root) root = parent.get(root) as string;
    parent.set(id, root);
    return root;
  };
  for (const r of schema.relationships) {
    if (r.parentTableId === r.childTableId) continue;
    parent.set(find(r.parentTableId), find(r.childTableId));
  }
  const groups = new Map<string, Set<string>>();
  for (const t of schema.tables) {
    const root = find(t.id);
    if (!groups.has(root)) groups.set(root, new Set());
    groups.get(root)?.add(t.id);
  }
  return [...groups.values()];
};

describe('deriveSubset on small schemas (REQ-PERF-003)', () => {
  // 묶음 A: t0-t3-t5, t3-t1 / 묶음 B: t2-t4 / 고립: t6
  const small = schemaOf(
    ['t0', 't1', 't2', 't3', 't4', 't5', 't6'],
    [
      ['t0', 't3'],
      ['t3', 't5'],
      ['t1', 't3'],
      ['t2', 't4'],
      ['t6', 't6'],
    ],
  );

  it('visits components by lowest table index and runs BFS with ascending neighbours', () => {
    // 방문 순서: t0, t3, (t3의 이웃 오름차순) t1, t5, 그다음 묶음 t2, t4, 그다음 t6
    expect(tableIds(deriveSubset(small, 3))).toEqual(['t0', 't1', 't3']);
    expect(tableIds(deriveSubset(small, 4))).toEqual(['t0', 't1', 't3', 't5']);
    expect(tableIds(deriveSubset(small, 5))).toEqual(['t0', 't1', 't2', 't3', 't5']);
  });

  it('keeps tables in the original model order', () => {
    const subset = deriveSubset(small, 6);
    expect(tableIds(subset)).toEqual(['t0', 't1', 't2', 't3', 't4', 't5']);
  });

  it('keeps exactly the relationships whose two endpoints are kept, including self references', () => {
    expect(deriveSubset(small, 3).relationships.map((r) => r.id)).toEqual(['t0-t3', 't1-t3']);
    expect(deriveSubset(small, 7).relationships.map((r) => r.id)).toEqual([
      't0-t3',
      't3-t5',
      't1-t3',
      't2-t4',
      't6-t6',
    ]);
  });

  it('returns every table when the count reaches the table count, and nothing for zero', () => {
    expect(tableIds(deriveSubset(small, 7))).toEqual(tableIds(small));
    expect(tableIds(deriveSubset(small, 50))).toEqual(tableIds(small));
    const empty = deriveSubset(small, 0);
    expect(empty.tables).toEqual([]);
    expect(empty.relationships).toEqual([]);
  });

  it('ignores relationships that point at missing tables', () => {
    const dangling = { ...small, relationships: [...small.relationships, rel('t6', 'gone')] };
    expect(tableIds(deriveSubset(dangling, 3))).toEqual(['t0', 't1', 't3']);
  });

  it('leaves groups and subject areas empty and does not change the input', () => {
    const before = JSON.stringify(small);
    const subset = deriveSubset(
      {
        ...small,
        groups: [{ id: 'g', name: 'g' }],
        subjectAreas: [{ id: 'a', name: 'a', tableIds: ['t0'] }],
      },
      2,
    );
    expect(subset.groups).toEqual([]);
    expect(subset.subjectAreas).toEqual([]);
    expect(JSON.stringify(small)).toBe(before);
  });

  it('rejects a negative or fractional count', () => {
    expect(() => deriveSubset(small, -1)).toThrow(RangeError);
    expect(() => deriveSubset(small, 1.5)).toThrow(RangeError);
  });
});

describe('deriveSubset on the 10,000-table benchmark schemas (AC-PERF-003)', () => {
  const full = new Map<BenchmarkProfile, Schema>();

  beforeAll(() => {
    for (const profile of BENCHMARK_PROFILES)
      full.set(profile, generateBenchmarkSchema({ profile, seed: DEFAULT_SEED }));
  }, 120_000);

  for (const profile of BENCHMARK_PROFILES) {
    for (const count of [1_000, 5_000]) {
      it(`${profile} × ${count}: deterministic, exact size, induced relationships, whole components`, () => {
        const source = full.get(profile) as Schema;
        const first = deriveSubset(source, count);
        const second = deriveSubset(source, count);
        expect(second).toEqual(first);

        expect(first.tables).toHaveLength(count);

        const kept = new Set(tableIds(first));
        const induced = source.relationships.filter(
          (r) => kept.has(r.parentTableId) && kept.has(r.childTableId),
        );
        expect(first.relationships.map((r) => r.id)).toEqual(induced.map((r) => r.id));

        // 원래 스키마의 묶음은 통째로 남거나, 많아야 하나만 일부(연결된 채로) 남는다
        const partial = components(source).filter((c) => {
          const inside = [...c].filter((id) => kept.has(id)).length;
          return inside > 0 && inside < c.size;
        });
        expect(partial.length).toBeLessThanOrEqual(1);
        for (const c of partial) {
          const part = new Set([...c].filter((id) => kept.has(id)));
          const sub = { ...first, tables: first.tables.filter((t) => part.has(t.id)) };
          sub.relationships = first.relationships.filter(
            (r) => part.has(r.parentTableId) && part.has(r.childTableId),
          );
          expect(components(sub)).toHaveLength(1);
        }

        if (profile === 'giant') expect(components(first)).toHaveLength(1);
      });
    }
  }
});
