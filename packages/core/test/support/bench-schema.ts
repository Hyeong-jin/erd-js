// 벤치마크 데이터의 테이블 수별 묶음 (SPEC-ENGINE-001 AC-ENG-001: 1,000 / 5,000 / 10,000개).
// bench-data 생성기(mixed, 고정 시드)는 항상 1만 개를 만든다. 앞에서 n개 테이블과, 양 끝이 모두 그 안에 있는 관계만 남긴다.
// 위치는 SPEC-CORE-001 자동 배치(layoutSchema)로 채운다("위치 포함", acceptance.md 공통 조건).
// Vitest 시험과 Playwright 시험 페이지 빌드(e2e/support)가 함께 쓴다.
import { generateBenchmarkSchema } from '@erd-js/bench-data';
import { layoutSchema } from '../../src/layout/index.js';
import type { Schema, Table } from '../../src/model/index.js';

export const BENCH_TABLE_COUNTS = [1_000, 5_000, 10_000] as const;

/** mixed 프로필 앞 n개 테이블 묶음에 자동 배치 위치를 넣어 돌려준다 */
export function benchSchemaWithPositions(tableCount: number): Schema {
  const full = generateBenchmarkSchema({ profile: 'mixed' });
  const tables = full.tables.slice(0, tableCount);
  const ids = new Set(tables.map((t) => t.id));
  const relationships = full.relationships.filter(
    (r) => ids.has(r.parentTableId) && ids.has(r.childTableId),
  );
  const subset: Schema = { ...full, tables, relationships, groups: [], subjectAreas: [] };
  const { positions } = layoutSchema(subset);
  const placed: Table[] = tables.map((table, i) => ({
    ...table,
    position: { x: positions[i * 2] as number, y: positions[i * 2 + 1] as number },
  }));
  return { ...subset, tables: placed };
}
