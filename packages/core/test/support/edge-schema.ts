// AC-ENG-008 시험 데이터 (SPEC-ENGINE-001 T-024·T-025·T-071·T-073): 식별 관계, 비식별 관계, 복합 FK 관계, 자기 참조 관계.
// 자식 카디널리티 네 종류(zeroOrMany·oneOrMany·one·zeroOrOne)와 부모 카디널리티 두 종류(one·zeroOrOne)가 모두 든다.
// member.id에는 부모 쪽 관계 셋이 붙는다(점선 둘은 오른쪽 한 줄기, 식별 관계는 왼쪽 ㄷ자).
// T-071 줄기·통로(design.md §3.4, AC-ENG-008 Given):
//  - P(product): 같은 PK 행에서 오른쪽으로 나가는 점선 관계 셋(자식 cart 둘, wish 하나) — 시안 C2 모양, 갈림점 둘
//  - Q(q_cat): 같은 PK 행에서 오른쪽으로 나가는 식별 관계 하나와 비식별 관계 하나 — 선 모양별 줄기, 통로 8 떨어짐
//  - 좁은 틈 쌍 N(n1 → n2): 마주 보는 옆면 사이 틈 30(NARROW_GAP). n1 첫 PK 행에서 식별(자식 정확히 하나)·비식별(자식 없거나 여럿)
//    관계가 나가 문턱(IE 78, IDEF1X 55) > 30이므로 좁은 틈 규칙. n2의 x는 n1 너비에 기대므로 placeNarrowPair로 맞춘다(글자 폭이 환경마다 다름)
//  - 옆면 공간 공유 테이블 S(s_tbl, T-077): S의 왼쪽 옆면 공간에 S가 부모인 넓은 틈 마주 보기 줄기(→ s_left, 행 0, 실선)와
//    S가 더 바깥 자식인 ㄷ자 줄기(s_parent → S, S 쪽 자식 도킹 행 2, 점선)가 함께 든다. s_parent는 S보다 10 안쪽에서 시작하고
//    S보다 넓어 왼쪽으로 돈다. 통로 거리 IE 33·41, IDEF1X 26·34(design.md §3.4 "옆면 공간과 통로 배정")
//  N을 뺀 마주 보는 두 테이블 사이 틈은 80 이상이고, 그 쌍들의 문턱은 IE 74·IDEF1X 63 이하다(넓은 틈).
// 1280×800 화면에 배율 1(가까이 단계, 컬럼 글자 12px), 화면 왼쪽 위 (0, 0)으로 모두 보이게 놓는다.
// 단위 시험과 브라우저 시험 페이지(e2e/support/harness-entry.ts)가 함께 쓴다.
import type { Column, Notation, Schema } from '../../src/model/types.js';
import { columnRows } from './column-rows.js';

const col = (
  id: string,
  physicalName: string,
  logicalName: string,
  dataType: string,
  opts: { pk?: boolean; nullable?: boolean } = {},
): Column => ({
  id,
  physicalName,
  logicalName,
  dataType,
  nullable: opts.nullable ?? false,
  primaryKey: opts.pk ?? false,
});

