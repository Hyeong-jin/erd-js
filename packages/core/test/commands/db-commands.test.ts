// SPEC-DB-001 명령 계층 — AC-DB-010(모델 부분), AC-DB-011, AC-DB-012 (3)(4), AC-DB-013.
// 모든 판정은 실제 저장소(createStore → execute)로 한다. 다시 그리기(AC-DB-010의 GL 계측 부분)는 M3 몫이다.
import { describe, expect, it } from 'vitest';
import { createStore, loadSchema, serializeJsonSchema } from '../../src/model/index.js';
import type { ChangeEvent, Column, Command, Schema, Store } from '../../src/model/index.js';
import { column, columnKeys, rel, schema, table } from './fixtures.js';

/** 명령 하나를 실행하고, 이벤트가 정확히 하나인지, 실행 취소·다시 실행이 직전·직후 직렬화로 돌아가는지 본다 */
function step(
  store: Store,
  command: Command,
): { before: string; after: string; event: ChangeEvent } {
  const events: ChangeEvent[] = [];
  const off = store.subscribe((e) => events.push(e));
  const before = serializeJsonSchema(store.getSchema());
  const result = store.execute(command);
  off();
  if (!result.ok) throw new Error(`rejected: ${result.reason.code} ${result.reason.message}`);
  expect(events).toHaveLength(1);
  const after = serializeJsonSchema(store.getSchema());
  store.undo();
  expect(serializeJsonSchema(store.getSchema())).toBe(before);
  store.redo();
  expect(serializeJsonSchema(store.getSchema())).toBe(after);
  return { before, after, event: events[0] as ChangeEvent };
}

function columnOf(store: Store, tableId: string, columnId: string): Column {
  const found = store
    .getSchema()
    .tables.find((t) => t.id === tableId)
    ?.columns.find((c) => c.id === columnId);
  if (found === undefined) throw new Error(`${tableId}/${columnId} missing`);
  return found;
}

function columnJson(json: string, columnId: string): Record<string, unknown> {
  const value = JSON.parse(json) as Schema;
  for (const t of value.tables) {
    const c = t.columns.find((x) => x.id === columnId);
    if (c !== undefined) return c as unknown as Record<string, unknown>;
  }
  throw new Error(`${columnId} missing`);
}

const setTarget = (target: string | undefined): Command => ({
  type: 'updateSchema',
  set: { target },
});
const setOverrides = (
  tableId: string,
  columnId: string,
  physicalTypes: Record<string, string> | undefined,
): Command => ({ type: 'updateColumn', tableId, columnId, set: { physicalTypes } });

describe('AC-DB-010 대상·재정의 명령 — 한 단계 실행 취소, 변경 이벤트 하나 (모델 부분)', () => {
  it('(1)~(6′) 각 단계: 이벤트 하나, 실행 취소 = 직전, 다시 실행 = 직후', () => {
    const store = createStore(schema([table('t', [column('t', 'c', 'VARCHAR', { length: 40 })])]));
    // (1) 대상 oracle, (2) postgresql
    const s1 = step(store, setTarget('oracle'));
    expect(s1.event.schema).toBe(true);
    expect(store.getSchema().target).toBe('oracle');
    step(store, setTarget('postgresql'));
    expect(store.getSchema().target).toBe('postgresql');
    // (3) 지우기: 거부되지 않고 JSON에 target 키가 없다
    const s3 = step(store, setTarget(undefined));
    expect(Object.hasOwn(JSON.parse(s3.after) as object, 'target')).toBe(false);
    // (4) 재정의 더하기, (5) 바꾸기
    const s4 = step(store, setOverrides('t', 't.c', { oracle: 'VARCHAR2(40 CHAR)' }));
    expect(columnKeys(s4.event, 'updated')).toEqual(['t/t.c']);
    step(store, setOverrides('t', 't.c', { oracle: 'CLOB' }));
    expect(columnOf(store, 't', 't.c').physicalTypes).toEqual({ oracle: 'CLOB' });
    // (6) 마지막 재정의를 지움(UI처럼 undefined)
    const s6 = step(store, setOverrides('t', 't.c', undefined));
    expect(Object.hasOwn(columnJson(s6.after, 't.c'), 'physicalTypes')).toBe(false);
    // (6′) 다시 더한 뒤 빈 묶음으로 지움 → 정규화되어 (6)과 같은 JSON
    step(store, setOverrides('t', 't.c', { oracle: 'CLOB' }));
    const s6b = step(store, setOverrides('t', 't.c', {}));
    expect(Object.hasOwn(columnJson(s6b.after, 't.c'), 'physicalTypes')).toBe(false);
    expect(s6b.after).not.toContain('"physicalTypes": {}');
    expect(s6b.after).toBe(s6.after);
  });
});

