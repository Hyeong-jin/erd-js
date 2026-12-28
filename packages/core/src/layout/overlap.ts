// 겹침 풀이 엔진과 편집기 선택 배치 (SPEC-LAYOUT-001 REQ-LAY-028·029, design.md §11·§12, D-23·D-24).
// 순수 함수다. 입력을 바꾸지 않고, 옮긴 표의 새 정수 자리를 낸다.
// 루트 진입(index.ts)은 이 모듈을 가져오지 않는다: /layout 진입, 배치 요청 실행기(render/layout-runner.ts)만 가져온다(R11, design.md §14).
import { buildPackedRTree } from '../render/spatial-index/rtree.js';
import { createDynamicIndex } from '../render/spatial-index/dynamic-index.js';
// 그룹 상자 여백(왼·오른·아래 16, 위 48)과 상자 식은 렌더러·배치·erd check와 같은 규칙 하나다(design.md §4.2)
import { GROUP_SIDE, GROUP_TITLE, groupBoxOf } from './group-box.js';
import { forEachOverlap } from './overlap-pairs.js';
import type { OverlapPairContext } from './overlap-pairs.js';
import type { LayoutInput } from './input.js';
import { runSubset } from './layout.js';
import type { LayoutOptions, LayoutResult } from './layout.js';

/** 간격 g(px). "간격 ≥ g" = 두 사각형을 사방으로 g/2씩 넓혔을 때 겹치지 않음 */
export const OVERLAP_GAP = 40;
/** 단위 하나가 보는 자리 수 상한 K(제자리 포함). 단계 상한 = (단위 수 + 그룹 수) × (K + 1) × 3 조회 (§11.4) */
export const OVERLAP_CANDIDATES = 64;

/** push = 밀어내기(고정 덩어리 둘레의 움직일 수 있는 표를 민다), extract = 빼내기(겹친 움직일 수 있는 표를 빼낸다) */
export type OverlapMode = 'push' | 'extract';

/** 그룹·장애물 정보. 배열 번호는 `LayoutInput.cluster`의 그룹 번호와 같다 */
export interface OverlapContext extends OverlapPairContext {
  // obstacles·obstacleBack(뒤 층이 통째로 감싼 표에는 장애물 아님, 겹침 쌍 찾기와 같은 판정)·groupCollapsed(접힌 그룹 소속은
  // 옮기지 않고 장애물도 아님)는 OverlapPairContext에서 온다
  /** 그룹마다 접힌 그룹의 제목 상자 [x, y, w, h](접히지 않았으면 NaN). 장애물이다 */
  readonly groupTitle?: ArrayLike<number> | undefined;
}

export interface OverlapInput extends OverlapContext {
  /** 표마다 [x, y]. 자리가 없으면(NaN) 건너뛴다 */
  readonly positions: ArrayLike<number>;
  readonly width: ArrayLike<number>;
  readonly height: ArrayLike<number>;
  /** 표마다 1 = 움직일 수 있음 */
  readonly movable: ArrayLike<number>;
  /** 표마다 그룹 번호(-1 = 그룹 없음) */
  readonly group?: ArrayLike<number> | undefined;
  /** 표마다 모델 차례(schema.tables 차례). 기본은 배열 번호. 입력 차례를 섞어도 같은 결과를 내게 한다(§11.5) */
  readonly order?: ArrayLike<number> | undefined;
  readonly mode: OverlapMode;
  readonly gap?: number | undefined;
}

export interface OverlapResult {
  /** 표마다 [x, y]. 옮긴 표만 바뀐다 */
  readonly positions: Float64Array;
  /** 옮긴 표 번호(오름차순) */
  readonly moved: number[];
  /** 통째로 옮긴 그룹 번호(대체 자리, spec L22) */
  readonly wholeGroups: number[];
  /** 색인 조회 수(AC-LAY-029 (vi)) */
  readonly steps: number;
  /** 움직일 수 있는 단위 수와 그룹 수(단계 상한 계산용) */
  readonly units: number;
  readonly groups: number;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const overlap = (a: Box, b: Box): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
/** 간격 < d (d = 0이면 겹침) */
const near = (a: Box, b: Box, d: number): boolean =>
  a.x < b.x + b.w + d && b.x < a.x + a.w + d && a.y < b.y + b.h + d && b.y < a.y + a.h + d;
/** 간격 ≤ d */
const within = (a: Box, b: Box, d: number): boolean =>
  a.x <= b.x + b.w + d && b.x <= a.x + a.w + d && a.y <= b.y + b.h + d && b.y <= a.y + a.h + d;
/** a가 b를 통째로 감싼다(변이 같아도 감쌈) */
const contains = (a: Box, b: Box): boolean =>
  a.x <= b.x && a.y <= b.y && b.x + b.w <= a.x + a.w && b.y + b.h <= a.y + a.h;
const union = (a: Box, b: Box): Box => {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    w: Math.max(a.x + a.w, b.x + b.w) - x,
    h: Math.max(a.y + a.h, b.y + b.h) - y,
  };
};
const sign = (v: number): number => (v > 0 ? 1 : v < 0 ? -1 : 0);

