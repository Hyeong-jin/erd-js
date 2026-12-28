// 일관성 엔진의 경계 동작: 불러온 데이터의 고리·식별 자기 참조에서 연쇄 종료, 마지막 컬럼 쌍이 빠진 관계,
// FK 컬럼 보호 거부(design.md §6.2, progress.md M5 해석 메모).
import { describe, expect, it } from 'vitest';
import { createStore } from '../../src/model/index.js';
import type { Command, Store } from '../../src/model/index.js';
import { deepDiff } from '../support/deep-diff.js';
import { column, rel, schema, table } from '../commands/fixtures.js';

const pk = { primaryKey: true, nullable: false } as const;

function ok(store: Store, command: Command): void {
  const before = store.getSchema();
  const result = store.execute(command);
  if (!result.ok) throw new Error(`rejected: ${result.reason.code} ${result.reason.message}`);
  store.undo();
  expect(deepDiff(store.getSchema(), before)).toEqual([]);
  store.redo();
}

const addKey = (tableId: string, name: string): Command => ({
  type: 'addColumn',
  tableId,
  column: { id: `${tableId}.${name}`, physicalName: name, dataType: 'INT', ...pk },
});

describe('불러온 데이터의 고리에서 PK 추가·제거 연쇄가 끝난다', () => {
  // 새 FK 이름(REQ-CORE-013 개정): a.v는 a 고유 키라 B에 b.a_v로, b.a_v는 B가 받은 키라 A에 이름 그대로 a.a_v로 간다.
  // 고리 위 관계마다 쌍 하나만 덧붙어(SPEC-REL-001 design.md §2.4) 연쇄가 끝난다
  it('식별 고리 A → B → A: PK 추가 연쇄는 고리 위 관계마다 쌍 하나를 덧붙이고 끝나며, 관계 삭제 연쇄도 끝난다', () => {
    const store = createStore(
      schema(
        [table('a', [column('a', 'k', 'INT', pk)]), table('b', [column('b', 'k', 'INT', pk)])],
        [
          rel('a', ['a.k'], 'b', ['b.k'], { id: 'ab', identifying: true }),
          rel('b', ['b.k'], 'a', ['a.k'], { id: 'ba', identifying: true }),
        ],
      ),
    );
    ok(store, addKey('a', 'v'));
    const s = store.getSchema();
    expect(s.tables.map((t) => t.columns.map((c) => c.id))).toEqual([
      ['a.k', 'a.v', 'a.a_v'],
      ['b.k', 'b.a_v'],
    ]);
    expect(s.relationships.map((r) => r.childColumnIds)).toEqual([
      ['b.k', 'b.a_v'],
      ['a.k', 'a.a_v'],
    ]);
    // 고리 안의 식별 FK 컬럼은 PK에서 뺄 수 없다.
    const pinned = store.execute({
      type: 'updateColumn',
      tableId: 'a',
      columnId: 'a.a_v',
      set: { primaryKey: false },
    });
    expect(pinned.ok ? '' : pinned.reason.code).toBe('IN_USE');
    // 관계 삭제: B의 소유 FK가 지워지며 B → A의 쌍이 모두 빠져 그 관계도 지워진다. 각 컬럼은 한 번만 처리된다.
    ok(store, { type: 'removeRelationship', relationshipId: 'ab' });
    expect(store.getSchema().relationships).toEqual([]);
    expect(store.getSchema().tables[1]?.columns).toEqual([]);
  });

  it('식별 자기 참조(불러온 데이터): PK 추가는 롤네임 컬럼 하나를 만들고 더 퍼지지 않는다', () => {
    const store = createStore(
      schema(
        [table('t', [column('t', 'id', 'INT', pk), column('t', 'parent_id', 'INT', pk)])],
        [rel('t', ['t.id'], 't', ['t.parent_id'], { id: 'self', identifying: true })],
      ),
    );
    ok(store, addKey('t', 'v'));
    const t = store.getSchema().tables[0];
    expect(t?.columns.map((c) => c.physicalName)).toEqual(['id', 'parent_id', 'v', 'parent_v']);
    expect(store.getSchema().relationships[0]?.childColumnIds).toEqual([
      't.parent_id',
      't.parent_v',
    ]);
  });
});

