// 새 FK 이름의 접두사 건너뛰기와 부모 이름 변경의 FK 이름 따라가기(REQ-CORE-013·017 개정, 사용자 결정 2026-11-18).
// (1) 부모 컬럼 물리명이 이미 `<부모 테이블 물리명>_`로 시작하면(대소문자 무시) 새 FK 이름은 부모 컬럼 이름 그대로다.
// (2) 부모 컬럼 물리명·논리명, 부모 테이블 물리명을 바꾸면 관계가 소유한 FK 컬럼 가운데 이름이 옛 이름의 규칙 결과와 같은 것만
//     새 이름의 규칙 결과로 바꾼다(사용자가 바꾼 이름과 연결한 기존 컬럼은 그대로). 손자까지 같은 방식으로 이어진다.
import { describe, expect, it } from 'vitest';
import { createStore, ownedColumnIds, parseErd } from '../../src/model/index.js';
import type {
  ChangeEvent,
  Column,
  ColumnPatch,
  Command,
  Relationship,
  Schema,
  Store,
} from '../../src/model/index.js';
import { column, columnKeys, schema, table } from '../commands/fixtures.js';

const pk = { primaryKey: true, nullable: false } as const;

function run(store: Store, command: Command): ChangeEvent {
  const result = store.execute(command);
  if (!result.ok) throw new Error(`rejected: ${result.reason.code} ${result.reason.message}`);
  if (result.event === null) throw new Error('no change');
  return result.event;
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

function setColumn(tableId: string, columnId: string, set: ColumnPatch): Command {
  return { type: 'updateColumn', tableId, columnId, set };
}

function renameTable(tableId: string, physicalName: string): Command {
  return { type: 'updateTable', tableId, set: { physicalName } };
}

function columnsOf(s: Schema, tableId: string): Column[] {
  return s.tables.find((t) => t.id === tableId)?.columns ?? [];
}

function names(s: Schema, tableId: string): [string, string, string | undefined][] {
  return columnsOf(s, tableId).map((c) => [c.id, c.physicalName, c.logicalName]);
}

function firstRel(s: Schema): Relationship {
  return s.relationships[0] as Relationship;
}

/** member(PK 하나) → orders 비식별 관계 하나 */
function memberOrders(parentKey: Column, extra: Column[] = []): Store {
  const store = createStore(
    schema([
      table('member', [parentKey, column('member', 'name', 'varchar')]),
      table('orders', [column('orders', 'id', 'integer', pk), ...extra]),
    ]),
  );
  run(store, addRel('member', 'orders'));
  return store;
}

describe('접두사 건너뛰기: 부모 컬럼이 이미 <부모 테이블>_로 시작하면 이름 그대로', () => {
  it('member.member_id → orders.member_id', () => {
    const store = memberOrders(column('member', 'member_id', 'integer', pk));
    expect(firstRel(store.getSchema()).childColumnIds).toEqual(['orders.member_id']);
  });

  it('member.member_no → orders.member_no', () => {
    const store = memberOrders(column('member', 'member_no', 'integer', pk));
    expect(firstRel(store.getSchema()).childColumnIds).toEqual(['orders.member_no']);
  });

  it('member.MEMBER_ID → orders.MEMBER_ID (대소문자 무시)', () => {
    const store = memberOrders(column('member', 'MEMBER_ID', 'integer', pk));
    expect(firstRel(store.getSchema()).childColumnIds).toEqual(['orders.MEMBER_ID']);
  });

  it('테이블 MEMBER의 member_id도 접두사로 본다(대소문자 무시)', () => {
    const store = createStore(
      schema([
        table('m', [column('m', 'member_id', 'integer', pk)], { physicalName: 'MEMBER' }),
        table('orders', [column('orders', 'id', 'integer', pk)]),
      ]),
    );
    run(store, addRel('m', 'orders'));
    expect(firstRel(store.getSchema()).childColumnIds).toEqual(['orders.member_id']);
  });

  it('member.id는 그대로 member_id', () => {
    const store = memberOrders(column('member', 'id', 'integer', pk));
    expect(firstRel(store.getSchema()).childColumnIds).toEqual(['orders.member_id']);
  });

  it('member.memberid는 접두사(member_)가 아니라 member_memberid', () => {
    const store = memberOrders(column('member', 'memberid', 'integer', pk));
    expect(firstRel(store.getSchema()).childColumnIds).toEqual(['orders.member_memberid']);
  });

  it('같은 이름이 다른 타입으로 있으면 member_id_2', () => {
    const store = memberOrders(column('member', 'member_id', 'integer', pk), [
      column('orders', 'member_id', 'varchar'),
    ]);
    const r = firstRel(store.getSchema());
    expect(r.childColumnIds).toEqual(['orders.member_id_2']);
    expect(ownedColumnIds(r)).toEqual(['orders.member_id_2']);
  });

  it('자식 컬럼을 생략한 .erd rel 줄도 같은 이름을 쓴다', () => {
    const text = [
      'erd 1',
      '',
      'table member {',
      '  member_id integer [pk]',
      '}',
      'table orders {',
      '  id integer [pk]',
      '}',
      '',
      'rel member ||..o{ orders',
      '',
    ].join('\n');
    const parsed = parseErd(text);
    expect(parsed.errors).toEqual([]);
    expect(columnsOf(parsed.schema, 'orders').map((c) => c.physicalName)).toEqual([
      'id',
      'member_id',
    ]);
  });
});

describe('부모 컬럼 이름을 바꾸면 FK 이름이 따라간다', () => {
  it('물리명 id → no: orders.member_id가 member_no가 되고 이벤트에 들어간다', () => {
    const store = memberOrders(column('member', 'id', 'integer', pk));
    const event = run(store, setColumn('member', 'member.id', { physicalName: 'no' }));
    expect(names(store.getSchema(), 'orders')).toEqual([
      ['orders.id', 'id', undefined],
      ['orders.member_id', 'member_no', undefined],
    ]);
    expect(columnKeys(event, 'updated')).toEqual(['member/member.id', 'orders/orders.member_id']);
  });

  it('물리명 id → member_no: 접두사 건너뛰기로 member_no', () => {
    const store = memberOrders(column('member', 'id', 'integer', pk));
    run(store, setColumn('member', 'member.id', { physicalName: 'member_no' }));
    expect(columnsOf(store.getSchema(), 'orders')[1]?.physicalName).toBe('member_no');
  });

  it('논리명 아이디 → 회원번호: 자식 논리명도 바뀐다', () => {
    const store = memberOrders(column('member', 'id', 'integer', { ...pk, logicalName: '아이디' }));
    expect(columnsOf(store.getSchema(), 'orders')[1]?.logicalName).toBe('아이디');
    run(store, setColumn('member', 'member.id', { logicalName: '회원번호' }));
    expect(names(store.getSchema(), 'orders')[1]).toEqual([
      'orders.member_id',
      'member_id',
      '회원번호',
    ]);
  });

  it('논리명이 없던 부모에 논리명을 주면 자식에도 생기고, 지우면 자식에서도 지운다', () => {
    const store = memberOrders(column('member', 'id', 'integer', pk));
    run(store, setColumn('member', 'member.id', { logicalName: '회원번호' }));
    expect(columnsOf(store.getSchema(), 'orders')[1]?.logicalName).toBe('회원번호');
    run(store, setColumn('member', 'member.id', { logicalName: undefined }));
    const child = columnsOf(store.getSchema(), 'orders')[1] as Column;
    expect('logicalName' in child).toBe(false);
  });

  it('물리명과 논리명을 함께 바꾸면 둘 다 따라간다', () => {
    const store = memberOrders(column('member', 'id', 'integer', { ...pk, logicalName: '아이디' }));
    run(
      store,
      setColumn('member', 'member.id', { physicalName: 'member_no', logicalName: '회원번호' }),
    );
    expect(names(store.getSchema(), 'orders')[1]).toEqual([
      'orders.member_id',
      'member_no',
      '회원번호',
    ]);
  });

  it('식별 관계(자식 PK인 FK)도 바뀐다', () => {
    const store = createStore(
      schema([
        table('member', [column('member', 'id', 'integer', pk)]),
        table('orders', [column('orders', 'id', 'integer', pk)]),
      ]),
    );
    run(store, addRel('member', 'orders', true));
    run(store, setColumn('member', 'member.id', { physicalName: 'no' }));
    expect(
      columnsOf(store.getSchema(), 'orders').map((c) => [c.physicalName, c.primaryKey]),
    ).toEqual([
      ['id', true],
      ['member_no', true],
    ]);
  });

  it('자기 참조는 parent_id → parent_no', () => {
    const store = createStore(schema([table('t', [column('t', 'id', 'integer', pk)])]));
    run(store, addRel('t', 't'));
    run(store, setColumn('t', 't.id', { physicalName: 'no' }));
    expect(columnsOf(store.getSchema(), 't').map((c) => c.physicalName)).toEqual([
      'no',
      'parent_no',
    ]);
  });

  it('같은 부모 두 관계의 member_id·member_id_2는 member_no·member_no_2가 된다(_N 유지)', () => {
    const store = memberOrders(column('member', 'id', 'integer', pk));
    run(store, addRel('member', 'orders'));
    run(store, setColumn('member', 'member.id', { physicalName: 'no' }));
    expect(columnsOf(store.getSchema(), 'orders').map((c) => [c.id, c.physicalName])).toEqual([
      ['orders.id', 'id'],
      ['orders.member_id', 'member_no'],
      ['orders.member_id_2', 'member_no_2'],
    ]);
  });

  it('새 이름을 다른 컬럼이 쓰면 비어 있는 가장 작은 _N', () => {
    const store = memberOrders(column('member', 'id', 'integer', pk), [
      column('orders', 'member_no', 'varchar'),
    ]);
    run(store, setColumn('member', 'member.id', { physicalName: 'no' }));
    expect(columnsOf(store.getSchema(), 'orders').map((c) => [c.id, c.physicalName])).toEqual([
      ['orders.id', 'id'],
      ['orders.member_no', 'member_no'],
      ['orders.member_id', 'member_no_2'],
    ]);
  });

  it('_N 이름의 새 이름 member_no_2를 다른 컬럼이 쓰면 비어 있는 가장 작은 _N', () => {
    const store = memberOrders(column('member', 'id', 'integer', pk), [
      column('orders', 'member_no_2', 'varchar'),
    ]);
    run(store, addRel('member', 'orders'));
    run(store, setColumn('member', 'member.id', { physicalName: 'no' }));
    expect(columnsOf(store.getSchema(), 'orders').map((c) => [c.id, c.physicalName])).toEqual([
      ['orders.id', 'id'],
      ['orders.member_no_2', 'member_no_2'],
      ['orders.member_id', 'member_no'],
      ['orders.member_id_2', 'member_no_3'],
    ]);
  });
});

describe('부모 테이블 이름을 바꾸면 FK 이름이 따라간다', () => {
  it('member → customer: orders.member_id가 customer_id', () => {
    const store = memberOrders(column('member', 'id', 'integer', pk));
    const event = run(store, renameTable('member', 'customer'));
    expect(columnsOf(store.getSchema(), 'orders')[1]?.physicalName).toBe('customer_id');
    expect(columnKeys(event, 'updated')).toEqual(['orders/orders.member_id']);
  });

  it('접두사를 건너뛴 member.member_id는 customer_member_id가 된다(만들기와 같은 규칙)', () => {
    const store = memberOrders(column('member', 'member_id', 'integer', pk));
    run(store, renameTable('member', 'customer'));
    expect(columnsOf(store.getSchema(), 'orders')[1]?.physicalName).toBe('customer_member_id');
  });

  it('자기 참조 parent_id는 테이블 이름과 무관해 그대로', () => {
    const store = createStore(schema([table('t', [column('t', 'id', 'integer', pk)])]));
    run(store, addRel('t', 't'));
    run(store, renameTable('t', 'u'));
    expect(columnsOf(store.getSchema(), 't').map((c) => c.physicalName)).toEqual([
      'id',
      'parent_id',
    ]);
  });

  it('논리명만 바꾸면 FK 이름은 그대로', () => {
    const store = memberOrders(column('member', 'id', 'integer', pk));
    const event = run(store, {
      type: 'updateTable',
      tableId: 'member',
      set: { logicalName: '회원' },
    });
    expect(columnsOf(store.getSchema(), 'orders')[1]?.physicalName).toBe('member_id');
    expect(columnKeys(event, 'updated')).toEqual([]);
  });
});

describe('사용자가 바꾼 이름과 연결한 컬럼은 그대로 둔다', () => {
  it('사용자가 바꾼 물리명은 그대로, 논리명은 따로 판정해 따라간다', () => {
    const store = memberOrders(column('member', 'id', 'integer', { ...pk, logicalName: '아이디' }));
    run(store, setColumn('orders', 'orders.member_id', { physicalName: 'buyer_no' }));
    run(store, setColumn('member', 'member.id', { physicalName: 'no', logicalName: '회원번호' }));
    expect(names(store.getSchema(), 'orders')[1]).toEqual([
      'orders.member_id',
      'buyer_no',
      '회원번호',
    ]);
  });

  it('사용자가 바꾼 논리명은 그대로, 물리명은 따라간다', () => {
    const store = memberOrders(column('member', 'id', 'integer', { ...pk, logicalName: '아이디' }));
    run(store, setColumn('orders', 'orders.member_id', { logicalName: '구매자' }));
    run(store, setColumn('member', 'member.id', { physicalName: 'no', logicalName: '회원번호' }));
    expect(names(store.getSchema(), 'orders')[1]).toEqual([
      'orders.member_id',
      'member_no',
      '구매자',
    ]);
  });

  it('사용자가 바꾼 이름은 테이블 이름을 바꿔도 그대로', () => {
    const store = memberOrders(column('member', 'id', 'integer', pk));
    run(store, setColumn('orders', 'orders.member_id', { physicalName: 'buyer_no' }));
    run(store, renameTable('member', 'customer'));
    expect(columnsOf(store.getSchema(), 'orders')[1]?.physicalName).toBe('buyer_no');
  });

  it('연결한 기존 컬럼(소유 아님)은 이름이 같아도 바꾸지 않는다', () => {
    const store = memberOrders(
      column('member', 'id', 'integer', { ...pk, logicalName: '아이디' }),
      [column('orders', 'member_id', 'integer', { logicalName: '아이디' })],
    );
    const r = firstRel(store.getSchema());
    expect(r.childColumnIds).toEqual(['orders.member_id']);
    expect(ownedColumnIds(r)).toEqual([]);
    run(store, setColumn('member', 'member.id', { physicalName: 'no', logicalName: '회원번호' }));
    run(store, renameTable('member', 'customer'));
    expect(names(store.getSchema(), 'orders')[1]).toEqual([
      'orders.member_id',
      'member_id',
      '아이디',
    ]);
  });
});

describe('손자까지 이어진다', () => {
  function chain(): Store {
    const store = createStore(
      schema([
        table('a', [column('a', 'id', 'integer', { ...pk, logicalName: '아이디' })]),
        table('b', [column('b', 'no', 'integer', pk)]),
        table('g', [column('g', 'no', 'integer', pk)]),
      ]),
    );
    run(store, addRel('a', 'b', true));
    run(store, addRel('b', 'g', true));
    return store;
  }

  it('a.id → a.code: b.a_id와 넘어온 키 g.a_id가 함께 a_code', () => {
    const store = chain();
    expect(columnsOf(store.getSchema(), 'g').map((c) => c.physicalName)).toEqual([
      'no',
      'b_no',
      'a_id',
    ]);
    run(store, setColumn('a', 'a.id', { physicalName: 'code', logicalName: '코드' }));
    const s = store.getSchema();
    expect(names(s, 'b')[1]).toEqual(['b.a_id', 'a_code', '코드']);
    expect(names(s, 'g')[2]).toEqual(['g.a_id', 'a_code', '코드']);
  });

  it('테이블 a → x: b.a_id·g.a_id가 x_id, 테이블 b → y: g.b_no만 y_no', () => {
    const store = chain();
    run(store, renameTable('a', 'x'));
    run(store, renameTable('b', 'y'));
    const s = store.getSchema();
    expect(columnsOf(s, 'b').map((c) => c.physicalName)).toEqual(['no', 'x_id']);
    expect(columnsOf(s, 'g').map((c) => c.physicalName)).toEqual(['no', 'y_no', 'x_id']);
  });

  it('손자 이름을 사용자가 바꿨으면 손자는 그대로, 자식은 따라간다', () => {
    const store = chain();
    run(store, setColumn('g', 'g.a_id', { physicalName: 'origin' }));
    run(store, setColumn('a', 'a.id', { physicalName: 'code' }));
    const s = store.getSchema();
    expect(columnsOf(s, 'b').map((c) => c.physicalName)).toEqual(['no', 'a_code']);
    expect(columnsOf(s, 'g').map((c) => c.physicalName)).toEqual(['no', 'b_no', 'origin']);
  });

  it('실행 취소 한 번에 부모·자식·손자 이름이 모두 돌아온다', () => {
    const store = chain();
    const before = store.getSchema();
    const event = run(store, setColumn('a', 'a.id', { physicalName: 'code' }));
    expect(columnKeys(event, 'updated')).toEqual(['a/a.id', 'b/b.a_id', 'g/g.a_id']);
    store.undo();
    expect(store.getSchema()).toEqual(before);
    expect(store.canUndo()).toBe(true);
  });
});
