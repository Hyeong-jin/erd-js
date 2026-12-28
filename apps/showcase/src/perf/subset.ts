// 관계를 보존하는 결정적 부분 집합 (SPEC-SITE-002 REQ-PERF-003, plan.md §D.2, 결정 D5).
// 순수 함수다: @erd-js/core/model에서는 타입만 가져온다(bench-data를 import하지 않는다).
import type { Schema } from '@erd-js/core/model';

// @MX:ANCHOR: [AUTO] 프리셋의 정의 — 1,000·5,000개 프리셋이 무엇을 뜻하는지를 이 함수의 방문 규칙이 정한다.
// @MX:REASON: dataset.ts, perf-subset·perf-dataset 시험, (생기면) 준비 워커가 함께 부른다. 방문 순서를 바꾸면 모든 프리셋의 테이블과 측정값이 바뀐다.
/**
 * 관계 그래프(무향, 자기 참조는 간선 아님)를 너비 우선으로 방문해 처음 방문한 `count`개 테이블을 남긴다.
 * - 연결 묶음은 묶음 안 가장 작은 테이블 인덱스의 오름차순으로 방문하고, 그 테이블에서 시작한다.
 * - 이웃은 테이블 인덱스 오름차순으로 방문한다.
 * - 남은 테이블은 원래 모델 순서를 지키고, 관계는 부모·자식이 모두 남은 것만 둔다.
 * - 그룹·주제 영역은 비운다(bench-data는 만들지 않는다).
 * 그래서 원래 묶음은 통째로 남거나, 많아야 하나만 연결된 앞부분으로 남는다.
 */
export function deriveSubset(schema: Schema, count: number): Schema {
  if (!Number.isInteger(count) || count < 0)
    throw new RangeError(`table count must be a non-negative integer: ${count}`);

  const { tables, relationships } = schema;
  const indexOf = new Map(tables.map((table, i) => [table.id, i]));
  const neighbours: number[][] = tables.map(() => []);
  for (const rel of relationships) {
    const parent = indexOf.get(rel.parentTableId);
    const child = indexOf.get(rel.childTableId);
    if (parent === undefined || child === undefined || parent === child) continue;
    neighbours[parent]?.push(child);
    neighbours[child]?.push(parent);
  }
  for (const list of neighbours) list.sort((a, b) => a - b);

  const limit = Math.min(count, tables.length);
  const kept = new Uint8Array(tables.length);
  let taken = 0;
  // 방문 표시와 선택은 같다: 큐에 넣는 순서가 곧 방문 순서다
  const take = (i: number): void => {
    kept[i] = 1;
    taken += 1;
  };
  for (let start = 0; start < tables.length && taken < limit; start++) {
    if (kept[start]) continue;
    take(start);
    const queue = [start];
    for (let head = 0; head < queue.length && taken < limit; head++) {
      for (const next of neighbours[queue[head] as number] as number[]) {
        if (kept[next]) continue;
        take(next);
        queue.push(next);
        if (taken === limit) break;
      }
    }
  }

  const keptTables = tables.filter((_, i) => kept[i] === 1);
  const keptIds = new Set(keptTables.map((table) => table.id));
  return {
    ...schema,
    tables: keptTables,
    relationships: relationships.filter(
      (rel) => keptIds.has(rel.parentTableId) && keptIds.has(rel.childTableId),
    ),
    groups: [],
    subjectAreas: [],
  };
}
