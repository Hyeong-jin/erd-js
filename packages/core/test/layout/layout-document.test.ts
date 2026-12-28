// SPEC-LAYOUT-001 M4 AC-LAY-013 — headless 배치 함수 layoutDocument (REQ-LAY-013, design.md §5.1).
// 바탕 탭은 위치 없는 테이블(또는 모두), 영역마다 탭 자리 없는 소속(또는 모두)을 소속 사이 관계만으로 배치한다.
import { describe, expect, it } from 'vitest';
import { layoutDocument } from '../../src/layout/index.js';
import { buildLayoutInput } from '../../src/layout/input.js';
import { layoutPending, layoutTables } from '../../src/layout/layout.js';
import { parseErd } from '../../src/model/index.js';
import { getOwn } from '../../src/model/own-property.js';
import type { Position, Schema, SubjectArea } from '../../src/model/types.js';
import { headlessTextMeasure } from '../../src/layout/text-advance.js';

// SPEC-LAYOUT-001 0.2.4 L23·L24(D.2): layoutDocument는 측정 함수가 없으면 Pretendard 폭 표로 잰다.
// 비교 대상 layoutPending·layoutTables도 같은 표로 잰 크기로 부른다
const MEASURED = { measure: headlessTextMeasure } as const;

// 영역 a1·a2는 orders를 함께 갖는다. 일부 테이블만 @pos, 일부 소속만 @apos가 있다.
const TEXT = [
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
  'group g1 "주문 묶음" { orders, order_item }',
  'area a1 "주문" { orders, order_item, product }',
  'area a2 "회원" { member, orders, coupon }',
  'note n1 "메모"',
  '---',
  '@pos member 0 0',
  '@pos orders 300 0',
  '@apos a1 orders 40 40',
  '@apos a2 coupon 500 500',
  '@box n1 900 900 120 60',
  '@meta {"owner": "kim"}',
  '',
].join('\n');

function sample(): Schema {
  const result = parseErd(TEXT);
  expect(result.errors).toEqual([]);
  return result.schema;
}

/** 자리 밖 필드만 남긴 사본: 테이블 position과 영역 positions를 뺀다 */
function withoutPositions(schema: Schema): unknown {
  return {
    ...schema,
    tables: schema.tables.map((t) => ({ ...t, position: undefined })),
    subjectAreas: schema.subjectAreas.map((a) => ({ ...a, positions: undefined })),
  };
}

const area = (schema: Schema, id: string): SubjectArea =>
  schema.subjectAreas.find((a) => a.id === id) as SubjectArea;

/** 같은 소속·소속 사이 관계로 영역 하나를 배치한 기대값(design.md §5.1 단계 2) */
function expectedArea(schema: Schema, a: SubjectArea, all: boolean): Record<string, Position> {
  const members = new Set(a.tableIds);
  const scoped: Schema = { ...schema, tables: schema.tables.filter((t) => members.has(t.id)) };
  const input = buildLayoutInput(scoped, MEASURED);
  const out: Record<string, Position> = {};
  if (all) {
    const result = layoutTables(input);
    input.ids.forEach((id, i) => {
      out[id] = { x: result.positions[2 * i] as number, y: result.positions[2 * i + 1] as number };
    });
    return out;
  }
  const positions = new Float64Array(2 * input.ids.length);
  const pending: number[] = [];
  input.ids.forEach((id, i) => {
    const at = getOwn(a.positions, id);
    positions[2 * i] = at?.x ?? NaN;
    positions[2 * i + 1] = at?.y ?? NaN;
    if (at === undefined) pending.push(i);
  });
  const result = layoutPending(input, pending, positions);
  input.ids.forEach((id, i) => {
    const at = getOwn(a.positions, id);
    out[id] = at ?? {
      x: result.positions[2 * i] as number,
      y: result.positions[2 * i + 1] as number,
    };
  });
  return out;
}

