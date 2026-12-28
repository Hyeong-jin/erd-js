// AC-CORE-012 ~ AC-CORE-018 (REQ-CORE-013~019, design.md §6) — 모델 일관성 엔진.
// 모든 판정은 실제 명령 계층(createStore → execute)으로 하고, 단계마다 실행 취소 한 번이 바로 앞 상태로 돌아가는지 본다.
import { describe, expect, it } from 'vitest';
import {
  createStore,
  isForeignKey,
  loadSchema,
  ownedRelationshipIds,
  serializeJsonSchema,
} from '../../src/model/index.js';
import type {
  ChangeEvent,
  Column,
  Command,
  Relationship,
  Store,
  Table,
} from '../../src/model/index.js';
import { deepDiff } from '../support/deep-diff.js';
import { column, columnKeys, rel, schema, table } from '../commands/fixtures.js';

/** 명령을 실행하고 성공을 확인한다. 실행 취소 한 번이 바로 앞 상태로, 다시 실행이 실행 직후 상태로 돌아가는지도 본다 */
function step(store: Store, command: Command): ChangeEvent {
  const before = store.getSchema();
  const result = store.execute(command);
  if (!result.ok) throw new Error(`rejected: ${result.reason.code} ${result.reason.message}`);
  const after = store.getSchema();
  expect(result.event).not.toBeNull();
  store.undo();
  expect(deepDiff(store.getSchema(), before)).toEqual([]);
  store.redo();
  expect(deepDiff(store.getSchema(), after)).toEqual([]);
  return result.event as ChangeEvent;
}

function col(store: Store, tableId: string, columnId: string): Column | undefined {
  return store
    .getSchema()
    .tables.find((t) => t.id === tableId)
    ?.columns.find((c) => c.id === columnId);
}

function relOf(store: Store, id: string): Relationship {
  const found = store.getSchema().relationships.find((r) => r.id === id);
  if (found === undefined) throw new Error(`relationship ${id} missing`);
  return found;
}

function tableOf(store: Store, id: string): Table {
  const found = store.getSchema().tables.find((t) => t.id === id);
  if (found === undefined) throw new Error(`table ${id} missing`);
  return found;
}

function newRel(
  id: string,
  parentTableId: string,
  childTableId: string,
  options: Partial<Extract<Command, { type: 'addRelationship' }>['relationship']> = {},
): Command {
  return {
    type: 'addRelationship',
    relationship: {
      id,
      parentTableId,
      childTableId,
      identifying: false,
      parentCardinality: 'one',
      childCardinality: 'zeroOrMany',
      ...options,
    },
  };
}

const pk = { primaryKey: true, nullable: false } as const;

describe('AC-CORE-012 관계 만들기와 연결 (REQ-CORE-013)', () => {
  it('부모 ord PK (order_id BIGINT, line_no INT), 자식에 ord_order_id BIGINT만 있으면 ord_line_no만 새로 생기고 소유는 ord_line_no 하나', () => {
    const store = createStore(
      schema([
        table('ord', [
          column('ord', 'order_id', 'BIGINT', pk),
          column('ord', 'line_no', 'INT', pk),
        ]),
        table('item', [
          column('item', 'item_id', 'BIGINT', pk),
          column('item', 'ord_order_id', 'BIGINT', { nullable: false }),
        ]),
      ]),
    );
    const event = step(store, newRel('r', 'ord', 'item'));
    const item = tableOf(store, 'item');
    expect(item.columns.map((c) => c.physicalName)).toEqual([
      'item_id',
      'ord_order_id',
      'ord_line_no',
    ]);
    expect(item.columns.filter((c) => c.physicalName === 'ord_order_id')).toHaveLength(1);
    expect(col(store, 'item', 'item.ord_line_no')).toMatchObject({
      dataType: 'INT',
      nullable: false,
    });
    const r = relOf(store, 'r');
    expect(r.childColumnIds).toEqual(['item.ord_order_id', 'item.ord_line_no']);
    expect(r.ownedChildColumnIds).toEqual(['item.ord_line_no']);
    expect(columnKeys(event, 'added')).toEqual(['item/item.ord_line_no']);
  });
});

