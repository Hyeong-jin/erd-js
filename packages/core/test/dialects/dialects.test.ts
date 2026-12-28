// AC-DB-004·005 (REQ-DB-004·005, design.md §3) — 물리 타입 글자 유도와 기본 대응표.
// 기대값은 design.md §3.1 표를 글자 그대로 옮긴 아래 DESIGN_TABLE과 §2.1·§2.3 인자 규칙, §3.3 대체 글자로 이 시험 안에서 만든다.
// 구현의 대응표 표기와 따로 만든 기대값이므로, 표 한 칸이라도 어긋나면 불일치로 잡힌다.
import { describe, expect, it } from 'vitest';
import { physicalTypeText, DATABASE_NAMES, TYPE_LIMITS } from '../../src/dialects/index.js';
import { DATABASES, LOGICAL_TYPES } from '../../src/model/index.js';
import type { Column, DatabaseId } from '../../src/model/index.js';

const DB_ORDER = ['postgresql', 'oracle', 'mssql', 'mysql', 'sqlite'] as const;

// design.md §3.1 표 (열 순서: postgresql, oracle, mssql, mysql, sqlite). 칸 글자는 표 그대로다(경고 표시는 뺐다)
const DESIGN_TABLE: Record<string, readonly string[]> = {
  CHAR: ['char[(n)]', 'CHAR[(n)]', 'char[(n)]', 'CHAR[(n)]', 'TEXT'],
  NCHAR: ['char[(n)]', 'NCHAR[(n)]', 'nchar[(n)]', 'NCHAR[(n)]', 'TEXT'],
  VARCHAR: ['varchar(n)', 'VARCHAR2(n)', 'varchar(n)', 'VARCHAR(n)', 'TEXT'],
  NVARCHAR: ['varchar(n)', 'NVARCHAR2(n)', 'nvarchar(n)', 'NVARCHAR(n)', 'TEXT'],
  TEXT: ['text', 'CLOB', 'varchar(max)', 'LONGTEXT', 'TEXT'],
  SMALLINT: ['smallint', 'NUMBER(5)', 'smallint', 'SMALLINT', 'INTEGER'],
  INTEGER: ['integer', 'NUMBER(10)', 'int', 'INT', 'INTEGER'],
  BIGINT: ['bigint', 'NUMBER(19)', 'bigint', 'BIGINT', 'INTEGER'],
  DECIMAL: [
    'numeric[(p[,s])]',
    'NUMBER[(p[,s])]',
    'decimal[(p[,s])]',
    'DECIMAL[(p[,s])]',
    'NUMERIC',
  ],
  FLOAT: ['double precision', 'BINARY_DOUBLE', 'float', 'DOUBLE', 'REAL'],
  BOOLEAN: ['boolean', 'NUMBER(1)', 'bit', 'TINYINT(1)', 'INTEGER'],
  DATE: ['date', 'DATE', 'date', 'DATE', 'TEXT'],
  TIME: ['time', 'DATE', 'time', 'TIME', 'TEXT'],
  TIMESTAMP: ['timestamp[(f)]', 'TIMESTAMP[(f)]', 'datetime2[(f)]', 'DATETIME[(f)]', 'TEXT'],
  BINARY: [
    'bytea',
    'RAW(n) / 길이 없으면 BLOB',
    'varbinary(n) / varbinary(max)',
    'VARBINARY(n) / LONGBLOB',
    'BLOB',
  ],
  UUID: ['uuid', 'RAW(16)', 'uniqueidentifier', 'CHAR(36)', 'TEXT'],
  JSON: ['jsonb', 'CLOB', 'nvarchar(max)', 'JSON', 'TEXT'],
};

// design.md §3.3 "VARCHAR·NVARCHAR에 길이 없음" 행
const NO_LENGTH: Record<string, Record<DatabaseId, string>> = {
  VARCHAR: {
    postgresql: 'varchar',
    oracle: 'VARCHAR2(4000)',
    mssql: 'varchar(max)',
    mysql: 'VARCHAR(255)',
    sqlite: 'TEXT',
  },
  NVARCHAR: {
    postgresql: 'varchar',
    oracle: 'NVARCHAR2(2000)',
    mssql: 'nvarchar(max)',
    mysql: 'NVARCHAR(255)',
    sqlite: 'TEXT',
  },
};

interface Args {
  length?: number;
  precision?: number;
  scale?: number;
}

