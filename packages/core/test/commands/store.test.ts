// 명령 계층 동작 명세 (REQ-CORE-010·011·012, design.md §5).
// 명령마다: 적용 → 변경 이벤트 → 실행 취소로 원래 상태 → 다시 실행으로 같은 상태, 그리고 거부 시 모델 불변.
import { describe, expect, it } from 'vitest';
import {
  buildDerivedIndex,
  createStore,
  ErdError,
  isForeignKey,
  parseJsonSchema,
  serializeJsonSchema,
} from '../../src/model/index.js';
import type { ChangeEvent, Command, Schema, Store, Table } from '../../src/model/index.js';
import { deepDiff } from '../support/deep-diff.js';
import { column, columnKeys, isEmptyEvent, rel, schema, table } from './fixtures.js';

function base(): Schema {
  return schema(
    [
      table('member', [
        column('member', 'member_id', 'BIGINT', { primaryKey: true, nullable: false }),
        column('member', 'name', 'VARCHAR', { length: 50, extra: { 'x-ui': { w: 1 } } }),
      ]),
      table(
        'orders',
        [
          column('orders', 'order_id', 'BIGINT', { primaryKey: true, nullable: false }),
          column('orders', 'member_id', 'BIGINT', { nullable: false }),
        ],
        {
          position: { x: 10, y: 20, extra: { pinned: true } },
          indexes: [{ id: 'orders:ix:ix1', name: 'ix1', columnIds: ['orders.member_id'] }],
        },
      ),
      table('note', [column('note', 'body', 'TEXT')]),
    ],
    [rel('member', ['member.member_id'], 'orders', ['orders.member_id'])],
  );
}

function recording(store: Store): ChangeEvent[] {
  const events: ChangeEvent[] = [];
  store.subscribe((e) => events.push(e));
  return events;
}

/** 명령 하나를 실행하고, 실행 취소·다시 실행이 상태를 정확히 되돌리고 되살리는지 확인한다. */
function roundTrip(store: Store, command: Command): ChangeEvent {
  const before = store.getSchema();
  const result = store.execute(command);
  if (!result.ok) throw new Error(`rejected: ${result.reason.code} ${result.reason.message}`);
  const after = store.getSchema();
  expect(result.event).not.toBeNull();
  expect(store.undo()?.cause).toBe('undo');
  // SPEC-AREA-001 §3.1·§12.1: 탭(view.subjectAreaId)은 기록 밖이라 빼고 비교한다
  expect(deepDiff(withoutTab(store.getSchema()), withoutTab(before))).toEqual([]);
  expect(store.redo()?.cause).toBe('redo');
  expect(deepDiff(withoutTab(store.getSchema()), withoutTab(after))).toEqual([]);
  return result.event as ChangeEvent;
}

/** SPEC-AREA-001 §12.1: 보기 설정에서 탭(subjectAreaId)을 뺀 스키마 */
function withoutTab(schema: Schema): Schema {
  if (schema.view?.subjectAreaId === undefined) return schema;
  const view = { ...schema.view };
  delete view.subjectAreaId;
  return { ...schema, view };
}

describe('저장소 만들기', () => {
  it('입력을 검사·복사해 보관하고, 입력 객체를 나중에 바꿔도 저장소는 바뀌지 않는다', () => {
    const input = base();
    const store = createStore(input);
    expect(deepDiff(store.getSchema(), base())).toEqual([]);
    (input.tables[0] as { physicalName: string }).physicalName = 'mutated';
    expect(store.getSchema().tables[0]?.physicalName).toBe('member');
  });

  it('구조가 틀린 스키마는 INVALID_SCHEMA 오류로 거부한다', () => {
    const broken = { ...base(), tables: [{ id: 'x' }] } as unknown as Schema;
    expect(() => createStore(broken)).toThrow(ErdError);
  });

  it('소유 목록을 정규화한 모양으로 보관한다(design.md §3.3)', () => {
    const s = base();
    (s.relationships[0] as { ownedChildColumnIds?: string[] }).ownedChildColumnIds = [
      'orders.member_id',
    ];
    const stored = createStore(s).getSchema().relationships[0];
    expect(stored !== undefined && 'ownedChildColumnIds' in stored).toBe(false);
  });

  it('파생 색인을 함께 제공한다', () => {
    const store = createStore(base());
    expect(isForeignKey(store.getIndex(), 'orders.member_id')).toBe(true);
    expect(store.getIndex()).toBe(store.getIndex());
  });
});

