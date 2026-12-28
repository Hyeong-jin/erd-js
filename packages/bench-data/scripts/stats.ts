// 생성 데이터의 요약 통계를 출력한다 (보고서용, 확인용).
// 사용: pnpm --filter @erd-js/bench-data stats
import { BENCHMARK_PROFILES, DEFAULT_SEED, generateBenchmarkSchema } from '../src/index.js';

for (const profile of BENCHMARK_PROFILES) {
  const schema = generateBenchmarkSchema({ profile, seed: DEFAULT_SEED });
  const index = new Map(schema.tables.map((t, i) => [t.id, i]));
  const parent = schema.tables.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i] as number] as number;
    return i;
  };
  for (const r of schema.relationships) {
    const a = find(index.get(r.parentTableId) as number);
    const b = find(index.get(r.childTableId) as number);
    if (a !== b) parent[a] = b;
  }
  const sizes = new Map<number, number>();
  schema.tables.forEach((_, i) => sizes.set(find(i), (sizes.get(find(i)) ?? 0) + 1));
  const sorted = [...sizes.values()].sort((a, b) => b - a);
  const rels = schema.relationships;
  const counts = schema.tables.map((t) => t.columns.length);
  const touched = new Set(rels.flatMap((r) => [r.parentTableId, r.childTableId]));
  console.log(
    JSON.stringify({
      profile,
      tables: schema.tables.length,
      columns: counts.reduce((a, b) => a + b, 0),
      columnsMin: Math.min(...counts),
      columnsMax: Math.max(...counts),
      relationships: rels.length,
      identifying: rels.filter((r) => r.identifying).length,
      compositeFk: rels.filter((r) => r.childColumnIds.length >= 2).length,
      selfReferences: rels.filter((r) => r.parentTableId === r.childTableId).length,
      components: sorted.length,
      largestComponents: sorted.slice(0, 5),
      singletonComponents: sorted.filter((s) => s === 1).length,
      tablesWithoutRelationships: schema.tables.filter((t) => !touched.has(t.id)).length,
    }),
  );
}
