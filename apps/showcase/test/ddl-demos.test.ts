// DB 타입과 DDL 페이지의 데모 (REQ-SITE-008, AC-SITE-008a·008b): 대상 DB, 타입 재정의, 내보내기 경고, 가져오기.
// 엔진 대신 headless 저장소(createStore)와 DDL 어댑터로 같은 일을 하는 가짜 편집기를 쓴다(시험 환경에 WebGL2가 없다).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ErdEditor } from '@erd-js/core';
import {
  createStore,
  erdAdapter,
  loadSchema,
  type Command,
  type DatabaseId,
  type Schema,
} from '@erd-js/core/model';

const created: { host: HTMLElement; options: Record<string, unknown>; editor: FakeEditor }[] = [];
vi.mock('@erd-js/core', () => ({
  createErd: (host: HTMLElement, options: Record<string, unknown>) => {
    const editor = fakeEditor(options.schema as Schema);
    created.push({ host, options, editor });
    return editor;
  },
}));

const {
  DDL_DEMOS,
  DDL_FORMATS,
  DDL_TARGETS,
  EMAIL_TYPES,
  INITIAL_TARGET,
  SAMPLE_IMPORT_SQL,
  ddlFormat,
  ddlWarnings,
  targetName,
} = await import('../src/demos/ddl-demos');
const { ddlSampleErd } = await import('../src/demos/sample-schema');

/** SPEC-UI-005 AC-FIT-011 (3): 그룹이 있는 대역 범위(테이블 y 0, 그룹 제목 띠 48). DB DDL 데모는 내장 UI가 없어 여백 0 */
const BG = { x: 0, y: -48, width: 600, height: 500 };

type FakeEditor = ErdEditor & { readonly calls: string[]; readonly commands: Command[] };

/** 명령은 headless 저장소로, 직렬화·불러오기는 등록한 DDL 어댑터로 처리하는 편집기 */
function fakeEditor(schema: Schema): FakeEditor {
  const store = createStore(schema);
  const calls: string[] = [];
  const commands: Command[] = [];
  const adapter = (format: string) => {
    const found = DDL_FORMATS.find((a) => a.name === format);
    if (!found) throw new Error(`format ${format} not registered`);
    return found;
  };
  return {
    calls,
    commands,
    execute: (command: Command) => {
      commands.push(command);
      return store.execute(command);
    },
    serialize: (format: string) => adapter(format).serialize(store.getSchema()),
    load: (input: { format: string; text: string }) => {
      calls.push(`load(${input.format})`);
      const read = loadSchema(input.text, adapter(input.format));
      store.setSchema(read.schema);
      return { ok: true, changed: true, errors: read.errors, findings: read.findings };
    },
    setViewport: (v: unknown) => calls.push(`setViewport(${JSON.stringify(v)})`),
    getContentBounds: () => ({ ...BG }),
    getViewInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
    setView: (v: unknown) => {
      calls.push(`setView(${JSON.stringify(v)})`);
      return { ok: true };
    },
    getSchemaForTest: () => store.getSchema(),
  } as unknown as FakeEditor;
}

const schemaOf = (editor: FakeEditor): Schema =>
  (editor as unknown as { getSchemaForTest: () => Schema }).getSchemaForTest();
const sample = (): Schema => loadSchema(ddlSampleErd('en'), erdAdapter).schema;
const SHOP_TABLES = ['customer', 'orders', 'order_item', 'product'];

beforeEach(() => {
  created.length = 0;
});

describe('targets and adapters', () => {
  it('offers the five databases with their display names and one adapter each', () => {
    expect(DDL_TARGETS).toEqual(['oracle', 'mssql', 'postgresql', 'mysql', 'sqlite']);
    expect(DDL_TARGETS.map(targetName)).toEqual([
      'Oracle',
      'SQL Server',
      'PostgreSQL',
      'MySQL',
      'SQLite',
    ]);
    expect(DDL_FORMATS.map((a) => a.name)).toEqual(DDL_TARGETS.map(ddlFormat));
    expect(ddlFormat('postgresql')).toBe('postgresql.sql');
    expect(INITIAL_TARGET).toBe('postgresql');
  });
});

describe('DDL sample schema', () => {
  it('reads without errors, targets PostgreSQL and has the four shop tables', () => {
    for (const lang of ['en', 'ko'] as const) {
      const result = loadSchema(ddlSampleErd(lang), erdAdapter);
      expect(result.errors).toEqual([]);
      expect(result.schema.target).toBe(INITIAL_TARGET);
      expect(result.schema.tables.map((t) => t.id)).toEqual(SHOP_TABLES);
      expect(result.schema.tables.every((t) => t.position !== undefined)).toBe(true);
    }
  });
});

