// AC-ENG-015 시험 데이터 (SPEC-ENGINE-001 T-042~T-045).
// 화면 순서(위 → 아래, 같은 높이면 왼쪽 → 오른쪽)로 T1(0, 0), T2(400, 0), T3(0, 300).
// T1의 컬럼은 c1(PK), c2, c3(T3을 참조하는 FK)이고, 모델 순서의 관계는 r1(T1이 부모 → T2), r2(T3 → T1이 자식)다.
// AC-ENG-014 시험(관계 만들기 드래그)은 같은 모양에 테이블 이름만 A·B·C로 바꾼 connectSchema를 쓴다.
// 단위 시험과 브라우저 시험 페이지(e2e/support/harness-entry.ts)가 함께 쓴다.
import type { Schema } from '../../src/model/types.js';
import { columnRows } from './column-rows.js';

export function keyboardSchema(): Schema {
  return {
    version: 1,
    tables: [
      {
        id: 'T1',
        physicalName: 't1',
        logicalName: '주문',
        position: { x: 0, y: 0 },
        columns: [
          { id: 'c1', physicalName: 'id', dataType: 'BIGINT', nullable: false, primaryKey: true },
          {
            id: 'c2',
            physicalName: 'memo',
            dataType: 'VARCHAR(40)',
            nullable: true,
            primaryKey: false,
          },
          {
            id: 'c3',
            physicalName: 't3_id',
            dataType: 'BIGINT',
            nullable: true,
            primaryKey: false,
          },
        ],
      },
      {
        id: 'T2',
        physicalName: 't2',
        logicalName: '배송',
        position: { x: 400, y: 0 },
        columns: [
          {
            id: 'T2.id',
            physicalName: 'id',
            dataType: 'BIGINT',
            nullable: false,
            primaryKey: true,
          },
          {
            id: 'T2.t1_id',
            physicalName: 't1_id',
            dataType: 'BIGINT',
            nullable: true,
            primaryKey: false,
          },
        ],
      },
      {
        id: 'T3',
        physicalName: 't3',
        logicalName: '고객',
        position: { x: 0, y: 300 },
        columns: [
          {
            id: 'T3.id',
            physicalName: 'id',
            dataType: 'BIGINT',
            nullable: false,
            primaryKey: true,
          },
        ],
      },
    ],
    relationships: [
      {
        id: 'r1',
        parentTableId: 'T1',
        parentColumnIds: ['c1'],
        childTableId: 'T2',
        childColumnIds: ['T2.t1_id'],
        ownedChildColumnIds: ['T2.t1_id'],
        identifying: false,
        parentCardinality: 'zeroOrOne',
        childCardinality: 'zeroOrMany',
      },
      {
        id: 'r2',
        parentTableId: 'T3',
        parentColumnIds: ['T3.id'],
        childTableId: 'T1',
        childColumnIds: ['c3'],
        ownedChildColumnIds: ['c3'],
        identifying: false,
        parentCardinality: 'zeroOrOne',
        childCardinality: 'zeroOrMany',
      },
    ],
    groups: [],
    subjectAreas: [],
  };
}

/**
 * AC-ENG-014 데이터: 테이블 A, B, C와 식별 관계 A → B. A(0, 0), B(400, 0), C(0, 300).
 * A의 PK 행에서 C의 컬럼으로 끌면 A → C 관계와 C의 FK 컬럼이 생긴다. B → A를 식별로 만들면 식별 고리라 거부된다.
 */
export function connectSchema(): Schema {
  return columnRows({
    version: 1,
    tables: [
      {
        id: 'A',
        physicalName: 'a',
        logicalName: '회사',
        position: { x: 0, y: 0 },
        columns: [
          {
            id: 'A.a_id',
            physicalName: 'a_id',
            dataType: 'BIGINT',
            nullable: false,
            primaryKey: true,
          },
          {
            id: 'A.name',
            physicalName: 'name',
            dataType: 'VARCHAR(40)',
            nullable: true,
            primaryKey: false,
          },
        ],
      },
      {
        id: 'B',
        physicalName: 'b',
        logicalName: '부서',
        position: { x: 400, y: 0 },
        columns: [
          {
            id: 'B.a_id',
            physicalName: 'a_id',
            dataType: 'BIGINT',
            nullable: false,
            primaryKey: true,
          },
          { id: 'B.no', physicalName: 'no', dataType: 'INT', nullable: false, primaryKey: true },
        ],
      },
      {
        id: 'C',
        physicalName: 'c',
        logicalName: '사원',
        position: { x: 0, y: 300 },
        columns: [
          { id: 'C.id', physicalName: 'id', dataType: 'BIGINT', nullable: false, primaryKey: true },
          {
            id: 'C.name',
            physicalName: 'name',
            dataType: 'VARCHAR(40)',
            nullable: true,
            primaryKey: false,
          },
        ],
      },
    ],
    relationships: [
      {
        id: 'A(A.a_id)-B(B.a_id)',
        parentTableId: 'A',
        parentColumnIds: ['A.a_id'],
        childTableId: 'B',
        childColumnIds: ['B.a_id'],
        ownedChildColumnIds: ['B.a_id'],
        identifying: true,
        parentCardinality: 'one',
        childCardinality: 'zeroOrMany',
      },
    ],
    groups: [],
    subjectAreas: [],
  });
}
