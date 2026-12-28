// AC-AG2-015 (SPEC-AGENT-002 REQ-AG2-015, design.md §4) — 기본값 바꾸기 표와 남는 기본값 목록.
// 기대값은 design.md §4.2 표와 §4.3 표를 글자 그대로 옮긴 아래 두 표로 이 시험 안에서 만든다.
// 구현의 표 표기와 따로 만든 기대값이므로, 표 한 칸이라도 어긋나면 불일치로 잡힌다.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  convertDefault,
  DEFAULT_CONVERSIONS,
  RESIDUAL_DEFAULTS,
  unsupportedDefault,
} from '../../src/dialects/index.js';
import type { DatabaseId } from '../../src/model/index.js';

const KEEP = '그대로';
const DBS = ['oracle', 'mssql', 'postgresql', 'mysql', 'sqlite'] as const;

// design.md §4.2 (열 순서: oracle, mssql, postgresql, mysql, sqlite)
const DESIGN_TABLE: Record<string, readonly string[]> = {
  'NOW()': ['SYSTIMESTAMP', 'CURRENT_TIMESTAMP', KEEP, KEEP, 'CURRENT_TIMESTAMP'],
  SYSTIMESTAMP: [
    KEEP,
    'CURRENT_TIMESTAMP',
    'CURRENT_TIMESTAMP',
    'CURRENT_TIMESTAMP',
    'CURRENT_TIMESTAMP',
  ],
  'GETDATE()': [
    'SYSTIMESTAMP',
    KEEP,
    'CURRENT_TIMESTAMP',
    'CURRENT_TIMESTAMP',
    'CURRENT_TIMESTAMP',
  ],
  CURRENT_TIMESTAMP: [KEEP, KEEP, KEEP, KEEP, KEEP],
  CURRENT_DATE: [KEEP, 'CAST(GETDATE() AS date)', KEEP, '(CURRENT_DATE)', KEEP],
  TRUE: ['1', '1', KEEP, KEEP, KEEP],
  FALSE: ['0', '0', KEEP, KEEP, KEEP],
  'UUID()': [KEEP, KEEP, KEEP, '(UUID())', KEEP],
};

// design.md §4.3 (값 → 받는 DB)
const DESIGN_RESIDUAL: Record<string, readonly DatabaseId[]> = {
  SYSDATE: ['oracle'],
  'GEN_RANDOM_UUID()': ['postgresql'],
  'UUID()': [],
  'NEWID()': ['mssql'],
  'NEWSEQUENTIALID()': ['mssql'],
  'SYS_GUID()': ['oracle'],
};

describe('AC-AG2-015 (1) 바꾸기 표 40칸', () => {
  it('값 8개 × DB 5개가 design.md §4.2와 같다', () => {
    expect(Object.keys(DEFAULT_CONVERSIONS).sort()).toEqual(Object.keys(DESIGN_TABLE).sort());
    let cells = 0;
    for (const [value, row] of Object.entries(DESIGN_TABLE)) {
      DBS.forEach((db, i) => {
        const want = row[i] as string;
        const got = convertDefault(value, db);
        expect({ value, db, got }).toEqual({
          value,
          db,
          got: want === KEEP ? { text: value, converted: false } : { text: want, converted: true },
        });
        cells++;
      });
    }
    expect(cells).toBe(40);
  });

  it('표 밖의 값은 그대로 두고 바꾸지 않는다', () => {
    for (const value of ['0', "'ACTIVE'", 'SYSDATE', 'NEWID()', 'now() + 1', '']) {
      for (const db of DBS)
        expect(convertDefault(value, db)).toEqual({ text: value, converted: false });
    }
  });
});

