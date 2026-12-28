import { describe, expect, it } from 'vitest';
import { searchSchema } from '../../src/editor/api-search.js';
import type { Schema } from '../../src/model/types.js';
import { groupSchema } from '../support/group-schema.js';

// SPEC-EDIT-001 M4 그룹 검색 결과 (REQ-EDIT-012, acceptance.md AC-EDIT-012 (1)~(4), design.md DE13).
// 그려진 그룹의 이름을 테이블 이름과 같은 규칙(앞뒤 공백 뺌, 대소문자 무시 부분 일치)으로 찾아 테이블·컬럼 결과 뒤에 모델 순서로 붙인다.

const collapsed = (schema: Schema, id: string): Schema => ({
  ...schema,
  groups: schema.groups.map((g) => (g.id === id ? { ...g, collapsed: true } : g)),
});

describe('AC-EDIT-012 그룹 결과 (1)~(4)', () => {
  it('(1) 그룹 결과는 테이블·컬럼 결과 뒤 마지막', () => {
    const found = searchSchema(groupSchema(), '  주문  ');
    expect(found.at(-1)).toEqual({
      kind: 'group',
      id: 'g1',
      tableId: 'g1',
      physicalName: '주문 처리',
    });
    expect(found.filter((r) => r.kind === 'group')).toHaveLength(1);
  });

  it('(2) 그룹 결과는 모든 테이블·컬럼 결과 뒤에, 모델 순서로 온다', () => {
    const schema: Schema = {
      ...groupSchema(),
      groups: [
        { id: 'g1', name: 'Order 처리' },
        { id: 'g2', name: 'ORDER 상품' },
      ],
    };
    const found = searchSchema(schema, 'order');
    const kinds = found.map((r) => r.kind);
    const first = kinds.indexOf('group');
    expect(first).toBeGreaterThan(0);
    expect(kinds.slice(first)).toEqual(['group', 'group']);
    expect(found.slice(first).map((r) => r.id)).toEqual(['g1', 'g2']);
    expect(searchSchema(groupSchema(), '상품')).toEqual([
      { kind: 'group', id: 'g2', tableId: 'g2', physicalName: '상품' },
    ]);
  });

  it('(3) 접힌 그룹의 숨은 소속 테이블과 그 컬럼은 결과에 남는다', () => {
    const found = searchSchema(collapsed(groupSchema(), 'g1'), 'order');
    const ids = found.map((r) => r.id);
    expect(ids).toContain('orders');
    expect(ids).toContain('order_item');
    expect(ids).toContain('order_item.order_id');
  });

  it('(4) 주제 영역 필터로 소속이 모두 빠진 그룹은 결과에 없다', () => {
    const schema = {
      ...groupSchema(),
      subjectAreas: [
        { id: 'sa', name: '영역', tableIds: ['member', 'orders', 'order_item', 'coupon'] },
      ],
      view: { names: 'logical', notation: 'ie', subjectAreaId: 'sa' },
    } as Schema;
    expect(searchSchema(schema, '상품')).toEqual([]);
    expect(searchSchema(schema, '주문').at(-1)?.id).toBe('g1');
  });

  it('빈 질의는 결과 없음', () => {
    expect(searchSchema(groupSchema(), '   ')).toEqual([]);
  });
});
