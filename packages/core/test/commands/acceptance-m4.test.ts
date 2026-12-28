// AC-CORE-009 · AC-CORE-010 · AC-CORE-011 (REQ-CORE-010·003·011·012, design.md §5, §9.3).
import { describe, expect, it } from 'vitest';
import {
  createStore,
  parseErd,
  parseJsonSchema,
  serializeErd,
  serializeJsonSchema,
} from '../../src/model/index.js';
import type { ChangeEvent, Schema, Store, Table } from '../../src/model/index.js';
import { deepDiff } from '../support/deep-diff.js';
import { column, columnKeys, rel, schema, table } from './fixtures.js';

function record(store: Store): ChangeEvent[] {
  const events: ChangeEvent[] = [];
  store.subscribe((e) => events.push(e));
  return events;
}

describe('AC-CORE-009 한 번에 되돌리기, 변경 이벤트, 편집 중 모르는 필드 보존', () => {
  // 조부모 gp → 부모 p → 자식 c, 두 관계 모두 식별. 조부모 PK와 자식의 해당 FK에 x-note.
  function lineage(): Schema {
    return schema(
      [
        table('gp', [
          column('gp', 'id', 'INT', {
            primaryKey: true,
            nullable: false,
            extra: { 'x-note': 'keep' },
          }),
          column('gp', 'label', 'VARCHAR', { length: 10 }),
        ]),
        table('p', [
          column('p', 'gp_id', 'INT', { primaryKey: true, nullable: false }),
          column('p', 'id', 'INT', { primaryKey: true, nullable: false }),
        ]),
        table('c', [
          column('c', 'gp_id', 'INT', {
            primaryKey: true,
            nullable: false,
            extra: { 'x-note': 'keep' },
          }),
          column('c', 'p_id', 'INT', { primaryKey: true, nullable: false }),
          column('c', 'id', 'INT', { primaryKey: true, nullable: false }),
        ]),
      ],
      [
        rel('gp', ['gp.id'], 'p', ['p.gp_id'], {
          identifying: true,
          childCardinality: 'oneOrMany',
        }),
        rel('p', ['p.gp_id', 'p.id'], 'c', ['c.gp_id', 'c.p_id'], {
          identifying: true,
          childCardinality: 'oneOrMany',
        }),
      ],
    );
  }

  const CASCADE = ['gp/gp.id', 'p/p.gp_id', 'c/c.gp_id'];

  function typeOf(s: Schema, tableId: string, columnId: string): string | undefined {
    return s.tables.find((t) => t.id === tableId)?.columns.find((c) => c.id === columnId)?.dataType;
  }

  function assertNotesKept(s: Schema): void {
    // JSON: 같은 객체 안
    const json = JSON.parse(serializeJsonSchema(s)) as {
      tables: { id: string; columns: { id: string; 'x-note'?: string }[] }[];
    };
    const notes = json.tables.flatMap((t) =>
      t.columns.filter((c) => c['x-note'] === 'keep').map((c) => c.id),
    );
    expect(notes).toEqual(['gp.id', 'c.gp_id']);
    // erd: @ext 줄
    const text = serializeErd(s);
    const extLines = text.split('\n').filter((l) => l.startsWith('@ext ') && l.includes('x-note'));
    expect(extLines).toEqual(['@ext gp.id {"x-note":"keep"}', '@ext c.gp_id {"x-note":"keep"}']);
    const reparsed = parseErd(text);
    expect(reparsed.errors).toEqual([]);
    expect(deepDiff(reparsed.schema, s)).toEqual([]);
  }

  it('조부모 PK 타입 변경 → 실행 취소 → 다시 실행: 세 컬럼, 이벤트 셋, 모르는 필드 유지', () => {
    const store = createStore(lineage());
    const events = record(store);
    const original = store.getSchema();
    assertNotesKept(original);

    const result = store.execute({
      type: 'updateColumn',
      tableId: 'gp',
      columnId: 'gp.id',
      set: { dataType: 'BIGINT' },
    });
    expect(result.ok).toBe(true);
    const executed = store.getSchema();
    expect([
      typeOf(executed, 'gp', 'gp.id'),
      typeOf(executed, 'p', 'p.gp_id'),
      typeOf(executed, 'c', 'c.gp_id'),
    ]).toEqual(['BIGINT', 'BIGINT', 'BIGINT']);
    // 연쇄가 닿지 않는 컬럼은 그대로다.
    expect(typeOf(executed, 'c', 'c.p_id')).toBe('INT');
    assertNotesKept(executed);

    expect(store.undo()).not.toBeNull();
    expect(deepDiff(store.getSchema(), original)).toEqual([]);
    assertNotesKept(store.getSchema());

    expect(store.redo()).not.toBeNull();
    expect(deepDiff(store.getSchema(), executed)).toEqual([]);
    assertNotesKept(store.getSchema());

    expect(events.map((e) => e.cause)).toEqual(['command', 'undo', 'redo']);
    for (const event of events) {
      expect(columnKeys(event, 'updated').sort()).toEqual([...CASCADE].sort());
      expect(columnKeys(event, 'added')).toEqual([]);
      expect(columnKeys(event, 'removed')).toEqual([]);
      expect(event.tables.updated).toEqual([]);
      expect(event.relationships.updated).toEqual([]);
    }
  });

  it('식별 고리가 있는 불러온 데이터에서도 연쇄가 끝난다(방문 집합, design.md §6.2)', () => {
    const looped = schema(
      [
        table('a', [column('a', 'k', 'INT', { primaryKey: true, nullable: false })]),
        table('b', [column('b', 'k', 'INT', { primaryKey: true, nullable: false })]),
      ],
      [
        rel('a', ['a.k'], 'b', ['b.k'], { identifying: true }),
        rel('b', ['b.k'], 'a', ['a.k'], { identifying: true }),
      ],
    );
    const store = createStore(looped);
    const result = store.execute({
      type: 'updateColumn',
      tableId: 'a',
      columnId: 'a.k',
      set: { dataType: 'BIGINT', length: 8 },
    });
    expect(result.ok).toBe(true);
    if (result.ok)
      expect(columnKeys(result.event as ChangeEvent, 'updated')).toEqual(['a/a.k', 'b/b.k']);
    expect(store.getSchema().tables.map((t) => t.columns[0])).toMatchObject([
      { dataType: 'BIGINT', length: 8 },
      { dataType: 'BIGINT', length: 8 },
    ]);
  });
});

