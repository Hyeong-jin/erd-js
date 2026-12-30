// 관계선을 테이블 네 변에 나눠 붙이기 (2026-12-28 사용자 결정, 보기 설정 relationshipSides). 순수 계산만 둔다(REQ-ENG-024).
// 컬럼 행에 붙이면 같은 키에서 나가는 관계의 끝 기호가 한 점에 겹친다. 여기서는 선마다 자리를 따로 준다.
//  - placeEnds: 테이블 하나에 붙는 끝마다 변과 자리. 그 테이블과 상대 테이블들의 사각형만 본다(이력 없음).
//  - routeSides: 두 자리를 잇는 직교 경로(선분 5개 이하).
import type { RelationshipSidePins } from '../../model/types.js';
import type { Segment } from '../render-data/edges.js';
import type { Rect } from '../render-data/tables.js';
import {
  BEND_COST,
  crossesRect,
  detourWindow,
  findDetour,
  isTight,
  MIN_JOG,
  pathCost,
  TRIES,
  type DetourInput,
} from './detour.js';
import type { DockSide, EdgeRoute, TableSide } from './route.js';

/** 끝 사이 간격과 모서리 여유(월드 px). 끝 기호의 폭이 14다 */
const STEP = 20;
const CORNER = 14;
/** 나란한 통로 사이 간격 */
const LANE = 8;
/** 양 끝 테이블을 지나거나 끝에서 거꾸로 나가는 경로: 다른 길이 없을 때만 쓴다 */
const BLOCKED = 1e6;

export interface SideEndInput {
  /** 끝 열쇠(관계 ID와 부모·자식). 상대 자리가 같을 때의 순서이기도 하다 */
  readonly key: string;
  readonly other: Rect;
  /** 자기 참조의 끝. 한 관계의 두 끝(부모, 자식)을 잇달아 넣는다 */
  readonly self: boolean;
}

export interface SideEnd {
  readonly x: number;
  readonly y: number;
  readonly side: TableSide;
  /** 같은 변에서 이 끝보다 먼저 꺾는 끝의 수 */
  readonly rank: number;
  /** 같은 변에 붙은 끝의 수 */
  readonly count: number;
}

/** 축 하나로 본 사각형의 시작과 길이. 좌우 변이면 세로, 위아래 변이면 가로 */
const span = (r: Rect, side: number): [number, number] =>
  Math.abs(side) === 1 ? [r.y, r.h] : [r.x, r.w];

/** 자기 참조가 감싸는 모서리: 오른쪽 위, 오른쪽 아래, 왼쪽 위, 왼쪽 아래 */
const CORNERS = [
  [1, -2],
  [1, 2],
  [-1, -2],
  [-1, 2],
] as const;

/** 상대가 있는 쪽의 변: 더 많이 떨어진 축을 따른다. 겹치면 둘 다 오른쪽 */
function sideToward(r: Rect, o: Rect): TableSide {
  const dx = Math.max(o.x - r.x - r.w, r.x - o.x - o.w);
  const dy = Math.max(o.y - r.y - r.h, r.y - o.y - o.h);
  if (dx < 0 && dy < 0) return 1;
  return dy > dx ? (o.y > r.y ? 2 : -2) : o.x > r.x ? 1 : -1;
}

