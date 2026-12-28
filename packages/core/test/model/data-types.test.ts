// AC-DB-001 (REQ-DB-001, design.md §2.1~§2.3) — 저장 타입의 해석. 해석은 계산값이며 컬럼 객체를 바꾸지 않는다.
import { describe, expect, it } from 'vitest';
import {
  DATABASES,
  LOGICAL_TYPES,
  interpretColumnType,
  isDatabaseId,
  sameColumnType,
} from '../../src/model/index.js';
import type { Column } from '../../src/model/index.js';

// design.md §2.1 닫힌 목록 17개 (표 순서)
const NAMES = [
  'CHAR',
  'NCHAR',
  'VARCHAR',
  'NVARCHAR',
  'TEXT',
  'SMALLINT',
  'INTEGER',
  'BIGINT',
  'DECIMAL',
  'FLOAT',
  'BOOLEAN',
  'DATE',
  'TIME',
  'TIMESTAMP',
  'BINARY',
  'UUID',
  'JSON',
];

// design.md §2.2 별칭 표 (별칭 → 논리 타입)
const ALIASES: Record<string, string> = {
  CHARACTER: 'CHAR',
  'NATIONAL CHAR': 'NCHAR',
  'NATIONAL CHARACTER': 'NCHAR',
  'CHARACTER VARYING': 'VARCHAR',
  VARCHAR2: 'VARCHAR',
  'NATIONAL VARCHAR': 'NVARCHAR',
  NVARCHAR2: 'NVARCHAR',
  CLOB: 'TEXT',
  LONGTEXT: 'TEXT',
  MEDIUMTEXT: 'TEXT',
  'LONG TEXT': 'TEXT',
  INT2: 'SMALLINT',
  INT: 'INTEGER',
  INT4: 'INTEGER',
  INT8: 'BIGINT',
  NUMERIC: 'DECIMAL',
  NUMBER: 'DECIMAL',
  DOUBLE: 'FLOAT',
  'DOUBLE PRECISION': 'FLOAT',
  FLOAT8: 'FLOAT',
  REAL: 'FLOAT',
  BINARY_DOUBLE: 'FLOAT',
  BOOL: 'BOOLEAN',
  DATETIME: 'TIMESTAMP',
  DATETIME2: 'TIMESTAMP',
  VARBINARY: 'BINARY',
  BLOB: 'BINARY',
  LONGBLOB: 'BINARY',
  BYTEA: 'BINARY',
  RAW: 'BINARY',
  'LARGE BINARY': 'BINARY',
  UNIQUEIDENTIFIER: 'UUID',
  JSONB: 'JSON',
};

function col(dataType: string, extra: Partial<Column> = {}): Column {
  return { id: 't.c', physicalName: 'c', dataType, nullable: true, primaryKey: false, ...extra };
}

/** 대문자·소문자·섞인 대소문자(글자마다 번갈아) */
function cases(text: string): string[] {
  const mixed = [...text].map((ch, i) => (i % 2 === 0 ? ch.toLowerCase() : ch)).join('');
  return [text.toUpperCase(), text.toLowerCase(), mixed];
}

describe('AC-DB-001 해석 — 이름·별칭', () => {
  it('닫힌 목록은 design.md §2.1의 17개다', () => {
    expect([...LOGICAL_TYPES]).toEqual(NAMES);
  });

  it('이름 17개를 대문자·소문자·섞인 대소문자로 쓰면 그 논리 타입이다', () => {
    for (const name of NAMES) {
      for (const text of cases(name)) {
        expect(interpretColumnType(col(text)), text).toEqual({
          kind: 'logical',
          type: name,
          args: {},
        });
      }
    }
  });

  it('별칭 전부를 세 가지 대소문자로 쓰면 표의 논리 타입이다', () => {
    for (const [alias, type] of Object.entries(ALIASES)) {
      for (const text of cases(alias)) {
        expect(interpretColumnType(col(text)), text).toMatchObject({ kind: 'logical', type });
      }
    }
  });

  it('여러 낱말 이름은 낱말 사이 공백을 하나로 보고, 앞뒤 공백은 무시한다', () => {
    expect(interpretColumnType(col('  double   precision '))).toMatchObject({ type: 'FLOAT' });
    expect(interpretColumnType(col('CHARACTER\tVARYING(20)'))).toEqual({
      kind: 'logical',
      type: 'VARCHAR',
      args: { length: 20 },
    });
  });
});

