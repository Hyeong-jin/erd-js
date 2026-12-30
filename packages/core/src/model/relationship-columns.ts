// 관계 만들기 규칙 (REQ-CORE-013, design.md §6.1, P2 NULL 규칙, SPEC-REL-001 REQ-REL-001 통합 판정).
// erd 파서가 자식 컬럼을 생략한 `rel` 줄에 적용하고(REQ-CORE-009, NC-03), M5 일관성 엔진의 "관계 만들기"가 같은 규칙을 쓴다.
import { sameColumnType } from './data-types.js';
import type { Column, ParentCardinality, Relationship } from './types.js';

/** 부모 끝이 여럿인가(다대다 관계). FK로 나타낼 수 없어 컬럼 쌍이 없다 */
export const isManyEnd = (end: ParentCardinality): boolean =>
  end === 'zeroOrMany' || end === 'oneOrMany';

/** 관계와 잇지 못한 FK 표시를 담는 `Column.extra` 키(Mermaid 글의 `FK`). 값은 true */
export const FOREIGN_KEY_MARK = 'erd-js:fk';

/** 관계와 상관없이 FK로 표시한 컬럼인가 */
export const isMarkedForeignKey = (column: Column): boolean =>
  column.extra?.[FOREIGN_KEY_MARK] === true;

/**
 * 통합 판정에 쓰는 관계 문맥(SPEC-REL-001 design.md §2.3). 세 호출자가 같은 모양으로 만든다:
 * 관계 만들기 명령 = 지금 모델의 모든 관계, PK 추가 연쇄 = 지금 모델의 모든 관계(연쇄 중인 관계 자신 포함),
 * `.erd` 생략 줄 = 파일에서 앞선 줄로 이미 이은 관계
 */
export interface RelationshipContext {
  /** 뿌리 키 계산과 "어느 관계가 그 컬럼을 자식 컬럼으로 쓰는가" 판정의 대상. 배열 순서 = 모델 순서 */
  readonly relationships: readonly Relationship[];
  /** 부모 테이블 ID(부모 컬럼의 뿌리 키 계산) */
  readonly parentTableId: string;
  /** 규칙을 적용하는 관계가 이미 쓰는 자식 컬럼 ID(규칙 0, PK 추가 연쇄). 새 관계면 비어 있다 */
  readonly ownChildColumnIds?: readonly string[];
}

export interface CreateRelationshipInput {
  /** 부모 쪽 컬럼(보통 부모 PK). 순서대로 자식 컬럼을 고른다 */
  parentColumns: readonly Column[];
  /** 자식 테이블. `columns`를 이 함수가 바꾼다(새 컬럼 추가, 연결 컬럼의 키·NULL 갱신) */
  child: { id: string; columns: Column[] };
  /** 자기 참조이면 롤네임 `parent_<PK 이름>`을 쓴다 */
  selfReference: boolean;
  /**
   * 부모 테이블 물리명. 있으면 자기 참조가 아닌 관계의 새 FK 이름(과 같은 이름 연결 후보)이
   * `<부모 테이블 물리명>_<부모 컬럼 물리명>`이다(REQ-CORE-013, 사용자 결정 2026-11-18). 단 부모가 다른 테이블에서 받은 키
   * (문맥의 어느 관계가 자식 컬럼으로 쓰는 부모 컬럼)와 이미 `<부모 테이블 물리명>_`로 시작하는 부모 컬럼(대소문자 무시)은 이름 그대로 넘긴다.
   * 없으면 부모 컬럼 물리명을 그대로 쓴다(공개 함수의 하위 호환). 판정은 automaticChildName 하나다
   */
  parentTableName?: string;
  /**
   * 부모 테이블 논리명. 있으면 새 FK의 논리명이 `<부모 테이블 논리명> <부모 컬럼 논리명>`이다(사용자 결정 2026-12-30).
   * 없으면 부모 컬럼 논리명을 그대로 쓴다. 판정은 automaticChildLogicalName 하나다
   */
  parentTableLogicalName?: string | undefined;
  identifying: boolean;
  parentCardinality: ParentCardinality;
  /**
   * 통합 판정 문맥(SPEC-REL-001 REQ-REL-001). 없으면 어느 관계도 자식 컬럼으로 쓰지 않는 것으로 보고
   * 같은 이름·타입 컬럼에 연결한다(이 SPEC 이전 동작, 공개 함수의 하위 호환)
   */
  context?: RelationshipContext;
  /**
   * 부모 컬럼마다 자식 컬럼 선택(SPEC-REL-001 REQ-REL-005). 문자열은 그 컬럼 연결, `null`은 늘 새 소유 컬럼이다.
   * 없으면 규칙 전체를 적용한다. 호출자가 사전 검사(precheckChildColumns)를 먼저 통과시켜야 한다
   */
  choices?: readonly (string | null)[];
}