/** 테이블 하나에 붙는 끝들의 변과 자리 */
export function placeEnds(rect: Rect, ends: readonly SideEndInput[]): Map<string, SideEnd> {
  const out = new Map<string, SideEnd>();
  const on = new Map<TableSide, SideEndInput[]>(([1, -1, 2, -2] as const).map((s) => [s, []]));
  /** 자기 참조의 끝이 붙는 모서리 쪽: 음수면 그 변의 처음, 양수면 끝. 먼저 정한 것이 모서리에 가깝다 */
  const corners = new Map<SideEndInput, number>();
  const center = (e: SideEndInput, side: number): number => {
    const corner = corners.get(e);
    if (corner !== undefined) return corner;
    const [lo, len] = span(e.other, side);
    return lo + len / 2;
  };
  const order = (list: SideEndInput[], side: number): SideEndInput[] =>
    list.sort((a, b) => center(a, side) - center(b, side) || (a.key < b.key ? -1 : 1));
  const room = (side: number): number =>
    1 + Math.max(0, Math.floor((span(rect, side)[1] - 2 * CORNER) / STEP));
  for (const e of ends) if (!e.self) on.get(sideToward(rect, e.other))?.push(e);
  // 자리가 모자란 변은 끝쪽의 선부터 옆 변으로 넘긴다. 상대가 그 옆 변 바깥에 있을 때만
  for (const [side, list] of on) {
    order(list, side);
    const [lo, len] = span(rect, side);
    const across = Math.abs(side) === 1 ? 2 : 1;
    while (list.length > room(side)) {
      const moves = ([-1, 1] as const)
        .map((d) => {
          const e = (d < 0 ? list[0] : list[list.length - 1]) as SideEndInput;
          return { d, e, past: d * (center(e, side) - lo - len / 2) - len / 2 };
        })
        .filter(({ d, past }) => {
          const to = (d * across) as TableSide;
          return past > 0 && (on.get(to)?.length ?? 0) < room(to);
        })
        .sort((a, b) => b.past - a.past);
      const move = moves[0];
      if (!move) break;
      list.splice(list.indexOf(move.e), 1);
      on.get((move.d * across) as TableSide)?.push(move.e);
    }
  }
  // 자기 참조는 덜 붐비는 모서리를 감싼다: 부모 끝은 옆 변, 자식 끝은 위아래 변이라 끝 기호가 겹치지 않는다
  const selves = ends.filter((e) => e.self);
  for (let k = 0; k + 1 < selves.length; k += 2) {
    const load = (sides: readonly TableSide[]): number =>
      sides.reduce((sum, s) => sum + (on.get(s)?.length ?? 0), 0);
    const [beside, above] = CORNERS.reduce((a, b) => (load(b) < load(a) ? b : a));
    [beside, above].forEach((side, role) => {
      const e = selves[k + role] as SideEndInput;
      on.get(side)?.push(e);
      corners.set(e, Math.sign(role === 0 ? above : beside) * (1e9 - k));
    });
  }
  for (const [side, list] of on) {
    if (list.length === 0) continue;
    order(list, side);
    const [lo, len] = span(rect, side);
    const corner = Math.min(CORNER, len / 2);
    const gap = Math.min(STEP, (len - 2 * corner) / Math.max(1, list.length - 1));
    // 원하는 자리: 마주 보는 구간의 가운데(곧은 선이 된다), 없으면 상대 쪽으로 치우친 자리
    const blocks: { sum: number; n: number }[] = [];
    list.forEach((e, k) => {
      const [olo, olen] = span(e.other, side);
      const from = Math.max(lo, olo);
      const to = Math.min(lo + len, olo + olen);
      const toward = corners.get(e);
      const want =
        toward !== undefined
          ? lo + (toward > 0 ? len : 0)
          : to > from
            ? (from + to) / 2
            : lo + len * (olo > lo ? 0.75 : 0.25);
      blocks.push({ sum: want - k * gap, n: 1 });
      // 간격이 모자란 이웃끼리 묶어 원하는 자리의 평균에 둔다
      for (;;) {
        const b = blocks[blocks.length - 1] as { sum: number; n: number };
        const a = blocks[blocks.length - 2];
        if (!a || a.sum / a.n <= b.sum / b.n) break;
        blocks.splice(-2, 2, { sum: a.sum + b.sum, n: a.n + b.n });
      }
    });
    const last = lo + len - corner - gap * (list.length - 1);
    const at = blocks
      .flatMap(({ sum, n }) => Array<number>(n).fill(sum / n))
      .map((v, k) => Math.round(Math.min(Math.max(v, lo + corner), last) + k * gap));
    list.forEach((e, k) => {
      const v = at[k] as number;
      out.set(e.key, {
        x: side === 1 ? rect.x + rect.w : side === -1 ? rect.x : v,
        y: side === 2 ? rect.y + rect.h : side === -2 ? rect.y : v,
        side,
        // 위(왼쪽)로 갈 선은 앞의 것부터, 아래(오른쪽)로 갈 선은 뒤의 것부터 꺾어야 서로 엇갈리지 않는다
        rank: center(e, side) < v ? k : list.length - 1 - k,
        count: list.length,
      });
    });
  }
  return out;
}

