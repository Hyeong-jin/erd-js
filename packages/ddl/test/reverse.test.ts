// 물리 타입 글자 → 논리 타입 역대응 (design.md §8.3 1단계). W10 판정이 쓰고 M5 가져오기가 이어 쓴다.
import type { DatabaseId } from '@erd-js/core/model';
import { describe, expect, it } from 'vitest';
import { isIntegerType, reverseLogicalType } from '../src/reverse.js';

describe('reverseLogicalType — DB별 규칙이 별칭보다 먼저', () => {
  it.each<[DatabaseId, string, string | null]>([
    ['oracle', 'NUMBER(5)', 'SMALLINT'],
    ['oracle', 'NUMBER(10)', 'INTEGER'],
    ['oracle', 'number( 19 )', 'BIGINT'],
    ['oracle', 'NUMBER(1)', 'BOOLEAN'],
    ['oracle', 'NUMBER(12)', 'DECIMAL'],
    ['oracle', 'NUMBER(10,0)', 'DECIMAL'],
    ['oracle', 'VARCHAR2(100 CHAR)', 'VARCHAR'],
    ['oracle', 'VARCHAR2(100 BYTE)', 'VARCHAR'],
    ['oracle', 'BINARY_DOUBLE', 'FLOAT'],
    ['mssql', 'bit', 'BOOLEAN'],
    ['mssql', 'datetime2(3)', 'TIMESTAMP'],
    ['mssql', 'nvarchar(max)', 'TEXT'],
    ['mssql', 'varchar(MAX)', 'TEXT'],
    ['mssql', 'varbinary(max)', 'BINARY'],
    ['mssql', 'int', 'INTEGER'],
    ['mysql', 'TINYINT(1)', 'BOOLEAN'],
    ['mysql', 'TINYINT(4)', null],
    ['postgresql', 'bigint', 'BIGINT'],
    ['postgresql', 'NUMBER(10)', 'DECIMAL'],
    ['postgresql', 'serial', null],
    ['sqlite', 'INTEGER', 'INTEGER'],
    ['sqlite', 'TEXT', 'TEXT'],
    ['sqlite', 'REAL', 'FLOAT'],
    ['sqlite', 'NUMERIC', 'DECIMAL'],
    ['sqlite', 'BLOB', 'BINARY'],
  ])('%s %s → %s', (db, text, expected) => {
    expect(reverseLogicalType(text, db)).toBe(expected);
  });

  it('isIntegerType은 SMALLINT·INTEGER·BIGINT만 참', () => {
    expect(isIntegerType('NUMBER(19)', 'oracle')).toBe(true);
    expect(isIntegerType('smallint', 'mssql')).toBe(true);
    expect(isIntegerType('NUMBER(1)', 'oracle')).toBe(false);
    expect(isIntegerType('nvarchar(max)', 'mssql')).toBe(false);
    expect(isIntegerType('TEXT', 'sqlite')).toBe(false);
  });
});
