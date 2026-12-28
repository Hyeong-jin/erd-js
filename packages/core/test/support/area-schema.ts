// SPEC-AREA-001 시험 데이터 A0와 변형(acceptance.md 머리말).
// - A0: 테이블 member(0,0)·orders(300,0)·order_item(600,0)·product(900,0)·coupon(300,300),
//   관계 r1 member→orders, r2 orders→order_item, r3 product→order_item, r4 coupon→orders(모두 부모→자식),
//   주제 영역 a1 "주문" {orders, order_item}(탭 자리 orders(40,40)·order_item(40,260)), a2 "회원" {member}(탭 자리 없음).
// - A0+: 바탕 자리 없는 t9(a1 소속, 탭 자리 없음). A0s: 자기 참조 r5 coupon→coupon. A0p: r6 product→order_item(r3과 같은 짝).
//   A0g: 그룹 g1 {orders, member}, g2 {product}. A0w(M6 AC-AREA-024): a1 소속 w0~w29(바깥 관계 product→wN), 접힌 그룹 g1 {w0, w1}.
// - A0′: A0에서 두 영역의 positions를 지운 것. A0_PRIME_ERD_BASE는 이 SPEC 코드가 들어가기 전 빌드(1dc65a2)로 A0′을 쓴 글이다.
// 실행 취소 단계는 `change` 알림 중 cause 'command'의 수(commandSteps)로만 잰다. 실행 취소 왕복으로 재지 않는다.
// 이 파일은 Node가 타입만 지우고 바로 읽을 수 있어야 하므로 런타임 import를 두지 않는다.
import type { ChangeEvent } from '../../src/model/commands/types.js';
import type { Column, Relationship, Schema, SubjectArea, Table } from '../../src/model/types.js';

const col = (table: string, name: string, pk = false): Column => ({
  id: `${table}.${name}`,
  physicalName: name,
  dataType: 'BIGINT',
  nullable: !pk,
  primaryKey: pk,
});

const tbl = (id: string, columns: Column[], x?: number, y?: number): Table => ({
  id,
  physicalName: id,
  columns,
  ...(x === undefined || y === undefined ? {} : { position: { x, y } }),
});

const link = (id: string, parent: string, child: string, fk: string): Relationship => ({
  id,
  parentTableId: parent,
  parentColumnIds: [`${parent}.${parent}_id`],
  childTableId: child,
  childColumnIds: [`${child}.${fk}`],
  identifying: false,
  parentCardinality: 'one',
  childCardinality: 'zeroOrMany',
});

function tables(): Table[] {
  return [
    tbl('member', [col('member', 'member_id', true)], 0, 0),
    tbl(
      'orders',
      [col('orders', 'orders_id', true), col('orders', 'member_id'), col('orders', 'coupon_id')],
      300,
      0,
    ),
    tbl(
      'order_item',
      [
        col('order_item', 'order_item_id', true),
        col('order_item', 'orders_id'),
        col('order_item', 'product_id'),
      ],
      600,
      0,
    ),
    tbl('product', [col('product', 'product_id', true)], 900, 0),
    tbl('coupon', [col('coupon', 'coupon_id', true)], 300, 300),
  ];
}

function relationships(): Relationship[] {
  return [
    link('r1', 'member', 'orders', 'member_id'),
    link('r2', 'orders', 'order_item', 'orders_id'),
    link('r3', 'product', 'order_item', 'product_id'),
    link('r4', 'coupon', 'orders', 'coupon_id'),
  ];
}

function areas(withPositions: boolean): SubjectArea[] {
  const a1: SubjectArea = { id: 'a1', name: '주문', tableIds: ['orders', 'order_item'] };
  if (withPositions) a1.positions = { orders: { x: 40, y: 40 }, order_item: { x: 40, y: 260 } };
  return [a1, { id: 'a2', name: '회원', tableIds: ['member'] }];
}

/** A0(매번 새 객체) */
export function a0(): Schema {
  return {
    version: 1,
    tables: tables(),
    relationships: relationships(),
    groups: [],
    subjectAreas: areas(true),
  };
}

/** A0′: A0에서 두 영역의 positions를 지운 것 */
export function a0Prime(): Schema {
  return { ...a0(), subjectAreas: areas(false) };
}

/** A0+: 바탕 자리 없는 t9를 더하고 a1 소속으로(탭 자리 없음) */
export function a0Plus(): Schema {
  const s = a0();
  s.tables.push(tbl('t9', [col('t9', 't9_id', true)]));
  (s.subjectAreas[0] as SubjectArea).tableIds.push('t9');
  return s;
}

