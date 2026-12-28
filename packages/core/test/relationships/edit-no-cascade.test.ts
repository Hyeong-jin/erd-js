// SPEC-REL-001 M3 작업 1 — 재연결·대응 변경·뒤집기는 관계 삭제 연쇄를 쓰지 않는다
// (REQ-REL-010, design.md §4.3·§4.6, AC-REL-010, 위험 B-8).
// 장면 C·C′의 기대값과 무작위 스키마 200개의 불변식 (1)~(5)를 본다. 관계 삭제 연쇄(removeRelationshipCascade)는 시험용 감시로 호출 수를 센다.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createStore, ownedColumnIds } from '../../src/model/index.js';
import type { Column, Command, Relationship, Schema, Store } from '../../src/model/index.js';
import { column, schema, table } from '../commands/fixtures.js';
import { deepDiff } from '../support/deep-diff.js';
import { createRng, randomSchema } from '../support/random-schema.js';
import type { Rng } from '../support/random-schema.js';

const watch = vi.hoisted(() => ({ calls: 0 }));

vi.mock('../../src/model/commands/cascade.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../src/model/commands/cascade.js')>();
  return {
    ...original,
    removeRelationshipCascade: (
      ...args: Parameters<typeof original.removeRelationshipCascade>
    ): void => {
      watch.calls += 1;
      original.removeRelationshipCascade(...args);
    },
  };
});

beforeEach(() => {
  watch.calls = 0;
});

const pk = { primaryKey: true, nullable: false } as const;
const TYPE_FIELDS = new Set(['dataType', 'length', 'precision', 'scale', 'physicalTypes']);

type EditCommand = Extract<
  Command,
  { type: 'reconnectRelationship' | 'remapRelationship' | 'reverseRelationship' }
>;

function relById(s: Schema, id: string): Relationship {
  const found = s.relationships.find((r) => r.id === id);
  if (found === undefined) throw new Error(`no relationship ${id}`);
  return found;
}

function columnsOf(s: Schema, tableId: string): Column[] {
  return s.tables.find((t) => t.id === tableId)?.columns ?? [];
}

function columnOf(s: Schema, tableId: string, columnId: string): Column {
  const found = columnsOf(s, tableId).find((c) => c.id === columnId);
  if (found === undefined) throw new Error(`no column ${tableId}/${columnId}`);
  return found;
}

const key = (tableId: string, columnId: string): string => `${tableId}\u0000${columnId}`;

/**
 * 불변식 (1)~(5) (AC-REL-010 Then). 위반마다 문장 하나를 돌려준다(빈 목록 = 성립).
 * (4)의 판정은 컬럼마다 명령 전후 JSON의 필드 차이와 관계별 덧붙은 쌍 목록을 대조한다.
 */