describe('creating the DDL editor', () => {
  it('registers the five adapters, opens at 100% and shows physical names', () => {
    const host = document.createElement('div');
    const editor = DDL_DEMOS.create.run(host, 'en') as FakeEditor;
    expect(created).toHaveLength(1);
    const options = created[0]?.options ?? {};
    expect(options.formats).toEqual(DDL_FORMATS);
    expect(options.fonts).toEqual({ webFonts: [] });
    expect(options.schema).toEqual(sample());
    expect(editor.calls).toEqual([
      'setViewport({"x":-24,"y":-72,"zoom":1})',
      'setView({"names":"physical"})',
    ]);
  });
});

describe('target switch', () => {
  it('sets Schema.target with one updateSchema command', () => {
    const editor = fakeEditor(sample());
    expect(DDL_DEMOS.target.run(editor, 'oracle').ok).toBe(true);
    expect(editor.commands).toEqual([{ type: 'updateSchema', set: { target: 'oracle' } }]);
    expect(schemaOf(editor).target).toBe('oracle');
  });
});

describe('column type override', () => {
  it('sets one override per database on customer.email and removes it again', () => {
    const editor = fakeEditor(sample());
    expect(DDL_DEMOS.override.run(editor, true).ok).toBe(true);
    const email = () =>
      schemaOf(editor)
        .tables.find((t) => t.id === 'customer')
        ?.columns.find((c) => c.id === 'customer.email');
    expect(email()?.physicalTypes).toEqual(EMAIL_TYPES);
    expect(Object.keys(EMAIL_TYPES).sort()).toEqual([...DDL_TARGETS].sort());
    for (const db of DDL_TARGETS) {
      expect(DDL_DEMOS.export.run(editor, db)).toContain(EMAIL_TYPES[db]);
    }
    expect(DDL_DEMOS.override.run(editor, false).ok).toBe(true);
    expect(email()?.physicalTypes).toBeUndefined();
  });
});

describe('DDL export', () => {
  const exported = (db: DatabaseId): string => DDL_DEMOS.export.run(fakeEditor(sample()), db);

  it('writes CREATE TABLE for every sample table for each of the five databases', () => {
    for (const db of DDL_TARGETS) {
      const ddl = exported(db);
      for (const table of SHOP_TABLES) {
        expect(ddl, `${db} ${table}`).toMatch(new RegExp(`CREATE TABLE ["\`[]?${table}\\b`));
      }
    }
  });

  it('surfaces the warning comments as data', () => {
    const reasons = (db: DatabaseId) => ddlWarnings(exported(db)).map((w) => w.reason);
    expect(ddlWarnings(exported('oracle'))).toEqual(
      expect.arrayContaining([
        { element: 'column orders.delivery_slot', reason: expect.stringMatching(/TIME/) },
        { element: 'column orders.memo', reason: expect.stringMatching(/length missing/) },
      ]),
    );
    expect(reasons('mssql').some((r) => r.includes('length missing'))).toBe(true);
    expect(reasons('mysql').some((r) => r.includes('length missing'))).toBe(true);
    expect(ddlWarnings(exported('sqlite'))).toEqual(
      expect.arrayContaining([
        { element: 'table customer', reason: expect.stringMatching(/comments/) },
      ]),
    );
    expect(ddlWarnings(exported('postgresql'))).toEqual([]);
  });

  it('ignores the header comment and other SQL', () => {
    expect(
      ddlWarnings('-- erd-js ddl: oracle\n\n-- erd-js: table t — reason here\nCREATE TABLE t (\n'),
    ).toEqual([{ element: 'table t', reason: 'reason here' }]);
    expect(ddlWarnings('-- erd-js: no separator')).toEqual([
      { element: '', reason: 'no separator' },
    ]);
  });
});

describe('DDL import', () => {
  it('reads the sample SQL in every database: two tables, their columns and one relationship', () => {
    for (const db of DDL_TARGETS) {
      const adapter = DDL_FORMATS[DDL_TARGETS.indexOf(db)];
      if (!adapter) throw new Error(db);
      const { schema, errors } = loadSchema(SAMPLE_IMPORT_SQL, adapter);
      expect(
        schema.tables.map((t) => t.physicalName),
        db,
      ).toEqual(['author', 'book']);
      expect(
        schema.tables[1]?.columns.map((c) => c.physicalName),
        db,
      ).toEqual(['id', 'author_id', 'title', 'published_on']);
      expect(schema.relationships, db).toHaveLength(1);
      expect(schema.target, db).toBe(db);
      // GRANT 문은 건너뛰고 줄 번호가 든 오류로 알린다
      expect(errors, db).toHaveLength(1);
      expect(errors[0]?.line, db).toBe(
        SAMPLE_IMPORT_SQL.split('\n').indexOf('GRANT SELECT ON book TO reporting;') + 1,
      );
    }
  });

  it('loads the SQL into the editor with the chosen database adapter', () => {
    const editor = fakeEditor(sample());
    const result = DDL_DEMOS.import.run(editor, 'mysql', SAMPLE_IMPORT_SQL);
    expect(result.ok).toBe(true);
    expect(editor.calls).toEqual(['load(mysql.sql)']);
    expect(schemaOf(editor).tables.map((t) => t.physicalName)).toEqual(['author', 'book']);
  });
});
