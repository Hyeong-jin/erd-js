// 그룹 상자 끌기 (SPEC-ENGINE-001 T-039, design.md §3.1·§6.1, REQ-ENG-013).
// 그룹 상자는 소속 테이블을 감싸는 사각형이다(렌더링 데이터가 계산, 여백 16px). 테이블 위가 아닌 그룹 상자 안을 누르면 그룹이고,
// 그룹을 끌면 소속 테이블이 함께 움직인다(드래그 세션 drag.ts가 위치 명령 하나로 확정).
import type { Schema } from '../model/types.js';
import { activeArea } from '../render/area-position.js';
import { isHidden } from '../render/render-data/field.js';
import type { RenderData } from '../render/render-data/index.js';
import type { SelectedElement } from './selection.js';

/** 월드 점을 담는 그룹 상자(겹치면 나중 칸 = 위에 그려진 것). 없으면 null. 테이블 위인지는 호출하는 쪽이 먼저 본다 */
export function groupAt(data: RenderData, x: number, y: number, zoom: number): string | null {
  const { groups } = data;
  for (let g = groups.count - 1; g >= 0; g--) {
    if (isHidden(groups.flags.array[g] as number)) continue;
    const r = groups.rect(g);
    if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) return groups.idAt(g) ?? null;
    // 상자 밖으로 나온 제목: 위로 솟은 탭, 제목 크기에서 멈춘 접힌 상자
    const at = data.titleLayout(g, zoom)?.plate;
    if (!at) continue;
    const [px, py] = [x - r.x - at.x, y - r.y - at.y];
    if (px >= 0 && px < at.w && py >= 0 && py < at.h) return groups.idAt(g) ?? null;
  }
  return null;
}

// @MX:NOTE: [AUTO] 놓기 대상에서 끄는 테이블이 이미 든 그룹은 뺀다(SPEC-EDIT-001 REQ-EDIT-006, plan.md 위험 B6). 소속을 끌면 그 그룹 상자가
// 끄는 동안 따라 늘어나 포인터를 늘 감싸므로, 빼지 않으면 자기 그룹이 언제나 대상이 되어 다른 그룹으로 옮기거나 끌어내기(REQ-EDIT-008)가 안 된다
/**
 * 놓아 넣기 대상 그룹: 월드 점을 담는 펼친·그려진 그룹 상자 가운데 끄는 테이블이 하나도 들지 않은 그룹, 겹치면 그리기 순서로 나중 칸
 * (groupAt과 같은 순서). 없으면 null
 */
export function dropTargetAt(
  schema: Schema,
  data: RenderData,
  dragged: readonly string[],
  x: number,
  y: number,
): string | null {
  const ids = new Set(dragged);
  const own = new Set(schema.tables.filter((t) => ids.has(t.id)).map((t) => t.groupId));
  const { groups } = data;
  for (let g = groups.count - 1; g >= 0; g--) {
    if (isHidden(groups.flags.array[g] as number)) continue;
    const group = data.groupAt(g);
    if (!group || group.collapsed || own.has(group.id)) continue;
    const r = groups.rect(g);
    if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) return group.id;
  }
  return null;
}

/** 끌 테이블: 선택한 테이블, 선택한 컬럼의 테이블, 선택한 그룹의 소속 테이블(모델 순서). 중복 없이 선택 순서 */
export function tablesToDrag(schema: Schema, selection: readonly SelectedElement[]): string[] {
  const out = new Set<string>();
  // @MX:NOTE: [AUTO] 영역 탭에서 그룹을 끌면 그 영역 소속인 그룹 소속만 옮긴다(SPEC-AREA-001 REQ-AREA-011, design.md §5.4). 탭 밖 소속은
  // 보이지 않으므로 옮기면 바탕 자리가 몰래 바뀐다. "전체"(영역 없음)에서는 지금처럼 소속 모두
  const area = activeArea(schema);
  const members = area ? new Set(area.tableIds) : null;
  for (const e of selection) {
    if (e.kind === 'table') out.add(e.id);
    else if (e.kind === 'column') out.add(e.tableId);
    else if (e.kind === 'group') {
      for (const t of schema.tables)
        if (t.groupId === e.id && (members === null || members.has(t.id))) out.add(t.id);
    }
  }
  return [...out];
}
