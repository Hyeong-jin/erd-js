// 관계 만들기 규칙의 새 FK 이름과 비식별 관계의 자식 PK 연결 금지(REQ-CORE-013 개정, 사용자 결정 2026-11-18).
// 끌어 만들기 버그: 두 테이블 PK가 모두 `id`이면 비식별 관계가 자식 PK `id`에 이어져 FK 컬럼이 생기지 않았다.
// 새 FK 이름은 `<부모 테이블 물리명>_<부모 컬럼 물리명>`(부모 컬럼이 이미 `<부모 테이블>_`로 시작하면 그대로, 자기 참조는 `parent_<컬럼>`),
// 같은 이름·다른 타입이면 `_N`.
import { describe, expect, it } from 'vitest';
import { connectCommand } from '../../src/interaction/connect.js';
import {
  applyCreateRelationshipRule,
  createStore,
  ownedColumnIds,
  parseErd,
} from '../../src/model/index.js';
import type { Column, Command, Relationship, Schema, Store } from '../../src/model/index.js';
import { column, schema, table } from '../commands/fixtures.js';

const pk = { primaryKey: true, nullable: false } as const;

function run(store: Store, command: Command): void {
  const result = store.execute(command);
  if (!result.ok) throw new Error(`rejected: ${result.reason.code} ${result.reason.message}`);
}

function addRel(parentTableId: string, childTableId: string, identifying = false): Command {
  return {
    type: 'addRelationship',
    relationship: {
      parentTableId,
      childTableId,
      identifying,
      parentCardinality: 'one',
      childCardinality: 'zeroOrMany',
    },
  };
}

function only(s: Schema): Relationship {
  expect(s.relationships).toHaveLength(1);
  return s.relationships[0] as Relationship;
}

function columnsOf(s: Schema, tableId: string): Column[] {
  return s.tables.find((t) => t.id === tableId)?.columns ?? [];
}

function summary(s: Schema, tableId: string): [string, boolean, boolean][] {
  return columnsOf(s, tableId).map((c) => [c.physicalName, c.primaryKey, c.nullable]);
}

/** 버그 재현 장면: 두 테이블 PK가 모두 `id` */
function memberOrders(extra: Column[] = []): Schema {
  return schema([
    table('member', [column('member', 'id', 'integer', pk), column('member', 'name', 'varchar')]),
    table('orders', [
      column('orders', 'id', 'integer', pk),
      column('orders', 'total', 'integer'),
      ...extra,
    ]),
  ]);
}

describe('끌어 만들기 버그 재현 (사용자 보고 2026-11-18)', () => {
  it('(a) member 머리에서 orders에 놓으면 새 FK member_id를 만들고 자식 PK id에 잇지 않는다', () => {
    const store = createStore(memberOrders());
    const plan = connectCommand(
      store.getSchema(),
      'member',
      { kind: 'table', tableId: 'orders' },
      true,
    );
    expect(plan.rejection).toBeNull();
    run(store, plan.command as Command);
    const s = store.getSchema();
    expect(summary(s, 'orders')).toEqual([
      ['id', true, false],
      ['total', false, true],
      ['member_id', false, false],
    ]);
    const r = only(s);
    expect(r.childColumnIds).toEqual(['orders.member_id']);
    expect(ownedColumnIds(r)).toEqual(['orders.member_id']);
    expect(r.identifying).toBe(false);
  });
});

