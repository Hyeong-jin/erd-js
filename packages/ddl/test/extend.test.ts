// DDL 확장 `@erd-js/ddl/extend` (SPEC-PLUGIN-001 REQ-PLG-021·022, AC-PLG-021·022, design.md §8).
// 첫 묶음은 지킴이다: 확장 없는 createDdlAdapter(db)가 골든 41개(DB별 5 + 경고 36)와 바이트까지 같아야 한다.
import { readFileSync } from 'node:fs';
import { parseErd } from '@erd-js/core/model';
import type { Column, DatabaseId, Schema, Table } from '@erd-js/core/model';
import { describe, expect, it } from 'vitest';
import * as root from '../src/index.js';
import { createDdlAdapter } from '../src/extend.js';
import type { DdlContext, DdlExtension } from '../src/extend.js';
import { col, pk, schema, table } from './support/build.js';
import { WARNING_CASES } from './support/warning-schemas.js';

const DBS: readonly DatabaseId[] = ['postgresql', 'oracle', 'mssql', 'mysql', 'sqlite'];
const WARN = '-- erd-js:';
const here = (path: string): URL => new URL(path, import.meta.url);
const golden = parseErd(readFileSync(here('./fixtures/golden.erd'), 'utf8')).schema;
const rootOf = (db: DatabaseId) => {
  const adapter = Object.values(root).find((a) => a.name === `${db}.sql`);
  if (adapter === undefined) throw new Error(db);
  return adapter;
};
const warnings = (text: string): string[] => text.split('\n').filter((l) => l.startsWith(WARN));

describe('지킴: 확장 없는 createDdlAdapter(db)는 골든 41개와 바이트까지 같다', () => {
  const cases: [string, DatabaseId, Schema][] = [
    ...DBS.map((db): [string, DatabaseId, Schema] => [`./golden/${db}.sql`, db, golden]),
    ...WARNING_CASES.flatMap((c) =>
      c.dbs.map((db): [string, DatabaseId, Schema] => [
        `./golden/warnings/${c.id}-${db}.sql`,
        db,
        c.schema,
      ]),
    ),
  ];

  it('골든 파일은 41개다', () => {
    expect(cases).toHaveLength(41);
  });

  for (const [path, db, s] of cases) {
    it(`${path}`, () => {
      const expected = readFileSync(here(path), 'utf8');
      expect(createDdlAdapter(db).serialize(s)).toBe(expected);
      expect(createDdlAdapter(db, {}).serialize(s)).toBe(expected);
      expect(createDdlAdapter(db, { extensions: [] }).serialize(s)).toBe(expected);
    });
  }

  it('이름·읽기는 루트 어댑터와 같다', () => {
    for (const db of DBS) {
      const adapter = createDdlAdapter(db);
      expect(adapter.name).toBe(`${db}.sql`);
      const text = rootOf(db).serialize(golden);
      expect(adapter.parse?.(text)).toEqual(rootOf(db).parse?.(text));
      expect(adapter.read?.(text)).toEqual(rootOf(db).read?.(text));
    }
  });

  it('meta.plugins가 있는 문서도 옵션이 없으면 루트 어댑터와 같고 경고가 없다', () => {
    const s = { ...golden, meta: { plugins: { 'z-plugin': { version: 1 } } } };
    for (const db of DBS) {
      const text = createDdlAdapter(db).serialize(s);
      expect(text).toBe(rootOf(db).serialize(s));
      expect(text).not.toContain('-- erd-js: plugin');
    }
  });

  it('루트 모듈의 export 이름은 다섯 어댑터뿐이다', () => {
    expect(Object.keys(root).sort()).toEqual([
      'mssqlDdl',
      'mysqlDdl',
      'oracleDdl',
      'postgresqlDdl',
      'sqliteDdl',
    ]);
  });
});

const T = schema(
  [
    table('member', [pk('id', 'INTEGER'), col('status', 'VARCHAR', { length: 10 })]),
    table('orders', [pk('id', 'INTEGER')]),
  ],
  [],
);