describe('AC-AG2-015 (1) 맞추기 규칙(design.md §4.1)', () => {
  it('앞뒤 공백, 대소문자, 빈 괄호 안 공백을 무시한다', () => {
    expect(convertDefault('Now( )', 'oracle')).toEqual({ text: 'SYSTIMESTAMP', converted: true });
    expect(convertDefault(' true ', 'mssql')).toEqual({ text: '1', converted: true });
    expect(convertDefault('now()', 'sqlite')).toEqual({
      text: 'CURRENT_TIMESTAMP',
      converted: true,
    });
    expect(convertDefault('\tgetdate(  )\n', 'postgresql')).toEqual({
      text: 'CURRENT_TIMESTAMP',
      converted: true,
    });
    expect(convertDefault('False', 'oracle')).toEqual({ text: '0', converted: true });
  });

  it('"그대로" 칸은 원문을 바꾸지 않는다(공백·대소문자 포함)', () => {
    expect(convertDefault(' Now() ', 'postgresql')).toEqual({ text: ' Now() ', converted: false });
  });

  it('빈 괄호가 아닌 괄호 안 공백, 다른 글자는 맞추지 않는다', () => {
    expect(convertDefault('NOW (  )', 'oracle').converted).toBe(false);
    expect(convertDefault('UUID(1)', 'mysql').converted).toBe(false);
  });
});

describe('AC-AG2-015 (1) 남는 기본값 6개(design.md §4.3)', () => {
  it('값과 받는 DB가 표와 같다', () => {
    expect(Object.keys(RESIDUAL_DEFAULTS).sort()).toEqual(Object.keys(DESIGN_RESIDUAL).sort());
    for (const [value, accepted] of Object.entries(DESIGN_RESIDUAL)) {
      expect([...(RESIDUAL_DEFAULTS[value] ?? [])].sort(), value).toEqual([...accepted].sort());
    }
  });

  it('unsupportedDefault: 받는 DB도, 표가 바꾸는 DB도 아니면 참', () => {
    const want: Record<string, readonly DatabaseId[]> = {
      SYSDATE: ['mssql', 'postgresql', 'mysql', 'sqlite'],
      'GEN_RANDOM_UUID()': ['oracle', 'mssql', 'mysql', 'sqlite'],
      'UUID()': ['oracle', 'mssql', 'postgresql', 'sqlite'],
      'NEWID()': ['oracle', 'postgresql', 'mysql', 'sqlite'],
      'NEWSEQUENTIALID()': ['oracle', 'postgresql', 'mysql', 'sqlite'],
      'SYS_GUID()': ['mssql', 'postgresql', 'mysql', 'sqlite'],
    };
    for (const [value, dbs] of Object.entries(want)) {
      expect(
        DBS.filter((db) => unsupportedDefault(value, db)),
        value,
      ).toEqual(dbs);
    }
  });

  it('바꾸기 표에만 있는 값, 표 밖의 값, 맞추기 규칙', () => {
    for (const db of DBS) {
      expect(unsupportedDefault('now()', db)).toBe(false);
      expect(unsupportedDefault('true', db)).toBe(false);
      expect(unsupportedDefault("'ACTIVE'", db)).toBe(false);
    }
    expect(unsupportedDefault(' newid( ) ', 'postgresql')).toBe(true);
    expect(unsupportedDefault('sysdate', 'oracle')).toBe(false);
    expect(unsupportedDefault('uuid()', 'mysql')).toBe(false);
  });
});

describe('AC-AG2-015 (1) 항목마다 근거 주석', () => {
  it('`// source:` 줄 수 = 바꾸기 표 값 수 + 남는 값 수, 모두 https 주소', () => {
    const source = readFileSync(new URL('../../src/dialects/defaults.ts', import.meta.url), 'utf8');
    const rows = source.split('\n').filter((row) => row.trim().startsWith('// source:'));
    expect(rows).toHaveLength(
      Object.keys(DEFAULT_CONVERSIONS).length + Object.keys(RESIDUAL_DEFAULTS).length,
    );
    for (const row of rows) expect(row).toMatch(/\/\/ source: .*https:\/\/\S+/);
  });
});