export const edgeSchema = columnRows({
  version: 1,
  tables: [
    {
      id: 'member',
      physicalName: 'member',
      logicalName: '회원',
      position: { x: 40, y: 80 },
      columns: [
        col('member.id', 'id', '회원 번호', 'BIGINT', { pk: true }),
        col('member.name', 'name', '이름', 'VARCHAR'),
        col('member.manager_id', 'manager_id', '관리자', 'BIGINT', { nullable: true }),
      ],
    },
    {
      id: 'orders',
      physicalName: 'orders',
      logicalName: '주문',
      position: { x: 480, y: 80 },
      columns: [
        col('orders.id', 'id', '주문 번호', 'BIGINT', { pk: true }),
        col('orders.region', 'region', '지역', 'CHAR', { pk: true }),
        col('orders.member_id', 'member_id', '회원', 'BIGINT', { nullable: true }),
        col('orders.status', 'status', '상태', 'VARCHAR'),
      ],
    },
    {
      id: 'order_item',
      physicalName: 'order_item',
      logicalName: '주문 항목',
      position: { x: 900, y: 240 },
      columns: [
        col('order_item.order_id', 'order_id', '주문 번호', 'BIGINT', { pk: true }),
        col('order_item.region', 'region', '지역', 'CHAR', { pk: true }),
        col('order_item.line_no', 'line_no', '줄 번호', 'INT', { pk: true }),
        col('order_item.qty', 'qty', '수량', 'INT'),
      ],
    },
    {
      id: 'member_profile',
      physicalName: 'member_profile',
      logicalName: '회원 정보',
      position: { x: 40, y: 420 },
      columns: [
        col('member_profile.member_id', 'member_id', '회원 번호', 'BIGINT', { pk: true }),
        col('member_profile.bio', 'bio', '소개', 'TEXT', { nullable: true }),
      ],
    },
    {
      id: 'q_cat',
      physicalName: 'q_cat',
      logicalName: '분류',
      position: { x: 300, y: 300 },
      columns: [col('q_cat.id', 'id', '번호', 'INT', { pk: true })],
    },
    {
      id: 'q_item',
      physicalName: 'q_item',
      logicalName: '분류 품목',
      position: { x: 600, y: 330 },
      columns: [
        col('q_item.cat_id', 'cat_id', '분류', 'INT', { pk: true }),
        col('q_item.no', 'no', '순번', 'INT', { pk: true }),
        col('q_item.alt_cat_id', 'alt_cat_id', '대체 분류', 'INT', { nullable: true }),
      ],
    },
    {
      id: 'product',
      physicalName: 'product',
      logicalName: '상품',
      position: { x: 300, y: 560 },
      columns: [
        col('product.id', 'id', '번호', 'INT', { pk: true }),
        col('product.name', 'name', '이름', 'TEXT'),
      ],
    },
    {
      id: 'cart',
      physicalName: 'cart',
      logicalName: '장바구니',
      position: { x: 600, y: 560 },
      columns: [
        col('cart.id', 'id', '번호', 'INT', { pk: true }),
        col('cart.product_id', 'product_id', '상품', 'INT', { nullable: true }),
        col('cart.gift_product_id', 'gift_product_id', '사은품', 'INT', { nullable: true }),
        col('cart.qty', 'qty', '수량', 'INT'),
      ],
    },
    {
      id: 'wish',
      physicalName: 'wish',
      logicalName: '찜',
      position: { x: 600, y: 700 },
      columns: [
        col('wish.id', 'id', '번호', 'INT', { pk: true }),
        col('wish.product_id', 'product_id', '상품', 'INT', { nullable: true }),
      ],
    },
    {
      id: 'n1',
      physicalName: 'n1',
      logicalName: 'N1',
      position: { x: 900, y: 420 },
      columns: [col('n1.id', 'id', '번호', 'INT', { pk: true })],
    },
    {
      id: 'n2',
      physicalName: 'n2',
      logicalName: 'N2',
      // x는 n1 너비에 기대므로 시험에서 narrowPairPosition으로 옮긴다(여기 값은 추정 글자 폭 기준 근삿값)
      position: { x: 1088, y: 450 },
      columns: [
        col('n2.n1_id', 'n1_id', '번호', 'INT', { pk: true }),
        col('n2.ref_id', 'ref_id', '참조', 'INT', { nullable: true }),
      ],
    },
    {
      id: 's_left',
      physicalName: 's_left',
      logicalName: '왼쪽',
      position: { x: 740, y: 120 },
      columns: [
        col('s_left.id', 'id', '번호', 'INT', { pk: true }),
        col('s_left.s_id', 's_id', '공유', 'INT'),
      ],
    },
    {
      id: 's_tbl',
      physicalName: 's_tbl',
      logicalName: '공유',
      position: { x: 990, y: 120 },
      columns: [
        col('s_tbl.id', 'id', '번호', 'INT', { pk: true }),
        col('s_tbl.name', 'name', '이름', 'VARCHAR'),
        col('s_tbl.parent_id', 'parent_id', '상위', 'INT', { nullable: true }),
      ],
    },
    {
      id: 's_parent',
      physicalName: 's_parent',
      logicalName: '상위',
      position: { x: 1000, y: 30 },
      columns: [col('s_parent.id', 'id', '상위 테이블 번호', 'INT', { pk: true })],
    },
  ],
  relationships: [
    {
      id: 'rel_non_identifying',
      parentTableId: 'member',
      parentColumnIds: ['member.id'],
      childTableId: 'orders',
      childColumnIds: ['orders.member_id'],
      identifying: false,
      parentCardinality: 'one',
      childCardinality: 'zeroOrMany',
    },
    {
      id: 'rel_composite',
      parentTableId: 'orders',
      parentColumnIds: ['orders.id', 'orders.region'],
      childTableId: 'order_item',
      childColumnIds: ['order_item.order_id', 'order_item.region'],
      identifying: true,
      parentCardinality: 'one',
      childCardinality: 'oneOrMany',
    },
    {
      id: 'rel_identifying',
      parentTableId: 'member',
      parentColumnIds: ['member.id'],
      childTableId: 'member_profile',
      childColumnIds: ['member_profile.member_id'],
      identifying: true,
      parentCardinality: 'one',
      childCardinality: 'one',
    },
    {
      id: 'rel_self',
      parentTableId: 'member',
      parentColumnIds: ['member.id'],
      childTableId: 'member',
      childColumnIds: ['member.manager_id'],
      identifying: false,
      parentCardinality: 'zeroOrOne',
      childCardinality: 'zeroOrOne',
    },
    // P: 같은 PK 행에서 같은 쪽으로 나가는 점선 관계 셋(자식 테이블 둘) — 한 줄기, 갈림점 둘(시안 C2)
    {
      id: 'rel_p_cart',
      parentTableId: 'product',
      parentColumnIds: ['product.id'],
      childTableId: 'cart',
      childColumnIds: ['cart.product_id'],
      identifying: false,
      parentCardinality: 'one',
      childCardinality: 'zeroOrMany',
    },
    {
      id: 'rel_p_cart_gift',
      parentTableId: 'product',
      parentColumnIds: ['product.id'],
      childTableId: 'cart',
      childColumnIds: ['cart.gift_product_id'],
      identifying: false,
      parentCardinality: 'zeroOrOne',
      childCardinality: 'zeroOrMany',
    },
    {
      id: 'rel_p_wish',
      parentTableId: 'product',
      parentColumnIds: ['product.id'],
      childTableId: 'wish',
      childColumnIds: ['wish.product_id'],
      identifying: false,
      parentCardinality: 'one',
      childCardinality: 'zeroOrMany',
    },
    // Q: 같은 PK 행에서 같은 쪽으로 나가는 식별 관계 하나와 비식별 관계 하나 — 선 모양별 줄기
    {
      id: 'rel_q_ident',
      parentTableId: 'q_cat',
      parentColumnIds: ['q_cat.id'],
      childTableId: 'q_item',
      childColumnIds: ['q_item.cat_id'],
      identifying: true,
      parentCardinality: 'one',
      childCardinality: 'oneOrMany',
    },
    {
      id: 'rel_q_non',
      parentTableId: 'q_cat',
      parentColumnIds: ['q_cat.id'],
      childTableId: 'q_item',
      childColumnIds: ['q_item.alt_cat_id'],
      identifying: false,
      parentCardinality: 'zeroOrOne',
      childCardinality: 'zeroOrOne',
    },
    // 좁은 틈 쌍 N: n1 첫 PK 행(표시 행 0)에서 n2로 가는 식별(자식 정확히 하나)·비식별(자식 없거나 여럿) 관계 — 문턱 IE 78·IDEF1X 55 > 틈 30
    {
      id: 'rel_n_ident',
      parentTableId: 'n1',
      parentColumnIds: ['n1.id'],
      childTableId: 'n2',
      childColumnIds: ['n2.n1_id'],
      identifying: true,
      parentCardinality: 'one',
      childCardinality: 'one',
    },
    {
      id: 'rel_n_non',
      parentTableId: 'n1',
      parentColumnIds: ['n1.id'],
      childTableId: 'n2',
      childColumnIds: ['n2.ref_id'],
      identifying: false,
      parentCardinality: 'one',
      childCardinality: 'zeroOrMany',
    },
    // 옆면 공간 공유 테이블 S: 왼쪽 옆면 공간에 S가 부모인 마주 보기 줄기와 S가 더 바깥 자식인 ㄷ자 줄기(T-077)
    {
      id: 'rel_s_left',
      parentTableId: 's_tbl',
      parentColumnIds: ['s_tbl.id'],
      childTableId: 's_left',
      childColumnIds: ['s_left.s_id'],
      identifying: true,
      parentCardinality: 'one',
      childCardinality: 'one',
    },
    {
      id: 'rel_s_loop',
      parentTableId: 's_parent',
      parentColumnIds: ['s_parent.id'],
      childTableId: 's_tbl',
      childColumnIds: ['s_tbl.parent_id'],
      identifying: false,
      parentCardinality: 'zeroOrOne',
      childCardinality: 'zeroOrMany',
    },
  ],
  groups: [],
  subjectAreas: [],
});

