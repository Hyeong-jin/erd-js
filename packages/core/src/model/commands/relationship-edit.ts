// 관계 편집 명령 — 재연결·대응 변경·뒤집기 (SPEC-REL-001 REQ-REL-007·008·009·010, design.md §4.3~§4.6).
// 세 명령은 같은 관계 레코드의 끝점·쌍·소유 목록만 다시 쓴다(ID·배열 위치 그대로). 관계 삭제 연쇄(removeRelationshipCascade)를 부르지 않고,
// 편집한 관계가 더는 쓰지 않는 옛 소유 컬럼은 releaseOwnedColumns 하나로 정리한다(D-B1, 위험 B-8).
// 자식 컬럼 선택은 관계 만들기와 같은 사전 검사(precheckChildColumns)와 규칙(applyRuleToChild)을 쓴다.
import { isPlainObject } from '../../formats/object-codec.js';
import { sameColumnType } from '../data-types.js';
import { ownedColumnIds } from '../derived-index.js';
import { precheckChildColumns } from '../relationship-columns.js';
import type { Column, Relationship, Table } from '../types.js';
import {
  applyRuleToChild,
  KEY_ATTRIBUTES,
  propagateKeyAdded,
  propagateKeyAttributes,
  releaseOwnedColumns,
  setPairs,
} from './cascade.js';
import type { AppliedRule } from './cascade.js';
import { reject, sameValue } from './context.js';
import type { CommandContext } from './context.js';
import { assertIdentifyingAllowed, syncRelationshipNullability } from './guards.js';
import type { ElementRef } from './ops.js';

const NOTHING: AppliedRule = { childColumnIds: [], ownedChildColumnIds: [], becameKey: [] };

// ── 대응 변경 ─────────────────────────────────────────────────────────

/** remapRelationship (REQ-REL-008, design.md §4.4) */
export function remapRelationship(ctx: CommandContext, id: unknown, input: unknown): void {
  const rel = requireRelationship(ctx, id);
  if (!Array.isArray(input) || input.length === 0 || !input.every(isPlainObject)) {
    reject('INVALID_VALUE', 'pairs must be a non-empty array of { parentColumnId, childColumnId }');
  }
  const parent = requireTable(ctx, rel.parentTableId);
  const pairs = input as Record<string, unknown>[];
  const parentColumns = keyColumns(
    parent,
    pairs.map((p) => p['parentColumnId']),
  );
  const choices = choiceList(pairs.map((p) => p['childColumnId']));
  rewritePairs(ctx, rel, parent, parentColumns, choices as (string | null)[]);
}

/** 같은 자식 테이블 안에서 쌍을 다시 쓴다. 대응 변경과 같은 자식 테이블로의 재연결(컬럼 선택 있음)이 쓴다 */
function rewritePairs(
  ctx: CommandContext,
  rel: Relationship,
  parent: Table,
  parentColumns: readonly Column[],
  choices: readonly (string | null)[],
): void {
  const child = requireTable(ctx, rel.childTableId);
  precheck(rel, parent, parentColumns, child, choices);
  const ownedBefore = ownedColumnIds(rel);
  const applied = attach(ctx, rel, parent.id, parentColumns, child.id, choices, undefined);
  const chosen = applied.childColumnIds;
  // 그대로 고른 옛 소유 컬럼은 소유로 남는다. 나머지 고른 기존 컬럼은 연결이다
  const kept = ownedBefore.filter((columnId) => chosen.includes(columnId));
  setPairs(
    ctx,
    rel,
    parentColumns.map((c) => c.id),
    chosen,
    [...kept, ...applied.ownedChildColumnIds],
  );
  releaseOwnedColumns(
    ctx,
    child.id,
    ownedBefore.filter((columnId) => !chosen.includes(columnId)),
  );
  finish(ctx, rel.id, child.id, applied.becameKey);
}

/** 컬럼 쌍을 비운다(다대다로 바꾸기). 이 관계가 소유하던 FK 컬럼은 다른 관계가 쓰지 않으면 지운다 */
export function clearPairs(ctx: CommandContext, rel: Relationship): void {
  const owned = ownedColumnIds(rel);
  setPairs(ctx, rel, [], [], []);
  releaseOwnedColumns(ctx, rel.childTableId, owned);
}

// ── 재연결 ────────────────────────────────────────────────────────────

