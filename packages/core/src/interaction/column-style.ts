// 컬럼 꾸밈의 대상 컬럼과 명령 (SPEC-STYLE-001 REQ-STY-011·012·014, design.md §3.4·§6.1). 순수 계산이다.
// 엔진 단축키(controller.ts)와 내장 UI 팝업(M3)이 같은 함수를 쓴다 — 두 쪽이 대상 규칙을 따로 구현해 달라지지 않게(plan.md §G).
import type { Command } from '../model/commands/types.js';
import type { Column, ColumnStyle, Schema } from '../model/types.js';
import type { FocusValue } from './focus.js';

/** 꾸밈 대상 컬럼 하나 */
export interface StyleTarget {
  readonly tableId: string;
  readonly column: Column;
}

/** 대상 컬럼(선택 차례)과 기준 컬럼(편집 요청·팝업 자리) */
export interface StyleTargets {
  readonly targets: readonly StyleTarget[];
  readonly anchor: StyleTarget;
}

/** 켜고 끄는 꾸밈 */
export type StyleFlag = 'bold' | 'italic' | 'underline' | 'strike';

const find = (schema: Schema, id: string, tableId?: string | null): StyleTarget | null => {
  for (const table of schema.tables) {
    if (tableId != null && table.id !== tableId) continue;
    const column = table.columns.find((c) => c.id === id);
    if (column) return { tableId: table.id, column };
  }
  return null;
};

// @MX:ANCHOR: [AUTO] 꾸밈 대상 규칙(DS11) — 엔진 단축키 넷, 편집 요청 columnStyle(controller.ts), 내장 UI 꾸밈 팝업(M3)이 같은 결과를 써야 한다
// @MX:REASON: 단축키와 팝업이 서로 다른 컬럼을 바꾸면 사용자가 본 대상과 실제 변경이 어긋난다. 규칙을 바꾸면 AC-STY-011·012·014 판정이 함께 바뀐다
/**
 * 꾸밈 대상(design.md §6.1). 1) 초점이 컬럼(줄·칸 수준)이고 선택에 있으면 고른 컬럼 모두(선택 차례), 2) 선택에 없으면 초점 컬럼 하나,
 * 3) 초점이 컬럼이 아니면 고른 컬럼 모두, 4) 그 밖은 null(처리하지 않음). 기준 컬럼은 초점 컬럼이 대상에 있으면 그것, 아니면 첫 대상.
 * selected는 고른 요소(테이블 ID를 모르면 컬럼 ID만 — 공개 getSelection 값). 컬럼이 아닌 요소와 같은 컬럼의 거듭은 뺀다
 */
export function columnStyleTargets(
  schema: Schema,
  focus: FocusValue | null,
  selected: readonly { readonly id: string; readonly tableId?: string }[],
): StyleTargets | null {
  const targets: StyleTarget[] = [];
  for (const e of selected) {
    const t = find(schema, e.id, e.tableId);
    if (t && !targets.some((x) => x.column === t.column)) targets.push(t);
  }
  const at =
    focus?.kind === 'column' && focus.level !== 'table'
      ? find(schema, focus.id, focus.tableId)
      : null;
  const anchor = at && targets.find((x) => x.column === at.column);
  if (at && !anchor) return { targets: [at], anchor: at };
  const first = anchor ?? targets[0];
  return first ? { targets, anchor: first } : null;
}

/** 컬럼마다 새 꾸밈(정규형은 명령이 한다) → 명령 하나: 하나면 updateColumn, 여럿이면 batch(실행 취소 한 단계), 없으면 null */
export function styleCommand(
  changes: readonly (readonly [StyleTarget, ColumnStyle | undefined])[],
): Command | null {
  const commands: Command[] = changes.map(([t, style]) => ({
    type: 'updateColumn',
    tableId: t.tableId,
    columnId: t.column.id,
    set: { style },
  }));
  return commands.length > 1 ? { type: 'batch', commands } : (commands[0] ?? null);
}

/** 켜고 끄기(DS12): 대상 하나라도 그 꾸밈이 없으면 모두 켜고, 모두 있으면 모두 끈다. 바뀌는 컬럼만 명령에 넣는다 */
export function toggleStyle(targets: readonly StyleTarget[], flag: StyleFlag): Command | null {
  const on = targets.some((t) => t.column.style?.[flag] !== true);
  return styleCommand(
    targets
      .filter((t) => (t.column.style?.[flag] === true) !== on)
      .map((t) => [t, { ...t.column.style, [flag]: on }] as const),
  );
}