describe('AC-CORE-013 식별 전환 (REQ-CORE-014)', () => {
  it('(가) 비식별 → 식별: 두 FK가 자식 PK·NOT NULL. 다시 비식별: PK에서 빠지고 컬럼은 남는다', () => {
    const store = createStore(
      schema([
        table('p', [column('p', 'a', 'INT', pk), column('p', 'b', 'INT', pk)]),
        table('c', [column('c', 'id', 'INT', pk)]),
      ]),
    );
    step(store, newRel('r', 'p', 'c', { parentCardinality: 'zeroOrOne' }));
    expect(col(store, 'c', 'c.p_a')).toMatchObject({ primaryKey: false, nullable: true });

    step(store, { type: 'updateRelationship', relationshipId: 'r', set: { identifying: true } });
    expect(col(store, 'c', 'c.p_a')).toMatchObject({ primaryKey: true, nullable: false });
    expect(col(store, 'c', 'c.p_b')).toMatchObject({ primaryKey: true, nullable: false });

    step(store, { type: 'updateRelationship', relationshipId: 'r', set: { identifying: false } });
    expect(col(store, 'c', 'c.p_a')?.primaryKey).toBe(false);
    expect(col(store, 'c', 'c.p_b')?.primaryKey).toBe(false);
    expect(tableOf(store, 'c').columns.map((c) => c.id)).toEqual(['c.id', 'c.p_a', 'c.p_b']);
    expect(relOf(store, 'r').childColumnIds).toEqual(['c.p_a', 'c.p_b']);
  });

  it('(나) 두 식별 관계가 함께 쓰는 k: R1 비식별 → k는 PK에 남음, R1 zeroOrOne → k NOT NULL, R2 비식별 → k가 PK에서 빠짐', () => {
    const store = createStore(
      schema(
        [
          table('p1', [column('p1', 'k', 'BIGINT', pk)]),
          table('p2', [column('p2', 'k', 'BIGINT', pk)]),
          table('c', [column('c', 'k', 'BIGINT', pk), column('c', 'id', 'INT', pk)]),
        ],
        [
          rel('p1', ['p1.k'], 'c', ['c.k'], { id: 'R1', identifying: true }),
          rel('p2', ['p2.k'], 'c', ['c.k'], {
            id: 'R2',
            identifying: true,
            ownedChildColumnIds: [],
          }),
        ],
      ),
    );
    step(store, { type: 'updateRelationship', relationshipId: 'R1', set: { identifying: false } });
    expect(col(store, 'c', 'c.k')).toMatchObject({ primaryKey: true, nullable: false });

    step(store, {
      type: 'updateRelationship',
      relationshipId: 'R1',
      set: { parentCardinality: 'zeroOrOne' },
    });
    expect(col(store, 'c', 'c.k')).toMatchObject({ primaryKey: true, nullable: false });

    step(store, { type: 'updateRelationship', relationshipId: 'R2', set: { identifying: false } });
    expect(col(store, 'c', 'c.k')?.primaryKey).toBe(false);
    expect(col(store, 'c', 'c.k')?.nullable).toBe(false);
  });
});

