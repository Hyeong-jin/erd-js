// SPEC-REL-001 M1a 작업 4 — NULL 규칙은 소유 FK 컬럼에만(결정 D3, REQ-REL-002, design.md §3, AC-REL-002, AC-REL-003 ⑧).
import { describe, expect, it } from 'vitest';
import { createStore, validateSchema } from '../../src/model/index.js';
import type { Column, Command, Schema, Store } from '../../src/model/index.js';
import { column, rel, schema, table } from '../commands/fixtures.js';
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

/**
 * 표준 장면 S0 (acceptance.md 공통 조건). c.id의 물리명은 p1 → c의 새 FK 이름 p1_id다
 * (<부모 테이블>_<부모 컬럼>, REQ-CORE-013 개정). 그래서 규칙으로 만든 p1 → c가 c.id에 연결된다
 */
function s0(): Schema {
  return schema([
    table('p1', [column('p1', 'id', 'INT', pk)]),
    table('p2', [column('p2', 'id', 'INT', pk)]),
    table('c', [
      column('c', 'cid', 'INT', pk),
      { ...column('c', 'id', 'INT', { nullable: false }), physicalName: 'p1_id' },
    ]),
    table('g', [column('g', 'gid', 'INT', pk)]),
  ]);
}

function col(store: Store, tableId: string, columnId: string): Column {
  const found = store
    .getSchema()
    .tables.find((t) => t.id === tableId)
    ?.columns.find((c) => c.id === columnId);
  if (found === undefined) throw new Error(`no column ${columnId}`);
  return found;
}

function codes(s: Schema, code: string): number {
  return validateSchema(s).filter((f) => f.code === code).length;
}

function addRel(
  parentTableId: string,
  childTableId: string,
  parentCardinality: 'one' | 'zeroOrOne',
  identifying = false,
): Command {
  return {
    type: 'addRelationship',
    relationship: {
      id: `${parentTableId}-${childTableId}`,
      parentTableId,
      childTableId,
      identifying,
      parentCardinality,
      childCardinality: 'zeroOrMany',
    },
  };
}

describe('AC-REL-002 연결 컬럼 NULL 보존 (REQ-REL-002)', () => {
  it('(1)~(4) 연결 컬럼 c.id는 관계 카디널리티를 따르지 않고, 어긋나면 FK_LINKED_NULL_MISMATCH 경고만 낸다', () => {
    const store = createStore(s0());
    // (1) 선택 관계로 만들기: c.id는 연결되고 NOT NULL 그대로(E2 재현: 지금 코드는 NULL 허용으로 바꾼다)
    run(store, addRel('p1', 'c', 'zeroOrOne'));
    const r = store.getSchema().relationships[0];
    expect(r?.childColumnIds).toEqual(['c.id']);
    expect(r?.ownedChildColumnIds).toEqual([]);
    expect(col(store, 'c', 'c.id').nullable).toBe(false);
    expect(codes(store.getSchema(), 'FK_LINKED_NULL_MISMATCH')).toBe(1);
    // (2) 필수로: NOT NULL, 경고 없음
    run(store, {
      type: 'updateRelationship',
      relationshipId: 'p1-c',
      set: { parentCardinality: 'one' },
    });
    expect(col(store, 'c', 'c.id').nullable).toBe(false);
    expect(codes(store.getSchema(), 'FK_LINKED_NULL_MISMATCH')).toBe(0);
    // (3) 다시 선택으로: NOT NULL 그대로, 경고 한 건
    run(store, {
      type: 'updateRelationship',
      relationshipId: 'p1-c',
      set: { parentCardinality: 'zeroOrOne' },
    });
    expect(col(store, 'c', 'c.id').nullable).toBe(false);
    expect(codes(store.getSchema(), 'FK_LINKED_NULL_MISMATCH')).toBe(1);
    // (4) c.id를 NULL 허용으로: 관계 카디널리티는 그대로, 경고가 사라진다
    run(store, { type: 'updateColumn', tableId: 'c', columnId: 'c.id', set: { nullable: true } });
    expect(store.getSchema().relationships[0]?.parentCardinality).toBe('zeroOrOne');
    expect(codes(store.getSchema(), 'FK_LINKED_NULL_MISMATCH')).toBe(0);
    expect(codes(store.getSchema(), 'FK_NULL_RULE')).toBe(0);
  });

  it('(4′) 연결 컬럼의 NULL 여부를 바꿔도 그 컬럼을 소유하지 않은 관계의 카디널리티는 바뀌지 않는다', () => {
    const store = createStore(s0());
    run(store, addRel('p1', 'c', 'zeroOrOne'));
    run(store, { type: 'updateColumn', tableId: 'c', columnId: 'c.id', set: { nullable: true } });
    run(store, { type: 'updateColumn', tableId: 'c', columnId: 'c.id', set: { nullable: false } });
    expect(store.getSchema().relationships[0]?.parentCardinality).toBe('zeroOrOne');
  });

  it('(5) 소유 컬럼은 역방향 동기화가 그대로다: c.g_gid를 NOT NULL로 → g → c가 one', () => {
    const store = createStore(s0());
    run(store, addRel('g', 'c', 'zeroOrOne'));
    expect(col(store, 'c', 'c.g_gid').nullable).toBe(true);
    run(store, {
      type: 'updateColumn',
      tableId: 'c',
      columnId: 'c.g_gid',
      set: { nullable: false },
    });
    expect(store.getSchema().relationships[0]?.parentCardinality).toBe('one');
  });
});

