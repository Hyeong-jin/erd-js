// AC-DB-020 DB별 골든 DDL과 node:sqlite 실행, AC-DB-021 경고 기대 출력 36개 (SPEC-DB-001 REQ-DB-020·021, design.md §7).
// 골든 파일은 처음 만들 때 사람이 design.md §7.2·§7.3·§7.4 규칙과 대조해 검토했다(progress.md §E.2 M4). 생성기를 고친 뒤 기대 출력을
// 다시 써야 하면 DDL_UPDATE_GOLDEN=1로 돌리고, 바뀐 바이트를 다시 검토해 같은 커밋에 넣는다.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseErd } from '@erd-js/core/model';
import type { DatabaseId } from '@erd-js/core/model';
import { describe, expect, it } from 'vitest';
import * as adapters from '../src/index.js';
import { WARNING_CASES } from './support/warning-schemas.js';

const DBS: readonly DatabaseId[] = ['postgresql', 'oracle', 'mssql', 'mysql', 'sqlite'];
const UPDATE = process.env.DDL_UPDATE_GOLDEN === '1';
const WARN = '-- erd-js: ';

const here = (path: string): URL => new URL(path, import.meta.url);
const adapterOf = (db: DatabaseId) => {
  const adapter = Object.values(adapters).find((a) => a.name === `${db}.sql`);
  if (adapter === undefined) throw new Error(`no adapter for ${db}`);
  return adapter;
};

/** 기대 출력 파일과 바이트 비교. DDL_UPDATE_GOLDEN=1이면 먼저 파일을 쓴다 */
function expectGolden(path: string, actual: string): void {
  const url = here(path);
  if (UPDATE) {
    mkdirSync(new URL('.', url), { recursive: true });
    writeFileSync(url, actual);
  }
  expect(actual).toBe(readFileSync(url, 'utf8'));
}

const goldenText = readFileSync(here('./fixtures/golden.erd'), 'utf8');
const golden = parseErd(goldenText);

describe('AC-DB-020 골든 스키마와 DB별 골든 DDL', () => {
  it('골든 스키마는 오류 없이 읽히고 논리 타입 17개, 한글·예약어 물리명, 재정의, 원문 타입을 모두 담는다', () => {
    expect(golden.errors).toEqual([]);
    const columns = golden.schema.tables.flatMap((t) => t.columns);
    expect(new Set(columns.map((c) => c.dataType.replace(/\(.*$/, '')))).toEqual(
      new Set([
        ...['CHAR', 'NCHAR', 'VARCHAR', 'NVARCHAR', 'TEXT', 'SMALLINT', 'INTEGER', 'BIGINT'],
        ...['DECIMAL', 'FLOAT', 'BOOLEAN', 'DATE', 'TIME', 'TIMESTAMP', 'BINARY', 'UUID', 'JSON'],
        'TINYINT',
      ]),
    );
    expect(golden.schema.tables.map((t) => t.physicalName)).toEqual([
      'member',
      'order',
      'order_item',
      '상품',
    ]);
    expect(golden.schema.target).toBeUndefined();
    expect(columns.find((c) => c.physicalName === 'display_name')?.physicalTypes).toEqual({
      oracle: 'VARCHAR2(100 CHAR)',
    });
  });

  for (const db of DBS) {
    it(`${db}.sql 출력이 test/golden/${db}.sql과 바이트 단위로 같다`, () => {
      expectGolden(`./golden/${db}.sql`, adapterOf(db).serialize(golden.schema));
    });
  }

  it('대상을 sqlite로 바꿔도 oracle.sql 출력은 같다(어댑터가 스키마 대상을 보지 않는다)', () => {
    const first = adapterOf('oracle').serialize(golden.schema);
    expect(adapterOf('oracle').serialize({ ...golden.schema, target: 'sqlite' })).toBe(first);
  });

  it('AC-DB-021 골든 출력의 경고 줄: oracle은 W3(TIME)만, sqlite는 W8(주석)만, 나머지 셋은 0줄', () => {
    const lines = (db: DatabaseId) =>
      adapterOf(db)
        .serialize(golden.schema)
        .split('\n')
        .filter((l) => l.startsWith(WARN));
    expect(lines('oracle')).toEqual([
      '-- erd-js: column order_item.delivered_at — TIME is not supported by Oracle 19c; wrote DATE',
    ]);
    expect(lines('sqlite')).toEqual([
      '-- erd-js: table member — comments are not supported by SQLite; omitted',
      '-- erd-js: column member.email — comments are not supported by SQLite; omitted',
      '-- erd-js: column order.total — comments are not supported by SQLite; omitted',
    ]);
    for (const db of ['postgresql', 'mssql', 'mysql'] as const) expect(lines(db)).toEqual([]);
  });
});

// node:sqlite는 Node 22.5+에 있다(22.13+는 플래그 없이). 없으면 시험을 건너뛰고 그 사실을 보고한다(AC-DB-020)
const sqlite = await import('node:sqlite').catch(() => null);
if (sqlite === null)
  console.warn(
    'AC-DB-020: node:sqlite is not available in this Node; sqlite.sql execution skipped',
  );

describe('AC-DB-020 node:sqlite 메모리 DB에서 sqlite.sql 실행', () => {
  it.skipIf(sqlite === null)('오류 없이 끝나고 골든 스키마의 테이블 수만큼 테이블이 생긴다', () => {
    const db = new (sqlite as typeof import('node:sqlite')).DatabaseSync(':memory:');
    db.exec(adapterOf('sqlite').serialize(golden.schema));
    const rows = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY rowid",
      )
      .all() as { name: string }[];
    expect(rows.map((r) => r.name)).toEqual(['member', 'order', 'order_item', '상품']);
    db.close();
  });
});