describe('AC-CORE-014 부모 PK 변경의 연쇄 (REQ-CORE-015)', () => {
  // A → B(식별), B → C(식별), B → D(비식별). FK 컬럼은 모두 관계 만들기 규칙으로 만든다.
  // 새 FK 이름(REQ-CORE-013 개정): b.a_code(a 고유 키, 이미 a_로 시작해 그대로), c·d.b_no(b 고유 키, 같은 이유), c·d.a_code(b가 받은 키라 이름 그대로)
  function chain(): Store {
    const store = createStore(
      schema([
        table('a', [column('a', 'a_code', 'VARCHAR', { ...pk, length: 10 })]),
        table('b', [column('b', 'b_no', 'INT', pk)]),
        table('c', [column('c', 'c_no', 'INT', pk)]),
        table('d', [column('d', 'd_id', 'INT', pk)]),
      ]),
    );
    for (const command of [
      newRel('ab', 'a', 'b', { identifying: true }),
      newRel('bc', 'b', 'c', { identifying: true }),
      newRel('bd', 'b', 'd'),
    ]) {
      expect(store.execute(command).ok).toBe(true);
    }
    return store;
  }

  it('길이 변경 → B, C, D 반영. PK 추가 → B, C, D에 새 FK와 관계 컬럼 목록. PK에서 빼면 원래대로', () => {
    const store = chain();
    expect(relOf(store, 'bc').childColumnIds).toEqual(['c.b_no', 'c.a_code']);
    expect(relOf(store, 'bd').childColumnIds).toEqual(['d.b_no', 'd.a_code']);

    const lengthEvent = step(store, {
      type: 'updateColumn',
      tableId: 'a',
      columnId: 'a.a_code',
      set: { length: 20 },
    });
    for (const [t, c] of [
      ['b', 'b.a_code'],
      ['c', 'c.a_code'],
      ['d', 'd.a_code'],
    ] as const) {
      expect(col(store, t, c)).toMatchObject({ dataType: 'VARCHAR', length: 20 });
    }
    expect(columnKeys(lengthEvent, 'updated').sort()).toEqual(
      ['a/a.a_code', 'b/b.a_code', 'c/c.a_code', 'd/d.a_code'].sort(),
    );

    const afterLength = store.getSchema();
    step(store, {
      type: 'addColumn',
      tableId: 'a',
      column: { id: 'a.a_ver', physicalName: 'a_ver', dataType: 'INT', ...pk },
    });
    expect(relOf(store, 'ab')).toMatchObject({
      parentColumnIds: ['a.a_code', 'a.a_ver'],
      childColumnIds: ['b.a_code', 'b.a_ver'],
    });
    expect(col(store, 'b', 'b.a_ver')).toMatchObject({ primaryKey: true, nullable: false });
    // C는 B의 PK를 거쳐 받는다.
    expect(relOf(store, 'bc').parentColumnIds).toEqual(['b.b_no', 'b.a_code', 'b.a_ver']);
    expect(relOf(store, 'bc').childColumnIds).toEqual(['c.b_no', 'c.a_code', 'c.a_ver']);
    expect(col(store, 'c', 'c.a_ver')).toMatchObject({ primaryKey: true, nullable: false });
    expect(relOf(store, 'bd').childColumnIds).toEqual(['d.b_no', 'd.a_code', 'd.a_ver']);
    expect(col(store, 'd', 'd.a_ver')).toMatchObject({ primaryKey: false, nullable: false });

    step(store, {
      type: 'updateColumn',
      tableId: 'a',
      columnId: 'a.a_ver',
      set: { primaryKey: false },
    });
    for (const t of ['b', 'c', 'd'])
      expect(tableOf(store, t).columns.some((c) => c.id === `${t}.a_ver`)).toBe(false);
    const now = store.getSchema();
    expect(deepDiff(now.relationships, afterLength.relationships)).toEqual([]);
    for (const t of ['b', 'c', 'd'])
      expect(
        deepDiff(
          tableOf(store, t),
          afterLength.tables.find((x) => x.id === t),
        ),
      ).toEqual([]);
  });

  it('updateColumn으로 기존 컬럼을 PK로 바꿔도 같은 연쇄가 일어난다', () => {
    const store = chain();
    expect(
      store.execute({
        type: 'addColumn',
        tableId: 'a',
        column: {
          id: 'a.rev',
          physicalName: 'rev',
          dataType: 'INT',
          nullable: false,
          primaryKey: false,
        },
      }).ok,
    ).toBe(true);
    // PK가 아닌 컬럼 추가에는 연쇄가 없다.
    expect(relOf(store, 'ab').parentColumnIds).toEqual(['a.a_code']);
    step(store, {
      type: 'updateColumn',
      tableId: 'a',
      columnId: 'a.rev',
      set: { primaryKey: true },
    });
    expect(relOf(store, 'bc').childColumnIds).toEqual(['c.b_no', 'c.a_code', 'c.a_rev']);
    expect(relOf(store, 'bd').childColumnIds).toEqual(['d.b_no', 'd.a_code', 'd.a_rev']);
  });

  it('부모 PK 컬럼을 지우면 이어진 FK 컬럼과 관계 컬럼 쌍도 함께 빠진다', () => {
    const store = chain();
    step(store, {
      type: 'addColumn',
      tableId: 'a',
      column: { id: 'a.a_ver', physicalName: 'a_ver', dataType: 'INT', ...pk },
    });
    step(store, { type: 'removeColumn', tableId: 'a', columnId: 'a.a_ver' });
    expect(relOf(store, 'ab').parentColumnIds).toEqual(['a.a_code']);
    expect(relOf(store, 'bc').childColumnIds).toEqual(['c.b_no', 'c.a_code']);
    expect(tableOf(store, 'd').columns.map((c) => c.id)).toEqual(['d.d_id', 'd.b_no', 'd.a_code']);
  });

  it('J1: 관계가 참조하는 PK가 아닌 부모 컬럼의 타입을 바꾸면 자식 FK가 따라 바뀐다', () => {
    const store = createStore(
      schema(
        [
          table('p', [
            column('p', 'id', 'INT', pk),
            column('p', 'code', 'VARCHAR', { length: 8, nullable: false, unique: true }),
          ]),
          table('c', [
            column('c', 'id', 'INT', pk),
            column('c', 'p_code', 'VARCHAR', { length: 8, nullable: false }),
          ]),
        ],
        [rel('p', ['p.code'], 'c', ['c.p_code'], { id: 'r' })],
      ),
    );
    const event = step(store, {
      type: 'updateColumn',
      tableId: 'p',
      columnId: 'p.code',
      set: { dataType: 'CHAR', length: 12 },
    });
    expect(col(store, 'p', 'p.code')?.primaryKey).toBe(false);
    expect(col(store, 'c', 'c.p_code')).toMatchObject({ dataType: 'CHAR', length: 12 });
    expect(columnKeys(event, 'updated')).toEqual(['p/p.code', 'c/c.p_code']);
  });
});