const flipRect = (r: Rect): Rect => ({ x: r.y, y: r.x, w: r.h, h: r.w });
const flipSide = (side: TableSide): TableSide =>
  (Math.abs(side) === 1 ? side * 2 : side / 2) as TableSide;
const flipSegments = (list: readonly Segment[]): Segment[] =>
  list.map(([x0, y0, x1, y1]) => [y0, x0, y1, x1]);
const flipEnd = (e: SideEnd): SideEnd => ({
  ...e,
  x: e.y,
  y: e.x,
  side: flipSide(e.side),
});

/** 두 자리를 잇는 경로. a·b의 stub은 변에서 첫 꺾임까지의 최소 길이(끝 기호 + 꺾임 여유) */
export function routeSides(
  p: Rect,
  c: Rect,
  a: SideEnd,
  b: SideEnd,
  aStub: number,
  bStub: number,
): Segment[] {
  // 첫 선분이 가로가 되게 눕혀서 푼다
  if (Math.abs(a.side) === 2) {
    return flipSegments(routeSides(flipRect(p), flipRect(c), flipEnd(a), flipEnd(b), aStub, bStub));
  }
  const flat = Math.abs(b.side) === 1;
  const da = a.side;
  const db = b.side / (flat ? 1 : 2);
  // 마주 보는데 한쪽 변에 이 선뿐이면 그 끝을 상대 높이로 옮겨 곧게 편다
  if (flat && da === -db && a.y !== b.y) {
    const fits = (r: Rect, y: number): boolean => y >= r.y + CORNER && y <= r.y + r.h - CORNER;
    if (a.count === 1 && fits(p, b.y)) a = { ...a, y: b.y };
    else if (b.count === 1 && fits(c, a.y)) b = { ...b, y: a.y };
  }
  let best: Segment[] = [];
  let bestCost = Infinity;
  const consider = (...points: readonly (readonly [number, number])[]): void => {
    const all = [[a.x, a.y] as const, ...points, [b.x, b.y] as const];
    const segments: Segment[] = [];
    for (let k = 1; k < all.length; k++) {
      const [x0, y0] = all[k - 1] as readonly [number, number];
      const [x1, y1] = all[k] as readonly [number, number];
      if (x0 === x1 && y0 === y1) continue;
      segments.push([x0, y0, x1, y1]);
    }
    // 맞닿은 테이블의 두 끝이 한 점이면 길이 없는 경로가 나온다. 그릴 선이 없으므로 돌아가는 길을 고른다
    if (segments.length === 0) return;
    let cost = pathCost(segments);
    for (const s of segments) if (crossesRect(s, p) || crossesRect(s, c)) cost += BLOCKED;
    const [first, end] = [all[1], all[all.length - 2]] as [[number, number], [number, number]];
    const out = da * (first[0] - a.x);
    const back = db * (flat ? end[0] - b.x : end[1] - b.y);
    if (out <= 0 || back <= 0) cost += BLOCKED;
    // 끝 기호가 꺾임에 걸리는 경로는 돌아갈 만하면 피한다
    if (segments.length > 1) cost += 6 * (Math.max(0, aStub - out) + Math.max(0, bStub - back));
    if (cost < bestCost) {
      bestCost = cost;
      best = segments;
    }
  };
  const ax = a.x + da * (aStub + LANE * a.rank);
  const bx = b.x + db * (bStub + LANE * b.rank);
  if (flat) {
    if (a.y === b.y) consider();
    // 통로는 선이 많은 끝에 가까이 둔다: 그 끝의 이웃 통로끼리 벌어진다
    let lane = a.count >= b.count ? ax : bx;
    if (da === db) lane = da * Math.max(da * ax, da * bx);
    else {
      // 마주 보는 틈 안에 든다. 좁으면 가운데
      const [lo, hi] = da === 1 ? [a.x + aStub, b.x - bStub] : [b.x + bStub, a.x - aStub];
      lane = lo > hi ? (a.x + b.x) / 2 : Math.min(Math.max(lane, lo), hi);
    }
    consider([lane, a.y], [lane, b.y]);
  } else consider([b.x, a.y]);
  if (bestCost < BLOCKED) return best;
  const by = b.y + db * (bStub + LANE * b.rank);
  const edges = (lo: 'x' | 'y', len: 'w' | 'h'): number[] => [
    ...[p, c].flatMap((r) => [r[lo] - aStub, r[lo] + r[len] + aStub]),
    p[lo] < c[lo] ? (p[lo] + p[len] + c[lo]) / 2 : (c[lo] + c[len] + p[lo]) / 2,
  ];
  const xs = [ax, ...edges('x', 'w')];
  const ys = edges('y', 'h');
  if (flat) {
    for (const y of ys)
      for (const x of xs)
        for (const end of [bx, ...xs]) consider([x, a.y], [x, y], [end, y], [end, b.y]);
  } else for (const x of xs) for (const y of [by, ...ys]) consider([x, a.y], [x, y], [b.x, y]);
  return best;
}

