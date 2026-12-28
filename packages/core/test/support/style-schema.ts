// SPEC-STYLE-001 시험 데이터: 표준 스키마 S0(acceptance.md 공통 조건, e2e/support/ui-m3-harness.ts s0()와 같은 ID)와 S0-꾸밈.
import type { Column, Schema } from '../../src/model/index.js';

const col = (
  table: string,
  name: string,
  dataType: string,
  extra: Partial<Column> = {},
): Column => ({
  id: `${table}.${name}`,
  physicalName: name,
  dataType,
  nullable: false,
  primaryKey: false,
  ...extra,
});

/** 표준 스키마 S0: member(member_id PK, email), orders(order_id PK, memo, member_id FK), r1 */
export function s0(): Schema {
  return {
    version: 1,
    tables: [
      {
        id: 'member',
        physicalName: 'member',
        logicalName: '회원',
        position: { x: 0, y: 0 },
        columns: [
          col('member', 'member_id', 'INT', { primaryKey: true }),
          col('member', 'email', 'VARCHAR', { length: 255, comment: '로그인 이메일' }),
        ],
      },
      {
        id: 'orders',
        physicalName: 'orders',
        logicalName: '주문',
        position: { x: 400, y: 0 },
        columns: [
          col('orders', 'order_id', 'INT', { primaryKey: true }),
          col('orders', 'memo', 'VARCHAR', { length: 100, nullable: true, comment: '메모' }),
          col('orders', 'member_id', 'INT'),
        ],
      },
    ],
    relationships: [
      {
        id: 'r1',
        name: '주문자',
        parentTableId: 'member',
        parentColumnIds: ['member.member_id'],
        childTableId: 'orders',
        childColumnIds: ['orders.member_id'],
        identifying: false,
        parentCardinality: 'one',
        childCardinality: 'zeroOrMany',
      },
    ],
    groups: [],
    subjectAreas: [
      { id: 'sa1', name: 'sa1', tableIds: ['member'] },
      { id: 'sa2', name: 'sa2', tableIds: [] },
    ],
  };
}

/** 스키마의 컬럼 하나(없으면 시험 실패) */
export function columnOf(schema: Schema, tableId: string, columnId: string): Column {
  const found = schema.tables.find((t) => t.id === tableId)?.columns.find((c) => c.id === columnId);
  if (found === undefined) throw new Error(`no column ${tableId}/${columnId}`);
  return found;
}

/** S0-꾸밈: orders.memo에 여섯 꾸밈 모두, member.email에 바탕 red */
export function s0Styled(): Schema {
  const s = s0();
  columnOf(s, 'orders', 'orders.memo').style = {
    bold: true,
    italic: true,
    underline: true,
    strike: true,
    color: 'blue',
    fill: 'yellow',
  };
  columnOf(s, 'member', 'member.email').style = { fill: 'red' };
  return s;
}
