// SPEC-REL-001 M1a 작업 3 — 관계 만들기 규칙의 통합 판정(규칙 0, 뿌리 키)과 세 지점(만들기 명령, PK 추가 연쇄, .erd 생략 줄)
// (REQ-REL-001 첫 문장, design.md §2.1~§2.3, AC-REL-001 (가)~(사)). 식별 고리 연쇄 종료((아)·(자))는 cycle-cascade.test.ts.
import { describe, expect, it } from 'vitest';
import {
  applyCreateRelationshipRule,
  createStore,
  ownedColumnIds,
  parseErd,
} from '../../src/model/index.js';
import { rootKeyColumn } from '../../src/model/relationship-columns.js';
import type { Command, Relationship, Schema, Store } from '../../src/model/index.js';
import { column, rel, schema, table } from '../commands/fixtures.js';
import { deepDiff } from '../support/deep-diff.js';

const pk = { primaryKey: true, nullable: false } as const;

function run(store: Store, command: Command): void {
  const before = store.getSchema();
  const result = store.execute(command);
  if (!result.ok) throw new Error(`rejected: ${result.reason.code} ${result.reason.message}`);
  const after = store.getSchema();
  // 한 단계 되돌리기
  store.undo();
  expect(deepDiff(store.getSchema(), before)).toEqual([]);
  store.redo();
  expect(deepDiff(store.getSchema(), after)).toEqual([]);
}

function addRel(
  parentTableId: string,
  childTableId: string,
  options: { identifying?: boolean } = {},
): Command {
  return {
    type: 'addRelationship',
    relationship: {
      parentTableId,
      childTableId,
      identifying: options.identifying ?? false,
      parentCardinality: 'one',
      childCardinality: 'zeroOrMany',
    },
  };
}

function relOf(s: Schema, parentTableId: string, childTableId: string, nth = 0): Relationship {
  const found = s.relationships.filter(
    (r) => r.parentTableId === parentTableId && r.childTableId === childTableId,
  )[nth];
  if (found === undefined) throw new Error(`no relationship ${parentTableId} to ${childTableId}`);
  return found;
}

function columnIds(s: Schema, tableId: string): string[] {
  return (s.tables.find((t) => t.id === tableId)?.columns ?? []).map((c) => c.id);
}

/** (가)의 테이블 */
function sceneA(): Schema {
  return schema([
    table('p1', [column('p1', 'id', 'INT', pk)]),
    table('p2', [column('p2', 'id', 'INT', pk)]),
    table('c', [column('c', 'cid', 'INT', pk)]),
  ]);
}

/** (나)·(마)의 다이아몬드: a → b, a → c2를 식별로 만든 상태 */
function diamond(): Store {
  const store = createStore(
    schema([
      table('a', [column('a', 'a_id', 'INT', pk)]),
      table('b', [column('b', 'b_no', 'INT', pk)]),
      table('c2', [column('c2', 'c_no', 'INT', pk)]),
      table('d', [column('d', 'd_no', 'INT', pk)]),
    ]),
  );
  run(store, addRel('a', 'b', { identifying: true }));
  run(store, addRel('a', 'c2', { identifying: true }));
  return store;
}