/** 다른 테이블을 피하는 경로. 두 끝의 자리와 변은 그대로 두고 가운데만 돌아간다. 선분 5개 안에서 피할 수 없으면 null */
export function findSideDetour(
  input: DetourInput,
  route: EdgeRoute<TableSide>,
): EdgeRoute<TableSide> | null {
  const { segments, parentSide, childSide } = route;
  if (Math.abs(parentSide) === 2) {
    const found = findSideDetour(
      {
        ...input,
        p: flipRect(input.p),
        c: flipRect(input.c),
        others: input.others.map(flipRect),
      },
      {
        segments: flipSegments(segments),
        parentSide: flipSide(parentSide),
        childSide: flipSide(childSide),
      },
    );
    return found && { ...route, segments: flipSegments(found.segments) };
  }
  const [ax, ay] = segments[0] as Segment;
  const [, , bx, by] = segments[segments.length - 1] as Segment;
  if (Math.abs(childSide) === 1) {
    return findDetour(
      {
        ...input,
        parentY: ay,
        childY: by,
        laneX: segments.find((s) => s[0] === s[2])?.[0],
      },
      [parentSide as DockSide, childSide as DockSide],
    );
  }
  // 가로로 나가 세로로 들어가는 선: 가로-세로-가로-세로
  const { p, c, others } = input;
  const win = detourWindow(p, c);
  const near = others.filter((r) => crossesRect([r.x, r.y, r.x + r.w, r.y + r.h], win));
  const rects = [p, c, ...near];
  for (const [m, cut] of TRIES) {
    const clear = (s: Segment, own?: Rect): boolean =>
      !rects.some((r) => r !== own && crossesRect(s, r, m));
    const xs = [
      ax + parentSide * input.parentStub,
      ...rects.flatMap((r) => [r.x - m, r.x + r.w + m]),
    ]
      .filter((x) => parentSide * (x - ax) >= input.parentStub - cut && clear([ax, ay, x, ay], p))
      .sort((a, b) => a - b);
    const down = Math.sign(childSide);
    const ys = [by + down * input.childStub, ...rects.flatMap((r) => [r.y - m, r.y + r.h + m])]
      .filter((y) => down * (y - by) >= input.childStub - cut && clear([bx, y, bx, by], c))
      .sort((a, b) => a - b);
    let best = Infinity;
    let found: Segment[] | null = null;
    for (const x of xs) {
      for (const y of ys) {
        const cost =
          Math.abs(x - ax) + Math.abs(y - ay) + Math.abs(bx - x) + Math.abs(by - y) + 3 * BEND_COST;
        if (cost >= best || Math.abs(y - ay) < MIN_JOG || Math.abs(x - bx) < MIN_JOG) continue;
        if (!clear([x, ay, x, y]) || !clear([x, y, bx, y])) continue;
        best = cost;
        found = [
          [ax, ay, x, ay],
          [x, ay, x, y],
          [x, y, bx, y],
          [bx, y, bx, by],
        ];
      }
    }
    if (found) return { ...route, segments: found };
  }
  return null;
}