const F_TABLE = 0;
const F_BOX = 1;
const F_TITLE = 2;
const F_OBSTACLE = 3;

/** 움직이는 것 하나: 단위(표 하나 또는 상자째 그룹) 또는 통째로 옮기는 그룹 Ĝ */
interface Mover {
  /** P 색인 칸 */
  readonly slot: number;
  /** 단위 번호(Ĝ면 -1) */
  readonly unit: number;
  /** 소속 일부만 움직이는 그룹의 소속 표 단위면 그 그룹(그룹 상자 조건), 아니면 -1 */
  readonly memberOf: number;
  /** Ĝ면 그 그룹 */
  readonly wholeGroup: number;
  /** 함께 움직이는 표 */
  readonly tables: readonly number[];
  /** 지금 사각형(단위 = 표 또는 그룹 상자, Ĝ = 그룹 상자) */
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  /** 원래 사각형(점수의 거리·뒤집힘) */
  readonly ox: number;
  readonly oy: number;
}

interface Neighbor {
  /** 0 = 고정 표(표 번호), 1 = 단위(단위 번호) */
  readonly kind: 0 | 1;
  readonly index: number;
  readonly cx: number;
  readonly cy: number;
}

interface Evaluation {
  readonly valid: boolean;
  readonly colliders: Box[];
  readonly uHits: number[];
  readonly neighbors: Neighbor[];
}

interface Scored {
  readonly x: number;
  readonly y: number;
  readonly key: readonly number[];
  readonly hits: number[];
}

/** 숫자 배열 읽기(범위 안 번호만 부른다) */
const at = (a: ArrayLike<number>, i: number): number => a[i] as number;

/** 이진 힙(작은 키 먼저) */
function createHeap(less: (a: number, b: number) => boolean) {
  const items: number[] = [];
  return {
    get size() {
      return items.length;
    },
    push(v: number) {
      items.push(v);
      let i = items.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (!less(items[i] as number, items[p] as number)) break;
        [items[i], items[p]] = [items[p] as number, items[i] as number];
        i = p;
      }
    },
    pop(): number {
      const top = items[0] as number;
      const last = items.pop() as number;
      if (items.length > 0) {
        items[0] = last;
        let i = 0;
        for (;;) {
          const l = 2 * i + 1;
          const r = l + 1;
          let m = i;
          if (l < items.length && less(items[l] as number, items[m] as number)) m = l;
          if (r < items.length && less(items[r] as number, items[m] as number)) m = r;
          if (m === i) break;
          [items[i], items[m]] = [items[m] as number, items[i] as number];
          i = m;
        }
      }
      return top;
    },
  };
}

