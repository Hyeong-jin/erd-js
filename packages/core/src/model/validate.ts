// 불러오기 검사 (REQ-CORE-020, design.md §7). 스키마를 바꾸지 않고 문제 목록만 만든다.
// 형식과 무관하다: JSON·erd 불러오기(load.ts)와 M6 YAML 경로가 모두 이 함수 하나를 부른다.
// 같은 ID가 여럿이면 앞의 요소를 조회 대상으로 삼는다(저장소의 ID 조회와 같은 규칙, ops.ts IdPositions).
import {
  actionSupported,
  NAME_LIMITS,
  nameLength,
  normalizeAction,
  TABLE_SCOPED_NAMES,
} from '../dialects/index.js';
import { isDatabaseId, sameColumnType } from './data-types.js';
import { ownedColumnIds } from './derived-index.js';
import { stronglyConnectedComponents } from './graph.js';
import { nullableByRule, requiresNotNull } from './nullability.js';
import type { Column, Relationship, Schema, Table } from './types.js';

export type LoadFindingCode =
  | 'REL_MISSING_REF'
  | 'FK_TYPE_MISMATCH'
  | 'FK_NULL_RULE'
  | 'IDENTIFYING_CYCLE'
  | 'DUPLICATE_NAME'
  | 'OWNED_NOT_CHILD'
  | 'GROUP_MISSING_REF'
  | 'AREA_MISSING_REF'
  | 'INDEX_MISSING_REF'
  | 'DUPLICATE_TABLE_ID'
  | 'REL_ID_DUPLICATE'
  | 'REL_COLUMN_COUNT'
  // SPEC-REL-001 REQ-REL-003 경고(불러오기를 막지 않음, design.md §5)
  | 'REL_DUPLICATE'
  | 'REL_SET_NULL_NOT_NULL'
  | 'REL_CONSTRAINT_DUPLICATE'
  | 'REL_CONSTRAINT_LENGTH'
  | 'REL_ACTION_UNSUPPORTED'
  | 'REL_ROUTE_INVALID'
  | 'FK_LINKED_NULL_MISMATCH';

/** 무효: 스키마를 유효하지 않게 만드는 항목(spec.md §2). 경고: 그 밖의 항목 */
export type LoadFindingSeverity = 'invalid' | 'warning';

export type LoadFindingElement = 'table' | 'column' | 'relationship' | 'index' | 'subjectArea';

export interface LoadFinding {
  readonly code: LoadFindingCode;
  readonly severity: LoadFindingSeverity;
  /** 문제 요소의 종류 */
  readonly elementKind: LoadFindingElement;
  /** 문제 요소의 ID */
  readonly elementId: string;
  /** 컬럼·인덱스 항목이면 소속 테이블 ID */
  readonly tableId?: string;
  /**
   * 함께 관련된 ID. 고리의 테이블 목록, 같은 이름의 요소 목록, 없는 참조 ID 목록 등(항목마다 다름).
   */
  readonly relatedIds: readonly string[];
  readonly message: string;
}

/** 테이블 ID → 첫 테이블, 그 테이블의 컬럼 ID → 컬럼 */
interface Lookup {
  tables: Map<string, Table>;
  columns: Map<Table, Map<string, Column>>;
}

function lookup(schema: Schema): Lookup {
  const tables = new Map<string, Table>();
  const columns = new Map<Table, Map<string, Column>>();
  for (const table of schema.tables) {
    if (!tables.has(table.id)) tables.set(table.id, table);
    const byId = new Map<string, Column>();
    for (const column of table.columns) if (!byId.has(column.id)) byId.set(column.id, column);
    columns.set(table, byId);
  }
  return { tables, columns };
}

function columnOf(l: Lookup, tableId: string, columnId: string): Column | undefined {
  const table = l.tables.get(tableId);
  return table === undefined ? undefined : l.columns.get(table)?.get(columnId);
}