describe('AC-CORE-010 외부 스키마 교체', () => {
  const ids = Array.from({ length: 100 }, (_, i) => `t${String(i + 1).padStart(3, '0')}`);

  function hundred(): Schema {
    return schema(
      ids.map((id) =>
        table(id, [
          column(id, 'c1', 'INT', { primaryKey: true, nullable: false }),
          column(id, 'c2', 'VARCHAR', { length: 20 }),
        ]),
      ),
    );
  }

  /** S0: 실행 취소 기록이 3단계 쌓인 저장소 */
  function s0(): Store {
    const store = createStore(hundred());
    store.execute({ type: 'updateTable', tableId: 't010', set: { color: 'red' } });
    store.execute({
      type: 'updateColumn',
      tableId: 't020',
      columnId: 't020.c2',
      set: { length: 30 },
    });
    store.execute({ type: 'updateTable', tableId: 't030', set: { position: { x: 1, y: 2 } } });
    expect(store.canUndo()).toBe(true);
    return store;
  }

  /** R: S0에서 t050.c1의 타입만 다른 새 스키마 */
  function replacement(store: Store): Schema {
    const r = parseJsonSchema(serializeJsonSchema(store.getSchema()));
    const t050 = r.tables.find((t) => t.id === 't050') as Table;
    (t050.columns[0] as { dataType: string }).dataType = 'BIGINT';
    return r;
  }

  const E = {
    type: 'updateColumn',
    tableId: 't001',
    columnId: 't001.c1',
    set: { physicalName: 'c1x' },
  } as const;

  it('(1) 이벤트 하나(replace, t050.c1), 실행 취소 기록 비움, 나머지 99개 테이블 객체는 그대로', () => {
    const store = s0();
    const r = replacement(store);
    const before = store.getSchema().tables;
    const events = record(store);
    store.setSchema(r);
    expect(events).toHaveLength(1);
    const event = events[0] as ChangeEvent;
    expect(event.cause).toBe('replace');
    expect(columnKeys(event, 'updated')).toEqual(['t050/t050.c1']);
    expect(columnKeys(event, 'added')).toEqual([]);
    expect(columnKeys(event, 'removed')).toEqual([]);
    for (const list of [event.tables, event.relationships, event.groups, event.subjectAreas]) {
      expect([...list.added, ...list.updated, ...list.removed]).toEqual([]);
    }
    expect(event.view || event.schema).toBe(false);
    expect(store.canUndo()).toBe(false);
    expect(store.canRedo()).toBe(false);
    expect(store.undo()).toBeNull();
    const after = store.getSchema().tables;
    let same = 0;
    after.forEach((t, i) => {
      if (t.id === 't050') expect(t).not.toBe(before[i]);
      else if (t === before[i]) same++;
    });
    expect(same).toBe(99);
    expect(deepDiff(store.getSchema(), r)).toEqual([]);
  });

  it('(2) 편집 E 직후 교체 → R과 같다. 교체 직후 E → R에 E를 적용한 결과와 같다', () => {
    const a = s0();
    const b = s0();
    const r = replacement(a);

    expect(a.execute(E).ok).toBe(true);
    a.setSchema(r);
    expect(deepDiff(a.getSchema(), r)).toEqual([]);

    b.setSchema(r);
    expect(b.execute(E).ok).toBe(true);
    const expected = createStore(r);
    expected.execute(E);
    expect(deepDiff(b.getSchema(), expected.getSchema())).toEqual([]);
    expect(b.getSchema().tables[0]?.columns[0]?.physicalName).toBe('c1x');
  });

  it('(3) 현재 스키마를 JSON으로 왕복한 같은 스키마로 교체: 이벤트 0, 실행 취소 3단계 그대로, 테이블 100개 모두 ===', () => {
    const store = s0();
    const same = parseJsonSchema(serializeJsonSchema(store.getSchema()));
    const before = store.getSchema();
    const events = record(store);
    expect(store.setSchema(same)).toBeNull();
    expect(events).toHaveLength(0);
    expect(store.getSchema()).toBe(before);
    expect(store.getSchema().tables).toHaveLength(100);
    store.getSchema().tables.forEach((t, i) => expect(t).toBe(before.tables[i]));
    // 실행 취소 기록 깊이: 정확히 세 번 되돌릴 수 있고 네 번째는 없다.
    expect(store.undo()).not.toBeNull();
    expect(store.undo()).not.toBeNull();
    expect(store.undo()).not.toBeNull();
    expect(store.undo()).toBeNull();
  });
});

