// 일관성 연쇄 (REQ-CORE-013·015·016, design.md §6.1·§6.2).
// 모든 연쇄는 작업 대기열과 방문 집합으로 돈다(재귀 없음). 연쇄로 바꾼 요소는 같은 문맥(CommandContext)에 기록되므로
// 명령과 같은 트랜잭션·같은 변경 이벤트에 들어가고, 실행 취소 한 번에 함께 돌아간다(REQ-CORE-010).
// 거부 규칙과 NULL 동기화는 guards.ts에 있다.
import { ownedColumnIds, relationshipIdsOfTable } from '../derived-index.js';
import { stronglyConnectedComponents } from '../graph.js';
import { normalizeOwnedChildColumnIds } from '../normalize.js';
import {
  applyCreateRelationshipRule,
  automaticChildLogicalName,
  automaticChildName,
  freeName,
} from '../relationship-columns.js';
import type { RelationshipContext } from '../relationship-columns.js';
import type { Column, ParentCardinality, Relationship, Schema, Table } from '../types.js';
import { sanitize } from './context.js';
import type { CommandContext } from './context.js';
import type { CollectionRef, ElementRef } from './ops.js';

const RELATIONSHIPS: CollectionRef = { kind: 'relationships' };

/** FK 컬럼이 부모 컬럼과 같게 맞춰야 하는 타입 속성. physicalTypes는 DB별 재정의(SPEC-DB-001 REQ-DB-013) */
export const KEY_ATTRIBUTES = [
  'dataType',
  'length',
  'precision',
  'scale',
  'physicalTypes',
] as const;

function pairKey(tableId: string, columnId: string): string {
  return `${tableId}\u0000${columnId}`;
}

// ── 타입 연쇄 ─────────────────────────────────────────────────────────

// @MX:NOTE: [AUTO] 부모 컬럼 타입 연쇄 (REQ-CORE-015 앞 문장, 결정 J1) — 대기열 항목은 (테이블, 원인 컬럼).
// 그 컬럼을 부모 컬럼으로 쓰는 관계마다(PK 여부와 무관) 대응 자식 컬럼에 같은 값을 쓰고, 그 자식 컬럼을 다시 원인으로 넣는다
// (식별 관계로 자식 PK가 된 FK는 손자 관계의 부모 컬럼이므로 손자까지 이어진다). 처리한 (테이블, 컬럼) 쌍은 다시 넣지 않아
// 불러온 데이터의 참조 고리에서도 끝난다(design.md §6.2 방문 집합).
export function propagateKeyAttributes(
  ctx: CommandContext,
  tableId: string,
  columnId: string,
): void {
  const index = ctx.derivedIndex();
  const visited = new Set([pairKey(tableId, columnId)]);
  const queue: [string, string][] = [[tableId, columnId]];

  for (let head = 0; head < queue.length; head++) {
    const [sourceTableId, sourceColumnId] = queue[head] as [string, string];
    const source = ctx.findColumn(sourceTableId, sourceColumnId) as Column;
    for (const relationshipId of relationshipIdsOfTable(index, sourceTableId).outgoing) {
      const rel = ctx.findRelationship(relationshipId);
      if (rel === undefined) continue;
      rel.parentColumnIds.forEach((parentColumnId, i) => {
        const childColumnId = rel.childColumnIds[i];
        if (parentColumnId !== sourceColumnId || childColumnId === undefined) return;
        if (ctx.findColumn(rel.childTableId, childColumnId) === undefined) return;
        const target = { kind: 'column', tableId: rel.childTableId, id: childColumnId } as const;
        // 재정의 묶음은 복사본을 넣어 부모와 자식이 같은 객체를 함께 갖지 않게 한다(SPEC-DB-001 design.md §5.4)
        for (const field of KEY_ATTRIBUTES) {
          const value = source[field];
          ctx.set(target, field, typeof value === 'object' ? { ...value } : value);
        }
        const key = pairKey(rel.childTableId, childColumnId);
        if (!visited.has(key)) {
          visited.add(key);
          queue.push([rel.childTableId, childColumnId]);
        }
      });
    }
  }
}

// ── 이름 따라가기 ─────────────────────────────────────────────────────