export interface CreateRelationshipResult {
  /** 부모 컬럼 순서에 맞춘 자식 컬럼 ID */
  childColumnIds: string[];
  /** 이 관계가 새로 만든(소유한) 자식 컬럼 ID. 연결한 기존 컬럼은 들어가지 않는다 */
  ownedChildColumnIds: string[];
}

// @MX:ANCHOR: [AUTO] 관계 만들기 규칙 — erd 파서(자식 컬럼 생략 rel 줄), 관계 만들기 명령, PK 추가 연쇄(cascade.ts applyRuleToChild)가 함께 부른다.
// @MX:REASON: REQ-CORE-013 연결/소유 판정과 SPEC-REL-001 REQ-REL-001 통합 판정(규칙 0, 뿌리 키)의 유일한 구현이다. 세 지점이 같은 문맥 모양으로
// 부르므로 판정을 바꾸면 불러오기 결과, 관계 만들기 결과, PK 추가 연쇄 결과가 함께 바뀐다. 규칙 0을 빼면 PK 추가 연쇄가 한 관계에 같은 자식 컬럼을
// 두 번 잇고, 규칙 0만 있고 연쇄 종료 규칙(cascade.ts propagateKeyAdded)이 없으면 불러온 식별 고리에서 연쇄가 끝나지 않는다.
// @MX:NOTE: [AUTO] 이름 — 자기 참조가 아니면 부모 고유의 키 컬럼은 `<부모 테이블 물리명>_<부모 컬럼 물리명>`, 부모가 다른 테이블에서 받은 키
// (문맥의 어느 관계가 자식 컬럼으로 쓰는 부모 컬럼)는 이름 그대로(단계마다 접두사가 붙지 않아 다이아몬드가 뿌리 키로 통합된다).
// 부모 컬럼이 이미 `<부모 테이블 물리명>_`로 시작하면(대소문자 무시) 그대로(`member.member_id` → `member_id`, 사용자 결정 2026-11-18).
// parentTableName이 없으면 부모 컬럼 물리명. 자기 참조는 `parent_<컬럼>`. 이름 판정은 automaticChildName 하나다.
// 비식별 관계는 자식 PK 컬럼에 잇지 않는다(사전 검사 precheckChildColumns의 childKey 거부와 같은 판정, 사용자 결정 2026-11-18).
// @MX:NOTE: [AUTO] 규칙 — 부모 컬럼마다 자식에 같은 이름·같은 타입(공용 판정 sameColumnType: 해석된 논리 타입·유효 인자·모든 DB 재정의, SPEC-DB-001 REQ-DB-012) 컬럼이 있으면 연결(소유 아님),
// 없으면 새로 만들고 소유로 기록한다. 같은 이름이 다른 타입으로 있으면 비어 있는 가장 작은 `<이름>_N`(N≥2)으로 만든다.
// 통합 판정(SPEC-REL-001 design.md §2.2): (0) 규칙을 적용하는 관계가 이미 쓰는 자식 컬럼(문맥의 ownChildColumnIds, 같은 적용에서 앞서 고른
// 컬럼)은 잇지 않는다. (1a) 같은 부모 테이블의 다른 관계가 자식 컬럼으로 쓰는 컬럼은 잇지 않는다(같은 부모를 두 번 참조하면
// 관계마다 따로 FK, 사용자 결정 2026-11-18). (2) 문맥의 어느 관계도 자식 컬럼으로 쓰지 않는 컬럼은 잇는다. (3) 어느 관계가 자식 컬럼으로 쓰면 후보와 부모 컬럼의
// 뿌리 키(rootKeyColumn)가 같을 때만 잇는다. 그 밖은 `<이름>_N` 새 소유 컬럼이다.
// 새 컬럼: 식별이면 PK(기존 PK 컬럼들 바로 뒤에 넣음), 식별·필수(parentCardinality one)면 NOT NULL, 선택이면 NULL 허용.
// 연결 컬럼: NULL 여부를 지킨다(SPEC-REL-001 결정 D3, REQ-REL-002). 식별이면 PK로 바꾸고, PK이므로 NOT NULL로 바꾼다.
// 관계의 NULL 규칙과 어긋나는 연결 컬럼은 불러오기 검사의 FK_LINKED_NULL_MISMATCH 경고로 알린다.
export function applyCreateRelationshipRule(
  input: CreateRelationshipInput,
): CreateRelationshipResult {
  const { child, identifying, context } = input;
  const notNull = identifying || input.parentCardinality === 'one';
  const takenNames = new Set(child.columns.map((c) => c.physicalName));
  const takenIds = new Set(child.columns.map((c) => c.id));
  const used = new Set<Column>();
  const own = new Set(context?.ownChildColumnIds ?? []);
  const childColumnIds: string[] = [];
  const owned: string[] = [];

  input.parentColumns.forEach((parentColumn, i) => {
    const base = automaticChildName(
      parentColumn,
      input.selfReference,
      input.parentTableName,
      context,
    );
    // 자식 컬럼 선택(REQ-REL-005): 문자열은 그 컬럼을 연결, null은 같은 이름·타입 컬럼이 있어도 새 컬럼
    const choice = input.choices?.[i];
    // 규칙 0: 같은 적용에서 앞서 고른 컬럼과 이 관계가 이미 쓰는 컬럼은 후보가 아니다.
    // 비식별 관계는 자식 PK 컬럼을 후보로 보지 않는다(FK가 PK가 아니므로 PK 컬럼에 이으면 FK 컬럼이 사라진다)
    const existing =
      choice === undefined
        ? child.columns.find(
            (c) =>
              c.physicalName === base &&
              !used.has(c) &&
              !own.has(c.id) &&
              (identifying || !c.primaryKey),
          )
        : child.columns.find((c) => c.id === choice);
    if (
      existing !== undefined &&
      (choice !== undefined ||
        (sameColumnType(existing, parentColumn) &&
          !usedBySameParent(context, child.id, existing.id) &&
          sameRoot(context, child.id, existing.id, parentColumn.id)))
    ) {
      used.add(existing);
      if (identifying) {
        existing.primaryKey = true;
        existing.nullable = false;
      }
      childColumnIds.push(existing.id);
      return;
    }

    const name = freeName(base, takenNames);
    const logicalName = automaticChildLogicalName(
      parentColumn,
      input.selfReference,
      input.parentTableLogicalName,
      context,
    );
    const column: Column = {
      id: freeId(`${child.id}.${name}`, takenIds),
      ...(logicalName === undefined ? {} : { logicalName }),
      physicalName: name,
      dataType: parentColumn.dataType,
      ...(parentColumn.length === undefined ? {} : { length: parentColumn.length }),
      ...(parentColumn.precision === undefined ? {} : { precision: parentColumn.precision }),
      ...(parentColumn.scale === undefined ? {} : { scale: parentColumn.scale }),
      // 재정의는 복사본을 넣어 부모와 자식이 같은 객체를 함께 갖지 않게 한다(SPEC-DB-001 REQ-DB-013)
      ...(parentColumn.physicalTypes === undefined
        ? {}
        : { physicalTypes: { ...parentColumn.physicalTypes } }),
      nullable: !notNull,
      primaryKey: identifying,
      ...(parentColumn.comment === undefined ? {} : { comment: parentColumn.comment }),
    };
    takenNames.add(name);
    takenIds.add(column.id);
    used.add(column);
    child.columns.splice(identifying ? keyEnd(child.columns) : child.columns.length, 0, column);
    childColumnIds.push(column.id);
    owned.push(column.id);
  });
  return { childColumnIds, ownedChildColumnIds: owned };
}