describe('AC-REL-001 뿌리 키 통합 — 바뀌는 경우(RED → GREEN)', () => {
  // 새 FK 이름 <부모 테이블>_<부모 컬럼>(REQ-CORE-013 개정, 사용자 결정 2026-11-18)으로 두 FK의 이름이 달라 통합하지 않는다
  it('(가) 서로 다른 부모 p1·p2에서 온 같은 이름 id는 통합하지 않는다: c.p1_id(p1 → c), c.p2_id(p2 → c)', () => {
    const store = createStore(sceneA());
    run(store, addRel('p1', 'c'));
    run(store, addRel('p2', 'c'));
    const s = store.getSchema();
    expect(columnIds(s, 'c')).toEqual(['c.cid', 'c.p1_id', 'c.p2_id']);
    expect(relOf(s, 'p1', 'c').childColumnIds).toEqual(['c.p1_id']);
    expect(ownedColumnIds(relOf(s, 'p1', 'c'))).toEqual(['c.p1_id']);
    expect(relOf(s, 'p2', 'c').childColumnIds).toEqual(['c.p2_id']);
    expect(ownedColumnIds(relOf(s, 'p2', 'c'))).toEqual(['c.p2_id']);
  });

  it('(다) PK 추가 연쇄는 뿌리가 다른 c.p1_id에 잇지 않고 새 소유 c.p2_id를 p2 → c 쌍 끝에 더한다', () => {
    const store = createStore(
      schema([
        table('p1', [column('p1', 'id', 'INT', pk)]),
        table('p2', [column('p2', 'pid', 'INT', pk)]),
        table('c', [column('c', 'cid', 'INT', pk)]),
      ]),
    );
    run(store, addRel('p1', 'c'));
    run(store, addRel('p2', 'c'));
    run(store, {
      type: 'addColumn',
      tableId: 'p2',
      column: { id: 'p2.id', physicalName: 'id', dataType: 'INT', ...pk },
    });
    const s = store.getSchema();
    const p2c = relOf(s, 'p2', 'c');
    expect(p2c.parentColumnIds).toEqual(['p2.pid', 'p2.id']);
    expect(p2c.childColumnIds).toEqual(['c.p2_pid', 'c.p2_id']);
    expect(ownedColumnIds(p2c)).toEqual(['c.p2_pid', 'c.p2_id']);
    expect(relOf(s, 'p1', 'c').childColumnIds).toEqual(['c.p1_id']);
  });

  it('(라) 자식 컬럼을 생략한 .erd 줄은 앞선 줄의 관계로 뿌리를 판정해 (가)와 같은 결과다(두 번 읽어도 같음)', () => {
    const text = [
      'erd 1',
      '',
      'table p1 {',
      '  id INT [pk]',
      '}',
      'table p2 {',
      '  id INT [pk]',
      '}',
      'table c {',
      '  cid INT [pk]',
      '  id INT [nn]',
      '}',
      '',
      'rel p1(id) ||..o{ c(id)',
      'rel p2 ||..o{ c',
      '',
    ].join('\n');
    const first = parseErd(text);
    expect(first.errors).toEqual([]);
    const s = first.schema;
    expect(columnIds(s, 'c')).toEqual(['c.cid', 'c.id', 'c.p2_id']);
    expect(relOf(s, 'p2', 'c').childColumnIds).toEqual(['c.p2_id']);
    expect(ownedColumnIds(relOf(s, 'p2', 'c'))).toEqual(['c.p2_id']);
    expect(deepDiff(parseErd(text).schema, s)).toEqual([]);
  });

  it('(사) PK 추가 연쇄는 같은 관계가 이미 쓰는 자식 컬럼에 다시 잇지 않는다(규칙 0): [c.a, c.b_2]', () => {
    // 식별 q → p가 p.a, 비식별 q → p가 p.b를 연결한 상태(둘 다 뿌리 q.id, 소유 목록 빈 배열 = 연결)
    const store = createStore(
      schema(
        [
          table('q', [column('q', 'id', 'INT', pk)]),
          table('p', [column('p', 'a', 'INT', pk), column('p', 'b', 'INT', { nullable: false })]),
          table('c', [column('c', 'cid', 'INT', pk)]),
        ],
        [
          rel('q', ['q.id'], 'p', ['p.a'], {
            id: 'qp1',
            identifying: true,
            ownedChildColumnIds: [],
          }),
          rel('q', ['q.id'], 'p', ['p.b'], { id: 'qp2', ownedChildColumnIds: [] }),
        ],
      ),
    );
    run(store, addRel('p', 'c'));
    expect(relOf(store.getSchema(), 'p', 'c').childColumnIds).toEqual(['c.a']);
    run(store, { type: 'updateColumn', tableId: 'c', columnId: 'c.a', set: { physicalName: 'b' } });
    run(store, {
      type: 'updateColumn',
      tableId: 'p',
      columnId: 'p.b',
      set: { primaryKey: true, nullable: false },
    });
    const pc = relOf(store.getSchema(), 'p', 'c');
    expect(pc.parentColumnIds).toEqual(['p.a', 'p.b']);
    expect(pc.childColumnIds).toEqual(['c.a', 'c.b_2']);
    expect(ownedColumnIds(pc)).toEqual(['c.a', 'c.b_2']);
    const c = store.getSchema().tables.find((t) => t.id === 'c');
    expect(c?.columns.map((col) => col.physicalName)).toEqual(['cid', 'b', 'b_2']);
  });
});

