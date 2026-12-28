// 정렬 보조선 (SPEC-ENGINE-001 T-038, design.md §6.1, REQ-ENG-013).
// 드래그 중인 선택의 경계 상자를 다른 테이블의 왼쪽·가운데·오른쪽(x), 위·가운데·아래(y)와 비교한다.
// 허용 거리(화면 4px를 월드로 바꾼 값) 이내에서 가장 가까운 것에 축마다 따로 붙이고, 붙인 좌표에 보조선 하나를 둔다.
// 비교 대상은 호출하는 쪽이 화면에 보이는 테이블로 한정해 넘긴다. 순수 계산이다.
import type { Rect } from '../render/render-data/tables.js';

// @MX:NOTE: [AUTO] 보조선 표시·붙이기 거리 4 CSS px(design.md §6.1). 월드 허용 거리 = 4 ÷ 배율
export const GUIDE_SNAP_PX = 4;

export interface GuideLine {
  /** x: 세로선(x = at), y: 가로선(y = at) */
  readonly axis: 'x' | 'y';
  readonly at: number;
  /** 선이 덮는 다른 축 구간(움직인 상자와 맞춘 대상들을 모두 덮음) */
  readonly from: number;
  readonly to: number;
}

/** 한 축의 맞춤: 움직이는 상자의 stop번째 기준선(0 왼쪽·위, 1 가운데, 2 오른쪽·아래)을 좌표 at에 맞춘다 */
export interface Alignment {
  readonly at: number;
  readonly stop: 0 | 1 | 2;
}

export interface Snap {
  /** 붙이려고 더할 이동량(월드) */
  readonly dx: number;
  readonly dy: number;
  /** 축별 맞춤(없으면 null). 정확한 좌표가 필요하면 시작 상자의 기준선에서 at까지로 다시 계산한다(부동소수 오차 방지) */
  readonly x: Alignment | null;
  readonly y: Alignment | null;
  readonly guides: readonly GuideLine[];
}

const EPSILON = 1e-6;
const xStops = (r: Rect): [number, number, number] => [r.x, r.x + r.w / 2, r.x + r.w];
const yStops = (r: Rect): [number, number, number] => [r.y, r.y + r.h / 2, r.y + r.h];

/** 한 축에서 가장 가까운 맞춤: [이동량, 맞춤] 또는 null */
function bestAlign(
  moving: readonly number[],
  others: readonly Rect[],
  stops: (r: Rect) => readonly number[],
  tolerance: number,
): [number, Alignment] | null {
  let best: [number, Alignment] | null = null;
  let bestDistance = Infinity;
  for (const r of others) {
    for (const o of stops(r)) {
      for (let k = 0; k < moving.length; k++) {
        const m = moving[k] as number;
        const d = Math.abs(o - m);
        if (d <= tolerance && d < bestDistance) {
          bestDistance = d;
          best = [o - m, { at: o, stop: k as 0 | 1 | 2 }];
        }
      }
    }
  }
  return best;
}

/** 상자의 stop번째 기준선 좌표 */
export function stopOf(r: Rect, axis: 'x' | 'y', stop: 0 | 1 | 2): number {
  return (axis === 'x' ? xStops(r) : yStops(r))[stop];
}

/**
 * 붙인 뒤 맞춰진 좌표마다 보조선 하나. 선은 움직인 상자와 그 좌표에 맞춘 대상들의 다른 축 구간을 모두 덮는다(좌표 오름차순).
 */
function guidesOn(
  axis: 'x' | 'y',
  placed: Rect,
  others: readonly Rect[],
  stops: (r: Rect) => readonly number[],
): GuideLine[] {
  const moving = stops(placed);
  const span = (r: Rect): [number, number] => (axis === 'x' ? [r.y, r.y + r.h] : [r.x, r.x + r.w]);
  const lines = new Map<number, [number, number]>();
  for (const r of others) {
    for (const s of stops(r)) {
      if (!moving.some((m) => Math.abs(s - m) < EPSILON)) continue;
      const [a, b] = span(r);
      const line = lines.get(s) ?? span(placed);
      lines.set(s, [Math.min(line[0], a), Math.max(line[1], b)]);
    }
  }
  return [...lines].sort((p, q) => p[0] - q[0]).map(([at, [from, to]]) => ({ axis, at, from, to }));
}

/** 움직이는 상자를 대상 사각형들에 맞춘다. tolerance는 월드 단위 허용 거리 */
export function computeSnap(moving: Rect, others: Iterable<Rect>, tolerance: number): Snap {
  const list = [...others];
  const x = bestAlign(xStops(moving), list, xStops, tolerance);
  const y = bestAlign(yStops(moving), list, yStops, tolerance);
  const dx = x ? x[0] : 0;
  const dy = y ? y[0] : 0;
  const placed: Rect = { x: moving.x + dx, y: moving.y + dy, w: moving.w, h: moving.h };
  return {
    dx,
    dy,
    x: x ? x[1] : null,
    y: y ? y[1] : null,
    guides: [
      ...(x ? guidesOn('x', placed, list, xStops) : []),
      ...(y ? guidesOn('y', placed, list, yStops) : []),
    ],
  };
}