describe('AC-PLG-021 훅과 도우미', () => {
  const seen: DdlContext[] = [];
  const ext: DdlExtension = {
    pluginId: 'test-ext',
    before: (ctx) => {
      seen.push(ctx);
      return [{ key: 'b1', sql: 'CREATE TYPE first_thing;' }];
    },
    after: () => [{ key: 'a1', sql: 'SELECT 1;' }],
    columnType: (_ctx, t, c) =>
      t.physicalName === 'member' && c.physicalName === 'status' ? 'status_code' : undefined,
    columnConstraints: (_ctx, _t, c) =>
      c.physicalName === 'status' ? ["CHECK (status <> '')"] : [],
  };

  it('앞 문장은 머리 줄 뒤 첫 테이블 앞, 뒤 문장은 끝, 컬럼 타입과 제약은 그 컬럼 줄에 있다', () => {
    expect(createDdlAdapter('postgresql', { extensions: [ext] }).serialize(T)).toBe(
      [
        '-- erd-js ddl: postgresql',
        '',
        'CREATE TYPE first_thing;',
        '',
        'CREATE TABLE member (',
        '  id integer NOT NULL,',
        "  status status_code CHECK (status <> ''),",
        '  PRIMARY KEY (id)',
        ');',
        '',
        'CREATE TABLE orders (',
        '  id integer NOT NULL,',
        '  PRIMARY KEY (id)',
        ');',
        '',
        'SELECT 1;',
        '',
      ].join('\n'),
    );
  });

  it('확장이 받은 identifier·stringLiteral은 같은 DB 어댑터 규칙과 같다', () => {
    const expected: Record<DatabaseId, [string, string]> = {
      postgresql: ['"a b"', "'it''s'"],
      oracle: ['"a b"', "'it''s'"],
      sqlite: ['"a b"', "'it''s'"],
      mssql: ['[a b]', "N'it''s'"],
      mysql: ['`a b`', "'it''s'"],
    };
    for (const db of DBS) {
      seen.length = 0;
      createDdlAdapter(db, { extensions: [ext] }).serialize(T);
      const ctx = seen[0];
      expect(ctx?.db).toBe(db);
      expect(ctx?.schema).toBe(T);
      expect([ctx?.identifier('a b'), ctx?.stringLiteral("it's")]).toEqual(expected[db]);
    }
  });

  it('바꾼 타입에는 원래 타입의 W1 경고를 달지 않는다', () => {
    const s = schema([table('t', [pk('id', 'INTEGER'), col('v', 'VARCHAR')])]);
    const byType: DdlExtension = {
      pluginId: 'x',
      columnType: (_ctx, _t, c) => (c.physicalName === 'v' ? "ENUM('A')" : undefined),
    };
    expect(warnings(rootOf('mysql').serialize(s))).toHaveLength(1);
    const out = createDdlAdapter('mysql', { extensions: [byType] }).serialize(s);
    expect(out).toContain("  v ENUM('A'),");
    expect(warnings(out)).toEqual([]);
  });

  it('sqlite는 FK 절이 CREATE TABLE 안에 있어도 제약이 컬럼 줄에 붙는다', () => {
    const out = createDdlAdapter('sqlite', { extensions: [ext] }).serialize(T);
    expect(out).toContain("  status status_code CHECK (status <> ''),");
  });
});

/** AC-PLG-022의 확장 넷 */
function fourExtensions(): DdlExtension[] {
  const typeOf =
    (text: string) =>
    (_ctx: DdlContext, t: Table, c: Column): string | undefined =>
      t.physicalName === 'member' && c.physicalName === 'status' ? text : undefined;
  return [
    {
      pluginId: 'b-ext',
      before: () => [
        { key: 'k', sql: '-- b first;' },
        { key: 'k', sql: '-- b again;' },
      ],
      columnType: typeOf('b_type'),
    },
    {
      pluginId: 'a-ext',
      before: () => [
        { key: 'k', sql: '-- a first;' },
        { key: 'k', sql: '-- a again;' },
      ],
      columnType: typeOf('a_type'),
    },
    { pluginId: '@scope/x', before: () => [{ key: 'x', sql: '-- x;' }] },
    {
      pluginId: 'c-ext',
      before: () => [{ key: 'c', sql: '-- c;' }],
      columnType: () => {
        throw new Error('boom');
      },
    },
  ];
}

