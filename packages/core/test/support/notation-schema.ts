// 표기 개정 시험 데이터 (SPEC-ENGINE-001 T-069, AC-ENG-005 (4)·(5), AC-ENG-017 (4), design.md §3.3.1·§11).
// 테이블 Q는 PK 컬럼이 모델 순서 중간에 있다(모델 순서: 주문번호(PK이면서 FK), 상품번호(FK), 순번(PK), 수량).
// 표시 순서는 [주문번호, 순번, 상품번호, 수량]이어야 한다. PK가 이미 맨 앞인 데이터에서는 표시·모델 순서의 어긋남이 드러나지 않으므로
// 모든 경로(행·글리프·기호·마우스 아래·초점·순서 드래그·도킹·계보·이름 사각형)를 이 데이터로 시험한다.
// 부모 테이블 orders(주문번호)·product(상품번호)에서 Q로 관계가 있고, PK가 없는 테이블 log와 긴 타입·UQ·NN이 든 테이블 member가 있다.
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

const table = (id: string, logical: string, x: number, y: number, columns: Column[]): Table => ({
  id,
  physicalName: id,
  logicalName: logical,
  columns,
  position: { x, y },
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

/** 테이블 Q의 모델 순서와 기대 표시 순서(컬럼 ID) */
export const Q_MODEL_ORDER = ['Q.order_no', 'Q.product_no', 'Q.seq', 'Q.qty'] as const;
export const Q_DISPLAY_ORDER = ['Q.order_no', 'Q.seq', 'Q.product_no', 'Q.qty'] as const;

export function notationSchema(): Schema {
  return columnRows({
    version: 1,
    tables: [
      table('orders', '주문', 40, 40, [
        col('orders', 'order_no', '주문번호', 'BIGINT', { primaryKey: true, nullable: false }),
        col('orders', 'ordered_at', '주문일시', 'TIMESTAMP', { nullable: false }),
      ]),
      table('product', '상품', 40, 240, [
        col('product', 'product_no', '상품번호', 'BIGINT', { primaryKey: true, nullable: false }),
        col('product', 'code', '상품코드', 'VARCHAR(20)', { nullable: false, unique: true }),
      ]),
      table('Q', '주문항목', 360, 120, [
        col('Q', 'order_no', '주문번호', 'BIGINT', { primaryKey: true, nullable: false }),
        col('Q', 'product_no', '상품번호', 'BIGINT', { nullable: false }),
        col('Q', 'seq', '순번', 'INT', { primaryKey: true, nullable: false }),
        col('Q', 'qty', '수량', 'INT'),
      ]),
      table('log', '기록', 700, 40, [
        col('log', 'message', '내용', 'TEXT'),
        col('log', 'at', '시각', 'TIMESTAMP', { nullable: false }),
      ]),
      table('member', '회원', 700, 240, [
        col('member', 'id', '회원번호', 'BIGINT', { primaryKey: true, nullable: false }),
        col('member', 'email', '이메일', 'VARCHAR(200)', { nullable: false, unique: true }),
        col('member', 'nick', '별명', 'VARCHAR(30)', { unique: true }),
        col('member', 'memo', '메모', 'TEXT'),
      ]),
    ],
    relationships: [
      rel('rel_orders_q', 'orders', 'order_no', 'Q', 'order_no', true),
      rel('rel_product_q', 'product', 'product_no', 'Q', 'product_no', false),
    ],
    groups: [],
    subjectAreas: [],
  });
}