describe('컬럼 명령', () => {
  it('updateColumn: 필드를 바꾸고, 바꾸지 않은 필드와 모르는 필드는 그대로 둔다', () => {
    const store = createStore(base());
    const event = roundTrip(store, {
      type: 'updateColumn',
      tableId: 'member',
      columnId: 'member.name',
      set: { dataType: 'TEXT', length: undefined, comment: 'c' },
    });
    expect(event.cause).toBe('command');
    expect(columnKeys(event, 'updated')).toEqual(['member/member.name']);
    const col = store.getSchema().tables[0]?.columns[1];
    expect(col).toEqual({
      id: 'member.name',
      physicalName: 'name',
      dataType: 'TEXT',
      nullable: true,
      primaryKey: false,
      comment: 'c',
      extra: { 'x-ui': { w: 1 } },
    });
  });

  it('updateColumn: 바뀌지 않은 테이블 객체는 참조가 그대로다', () => {
    const store = createStore(base());
    const [member, orders, note] = store.getSchema().tables;
    store.execute({
      type: 'updateColumn',
      tableId: 'note',
      columnId: 'note.body',
      set: { comment: 'x' },
    });
    const next = store.getSchema().tables;
    expect(next[0]).toBe(member);
    expect(next[1]).toBe(orders);
    expect(next[2]).not.toBe(note);
  });

  it('같은 값을 쓰는 명령은 아무것도 바꾸지 않고 이벤트·실행 취소 기록도 남기지 않는다', () => {
    const store = createStore(base());
    const events = recording(store);
    const before = store.getSchema();
    const result = store.execute({
      type: 'updateColumn',
      tableId: 'member',
      columnId: 'member.name',
      set: { dataType: 'VARCHAR', extra: { 'x-ui': { w: 1 } } },
    });
    expect(result).toEqual({ ok: true, event: null });
    expect(store.getSchema()).toBe(before);
    expect(events).toEqual([]);
    expect(store.canUndo()).toBe(false);
  });

  it('거부된 명령은 모델·기록·이벤트를 바꾸지 않는다', () => {
    const store = createStore(base());
    const events = recording(store);
    const before = store.getSchema();
    const cases: [Command, string][] = [
      [{ type: 'updateColumn', tableId: 'member', columnId: 'nope', set: {} }, 'NOT_FOUND'],
      [{ type: 'updateColumn', tableId: 'nope', columnId: 'x', set: {} }, 'NOT_FOUND'],
      [
        {
          type: 'updateColumn',
          tableId: 'member',
          columnId: 'member.name',
          set: { physicalName: undefined },
        } as unknown as Command,
        'INVALID_VALUE',
      ],
      [
        {
          type: 'updateColumn',
          tableId: 'member',
          columnId: 'member.name',
          set: { id: 'other' },
        } as unknown as Command,
        'INVALID_VALUE',
      ],
      [
        {
          type: 'updateColumn',
          tableId: 'member',
          columnId: 'member.name',
          set: { length: Number.NaN },
        },
        'INVALID_VALUE',
      ],
      [
        {
          type: 'updateColumn',
          tableId: 'member',
          columnId: 'member.name',
          set: { extra: { dataType: 'clash' } },
        },
        'INVALID_VALUE',
      ],
      [{ type: 'nope' } as unknown as Command, 'INVALID_VALUE'],
    ];
    for (const [command, code] of cases) {
      const result = store.execute(command);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.reason.code).toBe(code);
        expect(result.reason.message.length).toBeGreaterThan(0);
      }
    }
    expect(store.getSchema()).toBe(before);
    expect(events).toEqual([]);
    expect(store.canUndo()).toBe(false);
  });

  it('addColumn: 지정한 위치에 넣고, 같은 ID나 범위 밖 위치는 거부한다', () => {
    const store = createStore(base());
    const event = roundTrip(store, {
      type: 'addColumn',
      tableId: 'note',
      column: column('note', 'title', 'VARCHAR'),
      index: 0,
    });
    expect(columnKeys(event, 'added')).toEqual(['note/note.title']);
    expect(store.getSchema().tables[2]?.columns.map((c) => c.id)).toEqual([
      'note.title',
      'note.body',
    ]);
    const dup = store.execute({
      type: 'addColumn',
      tableId: 'note',
      column: column('note', 'body', 'INT'),
    });
    expect(dup.ok ? '' : dup.reason.code).toBe('DUPLICATE_ID');
    const far = store.execute({
      type: 'addColumn',
      tableId: 'note',
      column: column('note', 'z', 'INT'),
      index: 9,
    });
    expect(far.ok ? '' : far.reason.code).toBe('INVALID_VALUE');
  });

  it('removeColumn: 인덱스의 컬럼 목록에서도 빼고, 관계가 쓰는 컬럼은 거부한다', () => {
    const store = createStore(base());
    const inUse = store.execute({
      type: 'removeColumn',
      tableId: 'orders',
      columnId: 'orders.member_id',
    });
    expect(inUse.ok ? '' : inUse.reason.code).toBe('IN_USE');

    store.execute({
      type: 'addIndex',
      tableId: 'member',
      index: { id: 'member:ix:n', name: 'n', columnIds: ['member.name', 'member.member_id'] },
    });
    const event = roundTrip(store, {
      type: 'removeColumn',
      tableId: 'member',
      columnId: 'member.name',
    });
    expect(columnKeys(event, 'removed')).toEqual(['member/member.name']);
    expect(event.indexes.updated).toEqual([{ tableId: 'member', id: 'member:ix:n' }]);
    expect(store.getSchema().tables[0]?.indexes?.[0]?.columnIds).toEqual(['member.member_id']);
  });

  it('moveColumn: 배열 순서를 바꾼다', () => {
    const store = createStore(base());
    const event = roundTrip(store, {
      type: 'moveColumn',
      tableId: 'member',
      columnId: 'member.name',
      index: 0,
    });
    expect(columnKeys(event, 'updated')).toEqual(['member/member.name']);
    expect(store.getSchema().tables[0]?.columns.map((c) => c.id)).toEqual([
      'member.name',
      'member.member_id',
    ]);
  });
});