describe('NULL 규칙 D3 세부 (design.md §3.2)', () => {
  it('필수 비식별 관계로 만들어도 NULL 허용 연결 컬럼은 NULL 허용으로 남는다(경고만)', () => {
    const base = s0();
    (base.tables[2]?.columns[1] as Column).nullable = true;
    const store = createStore(base);
    run(store, addRel('p1', 'c', 'one'));
    expect(col(store, 'c', 'c.id').nullable).toBe(true);
    expect(codes(store.getSchema(), 'FK_LINKED_NULL_MISMATCH')).toBe(1);
  });

  it('식별 관계로 PK가 된 연결 컬럼은 PK라서 NOT NULL이다', () => {
    const base = s0();
    (base.tables[2]?.columns[1] as Column).nullable = true;
    const store = createStore(base);
    run(store, addRel('p1', 'c', 'one', true));
    expect(col(store, 'c', 'c.id')).toMatchObject({ primaryKey: true, nullable: false });
  });

  it('한 관계가 소유하고 필수 관계가 연결한 통합 컬럼은 소유 관계를 따른다: 소유 관계를 선택으로 → NULL 허용, 연결 관계 경고', () => {
    const store = createStore(
      schema(
        [
          table('a', [column('a', 'k', 'INT', pk)]),
          table('b', [column('b', 'k', 'INT', pk)]),
          table('c', [column('c', 'cid', 'INT', pk), column('c', 'k', 'INT', { nullable: false })]),
        ],
        [
          rel('a', ['a.k'], 'c', ['c.k'], { id: 'owner' }),
          rel('b', ['b.k'], 'c', ['c.k'], { id: 'linker', ownedChildColumnIds: [] }),
        ],
      ),
    );
    run(store, {
      type: 'updateRelationship',
      relationshipId: 'owner',
      set: { parentCardinality: 'zeroOrOne' },
    });
    expect(col(store, 'c', 'c.k').nullable).toBe(true);
    const findings = validateSchema(store.getSchema());
    expect(
      findings.filter((f) => f.code === 'FK_LINKED_NULL_MISMATCH').map((f) => f.elementId),
    ).toEqual(['linker']);
    expect(findings.filter((f) => f.code === 'FK_NULL_RULE')).toEqual([]);
  });

  it('AC-REL-003 ⑧: 필수 관계의 NULL 허용 연결 컬럼은 FK_LINKED_NULL_MISMATCH 한 건이고 FK_NULL_RULE은 0건이다', () => {
    const s = schema(
      [
        table('p', [column('p', 'id', 'INT', pk)]),
        table('c', [column('c', 'cid', 'INT', pk), column('c', 'id', 'INT', { nullable: true })]),
      ],
      [rel('p', ['p.id'], 'c', ['c.id'], { id: 'r', ownedChildColumnIds: [] })],
    );
    const findings = validateSchema(s);
    const linked = findings.filter((f) => f.code === 'FK_LINKED_NULL_MISMATCH');
    expect(linked).toHaveLength(1);
    expect(linked[0]).toMatchObject({
      severity: 'warning',
      elementKind: 'relationship',
      elementId: 'r',
      relatedIds: ['c.id'],
    });
    expect(findings.filter((f) => f.code === 'FK_NULL_RULE')).toEqual([]);
  });

  it('소유 컬럼의 어긋남은 지금처럼 FK_NULL_RULE이다', () => {
    const s = schema(
      [
        table('p', [column('p', 'id', 'INT', pk)]),
        table('c', [column('c', 'cid', 'INT', pk), column('c', 'id', 'INT', { nullable: true })]),
      ],
      [rel('p', ['p.id'], 'c', ['c.id'], { id: 'r' })],
    );
    expect(codes(s, 'FK_NULL_RULE')).toBe(1);
    expect(codes(s, 'FK_LINKED_NULL_MISMATCH')).toBe(0);
  });
});
