// 렌더링 데이터 단위 시험용 작은 모델 (SPEC-ENGINE-001 M3).
// 테이블 셋(위치 있음 둘, 없음 하나), 관계 둘(member → orders 비식별, member 자기 참조 식별).
import type { Schema } from '../../src/model/index.js';

export const smallSchema: Schema = {
  version: 1,
  tables: [
    {
      id: 'member',
      physicalName: 'member',
      logicalName: '회원',
      position: { x: 0, y: 0 },
      columns: [
        {
          id: 'member.id',
          physicalName: 'id',
          dataType: 'BIGINT',
          nullable: false,
          primaryKey: true,
        },
        {
          id: 'member.name',
          physicalName: 'name',
          dataType: 'VARCHAR',
          nullable: false,
          primaryKey: false,
        },
      ],
    },
    {
      id: 'orders',
      physicalName: 'orders',
      color: '#ff0000',
      position: { x: 400, y: 100 },
      columns: [
        {
          id: 'orders.id',
          physicalName: 'id',
          dataType: 'BIGINT',
          nullable: false,
          primaryKey: true,
        },
        {
          id: 'orders.member_id',
          physicalName: 'member_id',
          dataType: 'BIGINT',
          nullable: true,
          primaryKey: false,
        },
      ],
    },
    { id: 'nopos', physicalName: 'nopos', columns: [] },
  ],
  relationships: [
    {
      id: 'r1',
      parentTableId: 'member',
      parentColumnIds: ['member.id'],
      childTableId: 'orders',
      childColumnIds: ['orders.member_id'],
      identifying: false,
      parentCardinality: 'one',
      childCardinality: 'zeroOrMany',
    },
    {
      id: 'self',
      parentTableId: 'member',
      parentColumnIds: ['member.id'],
      childTableId: 'member',
      childColumnIds: ['member.name'],
      identifying: true,
      parentCardinality: 'one',
      childCardinality: 'zeroOrMany',
    },
  ],
  groups: [],
  subjectAreas: [],
};