/** 관계의 끝점·컬럼 중 없는 것. 없으면 빈 목록 */
function missingRefs(l: Lookup, rel: Relationship): string[] {
  const missing: string[] = [];
  for (const [tableId, columnIds] of [
    [rel.parentTableId, rel.parentColumnIds],
    [rel.childTableId, rel.childColumnIds],
  ] as const) {
    if (!l.tables.has(tableId)) {
      missing.push(tableId);
      continue;
    }
    for (const id of columnIds) if (columnOf(l, tableId, id) === undefined) missing.push(id);
  }
  return missing;
}

// @MX:ANCHOR: [AUTO] 불러오기 검사 — JSON·erd 불러오기(load.ts), M6 YAML 불러오기, 호스트의 직접 검사가 모두 이 함수를 부른다.
// @MX:REASON: REQ-CORE-020 열 종류와 무효/경고 분류의 유일한 구현이다. 판정을 바꾸면 "유효한 스키마"(spec.md §2)의 경계와 erd 왕복 보장 범위가 함께 바뀐다.
// FK 타입 확인은 SPEC-DB-001 REQ-DB-012의 공용 판정 sameColumnType(해석된 논리 타입 + 인자 + 모든 DB 재정의)을 쓴다. 관계 만들기와 같은 판정이다.
// @MX:NOTE: [AUTO] 결과 순서는 design.md §7 표의 종류 순서, 같은 종류 안에서는 모델 배열 순서다(결정적).
// 표 뒤에 더한 두 종류(관계 ID 중복, 관계 컬럼 수 불일치 — E4)는 표의 열 종류 다음에 온다. 둘 다 명령 계층이 거부하는 상태라 무효다.
// 관계 참조 누락(REL_MISSING_REF)이 있는 관계는 타입·NULL 검사에서 빼고, NULL 규칙의 "다른 관계" 판단에도 쓰지 않는다.
export function validateSchema(schema: Schema): LoadFinding[] {
  const l = lookup(schema);
  const out: LoadFinding[] = [];
  const valid: Relationship[] = [];

  // 1. 관계 참조 누락 (무효)
  for (const rel of schema.relationships) {
    const missing = missingRefs(l, rel);
    if (missing.length === 0) valid.push(rel);
    else
      out.push({
        code: 'REL_MISSING_REF',
        severity: 'invalid',
        elementKind: 'relationship',
        elementId: rel.id,
        relatedIds: missing,
        message: `Relationship "${rel.id}" references missing ${missing.map((id) => `"${id}"`).join(', ')}`,
      });
  }

  // 2. FK 타입 불일치 (경고)
  for (const rel of valid) {
    const mismatched = rel.childColumnIds.filter((childId, i) => {
      const parentId = rel.parentColumnIds[i];
      const parent = parentId === undefined ? undefined : columnOf(l, rel.parentTableId, parentId);
      const child = columnOf(l, rel.childTableId, childId);
      return parent !== undefined && child !== undefined && !sameColumnType(parent, child);
    });
    if (mismatched.length > 0)
      out.push({
        code: 'FK_TYPE_MISMATCH',
        severity: 'warning',
        elementKind: 'relationship',
        elementId: rel.id,
        relatedIds: mismatched,
        message: `FK columns of relationship "${rel.id}" differ in type from the parent columns`,
      });
  }

  // 3. NULL 규칙 (경고) — 통합 컬럼 예외는 위반이 아니다(design.md §6.3). 소유 FK 컬럼만 판정한다(SPEC-REL-001 결정 D3,
  // 연결 컬럼의 어긋남은 FK_LINKED_NULL_MISMATCH)
  // 자식 테이블마다 묶어 둔다(관계마다 전체를 훑으면 관계 수의 제곱)
  const byChild = new Map<string, Relationship[]>();
  for (const rel of valid) {
    const list = byChild.get(rel.childTableId);
    if (list) list.push(rel);
    else byChild.set(rel.childTableId, [rel]);
  }
  for (const rel of valid) {
    const owned = new Set(ownedColumnIds(rel));
    const broken = rel.childColumnIds.filter((childId) => {
      if (!owned.has(childId)) return false;
      const child = columnOf(l, rel.childTableId, childId);
      return (
        child !== undefined &&
        child.nullable ===
          requiresNotNull(child, rel.childTableId, byChild.get(rel.childTableId) ?? [], null)
      );
    });
    if (broken.length > 0)
      out.push({
        code: 'FK_NULL_RULE',
        severity: 'warning',
        elementKind: 'relationship',
        elementId: rel.id,
        relatedIds: broken,
        message: `FK nullability of relationship "${rel.id}" does not match its identifying flag and parent cardinality`,
      });
  }

  // 4. 식별 고리 (경고)
  for (const cycle of identifyingCycles(schema, l, valid)) {
    out.push({
      code: 'IDENTIFYING_CYCLE',
      severity: 'warning',
      elementKind: 'table',
      elementId: cycle[0] as string,
      relatedIds: cycle,
      message: `Identifying relationships form a cycle through ${cycle.map((id) => `"${id}"`).join(', ')}`,
    });
  }

  // 5. 물리명 중복 — 테이블은 경고, 같은 테이블 안 컬럼은 무효
  for (const ids of duplicateGroups(schema.tables, (t) => t.physicalName)) {
    out.push({
      code: 'DUPLICATE_NAME',
      severity: 'warning',
      elementKind: 'table',
      elementId: ids[0] as string,
      relatedIds: ids,
      message: `Tables ${ids.map((id) => `"${id}"`).join(', ')} share a physical name`,
    });
  }
  for (const table of schema.tables) {
    for (const ids of duplicateGroups(table.columns, (c) => c.physicalName)) {
      out.push({
        code: 'DUPLICATE_NAME',
        severity: 'invalid',
        elementKind: 'column',
        elementId: ids[0] as string,
        tableId: table.id,
        relatedIds: ids,
        message: `Columns ${ids.map((id) => `"${id}"`).join(', ')} of table "${table.id}" share a physical name`,
      });
    }
  }

  // 6. 소유 컬럼 불일치 (무효)
  for (const rel of schema.relationships) {
    const childSet = new Set(rel.childColumnIds);
    const stray = (rel.ownedChildColumnIds ?? []).filter((id) => !childSet.has(id));
    if (stray.length > 0)
      out.push({
        code: 'OWNED_NOT_CHILD',
        severity: 'invalid',
        elementKind: 'relationship',
        elementId: rel.id,
        relatedIds: stray,
        message: `Relationship "${rel.id}" owns columns that are not its child columns`,
      });
  }

  // 7. 그룹 참조 누락 (무효)
  const groupIds = new Set(schema.groups.map((g) => g.id));
  for (const table of schema.tables) {
    if (table.groupId === undefined || groupIds.has(table.groupId)) continue;
    out.push({
      code: 'GROUP_MISSING_REF',
      severity: 'invalid',
      elementKind: 'table',
      elementId: table.id,
      relatedIds: [table.groupId],
      message: `Table "${table.id}" belongs to missing group "${table.groupId}"`,
    });
  }

  // 8. 주제 영역 참조 누락 (무효)
  for (const area of schema.subjectAreas) {
    const missing = area.tableIds.filter((id) => !l.tables.has(id));
    if (missing.length > 0)
      out.push({
        code: 'AREA_MISSING_REF',
        severity: 'invalid',
        elementKind: 'subjectArea',
        elementId: area.id,
        relatedIds: missing,
        message: `Subject area "${area.id}" lists missing tables ${missing.map((id) => `"${id}"`).join(', ')}`,
      });
    // 탭 자리 키는 영역 소속 안이어야 한다(SPEC-AREA-001 design.md §2.1). 새 코드를 만들지 않고 같은 참조 누락으로 알린다
    const outside = Object.keys(area.positions ?? {}).filter((id) => !area.tableIds.includes(id));
    if (outside.length > 0)
      out.push({
        code: 'AREA_MISSING_REF',
        severity: 'invalid',
        elementKind: 'subjectArea',
        elementId: area.id,
        relatedIds: outside,
        message: `Subject area "${area.id}" has positions for tables outside it ${outside.map((id) => `"${id}"`).join(', ')}`,
      });
  }

  // 9. 인덱스 컬럼 참조 이상 (무효) — 자기 테이블에 없는 컬럼
  for (const table of schema.tables) {
    const own = l.columns.get(table) as Map<string, Column>;
    for (const index of table.indexes ?? []) {
      const missing = index.columnIds.filter((id) => !own.has(id));
      if (missing.length > 0)
        out.push({
          code: 'INDEX_MISSING_REF',
          severity: 'invalid',
          elementKind: 'index',
          elementId: index.id,
          tableId: table.id,
          relatedIds: missing,
          message: `Index "${index.id}" of table "${table.id}" references columns outside the table`,
        });
    }
  }

  // 10. 테이블 ID 중복 (무효)
  for (const ids of duplicateGroups(schema.tables, (t) => t.id)) {
    const id = ids[0] as string;
    out.push({
      code: 'DUPLICATE_TABLE_ID',
      severity: 'invalid',
      elementKind: 'table',
      elementId: id,
      relatedIds: [id],
      message: `${ids.length} tables share the ID "${id}"`,
    });
  }

  // 11. 관계 ID 중복 (무효) — 명령 계층의 DUPLICATE_ID 거부와 같은 상태. 조회는 앞의 관계가 대상이다
  for (const ids of duplicateGroups(schema.relationships, (r) => r.id)) {
    const id = ids[0] as string;
    out.push({
      code: 'REL_ID_DUPLICATE',
      severity: 'invalid',
      elementKind: 'relationship',
      elementId: id,
      relatedIds: [id],
      message: `${ids.length} relationships share the ID "${id}"`,
    });
  }

  // 12. 관계 컬럼 수 불일치 (무효) — 부모·자식 컬럼은 위치로 짝을 짓는다(insertRelationship이 같은 조건으로 거부). 짝이 없는 쪽 ID를 담는다
  for (const rel of schema.relationships) {
    const parents = rel.parentColumnIds.length;
    const children = rel.childColumnIds.length;
    if (parents === children) continue;
    const longer = parents > children ? rel.parentColumnIds : rel.childColumnIds;
    out.push({
      code: 'REL_COLUMN_COUNT',
      severity: 'invalid',
      elementKind: 'relationship',
      elementId: rel.id,
      relatedIds: longer.slice(Math.min(parents, children)),
      message: `Relationship "${rel.id}" has ${parents} parent columns and ${children} child columns`,
    });
  }

  out.push(...relationshipWarnings(schema, l, valid));

  // 13. 연결 FK 컬럼의 NULL 어긋남 (경고, SPEC-REL-001 REQ-REL-003·결정 D3) — 관계가 소유하지 않은 PK 아닌 자식 컬럼의 NULL 여부가
  // 그 관계의 NULL 규칙(식별·필수 → NOT NULL, 선택 → NULL 허용)과 다름. 관계마다 한 건
  for (const rel of valid) {
    const owned = new Set(ownedColumnIds(rel));
    const mismatched = rel.childColumnIds.filter((childId) => {
      const child = columnOf(l, rel.childTableId, childId);
      return (
        child !== undefined &&
        !owned.has(childId) &&
        !child.primaryKey &&
        child.nullable !== nullableByRule(rel)
      );
    });
    if (mismatched.length > 0)
      out.push({
        code: 'FK_LINKED_NULL_MISMATCH',
        severity: 'warning',
        elementKind: 'relationship',
        elementId: rel.id,
        relatedIds: mismatched,
        message: `Linked FK columns of relationship "${rel.id}" differ in nullability from its identifying flag and parent cardinality`,
      });
  }
  return out;
}

