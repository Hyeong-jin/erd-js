// SPEC-EDIT-001 그룹 스키마 G0 (acceptance.md 공통 조건). 단위 시험과 브라우저 시험 페이지(e2e/support/ui-m3-harness.ts)가 함께 쓴다.
// 테이블 member (0, 0), orders (400, 0), order_item (400, 320), product (800, 320), coupon (0, 320).
// 그룹 g1 "주문 처리" = {orders, order_item}, g2 "상품" = {product}. 관계 r1~r4(앞쪽이 부모).
// 그룹 상자 사각형은 박아 두지 않는다 — 시험은 렌더링 데이터에서 읽는다(groupRect).
import type { Column, Relationship, Schema, Table } from '../../src/model/types.js';
import { columnRows } from './column-rows.js';

const col = (table: string, name: string, primaryKey = false): Column => ({
  id: `${table}.${name}`,
  physicalName: name,
  dataType: primaryKey ? 'BIGINT' : 'VARCHAR(40)',
  nullable: !primaryKey,
  primaryKey,
});

const table = (
  id: string,
  x: number,
  y: number,
  columns: readonly [string, ...string[]],
  groupId?: string,
): Table => ({
  id,
  physicalName: id,
  position: { x, y },
  ...(groupId ? { groupId } : {}),
  columns: columns.map((name, i) => col(id, name, i === 0)),
});

const rel = (
  id: string,
  parent: string,
  child: string,
  childColumn: string,
  identifying: boolean,
): Relationship => ({
  id,
  parentTableId: parent,
  parentColumnIds: [`${parent}.id`],
  childTableId: child,
  childColumnIds: [`${child}.${childColumn}`],
  identifying,
  parentCardinality: 'one',
  childCardinality: 'zeroOrMany',
});

/** G0 */
export function groupSchema(): Schema {
  return columnRows({
    version: 1,
    tables: [
      table('member', 0, 0, ['id', 'name']),
      table('orders', 400, 0, ['id', 'member_id'], 'g1'),
      table('order_item', 400, 320, ['order_id', 'product_id', 'member_id', 'quantity'], 'g1'),
      table('product', 800, 320, ['id', 'name'], 'g2'),
      table('coupon', 0, 320, ['id', 'code']),
    ],
    relationships: [
      rel('r1', 'member', 'orders', 'member_id', false),
      // r2의 부모 컬럼은 orders.id, 자식 컬럼은 order_item.order_id(식별)
      rel('r2', 'orders', 'order_item', 'order_id', true),
      rel('r3', 'product', 'order_item', 'product_id', false),
      rel('r4', 'member', 'order_item', 'member_id', false),
    ],
    groups: [
      { id: 'g1', name: '주문 처리' },
      { id: 'g2', name: '상품' },
    ],
    subjectAreas: [],
  });
}