/** A0s: 자기 참조 r5 coupon→coupon */
export function a0Self(): Schema {
  const s = a0();
  (s.tables[4] as Table).columns.push(col('coupon', 'parent_coupon_id'));
  s.relationships.push(link('r5', 'coupon', 'coupon', 'parent_coupon_id'));
  return s;
}

/** A0p: r6 product→order_item(r3과 같은 짝) */
export function a0Pair(): Schema {
  const s = a0();
  (s.tables[2] as Table).columns.push(col('order_item', 'gift_product_id'));
  s.relationships.push(link('r6', 'product', 'order_item', 'gift_product_id'));
  return s;
}

/**
 * SPEC-AREA-001 M6 AC-AREA-024 가장 무거운 프레임의 모델: A0 + 바깥 관계(product→wN)가 있는 a1 소속 테이블 w0~w29,
 * 그 가운데 w0·w1을 담은 접힌 그룹 g1(SPEC-EDIT-001 접기). 탭 a1·키보드 관계 초점은 시험이 켠다
 */
export function a0Worst(): Schema {
  const s = a0();
  s.groups.push({ id: 'g1', name: 'g1', collapsed: true });
  const a1 = s.subjectAreas[0] as SubjectArea;
  for (let i = 0; i < 30; i++) {
    const id = `w${i}`;
    const t = tbl(
      id,
      [col(id, `${id}_id`, true), col(id, 'product_id')],
      (i % 10) * 125,
      420 + Math.floor(i / 10) * 120,
    );
    if (i < 2) t.groupId = 'g1';
    s.tables.push(t);
    s.relationships.push(link(`rw${i}`, 'product', id, 'product_id'));
    a1.tableIds.push(id);
  }
  return s;
}

/** A0g: 그룹 g1 {orders, member}, g2 {product} */
export function a0Groups(): Schema {
  const s = a0();
  s.groups.push({ id: 'g1', name: 'g1' }, { id: 'g2', name: 'g2' });
  for (const t of s.tables) {
    if (t.id === 'orders' || t.id === 'member') t.groupId = 'g1';
    else if (t.id === 'product') t.groupId = 'g2';
  }
  return s;
}

/** A0′을 이 SPEC 코드가 들어가기 전 빌드(1dc65a2)로 `.erd`에 쓴 글(AC-AREA-002 (2)) */
export const A0_PRIME_ERD_BASE = [
  'erd 1',
  'table member {',
  '  member_id BIGINT [pk]',
  '}',
  'table orders {',
  '  orders_id BIGINT [pk]',
  '  member_id BIGINT',
  '  coupon_id BIGINT',
  '}',
  'table order_item {',
  '  order_item_id BIGINT [pk]',
  '  orders_id BIGINT',
  '  product_id BIGINT',
  '}',
  'table product {',
  '  product_id BIGINT [pk]',
  '}',
  'table coupon {',
  '  coupon_id BIGINT [pk]',
  '}',
  'rel member(member_id) ||..o{ orders(member_id)',
  'rel orders(orders_id) ||..o{ order_item(orders_id)',
  'rel product(product_id) ||..o{ order_item(product_id)',
  'rel coupon(coupon_id) ||..o{ orders(coupon_id)',
  'area a1 "주문" { orders, order_item }',
  'area a2 "회원" { member }',
  '---',
  '@pos member 0 0',
  '@pos orders 300 0',
  '@pos order_item 600 0',
  '@pos product 900 0',
  '@pos coupon 300 300',
  '@id rel member(member_id)-orders(member_id) r1',
  '@id rel orders(orders_id)-order_item(orders_id) r2',
  '@id rel product(product_id)-order_item(product_id) r3',
  '@id rel coupon(coupon_id)-orders(coupon_id) r4',
  '',
].join('\n');

/** A0의 `.erd` 글(AC-AREA-002 (1)이 정한 `@apos` 두 줄이 마지막 `@pos` 뒤·첫 `@id` 앞에 든다) */
export const A0_ERD = A0_PRIME_ERD_BASE.replace(
  '@pos coupon 300 300\n',
  '@pos coupon 300 300\n@apos a1 orders 40 40\n@apos a1 order_item 40 260\n',
);

/** `change` 알림 기록기. 구독 함수(저장소 subscribe 또는 에디터 on('change', …))를 받는다 */
export function recordChanges(subscribe: (listener: (event: ChangeEvent) => void) => unknown): {
  readonly events: ChangeEvent[];
  causes(): string[];
  commandSteps(): number;
  clear(): void;
} {
  const events: ChangeEvent[] = [];
  subscribe((event) => events.push(event));
  return {
    events,
    causes: () => events.map((e) => e.cause),
    commandSteps: () => events.filter((e) => e.cause === 'command').length,
    clear: () => void events.splice(0),
  };
}