/** reconnectRelationship (REQ-REL-007, design.md §4.3) */
export function reconnectRelationship(
  ctx: CommandContext,
  id: unknown,
  end: unknown,
  tableId: unknown,
  columnIds: unknown,
): void {
  const rel = requireRelationship(ctx, id);
  if (end !== 'parent' && end !== 'child') {
    reject(
      'INVALID_VALUE',
      `Relationship end must be "parent" or "child", got ${JSON.stringify(end)}`,
    );
  }
  const target = requireTable(ctx, tableId);
  const choices = choiceList(columnIds);
  if (end === 'child') moveChildEnd(ctx, rel, target, choices);
  else moveParentEnd(ctx, rel, target, choices);
}

// @MX:NOTE: [AUTO] 자식 끝 이동(design.md §4.3) — 식별 관계는 고리·자기 참조와 "소유 FK가 다른 관계의 부모 컬럼(손자가 있음)"이면 거부한다.
// 새 자식에 규칙 또는 컬럼 선택으로 쌍을 만들고, 옛 자식의 소유 컬럼은 모두 정리 대상이다(다른 관계가 쓰면 남음).
function moveChildEnd(
  ctx: CommandContext,
  rel: Relationship,
  target: Table,
  choices: (string | null)[] | undefined,
): void {
  const parent = requireTable(ctx, rel.parentTableId);
  const parentColumns = keyColumns(parent, rel.parentColumnIds);
  if (target.id === rel.childTableId) {
    // 같은 자식 테이블: 컬럼 선택이 있으면 대응 변경과 같다. 없으면 바뀌는 것이 없다
    if (choices !== undefined) rewritePairs(ctx, rel, parent, parentColumns, choices);
    return;
  }
  if (rel.identifying && parentColumns.length > 0) {
    assertIdentifyingAllowed(ctx, parent.id, target.id, rel);
    const owned = ownedColumnIds(rel);
    const user = ctx.schema.relationships.find(
      (r) =>
        r.id !== rel.id &&
        r.parentTableId === rel.childTableId &&
        owned.some((columnId) => r.parentColumnIds.includes(columnId)),
    );
    if (user !== undefined) {
      reject(
        'IN_USE',
        `Identifying relationship "${rel.id}" owns an FK column that is a parent column of relationship "${user.id}"`,
      );
    }
  }
  if (choices !== undefined) precheck(rel, parent, parentColumns, target, choices);
  const ownedBefore = ownedColumnIds(rel);
  const applied = attach(ctx, rel, parent.id, parentColumns, target.id, choices, undefined);
  ctx.set(refOf(rel), 'childTableId', target.id);
  setPairs(
    ctx,
    rel,
    parentColumns.map((c) => c.id),
    applied.childColumnIds,
    applied.ownedChildColumnIds,
  );
  releaseOwnedColumns(ctx, rel.childTableId, ownedBefore);
  finish(ctx, rel.id, target.id, applied.becameKey);
}