/** 이름이나 설명이 바뀐 부모 컬럼과 바뀌기 전 값. `table`이 없으면 테이블 이름은 그대로다 */
export interface Renamed {
  tableId: string;
  columnId: string;
  physicalName: string;
  logicalName: string | undefined;
  comment: string | undefined;
  table?: Pick<Table, 'physicalName' | 'logicalName'>;
}

// @MX:WARN: [AUTO] 연쇄 대기열 — 부모 이름 변경이 FK 컬럼 이름을 바꾸고, 바뀐 FK 컬럼이 다시 손자 관계의 부모 컬럼이면 손자까지 이어진다.
// @MX:REASON: (테이블, 컬럼) 방문 집합으로 각 컬럼을 한 번만 대기열에 넣으므로 불러온 데이터의 참조 고리에서도 끝난다.
// 판정은 자동 이름(automaticChildName)을 옛 이름·새 이름으로 두 번 불러 비교한다. 만들기와 다른 이름 규칙을 쓰면 규칙 이름이 따라가지 않는다.
/**
 * 부모 컬럼 이름·설명이나 부모 테이블 이름이 바뀌었을 때(REQ-CORE-017, 사용자 결정 2026-11-18). 그 컬럼을 부모 컬럼으로 쓰는 관계가
 * 소유한 자식 컬럼마다, 물리명이 옛 이름의 자동 이름(또는 그 이름 + `_N`, N≥2)이면 새 이름의 자동 이름으로 바꾸고(`_N`은 비어 있으면
 * 그대로, 아니면 비어 있는 가장 작은 `_N`), 논리명이 옛 자동 논리명이면 새 자동 논리명으로, 옛 부모 논리명 그대로면(2026-12-30 전에 만든 FK)
 * 새 부모 논리명으로, 설명이 옛 부모 설명과 같으면 새 부모 설명으로 바꾼다. 셋은 따로 판정한다.
 * 이름이 바뀐 자식 컬럼은 다시 대기열에 넣어 손자까지 반복한다. 연결한 기존 컬럼(소유 아님)과 사용자가 바꾼 이름은 그대로다.
 */
export function propagateNames(ctx: CommandContext, start: readonly Renamed[]): void {
  const queue = [...start];
  const visited = new Set(queue.map((r) => pairKey(r.tableId, r.columnId)));
  for (let head = 0; head < queue.length; head++) {
    const old = queue[head] as Renamed;
    const parent = ctx.findColumn(old.tableId, old.columnId) as Column;
    const table = ctx.findTable(old.tableId) as Table;
    const oldTable = old.table ?? table;
    const context = { relationships: ctx.schema.relationships, parentTableId: old.tableId };
    for (const relationshipId of relationshipIdsOfTable(ctx.derivedIndex(), old.tableId).outgoing) {
      const rel = ctx.findRelationship(relationshipId) as Relationship;
      const self = rel.childTableId === old.tableId;
      const owned = ownedColumnIds(rel);
      rel.parentColumnIds.forEach((parentColumnId, i) => {
        const childId = rel.childColumnIds[i] as string;
        const child = ctx.findColumn(rel.childTableId, childId);
        if (parentColumnId !== old.columnId || child === undefined || !owned.includes(childId))
          return;
        const before = automaticChildName(
          { id: parentColumnId, physicalName: old.physicalName },
          self,
          oldTable.physicalName,
          context,
        );
        const after = automaticChildName(parent, self, table.physicalName, context);
        // 옛 자동 이름 뒤에 붙은 것: 없음('') 또는 `_N`(N≥2)일 때만 규칙 이름이다. 앞이 다르면 '-'(맞지 않음)
        const suffix = child.physicalName.startsWith(before)
          ? child.physicalName.slice(before.length)
          : '-';
        let physicalName = child.physicalName;
        if (before !== after && /^(_([2-9]|[1-9]\d+))?$/.test(suffix)) {
          const taken = new Set(
            (ctx.findTable(rel.childTableId) as Table).columns
              .filter((c) => c.id !== childId)
              .map((c) => c.physicalName),
          );
          physicalName = taken.has(after + suffix) ? freeName(after, taken) : after + suffix;
        }
        const logicalBefore = automaticChildLogicalName(
          { id: parentColumnId, logicalName: old.logicalName },
          self,
          oldTable.logicalName,
          context,
        );
        let logicalName = child.logicalName;
        if (logicalName === logicalBefore)
          logicalName = automaticChildLogicalName(parent, self, table.logicalName, context);
        else if (logicalName === old.logicalName) logicalName = parent.logicalName;
        const comment = child.comment === old.comment ? parent.comment : child.comment;
        if (
          physicalName === child.physicalName &&
          logicalName === child.logicalName &&
          comment === child.comment
        )
          return;
        const target = { kind: 'column', tableId: rel.childTableId, id: childId } as const;
        ctx.set(target, 'physicalName', physicalName);
        ctx.set(target, 'logicalName', logicalName);
        ctx.set(target, 'comment', comment);
        const key = pairKey(rel.childTableId, childId);
        if (visited.has(key)) return;
        visited.add(key);
        queue.push({
          tableId: rel.childTableId,
          columnId: childId,
          physicalName: child.physicalName,
          logicalName: child.logicalName,
          comment: child.comment,
        });
      });
    }
  }
}