describe('AC-LAY-013 layoutDocument', () => {
  it('"pending": 위치 없는 테이블만 새 position, 기존 자리는 그대로이고 layoutPending 결과와 같다', () => {
    const schema = sample();
    const before = JSON.stringify(schema);
    const out = layoutDocument(schema, { scope: 'pending' });
    expect(JSON.stringify(schema)).toBe(before);

    const input = buildLayoutInput(schema, MEASURED);
    const positions = new Float64Array(2 * schema.tables.length);
    const pending: number[] = [];
    schema.tables.forEach((t, i) => {
      positions[2 * i] = t.position?.x ?? NaN;
      positions[2 * i + 1] = t.position?.y ?? NaN;
      if (t.position === undefined) pending.push(i);
    });
    const expected = layoutPending(input, pending, positions);
    out.schema.tables.forEach((t, i) => {
      const original = schema.tables[i]?.position;
      expect(t.position, t.id).toEqual(
        original ?? {
          x: expected.positions[2 * i] as number,
          y: expected.positions[2 * i + 1] as number,
        },
      );
    });
    expect(out.placedTables).toBe(pending.length);
    expect(out.schema.tables[0]?.position).toEqual({ x: 0, y: 0 });
    expect(out.schema.tables[1]?.position).toEqual({ x: 300, y: 0 });
  });

  it('"pending": 영역마다 탭 자리 없는 소속만 새 탭 자리(@pos가 있어도), 기존 탭 자리는 그대로', () => {
    const schema = sample();
    const out = layoutDocument(schema, { scope: 'pending' });
    for (const id of ['a1', 'a2']) {
      const a = area(schema, id);
      expect(area(out.schema, id).positions, id).toEqual(expectedArea(schema, a, false));
    }
    expect(area(out.schema, 'a1').positions?.['orders']).toEqual({ x: 40, y: 40 });
    expect(area(out.schema, 'a2').positions?.['coupon']).toEqual({ x: 500, y: 500 });
    // a2의 member·orders는 @pos가 있어도 탭 자리가 없으므로 새 탭 자리를 얻는다
    expect(getOwn(area(out.schema, 'a2').positions, 'member')).toBeDefined();
    expect(getOwn(area(out.schema, 'a2').positions, 'orders')).toBeDefined();
    // a1: order_item·product 둘, a2: member·orders 둘
    expect(out.placedAreaPositions).toBe(4);
  });

  it('"all": 모든 테이블과 모든 소속이 새 자리이고 layoutTables 결과와 같다', () => {
    const schema = sample();
    const out = layoutDocument(schema, { scope: 'all' });
    const input = buildLayoutInput(schema, MEASURED);
    const expected = layoutTables(input);
    out.schema.tables.forEach((t, i) => {
      expect(t.position, t.id).toEqual({
        x: expected.positions[2 * i] as number,
        y: expected.positions[2 * i + 1] as number,
      });
    });
    for (const id of ['a1', 'a2']) {
      expect(area(out.schema, id).positions, id).toEqual(
        expectedArea(schema, area(schema, id), true),
      );
    }
    expect(out.placedTables).toBe(5);
    expect(out.placedAreaPositions).toBe(6);
  });

  it('두 범위 모두 자리 밖 필드는 JSON 비교로 같고 입력 스키마를 바꾸지 않는다', () => {
    for (const scope of ['pending', 'all'] as const) {
      const schema = sample();
      const before = JSON.stringify(schema);
      const out = layoutDocument(schema, { scope });
      expect(JSON.stringify(schema), scope).toBe(before);
      expect(JSON.stringify(withoutPositions(out.schema)), scope).toBe(
        JSON.stringify(withoutPositions(schema)),
      );
      expect(out.schema).not.toBe(schema);
    }
  });

  it('위치가 모두 있으면 "pending"은 자리를 바꾸지 않고 0개를 놓는다', () => {
    const schema = layoutDocument(sample(), { scope: 'all' }).schema;
    const out = layoutDocument(schema, { scope: 'pending' });
    expect(out.placedTables).toBe(0);
    expect(out.placedAreaPositions).toBe(0);
    expect(JSON.stringify(out.schema)).toBe(JSON.stringify(schema));
  });

  it('테이블 ID가 __proto__여도 영역 탭 자리를 자기 속성으로 쓴다', () => {
    const result = parseErd(
      [
        'erd 1',
        'table `__proto__` {',
        '  id BIGINT [pk]',
        '}',
        'area a1 "A" { `__proto__` }',
        '',
      ].join('\n'),
    );
    expect(result.errors).toEqual([]);
    const out = layoutDocument(result.schema, { scope: 'pending' });
    const positions = area(out.schema, 'a1').positions as Record<string, Position>;
    expect(Object.hasOwn(positions, '__proto__')).toBe(true);
    expect(Object.getPrototypeOf(positions)).toBe(Object.prototype);
    expect(out.placedAreaPositions).toBe(1);
  });

  it('sizeOf를 주면 그 크기로 배치한다', () => {
    const schema = sample();
    const sizeOf = () => ({ width: 400, height: 400 });
    const out = layoutDocument(schema, { scope: 'all', sizeOf });
    const expected = layoutTables(buildLayoutInput(schema, { sizeOf }));
    expect(out.schema.tables[1]?.position).toEqual({
      x: expected.positions[2] as number,
      y: expected.positions[3] as number,
    });
  });
});
