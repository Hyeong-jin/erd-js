import { describe, expect, it } from 'vitest';
import type { Schema } from '../../src/model/types.js';
import { computeLineage, LINEAGE_DIM_ALPHA } from '../../src/render/lineage.js';
import { lineageSchema } from '../support/lineage-schema.js';

// 계보 조명 (SPEC-ENGINE-001 T-053, REQ-ENG-018, design-direction.md §6).
// 테이블·컬럼을 고르면 부모 PK → 자식 FK → 식별 관계로 이어지는 손자의 관계와 도킹 행을 강조하고, 나머지 선은 40%로 흐리게.

const schema = lineageSchema();
const sorted = (s: ReadonlySet<string> | undefined) => [...(s ?? [])].sort();

describe('계보 계산', () => {
  it('흐린 선의 불투명도 비율은 40%다', () => {
    expect(LINEAGE_DIM_ALPHA).toBe(0.4);
  });

  it('부모 테이블 P를 고르면 PC·CG(식별 손자)·PD 세 관계, 무관한 XY는 빠진다', () => {
    const l = computeLineage(schema, [{ kind: 'table', id: 'P' }]);
    expect(sorted(l?.relationships)).toEqual(['CG', 'PC', 'PD']);
  });

  it('부모 PK 컬럼 P.id를 고르면 같은 세 관계', () => {
    const l = computeLineage(schema, [{ kind: 'column', id: 'P.id', tableId: 'P' }]);
    expect(sorted(l?.relationships)).toEqual(['CG', 'PC', 'PD']);
  });

  it('도킹 행: 계보 관계의 부모 컬럼과 자식 컬럼 행', () => {
    const l = computeLineage(schema, [{ kind: 'table', id: 'P' }]);
    expect(sorted(l?.rows)).toEqual(
      ['C#C.no', 'C#C.p_id', 'D#D.p_id', 'G#G.c_no', 'G#G.p_id', 'P#P.id'].sort(),
    );
    const c = computeLineage(schema, [{ kind: 'column', id: 'P.id', tableId: 'P' }]);
    // 컬럼 계보는 그 컬럼이 흘러가는 행만: P.id → C.p_id → G.p_id, P.id → D.p_id
    expect(sorted(c?.rows)).toEqual(['C#C.p_id', 'D#D.p_id', 'G#G.p_id', 'P#P.id'].sort());
  });

  it('비식별 자식에서는 더 내려가지 않는다', () => {
    const s: Schema = {
      ...schema,
      relationships: [
        ...schema.relationships,
        {
          id: 'DY',
          parentTableId: 'D',
          parentColumnIds: ['D.id'],
          childTableId: 'Y',
          childColumnIds: ['Y.id'],
          identifying: true,
          parentCardinality: 'one',
          childCardinality: 'one',
        },
      ],
    };
    expect(sorted(computeLineage(s, [{ kind: 'table', id: 'P' }])?.relationships)).toEqual([
      'CG',
      'PC',
      'PD',
    ]);
  });

  it('PK가 아닌 컬럼이나 자식 테이블 G를 고르면 계보 관계가 없다(빈 집합 — 다른 선은 흐려진다)', () => {
    const name = computeLineage(schema, [{ kind: 'column', id: 'P.name', tableId: 'P' }]);
    expect(sorted(name?.relationships)).toEqual([]);
    expect(sorted(computeLineage(schema, [{ kind: 'table', id: 'G' }])?.relationships)).toEqual([]);
  });

  it('여러 개를 고르면 합집합. 그룹만 골랐거나 선택이 없으면 null(조명 없음, 흐림 없음). 관계만 고르면 그 관계 계보(SPEC-REL-001 개정 A12)', () => {
    const both = computeLineage(schema, [
      { kind: 'table', id: 'X' },
      { kind: 'table', id: 'C' },
    ]);
    expect(sorted(both?.relationships)).toEqual(['CG', 'XY']);
    expect(computeLineage(schema, [])).toBeNull();
    // SPEC-REL-001 M4(REQ-REL-022): 관계 선택도 계보 시작점이다(그 관계만, 손자로 가지 않음)
    expect(
      sorted(computeLineage(schema, [{ kind: 'relationship', id: 'PC' }])?.relationships),
    ).toEqual(['PC']);
    expect(computeLineage(schema, [{ kind: 'group', id: 'g' }])).toBeNull();
  });

  it('식별 고리가 있어도(불러오기 검사 경고 상태) 끝난다', () => {
    const s: Schema = {
      ...schema,
      relationships: [
        ...schema.relationships,
        {
          id: 'GP',
          parentTableId: 'G',
          parentColumnIds: ['G.p_id'],
          childTableId: 'P',
          childColumnIds: ['P.id'],
          identifying: true,
          parentCardinality: 'one',
          childCardinality: 'one',
        },
      ],
    };
    expect(sorted(computeLineage(s, [{ kind: 'table', id: 'P' }])?.relationships)).toEqual([
      'CG',
      'GP',
      'PC',
      'PD',
    ]);
  });
});