/** 옆면 공간 공유 테이블 S(AC-ENG-008 Given, T-077) */
export const SHARED_SPACE = {
  table: 's_tbl',
  facing: 'rel_s_left',
  loop: 'rel_s_loop',
} as const;

/** 좁은 틈 쌍 N의 마주 보는 옆면 사이 틈(월드 px, AC-ENG-008 Given) */
export const NARROW_GAP = 30;
/** 좁은 틈 쌍 N의 부모(왼쪽)·자식(오른쪽) 테이블 */
export const NARROW_PAIR = { left: 'n1', right: 'n2' } as const;

/**
 * n2의 x를 n1 오른쪽 끝 + NARROW_GAP으로 둔 위치. 테이블 너비는 글자 폭(환경)에 기대므로 렌더링 데이터의 n1 사각형으로 정한다.
 * 단위 시험은 렌더링 데이터 이동(moveTable), 브라우저 시험은 CORE 명령(updateTable)으로 옮긴다
 */
export function narrowPairPosition(n1: { x: number; w: number }): { x: number; y: number } {
  const n2 = edgeSchema.tables.find((t) => t.id === NARROW_PAIR.right);
  return { x: n1.x + n1.w + NARROW_GAP, y: n2?.position?.y ?? 0 };
}

/** 표기법을 정한 AC-ENG-008 데이터 */
export function edgeSchemaWithNotation(notation: Notation): Schema {
  return {
    ...edgeSchema,
    view: {
      names: 'logical',
      notation,
      visibleFields: ['type', 'pk', 'nn'],
      relationshipSides: false,
    },
  };
}
