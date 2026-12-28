// 배치 시험용 작은 스키마 만들기. 배치는 테이블 크기와 관계 끝점만 보므로 컬럼은 크기를 정하는 데만 쓴다.
import type { Column, Relationship, Schema, Table } from '../../src/model/index.js';

/** [테이블 ID, 컬럼 수] */
export type TableSpec = readonly [string, number];
/** [부모 테이블 ID, 자식 테이블 ID] */
export type EdgeSpec = readonly [string, string];

function column(tableId: string, i: number): Column {
  return {
    id: `${tableId}.c${i}`,
    physicalName: `c${i}`,
    dataType: 'BIGINT',
    nullable: i > 0,
    primaryKey: i === 0,
  };
}

/** 관계마다 부모의 첫 컬럼(PK)을 자식의 새 컬럼이 가리키는 비식별 관계를 만든다. 참조가 모두 실제로 있다. */
export function makeSchema(tables: readonly TableSpec[], edges: readonly EdgeSpec[] = []): Schema {
  const built = new Map<string, Table>(
    tables.map(([id, count]) => [
      id,
      {
        id,
        physicalName: id,
        columns: Array.from({ length: Math.max(1, count) }, (_, i) => column(id, i)),
      },
    ]),
  );
  const relationships: Relationship[] = edges.map(([parent, child], e) => {
    const childTable = built.get(child);
    if (!childTable || !built.has(parent))
      throw new Error(`unknown table in edge ${parent}-${child}`);
    const fk: Column = {
      id: `${child}.fk${e}`,
      physicalName: `fk${e}`,
      dataType: 'BIGINT',
      nullable: true,
      primaryKey: false,
    };
    childTable.columns.push(fk);
    return {
      id: `r${e}`,
      parentTableId: parent,
      parentColumnIds: [`${parent}.c0`],
      childTableId: child,
      childColumnIds: [fk.id],
      identifying: false,
      parentCardinality: 'zeroOrOne',
      childCardinality: 'zeroOrMany',
    };
  });
  return {
    version: 1,
    tables: [...built.values()],
    relationships,
    groups: [],
    subjectAreas: [],
  };
}

/** t0 → t1 → … → t(n-1) 사슬 */
export function chainSchema(n: number, prefix = 't'): Schema {
  const tables = Array.from({ length: n }, (_, i): TableSpec => [`${prefix}${i}`, 2]);
  const edges = Array.from({ length: Math.max(0, n - 1) }, (_, i): EdgeSpec => [
    `${prefix}${i}`,
    `${prefix}${i + 1}`,
  ]);
  return makeSchema(tables, edges);
}

/** 읽을 때마다 `step`씩 늘어나는 가짜 시계. 읽은 횟수를 센다. */
export function steppingClock(step = 1): { now: () => number; reads: () => number } {
  let reads = 0;
  return {
    now: () => {
      reads++;
      return reads * step;
    },
    reads: () => reads,
  };
}