describe('새 FK 이름 <부모 테이블>_<부모 컬럼> (관계 만들기 명령)', () => {
  it('(b) 식별 관계: 자식 PK id는 이름이 달라 후보가 아니고, 새 PK 컬럼 member_id를 만든다', () => {
    const store = createStore(memberOrders());
    run(store, addRel('member', 'orders', true));
    const s = store.getSchema();
    expect(summary(s, 'orders')).toEqual([
      ['id', true, false],
      ['member_id', true, false],
      ['total', false, true],
    ]);
    expect(only(s).childColumnIds).toEqual(['orders.member_id']);
    expect(ownedColumnIds(only(s))).toEqual(['orders.member_id']);
  });

  it('(c) 자식에 같은 이름·같은 타입 member_id가 있으면 연결한다(소유 아님)', () => {
    const store = createStore(memberOrders([column('orders', 'member_id', 'integer')]));
    run(store, addRel('member', 'orders'));
    const s = store.getSchema();
    expect(columnsOf(s, 'orders').map((c) => c.id)).toEqual([
      'orders.id',
      'orders.total',
      'orders.member_id',
    ]);
    expect(only(s).childColumnIds).toEqual(['orders.member_id']);
    expect(ownedColumnIds(only(s))).toEqual([]);
  });

  it('(d) 같은 이름이 다른 타입이면 member_id_2를 만든다', () => {
    const store = createStore(memberOrders([column('orders', 'member_id', 'varchar')]));
    run(store, addRel('member', 'orders'));
    const s = store.getSchema();
    expect(only(s).childColumnIds).toEqual(['orders.member_id_2']);
    expect(ownedColumnIds(only(s))).toEqual(['orders.member_id_2']);
  });

  it('(e) 비식별 관계는 같은 이름·타입이어도 자식 PK에 잇지 않고 member_id_2를 만든다', () => {
    const store = createStore(
      schema([
        table('member', [column('member', 'id', 'integer', pk)]),
        table('orders', [column('orders', 'member_id', 'integer', pk)]),
      ]),
    );
    run(store, addRel('member', 'orders'));
    const s = store.getSchema();
    expect(summary(s, 'orders')).toEqual([
      ['member_id', true, false],
      ['member_id_2', false, false],
    ]);
    expect(only(s).childColumnIds).toEqual(['orders.member_id_2']);
  });

  it('(e) 식별 관계는 같은 이름·타입 자식 PK에 연결한다(FK가 PK의 일부)', () => {
    const store = createStore(
      schema([
        table('member', [column('member', 'id', 'integer', pk)]),
        table('orders', [column('orders', 'member_id', 'integer', pk)]),
      ]),
    );
    run(store, addRel('member', 'orders', true));
    const s = store.getSchema();
    expect(summary(s, 'orders')).toEqual([['member_id', true, false]]);
    expect(only(s).childColumnIds).toEqual(['orders.member_id']);
    expect(ownedColumnIds(only(s))).toEqual([]);
  });

  it('부모 PK가 이미 member_id이면 새 이름은 접두사를 붙이지 않은 member_id다(사용자 결정 2026-11-18)', () => {
    const store = createStore(
      schema([
        table('member', [column('member', 'member_id', 'integer', pk)]),
        table('orders', [column('orders', 'id', 'integer', pk)]),
      ]),
    );
    run(store, addRel('member', 'orders'));
    expect(only(store.getSchema()).childColumnIds).toEqual(['orders.member_id']);
  });

  it('(f) 자기 참조는 parent_<컬럼>을 그대로 쓴다', () => {
    const store = createStore(schema([table('t', [column('t', 'id', 'integer', pk)])]));
    run(store, addRel('t', 't'));
    const s = store.getSchema();
    expect(columnsOf(s, 't').map((c) => c.id)).toEqual(['t.id', 't.parent_id']);
    expect(only(s).childColumnIds).toEqual(['t.parent_id']);
  });

  it('(g) 복합 부모 키 (a, b)는 pair_a, pair_b다', () => {
    const store = createStore(
      schema([
        table('pair', [column('pair', 'a', 'integer', pk), column('pair', 'b', 'integer', pk)]),
        table('c', [column('c', 'id', 'integer', pk)]),
      ]),
    );
    run(store, addRel('pair', 'c'));
    const s = store.getSchema();
    expect(only(s).childColumnIds).toEqual(['c.pair_a', 'c.pair_b']);
    expect(ownedColumnIds(only(s))).toEqual(['c.pair_a', 'c.pair_b']);
  });

  it('부모 테이블 물리명을 쓴다(테이블 ID와 다를 때)', () => {
    const store = createStore(
      schema([
        table('t1', [column('t1', 'id', 'integer', pk)], { physicalName: 'member' }),
        table('t2', [column('t2', 'id', 'integer', pk)], { physicalName: 'orders' }),
      ]),
    );
    run(store, addRel('t1', 't2'));
    expect(only(store.getSchema()).childColumnIds).toEqual(['t2.member_id']);
  });
});

