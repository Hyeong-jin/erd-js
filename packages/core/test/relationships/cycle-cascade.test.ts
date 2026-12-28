// SPEC-REL-001 M1a 작업 3 — 식별 고리에서 PK 추가 연쇄의 종료 (REQ-REL-001 둘째 문장, design.md §2.4, AC-REL-001 (아)·(자)).
// 시험용 감시: 관계 만들기 규칙의 호출 수가 상한을 넘으면 예외를 던져, 끝나지 않는 연쇄가 시험 실행기를 멈추지 않고 실패로 끝나게 한다.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createStore, ownedColumnIds } from '../../src/model/index.js';
import type { Command, Relationship, Schema, Store } from '../../src/model/index.js';
import { column, rel, schema, table } from '../commands/fixtures.js';
import { deepDiff } from '../support/deep-diff.js';

const watchdog = vi.hoisted(() => ({ calls: 0, limit: 200 }));

vi.mock('../../src/model/relationship-columns.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../src/model/relationship-columns.js')>();
  return {
    ...original,
    applyCreateRelationshipRule: (
      ...args: Parameters<typeof original.applyCreateRelationshipRule>
    ) => {
      watchdog.calls += 1;
      if (watchdog.calls > watchdog.limit) {
        throw new Error(`watchdog: create-relationship rule ran more than ${watchdog.limit} times`);
      }
      return original.applyCreateRelationshipRule(...args);
    },
  };
});

beforeEach(() => {
  watchdog.calls = 0;
});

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

function relById(s: Schema, id: string): Relationship {
  const found = s.relationships.find((r) => r.id === id);
  if (found === undefined) throw new Error(`no relationship ${id}`);
  return found;
}

function columnsOf(s: Schema, tableId: string): Schema['tables'][number]['columns'] {
  return s.tables.find((t) => t.id === tableId)?.columns ?? [];
}

describe('AC-REL-001 (아) 불러온 식별 고리 A ↔ B에서 PK 추가 연쇄가 끝난다', () => {
  it('A.x를 PK에 더하면 고리 위 관계마다 쌍 하나씩만 덧붙고 컬럼은 정확히 여섯 개다', () => {
    const store = createStore(
      schema(
        [
          table('A', [column('A', 'a', 'INT', pk), column('A', 'x', 'INT', { nullable: true })]),
          table('B', [column('B', 'b', 'INT', pk), column('B', 'x', 'INT', pk)]),
        ],
        [
          rel('A', ['A.a'], 'B', ['B.x'], { id: 'AB', identifying: true }),
          rel('B', ['B.x'], 'A', ['A.a'], { id: 'BA', identifying: true }),
        ],
      ),
    );
    run(store, {
      type: 'updateColumn',
      tableId: 'A',
      columnId: 'A.x',
      set: { primaryKey: true, nullable: false },
    });
    const s = store.getSchema();
    expect(columnsOf(s, 'A').map((c) => c.id)).toEqual(['A.a', 'A.x', 'A.A_x']);
    expect(columnsOf(s, 'B').map((c) => c.id)).toEqual(['B.b', 'B.x', 'B.A_x']);
    for (const c of [...columnsOf(s, 'A'), ...columnsOf(s, 'B')]) {
      expect([c.id, c.primaryKey, c.nullable, c.dataType]).toEqual([c.id, true, false, 'INT']);
    }
    const names = [...columnsOf(s, 'A'), ...columnsOf(s, 'B')].map((c) => c.physicalName);
    expect(names).not.toContain('A_x_2');
    const ab = relById(s, 'AB');
    expect([ab.parentColumnIds, ab.childColumnIds]).toEqual([
      ['A.a', 'A.x'],
      ['B.x', 'B.A_x'],
    ]);
    expect(ownedColumnIds(ab)).toContain('B.A_x');
    const ba = relById(s, 'BA');
    expect([ba.parentColumnIds, ba.childColumnIds]).toEqual([
      ['B.x', 'B.A_x'],
      ['A.a', 'A.A_x'],
    ]);
    expect(ownedColumnIds(ba)).toContain('A.A_x');
    expect(s.relationships.map((r) => r.id)).toEqual(['AB', 'BA']);
  });
});

describe('AC-REL-001 (자) 복합 PK 부모 P → A 식별 만들기: 한 명령에서 연쇄가 두 번 돌고 제한은 연쇄마다 센다', () => {
  it('AB·BA가 부모 PK의 새 컬럼마다 쌍 하나씩을 받아 부모 PK 전체를 참조한다', () => {
    const store = createStore(
      schema(
        [
          table('P', [column('P', 'p1', 'INT', pk), column('P', 'p2', 'INT', pk)]),
          table('A', [column('A', 'k', 'INT', pk)]),
          table('B', [column('B', 'k', 'INT', pk)]),
        ],
        [
          rel('A', ['A.k'], 'B', ['B.k'], { id: 'AB', identifying: true }),
          rel('B', ['B.k'], 'A', ['A.k'], { id: 'BA', identifying: true }),
        ],
      ),
    );
    run(store, {
      type: 'addRelationship',
      relationship: {
        parentTableId: 'P',
        childTableId: 'A',
        identifying: true,
        parentCardinality: 'one',
        childCardinality: 'zeroOrMany',
      },
    });
    const s = store.getSchema();
    expect(columnsOf(s, 'A').map((c) => c.id)).toEqual(['A.k', 'A.P_p1', 'A.P_p2']);
    expect(columnsOf(s, 'B').map((c) => c.id)).toEqual(['B.k', 'B.P_p1', 'B.P_p2']);
    for (const c of [...columnsOf(s, 'A'), ...columnsOf(s, 'B')]) {
      expect([c.id, c.primaryKey, c.nullable, c.dataType]).toEqual([c.id, true, false, 'INT']);
    }
    expect(s.relationships).toHaveLength(3);
    const [ab, ba, pa] = s.relationships as [Relationship, Relationship, Relationship];
    expect([ab.id, ba.id]).toEqual(['AB', 'BA']);
    expect([pa.parentTableId, pa.parentColumnIds, pa.childColumnIds]).toEqual([
      'P',
      ['P.p1', 'P.p2'],
      ['A.P_p1', 'A.P_p2'],
    ]);
    expect(ownedColumnIds(pa)).toEqual(['A.P_p1', 'A.P_p2']);
    expect([ab.parentColumnIds, ab.childColumnIds]).toEqual([
      ['A.k', 'A.P_p1', 'A.P_p2'],
      ['B.k', 'B.P_p1', 'B.P_p2'],
    ]);
    expect(ownedColumnIds(ab)).toEqual(['B.k', 'B.P_p1', 'B.P_p2']);
    expect([ba.parentColumnIds, ba.childColumnIds]).toEqual([
      ['B.k', 'B.P_p1', 'B.P_p2'],
      ['A.k', 'A.P_p1', 'A.P_p2'],
    ]);
    expect(ownedColumnIds(ba)).toEqual(['A.k']);
  });
});
