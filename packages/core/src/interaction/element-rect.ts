// 요소의 월드 사각형 (SPEC-ENGINE-001 T-041·T-044). 거부 이유 위치(요소 기준), 초점 링, 초점 이동 시 화면 안으로 옮기기가 쓴다.
// 테이블은 테이블 칸, 컬럼은 그 행, 관계는 보이는 선분의 경계 상자, 그룹은 그룹 상자다. 없는 요소는 null.
import { isHidden } from '../render/render-data/field.js';
import { HEADER_HEIGHT, ROW_HEIGHT, type RenderData } from '../render/render-data/index.js';
import { SEGMENTS_PER_EDGE } from '../render/render-data/edges.js';
import type { Rect } from '../render/render-data/tables.js';
import { lineTargetBoxes } from '../render/line-targets.js';
import { objectRect } from './canvas-object.js';
import type { SelectedElement } from './selection.js';

function relationshipRect(data: RenderData, id: string): Rect | null {
  const slot = data.edges.slotOf(id);
  if (slot < 0) return null;
  const { x0, y0, x1, y1, style } = data.edges;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let k = slot * SEGMENTS_PER_EDGE; k < (slot + 1) * SEGMENTS_PER_EDGE; k++) {
    if (isHidden(style.array[k] as number)) continue;
    const xs = [x0.array[k] as number, x1.array[k] as number];
    const ys = [y0.array[k] as number, y1.array[k] as number];
    minX = Math.min(minX, ...xs);
    maxX = Math.max(maxX, ...xs);
    minY = Math.min(minY, ...ys);
    maxY = Math.max(maxY, ...ys);
  }
  return minX === Infinity ? null : { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

export function elementRect(data: RenderData, element: SelectedElement): Rect | null {
  if (element.kind === 'relationship') return relationshipRect(data, element.id);
  if (element.kind === 'group') {
    const g = data.groups.indexOf(element.id);
    return g < 0 ? null : data.groups.rect(g);
  }
  if (element.kind === 'canvasObject') {
    // 캔버스 물건: 지금 탭에 보일 때만(SPEC-CANVAS-001 §4)
    const o = data.schema.canvasObjects?.find((x) => x.id === element.id);
    if (!o || (o.area ?? null) !== data.view.subjectAreaId) return null;
    return objectRect(o, data.textWidth, undefined, lineTargetBoxes(data));
  }
  const tableId = element.kind === 'column' ? element.tableId : element.id;
  const i = data.tables.indexOf(tableId);
  if (i < 0) return null;
  const rect = data.tables.rect(i);
  if (element.kind === 'table') return rect;
  // 보이는 행 번호(접혀서 보이지 않는 컬럼이면 사각형 없음)
  const row = data.rowColumns(i).findIndex((c) => c.id === element.id);
  if (row < 0) return null;
  return { x: rect.x, y: rect.y + HEADER_HEIGHT + row * ROW_HEIGHT, w: rect.w, h: ROW_HEIGHT };
}
