import { describe, expect, it } from 'vitest';
import { createStore, type Schema } from '@erd-js/core/model';
import { mssqlDdl, mysqlDdl, oracleDdl, postgresqlDdl, sqliteDdl } from '@erd-js/ddl';
import { createDdlAdapter } from '@erd-js/ddl/extend';
import { loadDomain, run, sampleSchema, STATUS } from './support.js';

// AC-PLG-025 ENUM DDL (SPEC-PLUGIN-001 REQ-PLG-025, design.md §8·§9.5). 런타임 ddlOptions() → createDdlAdapter를 끝까지 지난다

type Db = 'postgresql' | 'mysql' | 'oracle' | 'sqlite' | 'mssql';
const DBS: readonly Db[] = ['postgresql', 'mysql', 'oracle', 'sqlite', 'mssql'];
const ROOT = {
  postgresql: postgresqlDdl,
  mysql: mysqlDdl,
  oracle: oracleDdl,
  sqlite: sqliteDdl,
  mssql: mssqlDdl,
};
const NOTE = '-- erd-js: plugin @erd-js/plugin-domain is not loaded; its DDL is not included';

/** ENUM 도메인 status_code를 두 테이블의 status 컬럼에, 값 없는 도메인 money를 amount에 적용한 문서 */
async function enumSchema(): Promise<{
  schema: Schema;
  runtime: Awaited<ReturnType<typeof loadDomain>>['runtime'];
}> {
  const { ops, runtime } = await loadDomain();
  const store = createStore(sampleSchema());
  const status = ops.createDomain(store.getSchema(), STATUS);
  run(store, status);
  const money = ops.createDomain(store.getSchema(), {
    name: '금액',
    physicalName: 'money',
    logicalType: 'DECIMAL',
    precision: 10,
    scale: 2,
    nullable: true,
  });
  run(store, money);
  if (!status.ok || !money.ok) throw new Error('unreachable');
  run(store, ops.applyDomain(store.getSchema(), status.id, ['T1.status', 'T2.status']));
  run(store, ops.applyDomain(store.getSchema(), money.id, ['T1.amount']));
  return { schema: store.getSchema(), runtime };
}

const count = (text: string, part: string): number => text.split(part).length - 1;
const line = (text: string, start: string): string | undefined =>
  text.split('\n').find((l) => l.trimStart().startsWith(start));

describe('AC-PLG-025 ENUM DDL', () => {
  it('PostgreSQL: CREATE TYPE … AS ENUM이 머리 줄 뒤 첫 테이블 앞에 한 번, 두 컬럼 타입이 그 이름이다', async () => {
    const { schema, runtime } = await enumSchema();
    const text = createDdlAdapter('postgresql', runtime.ddlOptions()).serialize(schema);
    const create = "CREATE TYPE status_code AS ENUM ('A', 'it''s');";
    expect(count(text, create)).toBe(1);
    expect(count(text, 'CREATE TYPE')).toBe(1);
    expect(text.indexOf('-- erd-js ddl: postgresql')).toBeLessThan(text.indexOf(create));
    expect(text.indexOf(create)).toBeLessThan(text.indexOf('CREATE TABLE'));
    expect(count(text, 'status status_code')).toBe(2);
    expect(text).not.toContain('CHECK (');
    expect(text).not.toContain('-- erd-js: plugin');
  });

  it('MySQL: 컬럼 타입이 ENUM(…)이다(작은따옴표는 겹쳐 쓴다)', async () => {
    const { schema, runtime } = await enumSchema();
    const text = createDdlAdapter('mysql', runtime.ddlOptions()).serialize(schema);
    expect(count(text, "ENUM('A', 'it''s')")).toBe(2);
    expect(text).not.toContain('CREATE TYPE');
    expect(text).not.toContain('CHECK (');
  });

  for (const db of ['oracle', 'sqlite', 'mssql'] as const) {
    it(`${db}: 컬럼 정의 끝에 CHECK (<col> IN (…))이 붙는다`, async () => {
      const { schema, runtime } = await enumSchema();
      const text = createDdlAdapter(db, runtime.ddlOptions()).serialize(schema);
      const values = db === 'mssql' ? "(N'A', N'it''s')" : "('A', 'it''s')";
      expect(count(text, `CHECK (status IN ${values})`), text).toBe(2);
      expect(text).not.toContain('CREATE TYPE');
      expect(text).not.toContain('ENUM(');
    });
  }

  it('값 없는 도메인은 보통 타입 그대로이고 ENUM·CHECK가 없다', async () => {
    const { ops, runtime } = await loadDomain();
    const store = createStore(sampleSchema());
    const plain = ops.createDomain(store.getSchema(), { ...STATUS, values: [] });
    run(store, plain);
    if (!plain.ok) throw new Error('unreachable');
    run(store, ops.applyDomain(store.getSchema(), plain.id, ['T1.status']));
    for (const db of DBS) {
      const text = createDdlAdapter(db, runtime.ddlOptions()).serialize(store.getSchema());
      expect(text).not.toMatch(/ENUM|CHECK \(|CREATE TYPE/);
    }
  });

  it('연결된 도메인이 지워졌으면 ENUM을 만들지 않는다', async () => {
    const { ops, runtime } = await loadDomain();
    const store = createStore(sampleSchema());
    const made = ops.createDomain(store.getSchema(), STATUS);
    run(store, made);
    if (!made.ok) throw new Error('unreachable');
    run(store, ops.applyDomain(store.getSchema(), made.id, ['T1.status']));
    run(store, ops.deleteDomain(store.getSchema(), made.id));
    const text = createDdlAdapter('postgresql', runtime.ddlOptions()).serialize(store.getSchema());
    expect(text).not.toContain('CREATE TYPE');
  });

  it('확장 없이 createDdlAdapter(loadedPluginIds: [])면 DB마다 경고 줄 하나, ENUM·CHECK 0', async () => {
    const { schema } = await enumSchema();
    for (const db of DBS) {
      const text = createDdlAdapter(db, { extensions: [], loadedPluginIds: [] }).serialize(schema);
      expect(count(text, NOTE), db).toBe(1);
      expect(text).not.toMatch(/ENUM|CHECK \(|CREATE TYPE/);
      expect(line(text, '-- erd-js: plugin')).toBe(NOTE);
    }
  });

  it('루트 어댑터(postgresqlDdl 등)는 플러그인 경고 줄을 쓰지 않는다', async () => {
    const { schema } = await enumSchema();
    for (const db of DBS) {
      const text = ROOT[db].serialize(schema);
      expect(count(text, '-- erd-js: plugin'), db).toBe(0);
      expect(text).not.toMatch(/ENUM|CHECK \(|CREATE TYPE/);
    }
  });
});
