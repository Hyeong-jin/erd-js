// 다른 테이블에 가려진 관계선의 우회 경로 (2026-12-22 사용자 결정 "관계선 우회 1단계", SPEC-REL-001 design.md §10.6). 순수 계산만 둔다(REQ-ENG-024).
// 가로-세로-가로(선분 3) 또는 가로-세로-가로-세로-가로(선분 5)만 찾는다. 그 안에서 피할 수 없으면 null이고, 부르는 쪽은 자동 경로를 그대로 그린다.
// 후보 자리는 테이블 변에서 여유만큼 떨어진 줄뿐이라, 같은 배치에서는 늘 같은 답이 나온다(이력 없음).
import type { Segment } from '../render-data/edges.js';
import type { Rect } from '../render-data/tables.js';
import type { DockSide, EdgeRoute, TableSide } from './route.js';

/** 나란한 선 사이의 간격(월드 px)과 한쪽으로 밀어 볼 횟수 */
const SPREAD = 8;
const SPREAD_STEPS = 6;
/** 이보다 가까이 나란하면 겹친 것으로 본다 */
const TOO_NEAR = 6;

/** 우회 경로를 찾는 범위: 두 테이블을 감싼 상자에서 이만큼 밖까지(월드 px) */
export const DETOUR_PAD = 240;
/** 범위 안의 다른 테이블이 이보다 많으면 찾지 않는다(부르는 쪽이 먼저 센다): 도면을 가로지르는 긴 선이라 오래 걸리고, 5선분으로는 거의 못 피한다 */
export const DETOUR_MAX_NEAR = 200;
/** 꺾임 하나를 이 길이만큼 돌아가는 것과 같게 본다 */
export const BEND_COST = 60;
/** 꺾인 자리 사이의 최소 길이(월드 px). 이보다 짧은 턱은 만들지 않는다 */
export const MIN_JOG = 8;
/** [테이블과의 여유, 끝 길이에서 뺄 값]: 넉넉한 쪽을 먼저 찾고, 없으면 좁은 틈도 쓴다 */
export const TRIES = [
  [12, 0],
  [4, 10],
] as const;

export interface DetourInput {
  readonly p: Rect;
  readonly c: Rect;
  readonly parentY: number;
  readonly childY: number;
  /** 옆면에서 첫 꺾임까지의 최소 길이(끝 기호 + 꺾임 여유) */
  readonly parentStub: number;
  readonly childStub: number;
  /** 자동 경로의 통로 x. 쓸 수 있으면 후보에 넣어 같은 줄기의 다른 선과 모이게 한다 */
  readonly laneX: number | undefined;
  /** 두 끝을 뺀 보이는 테이블(접힌 그룹이면 제목 상자) */
  readonly others: readonly Rect[];
  /** 둘레 그룹 상자의 테두리 선. 지나가도 되지만 나란히 붙으면 선과 헷갈린다(교차 줄이기만 본다) */
  readonly borders?: readonly Segment[];
}

/** 선분이 사각형을 margin만큼 넓힌 안쪽(경계 제외)을 지나는가 */
export function crossesRect(s: Segment, r: Rect, margin = 0): boolean {
  return (
    Math.max(s[0], s[2]) > r.x - margin &&
    Math.min(s[0], s[2]) < r.x + r.w + margin &&
    Math.max(s[1], s[3]) > r.y - margin &&
    Math.min(s[1], s[3]) < r.y + r.h + margin
  );
}

/** 우회 경로가 볼 수 있는 범위. 이 밖의 테이블은 답을 바꾸지 않는다 */
export function detourWindow(p: Rect, c: Rect): Rect {
  const x = Math.min(p.x, c.x) - DETOUR_PAD;
  const y = Math.min(p.y, c.y) - DETOUR_PAD;
  return {
    x,
    y,
    w: Math.max(p.x + p.w, c.x + c.w) + DETOUR_PAD - x,
    h: Math.max(p.y + p.h, c.y + c.h) + DETOUR_PAD - y,
  };
}

/** 한 끝에서 가로로 나가 꺾을 수 있는 자리 하나: 통로 x와 그 줄에서 막히지 않고 오르내릴 수 있는 세로 범위 */
interface Lane {
  readonly x: number;
  readonly lo: number;
  readonly hi: number;
}

