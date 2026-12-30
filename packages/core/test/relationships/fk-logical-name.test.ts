// 관계 만들기 규칙의 새 FK 논리명·설명과 부모 변경 따라가기(사용자 결정 2026-12-30).
// 논리명은 `<부모 테이블 논리명> <부모 컬럼 논리명>`이다. 컬럼 논리명이 이미 부모 테이블 논리명으로 시작하거나, 부모 테이블에 논리명이 없거나,
// 부모가 다른 테이블에서 받은 키거나, 자기 참조면 부모 컬럼 논리명 그대로다. 설명은 부모 컬럼 설명을 복사한다.
import { describe, expect, it } from 'vitest';
import { createStore, parseErd } from '../../src/model/index.js';
import type { Column, Command, Store } from '../../src/model/index.js';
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

function made(store: Store, tableId: string, index = 1): (string | undefined)[] {
  const c = store.getSchema().tables.find((t) => t.id === tableId)?.columns[index] as Column;
  return [c.physicalName, c.logicalName, c.comment];
}

/** 회원(번호 PK) → 주문 비식별 관계 하나 */
function memberOrders(key: Partial<Column>, tableLogicalName: string | undefined = '회원'): Store {
  const store = createStore(
    schema([
      table(
        'member',
        [column('member', 'id', 'integer', { ...pk, ...key })],
        tableLogicalName === undefined ? {} : { logicalName: tableLogicalName },
      ),
      table('orders', [column('orders', 'id', 'integer', pk)]),
    ]),
  );
  run(store, addRel('member', 'orders'));
  return store;
}

const KEY = { logicalName: '번호', comment: '회원을 구분하는 번호' };

describe('새 FK의 논리명과 설명', () => {
  it('회원.번호 → 회원 번호, 설명은 그대로 복사', () => {
    expect(made(memberOrders(KEY), 'orders')).toEqual([
      'member_id',
      '회원 번호',
      '회원을 구분하는 번호',
    ]);
  });

  it.each([
    ['이미 테이블 논리명으로 시작(띄어 씀)', '회원 번호', '회원', '회원 번호'],
    ['이미 테이블 논리명으로 시작(붙여 씀)', '회원번호', '회원', '회원번호'],
    ['영문은 대소문자를 보지 않는다', 'member No', 'Member', 'member No'],
    ['테이블 논리명이 없으면 컬럼 논리명 그대로', '번호', undefined, '번호'],
  ])('%s', (_, logicalName, tableName, expected) => {
    const store = createStore(
      schema([
        table(
          'member',
          [column('member', 'id', 'integer', { ...pk, logicalName })],
          tableName === undefined ? {} : { logicalName: tableName },
        ),
        table('orders', [column('orders', 'id', 'integer', pk)]),
      ]),
    );
    run(store, addRel('member', 'orders'));
    expect(made(store, 'orders')[1]).toBe(expected);
  });

  it('부모 컬럼에 논리명·설명이 없으면 키를 만들지 않는다', () => {
    const c = memberOrders({}).getSchema().tables[1]?.columns[1] as Column;
    expect('logicalName' in c).toBe(false);
    expect('comment' in c).toBe(false);
  });

  it('자기 참조는 부모 컬럼 논리명 그대로', () => {
    const store = memberOrders(KEY);
    run(store, addRel('member', 'member'));
    expect(made(store, 'member')).toEqual(['parent_id', '번호', '회원을 구분하는 번호']);
  });

  it('받은 키를 손자에게 넘길 때는 앞말을 또 붙이지 않는다', () => {
    const store = createStore(
      schema([
        table('member', [column('member', 'id', 'integer', { ...pk, ...KEY })], {
          logicalName: '회원',
        }),
        table('orders', [column('orders', 'no', 'integer', { ...pk, logicalName: '번호' })], {
          logicalName: '주문',
        }),
        table('item', [], { logicalName: '주문 항목' }),
      ]),
    );
    run(store, addRel('member', 'orders', true));
    run(store, addRel('orders', 'item', true));
    const item = store.getSchema().tables[2]?.columns ?? [];
    expect(item.map((c) => [c.physicalName, c.logicalName])).toEqual([
      ['orders_no', '주문 번호'],
      ['member_id', '회원 번호'],
    ]);
  });

  it('자식 컬럼을 생략한 .erd rel 줄도 같은 이름을 쓴다', () => {
    const { schema: parsed, errors } = parseErd(
      [
        'erd 1',
        'table member "회원" {',
        '  id "번호" integer [pk]',
        '}',
        'table orders "주문" {',
        '  id integer [pk]',
        '}',
        'rel member ||..o{ orders',
        '',
      ].join('\n'),
    );
    expect(errors).toEqual([]);
    expect(parsed.tables[0]?.columns[0]?.logicalName).toBe('번호');
    expect(parsed.tables[1]?.columns[1]?.logicalName).toBe('회원 번호');
  });
});

describe('부모를 바꾸면 논리명·설명이 따라간다', () => {
  const setKey = (set: object): Command => ({
    type: 'updateColumn',
    tableId: 'member',
    columnId: 'member.id',
    set,
  });
  const setTable = (set: object): Command => ({ type: 'updateTable', tableId: 'member', set });
  const setFk = (set: object): Command => ({
    type: 'updateColumn',
    tableId: 'orders',
    columnId: 'orders.member_id',
    set,
  });

  it('컬럼 논리명과 설명', () => {
    const store = memberOrders(KEY);
    run(store, setKey({ logicalName: '아이디', comment: '로그인 이름' }));
    expect(made(store, 'orders')).toEqual(['member_id', '회원 아이디', '로그인 이름']);
    store.undo();
    expect(made(store, 'orders')).toEqual(['member_id', '회원 번호', '회원을 구분하는 번호']);
  });

  it('설명만 새로 적거나 지워도 따라간다', () => {
    const store = memberOrders({ logicalName: '번호' });
    run(store, setKey({ comment: '설명' }));
    expect(made(store, 'orders')[2]).toBe('설명');
    run(store, setKey({ comment: undefined }));
    expect(made(store, 'orders')[2]).toBe(undefined);
  });

  it('테이블 논리명만 바꾸면 컬럼명은 그대로고 논리명이 바뀐다', () => {
    const store = memberOrders(KEY);
    run(store, setTable({ logicalName: '고객' }));
    expect(made(store, 'orders').slice(0, 2)).toEqual(['member_id', '고객 번호']);
    run(store, setTable({ logicalName: undefined }));
    expect(made(store, 'orders')[1]).toBe('번호');
  });

  it('직접 고친 논리명과 설명은 그대로 둔다', () => {
    const store = memberOrders(KEY);
    run(store, setFk({ logicalName: '구매자', comment: '산 사람' }));
    run(store, setKey({ logicalName: '아이디', comment: '로그인 이름' }));
    run(store, setTable({ logicalName: '고객' }));
    expect(made(store, 'orders')).toEqual(['member_id', '구매자', '산 사람']);
  });

  it('예전 규칙으로 복사한 논리명(번호)은 앞말 없이 따라간다', () => {
    const store = memberOrders(KEY);
    run(store, setFk({ logicalName: '번호' }));
    run(store, setTable({ logicalName: '고객' }));
    expect(made(store, 'orders')[1]).toBe('번호');
    run(store, setKey({ logicalName: '아이디' }));
    expect(made(store, 'orders')[1]).toBe('아이디');
  });
});