describe('컬럼 쌍이 모두 빠진 관계', () => {
  it('부모의 유일한 PK 컬럼을 PK에서 빼면 그 PK를 참조하던 관계가 지워지고 소유 FK도 사라진다', () => {
    const store = createStore(
      schema([
        table('p', [column('p', 'id', 'INT', pk)]),
        table('c', [column('c', 'cid', 'INT', pk)]),
      ]),
    );
    ok(store, {
      type: 'addRelationship',
      relationship: {
        id: 'r',
        parentTableId: 'p',
        childTableId: 'c',
        identifying: false,
        parentCardinality: 'one',
        childCardinality: 'zeroOrMany',
      },
    });
    ok(store, { type: 'updateColumn', tableId: 'p', columnId: 'p.id', set: { primaryKey: false } });
    expect(store.getSchema().relationships).toEqual([]);
    expect(store.getSchema().tables[1]?.columns.map((c) => c.id)).toEqual(['c.cid']);
  });
});

describe('FK 컬럼 보호 거부', () => {
  const lineage = () =>
    createStore(
      schema(
        [
          table('p', [column('p', 'id', 'INT', pk)]),
          table('c', [column('c', 'p_id', 'INT', pk), column('c', 'n', 'INT', pk)]),
        ],
        [rel('p', ['p.id'], 'c', ['c.p_id'], { id: 'r', identifying: true })],
      ),
    );

  it('식별 관계 FK를 PK에서 빼는 명령은 IN_USE로 거부한다', () => {
    const store = lineage();
    const before = store.getSchema();
    const result = store.execute({
      type: 'updateColumn',
      tableId: 'c',
      columnId: 'c.p_id',
      set: { primaryKey: false },
    });
    expect(result.ok ? '' : result.reason.code).toBe('IN_USE');
    expect(store.getSchema()).toBe(before);
  });

  it('FK 컬럼을 지우는 명령은 IN_USE로 거부하고, 부모 컬럼은 지울 수 있다', () => {
    const store = lineage();
    const result = store.execute({ type: 'removeColumn', tableId: 'c', columnId: 'c.p_id' });
    expect(result.ok ? '' : result.reason.code).toBe('IN_USE');
    ok(store, { type: 'removeColumn', tableId: 'p', columnId: 'p.id' });
    expect(store.getSchema().relationships).toEqual([]);
    expect(store.getSchema().tables[1]?.columns.map((c) => c.id)).toEqual(['c.n']);
  });
});

describe('식별 → 비식별 전환은 연결 컬럼의 원래 PK를 지우지 않는다 (E1)', () => {
  // p.id → c.p_id(식별 관계라 같은 이름·타입 자식 PK에 연결, 소유 아님), c.p_id → g(소유 FK g.p_id, c가 받은 키라 이름 그대로).
  // 식별을 껐다 켰다 끄면 c.p_id는 원래 PK로 남아야 한다. 비식별 관계는 규칙으로 자식 PK에 잇지 않으므로(REQ-CORE-013 개정)
  // 연결은 식별 관계로 만든다.
  const add = (id: string, parentTableId: string, childTableId: string): Command => ({
    type: 'addRelationship',
    relationship: {
      id,
      parentTableId,
      childTableId,
      identifying: id === 'pc',
      parentCardinality: 'one',
      childCardinality: 'zeroOrMany',
    },
  });

  it('연결한 자식 PK c.p_id는 PK로 남고, 손자 관계·컬럼도 그대로다', () => {
    const store = createStore(
      schema([
        table('p', [column('p', 'id', 'INT', pk)]),
        table('c', [column('c', 'p_id', 'INT', pk), column('c', 'x', 'INT')]),
        table('g', [column('g', 'gid', 'INT', pk)]),
      ]),
    );
    ok(store, add('pc', 'p', 'c'));
    ok(store, add('cg', 'c', 'g'));
    expect(store.getSchema().relationships[0]?.childColumnIds).toEqual(['c.p_id']);
    expect(store.getSchema().relationships[0]?.ownedChildColumnIds).toEqual([]);

    ok(store, { type: 'updateRelationship', relationshipId: 'pc', set: { identifying: false } });
    ok(store, { type: 'updateRelationship', relationshipId: 'pc', set: { identifying: true } });
    ok(store, { type: 'updateRelationship', relationshipId: 'pc', set: { identifying: false } });

    const s = store.getSchema();
    const c = s.tables.find((t) => t.id === 'c');
    expect(c?.columns.find((col) => col.id === 'c.p_id')).toMatchObject({
      primaryKey: true,
      nullable: false,
    });
    expect(s.relationships.map((r) => r.id)).toEqual(['pc', 'cg']);
    expect(s.tables.find((t) => t.id === 'g')?.columns.map((col) => col.id)).toEqual([
      'g.gid',
      'g.p_id',
    ]);
  });
});
