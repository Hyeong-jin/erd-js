// DDL 내보내기의 기본값 바꾸기와 W15 (SPEC-AGENT-002 REQ-AG2-013·014, design.md §4.2·§4.5).
// 기대 칸은 design.md §4.2 표를 손으로 옮긴 것이다(core 표를 읽지 않는다: 표와 내보내기가 함께 틀리면 잡지 못하므로).
import { describe, expect, it } from 'vitest';
import type { DatabaseId, FormatAdapter } from '@erd-js/core/model';
import * as ddl from '../src/index.js';
import { col, pk, schema, table } from './support/build.js';

const ADAPTERS: Readonly<Record<DatabaseId, FormatAdapter>> = {
  oracle: ddl.oracleDdl,
  mssql: ddl.mssqlDdl,
  postgresql: ddl.postgresqlDdl,
  mysql: ddl.mysqlDdl,
  sqlite: ddl.sqliteDdl,
};
const DBS = Object.keys(ADAPTERS) as DatabaseId[];

/** 컬럼 이름, 논리 타입, 적은 기본값, DB별로 쓸 글(없으면 원문 그대로, W15 없음) */
const CASES: readonly {
  readonly name: string;
  readonly type: string;
  readonly value: string;
  readonly written: Partial<Record<DatabaseId, string>>;
}[] = [
  {
    name: 'c_now',
    type: 'TIMESTAMP',
    value: 'now()',
    written: { oracle: 'SYSTIMESTAMP', mssql: 'CURRENT_TIMESTAMP', sqlite: 'CURRENT_TIMESTAMP' },
  },
  {
    name: 'c_getdate',
    type: 'TIMESTAMP',
    value: 'GETDATE()',
    written: {
      oracle: 'SYSTIMESTAMP',
      postgresql: 'CURRENT_TIMESTAMP',
      mysql: 'CURRENT_TIMESTAMP',
      sqlite: 'CURRENT_TIMESTAMP',
    },
  },
  {
    name: 'c_systs',
    type: 'TIMESTAMP',
    value: 'SYSTIMESTAMP',
    written: {
      mssql: 'CURRENT_TIMESTAMP',
      postgresql: 'CURRENT_TIMESTAMP',
      mysql: 'CURRENT_TIMESTAMP',
      sqlite: 'CURRENT_TIMESTAMP',
    },
  },
  { name: 'c_ts', type: 'TIMESTAMP', value: 'CURRENT_TIMESTAMP', written: {} },
  {
    name: 'c_date',
    type: 'DATE',
    value: 'CURRENT_DATE',
    written: { mssql: 'CAST(GETDATE() AS date)', mysql: '(CURRENT_DATE)' },
  },
  { name: 'c_true', type: 'BOOLEAN', value: 'true', written: { oracle: '1', mssql: '1' } },
  { name: 'c_false', type: 'BOOLEAN', value: 'false', written: { oracle: '0', mssql: '0' } },
  { name: 'c_uuid', type: 'CHAR', value: 'UUID()', written: { mysql: '(UUID())' } },
];

/** 컬럼 줄(끝 쉼표 뺌: SQLite 자동 증가 키는 PRIMARY KEY 줄이 없어 마지막 컬럼에 쉼표가 없다) */
const columnLine = (out: string, name: string): string | undefined =>
  out
    .split('\n')
    .find((line) => line.startsWith(`  ${name} `))
    ?.replace(/,$/, '');

const w15Lines = (out: string, name: string): string[] =>
  out.split('\n').filter((line) => line.startsWith(`-- erd-js: column t.${name} — default `));