describe('세 호출 지점이 같은 이름을 쓴다', () => {
  it('(h) 자식 컬럼을 생략한 .erd rel 줄은 orders.member_id를 만든다', () => {
    const text = [
      'erd 1',
      '',
      'table member {',
      '  id integer [pk]',
      '}',
      'table orders {',
      '  id integer [pk]',
      '  total integer',
      '}',
      '',
      'rel member ||..o{ orders',
      '',
    ].join('\n');
    const parsed = parseErd(text);
    expect(parsed.errors).toEqual([]);
    const s = parsed.schema;
    expect(columnsOf(s, 'orders').map((c) => c.physicalName)).toEqual(['id', 'total', 'member_id']);
    expect(ownedColumnIds(only(s)).length).toBe(1);
  });

  it('(i) 부모 PK 추가 연쇄는 자식에 <부모>_<새 PK 컬럼>을 만든다', () => {
    const store = createStore(
      schema([
        table('member', [
          column('member', 'id', 'integer', pk),
          column('member', 'code', 'integer', { nullable: false }),
        ]),
        table('orders', [column('orders', 'id', 'integer', pk)]),
      ]),
    );
    run(store, addRel('member', 'orders'));
    run(store, {
      type: 'updateColumn',
      tableId: 'member',
      columnId: 'member.code',
      set: { primaryKey: true },
    });
    const r = only(store.getSchema());
    expect(r.parentColumnIds).toEqual(['member.id', 'member.code']);
    expect(r.childColumnIds).toEqual(['orders.member_id', 'orders.member_code']);
    expect(ownedColumnIds(r)).toEqual(['orders.member_id', 'orders.member_code']);
  });
});

describe('공개 규칙 함수 applyCreateRelationshipRule', () => {
  it('parentTableName을 주면 <부모 테이블>_<부모 컬럼>을 만든다', () => {
    const child = { id: 'orders', columns: [column('orders', 'id', 'integer', pk)] };
    const result = applyCreateRelationshipRule({
      parentColumns: [column('member', 'id', 'integer', pk)],
      parentTableName: 'member',
      child,
      selfReference: false,
      identifying: false,
      parentCardinality: 'one',
    });
    expect(result).toEqual({
      childColumnIds: ['orders.member_id'],
      ownedChildColumnIds: ['orders.member_id'],
    });
  });

  it('parentTableName이 없어도 비식별 관계는 자식 PK에 잇지 않는다', () => {
    const child = { id: 'orders', columns: [column('orders', 'id', 'integer', pk)] };
    const result = applyCreateRelationshipRule({
      parentColumns: [column('member', 'id', 'integer', pk)],
      child,
      selfReference: false,
      identifying: false,
      parentCardinality: 'one',
    });
    expect(result).toEqual({
      childColumnIds: ['orders.id_2'],
      ownedChildColumnIds: ['orders.id_2'],
    });
  });
});

// 사용자 결정 2026-11-18 (추가): 같은 부모를 두 번 이상 참조하는 자식(구매자·판매자처럼)은 관계마다 따로 FK 컬럼을 갖는다.
// 같은 이름·타입 후보를 같은 부모 테이블의 다른 관계가 자식 컬럼으로 쓰면 잇지 않고 `_N` 새 소유 컬럼을 만든다.
describe('같은 부모를 두 번 참조하면 관계마다 FK 컬럼을 따로 만든다', () => {
  it('(j) 끌어 만든 member → orders 두 개는 orders.member_id와 orders.member_id_2를 각각 소유한다', () => {
    const store = createStore(memberOrders());
    for (let i = 0; i < 2; i++) {
      const plan = connectCommand(
        store.getSchema(),
        'member',
        { kind: 'table', tableId: 'orders' },
        true,
      );
      run(store, plan.command as Command);
    }
    const s = store.getSchema();
    expect(s.relationships).toHaveLength(2);
    const [buyer, seller] = s.relationships as [Relationship, Relationship];
    expect(buyer.childColumnIds).toEqual(['orders.member_id']);
    expect(ownedColumnIds(buyer)).toEqual(['orders.member_id']);
    expect(seller.childColumnIds).toEqual(['orders.member_id_2']);
    expect(ownedColumnIds(seller)).toEqual(['orders.member_id_2']);
  });

  it('(l) PK 추가 연쇄는 같은 부모에서 온 두 관계에 서로 다른 컬럼을 하나씩 만든다', () => {
    const store = createStore(
      schema([
        table('member', [
          column('member', 'id', 'integer', pk),
          column('member', 'code', 'integer', { nullable: false }),
        ]),
        table('orders', [column('orders', 'id', 'integer', pk)]),
      ]),
    );
    run(store, addRel('member', 'orders'));
    run(store, addRel('member', 'orders'));
    run(store, {
      type: 'updateColumn',
      tableId: 'member',
      columnId: 'member.code',
      set: { primaryKey: true },
    });
    const [buyer, seller] = store.getSchema().relationships as [Relationship, Relationship];
    expect(buyer.childColumnIds).toEqual(['orders.member_id', 'orders.member_code']);
    expect(seller.childColumnIds).toEqual(['orders.member_id_2', 'orders.member_code_2']);
    expect(ownedColumnIds(buyer)).toEqual(['orders.member_id', 'orders.member_code']);
    expect(ownedColumnIds(seller)).toEqual(['orders.member_id_2', 'orders.member_code_2']);
  });

  it('(m) 자식 컬럼을 생략한 rel member → orders 줄 두 개는 컬럼 두 개를 만든다', () => {
    const text = [
      'erd 1',
      '',
      'table member {',
      '  id integer [pk]',
      '}',
      'table orders {',
      '  id integer [pk]',
      '}',
      '',
      'rel member ||..o{ orders',
      'rel member ||..o{ orders',
      '',
    ].join('\n');
    const parsed = parseErd(text);
    expect(parsed.errors).toEqual([]);
    const s = parsed.schema;
    expect(columnsOf(s, 'orders').map((c) => c.physicalName)).toEqual([
      'id',
      'member_id',
      'member_id_2',
    ]);
    const [first, second] = s.relationships as [Relationship, Relationship];
    expect(ownedColumnIds(first)).toHaveLength(1);
    expect(ownedColumnIds(second)).toHaveLength(1);
    expect(first.childColumnIds).not.toEqual(second.childColumnIds);
  });

  it('자기 참조를 두 번 만들면 t.parent_id와 t.parent_id_2다', () => {
    const store = createStore(schema([table('t', [column('t', 'id', 'integer', pk)])]));
    run(store, addRel('t', 't'));
    run(store, addRel('t', 't'));
    const [first, second] = store.getSchema().relationships as [Relationship, Relationship];
    expect(first.childColumnIds).toEqual(['t.parent_id']);
    expect(second.childColumnIds).toEqual(['t.parent_id_2']);
  });
});