describe('AC-DB-001 해석 — 유효 인자', () => {
  it('문자열 안 인자는 유효 인자가 된다', () => {
    expect(interpretColumnType(col('VARCHAR(40)'))).toEqual({
      kind: 'logical',
      type: 'VARCHAR',
      args: { length: 40 },
    });
    expect(interpretColumnType(col('decimal(12,2)'))).toEqual({
      kind: 'logical',
      type: 'DECIMAL',
      args: { precision: 12, scale: 2 },
    });
    expect(interpretColumnType(col('NUMBER(10)'))).toEqual({
      kind: 'logical',
      type: 'DECIMAL',
      args: { precision: 10 },
    });
    expect(interpretColumnType(col('TIMESTAMP( 3 )'))).toEqual({
      kind: 'logical',
      type: 'TIMESTAMP',
      args: { length: 3 },
    });
  });

  it('필드가 있으면 필드가 앞선다', () => {
    expect(interpretColumnType(col('VARCHAR(40)', { length: 80 }))).toEqual({
      kind: 'logical',
      type: 'VARCHAR',
      args: { length: 80 },
    });
    expect(interpretColumnType(col('DECIMAL(12,2)', { scale: 4 }))).toEqual({
      kind: 'logical',
      type: 'DECIMAL',
      args: { precision: 12, scale: 4 },
    });
  });

  it('DECIMAL에 정밀도 없이 길이만 있으면 길이를 정밀도로 쓴다(design.md §2.3 규칙 3)', () => {
    expect(interpretColumnType(col('DECIMAL', { length: 9 }))).toEqual({
      kind: 'logical',
      type: 'DECIMAL',
      args: { length: 9, precision: 9 },
    });
  });

  it('인자를 쓰지 않는 논리 타입의 길이·정밀도도 유효 인자로 보존한다', () => {
    expect(interpretColumnType(col('INT', { length: 11, precision: 3 }))).toEqual({
      kind: 'logical',
      type: 'INTEGER',
      args: { length: 11, precision: 3 },
    });
  });
});

describe('AC-DB-001 해석 — 원문 타입', () => {
  it('원문 값은 원문 타입이고 원문은 저장 문자열 전체다(괄호를 인자로 쪼개지 않음)', () => {
    for (const text of [
      'X',
      'BIGINX',
      '타입',
      'VARCHAR2(100 CHAR)',
      'varchar(max)',
      'TINYINT',
      'TINYINT(4)',
      '',
      '(10)',
      'constructor',
      '__proto__',
      'toString(3)',
    ]) {
      expect(interpretColumnType(col(text)), text).toEqual({ kind: 'raw', text, args: {} });
    }
  });

  it('원문 타입의 인자는 필드 인자뿐이다', () => {
    expect(interpretColumnType(col('CLOB_X', { length: 10 }))).toEqual({
      kind: 'raw',
      text: 'CLOB_X',
      args: { length: 10 },
    });
    expect(interpretColumnType(col('MONEY_X', { precision: 9 }))).toEqual({
      kind: 'raw',
      text: 'MONEY_X',
      args: { precision: 9 },
    });
  });

  it('해석 전후로 컬럼 객체를 깊은 비교하면 같다(모델에 쓰지 않음, REQ-DB-002)', () => {
    const column = col('VARCHAR(40)', {
      length: 80,
      physicalTypes: { oracle: 'VARCHAR2(80 CHAR)' },
    });
    const copy = structuredClone(column);
    interpretColumnType(column);
    sameColumnType(column, column);
    expect(column).toEqual(copy);
  });

  it('같은 컬럼을 두 번 해석하면 같은 결과다', () => {
    const column = col('decimal(12,2)');
    expect(interpretColumnType(column)).toEqual(interpretColumnType(column));
  });
});

describe('지원 DB ID 목록 (REQ-DB-003)', () => {
  it('다섯 DB만 지원 대상이다', () => {
    expect([...DATABASES].sort()).toEqual(['mssql', 'mysql', 'oracle', 'postgresql', 'sqlite']);
    for (const id of DATABASES) expect(isDatabaseId(id)).toBe(true);
    for (const id of ['mariadb', 'duckdb', '', 'Oracle', undefined, 5]) {
      expect(isDatabaseId(id), String(id)).toBe(false);
    }
  });
});