/** 자식 컬럼 선택의 거부 이유. 종류는 design.md §4.1 목록 순서다 */
export interface ChildColumnRejection {
  readonly kind: 'count' | 'missing' | 'repeat' | 'type' | 'self' | 'childKey';
  readonly message: string;
}

export interface ChildColumnPrecheck {
  readonly parentColumns: readonly Column[];
  readonly child: { readonly id: string; readonly columns: readonly Column[] };
  readonly choices: readonly (string | null)[];
  readonly selfReference: boolean;
  readonly identifying: boolean;
}

// @MX:ANCHOR: [AUTO] 자식 컬럼 선택 사전 검사 — 관계 만들기 명령(childColumnIds), M2 캔버스 놓기 전 판정, M3 재연결·대응 변경 명령이 같은 함수를 쓴다.
// @MX:REASON: REQ-REL-005 거부 조건의 유일한 구현이다(design.md §4.1). 명령과 캔버스가 다르게 판정하면 놓을 수 있다고 보인 곳에서 명령이 거부된다.
// 여러 조건에 함께 걸리면 목록 순서(개수 → 없는 컬럼 → 중복 → 타입 → 자기 참조의 자기 자신 → 비식별의 자식 PK)로 처음 걸린 조건 하나를 낸다.
/** 자식 컬럼 선택을 검사한다. 문제가 없으면 null */
export function precheckChildColumns(input: ChildColumnPrecheck): ChildColumnRejection | null {
  const { parentColumns, child, choices } = input;
  if (choices.length !== parentColumns.length) {
    return {
      kind: 'count',
      message: `Expected ${parentColumns.length} child column choices (one per parent column), got ${choices.length}`,
    };
  }
  const byId = new Map(child.columns.map((c) => [c.id, c]));
  const picked = choices
    .map((id, i) => ({ id, parent: parentColumns[i] as Column }))
    .filter((p): p is { id: string; parent: Column } => p.id !== null);
  const missing = picked.find((p) => byId.has(p.id) === false);
  if (missing !== undefined) {
    return {
      kind: 'missing',
      message: `Column "${missing.id}" is not a column of table "${child.id}"`,
    };
  }
  const seen = new Set<string>();
  const repeated = picked.find((p) => (seen.has(p.id) ? true : (seen.add(p.id), false)));
  if (repeated !== undefined) {
    return { kind: 'repeat', message: `Column "${repeated.id}" is chosen more than once` };
  }
  const mistyped = picked.find((p) => sameColumnType(byId.get(p.id) as Column, p.parent) === false);
  if (mistyped !== undefined) {
    return {
      kind: 'type',
      message: `Column "${mistyped.id}" differs in type from parent column "${mistyped.parent.id}"`,
    };
  }
  const itself = input.selfReference ? picked.find((p) => p.id === p.parent.id) : undefined;
  if (itself !== undefined) {
    return {
      kind: 'self',
      message: `A self-relationship cannot map column "${itself.id}" to itself`,
    };
  }
  const key = input.identifying
    ? undefined
    : picked.find((p) => (byId.get(p.id) as Column).primaryKey);
  if (key !== undefined) {
    return {
      kind: 'childKey',
      message: `A non-identifying relationship cannot use primary key column "${key.id}" of the child`,
    };
  }
  return null;
}

