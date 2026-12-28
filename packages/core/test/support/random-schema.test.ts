// 무작위 스키마 생성기의 SPEC-DB-001 선택(acceptance.md 공통 조건): target, overrides, sqlSafe.
// 모든 선택을 끄면 기본 동작이 이 SPEC 전과 같다.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { DATABASES, validateSchema } from '../../src/model/index.js';
import { randomSchema } from './random-schema.js';

// 이 SPEC 시작 커밋(b963284)의 생성기로 잰 시드 0~999 출력의 SHA-256 (.local/verify/SPEC-DB-001-M1/random-schema-fingerprint-before.txt)
const BEFORE = {
  plain: 'd56118db70a9e85afe009f596a60a54273483d5eb9dc88fe7d22d4a571bd35a3',
  dup: '35d7ce912fba0da3264e790cdc805c3cefe267698240d3d3b7c6ef0f59ed67ff',
};

function fingerprint(options: Parameters<typeof randomSchema>[1]): string {
  const hash = createHash('sha256');
  for (let seed = 0; seed < 1000; seed++) {
    hash.update(JSON.stringify(randomSchema(seed, options)));
    hash.update('\n');
  }
  return hash.digest('hex');
}

describe('무작위 스키마 생성기 — SPEC-DB-001 선택', () => {
  it('세 선택을 모두 끄면 이 SPEC 전과 같은 스키마를 만든다(난수 소비 불변)', () => {
    expect(fingerprint({})).toBe(BEFORE.plain);
    expect(fingerprint({ target: false, overrides: false, sqlSafe: false })).toBe(BEFORE.plain);
    expect(fingerprint({ duplicateTableNames: true })).toBe(BEFORE.dup);
  });

  it('target: 다섯 DB 중 하나를 대상으로 넣는다', () => {
    for (let seed = 0; seed < 200; seed++) {
      expect(DATABASES).toContain(randomSchema(seed, { target: true }).target);
    }
  });

  it('overrides: 다섯 DB 키의 재정의를 넣고 빈 묶음이나 빈 값은 만들지 않는다', () => {
    let count = 0;
    for (let seed = 0; seed < 200; seed++) {
      for (const t of randomSchema(seed, { overrides: true }).tables) {
        for (const c of t.columns) {
          if (c.physicalTypes === undefined) continue;
          count++;
          const keys = Object.keys(c.physicalTypes);
          expect(keys.length).toBeGreaterThan(0);
          for (const key of keys) expect(DATABASES).toContain(key);
          for (const value of Object.values(c.physicalTypes)) expect(value).not.toBe('');
        }
      }
    }
    expect(count).toBeGreaterThan(50);
  });

  it('sqlSafe: 구조 조건(테이블·컬럼·색인 1개 이상, 물리명에 " 없음)과 값 조건을 지키는 유효한 스키마', () => {
    const defaults = new Set(['0', '1', '-1', "'abc'", 'CURRENT_TIMESTAMP']);
    for (let seed = 0; seed < 300; seed++) {
      const s = randomSchema(seed, { sqlSafe: true, target: true, overrides: true });
      expect(validateSchema(s).filter((f) => f.severity === 'invalid')).toEqual([]);
      expect(s.tables.length).toBeGreaterThan(0);
      const tableNames = new Set<string>();
      for (const t of s.tables) {
        expect(t.physicalName).not.toContain('"');
        expect(tableNames.has(t.physicalName)).toBe(false);
        tableNames.add(t.physicalName);
        expect(t.columns.length).toBeGreaterThan(0);
        for (const ix of t.indexes ?? []) expect(ix.columnIds.length).toBeGreaterThan(0);
        for (const c of t.columns) {
          expect(c.physicalName).not.toContain('"');
          expect(c.dataType).toMatch(/^[A-Z_][A-Z0-9_]*$/);
          if (c.defaultValue !== undefined) expect(defaults.has(c.defaultValue)).toBe(true);
          for (const n of [c.length, c.precision, c.scale]) {
            if (n !== undefined) expect(Number.isInteger(n)).toBe(true);
          }
          for (const value of Object.values(c.physicalTypes ?? {})) {
            expect(value).not.toContain('`');
          }
        }
      }
    }
  });

  it('같은 시드와 선택은 같은 스키마를 만든다', () => {
    const options = { target: true, overrides: true, sqlSafe: true };
    expect(JSON.stringify(randomSchema(7, options))).toBe(JSON.stringify(randomSchema(7, options)));
  });
});
