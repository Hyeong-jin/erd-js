// 관계선 줄기 묶기와 통로 (SPEC-ENGINE-001 T-071·T-076·T-077, design.md §3.4 "줄기 묶기"·"꺾임 여유"·"옆면 공간과 통로 배정"·"좁은 틈", D-12, D-16, D-17).
// 양 끝 테이블이 같은 관계들(한 옆면 쌍, 또는 한 테이블의 자기 참조)을 함께 받아 경로를 정한다. 통로 거리 o와 순번은 옆면 공간 배정
// (side-space.ts)이 정해 넘긴다. 경로는 두 사각형, 그 사이 관계, 받은 o·순번만으로 정한다(이력 없음).
//  - 넓은 틈 규칙: 통로 x = 기준 옆면 ± o. 기준 옆면은 마주 보기면 부모 옆면, ㄷ자면 더 바깥 옆면(같으면 부모), 자기 참조면 오른쪽 옆면.
//  - 좁은 틈 규칙: 마주 보는 두 테이블의 틈 g가 문턱(관계마다 o + c의 최댓값)보다 작으면, 그 옆면 쌍의 줄기 k개를
//    왼쪽 테이블에서 나가는 줄기(그 옆면 공간 순번 오름차순), 오른쪽 테이블에서 나가는 줄기(내림차순) 순으로 틈 안에 고르게 둔다.
// 줄기 = 부모 테이블·부모 도킹 행·나가는 쪽·선 모양·통로 기준이 같은 관계들. 순수 계산만 둔다(REQ-ENG-024).
import type { Segment } from '../render-data/edges.js';
import type { Rect } from '../render-data/tables.js';
import { facingSide, loopSide, routeFacing, routeLoop, type DockSide } from './route.js';
import { slotKey } from './side-space.js';

/** 관계 하나의 경로 입력 */
export interface BundleInput {
  readonly id: string;
  readonly parentTableId: string;
  readonly childTableId: string;
  /** 부모 도킹 행 키(테이블#컬럼). 줄기 묶기의 기준 */
  readonly parentDock: string;
  readonly p: Rect;
  readonly c: Rect;
  /** 도킹 행 세로 중심(월드) */
  readonly parentY: number;
  readonly childY: number;
  /** 통로 거리 o: 기준 옆면에서 세로 통로까지(옆면 공간 배정, side-space.ts) */
  readonly offset: number;
  /** 옆면 공간 순번(좁은 틈 통로 순서) */
  readonly rank: number;
  /** 자식 쪽 최소 길이 c = 자식 끝 기호 끝 거리 + 12 */
  readonly childMin: number;
  /** 비식별 관계(점선) */
  readonly dashed: boolean;
  /** 옆면 고정으로 정한 ㄷ자·자기 참조의 나가는 쪽(SPEC-REL-001 design.md §10.3). 없으면 자동 */
  readonly loop?: DockSide | undefined;
}

/** 경로 규칙: 넓은 틈 마주 보기, 좁은 틈 마주 보기, ㄷ자, 자기 참조 */
export type RouteRule = 'wide' | 'narrow' | 'loop' | 'self';

export interface BundleRoute {
  readonly id: string;
  readonly segments: Segment[];
  readonly parentSide: DockSide;
  readonly childSide: DockSide;
  /** 줄기 열쇠: 같은 값이면 한 줄기(통로를 함께 쓴다) */
  readonly trunk: string;
  readonly rule: RouteRule;
}

/** 줄기 위의 갈림점: 그 점을 지나는 관계(입력 순서). 첫 관계가 기호 주인이다 */
export interface Junction {
  readonly x: number;
  readonly y: number;
  readonly relationships: readonly string[];
}

/** 좁은 틈 문턱: 관계마다 넓은 틈 규칙이 요구하는 틈(o + c)의 최댓값 */
export function narrowThreshold(rels: readonly BundleInput[]): number {
  let need = 0;
  for (const r of rels) need = Math.max(need, r.offset + r.childMin);
  return need;
}

const trunkKey = (r: BundleInput, side: DockSide, ref: string): string =>
  slotKey(r.parentDock, side, r.dashed, ref);

// @MX:ANCHOR: [AUTO] 줄기 묶기 경로 — 렌더링 데이터의 관계선 쓰기(처음 만들기, 드래그 이동, 관계 추가·삭제, 보기 변경)가 모두 거친다
// @MX:REASON: 통로 x가 연결되지 않은 테이블 위치에 기대면 드래그 부분 갱신(REQ-ENG-007)이 깨지고, 좁은 틈 판정에 이력을 두면 같은 모델이 다른 그림을 낸다(D-16)
/**
 * 양 끝 테이블이 같은 관계들(한 옆면 쌍)의 경로. 입력 순서대로 돌려준다.
 * 자기 참조는 관계마다 따로 정한다(통로 기준은 오른쪽 옆면).
 */