describe('AC-DB-011 잘못된 편집 거부와 모르는 값 보존 (REQ-DB-011)', () => {
  it('(가) 대상 oracle 스키마: 네 명령 모두 INVALID_VALUE로 거부, 직렬화·실행 취소 기록 그대로', () => {
    const store = createStore({
      ...schema([
        table('t', [
          column('t', 'c', 'VARCHAR', {
            length: 40,
            physicalTypes: { postgresql: 'VARCHAR(40)' },
          }),
        ]),
      ]),
      target: 'oracle',
    });
    const attempts: Command[] = [
      setTarget('mariadb'),
      setTarget(''),
      setOverrides('t', 't.c', { duckdb: 'VARCHAR(40)' }),
      setOverrides('t', 't.c', { postgresql: '' }),
    ];
    for (const command of attempts) {
      const before = serializeJsonSchema(store.getSchema());
      const result = store.execute(command);
      expect(result.ok, JSON.stringify(command)).toBe(false);
      if (!result.ok) {
        expect(result.reason.code).toBe('INVALID_VALUE');
        // 허용 목록 밖이라서가 아니라 값 검사로 거부되어야 한다(이유를 담음)
        expect(result.reason.message).toMatch(/not one of|must not be empty/);
      }
      expect(serializeJsonSchema(store.getSchema())).toBe(before);
      expect(store.canUndo()).toBe(false);
    }
  });

  it('(나) 파일에서 읽은 mariadb 대상·duckdb 재정의: 다른 편집은 받아들이고 두 값은 그대로 남는다', () => {
    const file = JSON.stringify({
      version: 1,
      target: 'mariadb',
      tables: [
        {
          id: 't',
          physicalName: 't',
          columns: [
            {
              id: 't.d',
              physicalName: 'd',
              dataType: 'VARCHAR',
              physicalTypes: { duckdb: 'VARCHAR' },
              nullable: true,
              primaryKey: false,
            },
          ],
        },
      ],
      relationships: [],
      groups: [],
      subjectAreas: [],
    });
    const store = createStore(loadSchema(file).schema);
    const current = columnOf(store, 't', 't.d').physicalTypes ?? {};
    const keep = (): void => {
      const json = serializeJsonSchema(store.getSchema());
      expect((JSON.parse(json) as Schema).target).toBe('mariadb');
      expect(columnJson(json, 't.d')['physicalTypes']).toMatchObject({ duckdb: 'VARCHAR' });
    };
    // d의 oracle 재정의를 CLOB으로 더함(새 묶음에 duckdb가 그대로)
    step(store, setOverrides('t', 't.d', { ...current, oracle: 'CLOB' }));
    expect(columnOf(store, 't', 't.d').physicalTypes).toEqual({
      duckdb: 'VARCHAR',
      oracle: 'CLOB',
    });
    keep();
    // meta만 바꾸는 updateSchema
    step(store, { type: 'updateSchema', set: { meta: { owner: 'kim' } } });
    keep();
    // 속성 패널 재정의 입력칸과 같은 모양(지금 묶음 복사 후 mssql 한 키만): UI 조작 자체는 M3 E2E 몫
    step(
      store,
      setOverrides('t', 't.d', {
        ...columnOf(store, 't', 't.d').physicalTypes,
        mssql: 'nvarchar(40)',
      }),
    );
    keep();
    // 모르는 키를 지우는 것은 검사하지 않는다
    step(store, setOverrides('t', 't.d', { oracle: 'CLOB' }));
  });

  it('지금 값과 같은 대상을 다시 넣거나 다섯 DB 값으로 바꾸는 것은 받아들인다', () => {
    const store = createStore({
      ...schema([table('t', [column('t', 'c', 'INT')])]),
      target: 'mariadb',
    });
    expect(store.execute(setTarget('mariadb')).ok).toBe(true);
    expect(store.execute(setTarget('sqlite')).ok).toBe(true);
    expect(store.getSchema().target).toBe('sqlite');
  });

  it('문자열이 아닌 대상이나 재정의 값은 코덱 검사로 거부한다', () => {
    const store = createStore(schema([table('t', [column('t', 'c', 'INT')])]));
    const bad = [
      { type: 'updateSchema', set: { target: 5 } },
      {
        type: 'updateColumn',
        tableId: 't',
        columnId: 't.c',
        set: { physicalTypes: { oracle: 1 } },
      },
      { type: 'updateColumn', tableId: 't', columnId: 't.c', set: { physicalTypes: 'CLOB' } },
    ] as unknown as Command[];
    for (const command of bad) {
      const result = store.execute(command);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.reason.code).toBe('INVALID_VALUE');
    }
  });
});

