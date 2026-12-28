// 컬럼 순서 드래그 (SPEC-ENGINE-001 T-042·T-069, design.md §6.1, REQ-ENG-015).
// 컬럼 행 손잡이(connect.ts columnZone)를 누르면 reordering. 놓은 높이의 표시 행이 새 자리이고(헤더 위는 0, 마지막 행 아래는 끝),
// 표시 순서(PK 영역 먼저)를 모델 순서로 바꿔(display-order.ts reorderTarget, 끄는 컬럼이 속한 영역 안으로 제한)
// SPEC-CORE-001 moveColumn 명령 하나(실행 취소 한 번)를 낸다. 같은 자리면 명령이 없다.
import type { Command } from '../model/commands/types.js';
import type { Schema } from '../model/types.js';
import { reorderTarget } from '../render/display-order.js';
import { HEADER_HEIGHT, ROW_HEIGHT } from '../render/render-data/index.js';
import type { Rect } from '../render/render-data/tables.js';
import type { PointerTarget } from './state-machine.js';

/** 놓을 표시 행(0 ~ count-1). rect는 테이블 칸(월드), worldY는 포인터의 월드 y */
export function reorderIndex(rect: Rect, count: number, worldY: number): number {
  if (count <= 0) return 0;
  const row = Math.floor((worldY - rect.y - HEADER_HEIGHT) / ROW_HEIGHT);
  return Math.min(count - 1, Math.max(0, row));
}

/** 순서 변경 명령. row는 놓을 표시 행. 컬럼 대상이 아니거나 없는 컬럼이거나 같은 자리면 null */
export function reorderCommand(schema: Schema, target: PointerTarget, row: number): Command | null {
  if (target.kind !== 'column') return null;
  const table = schema.tables.find((t) => t.id === target.tableId);
  const to = table ? reorderTarget(table, target.columnId, row) : null;
  if (!to) return null;
  return {
    type: 'moveColumn',
    tableId: target.tableId,
    columnId: target.columnId,
    index: to.modelIndex,
  };
}