describe('sameColumnType — 재정의 비교 (design.md §2.4)', () => {
  it('재정의 키 순서는 무관하고, 없음과 빈 묶음은 같다', () => {
    const a = col('INT', { physicalTypes: { oracle: 'NUMBER(9)', mssql: 'int' } });
    const b = col('INTEGER', { physicalTypes: { mssql: 'int', oracle: 'NUMBER(9)' } });
    expect(sameColumnType(a, b)).toBe(true);
    expect(sameColumnType(col('INT', { physicalTypes: {} }), col('INT'))).toBe(true);
  });

  it('모르는 DB 키의 재정의도 비교한다', () => {
    const a = col('INT', { physicalTypes: { duckdb: 'INTEGER' } });
    expect(sameColumnType(a, col('INT'))).toBe(false);
    expect(sameColumnType(a, col('INT', { physicalTypes: { duckdb: 'BIGINT' } }))).toBe(false);
  });

  it('논리 타입과 원문 타입은 같지 않다', () => {
    expect(sameColumnType(col('INTEGER'), col('INTEGERX'))).toBe(false);
  });
});

// SPEC-AGENT-002 REQ-AG2-001(design.md §2.2): 지원 DB 재정의는 "재정의 ?? 기본 대응"을 정규화해 비교한다
describe('AC-AG2-001 sameColumnType — 지원 DB 재정의는 정규화한 유효 글자로 비교', () => {
  it('(a) 기본 대응과 대소문자만 다른 재정의는 재정의 없음과 같다', () => {
    expect(
      sameColumnType(col('INTEGER'), col('INTEGER', { physicalTypes: { postgresql: 'INTEGER' } })),
    ).toBe(true);
  });

  it('(b) 앞뒤·괄호 옆 공백만 다른 재정의도 같다', () => {
    const b = col('VARCHAR(10)', { physicalTypes: { postgresql: ' VARCHAR ( 10 ) ' } });
    expect(sameColumnType(col('VARCHAR(10)'), b)).toBe(true);
  });

  it('(c) 두 쪽 재정의가 대소문자만 다르면 같다', () => {
    const a = col('INT', { physicalTypes: { mssql: 'INT' } });
    const b = col('INT', { physicalTypes: { mssql: 'int' } });
    expect(sameColumnType(a, b)).toBe(true);
  });

  it('(d) 기본 대응과 진짜 다른 재정의는 다르다', () => {
    const b = col('VARCHAR(40)', { physicalTypes: { oracle: 'VARCHAR2(40 CHAR)' } });
    expect(sameColumnType(col('VARCHAR(40)'), b)).toBe(false);
  });

  it('(e)(f) 모르는 DB 키는 키와 글자가 정확히 같아야 한다', () => {
    expect(sameColumnType(col('INT', { physicalTypes: { duckdb: 'INTEGER' } }), col('INT'))).toBe(
      false,
    );
    const lower = col('INT', { physicalTypes: { duckdb: 'integer' } });
    const upper = col('INT', { physicalTypes: { duckdb: 'INTEGER' } });
    expect(sameColumnType(lower, upper)).toBe(false);
    expect(sameColumnType(upper, col('INT', { physicalTypes: { duckdb: 'INTEGER' } }))).toBe(true);
  });

  it('연속 공백은 하나로 보지만 낱말 사이 공백을 없애지는 않는다', () => {
    const spaced = col('FLOAT', { physicalTypes: { postgresql: 'DOUBLE   PRECISION' } });
    const joined = col('FLOAT', { physicalTypes: { postgresql: 'DOUBLEPRECISION' } });
    expect(sameColumnType(col('FLOAT'), spaced)).toBe(true);
    expect(sameColumnType(col('FLOAT'), joined)).toBe(false);
  });

  it('쉼표 옆 공백과 대소문자만 다른 DECIMAL 재정의는 같다', () => {
    const a = col('DECIMAL(12,2)', { physicalTypes: { postgresql: 'NUMERIC( 12 , 2 )' } });
    expect(sameColumnType(col('DECIMAL(12,2)'), a)).toBe(true);
  });

  it('한 쪽에만 있는 재정의가 다른 DB 키여도 각 DB의 유효 글자로 비교한다', () => {
    const a = col('INTEGER', { physicalTypes: { postgresql: 'INTEGER' } });
    const b = col('INTEGER', { physicalTypes: { mssql: 'INT' } });
    expect(sameColumnType(a, b)).toBe(true);
    expect(sameColumnType(a, col('INTEGER', { physicalTypes: { mssql: 'BIGINT' } }))).toBe(false);
  });
});
