// AC-ENG-017 시험 데이터 (SPEC-ENGINE-001 T-052): 주제 영역 하나(테이블 3개: 회원·주문·주문항목)와 그 밖의 테이블 둘(상품·배송),
// 컬럼 60개에 이름 200자 컬럼이 든 테이블 W. 영역 안 관계 2개, 영역 밖으로 걸친 관계 2개.
// 컬럼에 논리명·물리명·타입·키·NULL·기본값·주석이 모두 있어 다섯 항목의 보이기·숨기기가 화면에 드러난다.
// 스크린숏은 영역 테이블이 있는 왼쪽 위(0, 0 근처)를 가까이 단계로 찍는다. 테이블 사이를 넉넉히 띄워 "둘 다" 보기로 넓어져도
// 겹치지 않는다. W는 화면 밖(오른쪽 멀리)에 두고 크기만 읽는다.
import type { Column, Relationship, Schema, Table } from '../../src/model/types.js';
import { columnRows } from './column-rows.js';

const col = (
  table: string,
  name: string,
  logical: string,
  dataType: string,
  extra: Partial<Column> = {},
): Column => ({
  id: `${table}.${name}`,
  physicalName: name,
  logicalName: logical,
  dataType,
  nullable: true,
  primaryKey: false,
  ...extra,
});

const table = (
  id: string,
  logical: string,
  x: number,
  y: number,
  columns: Column[],
  extra: Partial<Table> = {},
): Table => ({
  id,
  physicalName: id,
  logicalName: logical,
  columns,
  position: { x, y },
  ...extra,
});

const rel = (
  id: string,
  parent: string,
  parentColumn: string,
  child: string,
  childColumn: string,
  identifying: boolean,
): Relationship => ({
  id,
  parentTableId: parent,
  parentColumnIds: [`${parent}.${parentColumn}`],
  childTableId: child,
  childColumnIds: [`${child}.${childColumn}`],
  identifying,
  parentCardinality: 'one',
  childCardinality: identifying ? 'oneOrMany' : 'zeroOrMany',
});

/** 테이블 W의 컬럼 수와 긴 컬럼 이름(200자) */
export const WIDE_COLUMNS = 60;
/** 머리색이 밝은 테마 선택 선 색과 같은 테이블의 색(AC-ENG-017 (6)) */
export const SELECTION_COLOR_TABLE_COLOR = '#DD6A2E';
export const SELECTION_COLOR_TABLE = 'coupon';
export const WIDE_NAME = '아주긴이름'.repeat(40);
export const AREA_TABLES = ['member', 'orders', 'order_item'] as const;
export const AREA_RELATIONSHIPS = ['rel_member_orders', 'rel_orders_item'] as const;

export function viewSchema(): Schema {
  const wide: Column[] = Array.from({ length: WIDE_COLUMNS }, (_, i) =>
    i === 5
      ? col('W', 'very_long_name', WIDE_NAME, 'VARCHAR(200)')
      : col('W', `c${i}`, `컬럼${i}`, 'INT', { primaryKey: i === 0, nullable: i !== 0 }),
  );
  return columnRows({
    version: 1,
    tables: [
      table('member', '회원', 40, 40, [
        col('member', 'id', '회원번호', 'BIGINT', {
          primaryKey: true,
          nullable: false,
          comment: '대리 키',
        }),
        // 긴 타입 + UQ + NN이 함께 든 컬럼(AC-ENG-017 Given, 칸 겹침 없음 판정 (4), T-073)
        col('member', 'email', '이메일', 'VARCHAR(120)', { nullable: false, unique: true }),
        col('member', 'joined_at', '가입일시', 'TIMESTAMP', {
          defaultValue: 'CURRENT_TIMESTAMP',
        }),
      ]),
      table('orders', '주문', 560, 40, [
        col('orders', 'id', '주문번호', 'BIGINT', { primaryKey: true, nullable: false }),
        col('orders', 'member_id', '회원번호', 'BIGINT', { nullable: false }),
        col('orders', 'status', '상태', 'CHAR(1)', { defaultValue: "'N'", comment: 'N 새 주문' }),
        col('orders', 'ordered_at', '주문일시', 'TIMESTAMP'),
      ]),
      table('order_item', '주문항목', 560, 320, [
        col('order_item', 'order_id', '주문번호', 'BIGINT', { primaryKey: true, nullable: false }),
        col('order_item', 'seq', '순번', 'INT', { primaryKey: true, nullable: false }),
        col('order_item', 'product_id', '상품번호', 'BIGINT'),
        col('order_item', 'qty', '수량', 'INT', { defaultValue: '1' }),
      ]),
      table(
        'product',
        '상품',
        40,
        320,
        [
          col('product', 'id', '상품번호', 'BIGINT', { primaryKey: true, nullable: false }),
          col('product', 'name', '상품명', 'VARCHAR(80)', { nullable: false }),
          col('product', 'price', '가격', 'DECIMAL(12,2)', { defaultValue: '0' }),
        ],
        { color: '#6B5CA5' },
      ),
      table('delivery', '배송', 40, 560, [
        col('delivery', 'id', '배송번호', 'BIGINT', { primaryKey: true, nullable: false }),
        col('delivery', 'order_id', '주문번호', 'BIGINT', { nullable: false }),
        col('delivery', 'address', '주소', 'VARCHAR(200)', { comment: '도로명 주소' }),
      ]),
      // 머리색이 밝은 테마 선택 선 색(#DD6A2E)과 같은 테이블(AC-ENG-017 Given (6), T-079): 테두리 굵기 1 대 2로 선택과 갈린다
      table(
        'coupon',
        '쿠폰',
        1040,
        560,
        [
          col('coupon', 'id', '쿠폰번호', 'BIGINT', { primaryKey: true, nullable: false }),
          col('coupon', 'rate', '할인율', 'INT'),
        ],
        { color: SELECTION_COLOR_TABLE_COLOR },
      ),
      table('W', '넓은 테이블', 6_000, 0, wide),
    ],
    relationships: [
      rel('rel_member_orders', 'member', 'id', 'orders', 'member_id', false),
      rel('rel_orders_item', 'orders', 'id', 'order_item', 'order_id', true),
      rel('rel_product_item', 'product', 'id', 'order_item', 'product_id', false),
      rel('rel_orders_delivery', 'orders', 'id', 'delivery', 'order_id', false),
    ],
    groups: [],
    subjectAreas: [{ id: 'sa_order', name: '주문 영역', tableIds: [...AREA_TABLES] }],
    view: {
      names: 'logical',
      notation: 'ie',
      visibleFields: ['type', 'pk', 'nn', 'default', 'comment'],
    },
  });
}
