// SPEC-REL-001 M1a 작업 5 — 자식 컬럼 지정 만들기(addRelationship.childColumnIds)와 사전 검사
// (REQ-REL-005, design.md §4.1, AC-REL-005, AC-REL-001 (사) 명령 경로).
import { describe, expect, it } from 'vitest';
import { createStore, ownedColumnIds, serializeJsonSchema } from '../../src/model/index.js';
import type { Command, Relationship, Schema, Store } from '../../src/model/index.js';
import { precheckChildColumns } from '../../src/model/relationship-columns.js';
import { column, schema, table } from '../commands/fixtures.js';
import { deepDiff } from '../support/deep-diff.js';

const pk = { primaryKey: true, nullable: false } as const;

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

function addRel(
  id: string,
  parentTableId: string,
  childTableId: string,
  childColumnIds: (string | null)[] | undefined,
  identifying = false,
): Command {
  return {
    type: 'addRelationship',
    relationship: {
      id,
      parentTableId,
      childTableId,
      ...(childColumnIds === undefined ? {} : { childColumnIds }),
      identifying,
      parentCardinality: 'one',
      childCardinality: 'zeroOrMany',
    },
  };
}

function relById(s: Schema, id: string): Relationship {
  const found = s.relationships.find((r) => r.id === id);
  if (found === undefined) throw new Error(`no relationship ${id}`);
  return found;
}

function columnIds(s: Schema, tableId: string): string[] {
  return (s.tables.find((t) => t.id === tableId)?.columns ?? []).map((c) => c.id);
}

/**
 * AC-REL-005 Given: S0 + 복합 PK 부모 cp, 자식 cc, 테이블 e. e의 p1_id는 p1 → e의 새 FK 이름
 * (<부모 테이블>_<부모 컬럼>, REQ-CORE-013 개정)과 같은 이름·타입인 컬럼이다
 */
function given(): Schema {
  return schema([
    table('p1', [column('p1', 'id', 'INT', pk)]),
    table('p2', [column('p2', 'id', 'INT', pk)]),
    table('c', [column('c', 'cid', 'INT', pk), column('c', 'id', 'INT', { nullable: false })]),
    table('g', [column('g', 'gid', 'INT', pk)]),
    table('cp', [column('cp', 'a', 'INT', pk), column('cp', 'b', 'INT', pk)]),
    table('cc', [column('cc', 'x', 'INT'), column('cc', 'y', 'VARCHAR', { length: 10 })]),
    table('e', [column('e', 'eid', 'INT', pk), column('e', 'p1_id', 'INT')]),
  ]);
}