/** 우회 경로. 선분 5개 안에서 피할 수 없으면 null. only를 주면 나가는 쪽을 [부모, 자식]으로 고정한다 */
export function findDetour(
  input: DetourInput,
  only?: readonly [DockSide, DockSide],
): EdgeRoute | null {
  const { p, c, parentY, childY } = input;
  const win = detourWindow(p, c);
  const near = input.others.filter((r) => crossesRect([r.x, r.y, r.x + r.w, r.y + r.h], win));
  const rects = p === c ? [p, ...near] : [p, c, ...near];
  for (const [m, cut] of TRIES) {
    const stubs = [input.parentStub - cut, input.childStub - cut] as const;
    const found = search(rects, win, m, stubs, p, c, parentY, childY, input.laneX, only);
    if (found) return found;
  }
  return null;
}

function search(
  rects: readonly Rect[],
  win: Rect,
  m: number,
  stubs: readonly [number, number],
  p: Rect,
  c: Rect,
  parentY: number,
  childY: number,
  laneX: number | undefined,
  only: readonly [DockSide, DockSide] | undefined,
): EdgeRoute | null {
  const xs = new Set<number>();
  const yset = new Set<number>();
  if (laneX !== undefined) xs.add(laneX);
  for (const r of rects) {
    xs.add(r.x - m).add(r.x + r.w + m);
    yset.add(r.y - m).add(r.y + r.h + m);
  }
  for (const side of [1, -1] as const) {
    xs.add((side === 1 ? p.x + p.w : p.x) + side * stubs[0]);
    xs.add((side === 1 ? c.x + c.w : c.x) + side * stubs[1]);
  }

  // 값 순서로 본다: 비용이 같을 때 고르는 줄이 테이블 순서에 기대지 않게
  const ys = [...yset].sort((a, b) => a - b);
  /** 가로줄 ys[k]를 막는 테이블(가로줄마다 한 번만 고른다) */
  const rows: Rect[][] = [];
  /** 통로 x에서 가로줄 ys[k]를 따라 막히지 않고 갈 수 있는 [왼쪽 끝, 오른쪽 끝] */
  const span = (x: number, k: number): readonly [number, number] => {
    const y = ys[k] as number;
    let left = -Infinity;
    let right = Infinity;
    for (const r of (rows[k] ??= rects.filter((q) => y > q.y - m && y < q.y + q.h + m))) {
      if (r.x - m >= x) right = Math.min(right, r.x - m);
      else if (r.x + r.w + m <= x) left = Math.max(left, r.x + r.w + m);
      else return [Infinity, -Infinity];
    }
    return [left, right];
  };

  /** own의 side 옆면에서 높이 y로 나가 꺾을 수 있는 자리들(가까운 순) */
  const lanes = (own: Rect, side: DockSide, y: number, stub: number): Lane[] => {
    const edge = side === 1 ? own.x + own.w : own.x;
    let reach = side === 1 ? win.x + win.w - edge : edge - win.x;
    for (const r of rects) {
      if (r === own || y <= r.y - m || y >= r.y + r.h + m) continue;
      if (side === 1 ? r.x + r.w + m > edge : r.x - m < edge) {
        reach = Math.min(reach, side === 1 ? r.x - m - edge : edge - r.x - r.w - m);
      }
    }
    const out: Lane[] = [];
    for (const x of xs) {
      const d = side * (x - edge);
      if (d < stub || d > reach) continue;
      let lo = win.y;
      let hi = win.y + win.h;
      for (const r of rects) {
        if (x <= r.x - m || x >= r.x + r.w + m) continue;
        if (r.y + r.h + m <= y) lo = Math.max(lo, r.y + r.h + m);
        else if (r.y - m >= y) hi = Math.min(hi, r.y - m);
        else lo = Infinity;
      }
      if (lo <= hi) out.push({ x, lo, hi });
    }
    return out.sort((a, b) => side * (a.x - b.x));
  };

  let best = Infinity;
  let route: EdgeRoute | null = null;
  const take = (cost: number, parentSide: DockSide, childSide: DockSide, at: number[]): void => {
    best = cost;
    const segments: Segment[] = [];
    for (let k = 2; k < at.length; k += 2) {
      segments.push([at[k - 2], at[k - 1], at[k], at[k + 1]] as unknown as Segment);
    }
    route = { segments, parentSide, childSide };
  };
  for (const ps of only ? [only[0]] : ([1, -1] as const)) {
    const px = ps === 1 ? p.x + p.w : p.x;
    const from = lanes(p, ps, parentY, stubs[0]).map((lane) => ({
      ...lane,
      spans: [] as (readonly [number, number])[],
    }));
    for (const cs of from.length === 0 ? [] : only ? [only[1]] : ([1, -1] as const)) {
      const cx = cs === 1 ? c.x + c.w : c.x;
      for (const b of lanes(c, cs, childY, stubs[1])) {
        for (const a of from) {
          const across = Math.abs(a.x - px) + Math.abs(b.x - a.x) + Math.abs(cx - b.x);
          if (across + Math.abs(childY - parentY) + 2 * BEND_COST >= best) continue;
          if (a.x === b.x) {
            // 선분 3: 통로 하나로 두 높이를 잇는다
            if (childY === parentY || childY < a.lo || childY > a.hi) continue;
            take(across + Math.abs(childY - parentY) + 2 * BEND_COST, ps, cs, [
              ...[px, parentY, a.x, parentY],
              ...[a.x, childY, cx, childY],
            ]);
            continue;
          }
          if (Math.abs(a.x - b.x) < MIN_JOG) continue;
          for (let k = 0; k < ys.length; k++) {
            const y = ys[k] as number;
            const up = Math.abs(y - parentY);
            const down = Math.abs(y - childY);
            const cost = across + up + down + 4 * BEND_COST;
            if (cost >= best || up < MIN_JOG || down < MIN_JOG) continue;
            if (y < Math.max(a.lo, b.lo) || y > Math.min(a.hi, b.hi)) continue;
            const [left, right] = (a.spans[k] ??= span(a.x, k));
            if (b.x < left || b.x > right) continue;
            take(cost, ps, cs, [
              ...[px, parentY, a.x, parentY, a.x, y],
              ...[b.x, y, b.x, childY, cx, childY],
            ]);
          }
        }
      }
    }
  }
  return route;
}