// @MX:ANCHOR: [AUTO] 겹침 풀이 엔진 — 편집기 선택 배치(arrangeSelection), 배치 요청 실행기의 'overlaps', M8 CLI --fix-overlaps가 모두 거친다
// @MX:REASON: 간격 40 보장·결정성(입력 차례 무관)·단계 상한(AC-LAY-029)이 이 함수의 대기열 차례·후보 차례·점수 순서에 기댄다
// @MX:WARN: [AUTO] 상태가 많은 반복(F·U·P 색인, 처리 표시, 지움 표시, 그룹 통째 옮김)이 한 함수에 얽혀 있다
// @MX:REASON: 순서를 바꾸면 간격 보장 논증(design.md §11.2 (가)~(마))이 깨진다. 고칠 때는 overlap-resolve.test.ts의 무작위 200 사례를 같이 돌린다
/** 겹침을 푼다(design.md §11). 움직일 수 있는 표만 옮기고, 대체 자리에서만 그룹을 통째로 옮긴다 */
export function resolveOverlaps(input: OverlapInput): OverlapResult {
  const g = input.gap ?? OVERLAP_GAP;
  const n = input.width.length;
  if (input.height.length !== n || input.positions.length !== 2 * n) {
    throw new RangeError('overlap input arrays are inconsistent');
  }
  const pos = Float64Array.from(input.positions);
  const W = (t: number) => input.width[t] as number;
  const H = (t: number) => input.height[t] as number;
  const orderOf = (t: number) => (input.order ? (input.order[t] as number) : t);
  const push = input.mode === 'push';

  // ---- 그룹과 표 ----
  let groupCount = input.groupCollapsed?.length ?? 0;
  const groupOfRaw = (t: number) => (input.group ? (input.group[t] as number) : -1);
  for (let t = 0; t < n; t++) groupCount = Math.max(groupCount, groupOfRaw(t) + 1);
  const collapsed = (gi: number) => (input.groupCollapsed?.[gi] ?? 0) === 1;
  const skip = new Uint8Array(n);
  const groupOf = new Int32Array(n).fill(-1);
  const members: number[][] = Array.from({ length: groupCount }, () => []);
  for (let t = 0; t < n; t++) {
    const gi = groupOfRaw(t);
    if (!Number.isFinite(pos[2 * t] as number) || !Number.isFinite(pos[2 * t + 1] as number)) {
      skip[t] = 1;
      continue;
    }
    if (gi >= 0 && collapsed(gi)) {
      skip[t] = 1;
      continue;
    }
    if (gi >= 0) {
      groupOf[t] = gi;
      (members[gi] as number[]).push(t);
    }
  }
  const movable = (t: number) => skip[t] === 0 && (input.movable[t] as number) === 1;
  const tableBox = (t: number): Box => ({
    x: pos[2 * t] as number,
    y: pos[2 * t + 1] as number,
    w: W(t),
    h: H(t),
  });
  /** 그룹 상자(소속의 지금 자리, 표 `t`는 (tx, ty)에 있다고 봄) */
  const groupBox = (gi: number, t = -1, tx = 0, ty = 0): Box => {
    let l = Infinity;
    let top = Infinity;
    let r = -Infinity;
    let b = -Infinity;
    for (const m of members[gi] as number[]) {
      const x = m === t ? tx : (pos[2 * m] as number);
      const y = m === t ? ty : (pos[2 * m + 1] as number);
      l = Math.min(l, x);
      top = Math.min(top, y);
      r = Math.max(r, x + W(m));
      b = Math.max(b, y + H(m));
    }
    return groupBoxOf(l, top, r, b);
  };
  const movableCount = new Int32Array(groupCount);
  for (let gi = 0; gi < groupCount; gi++) {
    let count = 0;
    for (const m of members[gi] as number[]) if (movable(m)) count++;
    movableCount[gi] = count;
  }
  const hasMembers = (gi: number) => (members[gi] as number[]).length > 0;
  // 소속끼리 겹치는 그룹은 상자째 옮겨도 겹침이 남으므로 단위로 묶지 않고 소속을 하나씩 처리한다
  const selfOverlap = new Uint8Array(groupCount);
  for (let gi = 0; gi < groupCount; gi++) {
    const list = members[gi] as number[];
    for (let a = 0; a < list.length && !selfOverlap[gi]; a++) {
      for (let b = a + 1; b < list.length; b++) {
        if (overlap(tableBox(list[a] as number), tableBox(list[b] as number))) {
          selfOverlap[gi] = 1;
          break;
        }
      }
    }
  }
  const unitGroup = (gi: number) =>
    hasMembers(gi) &&
    movableCount[gi] === (members[gi] as number[]).length &&
    selfOverlap[gi] === 0;
  /** 소속 일부만 움직이는 그룹(상자를 그때그때 계산) */
  const dynamic = (gi: number) => hasMembers(gi) && at(movableCount, gi) > 0 && !unitGroup(gi);

  // ---- 단위 ----
  const unitTables: number[][] = [];
  const unitGroupOf: number[] = [];
  const unitOf = new Int32Array(n).fill(-1);
  for (let gi = 0; gi < groupCount; gi++) {
    if (!unitGroup(gi)) continue;
    for (const m of members[gi] as number[]) unitOf[m] = unitTables.length;
    unitTables.push([...(members[gi] as number[])]);
    unitGroupOf.push(gi);
  }
  for (let t = 0; t < n; t++) {
    if (!movable(t) || at(unitOf, t) >= 0) continue;
    unitOf[t] = unitTables.length;
    unitTables.push([t]);
    unitGroupOf.push(-1);
  }
  const nu = unitTables.length;
  const uX = new Float64Array(nu);
  const uY = new Float64Array(nu);
  const uW = new Float64Array(nu);
  const uH = new Float64Array(nu);
  const uOrder = new Float64Array(nu);
  /** 단위가 소속 일부만 움직이는 그룹의 소속 표면 그 그룹 */
  const uMember = new Int32Array(nu).fill(-1);
  for (let u = 0; u < nu; u++) {
    const tables = unitTables[u] as number[];
    const gi = unitGroupOf[u] as number;
    const b = gi >= 0 ? groupBox(gi) : tableBox(tables[0] as number);
    uX[u] = b.x;
    uY[u] = b.y;
    uW[u] = b.w;
    uH[u] = b.h;
    uOrder[u] = Math.min(...tables.map(orderOf));
    if (gi < 0) {
      const tg = groupOf[tables[0] as number] as number;
      if (tg >= 0 && dynamic(tg)) uMember[u] = tg;
    }
  }
  const uOX = Float64Array.from(uX);
  const uOY = Float64Array.from(uY);
  const unitBox = (u: number): Box => ({ x: at(uX, u), y: at(uY, u), w: at(uW, u), h: at(uH, u) });
  const unitOrig = (u: number): Box => ({
    x: at(uOX, u),
    y: at(uOY, u),
    w: at(uW, u),
    h: at(uH, u),
  });

  // ---- 고정 집합 F ----
  const fKind: number[] = [];
  const fRef: number[] = [];
  const fRect: Box[] = [];
  const fTable = new Int32Array(n).fill(-1);
  for (let t = 0; t < n; t++) {
    if (skip[t] || movable(t)) continue;
    fTable[t] = fRect.length;
    fKind.push(F_TABLE);
    fRef.push(t);
    fRect.push(tableBox(t));
  }
  for (let gi = 0; gi < groupCount; gi++) {
    if (collapsed(gi)) {
      const tb = input.groupTitle;
      const x = tb?.[4 * gi] as number;
      if (tb && Number.isFinite(x)) {
        fKind.push(F_TITLE);
        fRef.push(gi);
        fRect.push({
          x,
          y: tb[4 * gi + 1] as number,
          w: tb[4 * gi + 2] as number,
          h: tb[4 * gi + 3] as number,
        });
      }
      continue;
    }
    if (hasMembers(gi) && movableCount[gi] === 0) {
      fKind.push(F_BOX);
      fRef.push(gi);
      fRect.push(groupBox(gi));
    }
  }
  const obstacles = input.obstacles ?? [];
  for (let o = 0; 4 * o + 3 < obstacles.length; o++) {
    fKind.push(F_OBSTACLE);
    fRef.push(o);
    fRect.push({
      x: obstacles[4 * o] as number,
      y: obstacles[4 * o + 1] as number,
      w: obstacles[4 * o + 2] as number,
      h: obstacles[4 * o + 3] as number,
    });
  }
  const back = (f: number) => (input.obstacleBack?.[fRef[f] as number] ?? 0) === 1;
  const fGroup = (f: number) =>
    fKind[f] === F_TABLE ? (groupOf[fRef[f] as number] as number) : -1;
  const fDead = new Uint8Array(fRect.length);
  const boxesOf = (rects: readonly Box[]) => {
    const out = new Float64Array(rects.length * 4);
    rects.forEach((r, i) => {
      out[4 * i] = r.x;
      out[4 * i + 1] = r.y;
      out[4 * i + 2] = r.x + r.w;
      out[4 * i + 3] = r.y + r.h;
    });
    return out;
  };
  const fTree = buildPackedRTree(boxesOf(fRect));
  const uTree = buildPackedRTree(boxesOf(Array.from({ length: nu }, (_, u) => unitOrig(u))));

  // ---- 놓인 집합 P(칸: 단위 0..nu-1, 통째 옮긴 그룹 nu+그룹) ----
  const slots = nu + groupCount;
  const alive = new Uint8Array(slots);
  const inM = new Uint8Array(slots);
  const slotRect: Box[] = Array.from({ length: slots }, () => ({ x: 0, y: 0, w: 0, h: 0 }));
  const changed: number[] = [];
  const pIndex = createDynamicIndex({
    get count() {
      return slots;
    },
    bounds(s, out) {
      if (!alive[s]) return false;
      const r = slotRect[s] as Box;
      out[0] = r.x;
      out[1] = r.y;
      out[2] = r.x + r.w;
      out[3] = r.y + r.h;
      return true;
    },
    drainChanged(visit) {
      for (const s of changed.splice(0)) visit(s);
      return false;
    },
  });
  /** 칸의 그룹(소속 표 단위면 그 표의 그룹, 아니면 -1) */
  const slotGroup = (s: number) =>
    s < nu && unitGroupOf[s] === -1
      ? (groupOf[(unitTables[s] as number[])[0] as number] as number)
      : -1;

  // ---- 소속 일부만 움직이는 그룹 D ----
  const dList: number[] = [];
  const dAlive = new Uint8Array(groupCount);
  const dBox: Box[] = Array.from({ length: groupCount }, () => ({ x: 0, y: 0, w: 0, h: 0 }));
  for (let gi = 0; gi < groupCount; gi++) {
    if (collapsed(gi) || !dynamic(gi)) continue;
    dList.push(gi);
    dAlive[gi] = 1;
    dBox[gi] = groupBox(gi);
  }
  const groups = Array.from({ length: groupCount }, (_, gi) => gi).filter(
    (gi) => !collapsed(gi) && hasMembers(gi),
  ).length;

  // 아는 모든 사각형의 오른쪽 끝(대체 자리)
  let maxRight = -Infinity;
  for (const r of fRect) maxRight = Math.max(maxRight, r.x + r.w);
  for (let u = 0; u < nu; u++) maxRight = Math.max(maxRight, at(uX, u) + at(uW, u));
  for (const gi of dList) {
    const b = dBox[gi] as Box;
    maxRight = Math.max(maxRight, b.x + b.w);
  }

  let steps = 0;
  const processed = new Uint8Array(nu);
  const queued = new Uint8Array(nu);
  const movedTable = new Uint8Array(n);
  const wholeGroups: number[] = [];

  const moverOf = (u: number): Mover => ({
    slot: u,
    unit: u,
    memberOf: at(uMember, u),
    wholeGroup: -1,
    tables: unitTables[u] as number[],
    x: at(uX, u),
    y: at(uY, u),
    w: at(uW, u),
    h: at(uH, u),
    ox: at(uOX, u),
    oy: at(uOY, u),
  });

  /**
   * 움직이는 것 m을 (px, py)에 둘 때 판정한다. stay = 제자리 판정(F ∪ P와 겹치지 않음, M과 간격 ≥ g)이고 이웃도 모은다.
   * 아니면 후보 판정(F ∪ P와 간격 ≥ g, 빼내기는 U와도). 색인 조회는 F·P·U 한 번씩이다
   */
  function evaluate(m: Mover, px: number, py: number, stay: boolean): Evaluation {
    const S: Box = { x: px, y: py, w: m.w, h: m.h };
    const dx = px - m.x;
    const dy = py - m.y;
    const box = m.memberOf >= 0 ? groupBox(m.memberOf, m.tables[0], px, py) : null;
    const reach = stay ? 2 * g : g;
    const area = box ? union(S, box) : S;
    const [qx0, qy0, qx1, qy1] = [
      area.x - reach,
      area.y - reach,
      area.x + area.w + reach,
      area.y + area.h + reach,
    ];
    let valid = true;
    const colliders: Box[] = [];
    const uHits: number[] = [];
    const neighbors: Neighbor[] = [];
    const conflict = (r: Box, inMoved: boolean): boolean =>
      stay ? overlap(S, r) || (inMoved && near(S, r, g)) : near(S, r, g);
    const boxConflict = (r: Box, inMoved: boolean): boolean =>
      box !== null && (stay ? overlap(box, r) || (inMoved && near(box, r, g)) : near(box, r, g));
    // 후보를 펼 사각형: 제자리면 간격 g 안에 든 것 모두, 후보면 막은 것
    const note = (r: Box, blocked: boolean, nonMember: boolean) => {
      if (stay ? near(S, r, g) || (box !== null && nonMember && near(box, r, g)) : blocked) {
        colliders.push(r);
      }
    };

    steps++;
    for (const f of fTree.search(qx0, qy0, qx1, qy1)) {
      const r = fRect[f] as Box;
      if (fKind[f] === F_TABLE && stay && within(S, r, 2 * g)) {
        const t = fRef[f] as number;
        neighbors.push({ kind: 0, index: t, cx: r.x + r.w / 2, cy: r.y + r.h / 2 });
      }
      if (fDead[f]) continue;
      if (fKind[f] === F_OBSTACLE) {
        let hit = false;
        let close = false;
        for (const t of m.tables) {
          const mr: Box = { x: at(pos, 2 * t) + dx, y: at(pos, 2 * t + 1) + dy, w: W(t), h: H(t) };
          if (back(f) && contains(r, mr)) continue;
          if (stay ? overlap(mr, r) : near(mr, r, g)) hit = true;
          if (near(mr, r, g)) close = true;
        }
        if (hit) valid = false;
        if (stay ? close : hit) colliders.push(r);
        continue;
      }
      // 밀어내기에서 움직이지 않는 표(편집기 선택)와 그 상자는 옮긴 집합 M이다: 제자리도 간격 ≥ g여야 한다(design.md §12)
      const nonMember = fGroup(f) !== m.memberOf || m.memberOf < 0;
      const blocked = conflict(r, push) || (nonMember && boxConflict(r, push));
      if (blocked) valid = false;
      note(r, blocked, nonMember);
    }

    steps++;
    for (const s of pIndex.query(qx0, qy0, qx1, qy1)) {
      if (s === m.slot || !alive[s]) continue;
      const r = slotRect[s] as Box;
      const nonMember = slotGroup(s) !== m.memberOf || m.memberOf < 0;
      const blocked = conflict(r, inM[s] === 1) || (nonMember && boxConflict(r, inM[s] === 1));
      if (blocked) valid = false;
      note(r, blocked, nonMember);
    }

    steps++;
    for (const v of uTree.search(qx0, qy0, qx1, qy1)) {
      if (v === m.unit) continue;
      if (m.wholeGroup >= 0 && uMember[v] === m.wholeGroup) continue;
      const r = unitOrig(v);
      if (stay) {
        if (within(S, r, 2 * g)) {
          neighbors.push({ kind: 1, index: v, cx: r.x + r.w / 2, cy: r.y + r.h / 2 });
        }
        if (!push && !processed[v]) {
          const nonMember = uMember[v] !== m.memberOf || m.memberOf < 0;
          if (near(S, r, g) || (box !== null && nonMember && near(box, r, g))) colliders.push(r);
        }
        continue;
      }
      if (processed[v]) continue;
      const nonMember = uMember[v] !== m.memberOf || m.memberOf < 0;
      const hit = near(S, r, g) || (box !== null && nonMember && near(box, r, g));
      if (!hit) continue;
      uHits.push(v);
      if (!push) {
        valid = false;
        colliders.push(r);
      }
    }

    for (const gi of dList) {
      if (!dAlive[gi] || gi === m.memberOf) continue;
      const b = dBox[gi] as Box;
      const blocked = stay ? overlap(S, b) : near(S, b, g);
      if (blocked) valid = false;
      if (stay ? near(S, b, g) : blocked) colliders.push(b);
    }
    return { valid, colliders, uHits, neighbors };
  }

  /** 지금 자리(처리했으면 놓인 자리)의 가운데 */
  const centerOf = (nb: Neighbor): [number, number] => {
    if (nb.kind === 0) {
      const t = nb.index;
      return [at(pos, 2 * t) + W(t) / 2, at(pos, 2 * t + 1) + H(t) / 2];
    }
    const u = nb.index;
    return [at(uX, u) + at(uW, u) / 2, at(uY, u) + at(uH, u) / 2];
  };

  /** 사각형 r들의 바깥 네 자리(정수 바깥 올림). 그룹 소속이면 그룹 상자 여백만큼 더 떨어진 자리도 */
  function expand(
    m: Mover,
    bx: number,
    by: number,
    rects: readonly Box[],
    out: Map<string, [number, number]>,
  ) {
    const add = (x: number, y: number) => {
      const key = `${x},${y}`;
      if (!out.has(key)) out.set(key, [x, y]);
    };
    const pads = m.memberOf >= 0 ? [0, 1] : [0];
    for (const r of rects) {
      for (const p of pads) {
        add(Math.floor(r.x - g - m.w - p * GROUP_SIDE), by);
        add(Math.ceil(r.x + r.w + g + p * GROUP_SIDE), by);
        add(bx, Math.floor(r.y - g - m.h - p * GROUP_SIDE));
        add(bx, Math.ceil(r.y + r.h + g + p * GROUP_TITLE));
      }
    }
  }

  const better = (a: readonly number[], b: readonly number[]): boolean => {
    for (let i = 0; i < a.length; i++)
      if (a[i] !== b[i]) return (a[i] as number) < (b[i] as number);
    return false;
  };

  /** 유효 후보 가운데 점수가 가장 낮은 자리(상한 K - 1개, 제자리 판정이 K번째) */
  function bestCandidate(m: Mover, first: Evaluation): Scored | null {
    const bx = Math.round(m.x);
    const by = Math.round(m.y);
    const sortByDistance = (list: [number, number][]) =>
      list
        .filter(([x, y]) => !(x === m.x && y === m.y))
        .map(([x, y]) => ({ x, y, d: (x - m.ox) ** 2 + (y - m.oy) ** 2 }))
        .sort((a, b) => a.d - b.d || a.y - b.y || a.x - b.x);
    let budget = OVERLAP_CANDIDATES - 1;
    let best: Scored | null = null;
    const seen = new Set<string>();
    const consider = (x: number, y: number, ev: Evaluation) => {
      if (!ev.valid) return;
      const cx = x + m.w / 2;
      const cy = y + m.h / 2;
      const ocx = m.ox + m.w / 2;
      const ocy = m.oy + m.h / 2;
      let flips = 0;
      for (const nb of first.neighbors) {
        const [nx, ny] = centerOf(nb);
        if (sign(ocx - nb.cx) !== sign(cx - nx)) flips++;
        if (sign(ocy - nb.cy) !== sign(cy - ny)) flips++;
      }
      const key = [push ? ev.uHits.length : 0, (x - m.ox) ** 2 + (y - m.oy) ** 2, flips, y, x];
      if (best === null || better(key, best.key)) best = { x, y, key, hits: ev.uHits };
    };
    const level1 = new Map<string, [number, number]>();
    expand(m, bx, by, first.colliders, level1);
    const blockedAt: { x: number; y: number; colliders: Box[] }[] = [];
    for (const c of sortByDistance([...level1.values()])) {
      if (budget === 0) break;
      budget--;
      seen.add(`${c.x},${c.y}`);
      const ev = evaluate(m, c.x, c.y, false);
      if (ev.valid) consider(c.x, c.y, ev);
      else blockedAt.push({ x: c.x, y: c.y, colliders: ev.colliders });
    }
    if (budget > 0) {
      const level2 = new Map<string, [number, number]>();
      for (const b of blockedAt) expand(m, b.x, b.y, b.colliders, level2);
      for (const c of sortByDistance([...level2.values()])) {
        if (budget === 0) break;
        if (seen.has(`${c.x},${c.y}`)) continue;
        budget--;
        seen.add(`${c.x},${c.y}`);
        const ev = evaluate(m, c.x, c.y, false);
        consider(c.x, c.y, ev);
      }
    }
    return best;
  }

  const queue = createHeap((a, b) => {
    if (uOY[a] !== uOY[b]) return at(uOY, a) < at(uOY, b);
    if (uOX[a] !== uOX[b]) return at(uOX, a) < at(uOX, b);
    return at(uOrder, a) < at(uOrder, b);
  });
  const enqueue = (v: number) => {
    if (processed[v] || queued[v]) return;
    queued[v] = 1;
    queue.push(v);
  };

  /** m을 (px, py)에 놓는다(P에 넣음). moved면 M에도 넣고, 밀어내기면 새 자리에서 부딪친 U 단위를 대기열에 더한다 */
  function place(m: Mover, px: number, py: number, moved: boolean, hits: readonly number[]) {
    const dx = px - m.x;
    const dy = py - m.y;
    for (const t of m.tables) {
      pos[2 * t] = at(pos, 2 * t) + dx;
      pos[2 * t + 1] = at(pos, 2 * t + 1) + dy;
      if (moved && (dx !== 0 || dy !== 0)) movedTable[t] = 1;
    }
    if (m.unit >= 0) {
      uX[m.unit] = px;
      uY[m.unit] = py;
    } else {
      for (const t of m.tables) {
        const u = unitOf[t] as number;
        if (u >= 0) {
          uX[u] = at(uX, u) + dx;
          uY[u] = at(uY, u) + dy;
        }
      }
    }
    alive[m.slot] = 1;
    slotRect[m.slot] = { x: px, y: py, w: m.w, h: m.h };
    changed.push(m.slot);
    if (moved) inM[m.slot] = 1;
    maxRight = Math.max(maxRight, px + m.w);
    if (m.memberOf >= 0) {
      dBox[m.memberOf] = groupBox(m.memberOf);
      const db = dBox[m.memberOf] as Box;
      maxRight = Math.max(maxRight, db.x + db.w);
    }
    if (push && moved) for (const v of hits) enqueue(v);
  }

  /** 그룹 G를 통째로(고정 소속 포함) 한 단위 Ĝ로 옮긴다(§11.3 대체 자리, spec L22) */
  function moveWholeGroup(gi: number) {
    const tables = members[gi] as number[];
    for (const t of tables) {
      if (at(fTable, t) >= 0) fDead[at(fTable, t)] = 1;
      const v = unitOf[t] as number;
      if (v >= 0) {
        processed[v] = 1;
        if (alive[v]) {
          alive[v] = 0;
          changed.push(v);
        }
      }
    }
    dAlive[gi] = 0;
    // 소속끼리 겹치는 그룹은 상대 자리를 그대로 두고 옮기면 그 겹침이 남는다. 먼저 소속끼리만 빼내기로 풀어(고정 소속은 그대로)
    // 상대 자리를 정한 뒤 Ĝ로 옮긴다(design.md §11.1 소속끼리 겹치는 그룹, AC-LAY-031 한 번에 겹침 0)
    if (selfOverlap[gi]) {
      const inner = resolveOverlaps({
        positions: tables.flatMap((t) => [at(pos, 2 * t), at(pos, 2 * t + 1)]),
        width: tables.map(W),
        height: tables.map(H),
        movable: tables.map((t) => (movable(t) ? 1 : 0)),
        order: tables.map(orderOf),
        mode: 'extract',
        gap: g,
      });
      steps += inner.steps;
      for (const k of inner.moved) {
        const t = tables[k] as number;
        pos[2 * t] = at(inner.positions, 2 * k);
        pos[2 * t + 1] = at(inner.positions, 2 * k + 1);
        movedTable[t] = 1;
        // 소속끼리 겹치는 그룹의 소속은 표 하나짜리 단위다. 이웃 가운데(centerOf)가 새 자리를 보게 맞춘다
        const v = unitOf[t] as number;
        if (v >= 0) {
          uX[v] = at(pos, 2 * t);
          uY[v] = at(pos, 2 * t + 1);
        }
      }
    }
    const b = groupBox(gi);
    const m: Mover = {
      slot: nu + gi,
      unit: -1,
      memberOf: -1,
      wholeGroup: gi,
      tables,
      x: b.x,
      y: b.y,
      w: b.w,
      h: b.h,
      ox: b.x,
      oy: b.y,
    };
    const first = evaluate(m, b.x, b.y, true);
    if (first.valid) {
      place(m, b.x, b.y, false, []);
      return;
    }
    const best = bestCandidate(m, first);
    wholeGroups.push(gi);
    if (best) place(m, best.x, best.y, true, best.hits);
    else place(m, Math.ceil(maxRight + g), b.y, true, []);
  }

  // ---- 처음 대기열 ----
  for (let u = 0; u < nu; u++) {
    const S = unitBox(u);
    const memberOf = uMember[u] as number;
    const box = memberOf >= 0 ? groupBox(memberOf) : null;
    const area = box ? union(S, box) : S;
    const d = push ? g : 0;
    const test = (a: Box, r: Box) => (push ? near(a, r, g) : overlap(a, r));
    let seed = false;
    steps++;
    for (const f of fTree.search(
      area.x - d,
      area.y - d,
      area.x + area.w + d,
      area.y + area.h + d,
    )) {
      const r = fRect[f] as Box;
      if (fKind[f] === F_OBSTACLE) {
        if (push) continue;
        for (const t of unitTables[u] as number[]) {
          const mr = tableBox(t);
          if (overlap(mr, r) && !(back(f) && contains(r, mr))) seed = true;
        }
        continue;
      }
      const nonMember = memberOf < 0 || fGroup(f) !== memberOf;
      if (test(S, r) || (box !== null && nonMember && test(box, r))) seed = true;
    }
    if (!push && !seed) {
      steps++;
      for (const v of uTree.search(area.x, area.y, area.x + area.w, area.y + area.h)) {
        if (v === u) continue;
        const r = unitOrig(v);
        const nonMember = memberOf < 0 || uMember[v] !== memberOf;
        if (overlap(S, r) || (box !== null && nonMember && overlap(box, r))) seed = true;
      }
    }
    for (const gi of dList) {
      if (gi === memberOf) continue;
      if (test(S, dBox[gi] as Box)) seed = true;
    }
    if (seed) enqueue(u);
  }

  // ---- 처리 ----
  while (queue.size > 0) {
    const u = queue.pop();
    if (processed[u]) continue;
    processed[u] = 1;
    const m = moverOf(u);
    const first = evaluate(m, m.x, m.y, true);
    if (first.valid) {
      place(m, m.x, m.y, false, []);
      continue;
    }
    const best = bestCandidate(m, first);
    if (best) {
      place(m, best.x, best.y, true, best.hits);
    } else if (m.memberOf >= 0) {
      moveWholeGroup(m.memberOf);
    } else {
      place(m, Math.ceil(maxRight + g), Math.round(m.oy), true, []);
    }
  }

  const moved: number[] = [];
  for (let t = 0; t < n; t++) if (movedTable[t]) moved.push(t);
  return { positions: pos, moved, wholeGroups, steps, units: nu, groups };
}