function violations(before: Schema, after: Schema, editedId: string): string[] {
  const out: string[] = [];
  const tableIds = (s: Schema): string => JSON.stringify(s.tables.map((t) => t.id).sort());
  if (tableIds(before) !== tableIds(after)) out.push('(1) table ID set changed');
  const relIds = (s: Schema): string => JSON.stringify(s.relationships.map((r) => r.id));
  if (relIds(before) !== relIds(after)) out.push('(2) relationship ID list changed');

  const editedBefore = relById(before, editedId);
  const editedAfter = after.relationships.find((r) => r.id === editedId) ?? editedBefore;
  const ownedBefore = new Set(ownedColumnIds(editedBefore));
  const used = new Set<string>();
  const appended = new Set<string>();
  const prefix = (a: readonly string[], b: readonly string[]): boolean =>
    JSON.stringify(b.slice(0, a.length)) === JSON.stringify(a);
  for (const rel of after.relationships) {
    for (const id of rel.childColumnIds) used.add(key(rel.childTableId, id));
    for (const id of rel.parentColumnIds) used.add(key(rel.parentTableId, id));
    if (rel.id === editedId) continue;
    const old = before.relationships.find((r) => r.id === rel.id);
    if (old === undefined) continue;
    // (5) 편집하지 않은 관계는 덧붙기만 한다
    if (!prefix(old.parentColumnIds, rel.parentColumnIds)) out.push(`(5) ${rel.id} parent pairs`);
    if (!prefix(old.childColumnIds, rel.childColumnIds)) out.push(`(5) ${rel.id} child pairs`);
    for (const id of rel.childColumnIds.slice(old.childColumnIds.length)) {
      appended.add(key(rel.childTableId, id));
    }
  }

  for (const tableBefore of before.tables) {
    const tableAfter = after.tables.find((t) => t.id === tableBefore.id);
    if (tableAfter === undefined) continue;
    const afterById = new Map(tableAfter.columns.map((c) => [c.id, c]));
    // (3) 사라진 컬럼은 편집한 관계가 소유했고 이제 어느 관계도 쓰지 않는 옛 자식 테이블의 FK 컬럼뿐
    for (const c of tableBefore.columns) {
      if (afterById.has(c.id)) continue;
      const allowed =
        tableBefore.id === editedBefore.childTableId &&
        ownedBefore.has(c.id) &&
        !used.has(key(tableBefore.id, c.id));
      if (!allowed) out.push(`(3) column ${tableBefore.id}/${c.id} removed`);
    }
    const excluded =
      tableBefore.id === editedBefore.childTableId || tableBefore.id === editedAfter.childTableId;
    if (excluded) continue;
    // (4) 다른 테이블: 새 컬럼과 바뀐 컬럼은 (4ㄱ) 타입 속성만 바뀜, 또는 (4ㄴ) 덧붙은 쌍의 자식 컬럼
    const beforeById = new Map(tableBefore.columns.map((c) => [c.id, c]));
    for (const c of tableAfter.columns) {
      const old = beforeById.get(c.id);
      const isAppended = appended.has(key(tableAfter.id, c.id));
      if (old === undefined) {
        if (!isAppended) out.push(`(4) new column ${tableAfter.id}/${c.id}`);
        continue;
      }
      const fields = new Set([...Object.keys(old), ...Object.keys(c)]);
      const changed = [...fields].filter(
        (f) =>
          JSON.stringify((old as unknown as Record<string, unknown>)[f]) !==
          JSON.stringify((c as unknown as Record<string, unknown>)[f]),
      );
      const typeOnly = changed.every((f) => TYPE_FIELDS.has(f));
      const linked =
        isAppended &&
        changed.every(
          (f) =>
            TYPE_FIELDS.has(f) ||
            (f === 'primaryKey' && !old.primaryKey && c.primaryKey) ||
            (f === 'nullable' && old.nullable && !c.nullable),
        );
      if (!typeOnly && !linked) {
        out.push(`(4) column ${tableAfter.id}/${c.id} changed ${changed.join(',')}`);
      }
    }
  }
  return out;
}

/** 명령 하나를 실행해 성공하면 불변식·되돌리기·감시를 확인한다. 성공 여부를 돌려준다 */
function runChecked(store: Store, command: EditCommand): boolean {
  const before = store.getSchema();
  watch.calls = 0;
  const result = store.execute(command);
  expect(watch.calls, 'removeRelationshipCascade calls').toBe(0);
  if (!result.ok) {
    expect(deepDiff(store.getSchema(), before)).toEqual([]);
    return false;
  }
  const after = store.getSchema();
  expect(violations(before, after, command.id), JSON.stringify(command)).toEqual([]);
  // 바뀐 것이 없는 성공(자기 참조 뒤집기, 같은 테이블로의 재연결)은 기록이 없으므로 되돌리기를 보지 않고 변경으로 세지 않는다
  if (result.event === null) {
    expect(deepDiff(after, before)).toEqual([]);
    return false;
  }
  store.undo();
  expect(deepDiff(store.getSchema(), before)).toEqual([]);
  store.redo();
  expect(deepDiff(store.getSchema(), after)).toEqual([]);
  return true;
}

function ok(store: Store, command: Command): void {
  const result = store.execute(command);
  if (!result.ok) throw new Error(`rejected: ${result.reason.code} ${result.reason.message}`);
}

function addRel(
  id: string,
  parentTableId: string,
  childTableId: string,
  identifying: boolean,
): Command {
  return {
    type: 'addRelationship',
    relationship: {
      id,
      parentTableId,
      childTableId,
      identifying,
      parentCardinality: 'one',
      childCardinality: 'zeroOrMany',
    },
  };
}

/**
 * 장면 C(spare면 C′). 식별 사슬 a → b → gc와 사슬 밖 비식별 관계 셋.
 * 새 FK 이름(REQ-CORE-013 개정): b.a_id(a 고유 키, 이미 a_로 시작해 그대로), gc.b_no(b 고유 키, 같은 이유), gc.a_id(b가 받은 키라 이름 그대로)
 */
