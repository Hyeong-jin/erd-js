// 선 끝 경계 점 순수 모듈 (SPEC-CANVAS-001 design.md §3·§5, REQ-CAN-023, M6).
// 붙은 선 끝은 대상 가운데에서 다른 끝을 향한 반직선이 대상 외곽선과 만나는 점에 그린다. 외곽선은 그리기(셰이더)와 같은 식이다:
// 사각형(테이블·메모·접힌 그룹 제목 상자), 둥근 사각형(모서리 반지름 min(8, 짧은 변/2)), 타원, 마름모,
// 원통(몸통 사각형 + 위·아래 뚜껑 타원, 뚜껑 높이 min(0.15 h, 16)).
// 모델 명령(선 끝 떼기)·렌더 데이터(선 그리기)·누르기 판정이 함께 쓴다. 그래서 모델 값과 사각형만 받고 다른 렌더 모듈을 가져오지 않는다.
// 선 모양(K30): 꺾은선·곡선 길(linePath)도 여기서 두 끝만으로 만든다(꺾는 점을 저장하지 않는다).
import { canvasRouteOf, lineEndRef } from '../model/canvas-objects.js';
import type { CanvasLineObject, CanvasLineRoute, ShapeKind } from '../model/types.js';

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** 선 끝 대상의 외곽(월드). 테이블·메모·접힌 그룹은 'rect' */
export interface TargetBox {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly shape: ShapeKind;
}

/** 대상 ID → 지금 그린 외곽. 없거나 보이지 않으면 null */
export type TargetBoxOf = (id: string) => TargetBox | null;