describe('AC-CORE-011 자동 위치의 변경 이벤트 금지와 직렬화', () => {
  const TEXT = [
    'erd 1',
    'table alpha {',
    '  id INT [pk]',
    '  name VARCHAR(20)',
    '}',
    'table beta {',
    '  id INT [pk]',
    '}',
    'table gamma {',
    '  id INT [pk]',
    '}',
    '',
  ].join('\n');

  it('불러오기 → 격자 위치 → 배치 결과: 이벤트 0, @pos 3줄, 이후 편집 이벤트에 위치 없음', () => {
    const loaded = parseErd(TEXT);
    expect(loaded.errors).toEqual([]);
    expect(loaded.schema.tables.every((t) => t.position === undefined)).toBe(true);
    const store = createStore(loaded.schema);
    const events = record(store);

    // design.md §9.3: 먼저 격자 위치, 배치가 끝나면 결과로 바꾼다. 두 번 모두 자동 위치 설정 경로.
    store.setAutoPositions([
      { tableId: 'alpha', x: 0, y: 0 },
      { tableId: 'beta', x: 240, y: 0 },
      { tableId: 'gamma', x: 480, y: 0 },
    ]);
    const layout = [
      { tableId: 'alpha', x: 12.5, y: 40 },
      { tableId: 'beta', x: 300, y: 40 },
      { tableId: 'gamma', x: 156, y: 260.25 },
    ];
    expect(store.setAutoPositions(layout)).toEqual(['alpha', 'beta', 'gamma']);

    // (1) 자동 위치 적용까지 변경 이벤트 0개
    expect(events).toEqual([]);
    expect(store.canUndo()).toBe(false);

    // (2) 편집 없이 직렬화: @pos 3줄, 좌표 = 자동 위치
    const expectedPos = ['@pos alpha 12.5 40', '@pos beta 300 40', '@pos gamma 156 260.25'];
    const posLines = (text: string): string[] =>
      text.split('\n').filter((l) => l.startsWith('@pos '));
    const first = serializeErd(store.getSchema());
    expect(posLines(first)).toEqual(expectedPos);
    const reread = parseErd(first).schema.tables.map((t) => t.position);
    expect(reread).toEqual(layout.map(({ x, y }) => ({ x, y })));

    // (3) 컬럼 이름 변경 → 이벤트 1개, 변경 목록은 그 컬럼 하나, 같은 좌표의 @pos 3줄
    const result = store.execute({
      type: 'updateColumn',
      tableId: 'alpha',
      columnId: 'alpha.name',
      set: { physicalName: 'title' },
    });
    expect(result.ok).toBe(true);
    expect(events).toHaveLength(1);
    const event = events[0] as ChangeEvent;
    expect(columnKeys(event, 'updated')).toEqual(['alpha/alpha.name']);
    expect([...event.tables.added, ...event.tables.updated, ...event.tables.removed]).toEqual([]);
    expect(columnKeys(event, 'added')).toEqual([]);
    expect(columnKeys(event, 'removed')).toEqual([]);
    const second = serializeErd(store.getSchema());
    expect(posLines(second)).toEqual(expectedPos);
    expect(second).toContain('  title VARCHAR(20)');
  });
});
