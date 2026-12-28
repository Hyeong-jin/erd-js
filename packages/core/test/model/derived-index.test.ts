import { describe, expect, it } from 'vitest';
import {
  buildDerivedIndex,
  isForeignKey,
  ownedRelationshipIds,
  referencingRelationshipIds,
  relationshipIdsOfTable,
} from '../../src/model/index.js';
import type { Column, Relationship, Schema, Table } from '../../src/model/index.js';

function column(id: string, physicalName: string, primaryKey = false): Column {
  return { id, physicalName, dataType: 'BIGINT', nullable: !primaryKey, primaryKey };
}

function table(id: string, columns: Column[]): Table {
  return { id, physicalName: id, columns };
}

const member = table('member', [column('member.member_id', 'member_id', true)]);
const orders = table('orders', [
  column('orders.order_id', 'order_id', true),
  column('orders.member_id', 'member_id'),
]);

const memberOrders: Relationship = {
  id: 'member(member_id)-orders(member_id)',
  parentTableId: 'member',
  parentColumnIds: ['member.member_id'],
  childTableId: 'orders',
  childColumnIds: ['orders.member_id'],
  identifying: false,
  parentCardinality: 'one',
  childCardinality: 'zeroOrMany',
};

function schemaWith(relationships: Relationship[]): Schema {
  return {
    version: 1,
    tables: [member, orders],
    relationships,
    groups: [],
    subjectAreas: [],
  };
}

describe('AC-CORE-008 FK 여부 계산 — 컬럼에 FK 필드가 없다', () => {
  it('직렬화된 JSON 스키마의 컬럼 객체에는 FK 여부를 담는 필드가 없다', () => {
    const json = JSON.parse(JSON.stringify(schemaWith([memberOrders]))) as Schema;
    for (const t of json.tables) {
      for (const c of t.columns) {
        const keys = Object.keys(c).map((k) => k.toLowerCase());
        expect(keys.filter((k) => k.includes('fk') || k.includes('foreign'))).toEqual([]);
      }
    }
  });
});

describe('AC-CORE-008 FK 여부 계산 — 관계에서 계산한다', () => {
  it('관계가 있는 스키마에서 자식 컬럼은 FK로 조회된다', () => {
    const index = buildDerivedIndex(schemaWith([memberOrders]));

    expect(isForeignKey(index, 'orders.member_id')).toBe(true);
    expect(referencingRelationshipIds(index, 'orders.member_id')).toEqual([memberOrders.id]);
  });

  it('부모 컬럼과 관계에 쓰이지 않는 컬럼은 FK가 아니다', () => {
    const index = buildDerivedIndex(schemaWith([memberOrders]));

    expect(isForeignKey(index, 'member.member_id')).toBe(false);
    expect(isForeignKey(index, 'orders.order_id')).toBe(false);
    expect(referencingRelationshipIds(index, 'orders.order_id')).toEqual([]);
  });

  it('관계를 뺀 스키마에서는 연결 컬럼이 남아 있어도 FK가 아닌 것으로 조회된다', () => {
    // 연결 컬럼(소유 목록이 빈 관계) — 관계를 지워도 컬럼은 남는 경우를 스키마 데이터로 표현한다.
    const linked: Relationship = { ...memberOrders, ownedChildColumnIds: [] };
    const before = buildDerivedIndex(schemaWith([linked]));
    expect(isForeignKey(before, 'orders.member_id')).toBe(true);

    const after = buildDerivedIndex(schemaWith([]));
    expect(after).not.toBe(before);
    expect(isForeignKey(after, 'orders.member_id')).toBe(false);
    expect(referencingRelationshipIds(after, 'orders.member_id')).toEqual([]);
  });

  it('통합 컬럼은 그 컬럼을 쓰는 관계를 모델 배열 순서대로 모두 돌려준다', () => {
    const second: Relationship = { ...memberOrders, id: 'rel-2' };
    const index = buildDerivedIndex(schemaWith([memberOrders, second]));

    expect(referencingRelationshipIds(index, 'orders.member_id')).toEqual([
      memberOrders.id,
      'rel-2',
    ]);
  });

  it('색인을 만들어도 모델 객체는 바뀌지 않는다', () => {
    const schema = schemaWith([memberOrders]);
    const snapshot = JSON.stringify(schema);
    buildDerivedIndex(schema);
    expect(JSON.stringify(schema)).toBe(snapshot);
  });
});

describe('파생 색인 — 소유 관계와 테이블별 관계', () => {
  it('ownedChildColumnIds가 없으면 자식 컬럼 전부를 그 관계가 소유한다', () => {
    const index = buildDerivedIndex(schemaWith([memberOrders]));
    expect(ownedRelationshipIds(index, 'orders.member_id')).toEqual([memberOrders.id]);
  });

  it('연결 컬럼은 FK이지만 소유 관계가 없다', () => {
    const index = buildDerivedIndex(schemaWith([{ ...memberOrders, ownedChildColumnIds: [] }]));
    expect(isForeignKey(index, 'orders.member_id')).toBe(true);
    expect(ownedRelationshipIds(index, 'orders.member_id')).toEqual([]);
  });

  it('테이블마다 들어오는 관계와 나가는 관계를 나눠 돌려준다', () => {
    const index = buildDerivedIndex(schemaWith([memberOrders]));

    expect(relationshipIdsOfTable(index, 'member')).toEqual({
      incoming: [],
      outgoing: [memberOrders.id],
    });
    expect(relationshipIdsOfTable(index, 'orders')).toEqual({
      incoming: [memberOrders.id],
      outgoing: [],
    });
    expect(relationshipIdsOfTable(index, 'missing')).toEqual({ incoming: [], outgoing: [] });
  });

  it('자기 참조 관계는 같은 테이블의 들어오는 관계이자 나가는 관계다', () => {
    const self: Relationship = {
      ...memberOrders,
      id: 'self',
      parentTableId: 'orders',
      parentColumnIds: ['orders.order_id'],
      childTableId: 'orders',
      childColumnIds: ['orders.member_id'],
    };
    const index = buildDerivedIndex(schemaWith([self]));
    expect(relationshipIdsOfTable(index, 'orders')).toEqual({
      incoming: ['self'],
      outgoing: ['self'],
    });
  });
});
