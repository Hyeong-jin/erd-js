// SPEC-REL-001 M3 작업 2 — 재연결·대응 변경·뒤집기 명령 (REQ-REL-007·008·009, design.md §4.3~§4.5, AC-REL-007·008·009, AC-REL-016 (6)).
import { describe, expect, it } from 'vitest';
import { createStore, ownedColumnIds } from '../../src/model/index.js';
import type { Column, Command, Relationship, Schema, Store } from '../../src/model/index.js';
import { column, rel, schema, table } from '../commands/fixtures.js';
import { deepDiff } from '../support/deep-diff.js';

const pk = { primaryKey: true, nullable: false } as const;

/** 명령을 실행하고 한 단계 되돌리기·다시 하기를 확인한다 */
function run(store: Store, command: Command): void {
  const before = store.getSchema();
  const result = store.execute(command);
  if (!result.ok) throw new Error(`rejected: ${result.reason.code} ${result.reason.message}`);
  const after = store.getSchema();
  store.undo();
  expect(deepDiff(store.getSchema(), before)).toEqual([]);
  store.redo();
  expect(deepDiff(store.getSchema(), after)).toEqual([]);
}

/** 거부되고 모델이 그대로인지 확인하고 이유 문장을 돌려준다 */
function rejected(store: Store, command: Command): string {
  const before = store.getSchema();
  const result = store.execute(command);
  expect(result.ok).toBe(false);
  expect(deepDiff(store.getSchema(), before)).toEqual([]);
  return result.ok ? '' : result.reason.message;
}

function relById(s: Schema, id: string): Relationship {
  const found = s.relationships.find((r) => r.id === id);
  if (found === undefined) throw new Error(`no relationship ${id}`);
  return found;
}

function columnsOf(s: Schema, tableId: string): Column[] {
  return s.tables.find((t) => t.id === tableId)?.columns ?? [];
}

function columnOf(s: Schema, tableId: string, columnId: string): Column | undefined {
  return columnsOf(s, tableId).find((c) => c.id === columnId);
}

function addRel(
  id: string,
  parentTableId: string,
  childTableId: string,
  extra: { identifying?: boolean; childColumnIds?: (string | null)[] } = {},
): Command {
  return {
    type: 'addRelationship',
    relationship: {
      id,
      parentTableId,
      childTableId,
      identifying: extra.identifying ?? false,
      parentCardinality: 'one',
      childCardinality: 'zeroOrMany',
      ...(extra.childColumnIds === undefined ? {} : { childColumnIds: extra.childColumnIds }),
    },
  };
}

function ok(store: Store, command: Command): void {
  const result = store.execute(command);
  if (!result.ok) throw new Error(`rejected: ${result.reason.code} ${result.reason.message}`);
}

/** AC-REL-007 Given (가)~(라): p1 → c(소유 c.p1_id를 p1_ref로 이름 바꿈), 그리고 c2·p3·np */
function given007(): Store {
  const store = createStore(
    schema([
      table('p1', [column('p1', 'id', 'INT', pk)]),
      table('c', [column('c', 'cid', 'INT', pk)]),
      table('c2', [column('c2', 'cid', 'INT', pk)]),
      table('p3', [column('p3', 'id', 'BIGINT', pk)]),
      table('np', [column('np', 'x', 'INT')]),
    ]),
  );
  ok(store, addRel('r', 'p1', 'c'));
  ok(store, {
    type: 'updateColumn',
    tableId: 'c',
    columnId: 'c.p1_id',
    set: { physicalName: 'p1_ref' },
  });
  return store;
}

