// AC-DB-023 내보내기 → 가져오기 → 내보내기 왕복 (SPEC-DB-001 REQ-DB-023, design.md §8.3·§8.5).
// 다섯 DB마다 e1 = serialize(S), e2 = serialize(parse(e1))이고, `-- erd-js: `로 시작하는 줄을 뺀 바이트가 같아야 한다.
import { readFileSync } from 'node:fs';
import { parseErd } from '@erd-js/core/model';
import type { Column, DatabaseId, FormatAdapter, Schema } from '@erd-js/core/model';
import { describe, expect, it } from 'vitest';
import { randomSchema } from '../../core/test/support/random-schema.js';
import * as adapters from '../src/index.js';
import { col, pk, schema, table } from './support/build.js';
import { WARNING_CASES } from './support/warning-schemas.js';

const DBS: readonly DatabaseId[] = ['postgresql', 'oracle', 'mssql', 'mysql', 'sqlite'];
const WARN = '-- erd-js: ';

const adapterOf = (db: DatabaseId): FormatAdapter => {
  const adapter = Object.values(adapters).find((a) => a.name === `${db}.sql`);
  if (adapter === undefined) throw new Error(`no adapter for ${db}`);
  return adapter;
};
/** 경고 줄을 줄바꿈까지 통째로 지운다(design.md §7.4: 지우면 경고가 없을 때와 같은 바이트) */
const strip = (text: string): string =>
  text
    .split('\n')
    .filter((line) => !line.startsWith(WARN))
    .join('\n');

function roundTrip(s: Schema, db: DatabaseId): { e1: string; e2: string; parsed: Schema } {
  const adapter = adapterOf(db);
  const e1 = adapter.serialize(s);
  const parsed = adapter.parse(e1);
  return { e1, e2: adapter.serialize(parsed), parsed };
}

const golden = parseErd(
  readFileSync(new URL('./fixtures/golden.erd', import.meta.url), 'utf8'),
).schema;
const columnOf = (s: Schema, table: string, name: string): Column | undefined =>
  s.tables.find((t) => t.physicalName === table)?.columns.find((c) => c.physicalName === name);

describe('AC-DB-023 골든 스키마', () => {
  it.each(DBS)('%s: e1과 e2가 경고 줄을 뺀 바이트로 같다', (db) => {
    const { e1, e2 } = roundTrip(golden, db);
    expect(strip(e2)).toBe(strip(e1));
  });

  it('(1) mssql JSON 컬럼 nvarchar(max)는 TEXT + mssql 재정의', () => {
    const { parsed } = roundTrip(golden, 'mssql');
    const c = columnOf(parsed, 'member', 'profile');
    expect(c?.dataType).toBe('TEXT');
    expect(c?.physicalTypes).toEqual({ mssql: 'nvarchar(max)' });
  });

  it('(2) oracle VARCHAR2(100 CHAR)는 VARCHAR 길이 100 + oracle 재정의', () => {
    const { parsed } = roundTrip(golden, 'oracle');
    const c = columnOf(parsed, 'member', 'display_name');
    expect(c).toMatchObject({ dataType: 'VARCHAR', length: 100 });
    expect(c?.physicalTypes).toEqual({ oracle: 'VARCHAR2(100 CHAR)' });
  });

  it.each(DBS)('(3) %s: 원문 타입 TINYINT는 원문 그대로', (db) => {
    const { parsed } = roundTrip(golden, db);
    const c = columnOf(parsed, '상품', 'legacy_flag');
    expect(c?.dataType).toBe('TINYINT');
    expect(c?.physicalTypes).toBeUndefined();
  });
});

describe('AC-DB-023 재정의 세 사례와 대소문자만 다른 경우', () => {
  it('postgresql 재정의 VARCHAR(255)(기본 대응 varchar(255)과 대소문자만 다름)가 남아 e2에 VARCHAR(255)로 나온다', () => {
    const s = schema([
      table('t', [
        pk('id', 'INTEGER'),
        col('v', 'VARCHAR', { length: 255, physicalTypes: { postgresql: 'VARCHAR(255)' } }),
      ]),
    ]);
    const { e1, e2, parsed } = roundTrip(s, 'postgresql');
    expect(columnOf(parsed, 't', 'v')?.physicalTypes).toEqual({ postgresql: 'VARCHAR(255)' });
    expect(e2).toContain('  v VARCHAR(255),');
    expect(e2).toBe(e1);
  });

  it.each<[DatabaseId, string]>([
    ['mssql', 'nvarchar(max)'],
    ['oracle', 'VARCHAR2(100 CHAR)'],
    ['postgresql', 'VARCHAR(255)'],
  ])('%s 재정의 %s는 소스 구간 바이트 비교로 재정의에 남는다', (db, text) => {
    const s = schema([
      table('t', [pk('id', 'INTEGER'), col('v', 'TEXT', { physicalTypes: { [db]: text } })]),
    ]);
    const { e1, e2, parsed } = roundTrip(s, db);
    expect(columnOf(parsed, 't', 'v')?.physicalTypes).toEqual({ [db]: text });
    expect(e2).toBe(e1);
  });
});