// @MX:NOTE: [AUTO] 부모 끝 이동(design.md §4.3) — 쌍 i마다 소유 자식 컬럼은 ID·이름을 지키고 타입 속성만 새 부모 컬럼에서 복사한 뒤 타입 연쇄를
// 돌린다. 연결 자식 컬럼은 타입이 같으면 그대로, 다르면 연결만 끊고(컬럼은 손대지 않음) 규칙으로 새 컬럼을 만든다. 새 키가 길면 남는 부모 컬럼마다
// 규칙, 짧으면 남는 뒤쪽 소유 컬럼을 정리한다. 식별 관계에서 새로 PK가 된 컬럼은 PK 추가 연쇄로 손자에 덧붙인다(삭제 없음).
function moveParentEnd(
  ctx: CommandContext,
  rel: Relationship,
  target: Table,
  columnIds: (string | null)[] | undefined,
): void {
  if (target.id === rel.parentTableId && columnIds === undefined) return;
  // 컬럼 쌍 없는 관계는 끝 테이블만 바꾼다
  const bare = rel.parentColumnIds.length === 0 && columnIds === undefined;
  const newKey = bare
    ? []
    : columnIds === undefined
      ? target.columns.filter((c) => c.primaryKey)
      : keyColumns(target, columnIds);
  if (!bare && newKey.length === 0) {
    reject('INVALID_VALUE', `Table "${target.id}" has no primary key to reference`);
  }
  if (rel.identifying && !bare) assertIdentifyingAllowed(ctx, target.id, rel.childTableId, rel);
  const child = requireTable(ctx, rel.childTableId);
  const owned = new Set(ownedColumnIds(rel));
  const typeChanged: string[] = [];
  // 쌍마다 남길 자식 컬럼. null은 규칙으로 새로 고를 자리
  const keep = newKey.map((parentColumn, i): string | null => {
    const columnId = rel.childColumnIds[i];
    const column = child.columns.find((c) => c.id === columnId);
    if (columnId === undefined || column === undefined) return null;
    if (!owned.has(columnId)) return sameColumnType(column, parentColumn) ? columnId : null;
    const ref: ElementRef = { kind: 'column', tableId: child.id, id: columnId };
    for (const field of KEY_ATTRIBUTES) {
      const value = parentColumn[field];
      ctx.set(ref, field, typeof value === 'object' ? { ...value } : value);
    }
    if (KEY_ATTRIBUTES.some((field) => !sameValue(column[field], parentColumn[field]))) {
      typeChanged.push(columnId);
    }
    return columnId;
  });
  const kept = keep.filter((columnId): columnId is string => columnId !== null);
  const missing = newKey.filter((_, i) => keep[i] === null);
  const applied =
    missing.length === 0
      ? NOTHING
      : attach(ctx, rel, target.id, missing, child.id, undefined, kept);
  let next = 0;
  const childColumnIds = keep.map(
    (columnId) => columnId ?? (applied.childColumnIds[next++] as string),
  );
  ctx.set(refOf(rel), 'parentTableId', target.id);
  setPairs(
    ctx,
    rel,
    newKey.map((c) => c.id),
    childColumnIds,
    [...kept.filter((columnId) => owned.has(columnId)), ...applied.ownedChildColumnIds],
  );
  releaseOwnedColumns(
    ctx,
    child.id,
    [...owned].filter((columnId) => !childColumnIds.includes(columnId)),
  );
  for (const columnId of typeChanged) propagateKeyAttributes(ctx, child.id, columnId);
  finish(ctx, rel.id, child.id, applied.becameKey);
}

// ── 뒤집기 ────────────────────────────────────────────────────────────

// @MX:NOTE: [AUTO] 뒤집기(design.md §4.5, 결정 D4) — 거부 조건(식별, FK가 자식 PK, FK가 다른 관계의 부모 컬럼, 옛 자식에 PK 없음) 덕분에
// 정리하는 옛 소유 FK는 PK·손자와 무관하다. 옛 연결 FK는 손대지 않는다. 동사구 두 칸을 맞바꾸고 경로 고정값은 지운다(옆면 뜻이 바뀜).
// 자기 참조는 뒤집어도 같은 관계이므로 바뀌는 것이 없다.
/** reverseRelationship (REQ-REL-009) */
export function reverseRelationship(ctx: CommandContext, id: unknown): void {
  const rel = requireRelationship(ctx, id);
  if (rel.parentTableId === rel.childTableId) return;
  if (rel.identifying && rel.parentColumnIds.length > 0) {
    reject('INVALID_VALUE', `Relationship "${rel.id}" is identifying and cannot be reversed`);
  }
  const oldChild = requireTable(ctx, rel.childTableId);
  const inKey = rel.childColumnIds.find(
    (columnId) => oldChild.columns.find((c) => c.id === columnId)?.primaryKey === true,
  );
  if (inKey !== undefined) {
    reject(
      'INVALID_VALUE',
      `FK column "${inKey}" belongs to the primary key of the child, so the relationship cannot be reversed`,
    );
  }
  const user = ctx.schema.relationships.find(
    (r) =>
      r.id !== rel.id &&
      r.parentTableId === oldChild.id &&
      rel.childColumnIds.some((columnId) => r.parentColumnIds.includes(columnId)),
  );
  if (user !== undefined) {
    reject('IN_USE', `An FK column of "${rel.id}" is a parent column of relationship "${user.id}"`);
  }
  const bare = rel.parentColumnIds.length === 0;
  const newKey = bare ? [] : oldChild.columns.filter((c) => c.primaryKey);
  if (!bare && newKey.length === 0) {
    reject('INVALID_VALUE', `Table "${oldChild.id}" has no primary key to reference`);
  }
  const oldParent = requireTable(ctx, rel.parentTableId);
  const ownedBefore = ownedColumnIds(rel);
  const applied = attach(ctx, rel, oldChild.id, newKey, oldParent.id, undefined, undefined);
  const ref = refOf(rel);
  ctx.set(ref, 'parentTableId', oldChild.id);
  ctx.set(ref, 'childTableId', oldParent.id);
  setPairs(
    ctx,
    rel,
    newKey.map((c) => c.id),
    applied.childColumnIds,
    applied.ownedChildColumnIds,
  );
  if (rel.phrase !== undefined) {
    const { parent, child } = rel.phrase;
    ctx.set(ref, 'phrase', {
      ...(child === undefined ? {} : { parent: child }),
      ...(parent === undefined ? {} : { child: parent }),
    });
  }
  ctx.set(ref, 'route', undefined);
  releaseOwnedColumns(ctx, oldChild.id, ownedBefore);
  syncRelationshipNullability(ctx, rel.id);
}