describe('테이블 명령', () => {
  it('updateTable: 위치만 넘기면 기존 위치의 모르는 필드를 지킨다', () => {
    const store = createStore(base());
    const event = roundTrip(store, {
      type: 'updateTable',
      tableId: 'orders',
      set: { position: { x: 99, y: 1 }, physicalName: 'orders2' },
    });
    expect(event.tables.updated).toEqual(['orders']);
    expect(store.getSchema().tables[1]?.position).toEqual({ x: 99, y: 1, extra: { pinned: true } });
    expect(store.getSchema().tables[1]?.physicalName).toBe('orders2');
  });

  it('addTable·removeTable: 연결된 관계와 주제 영역 소속을 함께 지운다', () => {
    const store = createStore({
      ...base(),
      subjectAreas: [{ id: 'a1', name: 'A', tableIds: ['member', 'note'] }],
    });
    const added = roundTrip(store, {
      type: 'addTable',
      table: table('extra_t', [column('extra_t', 'id', 'INT', { primaryKey: true })]),
      index: 1,
    });
    expect(added.tables.added).toEqual(['extra_t']);
    expect(store.getSchema().tables.map((t) => t.id)).toEqual([
      'member',
      'extra_t',
      'orders',
      'note',
    ]);

    const removed = roundTrip(store, { type: 'removeTable', tableId: 'member' });
    expect(removed.tables.removed).toEqual(['member']);
    expect(removed.relationships.removed).toEqual([
      'member(member.member_id)-orders(orders.member_id)',
    ]);
    expect(removed.subjectAreas.updated).toEqual(['a1']);
    // M5(REQ-CORE-016): 지운 관계가 소유한 FK 컬럼 orders.member_id도 지워지고, 그 컬럼을 담던 인덱스에서도 빠진다.
    expect(columnKeys(removed, 'removed')).toEqual(['orders/orders.member_id']);
    expect(removed.indexes.updated).toEqual([{ tableId: 'orders', id: 'orders:ix:ix1' }]);
    expect(store.getSchema().relationships).toEqual([]);
    expect(store.getSchema().subjectAreas[0]?.tableIds).toEqual(['note']);

    const dup = store.execute({ type: 'addTable', table: table('note', []) });
    expect(dup.ok ? '' : dup.reason.code).toBe('DUPLICATE_ID');
    const dupColumns = store.execute({
      type: 'addTable',
      table: table('t2', [column('t2', 'a', 'INT'), column('t2', 'a', 'INT')]),
    });
    expect(dupColumns.ok ? '' : dupColumns.reason.code).toBe('DUPLICATE_ID');
  });

  it('신뢰할 수 없는 키(__proto__)가 든 모르는 필드도 자기 속성으로만 보관한다', () => {
    const store = createStore(base());
    const extra = JSON.parse('{"__proto__": {"polluted": true}, "constructor": 1}') as Record<
      string,
      never
    >;
    const result = store.execute({ type: 'addTable', table: table('evil', [], { extra }) });
    expect(result.ok).toBe(true);
    const stored = store.getSchema().tables.at(-1)?.extra as object;
    expect(Object.getPrototypeOf(stored)).toBe(Object.prototype);
    expect(Object.keys(stored)).toEqual(['__proto__', 'constructor']);
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
  });
});

describe('인덱스 명령', () => {
  it('인덱스 목록이 없던 테이블에 넣고 실행 취소하면 목록 필드가 없는 모양으로 돌아간다', () => {
    const store = createStore(base());
    const event = roundTrip(store, {
      type: 'addIndex',
      tableId: 'member',
      index: { id: 'member:ix:n', name: 'n', columnIds: ['member.name'], unique: true },
    });
    expect(event.indexes.added).toEqual([{ tableId: 'member', id: 'member:ix:n' }]);
    const updated = roundTrip(store, {
      type: 'updateIndex',
      tableId: 'member',
      indexId: 'member:ix:n',
      set: { unique: undefined, name: 'n2' },
    });
    expect(updated.indexes.updated).toEqual([{ tableId: 'member', id: 'member:ix:n' }]);
    const removed = roundTrip(store, {
      type: 'removeIndex',
      tableId: 'orders',
      indexId: 'orders:ix:ix1',
    });
    expect(removed.indexes.removed).toEqual([{ tableId: 'orders', id: 'orders:ix:ix1' }]);
    expect(store.getSchema().tables[1]?.indexes).toEqual([]);
    const bad = store.execute({
      type: 'addIndex',
      tableId: 'member',
      index: { id: 'member:ix:z', name: 'z', columnIds: ['nope'] },
    });
    expect(bad.ok ? '' : bad.reason.code).toBe('NOT_FOUND');
  });
});