describe('AC-DB-012 (3)(4) 연쇄 시작 판정 — 저장 필드 변화, physicalTypes만 값 비교', () => {
  function related(): Store {
    return createStore(
      schema(
        [
          table('p', [
            column('p', 'id', 'INT', {
              primaryKey: true,
              physicalTypes: { mssql: 'int', oracle: 'NUMBER(9)' },
            }),
          ]),
          table('c', [
            column('c', 'id', 'INT', { physicalTypes: { mssql: 'int', oracle: 'NUMBER(9)' } }),
          ]),
        ],
        [rel('p', ['p.id'], 'c', ['c.id'])],
      ),
    );
  }

  it('(3) 부모 컬럼에 같은 값(같은 physicalTypes, 키 순서만 다름)을 다시 넣으면 연쇄 항목 0개', () => {
    const store = related();
    const { event } = step(store, {
      type: 'updateColumn',
      tableId: 'p',
      columnId: 'p.id',
      set: {
        dataType: 'INT',
        physicalTypes: { oracle: 'NUMBER(9)', mssql: 'int' },
        defaultValue: '1',
      },
    });
    expect(columnKeys(event, 'updated')).toEqual(['p/p.id']);
  });

  it('(4) p의 dataType을 INT에서 INTEGER로 바꾸면 해석상 같아도 연쇄가 돌아 c도 INTEGER', () => {
    const store = related();
    const { event } = step(store, {
      type: 'updateColumn',
      tableId: 'p',
      columnId: 'p.id',
      set: { dataType: 'INTEGER' },
    });
    expect(columnKeys(event, 'updated')).toEqual(['p/p.id', 'c/c.id']);
    expect(columnOf(store, 'c', 'c.id').dataType).toBe('INTEGER');
  });
});