// 사용자 결정 2026-11-18 (안 A): 부모 고유의 키 컬럼(문맥의 어느 관계도 자식 컬럼으로 쓰지 않는 부모 컬럼)에만
// `<부모 테이블>_<컬럼>`을 붙이고, 부모가 다른 테이블에서 받은 키 컬럼은 이름 그대로 넘긴다. 다이아몬드 통합은 뿌리 키로 지금처럼.
describe('넘어온 키는 이름 그대로 넘긴다 (안 A)', () => {
  function diamond(identifyingLower: boolean): Schema {
    const store = createStore(
      schema([
        table('a', [column('a', 'id', 'integer', pk)]),
        table('b', [column('b', 'no', 'integer', pk)]),
        table('c2', [column('c2', 'no', 'integer', pk)]),
        table('d', [column('d', 'no', 'integer', pk)]),
      ]),
    );
    run(store, addRel('a', 'b', true));
    run(store, addRel('a', 'c2', true));
    run(store, addRel('b', 'd', identifyingLower));
    run(store, addRel('c2', 'd', identifyingLower));
    return store.getSchema();
  }

  function relOf(s: Schema, parentTableId: string, childTableId: string): Relationship {
    const found = s.relationships.find(
      (r) => r.parentTableId === parentTableId && r.childTableId === childTableId,
    );
    if (found === undefined) throw new Error(`no relationship ${parentTableId} to ${childTableId}`);
    return found;
  }

  it('(n) 식별 다이아몬드: d는 넘어온 키 a_id 하나를 두 관계가 함께 쓰고 단계마다 접두사가 붙지 않는다', () => {
    const s = diamond(true);
    expect(columnsOf(s, 'b').map((c) => c.physicalName)).toEqual(['no', 'a_id']);
    expect(columnsOf(s, 'c2').map((c) => c.physicalName)).toEqual(['no', 'a_id']);
    expect(columnsOf(s, 'd').map((c) => c.physicalName)).toEqual(['no', 'b_no', 'a_id', 'c2_no']);
    expect(relOf(s, 'b', 'd').childColumnIds).toEqual(['d.b_no', 'd.a_id']);
    expect(ownedColumnIds(relOf(s, 'b', 'd'))).toEqual(['d.b_no', 'd.a_id']);
    expect(relOf(s, 'c2', 'd').childColumnIds).toEqual(['d.c2_no', 'd.a_id']);
    expect(ownedColumnIds(relOf(s, 'c2', 'd'))).toEqual(['d.c2_no']);
  });

  it('(n) 비식별 다이아몬드도 뿌리 a.id가 같아 d.a_id를 함께 쓴다', () => {
    const s = diamond(false);
    expect(columnsOf(s, 'd').map((c) => c.physicalName)).toEqual(['no', 'b_no', 'a_id', 'c2_no']);
    expect(relOf(s, 'b', 'd').childColumnIds).toEqual(['d.b_no', 'd.a_id']);
    expect(relOf(s, 'c2', 'd').childColumnIds).toEqual(['d.c2_no', 'd.a_id']);
    expect(ownedColumnIds(relOf(s, 'c2', 'd'))).toEqual(['d.c2_no']);
  });

  it('(n) 자식 컬럼을 생략한 .erd 줄도 넘어온 키 이름을 그대로 쓴다', () => {
    const text = [
      'erd 1',
      '',
      'table a {',
      '  id integer [pk]',
      '}',
      'table b {',
      '  no integer [pk]',
      '}',
      'table d {',
      '  no integer [pk]',
      '}',
      '',
      'rel a ||--o{ b',
      'rel b ||..o{ d',
      '',
    ].join('\n');
    const parsed = parseErd(text);
    expect(parsed.errors).toEqual([]);
    expect(columnsOf(parsed.schema, 'b').map((c) => c.physicalName)).toEqual(['no', 'a_id']);
    expect(columnsOf(parsed.schema, 'd').map((c) => c.physicalName)).toEqual([
      'no',
      'b_no',
      'a_id',
    ]);
  });
});