describe('AC-REL-001 뿌리 키 통합 — 지금과 같은 경우(특성 시험)', () => {
  // 넘어온 키 b.a_id·c2.a_id는 이름 그대로 d에 넘어가 뿌리 키로 통합된다(안 A, 사용자 결정 2026-11-18)
  it('(나) 식별 다이아몬드: d.a_id 하나를 두 관계가 함께 쓰고 d.b_no·d.c2_c_no는 각 관계의 소유다', () => {
    const store = diamond();
    run(store, addRel('b', 'd', { identifying: true }));
    run(store, addRel('c2', 'd', { identifying: true }));
    const s = store.getSchema();
    expect(columnIds(s, 'd').filter((id) => id.includes('a_id'))).toEqual(['d.a_id']);
    expect(relOf(s, 'b', 'd').childColumnIds).toContain('d.a_id');
    expect(relOf(s, 'c2', 'd').childColumnIds).toContain('d.a_id');
    expect(ownedColumnIds(relOf(s, 'b', 'd'))).toContain('d.b_no');
    expect(ownedColumnIds(relOf(s, 'c2', 'd'))).toEqual(['d.c2_c_no']);
  });

  it('(마) 비식별 다이아몬드도 뿌리 a.a_id가 같아 d.a_id를 함께 쓴다(design.md §2.2.1 사례 3)', () => {
    const store = diamond();
    run(store, addRel('b', 'd'));
    run(store, addRel('c2', 'd'));
    const s = store.getSchema();
    expect(columnIds(s, 'd').filter((id) => id.includes('a_id'))).toEqual(['d.a_id']);
    expect(relOf(s, 'b', 'd').childColumnIds).toContain('d.a_id');
    expect(relOf(s, 'c2', 'd').childColumnIds).toContain('d.a_id');
    expect(ownedColumnIds(relOf(s, 'c2', 'd'))).toEqual(['d.c2_c_no']);
  });

  // 사례 4 개정(사용자 결정 2026-11-18): 같은 부모를 두 번 참조하면 관계마다 따로 FK 컬럼을 만든다
  it('(바) 같은 부모에서 규칙으로 두 번째 관계를 만들면 잇지 않고 새 소유 c.p1_id_2를 만든다', () => {
    const store = createStore(sceneA());
    run(store, addRel('p1', 'c'));
    run(store, addRel('p1', 'c'));
    const s = store.getSchema();
    expect(relOf(s, 'p1', 'c', 1).childColumnIds).toEqual(['c.p1_id_2']);
    expect(ownedColumnIds(relOf(s, 'p1', 'c', 1))).toEqual(['c.p1_id_2']);
    expect(columnIds(s, 'c')).toEqual(['c.cid', 'c.p1_id', 'c.p1_id_2']);
  });

  it('자기 참조 두 번(사례 6 개정): 두 번째 t → t는 새 소유 t.parent_id_2를 만든다', () => {
    const store = createStore(schema([table('t', [column('t', 'id', 'INT', pk)])]));
    run(store, addRel('t', 't'));
    run(store, addRel('t', 't'));
    const s = store.getSchema();
    expect(columnIds(s, 't')).toEqual(['t.id', 't.parent_id', 't.parent_id_2']);
    expect(relOf(s, 't', 't', 1).childColumnIds).toEqual(['t.parent_id_2']);
  });

  it('문맥 없이 부른 공개 규칙 함수는 지금처럼 같은 이름·타입 컬럼에 연결한다(하위 호환)', () => {
    const child = { id: 'c', columns: [column('c', 'id', 'INT', { nullable: false })] };
    const result = applyCreateRelationshipRule({
      parentColumns: [column('p', 'id', 'INT', pk)],
      child,
      selfReference: false,
      identifying: false,
      parentCardinality: 'one',
    });
    expect(result).toEqual({ childColumnIds: ['c.id'], ownedChildColumnIds: [] });
  });
});

describe('뿌리 키 판정 세부 (design.md §2.1)', () => {
  it('참조 고리 위 컬럼의 뿌리는 (테이블 ID, 컬럼 ID)가 가장 작은 컬럼이고 어느 컬럼에서 시작해도 같다', () => {
    // 불러온 비식별 고리 x.k → y.k → x.k (둘 다 연결 컬럼). 뿌리는 x.k.
    // z.k는 w에서, v.k는 고리 안 x.k에서 받은 키라 이름 k를 그대로 넘긴다(안 A). 그래서 y.k가 같은 이름 후보가 된다
    const store = createStore(
      schema(
        [
          table('x', [column('x', 'id', 'INT', pk), column('x', 'k', 'INT', { nullable: false })]),
          table('y', [column('y', 'id', 'INT', pk), column('y', 'k', 'INT', { nullable: false })]),
          table('z', [column('z', 'k', 'INT', pk)]),
          table('w', [column('w', 'k', 'INT', pk)]),
          table('v', [column('v', 'k', 'INT', pk)]),
        ],
        [
          rel('x', ['x.k'], 'y', ['y.k'], { id: 'xy', ownedChildColumnIds: [] }),
          rel('y', ['y.k'], 'x', ['x.k'], { id: 'yx', ownedChildColumnIds: [] }),
          rel('w', ['w.k'], 'z', ['z.k'], { id: 'wz', ownedChildColumnIds: [] }),
          rel('x', ['x.k'], 'v', ['v.k'], { id: 'xv', ownedChildColumnIds: [] }),
        ],
      ),
    );
    const rels = store.getSchema().relationships;
    const xk = { tableId: 'x', columnId: 'x.k' };
    expect(rootKeyColumn(rels, xk)).toEqual(xk);
    expect(rootKeyColumn(rels, { tableId: 'y', columnId: 'y.k' })).toEqual(xk);
    expect(rootKeyColumn(rels, { tableId: 'v', columnId: 'v.k' })).toEqual(xk);
    // 새 부모 z.k의 뿌리(w.k)는 y.k의 뿌리(x.k)와 달라 새 컬럼이다
    run(store, addRel('z', 'y'));
    expect(relOf(store.getSchema(), 'z', 'y').childColumnIds).toEqual(['y.k_2']);
    // v.k의 뿌리(x.k)는 y.k의 뿌리와 같아 연결한다(x → y와 부모 테이블이 달라 같은 부모 규칙에 걸리지 않음)
    run(store, addRel('v', 'y'));
    expect(relOf(store.getSchema(), 'v', 'y').childColumnIds).toEqual(['y.k']);
  });
});