// ── SPEC-REL-001 관계 경고 (REQ-REL-003, design.md §5) ───────────────────

const SIDES: ReadonlySet<string> = new Set(['left', 'right']);
const FOUR_SIDES: ReadonlySet<string> = new Set(['left', 'right', 'top', 'bottom']);

// @MX:NOTE: [AUTO] 관계 경고 여섯 종(SPEC-REL-001 REQ-REL-003) — 순서는 design.md §5 표 순서: REL_DUPLICATE(부모·자식 테이블과 쌍 목록이
// 순서까지 같은 묶음마다 한 건) → REL_SET_NULL_NOT_NULL(SET NULL + NOT NULL FK) → REL_CONSTRAINT_DUPLICATE(대소문자 무시, 범위는 대상 DB:
// postgresql·sqlite는 자식 테이블, 그 밖과 지정 안 함은 스키마 전체) → REL_CONSTRAINT_LENGTH(대상 DB 한도) → REL_ACTION_UNSUPPORTED(core
// dialects의 참조 동작 표 밖, 지정 안 함이면 표준 다섯 동작 밖, 관계마다 한 건) → REL_ROUTE_INVALID.
// 모두 경고이며 불러오기를 막지 않는다. 참조가 빠진 관계는 넣지 않는다. 대상이 다섯 DB 밖이면 지정 안 함으로 본다(REQ-DB-009).
function relationshipWarnings(
  schema: Schema,
  l: Lookup,
  valid: readonly Relationship[],
): LoadFinding[] {
  const out: LoadFinding[] = [];
  const target = isDatabaseId(schema.target) ? schema.target : null;

  // 컬럼 쌍 없는 관계는 이름만 다른 여러 관계가 같은 두 테이블을 이을 수 있다
  for (const ids of duplicateGroups(
    valid.filter((r) => r.parentColumnIds.length > 0),
    (r) => JSON.stringify([r.parentTableId, r.childTableId, r.parentColumnIds, r.childColumnIds]),
  )) {
    out.push({
      code: 'REL_DUPLICATE',
      severity: 'warning',
      elementKind: 'relationship',
      elementId: ids[0] as string,
      relatedIds: ids,
      message: `Relationships ${ids.map((id) => `"${id}"`).join(', ')} repeat the same tables and column pairs`,
    });
  }

  for (const rel of valid) {
    const setNull = [rel.onDelete, rel.onUpdate].some(
      (action) => action !== undefined && normalizeAction(action) === 'SET NULL',
    );
    if (!setNull) continue;
    const notNull = rel.childColumnIds.filter(
      (id) => columnOf(l, rel.childTableId, id)?.nullable === false,
    );
    if (notNull.length > 0)
      out.push({
        code: 'REL_SET_NULL_NOT_NULL',
        severity: 'warning',
        elementKind: 'relationship',
        elementId: rel.id,
        relatedIds: notNull,
        message: `Relationship "${rel.id}" uses SET NULL on NOT NULL FK columns`,
      });
  }

  const named = valid.filter((rel) => rel.constraintName !== undefined);
  const scoped = target !== null && TABLE_SCOPED_NAMES.includes(target);
  for (const ids of duplicateGroups(named, (rel) =>
    JSON.stringify([scoped ? rel.childTableId : '', (rel.constraintName as string).toLowerCase()]),
  )) {
    out.push({
      code: 'REL_CONSTRAINT_DUPLICATE',
      severity: 'warning',
      elementKind: 'relationship',
      elementId: ids[0] as string,
      relatedIds: ids,
      message: `Relationships ${ids.map((id) => `"${id}"`).join(', ')} share a constraint name`,
    });
  }

  const limit = target === null ? undefined : NAME_LIMITS[target];
  if (limit !== undefined) {
    for (const rel of named) {
      const name = rel.constraintName as string;
      const length = nameLength(name, limit.unit);
      if (length > limit.max)
        out.push({
          code: 'REL_CONSTRAINT_LENGTH',
          severity: 'warning',
          elementKind: 'relationship',
          elementId: rel.id,
          relatedIds: [],
          message: `Constraint name of relationship "${rel.id}" exceeds ${limit.max} ${limit.unit} for ${target}`,
        });
    }
  }

  for (const rel of valid) {
    const bad = (['onDelete', 'onUpdate'] as const).filter((key) => {
      const action = rel[key];
      return action !== undefined && !actionSupported(target, action);
    });
    if (bad.length > 0)
      out.push({
        code: 'REL_ACTION_UNSUPPORTED',
        severity: 'warning',
        elementKind: 'relationship',
        elementId: rel.id,
        relatedIds: [],
        message: `Relationship "${rel.id}" uses ${bad.join(', ')} outside the referential actions of ${target ?? 'standard SQL'}`,
      });
  }

  for (const rel of valid) {
    const route = rel.route;
    if (route === undefined) continue;
    const bad = [
      route.parentSide !== undefined && !SIDES.has(route.parentSide) ? 'parentSide' : null,
      route.childSide !== undefined && !SIDES.has(route.childSide) ? 'childSide' : null,
      ...(['laneOffset', 'childLaneOffset'] as const).map((key) => {
        const v = route[key];
        return v !== undefined && !(Number.isFinite(v) && v > 0) ? key : null;
      }),
      route.crossOffset !== undefined && !Number.isFinite(route.crossOffset) ? 'crossOffset' : null,
      ...(['parentSide', 'childSide'] as const).map((key) => {
        const v = route.sides?.[key];
        return v !== undefined && !FOUR_SIDES.has(v) ? `sides.${key}` : null;
      }),
    ].filter((key): key is string => key !== null);
    if (bad.length > 0)
      out.push({
        code: 'REL_ROUTE_INVALID',
        severity: 'warning',
        elementKind: 'relationship',
        elementId: rel.id,
        relatedIds: [],
        message: `Route pin of relationship "${rel.id}" has invalid ${bad.join(', ')}`,
      });
  }
  return out;
}