describe('AC-CORE-015 관계·테이블 삭제와 소유권 이전 (REQ-CORE-016)', () => {
  const parentA = table('a', [column('a', 'a_id', 'BIGINT', pk)]);

  it('(1) 소유 컬럼은 관계를 지우면 함께 사라진다', () => {
    const store = createStore(schema([parentA, table('b', [column('b', 'b_id', 'INT', pk)])]));
    expect(store.execute(newRel('R', 'a', 'b')).ok).toBe(true);
    expect(col(store, 'b', 'b.a_id')).toBeDefined();
    const event = step(store, { type: 'removeRelationship', relationshipId: 'R' });
    expect(col(store, 'b', 'b.a_id')).toBeUndefined();
    expect(columnKeys(event, 'removed')).toEqual(['b/b.a_id']);
  });

  it('(2) 연결 컬럼은 남고 FK가 아닌 것으로 조회된다', () => {
    const store = createStore(
      schema([
        parentA,
        table('b', [
          column('b', 'b_id', 'INT', pk),
          column('b', 'a_id', 'BIGINT', { nullable: false }),
        ]),
      ]),
    );
    expect(store.execute(newRel('R', 'a', 'b')).ok).toBe(true);
    expect(relOf(store, 'R').ownedChildColumnIds).toEqual([]);
    step(store, { type: 'removeRelationship', relationshipId: 'R' });
    expect(col(store, 'b', 'b.a_id')).toBeDefined();
    expect(isForeignKey(store.getIndex(), 'b.a_id')).toBe(false);
  });

  function unified(): Store {
    const store = createStore(
      schema([
        table('p', [column('p', 'p_id', 'BIGINT', pk)]),
        table('q', [column('q', 'p_id', 'BIGINT', pk)]),
        table('c', [column('c', 'c_id', 'INT', pk)]),
      ]),
    );
    expect(store.execute(newRel('X', 'p', 'c')).ok).toBe(true);
    // 규칙으로 만든 Q → C는 새 FK 이름(REQ-CORE-013 개정)으로 C.q_p_id를 만든다(뿌리도 p.p_id ≠ q.p_id로 다르다).
    // 이 기준의 Given("Y가 C.p_id에 연결")은 자식 컬럼을 지정해 만든다(REQ-REL-005, 지정한 컬럼은 연결)
    expect(store.execute(newRel('Y', 'q', 'c', { childColumnIds: ['c.p_id'] })).ok).toBe(true);
    expect(relOf(store, 'X').ownedChildColumnIds).toBeUndefined();
    expect(relOf(store, 'Y').ownedChildColumnIds).toEqual([]);
    return store;
  }

  it('(3a) X 삭제 → C.p_id는 남고 소유가 Y로 넘어감(필드는 정규화로 생략). Y 삭제 → C.p_id 사라짐', () => {
    const store = unified();
    step(store, { type: 'removeRelationship', relationshipId: 'X' });
    expect(col(store, 'c', 'c.p_id')).toBeDefined();
    expect(ownedRelationshipIds(store.getIndex(), 'c.p_id')).toEqual(['Y']);
    expect('ownedChildColumnIds' in relOf(store, 'Y')).toBe(false);
    step(store, { type: 'removeRelationship', relationshipId: 'Y' });
    expect(col(store, 'c', 'c.p_id')).toBeUndefined();
  });

  it('(3b) Y 삭제 → C.p_id는 남고 X 소유 그대로. X 삭제 → C.p_id 사라짐', () => {
    const store = unified();
    step(store, { type: 'removeRelationship', relationshipId: 'Y' });
    expect(col(store, 'c', 'c.p_id')).toBeDefined();
    expect('ownedChildColumnIds' in relOf(store, 'X')).toBe(false);
    expect(ownedRelationshipIds(store.getIndex(), 'c.p_id')).toEqual(['X']);
    step(store, { type: 'removeRelationship', relationshipId: 'X' });
    expect(col(store, 'c', 'c.p_id')).toBeUndefined();
  });

  it('(4) 부모 테이블 삭제 → 관계와 소유 FK가 사라지고 자식의 다른 컬럼 2개는 남는다', () => {
    const store = createStore(
      schema([parentA, table('b', [column('b', 'b_id', 'INT', pk), column('b', 'memo', 'TEXT')])]),
    );
    expect(store.execute(newRel('R', 'a', 'b')).ok).toBe(true);
    const event = step(store, { type: 'removeTable', tableId: 'a' });
    expect(store.getSchema().relationships).toEqual([]);
    expect(tableOf(store, 'b').columns.map((c) => c.id)).toEqual(['b.b_id', 'b.memo']);
    expect(event.relationships.removed).toEqual(['R']);
    expect(columnKeys(event, 'removed')).toEqual(['b/b.a_id']);
  });

  it('자식 테이블 삭제는 그 테이블 안 컬럼을 따로 지우지 않는다(이벤트에 테이블 하나)', () => {
    const store = createStore(schema([parentA, table('b', [column('b', 'b_id', 'INT', pk)])]));
    expect(store.execute(newRel('R', 'a', 'b')).ok).toBe(true);
    const event = step(store, { type: 'removeTable', tableId: 'b' });
    expect(event.tables.removed).toEqual(['b']);
    expect(columnKeys(event, 'removed')).toEqual([]);
  });

  it('식별 관계를 지우면 소유 FK가 사라지고, 그 FK를 부모 컬럼으로 쓰던 손자 관계에서도 이어진 FK가 빠진다', () => {
    const store = createStore(
      schema([
        parentA,
        table('b', [column('b', 'b_no', 'INT', pk)]),
        table('c', [column('c', 'c_no', 'INT', pk)]),
      ]),
    );
    expect(store.execute(newRel('ab', 'a', 'b', { identifying: true })).ok).toBe(true);
    expect(store.execute(newRel('bc', 'b', 'c', { identifying: true })).ok).toBe(true);
    expect(relOf(store, 'bc').childColumnIds).toEqual(['c.b_no', 'c.a_id']);
    step(store, { type: 'removeRelationship', relationshipId: 'ab' });
    expect(tableOf(store, 'b').columns.map((c) => c.id)).toEqual(['b.b_no']);
    expect(tableOf(store, 'c').columns.map((c) => c.id)).toEqual(['c.c_no', 'c.b_no']);
    expect(relOf(store, 'bc')).toMatchObject({
      parentColumnIds: ['b.b_no'],
      childColumnIds: ['c.b_no'],
    });
  });
});