describe('관계 명령', () => {
  it('addRelationship: 관계 만들기 규칙으로 FK 컬럼을 만들고 소유로 기록한다', () => {
    const store = createStore(base());
    const event = roundTrip(store, {
      type: 'addRelationship',
      relationship: {
        parentTableId: 'member',
        childTableId: 'note',
        identifying: false,
        parentCardinality: 'zeroOrOne',
        childCardinality: 'zeroOrMany',
      },
    });
    // 새 FK 이름(REQ-CORE-013 개정): 부모 PK member_id가 이미 `member_`로 시작하므로 이름 그대로 member_id
    const id = 'member(member.member_id)-note(note.member_id)';
    expect(event.relationships.added).toEqual([id]);
    expect(columnKeys(event, 'added')).toEqual(['note/note.member_id']);
    const s = store.getSchema();
    const created = s.relationships.find((r) => r.id === id);
    expect(created?.childColumnIds).toEqual(['note.member_id']);
    expect(created !== undefined && 'ownedChildColumnIds' in created).toBe(false);
    expect(s.tables[2]?.columns.at(-1)).toMatchObject({
      physicalName: 'member_id',
      dataType: 'BIGINT',
      nullable: true,
    });
    expect(isForeignKey(store.getIndex(), 'note.member_id')).toBe(true);

    // 실행 취소하면 FK 컬럼도 사라지고 FK가 아닌 것으로 조회된다.
    store.undo();
    expect(isForeignKey(store.getIndex(), 'note.member_id')).toBe(false);
  });

  it('addRelationship: 이름·타입이 같은 컬럼이 이미 있으면 연결하고 소유로 기록하지 않는다', () => {
    // 새 FK 이름 member_id(접두사 건너뛰기, REQ-CORE-013 개정)와 같은 이름·타입 컬럼 orders.member_id에 잇는다
    const store = createStore({ ...base(), relationships: [] });
    const result = store.execute({
      type: 'addRelationship',
      relationship: {
        id: 'r1',
        parentTableId: 'member',
        parentColumnIds: ['member.member_id'],
        childTableId: 'orders',
        identifying: true,
        parentCardinality: 'one',
        childCardinality: 'oneOrMany',
      },
    });
    expect(result.ok).toBe(true);
    const created = store.getSchema().relationships[0];
    expect(created?.ownedChildColumnIds).toEqual([]);
    expect(store.getSchema().tables[1]?.columns[1]).toMatchObject({
      id: 'orders.member_id',
      primaryKey: true,
    });
    if (result.ok)
      expect(columnKeys(result.event as ChangeEvent, 'updated')).toEqual([
        'orders/orders.member_id',
      ]);
  });

  it('addRelationship: 같은 끝점의 두 번째 관계는 기본 ID에 #2가 붙는다', () => {
    const store = createStore(base());
    const result = store.execute({
      type: 'addRelationship',
      relationship: {
        parentTableId: 'member',
        parentColumnIds: ['member.member_id'],
        childTableId: 'orders',
        childColumnIds: ['orders.member_id'],
        identifying: false,
        parentCardinality: 'one',
        childCardinality: 'zeroOrMany',
      },
    });
    expect(result.ok).toBe(true);
    const ids = store.getSchema().relationships.map((r) => r.id);
    // 자식 컬럼으로 고른 orders.member_id에 연결되어 끝점이 기존 관계와 같으므로 #2가 붙는다.
    // (규칙으로 만들면 같은 부모의 다른 관계가 쓰는 컬럼이라 잇지 않고 새 컬럼을 만든다, REQ-CORE-013 개정)
    expect(ids[1]).toBe('member(member.member_id)-orders(orders.member_id)#2');
  });

  it('addRelationship: 없는 테이블·컬럼, 키가 없는 부모, 같은 ID는 거부한다', () => {
    const store = createStore(base());
    const common = {
      identifying: false,
      parentCardinality: 'one',
      childCardinality: 'zeroOrMany',
    } as const;
    const codes = [
      store.execute({
        type: 'addRelationship',
        relationship: { ...common, parentTableId: 'x', childTableId: 'note' },
      }),
      store.execute({
        type: 'addRelationship',
        relationship: { ...common, parentTableId: 'member', childTableId: 'x' },
      }),
      store.execute({
        type: 'addRelationship',
        relationship: {
          ...common,
          parentTableId: 'member',
          parentColumnIds: ['nope'],
          childTableId: 'note',
        },
      }),
      store.execute({
        type: 'addRelationship',
        relationship: { ...common, parentTableId: 'note', childTableId: 'member' },
      }),
      store.execute({
        type: 'addRelationship',
        relationship: {
          ...common,
          id: 'member(member.member_id)-orders(orders.member_id)',
          parentTableId: 'member',
          childTableId: 'note',
        },
      }),
    ].map((r) => (r.ok ? 'ok' : r.reason.code));
    expect(codes).toEqual(['NOT_FOUND', 'NOT_FOUND', 'NOT_FOUND', 'INVALID_VALUE', 'DUPLICATE_ID']);
    const garbage = store.execute({
      type: 'addRelationship',
      relationship: {
        ...common,
        parentTableId: 'member',
        parentColumnIds: 'member.member_id' as unknown as string[],
        childTableId: 'note',
      },
    });
    expect(garbage.ok ? '' : garbage.reason.code).toBe('INVALID_VALUE');
  });

  it('updateRelationship·removeRelationship', () => {
    const store = createStore(base());
    const id = 'member(member.member_id)-orders(orders.member_id)';
    const updated = roundTrip(store, {
      type: 'updateRelationship',
      relationshipId: id,
      set: { childCardinality: 'oneOrMany', name: 'places' },
    });
    expect(updated.relationships.updated).toEqual([id]);
    const bad = store.execute({
      type: 'updateRelationship',
      relationshipId: id,
      set: { childCardinality: 'many' as never },
    });
    expect(bad.ok ? '' : bad.reason.code).toBe('INVALID_VALUE');
    const removed = roundTrip(store, { type: 'removeRelationship', relationshipId: id });
    expect(removed.relationships.removed).toEqual([id]);
    expect(isForeignKey(buildDerivedIndex(store.getSchema()), 'orders.member_id')).toBe(false);
  });
});