/** 끝 하나가 붙은 자리 */
export type SidePoint = readonly [side: TableSide, x: number, y: number];

/** 경로의 부모 끝과 자식 끝 */
export const endPoints = ({
  segments,
  parentSide,
  childSide,
}: EdgeRoute<TableSide>): readonly [SidePoint, SidePoint] => {
  const a = segments[0] as Segment;
  const b = segments[segments.length - 1] as Segment;
  return [
    [parentSide, a[0], a[1]],
    [childSide, b[2], b[3]],
  ];
};

/** 변 하나의 자리를 at(0), at(1), … 차례로 보아 처음 나온 빈자리. 없으면 [] */
function freePlace(
  r: Rect,
  side: TableSide,
  taken: readonly SidePoint[],
  at: (n: number) => number,
): SidePoint[] {
  const [lo, len] = span(r, side);
  const flat = Math.abs(side) === 1;
  const busy = taken.filter((t) => t[0] === side).map((t) => t[flat ? 2 : 1]);
  for (let n = 0; n <= len / STEP; n++) {
    const v = Math.round(at(n));
    if (v < lo + CORNER || v > lo + len - CORNER) continue;
    if (busy.some((b) => Math.abs(b - v) < CORNER)) continue;
    const out = side > 0 ? 1 : 0;
    return [flat ? [side, r.x + out * r.w, v] : [side, v, r.y + out * r.h]];
  }
  return [];
}

/** from에서 번갈아 멀어지는 자리들 */
const around =
  (from: number) =>
  (n: number): number =>
    from + (n % 2 ? 1 : -1) * Math.ceil(n / 2) * STEP;

/** 변을 따라 잰 자리(위·왼쪽에서) → 끝. 모서리 여유 안으로 당긴다 */
function pointOn(r: Rect, side: TableSide, along: number): SidePoint {
  const [lo, len] = span(r, side);
  const corner = Math.min(CORNER, len / 2);
  const v = lo + Math.round(Math.min(Math.max(along, corner), len - corner));
  const out = side > 0 ? 1 : 0;
  return Math.abs(side) === 1 ? [side, r.x + out * r.w, v] : [side, v, r.y + out * r.h];
}

/** 마주 보는 변의 상대 끝과 높이(위아래 변이면 가로 위치)를 맞춘 자리. 마주 보지 않거나 모서리를 벗어나면 null */
export function alignedPlace(r: Rect, [side]: SidePoint, to: SidePoint): SidePoint | null {
  if (side !== -to[0]) return null;
  const [lo, len] = span(r, side);
  const v = to[Math.abs(side) === 1 ? 2 : 1];
  return v < lo + CORNER || v > lo + len - CORNER ? null : pointOn(r, side, v - lo);
}

/** 같은 변에서 끝 기호가 닿을 만큼 가까운가 */
export const isCrowded = (a: SidePoint, b: SidePoint): boolean =>
  a[0] === b[0] && Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) < CORNER;

/** 점에서 가장 가까운 변의 자리 */
export function nearestPlace(r: Rect, x: number, y: number): SidePoint {
  const far = { 1: r.x + r.w - x, [-1]: x - r.x, 2: r.y + r.h - y, [-2]: y - r.y };
  // 테이블 밖이면 벗어난 쪽, 안이면 가까운 변
  const side = ([1, -1, 2, -2] as const).reduce((a, b) => (far[b] < far[a] ? b : a));
  return pointOn(r, side, Math.abs(side) === 1 ? y - r.y : x - r.x);
}

const NAMES: Readonly<Record<string, TableSide>> = { right: 1, left: -1, bottom: 2, top: -2 };
const nameOf = (side: TableSide): string =>
  Object.keys(NAMES).find((name) => NAMES[name] === side) as string;