describe('AC-AG2-013 기본값을 대상 DB 꼴로 바꾸고 W15를 단다', () => {
  const s = schema([
    table('t', [
      pk('id', 'INTEGER'),
      ...CASES.map((c) =>
        col(c.name, c.type, {
          defaultValue: c.value,
          ...(c.type === 'CHAR' ? { length: 36 } : {}),
        }),
      ),
    ]),
  ]);

  for (const db of DBS) {
    it(`${db}: DEFAULT 뒤 글이 표의 칸과 같고, 바뀐 컬럼마다 W15 줄이 하나`, () => {
      const out = ADAPTERS[db].serialize(s);
      for (const c of CASES) {
        const text = c.written[db];
        expect(columnLine(out, c.name), `${db} ${c.name}`).toMatch(
          new RegExp(` DEFAULT ${(text ?? c.value).replace(/[()]/g, '\\$&')}$`),
        );
        expect(w15Lines(out, c.name), `${db} ${c.name}`).toEqual(
          text === undefined
            ? []
            : [`-- erd-js: column t.${c.name} — default ${c.value} written as ${text} for ${db}`],
        );
      }
    });
  }

  it('W15 줄은 CREATE TABLE 바로 앞에 컬럼 순서대로 붙는다(oracle)', () => {
    const out = ADAPTERS.oracle.serialize(s);
    expect(out).toContain(
      [
        '-- erd-js: column t.c_now — default now() written as SYSTIMESTAMP for oracle',
        '-- erd-js: column t.c_getdate — default GETDATE() written as SYSTIMESTAMP for oracle',
        '-- erd-js: column t.c_true — default true written as 1 for oracle',
        '-- erd-js: column t.c_false — default false written as 0 for oracle',
        'CREATE TABLE t (',
      ].join('\n'),
    );
  });

  it('대소문자·앞뒤 공백·빈 괄호 안 공백이 달라도 표에 맞고, W15는 적은 원문을 보인다', () => {
    const out = ADAPTERS.oracle.serialize(
      schema([
        table('t', [pk('id', 'INTEGER'), col('at', 'TIMESTAMP', { defaultValue: ' Now( ) ' })]),
      ]),
    );
    expect(columnLine(out, 'at')).toMatch(/ DEFAULT SYSTIMESTAMP$/);
    expect(w15Lines(out, 'at')).toEqual([
      '-- erd-js: column t.at — default  Now( )  written as SYSTIMESTAMP for oracle',
    ]);
  });
});

describe('AC-AG2-014 표 밖 값은 그대로, 자동 증가 키는 W9가 먼저', () => {
  const OUTSIDE = [
    { name: 'c_status', type: 'VARCHAR', value: "'ACTIVE'" },
    { name: 'c_zero', type: 'INTEGER', value: '0' },
    { name: 'c_seq', type: 'INTEGER', value: "nextval('s')" },
    { name: 'c_sysdate', type: 'TIMESTAMP', value: 'SYSDATE' },
  ];
  const s = schema([
    table('t', [
      pk('id', 'INTEGER', { autoIncrement: true, defaultValue: 'now()' }),
      ...OUTSIDE.map((c) =>
        col(c.name, c.type, {
          defaultValue: c.value,
          ...(c.type === 'VARCHAR' ? { length: 10 } : {}),
        }),
      ),
    ]),
  ]);

  for (const db of DBS) {
    it(`${db}: 표 밖 값은 원문 그대로이고 W15가 없다. 자동 증가 키는 DEFAULT도 W15도 없다`, () => {
      const out = ADAPTERS[db].serialize(s);
      for (const c of OUTSIDE) {
        expect(columnLine(out, c.name)?.endsWith(` DEFAULT ${c.value}`), `${db} ${c.name}`).toBe(
          true,
        );
      }
      expect(out).not.toMatch(/ — default .* written as /);
      expect(columnLine(out, 'id')).not.toContain('DEFAULT now()');
      expect(columnLine(out, 'id')).not.toContain('SYSTIMESTAMP');
      expect(out).toContain(
        '-- erd-js: column t.id — DEFAULT cannot be used with auto-increment; DEFAULT omitted\n',
      );
    });
  }
});