// REQ-CORE-017 개정(사용자 결정 2026-11-18): 부모 이름을 바꾸면 규칙 이름 그대로인 소유 FK만 따라가고, 사용자가 바꾼 이름은 그대로다.
describe('AC-CORE-016 부모 이름 변경의 FK 이름 따라가기 (REQ-CORE-017)', () => {
  it('부모 PK의 물리명·논리명을 바꾸면 규칙 이름인 FK는 따라가고 사용자가 지은 FK와 관계는 그대로다', () => {
    const store = createStore(
      schema(
        [
          table('member', [
            column('member', 'member_id', 'BIGINT', { ...pk, logicalName: '회원 ID' }),
          ]),
          table('orders', [
            column('orders', 'order_id', 'BIGINT', pk),
            column('orders', 'member_id', 'BIGINT', { nullable: false, logicalName: '회원 ID' }),
            column('orders', 'referrer_id', 'BIGINT', { nullable: true, logicalName: '추천인' }),
          ]),
        ],
        [
          rel('member', ['member.member_id'], 'orders', ['orders.member_id'], { id: 'buyer' }),
          rel('member', ['member.member_id'], 'orders', ['orders.referrer_id'], {
            id: 'referrer',
            parentCardinality: 'zeroOrOne',
          }),
        ],
      ),
    );
    const before = store.getSchema();
    const event = step(store, {
      type: 'updateColumn',
      tableId: 'member',
      columnId: 'member.member_id',
      set: { physicalName: 'mem_no', logicalName: '회원 번호' },
    });
    // orders.member_id는 옛 이름의 규칙 결과(member_id, 접두사 건너뛰기)·옛 논리명과 같아 새 규칙 결과 member_mem_no·회원 번호로 바뀐다.
    // orders.referrer_id(추천인)는 규칙 결과와 달라 사용자가 지은 이름으로 보고 그대로 둔다
    expect(columnKeys(event, 'updated')).toEqual([
      'member/member.member_id',
      'orders/orders.member_id',
    ]);
    expect(
      tableOf(store, 'orders').columns.map((c) => [c.id, c.physicalName, c.logicalName]),
    ).toEqual([
      ['orders.order_id', 'order_id', undefined],
      ['orders.member_id', 'member_mem_no', '회원 번호'],
      ['orders.referrer_id', 'referrer_id', '추천인'],
    ]);
    expect(deepDiff(store.getSchema().relationships, before.relationships)).toEqual([]);
  });
});