// ── 관계 만들기 규칙의 적용 ─────────────────────────────────────────────

export interface RuleOptions {
  selfReference: boolean;
  identifying: boolean;
  parentCardinality: ParentCardinality;
  /** 통합 판정 문맥(SPEC-REL-001 design.md §2.3) */
  context: RelationshipContext;
  /** 자식 컬럼 선택(SPEC-REL-001 REQ-REL-005). 없으면 규칙 적용 */
  choices?: readonly (string | null)[];
}

export interface AppliedRule {
  childColumnIds: string[];
  ownedChildColumnIds: string[];
  /** 이 적용으로 PK가 된 자식 컬럼(새 식별 FK, 또는 PK로 바뀐 연결 컬럼) */
  becameKey: string[];
}

// @MX:NOTE: [AUTO] 관계 만들기 규칙(applyCreateRelationshipRule, REQ-CORE-013의 유일한 구현)을 자식 테이블의 사본에 적용하고
// 사본과 원본의 차이를 기본 변경(새 컬럼 추가, 연결 컬럼의 primaryKey·nullable 설정)으로 옮긴다. 저장소 객체는 바꾸지 않는다.
// 관계 만들기 명령과 부모 PK 컬럼 추가 연쇄가 함께 쓴다.
export function applyRuleToChild(
  ctx: CommandContext,
  childTableId: string,
  parentColumns: readonly Column[],
  options: RuleOptions,
): AppliedRule {
  const child = ctx.findTable(childTableId);
  if (child === undefined) throw new Error(`erd-js internal error: missing table ${childTableId}`);
  const scratch = { id: child.id, columns: child.columns.map((c) => ({ ...c })) };
  // 새 FK 이름 `<부모 테이블 물리명>_<부모 컬럼 물리명>`의 부모 테이블(문맥의 부모 테이블 ID, REQ-CORE-013)
  const parentTable = ctx.findTable(options.context.parentTableId);
  const result = applyCreateRelationshipRule({
    parentColumns,
    child: scratch,
    ...options,
    ...(parentTable === undefined
      ? {}
      : {
          parentTableName: parentTable.physicalName,
          parentTableLogicalName: parentTable.logicalName,
        }),
  });

  const columnsRef: CollectionRef = { kind: 'columns', tableId: child.id };
  const originals = new Map(child.columns.map((c) => [c.id, c]));
  const becameKey: string[] = [];
  scratch.columns.forEach((column, i) => {
    const original = originals.get(column.id);
    if (original === undefined) {
      ctx.add(columnsRef, i, sanitize.column(column));
      if (column.primaryKey) becameKey.push(column.id);
      return;
    }
    const target: ElementRef = { kind: 'column', tableId: child.id, id: column.id };
    if (column.primaryKey && !original.primaryKey) becameKey.push(column.id);
    ctx.set(target, 'primaryKey', column.primaryKey);
    ctx.set(target, 'nullable', column.nullable);
  });
  return { ...result, becameKey };
}