describe('그룹·주제 영역·보기 설정·스키마 필드', () => {
  it('그룹을 지우면 테이블의 소속도 지운다', () => {
    const store = createStore(base());
    roundTrip(store, { type: 'addGroup', group: { id: 'g1', name: 'G' } });
    store.execute({ type: 'updateTable', tableId: 'note', set: { groupId: 'g1' } });
    const updated = roundTrip(store, {
      type: 'updateGroup',
      groupId: 'g1',
      set: { color: '#fff' },
    });
    expect(updated.groups.updated).toEqual(['g1']);
    const removed = roundTrip(store, { type: 'removeGroup', groupId: 'g1' });
    expect(removed.groups.removed).toEqual(['g1']);
    expect(removed.tables.updated).toEqual(['note']);
    expect(store.getSchema().tables[2]?.groupId).toBeUndefined();
  });

  it('주제 영역을 지우면 보기 설정의 선택도 지운다', () => {
    const store = createStore({
      ...base(),
      view: { names: 'both', notation: 'ie', visibleFields: [], subjectAreaId: 'a1' },
    });
    roundTrip(store, {
      type: 'addSubjectArea',
      subjectArea: { id: 'a1', name: 'A', tableIds: ['member'] },
    });
    roundTrip(store, {
      type: 'updateSubjectArea',
      subjectAreaId: 'a1',
      set: { tableIds: ['member', 'note'] },
    });
    // SPEC-AREA-001 §3.1·§12.1: 영역 추가를 실행 취소하면 탭이 기록 밖에서 지워지므로(AC-AREA-004 (16)) 탭만 다시 고른다.
    // 탭만 바꾸는 명령은 기록 단계 없이 'view' 알림 하나다
    const view = store.getSchema().view as Schema['view'] & object;
    expect(store.execute({ type: 'setView', view: { ...view, subjectAreaId: 'a1' } })).toEqual({
      ok: true,
      event: null,
    });
    const events = recording(store);
    const removed = roundTrip(store, { type: 'removeSubjectArea', subjectAreaId: 'a1' });
    expect(removed.subjectAreas.removed).toEqual(['a1']);
    // SPEC-AREA-001 §3.1·§12.1: 탭 지우기는 기록 몫이 아니라 'command' 알림에 없고, 따로 'view' 알림이 뒤따른다
    expect(removed.view).toBe(false);
    expect(events.map((e) => e.cause).slice(0, 2)).toEqual(['command', 'view']);
    expect(store.getSchema().view).toEqual({ names: 'both', notation: 'ie', visibleFields: [] });
    // SPEC-AREA-001 §12.1: 실행 취소로 영역이 돌아와도 탭은 여전히 없다
    store.undo();
    expect(store.getSchema().view?.subjectAreaId).toBeUndefined();
    store.redo();
    const bad = store.execute({
      type: 'addSubjectArea',
      subjectArea: { id: 'a2', name: 'B', tableIds: ['missing'] },
    });
    expect(bad.ok ? '' : bad.reason.code).toBe('NOT_FOUND');
  });

  it('setView·updateSchema', () => {
    const store = createStore(base());
    const view = roundTrip(store, {
      type: 'setView',
      view: { names: 'logical', notation: 'idef1x', visibleFields: ['type'] },
    });
    expect(view.view).toBe(true);
    expect(view.schema).toBe(false);
    const meta = roundTrip(store, {
      type: 'updateSchema',
      set: { meta: { host: { v: 1 } }, extra: { 'x-doc': 'k' } },
    });
    expect(meta.schema).toBe(true);
    expect(meta.view).toBe(false);
    const cleared = roundTrip(store, { type: 'setView', view: undefined });
    expect(cleared.view).toBe(true);
    expect('view' in store.getSchema()).toBe(false);
  });
});