// 사용자 원칙 2026-11-18: 자동으로 더하는 FK 컬럼만 규칙이 이름 짓고, 사용자가 손으로 바꾼 이름은 뒤의 자동 변경이 덮어쓰지 않는다.
describe('사용자가 바꾼 FK 이름은 그대로 남는다', () => {
  it('FK 이름을 buyer_no로 바꾼 뒤 부모 PK 추가 연쇄가 와도 buyer_no는 그대로고 새 컬럼만 규칙 이름이다', () => {
    const store = createStore(
      schema([
        table('member', [
          column('member', 'id', 'integer', pk),
          column('member', 'code', 'integer', { nullable: false }),
        ]),
        table('orders', [column('orders', 'id', 'integer', pk)]),
      ]),
    );
    run(store, addRel('member', 'orders'));
    run(store, {
      type: 'updateColumn',
      tableId: 'orders',
      columnId: 'orders.member_id',
      set: { physicalName: 'buyer_no' },
    });
    run(store, {
      type: 'updateColumn',
      tableId: 'member',
      columnId: 'member.code',
      set: { primaryKey: true },
    });
    run(store, {
      type: 'updateColumn',
      tableId: 'member',
      columnId: 'member.id',
      set: { dataType: 'bigint' },
    });
    const s = store.getSchema();
    expect(columnsOf(s, 'orders').map((c) => [c.id, c.physicalName, c.dataType])).toEqual([
      ['orders.id', 'id', 'integer'],
      ['orders.member_id', 'buyer_no', 'bigint'],
      ['orders.member_code', 'member_code', 'integer'],
    ]);
    expect(only(s).childColumnIds).toEqual(['orders.member_id', 'orders.member_code']);
  });

  it('식별 사슬에서 바꾼 이름도 손자로 가는 연쇄가 덮어쓰지 않는다', () => {
    const store = createStore(
      schema([
        table('a', [
          column('a', 'id', 'integer', pk),
          column('a', 'v', 'integer', { nullable: false }),
        ]),
        table('b', [column('b', 'no', 'integer', pk)]),
        table('g', [column('g', 'no', 'integer', pk)]),
      ]),
    );
    run(store, addRel('a', 'b', true));
    run(store, addRel('b', 'g', true));
    run(store, {
      type: 'updateColumn',
      tableId: 'g',
      columnId: 'g.a_id',
      set: { physicalName: 'origin' },
    });
    run(store, {
      type: 'updateColumn',
      tableId: 'a',
      columnId: 'a.v',
      set: { primaryKey: true },
    });
    const s = store.getSchema();
    expect(columnsOf(s, 'b').map((c) => c.physicalName)).toEqual(['no', 'a_id', 'a_v']);
    expect(columnsOf(s, 'g').map((c) => [c.id, c.physicalName])).toEqual([
      ['g.no', 'no'],
      ['g.b_no', 'b_no'],
      ['g.a_id', 'origin'],
      ['g.a_v', 'a_v'],
    ]);
  });
});