/** 선분 끝점 둘(월드) */
export interface Segment {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** 가운데 (0, 0)에서 방향 (dx, dy)로 나간 반직선이 반폭 a·반높이 b 사각형 변과 만나는 t */
const rectExit = (a: number, b: number, dx: number, dy: number): number =>
  Math.min(dx === 0 ? Infinity : a / Math.abs(dx), dy === 0 ? Infinity : b / Math.abs(dy));

/** 원점에서 나간 반직선 p = t·d가 가운데 c·반축 (a, b) 타원과 만나는 큰 근 t. 만나지 않으면 −∞ */
function ellipseFar(cx: number, cy: number, a: number, b: number, dx: number, dy: number): number {
  // ((t dx − cx)/a)² + ((t dy − cy)/b)² = 1
  const A = (dx * dx) / (a * a) + (dy * dy) / (b * b);
  const B = -2 * ((dx * cx) / (a * a) + (dy * cy) / (b * b));
  const C = (cx * cx) / (a * a) + (cy * cy) / (b * b) - 1;
  const disc = B * B - 4 * A * C;
  if (A === 0 || disc < 0) return -Infinity;
  return (-B + Math.sqrt(disc)) / (2 * A);
}

// @MX:ANCHOR: [AUTO] 선 끝 경계 점 — 모델 명령(떼어 낸 끝의 마지막 자리), 렌더 데이터(선분·화살촉), 누르기 판정이 같은 점을 쓴다
// @MX:REASON: 세 곳이 다른 식을 쓰면 떼어 낸 끝이 그린 자리에서 튀고, 눌러 고른 선과 보이는 선이 어긋난다(AC-CAN-006·023)
/**
 * 대상 가운데에서 toward 쪽으로 나간 반직선이 외곽선과 만나는 점. toward가 가운데와 같으면 가운데.
 * toward가 대상 안이어도 외곽선 위 점이다(가운데에서 그 점을 지나 나간 곳)
 */
export function boundaryPoint(box: TargetBox, toward: Point): Point {
  const a = box.w / 2;
  const b = box.h / 2;
  const cx = box.x + a;
  const cy = box.y + b;
  const vx = toward.x - cx;
  const vy = toward.y - cy;
  const len = Math.hypot(vx, vy);
  if (len === 0 || a <= 0 || b <= 0) return { x: cx, y: cy };
  const dx = vx / len;
  const dy = vy / len;
  let t: number;
  switch (box.shape) {
    case 'ellipse':
      t = 1 / Math.hypot(dx / a, dy / b);
      break;
    case 'diamond':
      t = 1 / (Math.abs(dx) / a + Math.abs(dy) / b);
      break;
    case 'cylinder': {
      // 몸통(뚜껑 가운데 줄 사이 사각형)과 두 뚜껑 타원의 합집합은 볼록이라, 나가는 점은 세 조각의 먼 교점 가운데 가장 먼 것이다
      const lid = Math.min(0.15 * box.h, 16);
      const half = lid / 2;
      t = rectExit(a, b - half, dx, dy);
      t = Math.max(t, ellipseFar(0, -(b - half), a, half, dx, dy));
      t = Math.max(t, ellipseFar(0, b - half, a, half, dx, dy));
      break;
    }
    case 'rounded': {
      t = rectExit(a, b, dx, dy);
      const R = Math.min(8, 0.5 * Math.min(box.w, box.h));
      const px = Math.abs(t * dx);
      const py = Math.abs(t * dy);
      if (R > 0 && px > a - R && py > b - R) {
        // 모서리 호: 그 사분면 모서리 원(가운데 (a − R, b − R))과 만나는 먼 근
        t = ellipseFar(Math.sign(dx) * (a - R), Math.sign(dy) * (b - R), R, R, dx, dy);
      }
      break;
    }
    default:
      t = rectExit(a, b, dx, dy);
  }
  return { x: cx + t * dx, y: cy + t * dy };
}

const centerOf = (box: TargetBox): Point => ({ x: box.x + box.w / 2, y: box.y + box.h / 2 });

const overlaps = (p: TargetBox, q: TargetBox): boolean =>
  p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h;

/** 선 모양을 읽는 데 쓰는 값: 두 끝과 모양(없으면 직선) */
export type LineShape = Pick<CanvasLineObject, 'from' | 'to'> & {
  readonly route?: CanvasLineRoute | undefined;
};

/** 두 끝의 대상과 겨눌 점(자유 끝은 그 점, 붙은 끝은 대상 가운데). 대상을 찾지 못한 끝이 있으면 null */
interface Ends {
  readonly fromBox: TargetBox | null;
  readonly toBox: TargetBox | null;
  readonly aimFrom: Point;
  readonly aimTo: Point;
}

function resolveEnds(line: LineShape, boxOf: TargetBoxOf): Ends | null {
  const fromRef = lineEndRef(line.from);
  const toRef = lineEndRef(line.to);
  const fromBox = fromRef === null ? null : boxOf(fromRef);
  const toBox = toRef === null ? null : boxOf(toRef);
  if ((fromRef !== null && fromBox === null) || (toRef !== null && toBox === null)) return null;
  const free = (end: CanvasLineObject['from']): Point => end as Point;
  return {
    fromBox,
    toBox,
    aimFrom: fromBox ? centerOf(fromBox) : free(line.from),
    aimTo: toBox ? centerOf(toBox) : free(line.to),
  };
}

/** 직선의 두 끝점. 두 대상이 겹치면 두 가운데를 잇는다(acceptance.md §2) */
function straightEnds(e: Ends): [Point, Point] {
  if (e.fromBox && e.toBox && overlaps(e.fromBox, e.toBox)) return [e.aimFrom, e.aimTo];
  const p0 = e.fromBox ? boundaryPoint(e.fromBox, e.aimTo) : e.aimFrom;
  const p1 = e.toBox ? boundaryPoint(e.toBox, e.aimFrom) : e.aimTo;
  return [p0, p1];
}

/**
 * 선의 그린 끝점 둘. 직선의 붙은 끝은 다른 끝(자유 점이나 대상 가운데)을 향한 경계 점이고, 꺾은선·곡선(K30)은 길의 두 끝(붙은 변 가운데)이다.
 * 두 대상이 겹치면 두 가운데를 잇는다(acceptance.md §2). 대상을 찾지 못한 끝이 있으면 null(그리지 않음)
 */
export function lineSegment(line: LineShape, boxOf: TargetBoxOf): Segment | null {
  if (canvasRouteOf(line) !== 'straight') {
    const path = linePath(line, boxOf);
    if (!path) return null;
    const p0 = path.points[0] as Point;
    const p1 = path.points[path.points.length - 1] as Point;
    return { x0: p0.x, y0: p0.y, x1: p1.x, y1: p1.y };
  }
  const e = resolveEnds(line, boxOf);
  if (!e) return null;
  const [p0, p1] = straightEnds(e);
  return { x0: p0.x, y0: p0.y, x1: p1.x, y1: p1.y };
}

// ── 선 모양(K30): 꺾은선·곡선 길 ──────────────────────────────────────

/** 꺾은선이 붙은 변에서 곧게 나가는 길이(월드 px): 대상 변을 따라 달리지 않게 */
export const ELBOW_STUB = 12;
/** 곡선을 나누는 토막 수(그리기·누르기 판정이 같은 점을 쓴다) */
export const CURVE_SEGMENTS = 24;
/** 곡선 조절점 거리 = 현 길이 × 이 값, [CURVE_MIN, CURVE_MAX]로 자른다(월드 px) */
const CURVE_PULL = 0.4;
const CURVE_MIN = 24;
const CURVE_MAX = 240;

/** 선의 그린 길(월드). points는 두 점 이상, startDir = 첫 토막 방향(처음 → 둘째 점), endDir = 끝 토막 방향(끝 앞 점 → 끝) */
export interface LinePath {
  readonly points: readonly Point[];
  readonly startDir: Point;
  readonly endDir: Point;
}

/** 길의 한 끝: 끝점, 바깥 법선(단위), 대상에 붙었는가 */
interface Port {
  readonly p: Point;
  readonly n: Point;
  readonly attached: boolean;
}

const unit = (from: Point, to: Point): Point => {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const l = Math.hypot(dx, dy);
  return l > 0 ? { x: dx / l, y: dy / l } : { x: 1, y: 0 };
};

/** 가로·세로 가운데 |dx|·|dy| 큰 축의 단위 방향(같으면 가로) */
const axisToward = (from: Point, to: Point): Point => {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (Math.abs(dx) >= Math.abs(dy)) return { x: dx < 0 ? -1 : 1, y: 0 };
  return { x: 0, y: dy < 0 ? -1 : 1 };
};

/**
 * 붙은 끝의 변: 대상 가운데에서 aim 쪽 방향을 대상 크기로 나눠 큰 축의 변(가로 |dx|/반폭 ≥ 세로 |dy|/반높이면 왼·오른 변).
 * 끝점은 그 변 가운데(모든 모양의 외곽선 위다), 법선은 변 바깥
 */
function sidePort(box: TargetBox, aim: Point): Port {
  const c = centerOf(box);
  const a = box.w / 2;
  const b = box.h / 2;
  const vx = aim.x - c.x;
  const vy = aim.y - c.y;
  if (Math.abs(vx) * b >= Math.abs(vy) * a) {
    const s = vx < 0 ? -1 : 1;
    return { p: { x: c.x + s * a, y: c.y }, n: { x: s, y: 0 }, attached: true };
  }
  const s = vy < 0 ? -1 : 1;
  return { p: { x: c.x, y: c.y + s * b }, n: { x: 0, y: s }, attached: true };
}

/** 꺾은선·곡선의 두 끝. 자유 끝 법선은 freeNormal(그 점, 다른 끝 점) */
function routePorts(e: Ends, freeNormal: (p: Point, other: Point) => Point): [Port, Port] {
  const s0 = e.fromBox ? sidePort(e.fromBox, e.aimTo) : null;
  const s1 = e.toBox ? sidePort(e.toBox, e.aimFrom) : null;
  const q0 = s0 ?? { p: e.aimFrom, n: freeNormal(e.aimFrom, s1?.p ?? e.aimTo), attached: false };
  const q1 = s1 ?? { p: e.aimTo, n: freeNormal(e.aimTo, q0.p), attached: false };
  return [q0, q1];
}

const same = (p: Point, q: Point): boolean => p.x === q.x && p.y === q.y;

/** 겹친 점을 빼고, 같은 방향으로 이어지는 가운데 점을 뺀다(되돌아가는 꺾임은 둔다) */
function simplify(points: readonly Point[]): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (last && same(last, p)) continue;
    const prev = out[out.length - 2];
    if (prev && last) {
      const ax = last.x - prev.x;
      const ay = last.y - prev.y;
      const bx = p.x - last.x;
      const by = p.y - last.y;
      if (ax * by - ay * bx === 0 && ax * bx + ay * by > 0) out[out.length - 1] = p;
      else out.push(p);
    } else out.push(p);
  }
  return out;
}