describe('묶음 명령, 실행 취소 기록, 트랜잭션', () => {
  it('batch: 모두 적용되거나 하나도 적용되지 않으며, 실행 취소 한 단계다', () => {
    const store = createStore(base());
    const before = store.getSchema();
    const rejected = store.execute({
      type: 'batch',
      commands: [
        { type: 'updateTable', tableId: 'note', set: { color: 'red' } },
        { type: 'updateTable', tableId: 'missing', set: { color: 'red' } },
      ],
    });
    expect(rejected.ok).toBe(false);
    expect(store.getSchema()).toBe(before);

    const event = roundTrip(store, {
      type: 'batch',
      commands: [
        { type: 'updateTable', tableId: 'note', set: { color: 'red' } },
        { type: 'updateTable', tableId: 'member', set: { position: { x: 1, y: 2 } } },
        { type: 'batch', commands: [{ type: 'addGroup', group: { id: 'g', name: 'g' } }] },
      ],
    });
    expect(event.tables.updated).toEqual(['note', 'member']);
    expect(event.groups.added).toEqual(['g']);
    store.undo();
    expect(store.getSchema()).not.toBe(before);
    expect(deepDiff(store.getSchema(), before)).toEqual([]);
    expect(store.canUndo()).toBe(false);
  });

  it('새 명령을 실행하면 다시 실행 기록을 비운다', () => {
    const store = createStore(base());
    store.execute({ type: 'updateTable', tableId: 'note', set: { color: 'a' } });
    store.undo();
    expect(store.canRedo()).toBe(true);
    store.execute({ type: 'updateTable', tableId: 'note', set: { color: 'b' } });
    expect(store.canRedo()).toBe(false);
    expect(store.redo()).toBeNull();
    store.undo();
    expect(store.undo()).toBeNull();
  });

  it('열린 트랜잭션: 바로 적용되지만 닫을 때 이벤트 하나·실행 취소 한 단계가 된다', () => {
    const store = createStore(base());
    const events = recording(store);
    const before = store.getSchema();
    const tx = store.beginTransaction();
    expect(tx.open).toBe(true);
    for (let i = 1; i <= 5; i++) {
      const r = tx.execute({
        type: 'updateTable',
        tableId: 'note',
        set: { position: { x: i, y: i } },
      });
      expect(r).toEqual({ ok: true, event: null });
      expect(store.getSchema().tables[2]?.position).toEqual({ x: i, y: i });
    }
    expect(tx.execute({ type: 'removeTable', tableId: 'missing' }).ok).toBe(false);
    expect(events).toEqual([]);
    expect(store.canUndo()).toBe(false);
    const event = tx.commit();
    expect(tx.open).toBe(false);
    expect(event?.tables.updated).toEqual(['note']);
    expect(events).toHaveLength(1);
    expect(tx.commit()).toBeNull();
    const closed = tx.execute({ type: 'updateTable', tableId: 'note', set: { color: 'x' } });
    expect(closed.ok ? '' : closed.reason.code).toBe('TRANSACTION_CLOSED');
    store.undo();
    expect(deepDiff(store.getSchema(), before)).toEqual([]);
    expect(store.canUndo()).toBe(false);
  });

  it('열린 트랜잭션 취소: 바꾼 것을 되돌리고 이벤트·기록을 남기지 않는다', () => {
    const store = createStore(base());
    const events = recording(store);
    const before = store.getSchema();
    const tx = store.beginTransaction();
    tx.execute({ type: 'updateTable', tableId: 'note', set: { position: { x: 1, y: 1 } } });
    tx.execute({ type: 'addColumn', tableId: 'note', column: column('note', 'n', 'INT') });
    tx.cancel();
    expect(deepDiff(store.getSchema(), before)).toEqual([]);
    expect(events).toEqual([]);
    expect(store.canUndo()).toBe(false);
    expect(tx.open).toBe(false);
  });

  it('열린 트랜잭션 중 다른 동작이 오면 먼저 그 트랜잭션을 닫는다(도착 순서)', () => {
    const store = createStore(base());
    const events = recording(store);
    const tx = store.beginTransaction();
    tx.execute({ type: 'updateTable', tableId: 'note', set: { color: 'a' } });
    store.execute({ type: 'updateTable', tableId: 'member', set: { color: 'b' } });
    expect(tx.open).toBe(false);
    expect(events.map((e) => e.tables.updated)).toEqual([['note'], ['member']]);
    const empty = store.beginTransaction();
    expect(empty.commit()).toBeNull();
    const tx2 = store.beginTransaction();
    tx2.execute({ type: 'updateTable', tableId: 'note', set: { color: 'c' } });
    const tx3 = store.beginTransaction();
    expect(tx2.open).toBe(false);
    tx3.cancel();
    expect(events).toHaveLength(3);
    const tx4 = store.beginTransaction();
    tx4.execute({ type: 'updateTable', tableId: 'note', set: { color: 'd' } });
    store.undo();
    expect(tx4.open).toBe(false);
    expect(store.getSchema().tables[2]?.color).toBe('c');
  });

  it('구독자가 이벤트 안에서 명령을 실행해도 이벤트는 도착 순서대로 전달된다', () => {
    const store = createStore(base());
    const seen: string[] = [];
    store.subscribe((e) => {
      seen.push(`a:${e.tables.updated.join()}`);
      if (e.tables.updated.includes('note')) {
        store.execute({ type: 'updateTable', tableId: 'member', set: { color: 'z' } });
      }
    });
    const unsubscribe = store.subscribe((e) => seen.push(`b:${e.tables.updated.join()}`));
    store.execute({ type: 'updateTable', tableId: 'note', set: { color: 'y' } });
    expect(seen).toEqual(['a:note', 'b:note', 'a:member', 'b:member']);
    unsubscribe();
    unsubscribe();
    store.execute({ type: 'updateTable', tableId: 'note', set: { color: 'w' } });
    expect(seen.at(-1)).toBe('a:note');
  });

  it('구독자가 던진 오류는 다른 구독자에게 전달을 마친 뒤 다시 던진다', () => {
    const store = createStore(base());
    const seen: number[] = [];
    store.subscribe(() => {
      throw new Error('boom');
    });
    store.subscribe(() => seen.push(1));
    expect(() =>
      store.execute({ type: 'updateTable', tableId: 'note', set: { color: 'y' } }),
    ).toThrow('boom');
    expect(seen).toEqual([1]);
    expect(store.getSchema().tables[2]?.color).toBe('y');
  });
});