/** 같은 키를 가진 요소 묶음(둘 이상)의 ID 목록. 묶음 순서는 첫 등장 순서 */
function duplicateGroups<T extends { id: string }>(
  items: readonly T[],
  key: (item: T) => string,
): string[][] {
  const groups = new Map<string, string[]>();
  for (const item of items) {
    const k = key(item);
    const ids = groups.get(k);
    if (ids === undefined) groups.set(k, [item.id]);
    else ids.push(item.id);
  }
  return [...groups.values()].filter((ids) => ids.length > 1);
}

// @MX:NOTE: [AUTO] 식별 고리 = 식별 관계 그래프(부모 → 자식)의 강한 연결 요소 중 테이블이 둘 이상이거나 자기 고리가 있는 것.
// Tarjan 알고리즘을 명시적 스택으로 돌린다(graph.ts, PK 추가 연쇄의 고리 위 관계 판정과 같은 탐색).
// 고리 하나의 테이블 목록은 모델 배열 순서로 정렬한다.
function identifyingCycles(schema: Schema, l: Lookup, valid: readonly Relationship[]): string[][] {
  const order = new Map<string, number>();
  schema.tables.forEach((t, i) => {
    if (!order.has(t.id)) order.set(t.id, i);
  });
  const edges = new Map<string, string[]>();
  const selfLoops = new Set<string>();
  for (const rel of valid) {
    if (!rel.identifying || rel.parentColumnIds.length === 0) continue;
    if (!l.tables.has(rel.parentTableId) || !l.tables.has(rel.childTableId)) continue;
    if (rel.parentTableId === rel.childTableId) selfLoops.add(rel.parentTableId);
    const list = edges.get(rel.parentTableId);
    if (list === undefined) edges.set(rel.parentTableId, [rel.childTableId]);
    else list.push(rel.childTableId);
  }

  const cycles = stronglyConnectedComponents(order.keys(), edges)
    .filter((component) => component.length > 1 || selfLoops.has(component[0] as string))
    .map((component) =>
      component.sort((a, b) => (order.get(a) as number) - (order.get(b) as number)),
    );
  return cycles.sort(
    (a, b) => (order.get(a[0] as string) as number) - (order.get(b[0] as string) as number),
  );
}