/** 방향 맞춤 벌점: 같은 쪽 0, 직각 100, 반대 1000 */
const turnCost = (dir: Point, want: Point): number => {
  const dot = dir.x * want.x + dir.y * want.y;
  return dot > 0 ? 0 : dot === 0 ? 100 : 1000;
};

/**
 * 꺾은선 점들. 붙은 끝은 법선으로 ELBOW_STUB 나간 점에서 시작·끝난다. 두 짧은 끝 사이를 L(꺾임 하나)이나 가운데를 지나는 Z(꺾임 둘)로 잇고,
 * 나가는 방향·들어오는 방향이 끝 법선과 맞는 것을 고른다(벌점 = 방향 어긋남 + 꺾임 수 × 10)
 */
function elbowPoints(q0: Port, q1: Port): Point[] {
  const s0 = q0.attached
    ? { x: q0.p.x + q0.n.x * ELBOW_STUB, y: q0.p.y + q0.n.y * ELBOW_STUB }
    : q0.p;
  const s1 = q1.attached
    ? { x: q1.p.x + q1.n.x * ELBOW_STUB, y: q1.p.y + q1.n.y * ELBOW_STUB }
    : q1.p;
  const arrive = { x: -q1.n.x, y: -q1.n.y };
  const mx = (s0.x + s1.x) / 2;
  const my = (s0.y + s1.y) / 2;
  const candidates: Point[][] = [
    [s0, { x: s1.x, y: s0.y }, s1],
    [s0, { x: s0.x, y: s1.y }, s1],
    [s0, { x: mx, y: s0.y }, { x: mx, y: s1.y }, s1],
    [s0, { x: s0.x, y: my }, { x: s1.x, y: my }, s1],
  ];
  let best: Point[] = [s0, s1];
  let bestCost = Infinity;
  for (const c of candidates) {
    const pts = simplify(c);
    const cost =
      pts.length < 2
        ? 0
        : turnCost(unit(pts[0] as Point, pts[1] as Point), q0.n) +
          turnCost(unit(pts[pts.length - 2] as Point, pts[pts.length - 1] as Point), arrive) +
          10 * (pts.length - 2);
    if (cost < bestCost) {
      bestCost = cost;
      best = pts;
    }
  }
  return simplify([q0.p, ...best, q1.p]);
}