describe('AC-CORE-017 NULL과 카디널리티 양방향 동기화 (REQ-CORE-018)', () => {
  it('(가) zeroOrOne → 둘 다 NULL 허용, FK 하나 NOT NULL → one·둘 다 NOT NULL, 식별 → PK·NOT NULL', () => {
    const store = createStore(
      schema([
        table('p', [column('p', 'a', 'INT', pk), column('p', 'b', 'INT', pk)]),
        table('c', [column('c', 'id', 'INT', pk)]),
      ]),
    );
    expect(store.execute(newRel('r', 'p', 'c')).ok).toBe(true);
    expect(col(store, 'c', 'c.p_a')?.nullable).toBe(false);

    const e1 = step(store, {
      type: 'updateRelationship',
      relationshipId: 'r',
      set: { parentCardinality: 'zeroOrOne' },
    });
    expect(col(store, 'c', 'c.p_a')?.nullable).toBe(true);
    expect(col(store, 'c', 'c.p_b')?.nullable).toBe(true);
    expect(e1.relationships.updated).toEqual(['r']);
    expect(columnKeys(e1, 'updated')).toEqual(['c/c.p_a', 'c/c.p_b']);

    step(store, {
      type: 'updateColumn',
      tableId: 'c',
      columnId: 'c.p_a',
      set: { nullable: false },
    });
    expect(relOf(store, 'r').parentCardinality).toBe('one');
    expect(col(store, 'c', 'c.p_a')?.nullable).toBe(false);
    expect(col(store, 'c', 'c.p_b')?.nullable).toBe(false);

    step(store, { type: 'updateRelationship', relationshipId: 'r', set: { identifying: true } });
    expect(col(store, 'c', 'c.p_a')).toMatchObject({ primaryKey: true, nullable: false });
    expect(col(store, 'c', 'c.p_b')).toMatchObject({ primaryKey: true, nullable: false });
  });

  it('FK 하나를 NULL 허용으로 바꾸면 관계가 zeroOrOne이 되고 같은 관계의 다른 FK도 NULL 허용이 된다', () => {
    const store = createStore(
      schema([
        table('p', [column('p', 'a', 'INT', pk), column('p', 'b', 'INT', pk)]),
        table('c', [column('c', 'id', 'INT', pk)]),
      ]),
    );
    expect(store.execute(newRel('r', 'p', 'c')).ok).toBe(true);
    step(store, { type: 'updateColumn', tableId: 'c', columnId: 'c.p_b', set: { nullable: true } });
    expect(relOf(store, 'r').parentCardinality).toBe('zeroOrOne');
    expect(col(store, 'c', 'c.p_a')?.nullable).toBe(true);
  });

  it('(나) 통합 컬럼 k: O를 zeroOrOne으로 → j는 NULL 허용, k는 NOT NULL, M은 one. JSON으로 다시 불러온 FK_NULL_RULE 0건', () => {
    const store = createStore(
      schema(
        [
          table('p', [column('p', 'k', 'INT', pk)]),
          table('q', [column('q', 'k', 'INT', pk), column('q', 'j', 'INT', pk)]),
          table('c', [
            column('c', 'id', 'INT', pk),
            column('c', 'k', 'INT', { nullable: false }),
            column('c', 'j', 'INT', { nullable: false }),
          ]),
        ],
        [
          rel('p', ['p.k'], 'c', ['c.k'], { id: 'M' }),
          rel('q', ['q.k', 'q.j'], 'c', ['c.k', 'c.j'], { id: 'O' }),
        ],
      ),
    );
    step(store, {
      type: 'updateRelationship',
      relationshipId: 'O',
      set: { parentCardinality: 'zeroOrOne' },
    });
    expect(col(store, 'c', 'c.j')?.nullable).toBe(true);
    expect(col(store, 'c', 'c.k')?.nullable).toBe(false);
    expect(relOf(store, 'M').parentCardinality).toBe('one');

    const loaded = loadSchema(serializeJsonSchema(store.getSchema()));
    expect(loaded.findings.filter((f) => f.code === 'FK_NULL_RULE')).toEqual([]);
    expect(loaded.findings).toEqual([]);
  });

  it('통합 컬럼의 NULL 변경은 그 컬럼을 소유한 비식별 관계에만 적용된다(SPEC-REL-001 결정 D3: 연결 관계 N은 그대로)', () => {
    const store = createStore(
      schema(
        [
          table('p', [column('p', 'k', 'INT', pk)]),
          table('q', [column('q', 'k', 'INT', pk)]),
          table('c', [column('c', 'id', 'INT', pk), column('c', 'k', 'INT', { nullable: false })]),
        ],
        [
          rel('p', ['p.k'], 'c', ['c.k'], { id: 'M' }),
          rel('q', ['q.k'], 'c', ['c.k'], { id: 'N', ownedChildColumnIds: [] }),
        ],
      ),
    );
    step(store, { type: 'updateColumn', tableId: 'c', columnId: 'c.k', set: { nullable: true } });
    expect(relOf(store, 'M').parentCardinality).toBe('zeroOrOne');
    expect(relOf(store, 'N').parentCardinality).toBe('one');
  });
});