describe('AC-REL-007 재연결 (REQ-REL-007)', () => {
  it('(가) 자식 끝을 c2로: ID·배열 위치 그대로, c2에 새 소유 c2.p1_id, c.p1_ref는 지워진다', () => {
    const store = given007();
    run(store, { type: 'reconnectRelationship', id: 'r', end: 'child', tableId: 'c2' });
    const s = store.getSchema();
    const r = relById(s, 'r');
    expect([r.childTableId, r.childColumnIds, ownedColumnIds(r)]).toEqual([
      'c2',
      ['c2.p1_id'],
      ['c2.p1_id'],
    ]);
    expect(s.relationships.map((x) => x.id)).toEqual(['r']);
    expect(columnsOf(s, 'c').map((c) => c.id)).toEqual(['c.cid']);
  });

  it('(나) 부모 끝을 p3으로: 소유 컬럼 이름 p1_ref와 ID 그대로, 타입이 BIGINT', () => {
    const store = given007();
    run(store, { type: 'reconnectRelationship', id: 'r', end: 'parent', tableId: 'p3' });
    const s = store.getSchema();
    const r = relById(s, 'r');
    expect([r.parentTableId, r.parentColumnIds, r.childColumnIds]).toEqual([
      'p3',
      ['p3.id'],
      ['c.p1_id'],
    ]);
    expect(columnOf(s, 'c', 'c.p1_id')).toMatchObject({
      physicalName: 'p1_ref',
      dataType: 'BIGINT',
    });
    expect(ownedColumnIds(r)).toEqual(['c.p1_id']);
  });

  it('(라) 부모 끝을 PK가 없는 np로: 거부(새 부모에 PK가 없다는 이유), 모델 그대로', () => {
    const store = given007();
    const reason = rejected(store, {
      type: 'reconnectRelationship',
      id: 'r',
      end: 'parent',
      tableId: 'np',
    });
    expect(reason).toMatch(/no primary key/);
  });

  it('(다) 연결 c.p1_id인 관계의 부모 끝을 p4(VARCHAR(20))로: c.p1_id는 그대로 남고 새 소유 c.p4_id', () => {
    const store = createStore(
      schema([
        table('p1', [column('p1', 'id', 'INT', pk)]),
        table('c', [
          column('c', 'cid', 'INT', pk),
          column('c', 'p1_id', 'INT', { nullable: false }),
        ]),
        table('p4', [column('p4', 'id', 'VARCHAR', { ...pk, length: 20 })]),
      ]),
    );
    ok(store, addRel('r', 'p1', 'c'));
    expect(ownedColumnIds(relById(store.getSchema(), 'r'))).toEqual([]);
    run(store, { type: 'reconnectRelationship', id: 'r', end: 'parent', tableId: 'p4' });
    const s = store.getSchema();
    const r = relById(s, 'r');
    expect([r.childColumnIds, ownedColumnIds(r)]).toEqual([['c.p4_id'], ['c.p4_id']]);
    expect(columnOf(s, 'c', 'c.p1_id')).toMatchObject({ dataType: 'INT', nullable: false });
    expect(columnOf(s, 'c', 'c.p4_id')).toMatchObject({
      physicalName: 'p4_id',
      dataType: 'VARCHAR',
      length: 20,
      nullable: false,
    });
  });

  it('자식 끝 columnIds: 고른 컬럼은 연결, null은 새 소유 컬럼, 사전 검사가 거부하면 모델 그대로', () => {
    const store = given007();
    ok(store, {
      type: 'addColumn',
      tableId: 'c2',
      column: {
        id: 'c2.ref',
        physicalName: 'ref',
        dataType: 'INT',
        nullable: true,
        primaryKey: false,
      },
    });
    ok(store, {
      type: 'addColumn',
      tableId: 'c2',
      column: {
        id: 'c2.label',
        physicalName: 'label',
        dataType: 'TEXT',
        nullable: true,
        primaryKey: false,
      },
    });
    const command = (columnIds: (string | null)[]): Command => ({
      type: 'reconnectRelationship',
      id: 'r',
      end: 'child',
      tableId: 'c2',
      columnIds,
    });
    expect(rejected(store, command(['c2.label']))).toMatch(/differs in type/);
    expect(rejected(store, command(['c2.cid']))).toMatch(/primary key column/);
    expect(rejected(store, command([]))).toMatch(/Expected 1/);
    run(store, command(['c2.ref']));
    const r = relById(store.getSchema(), 'r');
    expect([r.childColumnIds, ownedColumnIds(r)]).toEqual([['c2.ref'], []]);
    store.undo();
    run(store, command([null]));
    expect(relById(store.getSchema(), 'r').childColumnIds).toEqual(['c2.p1_id']);
  });

  it('같은 끝 테이블로의 재연결은 바뀌는 것이 없다', () => {
    const store = given007();
    const before = store.getSchema();
    ok(store, { type: 'reconnectRelationship', id: 'r', end: 'child', tableId: 'c' });
    ok(store, { type: 'reconnectRelationship', id: 'r', end: 'parent', tableId: 'p1' });
    expect(deepDiff(store.getSchema(), before)).toEqual([]);
  });

  it('식별 관계를 자기 참조나 고리로 만드는 재연결, 없는 관계·테이블, 잘못된 끝은 거부', () => {
    const store = createStore(
      schema([
        table('p', [column('p', 'id', 'INT', pk)]),
        table('c', [column('c', 'cid', 'INT', pk)]),
        table('d', [column('d', 'did', 'INT', pk)]),
      ]),
    );
    ok(store, addRel('pc', 'p', 'c', { identifying: true }));
    ok(store, addRel('cd', 'c', 'd', { identifying: true }));
    const reconnect = (id: string, end: string, tableId: string): Command =>
      ({ type: 'reconnectRelationship', id, end, tableId }) as Command;
    expect(rejected(store, reconnect('pc', 'child', 'p'))).toMatch(/self-relationship/);
    expect(rejected(store, reconnect('cd', 'parent', 'd'))).toMatch(/self-relationship/);
    expect(rejected(store, reconnect('pc', 'parent', 'd'))).toMatch(/cycle/);
    expect(rejected(store, reconnect('nope', 'child', 'd'))).toMatch(/does not exist/);
    expect(rejected(store, reconnect('pc', 'child', 'nope'))).toMatch(/does not exist/);
    expect(rejected(store, reconnect('pc', 'middle', 'd'))).toMatch(/end/);
  });
});