// @MX:ANCHOR: [AUTO] 관계 쌍·소유 목록 쓰기 — PK 추가 연쇄·관계 삭제의 소유권 이전(이 파일)과 재연결·대응 변경·뒤집기(relationship-edit.ts)가 함께 부른다.
// @MX:REASON: 소유 목록 정규화(design.md §3.3)를 한 곳에서 지켜야 "소유 컬럼만 지운다"(REQ-REL-010)와 NULL 규칙 D3의 판정이 같은 모양을 본다.
/** 관계의 컬럼 쌍·소유 목록을 바꾼다. 소유 목록은 정규화된 모양(design.md §3.3)으로 쓴다 */
export function setPairs(
  ctx: CommandContext,
  rel: Relationship,
  parentColumnIds: string[],
  childColumnIds: string[],
  owned: readonly string[],
): void {
  const target: ElementRef = { kind: 'relationship', id: rel.id };
  const normalized = normalizeOwnedChildColumnIds({
    ...rel,
    parentColumnIds,
    childColumnIds,
    ownedChildColumnIds: [...owned],
  });
  ctx.set(target, 'parentColumnIds', parentColumnIds);
  ctx.set(target, 'childColumnIds', childColumnIds);
  ctx.set(target, 'ownedChildColumnIds', normalized.ownedChildColumnIds);
}

// ── 부모 PK 컬럼 추가 ─────────────────────────────────────────────────

/**
 * 고리 위 관계(SPEC-REL-001 design.md §2.4): 식별 관계 그래프(꼭짓점 = 테이블, 변 = 자기 참조가 아닌 식별 관계의 부모 → 자식)에서
 * 양 끝 테이블이 같은 강연결 요소에 드는, 자기 참조가 아닌 식별 관계의 ID
 */
function relationshipsOnIdentifyingCycles(schema: Schema): Set<string> {
  const identifying = schema.relationships.filter(
    (rel) => rel.identifying && rel.parentTableId !== rel.childTableId,
  );
  const edges = new Map<string, string[]>();
  for (const rel of identifying) {
    const list = edges.get(rel.parentTableId);
    if (list === undefined) edges.set(rel.parentTableId, [rel.childTableId]);
    else list.push(rel.childTableId);
  }
  const component = new Map<string, number>();
  stronglyConnectedComponents(
    schema.tables.map((t) => t.id),
    edges,
  ).forEach((members, i) => {
    for (const id of members) component.set(id, i);
  });
  return new Set(
    identifying
      .filter((rel) => component.get(rel.parentTableId) === component.get(rel.childTableId))
      .map((rel) => rel.id),
  );
}

// @MX:WARN: [AUTO] 연쇄 대기열 — PK 컬럼 추가가 식별 관계를 따라 손자 이하로 퍼진다. 새 FK 컬럼이 또 새 PK 컬럼이 되므로 대기열이 자란다.
// @MX:REASON: 종료 조건은 셋이다. (1) (테이블, 컬럼) 방문 집합, (2) "자기 참조 관계가 만든 컬럼은 다시 넣지 않음"(롤네임 `parent_<이름>`이 매번
// 새 컬럼을 만들므로), (3) 고리 위 관계(식별 관계 그래프의 같은 강연결 요소 안 관계)에는 한 번의 연쇄(이 함수 호출 하나)에서 쌍을 하나만
// 덧붙인다(SPEC-REL-001 REQ-REL-001 둘째 문장, design.md §2.4). 규칙 0(같은 관계에 같은 자식 컬럼을 두 번 잇지 않음)이 불러온 식별 고리에서
// 같은 이름 연결을 막아 고리를 돌 때마다 새 ID의 컬럼이 생기므로 (1)만으로는 끝나지 않는다. (3)의 집합은 방문 집합처럼 호출마다 새로 만든다:
// 한 명령이 연쇄를 여러 번 부르면(관계 만들기의 새 PK 컬럼마다, 비식별 → 식별 전환의 자식 컬럼마다) 연쇄마다 따로 센다(AC-REL-001 (자)).
/**
 * 테이블의 PK에 컬럼이 더해졌을 때(REQ-CORE-015 뒤 문장, design.md §6.1 "부모 PK 컬럼 추가").
 * 그 테이블의 PK를 참조하는 관계마다 관계 만들기 규칙을 그 컬럼 하나에 적용하고 관계의 컬럼 쌍 목록에 넣는다.
 * 식별 관계로 자식 PK가 된 컬럼은 다시 대기열에 넣어 손자까지 반복한다.
 */