describe('외부 스키마 교체 (세부)', () => {
  it('차이가 없으면 이벤트를 내지 않고 실행 취소 기록도 지킨다', () => {
    const store = createStore(base());
    store.execute({ type: 'updateTable', tableId: 'note', set: { color: 'a' } });
    const events = recording(store);
    expect(store.setSchema(parseJsonSchema(serializeJsonSchema(store.getSchema())))).toBeNull();
    expect(events).toEqual([]);
    expect(store.canUndo()).toBe(true);
  });

  it('추가·삭제·순서 변경·필드 변경을 모두 반영해 새 스키마와 같아진다', () => {
    const store = createStore(base());
    const next = base();
    next.tables.reverse();
    (next.tables[0] as { columns: unknown[] }).columns.unshift(column('note', 'first', 'INT'));
    next.tables.splice(1, 1, table('fresh', [column('fresh', 'id', 'INT')]));
    next.tables[1] = { ...(next.tables[1] as Table), indexes: [] };
    next.relationships = [];
    next.groups.push({ id: 'g', name: 'g' });
    next.view = { names: 'physical', notation: 'ie', visibleFields: [] };
    next.meta = { k: 1 };
    const tablesBefore = store.getSchema().tables;
    const event = store.setSchema(next);
    expect(deepDiff(store.getSchema(), next)).toEqual([]);
    expect(event?.cause).toBe('replace');
    expect(event?.tables.added).toEqual(['fresh']);
    expect(event?.tables.removed).toEqual(['orders']);
    expect(event?.relationships.removed).toEqual([
      'member(member.member_id)-orders(orders.member_id)',
    ]);
    expect(columnKeys(event as ChangeEvent, 'added')).toEqual(['note/note.first']);
    expect(event?.groups.added).toEqual(['g']);
    expect(event?.view).toBe(true);
    expect(event?.schema).toBe(true);
    expect(store.getSchema().tables[2]).toBe(tablesBefore[0]);
    expect(store.canUndo()).toBe(false);
  });

  it('ID가 겹친 테이블 목록도 새 스키마와 같아진다', () => {
    const store = createStore(base());
    const next = base();
    next.tables.push(table('note', [column('note', 'other', 'INT')]));
    const event = store.setSchema(next);
    expect(deepDiff(store.getSchema(), next)).toEqual([]);
    expect(event?.tables.added).toEqual([]);
    expect(event?.tables.updated).toEqual(['note']);
    const back = store.setSchema(base());
    expect(deepDiff(store.getSchema(), base())).toEqual([]);
    expect(back?.tables.updated).toEqual(['note']);
  });

  it('구조가 틀린 새 스키마는 INVALID_SCHEMA 오류로 거부하고 상태를 바꾸지 않는다', () => {
    const store = createStore(base());
    const before = store.getSchema();
    expect(() => store.setSchema({ ...base(), version: 2 } as unknown as Schema)).toThrow(ErdError);
    expect(store.getSchema()).toBe(before);
  });
});