/** 이미 놓은 선들. 자리(가로 선분은 y, 세로 선분은 x)로 묶어 두어 나란한 이웃만 비교한다 */
export interface PlacedLines {
  add(segments: readonly Segment[], trunk: string): void;
  /** 다른 줄기의 선과 나란히 겹치는가. 같은 줄기끼리는 겹쳐도 된다(한 줄기로 읽힌다) */
  busy(s: Segment, trunk: string): boolean;
}

export function createPlacedLines(): PlacedLines {
  const strips = new Map<number, { s: Segment; trunk: string }[]>();
  const strip = (s: Segment, by: number): number =>
    s[0] === s[2] ? 2 * Math.floor((s[0] + by) / SPREAD) + 1 : 2 * Math.floor((s[1] + by) / SPREAD);
  return {
    add(segments, trunk) {
      for (const s of segments) {
        const key = strip(s, 0);
        const list = strips.get(key);
        if (list) list.push({ s, trunk });
        else strips.set(key, [{ s, trunk }]);
      }
    },
    busy(s, trunk) {
      for (let key = strip(s, -TOO_NEAR); key <= strip(s, TOO_NEAR); key += 2) {
        if (strips.get(key)?.some((o) => o.trunk !== trunk && overlaps(s, o.s))) return true;
      }
      return false;
    },
  };
}

/** 가로 선분과 세로 선분이 끝이 아닌 곳에서 엇갈리는가 */
export const crossesLine = (a: Segment, b: Segment): boolean => {
  if ((a[0] === a[2]) === (b[0] === b[2])) return false;
  const [v, h] = a[0] === a[2] ? [a, b] : [b, a];
  return (
    v[0] > Math.min(h[0], h[2]) + 1 &&
    v[0] < Math.max(h[0], h[2]) - 1 &&
    h[1] > Math.min(v[1], v[3]) + 1 &&
    h[1] < Math.max(v[1], v[3]) - 1
  );
};

/** 길 하나의 값: 길이와 꺾임 */
export const pathCost = (segments: readonly Segment[]): number =>
  segments.reduce((sum, s) => sum + Math.abs(s[2] - s[0]) + Math.abs(s[3] - s[1]) + BEND_COST, 0);

/** 다른 테이블 옆을 여유 없이 지나는가 */
export const isTight = (segments: readonly Segment[], others: readonly Rect[]): boolean =>
  segments.some((s) => others.some((r) => crossesRect(s, r, TRIES[0][0])));