export function propagateKeyAdded(ctx: CommandContext, tableId: string, columnId: string): void {
  const visited = new Set([pairKey(tableId, columnId)]);
  const queue: [string, string][] = [[tableId, columnId]];
  // 연쇄는 관계의 끝점·식별 여부를 바꾸지 않으므로 시작할 때 한 번 구한 고리 위 관계 집합이 연쇄 동안 그대로다
  const onCycle = relationshipsOnIdentifyingCycles(ctx.schema);
  // 이 연쇄(호출)에서 쌍을 덧붙인 고리 위 관계. 방문 집합처럼 호출마다 새로 만든다
  const extended = new Set<string>();
  for (let head = 0; head < queue.length; head++) {
    const [parentTableId, keyColumnId] = queue[head] as [string, string];
    const key = ctx.findColumn(parentTableId, keyColumnId);
    if (key === undefined) continue;
    const outgoing = [...relationshipIdsOfTable(ctx.derivedIndex(), parentTableId).outgoing];
    for (const relationshipId of outgoing) {
      const rel = ctx.findRelationship(relationshipId);
      if (rel === undefined || rel.parentTableId !== parentTableId) continue;
      // 컬럼 쌍 없는 관계(다대다, 논리 관계)는 키가 생겨도 테이블끼리만 잇는다
      if (rel.parentColumnIds.length === 0 || rel.parentColumnIds.includes(keyColumnId)) continue;
      // PK를 참조하는 관계만 대상이다(대체 키를 참조하는 관계는 PK가 바뀌어도 그대로).
      const referencesKey = rel.parentColumnIds.every(
        (id) => ctx.findColumn(parentTableId, id)?.primaryKey === true,
      );
      if (!referencesKey || ctx.findTable(rel.childTableId) === undefined) continue;
      // 이 연쇄에서 이미 쌍을 받은 고리 위 관계는 건너뛴다(규칙을 적용하지 않으므로 컬럼도 쌍도 생기지 않는다)
      if (onCycle.has(rel.id) && extended.has(rel.id)) continue;

      const selfReference = rel.parentTableId === rel.childTableId;
      // 통합 판정 문맥: 지금 모델의 모든 관계(연쇄 중인 관계 자신 포함). 그 관계가 이미 쓰는 자식 컬럼은 규칙 0으로 후보에서 빠진다
      const applied = applyRuleToChild(ctx, rel.childTableId, [key], {
        selfReference,
        identifying: rel.identifying,
        parentCardinality: rel.parentCardinality,
        context: {
          relationships: ctx.schema.relationships,
          parentTableId,
          ownChildColumnIds: rel.childColumnIds,
        },
      });
      const childColumnId = applied.childColumnIds[0] as string;
      const owned = [...ownedColumnIds(rel), ...applied.ownedChildColumnIds];
      setPairs(
        ctx,
        rel,
        [...rel.parentColumnIds, keyColumnId],
        [...rel.childColumnIds, childColumnId],
        owned,
      );
      if (onCycle.has(rel.id)) extended.add(rel.id);
      if (selfReference) continue;
      for (const id of applied.becameKey) {
        const next = pairKey(rel.childTableId, id);
        if (visited.has(next)) continue;
        visited.add(next);
        queue.push([rel.childTableId, id]);
      }
    }
  }
}

// ── 부모 컬럼 제거, FK 컬럼 삭제, 소유권 이전 ───────────────────────────

interface Removal {
  tableId: string;
  columnId: string;
  /** 참조를 끊은 뒤 컬럼 자체도 지우는가 */
  deleteColumn: boolean;
}

// @MX:WARN: [AUTO] 연쇄 대기열 — 부모 컬럼 제거·FK 컬럼 삭제가 그 컬럼을 부모 컬럼으로 쓰는 관계(식별이면 손자, 비식별이면 자식)로 퍼진다.
// @MX:REASON: 지운 FK 컬럼이 다시 다른 관계의 부모 컬럼일 수 있어 대기열이 자란다. (테이블, 컬럼) 방문 집합으로 각 컬럼을 한 번만 처리하므로
// 불러온 데이터의 고리에서도 끝난다. 컬럼은 줄어들기만 하므로 처리 수는 컬럼 수를 넘지 않는다.
class RemovalQueue {
  private readonly queue: Removal[] = [];
  private readonly visited = new Set<string>();