describe('AC-DB-013 재정의 연쇄와 복사 (REQ-DB-013)', () => {
  // 새 FK 이름(REQ-CORE-013 개정): C·N.P_pid(P 고유 키), G.P_pid(C가 받은 키라 이름 그대로)
  function lineage(): Store {
    const store = createStore(
      schema([
        table('P', [
          column('P', 'pid', 'BIGINT', {
            primaryKey: true,
            physicalTypes: { oracle: 'NUMBER(12)' },
          }),
        ]),
        table('C', [column('C', 'cid', 'BIGINT', { primaryKey: true })]),
        table('G', [column('G', 'gid', 'BIGINT', { primaryKey: true })]),
      ]),
    );
    for (const [parentTableId, childTableId] of [
      ['P', 'C'],
      ['C', 'G'],
    ] as const) {
      const result = store.execute({
        type: 'addRelationship',
        relationship: {
          parentTableId,
          childTableId,
          identifying: true,
          parentCardinality: 'one',
          childCardinality: 'zeroOrMany',
        },
      });
      if (!result.ok) throw new Error(result.reason.message);
    }
    return store;
  }

  it('(1) 새 테이블 N과 관계 P → N을 만들면 N의 FK 컬럼이 부모 재정의 복사본을 갖는다', () => {
    const store = lineage();
    expect(columnOf(store, 'C', 'C.P_pid').physicalTypes).toEqual({ oracle: 'NUMBER(12)' });
    expect(columnOf(store, 'G', 'G.P_pid').physicalTypes).toEqual({ oracle: 'NUMBER(12)' });
    step(store, {
      type: 'addTable',
      table: table('N', [column('N', 'nid', 'BIGINT', { primaryKey: true })]),
    });
    step(store, {
      type: 'addRelationship',
      relationship: {
        parentTableId: 'P',
        childTableId: 'N',
        identifying: false,
        parentCardinality: 'zeroOrOne',
        childCardinality: 'zeroOrMany',
      },
    });
    expect(columnOf(store, 'N', 'N.P_pid').physicalTypes).toEqual({ oracle: 'NUMBER(12)' });
    expect(columnOf(store, 'N', 'N.P_pid').physicalTypes).not.toBe(
      columnOf(store, 'P', 'P.pid').physicalTypes,
    );
  });

  it('(2) p의 oracle 재정의를 바꾸면 한 이벤트에 C·G·N FK가 연쇄되고, (3) 실행 취소 한 번으로 모두 돌아간다', () => {
    const store = lineage();
    store.execute({
      type: 'addTable',
      table: table('N', [column('N', 'nid', 'BIGINT', { primaryKey: true })]),
    });
    store.execute({
      type: 'addRelationship',
      relationship: {
        parentTableId: 'P',
        childTableId: 'N',
        identifying: false,
        parentCardinality: 'zeroOrOne',
        childCardinality: 'zeroOrMany',
      },
    });
    const events: ChangeEvent[] = [];
    const off = store.subscribe((e) => events.push(e));
    const result = store.execute(setOverrides('P', 'P.pid', { oracle: 'NUMBER(14)' }));
    off();
    expect(result.ok).toBe(true);
    expect(events).toHaveLength(1);
    expect(columnKeys(events[0] as ChangeEvent, 'updated').sort()).toEqual(
      ['C/C.P_pid', 'G/G.P_pid', 'N/N.P_pid', 'P/P.pid'].sort(),
    );
    const fks = [
      ['C', 'C.P_pid'],
      ['G', 'G.P_pid'],
      ['N', 'N.P_pid'],
    ] as const;
    for (const [t, c] of fks) {
      expect(columnOf(store, t, c).physicalTypes).toEqual({ oracle: 'NUMBER(14)' });
      expect(columnOf(store, t, c).physicalTypes).not.toBe(
        columnOf(store, 'P', 'P.pid').physicalTypes,
      );
    }
    // 한쪽(자식)을 바꿔도 다른 쪽(부모)은 그대로
    const child = store.execute(setOverrides('N', 'N.P_pid', { oracle: 'NUMBER(20)' }));
    expect(child.ok).toBe(true);
    expect(columnOf(store, 'P', 'P.pid').physicalTypes).toEqual({ oracle: 'NUMBER(14)' });
    store.undo();
    // (3) 재정의 변경을 실행 취소 한 번
    store.undo();
    for (const [t, c] of [['P', 'P.pid'], ...fks] as const) {
      expect(columnOf(store, t, c).physicalTypes, `${t}/${c}`).toEqual({ oracle: 'NUMBER(12)' });
    }
  });
});
