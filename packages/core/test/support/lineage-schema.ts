// AC-ENG-018 시험 데이터 (SPEC-ENGINE-001 T-053): 부모 P → 자식 C(식별) → 손자 G(식별), P → 다른 자식 D(비식별),
// 무관한 관계 X → Y. 가까이 단계에서 한 화면에 모두 보이게 위치를 둔다.
import type { Column, Relationship, Schema, Table } from '../../src/model/types.js';

const col = (table: string, name: string, extra: Partial<Column> = {}): Column => ({
  id: `${table}.${name}`,
  physicalName: name,
  dataType: 'BIGINT',
  nullable: false,
  primaryKey: false,
  ...extra,
});

const table = (id: string, x: number, y: number, columns: Column[]): Table => ({
  id,
  physicalName: id,
  logicalName: id,
  columns,
  position: { x, y },
});

const rel = (
  id: string,
  parent: string,
  parentColumns: string[],
  child: string,
  childColumns: string[],
  identifying: boolean,
): Relationship => ({
  id,
  parentTableId: parent,
  parentColumnIds: parentColumns,
  childTableId: child,
  childColumnIds: childColumns,
  identifying,
  parentCardinality: 'one',
  childCardinality: 'zeroOrMany',
});

/** 관계 ID: PC(식별), CG(식별), PD(비식별), XY(무관) */
export function lineageSchema(): Schema {
  return {
    version: 1,
    tables: [
      table('P', 40, 40, [
        col('P', 'id', { primaryKey: true }),
        col('P', 'name', { nullable: true }),
      ]),
      table('C', 360, 40, [
        col('C', 'p_id', { primaryKey: true }),
        col('C', 'no', { primaryKey: true }),
        col('C', 'memo', { nullable: true }),
      ]),
      table('G', 680, 40, [
        col('G', 'p_id', { primaryKey: true }),
        col('G', 'c_no', { primaryKey: true }),
        col('G', 'seq', { primaryKey: true }),
      ]),
      table('D', 360, 260, [
        col('D', 'id', { primaryKey: true }),
        col('D', 'p_id', { nullable: true }),
      ]),
      table('X', 40, 420, [col('X', 'id', { primaryKey: true })]),
      table('Y', 360, 420, [col('Y', 'id', { primaryKey: true }), col('Y', 'x_id')]),
    ],
    relationships: [
      rel('PC', 'P', ['P.id'], 'C', ['C.p_id'], true),
      rel('CG', 'C', ['C.p_id', 'C.no'], 'G', ['G.p_id', 'G.c_no'], true),
      rel('PD', 'P', ['P.id'], 'D', ['D.p_id'], false),
      rel('XY', 'X', ['X.id'], 'Y', ['Y.x_id'], false),
    ],
    groups: [],
    subjectAreas: [],
    view: { names: 'logical', notation: 'ie', visibleFields: ['type', 'pk', 'nn'] },
  };
}