describe('AC-DB-023 경고 경우 W1~W13 스키마', () => {
  // W2 스키마는 정수 아닌 인자 컬럼(f)을 뺀다(design.md §8.5 왕복 범위 밖)
  const cases = WARNING_CASES.map((c) =>
    c.id === 'W2'
      ? {
          ...c,
          schema: {
            ...c.schema,
            tables: c.schema.tables.map((t) => ({
              ...t,
              columns: t.columns.filter((x) => x.physicalName !== 'f'),
            })),
          },
        }
      : c,
  );
  const combos = cases.flatMap((c) => DBS.map((db) => [c.id, db, c.schema] as const));

  it.each(combos)('%s × %s: e1과 e2가 경고 줄을 뺀 바이트로 같다', (_id, db, s) => {
    // W11 × oracle도 예외 없음: '"'를 뺀 이름은 §7.2 9항으로 쓰므로(design.md §7.4 W11, G1 해소안 (가)) e2와 같다
    const { e1, e2 } = roundTrip(s, db);
    expect(strip(e2)).toBe(strip(e1));
  });

  it('W10 (나) 컬럼은 e1·e2 mssql 출력 모두에서 자동 증가가 빠진다(같은 판정)', () => {
    const w10 = cases.find((c) => c.id === 'W10')?.schema as Schema;
    const { e1, e2 } = roundTrip(w10, 'mssql');
    for (const text of [e1, e2]) {
      expect(text).toContain('  id nvarchar(max) NOT NULL');
      expect(text).not.toContain('nvarchar(max) IDENTITY');
    }
    // 나머지 네 DB에서는 (나)가 자동 증가를 쓰고 e2도 같다
    for (const db of ['postgresql', 'oracle', 'mysql', 'sqlite'] as const) {
      const { e1: a, e2: b, parsed } = roundTrip(w10, db);
      expect(columnOf(parsed, 'b', 'id')?.autoIncrement).toBe(true);
      expect(strip(b)).toBe(strip(a));
    }
  });
});

describe('AC-DB-023 무작위 스키마(target·overrides·sqlSafe, 시드 200개)', () => {
  const seeds = Array.from({ length: 200 }, (_, i) => i + 1);
  it.each(DBS)('%s: 모든 시드에서 e1과 e2가 경고 줄을 뺀 바이트로 같다', (db) => {
    const failures: number[] = [];
    for (const seed of seeds) {
      const s = randomSchema(seed, { target: true, overrides: true, sqlSafe: true });
      const { e1, e2 } = roundTrip(s, db);
      if (strip(e2) !== strip(e1)) failures.push(seed);
    }
    expect(failures).toEqual([]);
  });
});

describe('SPEC-REL-001 무작위 스키마 + 제약 이름(constraintNames, 시드 200개)', () => {
  const seeds = Array.from({ length: 200 }, (_, i) => i + 1);
  it.each(DBS)('%s: e1과 e2가 같고, 가져온 관계의 제약 이름이 원래 이름과 같다', (db) => {
    const failures: number[] = [];
    let named = 0;
    // 1:1 관계(자식 카디널리티 one·zeroOrOne)가 합성 UNIQUE를 쓴 시드 수(SPEC-REL-001 REQ-REL-025가 이 왕복에도 걸리는지)
    let synthetic = 0;
    for (const seed of seeds) {
      const s = randomSchema(seed, {
        target: true,
        overrides: true,
        sqlSafe: true,
        constraintNames: true,
      });
      const { e1, e2, parsed } = roundTrip(s, db);
      const names = (x: Schema): (string | undefined)[] =>
        x.relationships.map((r) => r.constraintName);
      named += names(s).filter((n) => n !== undefined).length;
      if (/ uq_\S* (UNIQUE|ON) /.test(e1)) synthetic++;
      // sqlite는 FK를 자식 테이블의 CREATE TABLE 안에 쓰므로 가져온 관계 순서가 자식 테이블 순서다(이름 목록은 정렬해 비교)
      const same =
        db === 'sqlite'
          ? JSON.stringify(names(parsed).map(String).sort()) ===
            JSON.stringify(names(s).map(String).sort())
          : JSON.stringify(names(parsed)) === JSON.stringify(names(s));
      if (strip(e2) !== strip(e1) || !same) failures.push(seed);
    }
    expect(failures).toEqual([]);
    expect(named).toBeGreaterThan(50);
    expect(synthetic).toBeGreaterThan(20);
  });
});