const withPlugins = (s: Schema): Schema => ({
  ...s,
  meta: { plugins: { 'z-plugin': { version: 1 }, 'y-data': { version: 1, value: {} } } },
});

describe('AC-PLG-022 순서·중복·충돌·실패·빠진 플러그인', () => {
  const doc = withPlugins(T);
  const loadedPluginIds = ['@scope/x', 'a-ext', 'b-ext', 'c-ext', 'y-data'];

  it('loadedPluginIds를 주면: 차례 @scope/x·a-ext·b-ext, 같은 키 한 번, a-ext 타입, 경고 셋', () => {
    const out = createDdlAdapter('postgresql', {
      extensions: fourExtensions(),
      loadedPluginIds,
    }).serialize(doc);
    const lines = out.split('\n');
    const befores = lines.filter((l) => l.startsWith('-- ') && l.endsWith(';'));
    expect(befores).toEqual(['-- x;', '-- a first;', '-- b first;']);
    expect(out).toContain('  status a_type,');
    expect(out).not.toContain('b_type');
    expect(out).not.toContain('-- c;');
    expect(warnings(out)).toEqual([
      '-- erd-js: plugin c-ext failed; its DDL is not included',
      '-- erd-js: plugin z-plugin is not loaded; its DDL is not included',
      '-- erd-js: column member.status — type set by plugins a-ext, b-ext; used a-ext',
    ]);
    expect(out).not.toContain('y-data');
    // 경고 줄은 빈 줄 없이 다음 문 바로 앞(generate.ts 배치 규칙)
    expect(out).toContain(
      '-- erd-js: plugin z-plugin is not loaded; its DDL is not included\n-- x;',
    );
    expect(out).toContain(
      '-- erd-js: column member.status — type set by plugins a-ext, b-ext; used a-ext\nCREATE TABLE member (',
    );
  });

  it('loadedPluginIds 없이 만들면 빠진 플러그인 경고가 0개다', () => {
    const out = createDdlAdapter('postgresql', { extensions: fourExtensions() }).serialize(doc);
    expect(warnings(out).filter((l) => l.includes('is not loaded'))).toEqual([]);
    expect(warnings(out)).toHaveLength(2);
  });

  it('extensions: [], loadedPluginIds: []는 기록된 플러그인마다 경고 한 줄, 그 밖은 루트와 같다', () => {
    const out = createDdlAdapter('mysql', { extensions: [], loadedPluginIds: [] }).serialize(doc);
    expect(warnings(out)).toEqual([
      '-- erd-js: plugin y-data is not loaded; its DDL is not included',
      '-- erd-js: plugin z-plugin is not loaded; its DDL is not included',
    ]);
    expect(
      out
        .split('\n')
        .filter((l) => !l.startsWith(WARN))
        .join('\n'),
    ).toBe(rootOf('mysql').serialize(doc));
  });

  it('스키마에 테이블이 없으면 경고 줄이 마지막 줄이다', () => {
    const out = createDdlAdapter('postgresql', { loadedPluginIds: [] }).serialize(
      withPlugins(schema([])),
    );
    expect(out).toBe(
      [
        '-- erd-js ddl: postgresql',
        '-- erd-js: plugin y-data is not loaded; its DDL is not included',
        '-- erd-js: plugin z-plugin is not loaded; its DDL is not included',
        '',
      ].join('\n'),
    );
  });

  it('meta.plugins가 객체가 아니면 빠진 플러그인 경고가 없다', () => {
    const s = { ...T, meta: { plugins: 'nope' } };
    expect(warnings(createDdlAdapter('postgresql', { loadedPluginIds: [] }).serialize(s))).toEqual(
      [],
    );
  });

  it('id 비교는 로캘이 아니라 UTF-16 코드 단위다(대문자가 소문자보다 앞)', () => {
    const ext = (pluginId: string): DdlExtension => ({
      pluginId,
      after: () => [{ key: 'k', sql: `-- ${pluginId};` }],
    });
    const out = createDdlAdapter('postgresql', {
      extensions: [ext('b'), ext('a'), ext('B'), ext('ä')],
    }).serialize(T);
    expect(out.split('\n').filter((l) => /^-- .;$/.test(l))).toEqual([
      '-- B;',
      '-- a;',
      '-- b;',
      '-- ä;',
    ]);
  });
});