// ── 공통 ──────────────────────────────────────────────────────────────

/**
 * 자식 테이블에 관계 만들기 규칙(또는 컬럼 선택)을 적용한다. 통합 판정 문맥은 편집하는 관계를 뺀 모든 관계다(새로 잇는 관계처럼 본다).
 * `keptChildColumnIds`는 이 관계가 그대로 쓰는 자식 컬럼(규칙 0으로 후보에서 빠짐)
 */
function attach(
  ctx: CommandContext,
  rel: Relationship,
  parentTableId: string,
  parentColumns: readonly Column[],
  childTableId: string,
  choices: readonly (string | null)[] | undefined,
  keptChildColumnIds: readonly string[] | undefined,
): AppliedRule {
  return applyRuleToChild(ctx, childTableId, parentColumns, {
    selfReference: parentTableId === childTableId,
    identifying: rel.identifying,
    parentCardinality: rel.parentCardinality,
    context: {
      relationships: ctx.schema.relationships.filter((r) => r.id !== rel.id),
      parentTableId,
      ...(keptChildColumnIds === undefined ? {} : { ownChildColumnIds: keptChildColumnIds }),
    },
    ...(choices === undefined ? {} : { choices }),
  });
}

/** 바뀐 관계의 FK NULL 여부를 맞추고, 새로 PK가 된 자식 컬럼을 PK 추가 연쇄로 넘긴다 */
function finish(
  ctx: CommandContext,
  relationshipId: string,
  childTableId: string,
  becameKey: readonly string[],
): void {
  syncRelationshipNullability(ctx, relationshipId);
  for (const columnId of becameKey) propagateKeyAdded(ctx, childTableId, columnId);
}

function precheck(
  rel: Relationship,
  parent: Table,
  parentColumns: readonly Column[],
  child: Table,
  choices: readonly (string | null)[],
): void {
  const rejection = precheckChildColumns({
    parentColumns,
    child,
    choices,
    selfReference: parent.id === child.id,
    identifying: rel.identifying,
  });
  if (rejection !== null) reject('INVALID_VALUE', rejection.message);
}

/** 테이블의 컬럼 ID 목록을 컬럼으로. 비어 있거나, 없는 컬럼이거나, 같은 컬럼이 두 번이면 거부 */
function keyColumns(table: Table, ids: readonly unknown[]): Column[] {
  const seen = new Set<string>();
  return ids.map((id) => {
    const column = typeof id === 'string' ? table.columns.find((c) => c.id === id) : undefined;
    if (column === undefined) {
      reject('NOT_FOUND', `Column ${JSON.stringify(id)} does not exist in table "${table.id}"`);
    }
    if (seen.has(column.id)) {
      reject('INVALID_VALUE', `Parent column "${column.id}" is chosen more than once`);
    }
    seen.add(column.id);
    return column;
  });
}

/** 컬럼 선택 입력: 없으면 undefined, 있으면 문자열·null 배열이어야 한다 */
function choiceList(value: unknown): (string | null)[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.some((v) => v !== null && typeof v !== 'string')) {
    reject('INVALID_VALUE', 'columnIds must be an array of column IDs or null');
  }
  return [...(value as (string | null)[])];
}

function requireRelationship(ctx: CommandContext, id: unknown): Relationship {
  const rel = typeof id === 'string' ? ctx.findRelationship(id) : undefined;
  if (rel === undefined) reject('NOT_FOUND', `Relationship ${JSON.stringify(id)} does not exist`);
  return rel;
}

function requireTable(ctx: CommandContext, id: unknown): Table {
  const table = typeof id === 'string' ? ctx.findTable(id) : undefined;
  if (table === undefined) reject('NOT_FOUND', `Table ${JSON.stringify(id)} does not exist`);
  return table;
}

function refOf(rel: Relationship): ElementRef {
  return { kind: 'relationship', id: rel.id };
}