function sceneC(spare = false): Store {
  const store = createStore(
    schema([
      table('a', [column('a', 'a_id', 'INT', pk)]),
      table('b', [column('b', 'b_no', 'INT', pk)]),
      table('gc', [
        column('gc', 'g_no', 'INT', pk),
        ...(spare ? [column('gc', 'a3_a_sub', 'INT', { nullable: true })] : []),
      ]),
      table('a2', [column('a2', 'a_id', 'BIGINT', pk)]),
      table('a3', [column('a3', 'a_id', 'INT', pk), column('a3', 'a_sub', 'INT', pk)]),
      table('x', [column('x', 'x_id', 'INT', pk)]),
      table('y', [column('y', 'y_id', 'INT', pk)]),
      table('z', [column('z', 'z_id', 'INT', pk)]),
    ]),
  );
  ok(store, addRel('ab', 'a', 'b', true));
  ok(store, addRel('bgc', 'b', 'gc', true));
  ok(store, addRel('xy', 'x', 'y', false));
  ok(store, addRel('yz', 'y', 'z', false));
  ok(store, addRel('zx', 'z', 'x', false));
  return store;
}

describe('AC-REL-010 장면 C: 식별 사슬에서 재연결·대응 변경이 지우지 않는다 (REQ-REL-010)', () => {
  it('장면 C의 출발 상태: b.a_id 소유 PK, gc가 b의 PK 두 컬럼을 소유 PK로 가진다', () => {
    const s = sceneC().getSchema();
    expect(ownedColumnIds(relById(s, 'ab'))).toEqual(['b.a_id']);
    expect(relById(s, 'bgc').childColumnIds).toEqual(['gc.b_no', 'gc.a_id']);
    expect(ownedColumnIds(relById(s, 'bgc'))).toEqual(['gc.b_no', 'gc.a_id']);
    expect(s.relationships).toHaveLength(5);
  });

  it('(가) a → b의 부모 끝을 a2로: b.a_id·gc.a_id가 BIGINT, gc의 컬럼 수와 관계 그대로', () => {
    const store = sceneC();
    const gcBefore = columnsOf(store.getSchema(), 'gc').length;
    expect(
      runChecked(store, { type: 'reconnectRelationship', id: 'ab', end: 'parent', tableId: 'a2' }),
    ).toBe(true);
    const s = store.getSchema();
    expect(columnOf(s, 'b', 'b.a_id').dataType).toBe('BIGINT');
    expect(columnOf(s, 'gc', 'gc.a_id').dataType).toBe('BIGINT');
    expect(columnsOf(s, 'gc')).toHaveLength(gcBefore);
    expect(relById(s, 'ab').parentTableId).toBe('a2');
    expect(s.relationships.map((r) => r.id)).toEqual(['ab', 'bgc', 'xy', 'yz', 'zx']);
  });

  it('(나) a → b의 쌍을 [a_id → b.b_no]로: b.b_no 연결, b.a_id는 소유 표시만 떨어지고 PK에 남음, gc 그대로', () => {
    const store = sceneC();
    const gcBefore = columnsOf(store.getSchema(), 'gc');
    expect(
      runChecked(store, {
        type: 'remapRelationship',
        id: 'ab',
        pairs: [{ parentColumnId: 'a.a_id', childColumnId: 'b.b_no' }],
      }),
    ).toBe(true);
    const s = store.getSchema();
    expect(relById(s, 'ab').childColumnIds).toEqual(['b.b_no']);
    expect(ownedColumnIds(relById(s, 'ab'))).toEqual([]);
    expect(columnOf(s, 'b', 'b.a_id')).toMatchObject({ primaryKey: true });
    expect(columnsOf(s, 'gc')).toEqual(gcBefore);
  });

  it('(다) a → b의 부모 끝을 a3로: b에 새 소유 PK a3_a_sub, PK 추가 연쇄로 gc에 a3_a_sub와 bgc 쌍 하나', () => {
    const store = sceneC();
    expect(
      runChecked(store, { type: 'reconnectRelationship', id: 'ab', end: 'parent', tableId: 'a3' }),
    ).toBe(true);
    const s = store.getSchema();
    expect(relById(s, 'ab').childColumnIds).toEqual(['b.a_id', 'b.a3_a_sub']);
    expect(ownedColumnIds(relById(s, 'ab'))).toEqual(['b.a_id', 'b.a3_a_sub']);
    expect(columnOf(s, 'b', 'b.a3_a_sub')).toMatchObject({ primaryKey: true, nullable: false });
    expect(relById(s, 'bgc').childColumnIds).toEqual(['gc.b_no', 'gc.a_id', 'gc.a3_a_sub']);
    expect(ownedColumnIds(relById(s, 'bgc'))).toContain('gc.a3_a_sub');
  });

  it('(라) a → b의 자식 끝을 다른 테이블로: 손자가 있는 식별 관계라 거부, 모델 그대로', () => {
    const store = sceneC();
    const before = store.getSchema();
    const result = store.execute({
      type: 'reconnectRelationship',
      id: 'ab',
      end: 'child',
      tableId: 'x',
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason.message).toMatch(/parent column of relationship/);
    expect(deepDiff(store.getSchema(), before)).toEqual([]);
  });

  it('(마) 사슬 밖 비식별 관계마다 재연결·대응 변경·뒤집기가 (1)~(5)를 지킨다', () => {
    for (const id of ['xy', 'yz', 'zx']) {
      const parentColumnId = relById(sceneC().getSchema(), id).parentColumnIds[0] as string;
      const commands: EditCommand[] = [
        { type: 'reconnectRelationship', id, end: 'child', tableId: 'a2' },
        { type: 'reconnectRelationship', id, end: 'parent', tableId: 'a2' },
        { type: 'remapRelationship', id, pairs: [{ parentColumnId, childColumnId: null }] },
        { type: 'reverseRelationship', id },
      ];
      for (const command of commands) expect(runChecked(sceneC(), command)).toBe(true);
    }
  });

  it('(바) 장면 C′에서 (다): gc에 새 컬럼 없이 기존 gc.a3_a_sub(ID 그대로)가 bgc 덧붙은 쌍의 연결 컬럼이 된다', () => {
    const store = sceneC(true);
    const gcBefore = columnsOf(store.getSchema(), 'gc').map((c) => c.id);
    expect(
      runChecked(store, { type: 'reconnectRelationship', id: 'ab', end: 'parent', tableId: 'a3' }),
    ).toBe(true);
    const s = store.getSchema();
    expect(columnsOf(s, 'gc').map((c) => c.id)).toEqual(gcBefore);
    const bgc = relById(s, 'bgc');
    expect(bgc.childColumnIds).toEqual(['gc.b_no', 'gc.a_id', 'gc.a3_a_sub']);
    expect(ownedColumnIds(bgc)).not.toContain('gc.a3_a_sub');
    expect(columnOf(s, 'gc', 'gc.a3_a_sub')).toMatchObject({ primaryKey: true, nullable: false });
  });
});

/** 무작위 관계 하나에 세 명령 가운데 하나를 무작위 인자로 */
function randomCommand(rng: Rng, s: Schema): EditCommand | null {
  if (s.relationships.length === 0 || s.tables.length === 0) return null;
  const rel = rng.pick(s.relationships);
  const kind = rng.pick(['reconnect', 'reconnect', 'remap', 'reverse'] as const);
  if (kind === 'reverse') return { type: 'reverseRelationship', id: rel.id };
  if (kind === 'remap') {
    const child = columnsOf(s, rel.childTableId);
    const pairs = rel.parentColumnIds.map((parentColumnId, i) => {
      if (rng.bool(0.4)) return { parentColumnId, childColumnId: null };
      const same = rng.bool() || child.length === 0;
      return {
        parentColumnId,
        childColumnId: same ? (rel.childColumnIds[i] ?? null) : rng.pick(child).id,
      };
    });
    if (pairs.length > 1 && rng.bool(0.3)) pairs.pop();
    return { type: 'remapRelationship', id: rel.id, pairs };
  }
  const end = rng.pick(['parent', 'child'] as const);
  const target = rng.pick(s.tables);
  const choose = end === 'child' && target.columns.length > 0 && rng.bool(0.3);
  const columnIds = choose
    ? rel.parentColumnIds.map(() => (rng.bool() ? null : rng.pick(target.columns).id))
    : undefined;
  return {
    type: 'reconnectRelationship',
    id: rel.id,
    end,
    tableId: target.id,
    ...(columnIds === undefined ? {} : { columnIds }),
  };
}

describe('AC-REL-010 무작위 스키마 200개 (REQ-REL-010)', () => {
  it('성공한 모든 명령에서 (1)~(5)가 성립하고 관계 삭제 연쇄를 부르지 않는다', () => {
    let succeeded = 0;
    const kinds = new Set<string>();
    for (let seed = 1; seed <= 200; seed++) {
      const store = createStore(randomSchema(seed));
      const rng = createRng(seed * 7919);
      // 시드마다 명령 셋(앞 명령의 결과 위에서 이어 실행)
      for (let step = 0; step < 3; step++) {
        const command = randomCommand(rng, store.getSchema());
        if (command === null) break;
        if (runChecked(store, command)) {
          succeeded += 1;
          kinds.add(command.type);
        }
      }
    }
    // 명령이 없거나 모두 거부되면 불변식이 헛되이 성립하므로, 세 명령 모두 충분히 성공해야 한다
    expect(succeeded).toBeGreaterThanOrEqual(100);
    expect([...kinds].sort()).toEqual([
      'reconnectRelationship',
      'remapRelationship',
      'reverseRelationship',
    ]);
  });
});