const along = (r: Rect, [side, x, y]: SidePoint): number =>
  Math.abs(side) === 1 ? y - r.y : x - r.x;
/** 구간 k(0부터)의 자리를 재는 축: 세로 구간은 x(1), 가로 구간은 y(2). SidePoint의 색인이다 */
const axisOf = (parentSide: TableSide, k: number): 1 | 2 =>
  (Math.abs(parentSide) === 1) === (k % 2 === 1) ? 1 : 2;

/** 사용자가 정한 두 끝. 값이 없거나 모르는 변이면 null */
export function pinnedEnds(
  p: Rect,
  c: Rect,
  pins: RelationshipSidePins | undefined,
): readonly [SidePoint, SidePoint] | null {
  const [a, b] = [NAMES[pins?.parentSide ?? ''], NAMES[pins?.childSide ?? '']];
  if (!a || !b || pins?.parentAt === undefined || pins.childAt === undefined) return null;
  return [pointOn(p, a, pins.parentAt), pointOn(c, b, pins.childAt)];
}

/** 두 끝과 가운데 구간의 자리로 만든 경로. 끝에서 바깥으로 나가지 않거나 두 테이블을 지나면 null */
export function bentRoute(
  p: Rect,
  c: Rect,
  [a, b]: readonly [SidePoint, SidePoint],
  bends: readonly number[],
): EdgeRoute<TableSide> | null {
  // 구간 k의 자리: 처음은 부모 끝, 마지막은 자식 끝, 가운데는 bends. 이웃한 두 자리가 꺾이는 점 하나를 정한다
  const count = bends.length;
  const straight = count === 0 && Math.abs(a[0]) === Math.abs(b[0]);
  const lines = [
    a[axisOf(a[0], 0)],
    ...bends.map((v, i) => v + (i > 0 && i === count - 1 ? b : a)[axisOf(a[0], i + 1)]),
    ...(straight ? [] : [b[axisOf(b[0], 0)]]),
  ];
  const segments: Segment[] = [];
  let at: readonly [number, number] = [a[1], a[2]];
  for (let k = 0; k < lines.length; k++) {
    const next = lines[k + 1] as number;
    const line = lines[k] as number;
    const to: readonly [number, number] =
      k === lines.length - 1 ? [b[1], b[2]] : axisOf(a[0], k) === 1 ? [line, next] : [next, line];
    segments.push([...at, ...to]);
    at = to;
  }
  const first = segments[0] as Segment;
  const last = segments[segments.length - 1] as Segment;
  const out = (side: TableSide, s: Segment): number =>
    Math.sign(side) * (Math.abs(side) === 1 ? s[2] - s[0] : s[3] - s[1]);
  if (
    segments.length > 5 ||
    segments.some((s) => s[0] !== s[2] && s[1] !== s[3]) ||
    out(a[0], first) <= 0 ||
    out(b[0], last) >= 0 ||
    segments.some((s) => crossesRect(s, p) || crossesRect(s, c))
  ) {
    return null;
  }
  return { segments, parentSide: a[0], childSide: b[0] };
}

/** 그려진 경로를 테이블 기준 값으로. move가 있으면 구간 k를 (x, y)로 옮긴다 */
export function sidePinsOf(
  p: Rect,
  c: Rect,
  route: EdgeRoute<TableSide>,
  move?: { readonly k: number; readonly x: number; readonly y: number },
): RelationshipSidePins {
  const [a, b] = endPoints(route);
  const { segments } = route;
  return {
    parentSide: nameOf(a[0]),
    parentAt: Math.round(along(p, a)),
    childSide: nameOf(b[0]),
    childAt: Math.round(along(c, b)),
    bends: segments.slice(1, -1).map((s, i) => {
      const axis = axisOf(a[0], i + 1);
      const v = move?.k === i + 1 ? (axis === 1 ? move.x : move.y) : (s[axis - 1] as number);
      return Math.round(v - (i > 0 && i === segments.length - 3 ? b : a)[axis]);
    }),
  };
}