/** 곡선 점들: 3차 베지에(조절점은 끝마다 법선으로 0.4 × 현 길이, 24~240)를 CURVE_SEGMENTS 토막으로 */
function curvePoints(q0: Port, q1: Port): Point[] {
  const chord = Math.hypot(q1.p.x - q0.p.x, q1.p.y - q0.p.y);
  const k = Math.min(CURVE_MAX, Math.max(CURVE_MIN, CURVE_PULL * chord));
  const c0 = { x: q0.p.x + q0.n.x * k, y: q0.p.y + q0.n.y * k };
  const c1 = { x: q1.p.x + q1.n.x * k, y: q1.p.y + q1.n.y * k };
  const out: Point[] = [q0.p];
  for (let i = 1; i < CURVE_SEGMENTS; i++) {
    const t = i / CURVE_SEGMENTS;
    const u = 1 - t;
    const a = u * u * u;
    const b = 3 * u * u * t;
    const c = 3 * u * t * t;
    const d = t * t * t;
    out.push({
      x: a * q0.p.x + b * c0.x + c * c1.x + d * q1.p.x,
      y: a * q0.p.y + b * c0.y + c * c1.y + d * q1.p.y,
    });
  }
  out.push(q1.p);
  return out;
}

const pathOf = (points: Point[]): LinePath | null => {
  if (points.length < 2) return null;
  return {
    points,
    startDir: unit(points[0] as Point, points[1] as Point),
    endDir: unit(points[points.length - 2] as Point, points[points.length - 1] as Point),
  };
};