/**
 * 겹친 표 표시(빼내기 대상 고르기, D-21): 다른 표와 겹침, 장애물이 걸침(뒤 층이 통째로 감싼 것 제외),
 * 소속 아닌 그룹 상자가 덮음. 접힌 그룹 소속과 자리 없는 표는 0. 검사 겹침 코드 셋과 같은 판정 하나(forEachOverlap)를 쓴다
 */
export function overlappingTables(
  positions: ArrayLike<number>,
  width: ArrayLike<number>,
  height: ArrayLike<number>,
  group: ArrayLike<number> | undefined,
  context: OverlapContext = {},
): Uint8Array {
  const out = new Uint8Array(width.length);
  forEachOverlap(positions, width, height, group, context, (kind, a, t) => {
    out[t] = 1;
    if (kind === 'table') out[a] = 1;
  });
  return out;
}

export interface ArrangeOptions extends LayoutOptions, OverlapContext {}

export interface ArrangeResult extends LayoutResult {
  /** 밀어내기 결과(선택 표 + 밀린 표 + 통째 옮긴 그룹 소속이 moved) */
  readonly overlap: OverlapResult;
  /** 밀어내기 전 결과(가운데 맞춘 선택 + 그대로인 나머지) */
  readonly placed: Float32Array;
}