/** 사용자가 정한 끝(fixed)을 그 자리에 두고, 너무 가까운 다른 끝을 옆의 빈자리로 비킨다 */
export function makeRoom(
  rect: Rect,
  placed: Map<string, SideEnd>,
  fixed: ReadonlyMap<string, SidePoint>,
): void {
  for (const [key, [side, x, y]] of fixed) {
    const old = placed.get(key);
    if (old) placed.set(key, { ...old, side, x, y });
  }
  const taken = new Map([...placed].map(([k, e]): [string, SidePoint] => [k, [e.side, e.x, e.y]]));
  for (const [key, e] of placed) {
    if (fixed.has(key)) continue;
    const near = [...fixed.values()].some((f) => isCrowded(f, [e.side, e.x, e.y]));
    if (!near) continue;
    const others = [...taken].flatMap(([k, t]) => (k === key ? [] : [t]));
    const [free] = freePlace(rect, e.side, others, around(Math.abs(e.side) === 1 ? e.y : e.x));
    if (!free) continue;
    taken.set(key, free);
    placed.set(key, { ...e, x: free[1], y: free[2] });
  }
}

/** 자기 참조가 감쌀 수 있는 모서리마다 두 끝의 빈자리(모서리에서 가까운 순) */
export const cornerPlaces = (
  r: Rect,
  taken: readonly SidePoint[],
): (readonly [SidePoint, SidePoint])[] =>
  CORNERS.flatMap(([beside, above]) => {
    const near = (side: TableSide, toward: number): SidePoint[] => {
      const [lo, len] = span(r, side);
      return freePlace(r, side, taken, (n) => {
        const inward = CORNER + n * STEP;
        return toward > 0 ? lo + len - inward : lo + inward;
      });
    };
    const [[a], [b]] = [near(beside, above), near(above, beside)];
    return a && b ? [[a, b] as const] : [];
  });

/** 끝 e의 양옆에서 가장 가까운 빈자리 */
export const placesBeside = (
  r: Rect,
  [side, x, y]: SidePoint,
  taken: readonly SidePoint[],
): SidePoint[] =>
  [-1, 1].flatMap((d) =>
    freePlace(r, side, taken, (n) => (Math.abs(side) === 1 ? y : x) + d * (n + 1) * STEP),
  );

/** 변마다 가운데에 가장 가까운 빈자리 하나 */
export function freePlaces(r: Rect, taken: readonly SidePoint[]): SidePoint[] {
  return ([1, -1, 2, -2] as const).flatMap((side) => {
    const [lo, len] = span(r, side);
    return freePlace(r, side, taken, around(lo + len / 2));
  });
}

/**
 * 붙은 변 앞이 막혀 돌아갈 수 없는 선: 한쪽이나 양쪽 끝을 다른 변의 빈자리로 옮겨 피한다. 가장 짧고 덜 꺾이는 것을 고른다.
 * taken은 두 테이블에 붙은 다른 선들의 끝이다
 */
export function findFreeDetour(
  input: DetourInput,
  route: EdgeRoute<TableSide>,
  taken: readonly [readonly SidePoint[], readonly SidePoint[]],
): EdgeRoute<TableSide> | null {
  const [a, b] = endPoints(route);
  let best = Infinity;
  let found: EdgeRoute<TableSide> | null = null;
  const places =
    input.p === input.c
      ? cornerPlaces(input.p, taken[0])
      : [a, ...freePlaces(input.p, taken[0])].flatMap((from) =>
          [b, ...freePlaces(input.c, taken[1])].map((to) => [from, to] as const),
        );
  for (const [from, to] of places) {
    if (from === a && to === b) continue;
    const next = findSideDetour(input, {
      // 경로는 두 끝의 자리만 읽는다
      segments: [[from[1], from[2], to[1], to[2]]],
      parentSide: from[0],
      childSide: to[0],
    });
    if (!next) continue;
    // 자기 참조는 좁은 틈보다 여유 있는 다른 모서리가 낫다
    const tight = input.p === input.c && isTight(next.segments, input.others) ? 300 : 0;
    const cost = pathCost(next.segments) + tight;
    if (cost >= best) continue;
    best = cost;
    found = next;
  }
  return found;
}