/** 테이블·그룹 테두리에 붙은 구간: 그 테두리의 자리에서 이만큼 떨어지면 읽기 편하다 */
const BORDER_NEAR = 10;
export const BORDER_GAP = 12;
export const bordersBeside = ({ others, borders = [] }: DetourInput, s: Segment): Segment[] => [
  ...borders.filter((b) => overlaps(s, b, BORDER_NEAR)),
  ...others.filter((r) => crossesRect(s, r, TRIES[0][0])).flatMap(edgesOf),
];
/** 사각형의 네 변 */
export const edgesOf = ({ x, y, w, h }: Rect): Segment[] => [
  [x, y, x + w, y],
  [x + w, y, x + w, y + h],
  [x, y + h, x + w, y + h],
  [x, y, x, y + h],
];

/** 두 선분이 나란히 겹치는가(같은 방향, 간격이 좁고 구간이 겹침) */
export function overlaps(a: Segment, b: Segment, near = TOO_NEAR): boolean {
  // d = 선분이 뻗는 축(0 가로, 1 세로), 다른 축이 자리
  const d = a[0] === a[2] ? 1 : 0;
  if ((b[0] === b[2] ? 1 : 0) !== d) return false;
  const at = 1 - d;
  return (
    Math.abs((a[at] as number) - (b[at] as number)) < near &&
    Math.min(
      Math.max(a[d] as number, a[d + 2] as number),
      Math.max(b[d] as number, b[d + 2] as number),
    ) >
      Math.max(
        Math.min(a[d] as number, a[d + 2] as number),
        Math.min(b[d] as number, b[d + 2] as number),
      )
  );
}

/**
 * 가운데 구간 k의 자리(세로면 x, 가로면 y)를 to로 옮긴 선분들. 방향이 뒤집히거나, 끝 기호 자리가 모자라거나, 테이블에 3 px 안으로
 * 다가가면 null
 */
export function shiftSegment(
  { p, c, others, parentStub, childStub }: DetourInput,
  segments: readonly Segment[],
  k: number,
  to: number,
): Segment[] | null {
  const last = segments.length - 1;
  const at = (segments[k] as Segment)[0] === (segments[k] as Segment)[2] ? 0 : 1;
  const next = segments.map((s) => [...s] as [number, number, number, number]);
  const [before, mid, after] = [next[k - 1], next[k], next[k + 1]] as [
    number[],
    number[],
    number[],
  ];
  before[at + 2] = mid[at] = mid[at + 2] = after[at] = to;
  const fits = next.every((s, i) => {
    const old = segments[i] as Segment;
    // 방향이 뒤집히거나 너무 짧아지면 안 된다
    const turned =
      Math.sign(s[2] - s[0]) !== Math.sign(old[2] - old[0]) ||
      Math.sign(s[3] - s[1]) !== Math.sign(old[3] - old[1]);
    const least =
      i === 0 ? parentStub - TRIES[1][1] : i === last ? childStub - TRIES[1][1] : MIN_JOG;
    return (
      !turned &&
      Math.abs(s[2] - s[0]) + Math.abs(s[3] - s[1]) >= least &&
      !(i === 0 ? others : [p, ...others]).some((r) => r !== c && crossesRect(s, r, 3)) &&
      (i === last || !crossesRect(s, c, 3) || (i === 0 && p === c))
    );
  });
  return fits ? next : null;
}

/**
 * 다른 줄기의 선과 겹친 가운데 구간을 옆으로 민다(2단계). 양 끝 구간은 도킹 행에 붙어 있어 옮기지 않는다.
 * 밀 자리(shiftSegment가 되고 다른 선과 겹치지 않는 곳)가 없으면 그 구간은 그대로다
 */
export function spreadDetour<S extends TableSide>(
  route: EdgeRoute<S>,
  trunk: string,
  placed: PlacedLines,
  inputOf: () => DetourInput,
): EdgeRoute<S> {
  let segments = route.segments;
  const last = segments.length - 1;
  const busy = (s: Segment): boolean => placed.busy(s, trunk);
  if (!segments.some((s, k) => k > 0 && k < last && busy(s))) return route;
  const input = inputOf();
  for (let k = 1; k < last; k++) {
    const s = segments[k] as Segment;
    if (!busy(s)) continue;
    const from = s[0] === s[2] ? s[0] : s[1];
    for (let n = 2; n < 2 * SPREAD_STEPS + 2; n++) {
      const by = (n % 2 === 0 ? 1 : -1) * Math.floor(n / 2) * SPREAD;
      const next = shiftSegment(input, segments, k, from + by);
      if (!next || busy(next[k] as Segment)) continue;
      segments = next;
      break;
    }
  }
  return segments === route.segments ? route : { ...route, segments };
}