// @MX:NOTE: [AUTO] 편집기 선택 배치(D-24): 선택만 배치 → 표 경계 상자 가운데를 옛 선택 상자 가운데에 맞춤(정수) →
// 선택을 고정으로 두고 같은 탭의 나머지를 밀어내기. 루트 layoutSelection(clearance, 선택 밖 표 그대로)과 계약이 다르다
/**
 * 편집기 선택 배치(design.md §12): 선택한 표만 다시 배치해 옛 선택 상자 가운데에 놓고, 겹치거나 가까운 선택 밖 표를 밀어낸다.
 * 캔버스 물건은 장애물이다(선택 덩어리 자리의 물건은 그대로 겹친 채 둔다). `input`은 그 탭의 표만 담는다
 */
export function arrangeSelection(
  input: LayoutInput,
  selected: readonly number[],
  positions: ArrayLike<number>,
  options: ArrangeOptions = {},
): ArrangeResult {
  const chosenSet = new Set(selected);
  const local = runSubset(input, selected, positions, options, (rects, chosen) => {
    let l = Infinity;
    let t = Infinity;
    let r = -Infinity;
    let b = -Infinity;
    for (const table of chosen) {
      const x = positions[2 * table] as number;
      const y = positions[2 * table + 1] as number;
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      l = Math.min(l, x);
      t = Math.min(t, y);
      r = Math.max(r, x + (input.width[table] as number));
      b = Math.max(b, y + (input.height[table] as number));
    }
    let bw = 0;
    let bh = 0;
    for (const rect of rects) {
      bw = Math.max(bw, rect.x + rect.w);
      bh = Math.max(bh, rect.y + rect.h);
    }
    if (!Number.isFinite(l)) return { x: 0, y: 0 };
    return { x: Math.round((l + r) / 2 - bw / 2), y: Math.round((t + b) / 2 - bh / 2) };
  });
  const n = input.ids.length;
  const movable = new Uint8Array(n);
  for (let i = 0; i < n; i++) movable[i] = chosenSet.has(i) ? 0 : 1;
  const overlapResult = resolveOverlaps({
    positions: local.positions,
    width: input.width,
    height: input.height,
    group: input.cluster,
    movable,
    mode: 'push',
    obstacles: options.obstacles,
    obstacleBack: options.obstacleBack,
    groupCollapsed: options.groupCollapsed,
    groupTitle: options.groupTitle,
  });
  return {
    ...local,
    positions: Float32Array.from(overlapResult.positions),
    overlap: overlapResult,
    placed: Float32Array.from(local.positions),
  };
}