describe('AC-REL-005 자식 컬럼 지정 만들기 (REQ-REL-005)', () => {
  it('(1)~(4) 고른 컬럼은 연결, 빈 선택(null)은 늘 새 소유 컬럼이고 각각 한 단계 되돌리기다', () => {
    const store = createStore(given());
    // (1) c.id 지정 → 연결(소유 아님)
    run(store, addRel('r1', 'p1', 'c', ['c.id']));
    expect(relById(store.getSchema(), 'r1').childColumnIds).toEqual(['c.id']);
    expect(ownedColumnIds(relById(store.getSchema(), 'r1'))).toEqual([]);
    // (2) 빈 선택 → 새 소유 컬럼 c.p2_id
    run(store, addRel('r2', 'p2', 'c', [null]));
    expect(relById(store.getSchema(), 'r2').childColumnIds).toEqual(['c.p2_id']);
    expect(ownedColumnIds(relById(store.getSchema(), 'r2'))).toEqual(['c.p2_id']);
    expect(relById(store.getSchema(), 'r1').childColumnIds).toEqual(['c.id']);
    // (3) 복합 부모: 첫 쌍 cc.x 연결, 둘째 쌍 새 소유 cc.cp_b
    run(store, addRel('r3', 'cp', 'cc', ['cc.x', null]));
    expect(relById(store.getSchema(), 'r3').childColumnIds).toEqual(['cc.x', 'cc.cp_b']);
    expect(ownedColumnIds(relById(store.getSchema(), 'r3'))).toEqual(['cc.cp_b']);
    // (4) 어느 관계도 쓰지 않는 같은 이름·타입 e.p1_id도 빈 선택이면 잇지 않는다
    const eBefore = store.getSchema().tables.find((t) => t.id === 'e')?.columns[1];
    run(store, addRel('r4', 'p1', 'e', [null]));
    expect(relById(store.getSchema(), 'r4').childColumnIds).toEqual(['e.p1_id_2']);
    expect(columnIds(store.getSchema(), 'e')).toEqual(['e.eid', 'e.p1_id', 'e.p1_id_2']);
    expect(store.getSchema().tables.find((t) => t.id === 'e')?.columns[1]).toEqual(eBefore);
  });

  it('거부 여섯: 이유를 돌려주고 모델 그대로다', () => {
    const store = createStore(given());
    for (const [id, parent, child, choices] of [
      ['r1', 'p1', 'c', ['c.id']],
      ['r2', 'p2', 'c', [null]],
      ['r3', 'cp', 'cc', ['cc.x', null]],
      ['r4', 'p1', 'e', [null]],
    ] as const) {
      run(store, addRel(id, parent, child, [...choices]));
    }
    const before = serializeJsonSchema(store.getSchema());
    const cases: [Command, RegExp][] = [
      [addRel('x1', 'p1', 'g', []), /1 child column choices.*got 0/],
      [addRel('x2', 'p1', 'g', ['g.nope']), /"g\.nope" is not a column of table "g"/],
      [addRel('x3', 'cp', 'cc', ['cc.x', 'cc.x']), /"cc\.x" is chosen more than once/],
      [
        addRel('x4', 'cp', 'cc', ['cc.x', 'cc.y']),
        /"cc\.y" differs in type from parent column "cp\.b"/,
      ],
      [addRel('x5', 'c', 'c', ['c.cid']), /self-relationship cannot map column "c\.cid" to itself/],
      [
        addRel('x6', 'p1', 'g', ['g.gid']),
        /non-identifying relationship cannot use primary key column "g\.gid"/,
      ],
    ];
    for (const [command, reason] of cases) {
      const result = store.execute(command);
      expect(result.ok).toBe(false);
      if (result.ok) continue;
      expect(result.reason.code).toBe('INVALID_VALUE');
      expect(result.reason.message).toMatch(reason);
      expect(serializeJsonSchema(store.getSchema())).toBe(before);
    }
  });

  it('식별 관계에서 고른 컬럼은 PK·NOT NULL이 되고 PK 추가 연쇄가 손자로 퍼진다', () => {
    const store = createStore(
      schema([
        table('p', [column('p', 'id', 'INT', pk)]),
        table('c', [column('c', 'cid', 'INT', pk), column('c', 'pid', 'INT')]),
        table('g', [column('g', 'gid', 'INT', pk)]),
      ]),
    );
    run(store, addRel('cg', 'c', 'g', undefined, true));
    run(store, addRel('pc', 'p', 'c', ['c.pid'], true));
    const s = store.getSchema();
    expect(s.tables[1]?.columns[1]).toMatchObject({
      id: 'c.pid',
      primaryKey: true,
      nullable: false,
    });
    // g.c_cid는 c 고유 키의 새 이름, g.pid는 c가 p에서 받은 키라 이름 그대로(REQ-CORE-013 개정)
    expect(relById(s, 'cg').childColumnIds).toEqual(['g.c_cid', 'g.pid']);
  });

  it('자기 참조의 빈 선택은 parent_<이름> 새 컬럼이다', () => {
    const store = createStore(schema([table('t', [column('t', 'id', 'INT', pk)])]));
    run(store, addRel('self', 't', 't', [null]));
    expect(relById(store.getSchema(), 'self').childColumnIds).toEqual(['t.parent_id']);
  });

  it('childColumnIds 모양이 틀리면 INVALID_VALUE', () => {
    const store = createStore(given());
    const result = store.execute({
      type: 'addRelationship',
      relationship: {
        parentTableId: 'p1',
        childTableId: 'c',
        childColumnIds: [3 as unknown as string],
        identifying: false,
        parentCardinality: 'one',
        childCardinality: 'zeroOrMany',
      },
    });
    expect(result.ok ? '' : result.reason.code).toBe('INVALID_VALUE');
  });
});

describe('사전 검사 함수 (design.md §4.1)', () => {
  it('여러 조건에 함께 걸리면 목록 순서로 처음 걸린 조건 하나: 비식별 자기 참조에서 부모 PK 자신 → self', () => {
    const t = { id: 't', columns: [column('t', 'id', 'INT', pk)] };
    const result = precheckChildColumns({
      parentColumns: t.columns,
      child: t,
      choices: ['t.id'],
      selfReference: true,
      identifying: false,
    });
    expect(result?.kind).toBe('self');
  });

  it('빈 선택만 있거나 문제가 없으면 null', () => {
    const p = column('p', 'id', 'INT', pk);
    const child = { id: 'c', columns: [column('c', 'x', 'INT')] };
    const base = { parentColumns: [p], child, selfReference: false, identifying: false };
    expect(precheckChildColumns({ ...base, choices: [null] })).toBeNull();
    expect(precheckChildColumns({ ...base, choices: ['c.x'] })).toBeNull();
  });
});

describe('AC-REL-001 (사) 명령 경로 — childColumnIds로 만든 연결과 규칙 0', () => {
  it('식별 q → p [p.a], 비식별 q → p [p.b], 규칙 p → c, c.a 이름을 b로, p.b를 PK에 → p → c 자식 [c.a, c.b_2]', () => {
    const store = createStore(
      schema([
        table('q', [column('q', 'id', 'INT', pk)]),
        table('p', [column('p', 'a', 'INT', pk), column('p', 'b', 'INT')]),
        table('c', [column('c', 'cid', 'INT', pk)]),
      ]),
    );
    run(store, addRel('qp1', 'q', 'p', ['p.a'], true));
    run(store, addRel('qp2', 'q', 'p', ['p.b']));
    run(store, addRel('pc', 'p', 'c', undefined));
    run(store, { type: 'updateColumn', tableId: 'c', columnId: 'c.a', set: { physicalName: 'b' } });
    run(store, {
      type: 'updateColumn',
      tableId: 'p',
      columnId: 'p.b',
      set: { primaryKey: true, nullable: false },
    });
    const pc = relById(store.getSchema(), 'pc');
    expect([pc.parentColumnIds, pc.childColumnIds]).toEqual([
      ['p.a', 'p.b'],
      ['c.a', 'c.b_2'],
    ]);
    expect(ownedColumnIds(pc)).toContain('c.b_2');
  });
});