describe('AC-DB-021 경고 경우 W1~W13 — 판정 DB마다 기대 출력 파일(36개)', () => {
  it('경우 13개, 출력 36개', () => {
    expect(WARNING_CASES.map((c) => c.id)).toEqual(
      Array.from({ length: 13 }, (_, i) => `W${i + 1}`),
    );
    expect(WARNING_CASES.reduce((n, c) => n + c.dbs.length, 0)).toBe(36);
  });

  for (const c of WARNING_CASES) {
    for (const db of c.dbs) {
      it(`${c.id}-${db}.sql: 예외 없이 끝나고 기대 출력과 바이트 단위로 같으며 ${c.id} 경고 줄이 있다`, () => {
        const out = adapterOf(db).serialize(c.schema);
        expectGolden(`./golden/warnings/${c.id}-${db}.sql`, out);
        expect(out.split('\n').some((l) => l.startsWith(WARN))).toBe(true);
      });
    }
  }

  const out = (id: string, db: DatabaseId): string => {
    const c = WARNING_CASES.find((x) => x.id === id);
    if (c === undefined) throw new Error(id);
    return adapterOf(db).serialize(c.schema);
  };

  it('W10: (가)는 다섯 출력 모두에서, (나)는 mssql에서만 자동 증가가 빠진다(nvarchar(max) IDENTITY 0건)', () => {
    for (const db of DBS) {
      const text = out('W10', db);
      expect(text).toMatch(/-- erd-js: column a\.v — auto-increment needs an integer type/);
      const bWarned = text.includes('-- erd-js: column b.id');
      expect(bWarned).toBe(db === 'mssql');
    }
    expect(out('W10', 'mssql')).not.toContain('nvarchar(max) IDENTITY');
    expect(out('W10', 'postgresql')).toContain(
      'id bigint GENERATED BY DEFAULT AS IDENTITY NOT NULL',
    );
    expect(out('W10', 'oracle')).toContain(
      'id NUMBER(19) GENERATED BY DEFAULT AS IDENTITY NOT NULL',
    );
    expect(out('W10', 'mysql')).toContain('id BIGINT AUTO_INCREMENT NOT NULL');
    expect(out('W10', 'sqlite')).toContain('id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL');
  });

  it('W7: VARCHAR가 W10으로 먼저 빠지고 INTEGER 둘 가운데 모델 순서 첫 컬럼에만 자동 증가가 남는다', () => {
    expect(out('W7', 'oracle')).toContain(
      '  v VARCHAR2(10),\n  a NUMBER(10) GENERATED BY DEFAULT AS IDENTITY NOT NULL,\n  b NUMBER(10) NOT NULL,\n',
    );
    expect(out('W7', 'mssql')).toContain('  a int IDENTITY(1,1) NOT NULL,\n  b int NOT NULL,\n');
    expect(out('W7', 'mysql')).toContain('  a INT AUTO_INCREMENT NOT NULL,\n  b INT NOT NULL,\n');
  });

  it('W12·W13 출력에 컬럼 없는 테이블의 CREATE TABLE과 빈 색인의 CREATE INDEX가 0건', () => {
    for (const db of DBS) {
      expect(out('W12', db)).not.toContain('CREATE TABLE e ');
      expect(out('W13', db)).not.toContain('ix_empty ON');
      expect(out('W13', db)).toContain('CREATE INDEX ix_a ON t (a);');
    }
  });
});