describe('자동 위치 설정 경로 (세부)', () => {
  function unplaced(): Schema {
    return schema([table('a', []), table('b', []), table('c', [], { position: { x: 5, y: 5 } })]);
  }

  it('위치가 없거나 자동 위치인 테이블에만 적용하고, 이벤트·실행 취소 기록을 남기지 않는다', () => {
    const store = createStore(unplaced());
    const events = recording(store);
    const applied = store.setAutoPositions([
      { tableId: 'a', x: 1, y: 2 },
      { tableId: 'c', x: 9, y: 9 },
      { tableId: 'missing', x: 0, y: 0 },
      { tableId: 'b', x: Number.NaN, y: 0 },
    ]);
    expect(applied).toEqual(['a']);
    expect(store.setAutoPositions([{ tableId: 'a', x: 3, y: 4 }])).toEqual(['a']);
    expect(store.getSchema().tables.map((t) => t.position)).toEqual([
      { x: 3, y: 4 },
      undefined,
      { x: 5, y: 5 },
    ]);
    expect(events).toEqual([]);
    expect(store.canUndo()).toBe(false);

    // 사용자가 옮긴 뒤에는 자동 위치 결과가 덮어쓰지 않는다(늦게 도착한 배치 결과).
    store.execute({ type: 'updateTable', tableId: 'a', set: { position: { x: 50, y: 50 } } });
    expect(store.setAutoPositions([{ tableId: 'a', x: 0, y: 0 }])).toEqual([]);
    expect(store.getSchema().tables[0]?.position).toEqual({ x: 50, y: 50 });
  });

  it('외부 교체에서 새 스키마에 위치가 없으면 자동 위치를 지킨다', () => {
    const store = createStore(unplaced());
    store.setAutoPositions([{ tableId: 'a', x: 1, y: 1 }]);
    const next = unplaced();
    (next.tables[1] as { color?: string }).color = 'blue';
    const event = store.setSchema(next);
    expect(event?.tables.updated).toEqual(['b']);
    expect(store.getSchema().tables[0]?.position).toEqual({ x: 1, y: 1 });
    expect(store.setAutoPositions([{ tableId: 'a', x: 2, y: 2 }])).toEqual(['a']);
  });

  it('자동 위치 테이블을 지웠다가 실행 취소로 되살리면 그 위치는 더 이상 자동 위치가 아니다', () => {
    const store = createStore(unplaced());
    store.setAutoPositions([{ tableId: 'a', x: 1, y: 1 }]);
    store.execute({ type: 'removeTable', tableId: 'a' });
    store.undo();
    expect(store.getSchema().tables[0]?.position).toEqual({ x: 1, y: 1 });
    expect(store.setAutoPositions([{ tableId: 'a', x: 2, y: 2 }])).toEqual([]);
  });

  it('ID가 겹친 테이블 목록으로 교체하면 자동 위치 상태를 모두 버린다', () => {
    const store = createStore(unplaced());
    store.setAutoPositions([{ tableId: 'b', x: 1, y: 1 }]);
    const next = unplaced();
    next.tables.push(table('a', []));
    store.setSchema(next);
    expect(store.getSchema().tables[1]?.position).toBeUndefined();
    expect(store.setAutoPositions([{ tableId: 'b', x: 3, y: 3 }])).toEqual(['b']);
    store.execute({ type: 'updateTable', tableId: 'b', set: { color: 'x' } });
    store.setSchema(unplaced());
    expect(store.setAutoPositions([{ tableId: 'b', x: 4, y: 4 }])).toEqual(['b']);
  });

  it('자동 위치가 있어도 실행 취소·다시 실행은 다른 필드만 되돌린다', () => {
    const store = createStore(unplaced());
    store.execute({ type: 'updateTable', tableId: 'a', set: { color: 'red' } });
    store.setAutoPositions([{ tableId: 'a', x: 7, y: 8 }]);
    store.undo();
    expect(store.getSchema().tables[0]).toEqual({
      id: 'a',
      physicalName: 'a',
      columns: [],
      position: { x: 7, y: 8 },
    });
    const event = store.redo();
    expect(isEmptyEvent(event as ChangeEvent)).toBe(false);
    expect(store.getSchema().tables[0]?.color).toBe('red');
  });
});