// AC-DB-005 인자 조합: 없음, 길이만, 정밀도만, 정밀도·소수 자릿수, 소수 자릿수만 (DECIMAL 길이 필드만은 "길이만"과 같은 입력)
const COMBOS: readonly [string, Args][] = [
  ['없음', {}],
  ['길이만', { length: 30 }],
  ['정밀도만', { precision: 10 }],
  ['정밀도·소수 자릿수', { precision: 12, scale: 2 }],
  ['소수 자릿수만', { scale: 3 }],
];

/** design.md 칸 표기 + §2.3 유효 인자 규칙으로 기대 글자를 만든다 */
function expected(type: string, db: DatabaseId, args: Args): string {
  const cell = DESIGN_TABLE[type]?.[DB_ORDER.indexOf(db)] as string;
  const n = args.length;
  // DECIMAL: 정밀도 없이 길이만 있으면 길이를 정밀도로(§2.3 규칙 3)
  const p = args.precision ?? (type === 'DECIMAL' ? n : undefined);
  const s = args.scale;
  const binary = /^(\S+)\(n\) \/ (?:길이 없으면 )?(.+)$/.exec(cell);
  if (binary !== null) return n === undefined ? (binary[2] as string) : `${binary[1]}(${n})`;
  if (cell.endsWith('[(n)]')) return cell.slice(0, -5) + (n === undefined ? '' : `(${n})`);
  if (cell.endsWith('[(f)]')) return cell.slice(0, -5) + (n === undefined ? '' : `(${n})`);
  if (cell.endsWith('[(p[,s])]')) {
    const base = cell.slice(0, -9);
    if (p === undefined) return base;
    return s === undefined ? `${base}(${p})` : `${base}(${p},${s})`;
  }
  if (cell.endsWith('(n)')) {
    return n === undefined ? (NO_LENGTH[type]?.[db] as string) : `${cell.slice(0, -3)}(${n})`;
  }
  return cell;
}

function col(dataType: string, extra: Partial<Column> = {}): Column {
  return { id: 't.c', physicalName: 'c', dataType, nullable: true, primaryKey: false, ...extra };
}

describe('AC-DB-005 기본 대응표 — design.md §3.1·§2.3·§3.3에서 만든 기대값과 글자 단위 비교', () => {
  it('논리 타입 17개 × 인자 조합 5가지 × 다섯 DB, 불일치 0건', () => {
    expect(Object.keys(DESIGN_TABLE)).toEqual([...LOGICAL_TYPES]);
    const mismatches: string[] = [];
    let count = 0;
    for (const type of LOGICAL_TYPES) {
      for (const [label, args] of COMBOS) {
        for (const db of DATABASES) {
          const want = expected(type, db, args);
          const got = physicalTypeText(col(type, args), db);
          count++;
          if (got !== want) mismatches.push(`${type} ${label} ${db}: want ${want}, got ${got}`);
        }
      }
    }
    expect(count).toBe(17 * 5 * 5);
    expect(mismatches).toEqual([]);
  });

  it('DECIMAL 인자 규칙의 대표 값 (acceptance.md AC-DB-005 예시)', () => {
    expect(physicalTypeText(col('DECIMAL', { precision: 10 }), 'postgresql')).toBe('numeric(10)');
    expect(physicalTypeText(col('DECIMAL', { length: 8 }), 'oracle')).toBe('NUMBER(8)');
    expect(physicalTypeText(col('DECIMAL', { scale: 2 }), 'mysql')).toBe('DECIMAL');
  });

  it('문자열 안 인자도 유효 인자로 쓴다 (별칭·대소문자 무관)', () => {
    expect(physicalTypeText(col('VARCHAR(40)'), 'oracle')).toBe('VARCHAR2(40)');
    expect(physicalTypeText(col('number(12,2)'), 'mssql')).toBe('decimal(12,2)');
    expect(physicalTypeText(col('int'), 'oracle')).toBe('NUMBER(10)');
  });

  it('정수가 아니거나 음수인 인자는 받은 숫자 글자 그대로 쓴다 (§3.3)', () => {
    expect(physicalTypeText(col('VARCHAR', { length: 1e21 }), 'mysql')).toBe('VARCHAR(1e+21)');
    expect(physicalTypeText(col('DECIMAL', { precision: 10, scale: -2.5 }), 'postgresql')).toBe(
      'numeric(10,-2.5)',
    );
  });

  it('같은 입력을 두 번 만들면 같은 글자다', () => {
    for (const db of DATABASES) {
      const c = col('TIMESTAMP', { length: 3 });
      expect(physicalTypeText(c, db)).toBe(physicalTypeText(c, db));
    }
  });
});

