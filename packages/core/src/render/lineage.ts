// 계보 조명 계산 (SPEC-ENGINE-001 T-053, REQ-ENG-018, design-direction.md §6).
// 고른 테이블·컬럼에서 PK가 흘러가는 길을 따라간다: 부모 PK → 자식 FK, 식별 관계면 자식 PK에 들어가므로 손자로 이어진다.
// 테이블을 고르면 그 테이블이 부모인 관계 전부, 컬럼을 고르면 그 컬럼이 부모 컬럼인 관계만(자식 쪽은 짝지어진 컬럼으로 이어 감).
// 결과의 관계와 도킹 행을 강조색으로, 나머지 관계선을 40%로 흐리게 그린다(render-data setLineage).
// 고른 테이블이 자식인 관계(linked)는 강조하지도 흐리지도 않는다. 순수 계산만 둔다.
import type { SelectedElement } from '../interaction/selection.js';
import type { Relationship, Schema } from '../model/types.js';

// @MX:NOTE: [AUTO] 계보 밖 관계선의 불투명도 비율 40% (REQ-ENG-018, design-direction.md §6)
export const LINEAGE_DIM_ALPHA = 0.4;
/** 계보 강조 관계선·끝 기호 획 굵기 배수(2026-11-21 사용자 결정, 선택선은 2배) */
export const LINEAGE_ACTIVE_WIDTH = 1.5;

export interface Lineage {
  /** 강조할 관계 ID */
  readonly relationships: ReadonlySet<string>;
  /** 강조할 도킹 행 "테이블ID#컬럼ID" */
  readonly rows: ReadonlySet<string>;
  /** 고른 테이블이 자식인 관계: 강조색은 아니지만 흐리지 않는다(2026-12-22 사용자 결정) */
  readonly linked?: ReadonlySet<string>;
}

const rowKey = (tableId: string, columnId: string): string => `${tableId}#${columnId}`;

// @MX:ANCHOR: [AUTO] 계보 계산 진입점 — createErd(선택이 바뀔 때·모델이 바뀔 때), 단위 시험, AC-ENG-018 브라우저 시험이 쓴다
// @MX:REASON: 따라가는 규칙(식별 관계에서만 손자로)이 REQ-ENG-018 문장과 AC-ENG-018 판정을 정한다
/**
 * 선택의 계보. 테이블·컬럼·관계가 하나도 없으면 null(조명도 흐림도 없음). 있으면 계보가 비어 있어도 빈 집합(나머지 선은 흐려짐).
 * 관계를 고르면 그 관계와 부모 키 행·자식 FK 행만 더하고 더 따라가지 않는다. 테이블·컬럼과 함께 고르면 두 계보의 합집합이다
 * (SPEC-REL-001 REQ-REL-022, 개정 A12)
 */
export function computeLineage(
  schema: Schema,
  selection: readonly SelectedElement[],
): Lineage | null {
  const starts = selection.filter((e) => e.kind !== 'group');
  if (starts.length === 0) return null;
  const outgoing = new Map<string, Relationship[]>();
  for (const r of schema.relationships) {
    let list = outgoing.get(r.parentTableId);
    if (!list) outgoing.set(r.parentTableId, (list = []));
    list.push(r);
  }
  const relationships = new Set<string>();
  const rows = new Set<string>();
  /** 방문한 (테이블, 컬럼 또는 전체 '*') */
  const seen = new Set<string>();
  // 할 일: [테이블 ID, 따라갈 부모 컬럼(null = 테이블 전체)]
  const work: [string, ReadonlySet<string> | null][] = [];
  for (const e of starts) {
    if (e.kind === 'table') work.push([e.id, null]);
    else if (e.kind === 'column') work.push([e.tableId, new Set([e.id])]);
    else {
      const r = schema.relationships.find((x) => x.id === e.id);
      if (!r) continue;
      relationships.add(r.id);
      for (const c of r.parentColumnIds) rows.add(rowKey(r.parentTableId, c));
      for (const c of r.childColumnIds) rows.add(rowKey(r.childTableId, c));
    }
  }
  while (work.length > 0) {
    const [tableId, columns] = work.pop() as [string, ReadonlySet<string> | null];
    const key = columns === null ? `${tableId}|*` : `${tableId}|${[...columns].sort().join(',')}`;
    if (seen.has(key)) continue;
    seen.add(key);
    for (const r of outgoing.get(tableId) ?? []) {
      // 이 관계로 흘러가는 부모 컬럼의 자리(전체면 모두)
      const at: number[] = [];
      r.parentColumnIds.forEach((c, i) => {
        if (columns === null || columns.has(c)) at.push(i);
      });
      if (at.length === 0) continue;
      relationships.add(r.id);
      const childColumns = new Set<string>();
      for (const i of at) {
        const p = r.parentColumnIds[i] as string;
        rows.add(rowKey(r.parentTableId, p));
        const c = r.childColumnIds[i];
        if (c !== undefined) {
          rows.add(rowKey(r.childTableId, c));
          childColumns.add(c);
        }
      }
      if (columns === null) {
        // 테이블 계보: 짝이 없는 자식 컬럼도 도킹 행이다
        for (const c of r.childColumnIds) rows.add(rowKey(r.childTableId, c));
      }
      // 식별 관계면 자식 PK에 들어가므로 손자로 이어 간다
      if (r.identifying) work.push([r.childTableId, columns === null ? null : childColumns]);
    }
  }
  const tables = new Set(starts.filter((e) => e.kind === 'table').map((e) => e.id));
  const linked = new Set(
    schema.relationships.filter((r) => tables.has(r.childTableId)).map((r) => r.id),
  );
  return { relationships, rows, linked };
}