/** AC-REL-008 Given: cp → cc 규칙(소유 cc.cp_a·cc.cp_b), q → cc가 cc.cp_b 연결 */
function given008(): Store {
  const store = createStore(
    schema([
      table('cp', [column('cp', 'a', 'INT', pk), column('cp', 'b', 'INT', pk)]),
      table('cc', [
        column('cc', 'ccid', 'INT', pk),
        column('cc', 'z', 'INT'),
        column('cc', 'w', 'VARCHAR', { length: 10 }),
      ]),
      table('q', [column('q', 'b', 'INT', pk)]),
    ]),
  );
  ok(store, addRel('cpcc', 'cp', 'cc'));
  ok(store, addRel('qcc', 'q', 'cc', { childColumnIds: ['cc.cp_b'] }));
  return store;
}

describe('AC-REL-008 대응 변경 (REQ-REL-008)', () => {
  it('출발 상태: cp → cc가 cc.cp_a·cc.b를 소유하고 q → cc가 cc.b를 연결한다', () => {
    const s = given008().getSchema();
    expect(ownedColumnIds(relById(s, 'cpcc'))).toEqual(['cc.cp_a', 'cc.cp_b']);
    expect(relById(s, 'qcc').childColumnIds).toEqual(['cc.cp_b']);
    expect(ownedColumnIds(relById(s, 'qcc'))).toEqual([]);
  });

  it('[a → cc.z, b → null]: 자식 [cc.z, cc.cp_b_2], cc.cp_a 삭제, cc.b는 남아 q → cc 소유가 된다', () => {
    const store = given008();
    run(store, {
      type: 'remapRelationship',
      id: 'cpcc',
      pairs: [
        { parentColumnId: 'cp.a', childColumnId: 'cc.z' },
        { parentColumnId: 'cp.b', childColumnId: null },
      ],
    });
    const s = store.getSchema();
    const cpcc = relById(s, 'cpcc');
    expect([cpcc.childColumnIds, ownedColumnIds(cpcc)]).toEqual([
      ['cc.z', 'cc.cp_b_2'],
      ['cc.cp_b_2'],
    ]);
    expect(columnOf(s, 'cc', 'cc.cp_a')).toBeUndefined();
    expect(columnOf(s, 'cc', 'cc.cp_b')).toBeDefined();
    expect(ownedColumnIds(relById(s, 'qcc'))).toEqual(['cc.cp_b']);
    expect(s.relationships.map((r) => r.id)).toEqual(['cpcc', 'qcc']);
  });

  it('타입이 다른 쌍 [a → cc.w, b → cc.cp_b]는 이유와 함께 거부, 모델 그대로', () => {
    const reason = rejected(given008(), {
      type: 'remapRelationship',
      id: 'cpcc',
      pairs: [
        { parentColumnId: 'cp.a', childColumnId: 'cc.w' },
        { parentColumnId: 'cp.b', childColumnId: 'cc.cp_b' },
      ],
    });
    expect(reason).toMatch(/differs in type/);
  });

  it('그대로 둔 소유 컬럼은 소유로 남고, 빈 쌍·부모 컬럼 중복·없는 부모 컬럼은 거부', () => {
    const store = given008();
    run(store, {
      type: 'remapRelationship',
      id: 'cpcc',
      pairs: [
        { parentColumnId: 'cp.a', childColumnId: 'cc.cp_a' },
        { parentColumnId: 'cp.b', childColumnId: 'cc.z' },
      ],
    });
    const cpcc = relById(store.getSchema(), 'cpcc');
    expect([cpcc.childColumnIds, ownedColumnIds(cpcc)]).toEqual([['cc.cp_a', 'cc.z'], ['cc.cp_a']]);
    const remap = (pairs: unknown): Command =>
      ({ type: 'remapRelationship', id: 'cpcc', pairs }) as Command;
    expect(rejected(store, remap([]))).toMatch(/pairs/);
    const twice = { parentColumnId: 'cp.a', childColumnId: null };
    expect(rejected(store, remap([twice, twice]))).toMatch(/more than once/);
    expect(rejected(store, remap([{ parentColumnId: 'q.b', childColumnId: null }]))).toMatch(
      /does not exist/,
    );
  });
});