// @MX:ANCHOR: [AUTO] 자동 FK 이름 — 관계 만들기 규칙(이 파일)과 부모 이름 변경의 FK 이름 따라가기(cascade.ts propagateNames)가 함께 쓴다.
// @MX:REASON: REQ-CORE-013(새 이름)과 REQ-CORE-017(따라가기)이 같은 판정을 봐야 한다. 따라가기는 옛 이름으로 이 함수를 불러 "사용자가 바꾸지 않은
// 이름"을 가리므로, 만들기와 다른 판정을 쓰면 규칙으로 만든 이름도 사용자가 바꾼 것으로 보여 따라가지 않는다.
/**
 * 부모 컬럼 하나의 자동 FK 이름(`_N`을 붙이기 전). 자기 참조는 `parent_<컬럼>`, 부모가 다른 테이블에서 받은 키와
 * `parentTableName`이 없을 때는 컬럼 이름 그대로, 그 밖은 `<부모 테이블>_<컬럼>`이다. 단 컬럼 이름이 이미 `<부모 테이블>_`로
 * 시작하면(대소문자 무시) 그대로 쓴다(사용자 결정 2026-11-18, `member.member_id` → `member_id`)
 */
export function automaticChildName(
  parentColumn: Pick<Column, 'id' | 'physicalName'>,
  selfReference: boolean,
  parentTableName: string | undefined,
  context: RelationshipContext | undefined,
): string {
  const name = parentColumn.physicalName;
  if (selfReference) return `parent_${name}`;
  if (parentTableName === undefined || migratedKey(context, parentColumn.id)) return name;
  const prefix = `${parentTableName}_`;
  return name.toLowerCase().startsWith(prefix.toLowerCase()) ? name : prefix + name;
}