// @MX:ANCHOR: [AUTO] 선 길(K30) — 렌더 데이터(토막·화살촉), 누르기 판정·경계(interaction/canvas-object.ts), 선 끝 떼기(lineSegment 경유)가 같은 길을 쓴다
// @MX:REASON: 곳마다 다른 길을 쓰면 보이는 선과 눌러 고르는 선, 떼어 낸 끝 자리가 어긋난다
/**
 * 선의 그린 길. 직선은 lineSegment와 같은 두 점이다. 꺾은선은 붙은 변의 바깥 법선으로 나가는 직교 꺾은선(꺾임 1~2, 붙은 끝 12 짧은 줄),
 * 곡선은 끝 법선으로 당긴 3차 베지에(곡선의 자유 끝 법선은 다른 끝 쪽, 꺾은선의 자유 끝은 |dx|·|dy| 큰 축).
 * 두 대상이 겹치면 두 가운데를 잇는 직선, 대상을 찾지 못한 끝이 있으면 null
 */
export function linePath(line: LineShape, boxOf: TargetBoxOf): LinePath | null {
  const e = resolveEnds(line, boxOf);
  if (!e) return null;
  const route = canvasRouteOf(line);
  if (route === 'straight' || (e.fromBox && e.toBox && overlaps(e.fromBox, e.toBox))) {
    const [p0, p1] = straightEnds(e);
    const dir = unit(p0, p1);
    return { points: [p0, p1], startDir: dir, endDir: dir };
  }
  if (route === 'elbow') return pathOf(elbowPoints(...routePorts(e, axisToward)));
  const [q0, q1] = routePorts(e, unit);
  const points = curvePoints(q0, q1);
  return { points, startDir: q0.n, endDir: { x: 0 - q1.n.x, y: 0 - q1.n.y } };
}

/** 점에서 길까지 거리(월드) */
export function distanceToPath(path: LinePath, x: number, y: number): number {
  let best = Infinity;
  for (let i = 1; i < path.points.length; i++) {
    const a = path.points[i - 1] as Point;
    const b = path.points[i] as Point;
    best = Math.min(best, distanceToSegment({ x0: a.x, y0: a.y, x1: b.x, y1: b.y }, x, y));
  }
  return best;
}

/** 길의 경계 상자(월드) */
export function pathBounds(path: LinePath): { x: number; y: number; w: number; h: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of path.points) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

/** 점에서 선분까지 거리(월드) */
export function distanceToSegment(s: Segment, x: number, y: number): number {
  const vx = s.x1 - s.x0;
  const vy = s.y1 - s.y0;
  const l2 = vx * vx + vy * vy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - s.x0) * vx + (y - s.y0) * vy) / l2));
  return Math.hypot(x - (s.x0 + t * vx), y - (s.y0 + t * vy));
}
