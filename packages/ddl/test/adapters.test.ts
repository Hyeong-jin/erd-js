// 어댑터 다섯 개와 등록 (SPEC-DB-001 REQ-DB-019·024, design.md §7.1).
import { createFormatRegistry, ErdError } from '@erd-js/core/model';
import { describe, expect, it } from 'vitest';
import * as ddl from '../src/index.js';
import { generateDdl } from '../src/generate.js';
import { pk, schema, table } from './support/build.js';

const S = schema([table('t', [pk('id', 'INTEGER')])]);

describe('패키지 진입점 (design.md §7.1, §9.2 0바이트 검사 (다) 조건)', () => {
  it('어댑터 객체 다섯 개만 export하고 이름은 <db>.sql이다', () => {
    expect(Object.keys(ddl).sort()).toEqual([
      'mssqlDdl',
      'mysqlDdl',
      'oracleDdl',
      'postgresqlDdl',
      'sqliteDdl',
    ]);
    expect(Object.values(ddl).map((a) => a.name)).toEqual(
      expect.arrayContaining([
        'oracle.sql',
        'mssql.sql',
        'postgresql.sql',
        'mysql.sql',
        'sqlite.sql',
      ]),
    );
  });

  it('core 등록부에 다섯 개 모두 등록되고 이름 순서대로 목록에 나온다', () => {
    const registry = createFormatRegistry();
    for (const adapter of Object.values(ddl)) registry.register(adapter);
    expect(registry.list()).toEqual(['json', 'erd', ...Object.values(ddl).map((a) => a.name)]);
  });

  it('serialize는 어댑터의 DB로 내보내고 스키마 대상을 보지 않는다', () => {
    expect(ddl.postgresqlDdl.serialize({ ...S, target: 'oracle' })).toBe(
      generateDdl(S, 'postgresql'),
    );
    expect(ddl.oracleDdl.serialize(S)).toBe(generateDdl(S, 'oracle'));
    expect(ddl.mssqlDdl.serialize(S)).toBe(generateDdl(S, 'mssql'));
    expect(ddl.mysqlDdl.serialize(S)).toBe(generateDdl(S, 'mysql'));
    expect(ddl.sqliteDdl.serialize(S)).toBe(generateDdl(S, 'sqlite'));
  });

  it('parse·read는 DDL을 읽고(M5), CREATE TABLE이 없으면 둘 다 ErdError를 던진다', () => {
    for (const adapter of Object.values(ddl)) {
      expect(adapter.parse('CREATE TABLE t (id int);').tables.map((t) => t.id)).toEqual(['t']);
      expect(adapter.read?.('CREATE TABLE t (id int);').errors).toEqual([]);
      expect(() => adapter.parse('')).toThrow(ErdError);
      expect(() => adapter.read?.('GRANT SELECT ON t TO u;')).toThrow(ErdError);
    }
  });
});
