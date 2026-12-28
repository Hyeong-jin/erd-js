// 파생 색인 (design.md §3.2). 모델에는 저장하지 않고 스키마에서 계산한다.
// FK 여부는 "그 컬럼을 자식 쪽에서 쓰는 관계가 하나라도 있는가"다(REQ-CORE-002).
// 이 파일은 전체 계산만 한다. 바뀐 요소만 갱신하는 경로는 명령 계층(M4)에서 더한다.
import type { Relationship, Schema } from './types.js';

export interface DerivedIndex {
  /** 컬럼 ID → 그 컬럼을 자식 컬럼으로 쓰는 관계 ID 목록(모델 배열 순서) */
  readonly childRelationshipsByColumn: ReadonlyMap<string, readonly string[]>;
  /** 컬럼 ID → 그 컬럼을 소유한 관계 ID 목록(모델 배열 순서) */
  readonly ownerRelationshipsByColumn: ReadonlyMap<string, readonly string[]>;
  /** 테이블 ID → 그 테이블이 자식인 관계 ID 목록 */
  readonly incomingByTable: ReadonlyMap<string, readonly string[]>;
  /** 테이블 ID → 그 테이블이 부모인 관계 ID 목록 */
  readonly outgoingByTable: ReadonlyMap<string, readonly string[]>;
}

export interface TableRelationshipIds {
  incoming: readonly string[];
  outgoing: readonly string[];
}

const EMPTY: readonly string[] = [];

/** 스키마 전체로 파생 색인을 만든다. 입력 스키마는 바꾸지 않는다. */
export function buildDerivedIndex(schema: Schema): DerivedIndex {
  const childRelationshipsByColumn = new Map<string, string[]>();
  const ownerRelationshipsByColumn = new Map<string, string[]>();
  const incomingByTable = new Map<string, string[]>();
  const outgoingByTable = new Map<string, string[]>();

  for (const rel of schema.relationships) {
    // 한 관계가 같은 컬럼을 두 번 적은 경우에도 목록에는 한 번만 넣는다.
    for (const columnId of new Set(rel.childColumnIds)) {
      append(childRelationshipsByColumn, columnId, rel.id);
    }
    for (const columnId of new Set(ownedColumnIds(rel))) {
      append(ownerRelationshipsByColumn, columnId, rel.id);
    }
    append(incomingByTable, rel.childTableId, rel.id);
    append(outgoingByTable, rel.parentTableId, rel.id);
  }

  return {
    childRelationshipsByColumn,
    ownerRelationshipsByColumn,
    incomingByTable,
    outgoingByTable,
  };
}

// @MX:ANCHOR: [AUTO] FK 여부 조회 — 렌더러(키 아이콘), 속성 패널, 일관성 엔진, 불러오기 검사가 모두 이 판정을 쓴다.
// @MX:REASON: FK 여부를 모델에 저장하지 않는다는 원칙(REQ-CORE-002)의 유일한 판정 지점이다. 판정을 바꾸면 모든 호출자의 결과가 함께 바뀐다.
export function isForeignKey(index: DerivedIndex, columnId: string): boolean {
  return (index.childRelationshipsByColumn.get(columnId)?.length ?? 0) > 0;
}

/** 그 컬럼을 자식 컬럼으로 쓰는 관계 ID 목록(모델 배열 순서). 없으면 빈 배열. */
export function referencingRelationshipIds(
  index: DerivedIndex,
  columnId: string,
): readonly string[] {
  return index.childRelationshipsByColumn.get(columnId) ?? EMPTY;
}

/** 그 컬럼을 소유한 관계 ID 목록(모델 배열 순서). 연결 컬럼이면 빈 배열. */
export function ownedRelationshipIds(index: DerivedIndex, columnId: string): readonly string[] {
  return index.ownerRelationshipsByColumn.get(columnId) ?? EMPTY;
}

/** 테이블에 들어오는 관계(자식 쪽)와 나가는 관계(부모 쪽). */
export function relationshipIdsOfTable(index: DerivedIndex, tableId: string): TableRelationshipIds {
  return {
    incoming: index.incomingByTable.get(tableId) ?? EMPTY,
    outgoing: index.outgoingByTable.get(tableId) ?? EMPTY,
  };
}

/** 관계가 소유한 자식 컬럼. 필드가 없으면 자식 컬럼 전부다(하위 호환, design.md §3). */
export function ownedColumnIds(relationship: Relationship): readonly string[] {
  return relationship.ownedChildColumnIds ?? relationship.childColumnIds;
}

function append(map: Map<string, string[]>, key: string, value: string): void {
  const list = map.get(key);
  if (list === undefined) map.set(key, [value]);
  else list.push(value);
}