  constructor(private readonly ctx: CommandContext) {}

  push(item: Removal): void {
    const key = pairKey(item.tableId, item.columnId);
    if (this.visited.has(key)) return;
    this.visited.add(key);
    this.queue.push(item);
  }

  /**
   * 관계에서 빠진 소유 컬럼의 처리(REQ-CORE-016): 남은 관계 중 그 컬럼을 자식 컬럼으로 쓰는 것이 있으면
   * 그중 모델 배열 순서가 가장 앞인 관계로 소유권을 옮기고, 없으면 컬럼을 지운다.
   */
  orphan(tableId: string, columnId: string): void {
    const ctx = this.ctx;
    if (ctx.findColumn(tableId, columnId) === undefined) return;
    const heir = ctx.schema.relationships.find(
      (rel) => rel.childTableId === tableId && rel.childColumnIds.includes(columnId),
    );
    if (heir === undefined) {
      this.push({ tableId, columnId, deleteColumn: true });
      return;
    }
    const owned = ownedColumnIds(heir);
    if (owned.includes(columnId)) return;
    setPairs(ctx, heir, heir.parentColumnIds, heir.childColumnIds, [...owned, columnId]);
  }

  run(): void {
    const ctx = this.ctx;
    for (let head = 0; head < this.queue.length; head++) {
      const { tableId, columnId, deleteColumn } = this.queue[head] as Removal;
      if (ctx.findColumn(tableId, columnId) === undefined) continue;
      const outgoing = [...relationshipIdsOfTable(ctx.derivedIndex(), tableId).outgoing];
      for (const relationshipId of outgoing) this.detach(relationshipId, tableId, columnId);
      if (deleteColumn) removeColumnRecord(ctx, tableId, columnId);
    }
  }

  /** 관계에서 그 부모 컬럼의 쌍을 뺀다. 쌍이 하나도 남지 않으면 관계를 지운다 */
  private detach(relationshipId: string, tableId: string, columnId: string): void {
    const ctx = this.ctx;
    const rel = ctx.findRelationship(relationshipId);
    if (rel === undefined || rel.parentTableId !== tableId) return;
    const at = rel.parentColumnIds.indexOf(columnId);
    if (at < 0) return;
    const childColumnId = rel.childColumnIds[at];
    const owned = ownedColumnIds(rel);
    const wasOwned = childColumnId !== undefined && owned.includes(childColumnId);
    const parentColumnIds = rel.parentColumnIds.filter((_, i) => i !== at);
    const childColumnIds = rel.childColumnIds.filter((_, i) => i !== at);
    if (parentColumnIds.length === 0) {
      ctx.remove(RELATIONSHIPS, rel.id);
    } else {
      setPairs(
        ctx,
        rel,
        parentColumnIds,
        childColumnIds,
        owned.filter((id) => id !== childColumnId),
      );
    }
    if (wasOwned) this.orphan(rel.childTableId, childColumnId);
  }
}

// @MX:ANCHOR: [AUTO] 옛 소유 컬럼 정리 — 재연결(자식 끝·부모 끝의 남는 쌍), 대응 변경, 뒤집기가 함께 부른다(SPEC-REL-001 design.md §4.3 자식 끝 이동 3번).
// @MX:REASON: REQ-REL-010(관계 삭제 연쇄를 쓰지 않음, 위험 B-8)의 유일한 정리 지점이다. 입력은 편집한 관계가 명령 전에 소유했고 이제 쓰지 않는 컬럼뿐이어야 한다.
// 다른 관계가 자식 컬럼으로 쓰는 컬럼은 소유권만 옮기고(이미 소유면 그대로), 다른 관계가 부모 컬럼으로 쓰는 컬럼은 남기며(PK 표시 그대로),
// 아무도 쓰지 않는 컬럼만 지운다. 지우는 컬럼은 어느 관계의 부모 컬럼도 아니므로 PK 제거 연쇄가 필요 없고, 관계를 지우지 않는다.
/**
 * 편집한 관계가 더는 쓰지 않는 옛 소유 컬럼을 정리한다(관계 삭제 연쇄가 아님). 호출 전에 그 관계의 쌍·끝점을 새 상태로 써 두어야
 * "어느 관계가 쓰는가" 판정이 명령 뒤 상태를 본다.
 */