describe('AC-DB-004 재정의 보관과 유도 순서 (REQ-DB-004·005)', () => {
  const c = col('VARCHAR', {
    length: 255,
    physicalTypes: { oracle: 'VARCHAR2(255 CHAR)', mssql: 'nvarchar(255)' },
  });
  const r = col('CLOB_X', { length: 10 });
  const r2 = col('TINYINT(4)');
  const r3 = col('MONEY_X', { precision: 9 });

  it('재정의가 있으면 그 DB에서 재정의 글자, 없으면 기본 대응이다', () => {
    expect(physicalTypeText(c, 'oracle')).toBe('VARCHAR2(255 CHAR)');
    expect(physicalTypeText(c, 'mssql')).toBe('nvarchar(255)');
    expect(physicalTypeText(c, 'postgresql')).toBe('varchar(255)');
  });

  it('원문 타입은 저장 글자 + 필드 인자뿐이다(괄호를 다시 붙이지 않음)', () => {
    for (const db of DATABASES) {
      expect(physicalTypeText(r, db)).toBe('CLOB_X(10)');
      expect(physicalTypeText(r2, db)).toBe('TINYINT(4)');
      expect(physicalTypeText(r3, db)).toBe('MONEY_X(9)');
    }
  });

  it('원문 타입 필드 인자 모양: 길이 → (n), 정밀도·소수 자릿수 → (p,s), 소수 자릿수만 → 없음', () => {
    expect(physicalTypeText(col('MONEY_X', { precision: 9, scale: 2 }), 'mysql')).toBe(
      'MONEY_X(9,2)',
    );
    expect(physicalTypeText(col('MONEY_X', { length: 4, precision: 9 }), 'mysql')).toBe(
      'MONEY_X(4)',
    );
    expect(physicalTypeText(col('MONEY_X', { scale: 2 }), 'mysql')).toBe('MONEY_X');
  });

  it('대상을 oracle → mssql → postgresql → 지정 안 함 → oracle로 바꿔도 컬럼의 두 재정의가 그대로다', () => {
    const before = structuredClone(c);
    for (const db of ['oracle', 'mssql', 'postgresql', 'oracle'] as const) physicalTypeText(c, db);
    expect(c).toEqual(before);
  });

  it('모르는 DB 키의 재정의는 다섯 DB 유도에 쓰이지 않는다', () => {
    const d = col('VARCHAR', { length: 10, physicalTypes: { duckdb: 'VARCHAR' } });
    expect(physicalTypeText(d, 'postgresql')).toBe('varchar(10)');
  });
});

describe('인자 상한 표 (design.md §3.3, DDL 내보내기 W2가 쓴다)', () => {
  it('길이·정밀도·소수 자릿수·소수 초 자릿수 상한은 §3.3 표와 research.md §11 값이다. SQLite는 인자를 쓰지 않아 상한이 없다', () => {
    expect(TYPE_LIMITS).toEqual({
      oracle: {
        length: { VARCHAR: 4000 },
        precision: 38,
        scale: [-84, 127],
        scaleUpToPrecision: false,
        fraction: 9,
      },
      mssql: {
        length: { VARCHAR: 8000, NVARCHAR: 4000 },
        precision: 38,
        scale: [0, 38],
        scaleUpToPrecision: true,
        fraction: 7,
      },
      postgresql: {
        length: { VARCHAR: 10_485_760, NVARCHAR: 10_485_760 },
        precision: 1000,
        scale: [-1000, 1000],
        scaleUpToPrecision: false,
        fraction: 6,
      },
      mysql: {
        length: {},
        precision: 65,
        scale: [0, 30],
        scaleUpToPrecision: true,
        fraction: 6,
      },
    });
    expect(Object.hasOwn(TYPE_LIMITS, 'sqlite')).toBe(false);
  });
});

describe('DB 표시 이름 (design.md §6.4)', () => {
  it('다섯 DB의 영어 고유명사', () => {
    expect(DATABASE_NAMES).toEqual({
      oracle: 'Oracle',
      mssql: 'SQL Server',
      postgresql: 'PostgreSQL',
      mysql: 'MySQL',
      sqlite: 'SQLite',
    });
  });
});