describe('AC-CORE-018 식별 고리·자기 참조 거부 (REQ-CORE-019)', () => {
  it('세 거부는 이유를 담고 상태·기록·이벤트를 바꾸지 않는다. C → A 비식별은 성공한다', () => {
    const store = createStore(
      schema([
        table('a', [column('a', 'a_id', 'INT', pk)]),
        table('b', [column('b', 'b_id', 'INT', pk)]),
        table('c', [column('c', 'c_id', 'INT', pk)]),
      ]),
    );
    for (const command of [
      newRel('ab', 'a', 'b', { identifying: true }),
      newRel('bc', 'b', 'c', { identifying: true }),
      newRel('aa', 'a', 'a', { parentCardinality: 'zeroOrOne' }),
    ]) {
      expect(store.execute(command).ok).toBe(true);
    }
    expect(col(store, 'a', 'a.parent_a_id')).toBeDefined();
    const events: ChangeEvent[] = [];
    store.subscribe((e) => events.push(e));

    const attempts: [Command, string][] = [
      [newRel('ca', 'c', 'a', { identifying: true }), 'IDENTIFYING_CYCLE'],
      [
        { type: 'updateRelationship', relationshipId: 'aa', set: { identifying: true } },
        'IDENTIFYING_SELF_REFERENCE',
      ],
      [
        { type: 'updateColumn', tableId: 'c', columnId: 'c.b_id', set: { nullable: true } },
        'IDENTIFYING_FK_NULLABLE',
      ],
    ];
    for (const [command, code] of attempts) {
      const before = store.getSchema();
      const result = store.execute(command);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.reason.code).toBe(code);
        expect(result.reason.message.length).toBeGreaterThan(0);
      }
      expect(store.getSchema()).toBe(before);
    }
    expect(events).toEqual([]);

    expect(step(store, newRel('ca', 'c', 'a')).relationships.added).toEqual(['ca']);
    // 실행 취소 기록: 성공한 명령 4개(관계 셋 + C → A)만 있다.
    let undone = 0;
    while (store.undo() !== null) undone++;
    expect(undone).toBe(4);
  });

  it('식별 자기 참조 만들기와, 고리를 만드는 비식별 → 식별 전환도 거부한다', () => {
    const store = createStore(
      schema([
        table('a', [column('a', 'a_id', 'INT', pk)]),
        table('b', [column('b', 'b_id', 'INT', pk)]),
      ]),
    );
    expect(store.execute(newRel('ab', 'a', 'b', { identifying: true })).ok).toBe(true);
    expect(store.execute(newRel('ba', 'b', 'a')).ok).toBe(true);
    const self = store.execute(newRel('aa', 'a', 'a', { identifying: true }));
    expect(self.ok ? '' : self.reason.code).toBe('IDENTIFYING_SELF_REFERENCE');
    const flip = store.execute({
      type: 'updateRelationship',
      relationshipId: 'ba',
      set: { identifying: true },
    });
    expect(flip.ok ? '' : flip.reason.code).toBe('IDENTIFYING_CYCLE');
  });
});
