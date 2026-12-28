// 겹침 쌍 찾기(SPEC-LAYOUT-001 D-21, SPEC-AGENT-002 design.md §5): 겹침 판정 하나를 erd check(CLI lint.ts, 진단 문장)와
// 겹침 풀이(overlap.ts overlappingTables, 빼내기 대상 표시)가 같이 쓴다. 가벼운 모듈이다: R-tree와 그룹 상자 규칙만 가져온다.
// 루트 진입(index.ts)은 이 모듈을 가져오지 않는다(/layout 진입과 겹침 풀이만, R11).
import { buildPackedRTree } from '../render/spatial-index/rtree.js';
import { groupBoxOf } from './group-box.js';

/** 겹침 판정의 탭 문맥. 배열 번호는 표의 그룹 번호와 같다 */
export interface OverlapPairContext {
  /** 장애물(캔버스 물건) 사각형 [x, y, w, h, …] */
  readonly obstacles?: ArrayLike<number> | undefined;
  /** 장애물마다 1 = 뒤 층. 뒤 층 물건이 표를 통째로 감싸면 그 표와는 겹침이 아니다(영역 바탕, D8) */
  readonly obstacleBack?: ArrayLike<number> | undefined;
  /** 그룹마다 1 = 접힘. 접힌 그룹 소속은 보지 않는다 */
  readonly groupCollapsed?: ArrayLike<number> | undefined;
}

/** 겹침 쌍 종류: 표끼리, 캔버스 물건이 표를 덮음, 소속 아닌 그룹 상자가 표를 덮음 */
export type OverlapPairKind = 'table' | 'object' | 'group';

/**
 * 겹침 쌍 하나. `table`이면 a = 앞 표(a < t), `object`이면 a = 장애물 번호, `group`이면 a = 그룹 번호. t는 덮인(뒤) 표 번호
 */
export type OverlapPairVisitor = (kind: OverlapPairKind, a: number, t: number) => void;

interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** 두 사각형이 겹치는지. 변만 닿으면 거짓(REQ-AG2-011) */
const overlap = (a: Box, b: Box): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
/** a가 b를 통째로 감싸는지(변이 같아도 감쌈) */
const contains = (a: Box, b: Box): boolean =>
  a.x <= b.x && a.y <= b.y && b.x + b.w <= a.x + a.w && b.y + b.h <= a.y + a.h;
const ascending = (a: number, b: number): number => a - b;

// @MX:ANCHOR: [AUTO] 겹침 판정 하나 — erd check 겹침 진단 세 코드(lint.ts), 빼내기 대상 표시(overlappingTables: 편집기 겹침 풀기,
// 배치 요청 실행기, erd layout --fix-overlaps)가 모두 이 함수를 거친다
// @MX:REASON: 검사가 보고한 겹침과 겹침 풀기가 옮기는 표가 같아야 한다(D-21). 부르는 차례는 erd check 진단 차례·상한(OVERLAP_LIMIT)의 계약이다
/**
 * 겹친 쌍을 정해진 차례로 부른다: 표 쌍(뒤 표 t 오름차순, 그 안 앞 표 a 오름차순) → 물건(물건 번호, 그 안 표 번호 오름차순)
 * → 그룹 상자(그룹 번호, 그 안 표 번호 오름차순). 자리 없는 표(NaN)와 접힌 그룹 소속은 보지 않는다. 그룹 상자는 보이는 소속으로 센다
 */
export function forEachOverlap(
  positions: ArrayLike<number>,
  width: ArrayLike<number>,
  height: ArrayLike<number>,
  group: ArrayLike<number> | undefined,
  context: OverlapPairContext,
  visit: OverlapPairVisitor,
): void {
  const n = width.length;
  const box = (t: number): Box => ({
    x: positions[2 * t] as number,
    y: positions[2 * t + 1] as number,
    w: width[t] as number,
    h: height[t] as number,
  });
  const gOf = (t: number) => (group ? (group[t] as number) : -1);
  const live: number[] = [];
  for (let t = 0; t < n; t++) {
    const gi = gOf(t);
    if (
      !Number.isFinite(positions[2 * t] as number) ||
      !Number.isFinite(positions[2 * t + 1] as number)
    )
      continue;
    if (gi >= 0 && (context.groupCollapsed?.[gi] ?? 0) === 1) continue;
    live.push(t);
  }
  const boxes = new Float64Array(live.length * 4);
  live.forEach((t, k) => {
    const b = box(t);
    boxes.set([b.x, b.y, b.x + b.w, b.y + b.h], 4 * k);
  });
  const tree = buildPackedRTree(boxes);
  /** r과 겹치는 보이는 표(번호 오름차순) */
  const hits = (r: Box, keep: (t: number, b: Box) => boolean): number[] => {
    const out: number[] = [];
    for (const j of tree.search(r.x, r.y, r.x + r.w, r.y + r.h)) {
      const t = live[j] as number;
      const b = box(t);
      if (overlap(r, b) && keep(t, b)) out.push(t);
    }
    return out.sort(ascending);
  };

  for (const t of live) {
    for (const a of hits(box(t), (u) => u < t)) visit('table', a, t);
  }
  const obstacles = context.obstacles ?? [];
  for (let o = 0; 4 * o + 3 < obstacles.length; o++) {
    const r: Box = {
      x: obstacles[4 * o] as number,
      y: obstacles[4 * o + 1] as number,
      w: obstacles[4 * o + 2] as number,
      h: obstacles[4 * o + 3] as number,
    };
    const isBack = (context.obstacleBack?.[o] ?? 0) === 1;
    for (const t of hits(r, (_, b) => !(isBack && contains(r, b)))) visit('object', o, t);
  }
  const bounds = new Map<number, [number, number, number, number]>();
  for (const t of live) {
    const gi = gOf(t);
    if (gi < 0) continue;
    const b = box(t);
    const s = bounds.get(gi);
    if (s === undefined) bounds.set(gi, [b.x, b.y, b.x + b.w, b.y + b.h]);
    else {
      s[0] = Math.min(s[0], b.x);
      s[1] = Math.min(s[1], b.y);
      s[2] = Math.max(s[2], b.x + b.w);
      s[3] = Math.max(s[3], b.y + b.h);
    }
  }
  for (const gi of [...bounds.keys()].sort(ascending)) {
    const [l, top, r, bottom] = bounds.get(gi) as [number, number, number, number];
    const gb = groupBoxOf(l, top, r, bottom);
    for (const t of hits(gb, (u) => gOf(u) !== gi)) visit('group', gi, t);
  }
}