export function releaseOwnedColumns(
  ctx: CommandContext,
  tableId: string,
  columnIds: readonly string[],
): void {
  for (const columnId of columnIds) {
    if (ctx.findColumn(tableId, columnId) === undefined) continue;
    const relationships = ctx.schema.relationships;
    const heir = relationships.find(
      (r) => r.childTableId === tableId && r.childColumnIds.includes(columnId),
    );
    if (heir !== undefined) {
      const owned = ownedColumnIds(heir);
      if (!owned.includes(columnId)) {
        setPairs(ctx, heir, heir.parentColumnIds, heir.childColumnIds, [...owned, columnId]);
      }
      continue;
    }
    const parentUse = relationships.some(
      (r) => r.parentTableId === tableId && r.parentColumnIds.includes(columnId),
    );
    if (!parentUse) removeColumnRecord(ctx, tableId, columnId);
  }
}

/** 컬럼 하나를 지운다. 그 컬럼을 담은 인덱스의 컬럼 목록에서도 뺀다 */
export function removeColumnRecord(ctx: CommandContext, tableId: string, columnId: string): void {
  const table = ctx.findTable(tableId);
  if (table === undefined) return;
  for (const ix of table.indexes ?? []) {
    if (!ix.columnIds.includes(columnId)) continue;
    const columnIds = ix.columnIds.filter((id) => id !== columnId);
    ctx.set({ kind: 'index', tableId, id: ix.id }, 'columnIds', columnIds);
  }
  ctx.remove({ kind: 'columns', tableId }, columnId);
}

/**
 * 컬럼이 부모 컬럼에서 빠질 때(PK에서 빠짐, 또는 컬럼 삭제. design.md §6.1 "부모 PK 컬럼 제거").
 * 그 컬럼을 부모 컬럼으로 쓰는 관계마다 쌍을 빼고, 빠진 자식 컬럼이 그 관계의 소유였으면 삭제 규칙으로 정리한다.
 * 정리로 지운 FK 컬럼이 다시 부모 컬럼이면 같은 처리를 이어간다(식별이면 손자까지).
 */
export function propagateKeyRemoved(
  ctx: CommandContext,
  tableId: string,
  columnId: string,
  deleteColumn: boolean,
): void {
  const queue = new RemovalQueue(ctx);
  queue.push({ tableId, columnId, deleteColumn });
  queue.run();
}

// @MX:ANCHOR: [AUTO] 관계 삭제 규칙 — removeRelationship 명령, 테이블 삭제(연결된 관계 모두), 이후 붙여넣기·교체 경로가 부른다.
// @MX:REASON: REQ-CORE-016(소유 컬럼 삭제·소유권 이전·연결 컬럼 유지)의 유일한 구현이다. 순서(관계를 먼저 지운 뒤 소유 컬럼 판단)를 바꾸면
// 지우는 관계 자신이 "남은 관계"로 보여 소유 컬럼이 지워지지 않는다.
/**
 * 관계를 지우고 그 관계가 소유한 자식 컬럼을 정리한다(REQ-CORE-016). `skipTableId`가 자식 테이블이면 정리를 하지 않는다
 * (그 테이블 자체를 지우는 중).
 */
export function removeRelationshipCascade(
  ctx: CommandContext,
  relationshipId: string,
  skipTableId: string | null,
): void {
  const rel = ctx.findRelationship(relationshipId);
  if (rel === undefined) return;
  ctx.remove(RELATIONSHIPS, rel.id);
  if (rel.childTableId === skipTableId) return;
  const childSet = new Set(rel.childColumnIds);
  const queue = new RemovalQueue(ctx);
  for (const id of ownedColumnIds(rel)) {
    if (childSet.has(id)) queue.orphan(rel.childTableId, id);
  }
  queue.run();
}