describe('확장 모양 검사(잘못된 확장은 실패로 보고 출력 전체를 버린다)', () => {
  const run = (ext: unknown): string =>
    createDdlAdapter('postgresql', {
      extensions: [
        ext as DdlExtension,
        { pluginId: 'ok', after: () => [{ key: 'k', sql: '-- ok;' }] },
      ],
    }).serialize(T);

  it.each([
    ['훅이 함수가 아님', { pluginId: 'bad', before: 'nope' }],
    ['앞 문장이 배열이 아님', { pluginId: 'bad', before: () => 'nope' }],
    ['문장 모양이 틀림', { pluginId: 'bad', after: () => [{ key: 1, sql: 'x' }] }],
    ['문장이 null', { pluginId: 'bad', after: () => [null] }],
    ['타입이 문자열이 아님', { pluginId: 'bad', columnType: () => 3 }],
    ['제약이 배열이 아님', { pluginId: 'bad', columnConstraints: () => 'CHECK (x)' }],
    ['제약 항목이 문자열이 아님', { pluginId: 'bad', columnConstraints: () => [1] }],
    [
      '뒤 문장 훅이 던짐',
      {
        pluginId: 'bad',
        after: () => {
          throw new Error('x');
        },
      },
    ],
    [
      '제약 훅이 던짐',
      {
        pluginId: 'bad',
        columnConstraints: () => {
          throw 'x';
        },
      },
    ],
  ])('%s', (_name, ext) => {
    const out = run(ext);
    expect(warnings(out)).toEqual(['-- erd-js: plugin bad failed; its DDL is not included']);
    expect(out).toContain('-- ok;');
  });

  it('객체가 아니거나 pluginId가 빈 문자열이 아니면 건너뛴다(경고 없음)', () => {
    for (const ext of [null, 'x', 3, {}, { pluginId: '' }, { pluginId: 7 }]) {
      const out = run(ext);
      expect(warnings(out)).toEqual([]);
      expect(out).toContain('-- ok;');
    }
  });

  it('경고 줄의 id에 든 제어 문자는 공백이 된다', () => {
    const out = createDdlAdapter('postgresql', {
      extensions: [
        {
          pluginId: 'a\nb',
          before: () => {
            throw new Error('x');
          },
        },
      ],
    }).serialize(T);
    expect(warnings(out)).toEqual(['-- erd-js: plugin a b failed; its DDL is not included']);
  });

  it('훅 없는 확장과 런타임 ddlOptions() 모양(pluginId + 알 수 없는 키)을 받는다', () => {
    const entry: { readonly pluginId: string } & Readonly<Record<string, unknown>> = {
      pluginId: 'rt',
      before: () => [{ key: 'k', sql: '-- rt;' }],
    };
    const out = createDdlAdapter('postgresql', {
      extensions: [entry, { pluginId: 'empty' }],
      loadedPluginIds: ['rt', 'empty'],
    }).serialize(T);
    expect(out).toContain('-- rt;');
    expect(warnings(out)).toEqual([]);
  });

  it('값이 undefined인 훅은 없는 것과 같다', () => {
    const out = run({ pluginId: 'u', before: undefined, columnType: () => undefined });
    expect(warnings(out)).toEqual([]);
  });
});