/**
 * 부모 컬럼 하나의 자동 FK 논리명: `<부모 테이블 논리명> <부모 컬럼 논리명>`(사용자 결정 2026-12-30, 회원.번호 → 회원 번호).
 * 부모 테이블에 논리명이 없거나, 자기 참조거나, 부모가 다른 테이블에서 받은 키거나, 컬럼 논리명이 이미 부모 테이블 논리명으로
 * 시작하면(대소문자 무시) 그대로 쓴다. 만들기와 따라가기가 함께 쓰는 이유는 automaticChildName과 같다
 */
export function automaticChildLogicalName(
  parentColumn: { readonly id: string; readonly logicalName?: string | undefined },
  selfReference: boolean,
  parentTableLogicalName: string | undefined,
  context: RelationshipContext | undefined,
): string | undefined {
  const name = parentColumn.logicalName;
  if (!name || !parentTableLogicalName || selfReference || migratedKey(context, parentColumn.id))
    return name;
  return name.toLowerCase().startsWith(parentTableLogicalName.toLowerCase())
    ? name
    : `${parentTableLogicalName} ${name}`;
}

/** 비어 있는 이름: `base`가 비었으면 그대로, 아니면 비어 있는 가장 작은 `<base>_N`(N≥2) */
export function freeName(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base}_${n}`;
    if (!taken.has(candidate)) return candidate;
  }
}

function freeId(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base}#${n}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/** 마지막 PK 컬럼 바로 뒤 위치(PK가 없으면 맨 앞) */
function keyEnd(columns: readonly Column[]): number {
  let end = 0;
  columns.forEach((c, i) => {
    if (c.primaryKey) end = i + 1;
  });
  return end;
}

// ── 뿌리 키 (SPEC-REL-001 design.md §2.1) ─────────────────────────────

/** (테이블 ID, 컬럼 ID) 한 쌍 */
export interface ColumnRef {
  readonly tableId: string;
  readonly columnId: string;
}

/** 부모가 다른 테이블에서 받은 키인가: 문맥의 어느 관계가 그 부모 컬럼을 자식 컬럼으로 쓴다(이름을 그대로 넘긴다). 문맥이 없으면 거짓 */
function migratedKey(context: RelationshipContext | undefined, parentColumnId: string): boolean {
  if (context === undefined) return false;
  return context.relationships.some(
    (r) => r.childTableId === context.parentTableId && r.childColumnIds.includes(parentColumnId),
  );
}

/**
 * 같은 부모 판정(사용자 결정 2026-11-18): 문맥에서 같은 부모 테이블의 관계가 후보를 자식 컬럼으로 쓰면 참(잇지 않음).
 * 같은 부모를 두 번 이상 참조하는 자식(구매자·판매자처럼)이 관계마다 따로 FK 컬럼을 갖게 한다. 문맥이 없으면 거짓
 */
function usedBySameParent(
  context: RelationshipContext | undefined,
  childTableId: string,
  candidateId: string,
): boolean {
  if (context === undefined) return false;
  return context.relationships.some(
    (r) =>
      r.parentTableId === context.parentTableId &&
      r.childTableId === childTableId &&
      r.childColumnIds.includes(candidateId),
  );
}

/**
 * 규칙 2·3 판정: 문맥의 어느 관계도 후보를 자식 컬럼으로 쓰지 않으면 참(연결), 쓰면 후보와 부모 컬럼의 뿌리 키가 같을 때만 참.
 * 문맥이 없으면 참(이 SPEC 이전 동작)
 */
function sameRoot(
  context: RelationshipContext | undefined,
  childTableId: string,
  candidateId: string,
  parentColumnId: string,
): boolean {
  if (context === undefined) return true;
  const rels = context.relationships;
  const usedAsChild = rels.some(
    (r) => r.childTableId === childTableId && r.childColumnIds.includes(candidateId),
  );
  if (!usedAsChild) return true;
  const a = rootKeyColumn(rels, { tableId: childTableId, columnId: candidateId });
  const b = rootKeyColumn(rels, { tableId: context.parentTableId, columnId: parentColumnId });
  return a.tableId === b.tableId && a.columnId === b.columnId;
}

// @MX:NOTE: [AUTO] 뿌리 키(정의 하나, spec.md §2 용어표) — 컬럼을 자식 컬럼으로 쓰는 관계 가운데 배열 순서로 첫 관계의 대응 부모 컬럼으로
// 옮겨 가기를 더 옮길 수 없을 때까지 되풀이한다. 식별 여부는 보지 않는다(FK는 비식별이어도 부모 값을 담는다). 이미 방문한 컬럼에 닿으면
// (불러온 데이터의 참조 고리) 고리 위 컬럼 가운데 (테이블 ID, 컬럼 ID)가 코드 포인트 순으로 가장 작은 컬럼이 뿌리라 시작 컬럼과 무관하다.
// 쌍이 모자란 관계(REL_COLUMN_COUNT)는 그 컬럼에 대해 건너뛴다. 단계마다 관계 배열을 훑으므로 비용은 (깊이 × 관계 수)다.
/** 컬럼의 뿌리 키 컬럼. 관계 목록은 모델 순서여야 한다 */
export function rootKeyColumn(relationships: readonly Relationship[], start: ColumnRef): ColumnRef {
  const path: ColumnRef[] = [];
  const seen = new Map<string, number>();
  let current = start;
  for (;;) {
    const key = `${current.tableId}\u0000${current.columnId}`;
    const at = seen.get(key);
    if (at !== undefined) return smallest(path.slice(at));
    seen.set(key, path.length);
    path.push(current);
    const next = firstParentOf(relationships, current);
    if (next === null) return current;
    current = next;
  }
}

function firstParentOf(relationships: readonly Relationship[], ref: ColumnRef): ColumnRef | null {
  for (const rel of relationships) {
    if (rel.childTableId !== ref.tableId) continue;
    const i = rel.childColumnIds.indexOf(ref.columnId);
    const parentColumnId = i < 0 ? undefined : rel.parentColumnIds[i];
    if (parentColumnId !== undefined)
      return { tableId: rel.parentTableId, columnId: parentColumnId };
  }
  return null;
}

function smallest(refs: readonly ColumnRef[]): ColumnRef {
  return refs.reduce((min, ref) => {
    const order =
      compareCodePoints(ref.tableId, min.tableId) || compareCodePoints(ref.columnId, min.columnId);
    return order < 0 ? ref : min;
  });
}

/** 코드 포인트 순 비교(UTF-16 단위 비교와 달리 보조 평면 글자도 코드 포인트 값으로 비교한다) */
function compareCodePoints(a: string, b: string): number {
  const x = [...a];
  const y = [...b];
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const d =
      ((x[i] as string).codePointAt(0) as number) - ((y[i] as string).codePointAt(0) as number);
    if (d !== 0) return d;
  }
  return x.length - y.length;
}
