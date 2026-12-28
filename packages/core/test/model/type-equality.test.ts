// AC-DB-012 (REQ-DB-012, plan.md §B B-1) — FK 타입 같음의 두 소비자(불러오기 검사의 FK 타입 확인, 관계 만들기의 기존 컬럼 확인).
// 쌍 목록은 acceptance.md AC-DB-012 그대로다. 두 소비자의 판정이 모든 쌍에서 서로 같은지도 본다.
import { describe, expect, it } from 'vitest';
import { applyCreateRelationshipRule, validateSchema } from '../../src/model/index.js';
import type { Column } from '../../src/model/index.js';
import { column, rel, schema, table } from '../commands/fixtures.js';

type Shape = Partial<Pick<Column, 'length' | 'precision' | 'scale'>> & {
  dataType: string;
  physicalTypes?: Record<string, string>;
};

interface Pair {
  name: string;
  parent: Shape;
  child: Shape;
  /** 같은 타입으로 판정해야 하면 참 */
  same: boolean;
  /** 이 SPEC 전의 판정(저장 필드 문자열 비교, 재정의 모름). 특성 시험으로 먼저 고정한 값이다(plan.md §B B-1) */
  before: boolean;
}

// 이 SPEC 전의 판정에서 바뀌는 쌍(before ≠ same)은 앞의 셋과 "재정의만 다른 쌍"이다(design.md §2.4, spec.md §6 가정 5).
const PAIRS: readonly Pair[] = [
  {
    name: 'INT / INTEGER',
    parent: { dataType: 'INT' },
    child: { dataType: 'INTEGER' },
    same: true,
    before: false,
  },
  {
    name: 'int / INT',
    parent: { dataType: 'int' },
    child: { dataType: 'INT' },
    same: true,
    before: false,
  },
  {
    name: 'VARCHAR(40) / VARCHAR+40',
    parent: { dataType: 'VARCHAR(40)' },
    child: { dataType: 'VARCHAR', length: 40 },
    same: true,
    before: false,
  },
  {
    name: 'VARCHAR+40 / VARCHAR+80',
    parent: { dataType: 'VARCHAR', length: 40 },
    child: { dataType: 'VARCHAR', length: 80 },
    same: false,
    before: false,
  },
  {
    name: 'X / x',
    parent: { dataType: 'X' },
    child: { dataType: 'x' },
    same: false,
    before: false,
  },
  { name: 'X / X', parent: { dataType: 'X' }, child: { dataType: 'X' }, same: true, before: true },
  {
    name: '재정의만 다름(oracle 있음/없음)',
    parent: { dataType: 'VARCHAR', length: 40, physicalTypes: { oracle: 'VARCHAR2(40 CHAR)' } },
    child: { dataType: 'VARCHAR', length: 40 },
    same: false,
    before: true,
  },
  {
    name: '재정의가 같음',
    parent: { dataType: 'VARCHAR', length: 40, physicalTypes: { oracle: 'VARCHAR2(40 CHAR)' } },
    child: { dataType: 'VARCHAR', length: 40, physicalTypes: { oracle: 'VARCHAR2(40 CHAR)' } },
    same: true,
    before: true,
  },
];

function withShape(base: Column, shape: Shape): Column {
  return { ...base, ...shape } as Column;
}

/** 소비자 1: 관계가 있는 스키마의 불러오기 검사에 FK_TYPE_MISMATCH가 없으면 같은 타입 */
function validatorSaysSame(pair: Pair): boolean {
  const p = withShape(column('p', 'id', 'X', { primaryKey: true }), pair.parent);
  const c = withShape(column('c', 'id', 'X'), pair.child);
  const findings = validateSchema(
    schema([table('p', [p]), table('c', [c])], [rel('p', ['p.id'], 'c', ['c.id'])]),
  );
  return !findings.some((f) => f.code === 'FK_TYPE_MISMATCH');
}

/** 소비자 2: 자식에 같은 이름 컬럼이 있을 때 관계 만들기 규칙이 그 컬럼에 연결하면 같은 타입 */
function ruleSaysSame(pair: Pair): boolean {
  const p = withShape(column('p', 'id', 'X', { primaryKey: true }), pair.parent);
  const c = withShape(column('c', 'id', 'X'), pair.child);
  const child = { id: 'c', columns: [c] };
  const result = applyCreateRelationshipRule({
    parentColumns: [p],
    child,
    selfReference: false,
    identifying: false,
    parentCardinality: 'zeroOrOne',
  });
  return result.ownedChildColumnIds.length === 0 && result.childColumnIds[0] === 'c.id';
}

describe('AC-DB-012 공용 타입 같음 — 검사·관계 만들기 두 소비자', () => {
  for (const pair of PAIRS) {
    it(`${pair.name}: ${pair.same ? '같은 타입' : '다른 타입'} (검사·관계 만들기 판정 일치)`, () => {
      const byValidator = validatorSaysSame(pair);
      const byRule = ruleSaysSame(pair);
      expect(byValidator, 'validator').toBe(pair.same);
      expect(byRule, 'create-relationship rule').toBe(pair.same);
      expect(byValidator).toBe(byRule);
    });
  }
});
