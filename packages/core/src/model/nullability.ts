// FK 컬럼 NULL 규칙 (REQ-CORE-018, design.md §6.3, SPEC-REL-001 결정 D3). 일관성 엔진과 불러오기 검사가 같은 판정을 쓴다.
import { ownedColumnIds } from './derived-index.js';
import type { Column, Relationship } from './types.js';

// @MX:NOTE: [AUTO] NOT NULL 고정 조건 — FK 컬럼은 (1) PK이거나 (2) 그 컬럼을 소유한(ownedChildColumnIds, 없으면 자식 컬럼 전부) 관계 중
// 식별 관계 또는 필수(parentCardinality one) 관계가 하나라도 있으면 NOT NULL이어야 하고, 그 밖에는 NULL 허용이어야 한다.
// (2)의 "다른 소유 관계"가 통합 컬럼 예외다(SPEC-REL-001 결정 D3로 "다른 관계"에서 좁힘): 연결만 한 관계는 컬럼의 NULL 여부를 정하지
// 않으며, 연결 관계의 규칙과 어긋나면 불러오기 검사가 FK_LINKED_NULL_MISMATCH로 경고한다.
// `except`로 준 관계는 판단에서 뺀다(그 관계 자신의 카디널리티를 바꾸는 중일 때).
export function requiresNotNull(
  column: Column,
  childTableId: string,
  relationships: readonly Relationship[],
  except: Relationship | null,
): boolean {
  if (column.primaryKey) return true;
  return relationships.some(
    (rel) =>
      rel !== except &&
      rel.childTableId === childTableId &&
      rel.childColumnIds.includes(column.id) &&
      ownedColumnIds(rel).includes(column.id) &&
      (rel.identifying || rel.parentCardinality === 'one'),
  );
}

/** 관계의 NULL 규칙(REQ-CORE-018)이 그 FK 컬럼에 요구하는 NULL 여부: 식별·필수면 NOT NULL(false), 선택이면 NULL 허용(true) */
export function nullableByRule(rel: Relationship): boolean {
  return !(rel.identifying || rel.parentCardinality === 'one');
}