describe('AC-REL-009 뒤집기 (REQ-REL-009)', () => {
  it('(가) 비식별 p1 → c: 같은 ID가 c → p1, p1에 새 FK c_cid, c.p1_id 삭제, 동사구 맞바꿈, route 없음', () => {
    const store = createStore(
      schema([
        table('p1', [column('p1', 'id', 'INT', pk)]),
        table('c', [column('c', 'cid', 'INT', pk)]),
      ]),
    );
    ok(store, addRel('r', 'p1', 'c'));
    ok(store, {
      type: 'updateRelationship',
      relationshipId: 'r',
      set: { phrase: { parent: '가진다', child: '속한다' }, route: { laneOffset: 40 } },
    });
    run(store, { type: 'reverseRelationship', id: 'r' });
    const s = store.getSchema();
    const r = relById(s, 'r');
    expect([r.parentTableId, r.parentColumnIds, r.childTableId, r.childColumnIds]).toEqual([
      'c',
      ['c.cid'],
      'p1',
      ['p1.c_cid'],
    ]);
    expect(ownedColumnIds(r)).toEqual(['p1.c_cid']);
    expect(columnOf(s, 'c', 'c.p1_id')).toBeUndefined();
    expect(r.phrase).toEqual({ parent: '속한다', child: '가진다' });
    expect(r.route).toBeUndefined();
  });

  it('AC-REL-016 (6) 연결 FK c.p1_id는 지우지 않고 c에 그대로 남는다', () => {
    const store = createStore(
      schema([
        table('p1', [column('p1', 'id', 'INT', pk)]),
        table('c', [
          column('c', 'cid', 'INT', pk),
          column('c', 'p1_id', 'INT', { nullable: false }),
        ]),
      ]),
    );
    ok(store, addRel('r', 'p1', 'c'));
    expect(relById(store.getSchema(), 'r').childColumnIds).toEqual(['c.p1_id']);
    run(store, { type: 'reverseRelationship', id: 'r' });
    const s = store.getSchema();
    expect(relById(s, 'r').childColumnIds).toEqual(['p1.c_cid']);
    expect(columnOf(s, 'p1', 'p1.c_cid')).toMatchObject({ dataType: 'INT' });
    expect(columnOf(s, 'c', 'c.p1_id')).toMatchObject({ dataType: 'INT', nullable: false });
  });

  it('(나)~(마) 식별, FK가 자식 PK, FK가 다른 관계의 부모 컬럼, 옛 자식에 PK 없음은 이유와 함께 거부', () => {
    const store = createStore(
      schema(
        [
          table('p', [column('p', 'id', 'INT', pk)]),
          table('c1', [column('c1', 'pid', 'INT', pk)]),
          table('c2', [column('c2', 'pid', 'INT', pk)]),
          table('c3', [column('c3', 'cid', 'INT', pk), column('c3', 'pid', 'INT')]),
          table('d', [column('d', 'did', 'INT', pk), column('d', 'ref', 'INT')]),
          table('nk', [column('nk', 'pid', 'INT')]),
        ],
        [
          rel('p', ['p.id'], 'c1', ['c1.pid'], { id: 'ident', identifying: true }),
          rel('p', ['p.id'], 'c2', ['c2.pid'], { id: 'inPk' }),
          rel('p', ['p.id'], 'c3', ['c3.pid'], { id: 'parentOfOther' }),
          rel('c3', ['c3.pid'], 'd', ['d.ref'], { id: 'other' }),
          rel('p', ['p.id'], 'nk', ['nk.pid'], { id: 'noKey' }),
        ],
      ),
    );
    const reverse = (id: string): Command => ({ type: 'reverseRelationship', id });
    expect(rejected(store, reverse('ident'))).toMatch(/identifying/);
    expect(rejected(store, reverse('inPk'))).toMatch(/primary key of the child/);
    expect(rejected(store, reverse('parentOfOther'))).toMatch(/parent column of relationship/);
    expect(rejected(store, reverse('noKey'))).toMatch(/no primary key/);
  });

  it('자기 참조 관계의 뒤집기는 바뀌는 것이 없다', () => {
    const store = createStore(schema([table('t', [column('t', 'id', 'INT', pk)])]));
    ok(store, addRel('self', 't', 't'));
    const before = store.getSchema();
    ok(store, { type: 'reverseRelationship', id: 'self' });
    expect(deepDiff(store.getSchema(), before)).toEqual([]);
  });
});