export function routeBundle(rels: readonly BundleInput[]): BundleRoute[] {
  const out = new Map<string, BundleRoute>();
  const facing: { r: BundleInput; side: DockSide }[] = [];
  for (const r of rels) {
    if (r.parentTableId === r.childTableId) {
      const s = r.loop ?? 1;
      const laneX = (s === 1 ? r.p.x + r.p.w : r.p.x) + s * r.offset;
      const route = routeLoop(r.p, r.c, r.parentY, r.childY, s, laneX);
      out.set(r.id, { id: r.id, ...route, trunk: trunkKey(r, s, 'p'), rule: 'self' });
      continue;
    }
    const side = facingSide(r.p, r.c);
    if (side !== null) {
      facing.push({ r, side });
      continue;
    }
    // ㄷ자: 기준 옆면은 더 바깥 옆면, 같으면 부모 옆면. 자식이 더 바깥이면 통로가 그 자식 위치에 기대므로 자식마다 따로 묶는다
    const loop = r.loop ?? loopSide(r.p, r.c);
    const pEdge = loop === 1 ? r.p.x + r.p.w : r.p.x;
    const cEdge = loop === 1 ? r.c.x + r.c.w : r.c.x;
    const parentOuter = loop === 1 ? pEdge >= cEdge : pEdge <= cEdge;
    const base = parentOuter ? pEdge : cEdge;
    const route = routeLoop(r.p, r.c, r.parentY, r.childY, loop, base + loop * r.offset);
    const ref = parentOuter ? 'p' : `c:${r.childTableId}`;
    out.set(r.id, { id: r.id, ...route, trunk: trunkKey(r, loop, ref), rule: 'loop' });
  }
  if (facing.length > 0) routeFacingPair(facing, out);
  return rels.map((r) => out.get(r.id) as BundleRoute);
}

/** 마주 보는 옆면 쌍 하나: 넓은 틈 또는 좁은 틈 */
function routeFacingPair(
  facing: readonly { r: BundleInput; side: DockSide }[],
  out: Map<string, BundleRoute>,
): void {
  const first = facing[0] as { r: BundleInput; side: DockSide };
  // 왼쪽 테이블 A, 오른쪽 테이블 B
  const a = first.side === 1 ? first.r.p : first.r.c;
  const b = first.side === 1 ? first.r.c : first.r.p;
  const aRight = a.x + a.w;
  const gap = b.x - aRight;
  if (gap >= narrowThreshold(facing.map((f) => f.r))) {
    for (const { r, side } of facing) {
      const pEdge = side === 1 ? r.p.x + r.p.w : r.p.x;
      const route = routeFacing(r.p, r.c, r.parentY, r.childY, side, pEdge + side * r.offset);
      out.set(r.id, { id: r.id, ...route, trunk: trunkKey(r, side, 'p'), rule: 'wide' });
    }
    return;
  }
  // 좁은 틈: 줄기(통로 기준 = 이 옆면 쌍)마다 통로 하나를 틈 안에 고르게 둔다
  interface Trunk {
    readonly key: string;
    readonly fromLeft: boolean;
    readonly rank: number;
    hasLane: boolean;
  }
  const trunks = new Map<string, Trunk>();
  const keyOf = new Map<string, string>();
  for (const { r, side } of facing) {
    const key = trunkKey(r, side, `n:${r.childTableId}`);
    keyOf.set(r.id, key);
    let t = trunks.get(key);
    if (!t) trunks.set(key, (t = { key, fromLeft: side === 1, rank: r.rank, hasLane: false }));
    if (r.parentY !== r.childY) t.hasLane = true;
  }
  const order = (x: Trunk, y: Trunk): number =>
    x.rank - y.rank || (x.key < y.key ? -1 : x.key > y.key ? 1 : 0);
  const placed = [
    ...[...trunks.values()].filter((t) => t.hasLane && t.fromLeft).sort(order),
    ...[...trunks.values()].filter((t) => t.hasLane && !t.fromLeft).sort((x, y) => order(y, x)),
  ];
  const laneX = new Map<string, number>();
  placed.forEach((t, i) => laneX.set(t.key, aRight + (gap * (i + 1)) / (placed.length + 1)));
  for (const { r, side } of facing) {
    const key = keyOf.get(r.id) as string;
    const route = routeFacing(r.p, r.c, r.parentY, r.childY, side, laneX.get(key) ?? aRight);
    out.set(r.id, { id: r.id, ...route, trunk: key, rule: 'narrow' });
  }
}

/** 점 (x, y)가 수평·수직 선분 위에 있으면 그 점에서 선분이 뻗는 방향(0 오른쪽, 1 왼쪽, 2 아래, 3 위)을 더한다 */
function addDirections(s: Segment, x: number, y: number, dirs: Set<number>): boolean {
  const [x0, y0, x1, y1] = s;
  if (x0 === x1 && y0 === y1) return false;
  if (y0 === y1) {
    if (y !== y0 || x < Math.min(x0, x1) || x > Math.max(x0, x1)) return false;
    if (x < Math.max(x0, x1)) dirs.add(0);
    if (x > Math.min(x0, x1)) dirs.add(1);
    return true;
  }
  if (x0 === x1) {
    if (x !== x0 || y < Math.min(y0, y1) || y > Math.max(y0, y1)) return false;
    if (y < Math.max(y0, y1)) dirs.add(2);
    if (y > Math.min(y0, y1)) dirs.add(3);
    return true;
  }
  return false;
}

/**
 * 한 줄기의 갈림점: 그 줄기 관계들의 선분이 세 방향 이상으로 만나는 점(갈래가 줄기 중간에서 갈라지는 점).
 * 줄기 끝에서 꺾이는 점(두 방향)에는 없다. 각 점을 지나는 관계를 입력 순서로 싣는다
 */
export function findJunctions(
  members: readonly { readonly id: string; readonly segments: readonly Segment[] }[],
): Junction[] {
  if (members.length < 2) return [];
  const seen = new Set<string>();
  const out: Junction[] = [];
  for (const m of members) {
    for (const s of m.segments) {
      for (const [x, y] of [
        [s[0], s[1]],
        [s[2], s[3]],
      ] as const) {
        const key = `${x},${y}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const dirs = new Set<number>();
        const through: string[] = [];
        for (const n of members) {
          let on = false;
          for (const t of n.segments) if (addDirections(t, x, y, dirs)) on = true;
          if (on) through.push(n.id);
        }
        if (dirs.size >= 3) out.push({ x, y, relationships: through });
      }
    }
  }
  return out;
}
