// 관계선 직교 경로 한 개의 기하 (SPEC-ENGINE-001 T-024·T-071, design.md §3.4, REQ-ENG-008).
// 끝점은 부모·자식 테이블의 왼쪽 또는 오른쪽 끝, y는 도킹 행 세로 중심(같은 행 비켜 그리기는 T-071에서 없앰 — 줄기 묶기가 대신한다).
//  - 가로 범위가 떨어져 있거나 맞닿아 있으면 마주 보는 옆면끼리 잇는다(마주 보기): 높이가 같으면 한 줄(ㅡ자), 다르면 가로-세로-가로.
//  - 가로 범위가 겹치거나 자기 참조면 같은 옆면으로 나가 돌아오는 ㄷ자. 바깥으로 도는 길이가 짧은 쪽(같으면 오른쪽).
// 세로 통로의 x(laneX)는 줄기 묶기(bundle.ts)가 정해 넘긴다. 테이블을 피해 가지 않는다(양 끝 테이블만 통로 x로 피한다).
// 선분은 관계당 고정 구간 5칸 안에 들어간다(render-data/edges.ts SEGMENTS_PER_EDGE). 길이 0 선분은 뺀다.
import type { Segment } from '../render-data/edges.js';
import type { Rect } from '../render-data/tables.js';

/** 붙는 쪽: 1 = 오른쪽 끝, -1 = 왼쪽 끝 */
export type DockSide = 1 | -1;

/** 붙는 변(네 변에 나눠 붙이기, edges/sides.ts): 1 오른쪽, -1 왼쪽, 2 아래, -2 위 */
export type TableSide = DockSide | 2 | -2;

export interface EdgeRoute<S extends TableSide = DockSide> {
  readonly segments: Segment[];
  readonly parentSide: S;
  readonly childSide: S;
}

const nonEmpty = (segments: Segment[]): Segment[] => {
  const kept = segments.filter((s) => s[0] !== s[2] || s[1] !== s[3]);
  return kept.length > 0 ? kept : segments.slice(0, 1);
};

/** 마주 보기면 부모에서 자식 쪽 방향(1 = 자식이 오른쪽), 가로 범위가 겹치면 null(ㄷ자). 맞닿음(틈 0)도 마주 보기다 */
export function facingSide(p: Rect, c: Rect): DockSide | null {
  if (c.x >= p.x + p.w) return 1;
  if (c.x + c.w <= p.x) return -1;
  return null;
}

/** ㄷ자가 나가는 쪽: 바깥으로 도는 길이가 짧은 쪽, 같으면 오른쪽(나가는 거리는 양쪽에 같아 비교에서 빠진다) */
export function loopSide(p: Rect, c: Rect): DockSide {
  const pRight = p.x + p.w;
  const cRight = c.x + c.w;
  const right = 2 * Math.max(pRight, cRight) - pRight - cRight;
  const left = p.x + c.x - 2 * Math.min(p.x, c.x);
  return right <= left ? 1 : -1;
}

/** 마주 보기 경로: 부모 옆면 → 통로 x → 자식 옆면. 높이가 같으면 ㅡ자(통로 없음) */
export function routeFacing(
  p: Rect,
  c: Rect,
  parentY: number,
  childY: number,
  side: DockSide,
  laneX: number,
): EdgeRoute {
  const px = side === 1 ? p.x + p.w : p.x;
  const cx = side === 1 ? c.x : c.x + c.w;
  const childSide: DockSide = side === 1 ? -1 : 1;
  if (parentY === childY) {
    return { segments: [[px, parentY, cx, childY]], parentSide: side, childSide };
  }
  return {
    segments: nonEmpty([
      [px, parentY, laneX, parentY],
      [laneX, parentY, laneX, childY],
      [laneX, childY, cx, childY],
    ]),
    parentSide: side,
    childSide,
  };
}

/** ㄷ자 경로(자기 참조 포함): 같은 옆면으로 나가 통로 x에서 돌아온다 */
export function routeLoop(
  p: Rect,
  c: Rect,
  parentY: number,
  childY: number,
  side: DockSide,
  laneX: number,
): EdgeRoute {
  const px = side === 1 ? p.x + p.w : p.x;
  const cx = side === 1 ? c.x + c.w : c.x;
  return {
    segments: nonEmpty([
      [px, parentY, laneX, parentY],
      [laneX, parentY, laneX, childY],
      [laneX, childY, cx, childY],
    ]),
    parentSide: side,
    childSide: side,
  };
}
