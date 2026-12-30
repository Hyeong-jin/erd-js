// 일관성 엔진 — 거부 규칙과 NULL·카디널리티 동기화 (REQ-CORE-018·019, design.md §6.3·§6.4, SPEC-REL-001 결정 D3).
import { ownedColumnIds } from '../derived-index.js';
import { requiresNotNull } from '../nullability.js';
import type { ParentCardinality, Relationship } from '../types.js';
import { reject } from './context.js';
import type { CommandContext } from './context.js';

// @MX:NOTE: [AUTO] 식별 고리 검사(design.md §6.4) — 식별 관계 그래프(부모 → 자식)에서 자식에서 부모로 가는 경로가 있으면 거부한다.
// 명시적 스택의 깊이 우선 탐색이며 방문 집합이 있어, 불러온 데이터에 이미 고리가 있어도 끝난다. 비용은 식별 관계 수에 비례한다.
// `except`는 판단에서 뺄 관계(비식별 → 식별로 바꾸는 중인 그 관계 자신)다.
export function assertIdentifyingAllowed(
  ctx: CommandContext,
  parentTableId: string,
  childTableId: string,
  except: Relationship | null,
): void {
  if (parentTableId === childTableId) {
    reject(
      'IDENTIFYING_SELF_REFERENCE',
      `A self-relationship of table "${parentTableId}" cannot be identifying`,
    );
  }
  const edges = new Map<string, string[]>();
  for (const rel of ctx.schema.relationships) {
    // 컬럼 쌍 없는 관계는 키를 넘기지 않으므로 고리가 되지 않는다
    if (!rel.identifying || rel === except || rel.parentColumnIds.length === 0) continue;
    const list = edges.get(rel.parentTableId);
    if (list === undefined) edges.set(rel.parentTableId, [rel.childTableId]);
    else list.push(rel.childTableId);
  }
  const visited = new Set([childTableId]);
  const stack = [childTableId];
  while (stack.length > 0) {
    const node = stack.pop() as string;
    for (const next of edges.get(node) ?? []) {
      if (next === parentTableId) {
        reject(
          'IDENTIFYING_CYCLE',
          `An identifying relationship from "${parentTableId}" to "${childTableId}" would close a cycle of identifying relationships`,
        );
      }
      if (!visited.has(next)) {
        visited.add(next);
        stack.push(next);
      }
    }
  }
}

/**
 * 관계의 식별 여부·부모 쪽 카디널리티에 FK 컬럼 NULL 여부를 맞춘다(REQ-CORE-018 앞 문장, SPEC-REL-001 REQ-REL-002).
 * 그 관계가 소유한 FK 컬럼만 맞춘다: 식별·필수면 NOT NULL, 선택이면 NULL 허용이되 PK이거나 다른 소유 관계가 식별·필수인 컬럼은
 * NOT NULL로 둔다(통합 컬럼 예외). 연결 컬럼은 NULL 여부를 지키고, PK가 된 연결 컬럼만 NOT NULL로 바꾼다(결정 D3).
 */
export function syncRelationshipNullability(ctx: CommandContext, relationshipId: string): void {
  const rel = ctx.findRelationship(relationshipId);
  if (rel === undefined) return;
  const mandatory = rel.identifying || rel.parentCardinality === 'one';
  const owned = new Set(ownedColumnIds(rel));
  for (const columnId of rel.childColumnIds) {
    const column = ctx.findColumn(rel.childTableId, columnId);
    if (column === undefined) continue;
    const target = { kind: 'column', tableId: rel.childTableId, id: columnId } as const;
    if (!owned.has(columnId)) {
      if (column.primaryKey) ctx.set(target, 'nullable', false);
    } else if (mandatory) ctx.set(target, 'nullable', false);
    else if (!requiresNotNull(column, rel.childTableId, ctx.schema.relationships, rel)) {
      ctx.set(target, 'nullable', true);
    }
  }
}

// @MX:NOTE: [AUTO] 컬럼 → 관계 방향 동기화(REQ-CORE-018 뒤 문장, design.md §6.3 넷째·다섯째·여섯째 줄) — FK 컬럼 하나의 NULL 여부가
// 명령으로 바뀌면 그 컬럼을 소유한 비식별 관계의 부모 쪽 카디널리티를 맞추고, 그 관계의 다른 소유 FK 컬럼도 같은 쪽으로 맞춘다
// (SPEC-REL-001 결정 D3: 연결만 한 관계의 카디널리티와 연결 컬럼은 바꾸지 않는다).
// 식별 관계가 하나라도 쓰는 컬럼을 NULL 허용으로 바꾸면 거부한다(REQ-CORE-019, 연결 관계 포함 — PK이므로). 이 동기화는 한 단계만 간다:
// 다른 컬럼을 맞춘 결과로 다시 다른 관계의 카디널리티를 바꾸지 않는다(통합 컬럼 예외가 그 차이를 허용한다).
export function syncColumnNullability(
  ctx: CommandContext,
  tableId: string,
  columnId: string,
  nullable: boolean,
): void {
  const users = ctx.schema.relationships.filter(
    (rel) => rel.childTableId === tableId && rel.childColumnIds.includes(columnId),
  );
  const identifying = users.find((rel) => rel.identifying);
  if (nullable && identifying !== undefined) {
    reject(
      'IDENTIFYING_FK_NULLABLE',
      `Column "${columnId}" is an FK of identifying relationship "${identifying.id}" and cannot be nullable`,
    );
  }
  const cardinality: ParentCardinality = nullable ? 'zeroOrOne' : 'one';
  const changed = users
    .filter((rel) => !rel.identifying && ownedColumnIds(rel).includes(columnId))
    .map((rel) => rel.id);
  for (const id of changed) ctx.set({ kind: 'relationship', id }, 'parentCardinality', cardinality);
  for (const id of changed) {
    const rel = ctx.findRelationship(id) as Relationship;
    const owned = ownedColumnIds(rel);
    for (const other of rel.childColumnIds) {
      if (other === columnId || !owned.includes(other)) continue;
      const column = ctx.findColumn(tableId, other);
      if (column === undefined) continue;
      const target = { kind: 'column', tableId, id: other } as const;
      if (!nullable) ctx.set(target, 'nullable', false);
      else if (!requiresNotNull(column, tableId, ctx.schema.relationships, null)) {
        ctx.set(target, 'nullable', true);
      }
    }
  }
}
