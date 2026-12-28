// 겹침 풀이 엔진 판정(SPEC-LAYOUT-001 AC-LAY-029 (i)~(viii), design.md §11). 엔진과 따로 셈한다(전부 맞대기, 색인 없음).
// 장면(Scene)은 표·물건·그룹을 담고, 엔진 입력으로 바꾸거나(toInput) 차례를 섞은 사본(shuffled)을 만든다.
import type { OverlapInput, OverlapMode, OverlapResult } from '../../src/layout/overlap.js';
import { OVERLAP_CANDIDATES } from '../../src/layout/overlap.js';

export interface SceneTable {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly movable: boolean;
  readonly group?: number;
}
export interface SceneObstacle {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly back?: boolean;
}
export interface SceneGroup {
  readonly collapsed?: boolean;
  /** 접힌 그룹 제목 상자 */
  readonly title?: { x: number; y: number; w: number; h: number };
}
export interface Scene {
  readonly tables: readonly SceneTable[];
  readonly obstacles?: readonly SceneObstacle[];
  readonly groups?: readonly SceneGroup[];
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
const overlap = (a: Box, b: Box): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const gapAtLeast = (a: Box, b: Box, g: number): boolean =>
  a.x >= b.x + b.w + g || b.x >= a.x + a.w + g || a.y >= b.y + b.h + g || b.y >= a.y + a.h + g;
const contains = (a: Box, b: Box): boolean =>
  a.x <= b.x && a.y <= b.y && b.x + b.w <= a.x + a.w && b.y + b.h <= a.y + a.h;

export function toInput(scene: Scene, mode: OverlapMode, order?: readonly number[]): OverlapInput {
  const n = scene.tables.length;
  const positions = new Float64Array(2 * n);
  scene.tables.forEach((t, i) => {
    positions[2 * i] = t.x;
    positions[2 * i + 1] = t.y;
  });
  const groups = scene.groups ?? [];
  const obstacles = scene.obstacles ?? [];
  return {
    positions,
    width: Float64Array.from(scene.tables, (t) => t.w),
    height: Float64Array.from(scene.tables, (t) => t.h),
    movable: Uint8Array.from(scene.tables, (t) => (t.movable ? 1 : 0)),
    group: Int32Array.from(scene.tables, (t) => t.group ?? -1),
    order: order ? Int32Array.from(order) : undefined,
    obstacles: Float64Array.from(obstacles.flatMap((o) => [o.x, o.y, o.w, o.h])),
    obstacleBack: Uint8Array.from(obstacles, (o) => (o.back ? 1 : 0)),
    groupCollapsed: Uint8Array.from(groups, (g) => (g.collapsed ? 1 : 0)),
    groupTitle: Float64Array.from(
      groups.flatMap((g) =>
        g.title ? [g.title.x, g.title.y, g.title.w, g.title.h] : [NaN, NaN, NaN, NaN],
      ),
    ),
    mode,
  };
}

/** 고정 시드 난수(mulberry32) */
export function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 무작위 장면(AC-LAY-029 (8)): 표 2~60개, 물건 0~5개, 그룹 0~3개(가끔 접힘).
 * 밀어내기는 부분 작업이라 움직일 수 있는 표끼리의 처음 겹침은 풀지 않는다. 그래서 밀어내기 장면은 움직일 수 있는 표를
 * 겹치지 않는 칸(300 × 260)에 두고, 고정 표(선택 덩어리)는 아무 데나 둔다. 빼내기 장면은 모두 아무 데나 둔다
 */
export function randomScene(seed: number, mode: OverlapMode): Scene {
  const rnd = random(seed * 7919 + (mode === 'push' ? 1 : 2));
  const int = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1));
  const count = int(2, 60);
  const groupCount = int(0, 3);
  const groups: SceneGroup[] = Array.from({ length: groupCount }, () =>
    rnd() < 0.2
      ? { collapsed: true, title: { x: int(0, 1500), y: int(0, 1500), w: 160, h: 32 } }
      : {},
  );
  const obstacles: SceneObstacle[] = [];
  const tables: SceneTable[] = [];
  if (mode === 'extract') {
    // 그룹 소속은 그룹 기준점 둘레 칸(260 × 230)에 둔다: 소속끼리는 겹치지 않는다(편집기·배치 결과의 그룹과 같은 꼴).
    // 소속끼리 겹친 그룹은 상자째 옮겨도 겹침이 남으므로 엔진 보장 밖이다(progress.md §E.2 M7 남은 위험)
    const anchors = Array.from({ length: groupCount }, () => [int(0, 1200), int(0, 1000)]);
    const slots = new Array<number>(groupCount).fill(0);
    for (let i = 0; i < count; i++) {
      const group = groupCount > 0 && rnd() < 0.4 ? int(0, groupCount - 1) : undefined;
      let x = int(0, 1500);
      let y = int(0, 1200);
      if (group !== undefined) {
        const k = slots[group] as number;
        slots[group] = k + 1;
        const [ax, ay] = anchors[group] as [number, number];
        x = ax + (k % 3) * 260;
        y = ay + Math.floor(k / 3) * 230;
      }
      tables.push({
        x,
        y,
        w: int(80, 240),
        h: int(50, 200),
        movable: rnd() < 0.7,
        ...(group === undefined ? {} : { group }),
      });
    }
    const objects = int(0, 5);
    for (let o = 0; o < objects; o++) {
      obstacles.push({
        x: int(0, 1500),
        y: int(0, 1200),
        w: int(40, 400),
        h: int(30, 300),
        back: rnd() < 0.5,
      });
    }
    return { tables, obstacles, groups };
  }
  // 밀어내기: 칸 격자(열 8). 그룹은 한 줄 안 이어진 칸 구간(1~3칸)
  const movableCount = Math.max(1, Math.floor(count * 0.6));
  const cols = 8;
  let groupLeft = groupCount;
  let currentGroup: number | undefined;
  let runLeft = 0;
  for (let cell = 0; cell < movableCount; cell++) {
    const col = cell % cols;
    if (runLeft === 0 || col === 0) {
      runLeft = 0;
      currentGroup = undefined;
      if (groupLeft > 0 && rnd() < 0.3) {
        currentGroup = groupCount - groupLeft;
        groupLeft--;
        runLeft = int(1, 3);
      }
    }
    tables.push({
      x: col * 300 + int(0, 40),
      y: Math.floor(cell / cols) * 260 + 60 + int(0, 20),
      w: int(80, 220),
      h: int(50, 160),
      movable: true,
      ...(currentGroup === undefined ? {} : { group: currentGroup }),
    });
    if (runLeft > 0) runLeft--;
  }
  for (let i = movableCount; i < count; i++) {
    tables.push({
      x: int(0, 2400),
      y: int(0, 1600),
      w: int(80, 240),
      h: int(50, 200),
      movable: false,
    });
  }
  // 물건과 접힌 그룹 제목 상자는 칸 격자 아래(움직일 수 있는 표와 처음에 겹치지 않음)
  const bottom = Math.ceil(movableCount / cols) * 260 + 100;
  const objects = int(0, 5);
  for (let o = 0; o < objects; o++) {
    obstacles.push({
      x: int(0, 2000),
      y: bottom + int(0, 600),
      w: int(40, 400),
      h: int(30, 300),
      back: rnd() < 0.5,
    });
  }
  return {
    tables,
    obstacles,
    groups: groups.map((gr) =>
      gr.title ? { ...gr, title: { ...gr.title, y: bottom + gr.title.y } } : gr,
    ),
  };
}

const permutation = (n: number, rnd: () => number): number[] => {
  const p = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [p[i], p[j]] = [p[j] as number, p[i] as number];
  }
  return p;
};

/**
 * 표·물건·그룹 배열의 차례를 섞은 사본. `tableAt[k]` = 사본 k번 표의 원본 번호. 모델 차례(order)는 원본 번호를 그대로 싣는다
 */
export function shuffled(
  scene: Scene,
  seed: number,
): { scene: Scene; tableAt: number[]; order: number[] } {
  const rnd = random(seed);
  const tableAt = permutation(scene.tables.length, rnd);
  const groups = scene.groups ?? [];
  const groupAt = permutation(groups.length, rnd);
  const groupNew = new Map(groupAt.map((old, k) => [old, k]));
  const obstacles = scene.obstacles ?? [];
  const obstacleAt = permutation(obstacles.length, rnd);
  return {
    scene: {
      tables: tableAt.map((i) => {
        const t = scene.tables[i] as SceneTable;
        return t.group === undefined || t.group < 0
          ? t
          : { ...t, group: groupNew.get(t.group) as number };
      }),
      obstacles: obstacleAt.map((i) => obstacles[i] as SceneObstacle),
      groups: groupAt.map((i) => groups[i] as SceneGroup),
    },
    tableAt,
    order: tableAt,
  };
}

const GROUP_SIDE = 16;
const GROUP_TOP = 48;

/** 그룹마다 상자(접히지 않은 그룹, 자리의 소속으로) */
function groupBoxes(scene: Scene, p: ArrayLike<number>): Map<number, Box> {
  const out = new Map<number, Box>();
  const groups = scene.groups ?? [];
  scene.tables.forEach((t, i) => {
    const gi = t.group ?? -1;
    if (gi < 0 || groups[gi]?.collapsed) return;
    const x = p[2 * i] as number;
    const y = p[2 * i + 1] as number;
    const b = out.get(gi);
    const l = Math.min(b ? b.x : Infinity, x);
    const top = Math.min(b ? b.y : Infinity, y);
    const r = Math.max(b ? b.x + b.w : -Infinity, x + t.w);
    const bottom = Math.max(b ? b.y + b.h : -Infinity, y + t.h);
    out.set(gi, { x: l, y: top, w: r - l, h: bottom - top });
  });
  for (const [gi, b] of out) {
    out.set(gi, {
      x: b.x - GROUP_SIDE,
      y: b.y - GROUP_TOP,
      w: b.w + 2 * GROUP_SIDE,
      h: b.h + GROUP_TOP + GROUP_SIDE,
    });
  }
  return out;
}

const skipped = (scene: Scene, i: number): boolean => {
  const gi = scene.tables[i]?.group ?? -1;
  return gi >= 0 && (scene.groups?.[gi]?.collapsed ?? false);
};

/**
 * 움직일 수 있는 표가 든 겹침 수(검사 겹침 코드 셋과 같은 판정): 표끼리, 물건이 표에 걸침(뒤 층이 통째로 감싼 것 제외),
 * 그룹 상자가 소속 아닌 표를 덮음. `movableOf`는 표가 움직일 수 있는지(통째 옮긴 그룹 소속도 참)
 */
export function movableOverlaps(
  scene: Scene,
  p: ArrayLike<number>,
  movableOf: (i: number) => boolean,
): string[] {
  const out: string[] = [];
  const rect = (i: number): Box => ({
    x: p[2 * i] as number,
    y: p[2 * i + 1] as number,
    w: (scene.tables[i] as SceneTable).w,
    h: (scene.tables[i] as SceneTable).h,
  });
  const n = scene.tables.length;
  for (let i = 0; i < n; i++) {
    if (skipped(scene, i)) continue;
    for (let j = i + 1; j < n; j++) {
      if (skipped(scene, j)) continue;
      if ((movableOf(i) || movableOf(j)) && overlap(rect(i), rect(j))) out.push(`table ${i}~${j}`);
    }
    if (!movableOf(i)) continue;
    (scene.obstacles ?? []).forEach((o, k) => {
      if (overlap(o, rect(i)) && !(o.back && contains(o, rect(i)))) out.push(`object ${k}~${i}`);
    });
  }
  const boxes = groupBoxes(scene, p);
  for (const [gi, b] of boxes) {
    const groupMovable = scene.tables.some((t, i) => t.group === gi && movableOf(i));
    for (let i = 0; i < n; i++) {
      if (skipped(scene, i) || scene.tables[i]?.group === gi) continue;
      if ((groupMovable || movableOf(i)) && overlap(b, rect(i))) out.push(`group ${gi}~${i}`);
    }
  }
  return out;
}

/** AC-LAY-029 (i)~(iv)·(vi)·(viii) 판정. 어긋난 것을 글로 모아 돌려준다(빈 배열 = 모두 맞음) */
export function judge(scene: Scene, input: OverlapInput, result: OverlapResult, g = 40): string[] {
  const issues: string[] = [];
  const p = result.positions;
  const n = scene.tables.length;
  const wholeMember = (i: number) => result.wholeGroups.includes(scene.tables[i]?.group ?? -2);
  const moved = new Set(result.moved);
  const rect = (i: number): Box => ({
    x: p[2 * i] as number,
    y: p[2 * i + 1] as number,
    w: (scene.tables[i] as SceneTable).w,
    h: (scene.tables[i] as SceneTable).h,
  });
  // (i) 옮긴 표의 자리는 정수
  for (const i of moved) {
    if (!Number.isInteger(p[2 * i]) || !Number.isInteger(p[2 * i + 1])) issues.push(`(i) ${i}`);
  }
  // (iv) 움직이면 안 되는 표는 입력과 같다(통째 옮긴 그룹 소속은 예외)
  for (let i = 0; i < n; i++) {
    const t = scene.tables[i] as SceneTable;
    const same = p[2 * i] === t.x && p[2 * i + 1] === t.y;
    if (!same && !moved.has(i)) issues.push(`(iv) ${i} 바뀌었는데 moved에 없음`);
    if (!same && !t.movable && !wholeMember(i)) issues.push(`(iv) 고정 ${i} 움직임`);
    if (!same && skipped(scene, i)) issues.push(`(iv) 접힌 소속 ${i} 움직임`);
  }
  // (ii) 옮긴 표마다 다른 표·장애물·소속 아닌 그룹 상자와 간격 ≥ g
  const boxes = groupBoxes(scene, p);
  for (const i of moved) {
    const r = rect(i);
    const t = scene.tables[i] as SceneTable;
    for (let j = 0; j < n; j++) {
      if (j === i || skipped(scene, j)) continue;
      const u = scene.tables[j] as SceneTable;
      // 상자째 함께 옮긴 같은 그룹 소속끼리는 상대 자리가 그대로다(단위 안)
      const together =
        t.group !== undefined &&
        t.group >= 0 &&
        u.group === t.group &&
        (p[2 * i] as number) - t.x === (p[2 * j] as number) - u.x &&
        (p[2 * i + 1] as number) - t.y === (p[2 * j + 1] as number) - u.y;
      if (together) continue;
      if (!gapAtLeast(r, rect(j), g)) issues.push(`(ii) 표 ${i}~${j}`);
    }
    (scene.obstacles ?? []).forEach((o, k) => {
      if (o.back && contains(o, r)) return;
      if (!gapAtLeast(r, o, g)) issues.push(`(ii) 물건 ${k}~${i}`);
    });
    (scene.groups ?? []).forEach((gr, k) => {
      if (gr.collapsed && gr.title && !gapAtLeast(r, gr.title, g))
        issues.push(`(ii) 제목 ${k}~${i}`);
    });
    for (const [gi, b] of boxes) {
      if (scene.tables[i]?.group === gi) continue;
      if (!gapAtLeast(r, b, g)) issues.push(`(ii) 그룹 상자 ${gi}~${i}`);
    }
  }
  // (iii)·(viii) 움직일 수 있는 표가 든 겹침 0(그룹 상자 덮음 포함)
  const movableOf = (i: number) => (scene.tables[i]?.movable ?? false) || wholeMember(i);
  for (const s of movableOverlaps(scene, p, movableOf)) issues.push(`(viii) ${s}`);
  // (vi) 단계 수 상한
  const bound = (result.units + result.groups) * (OVERLAP_CANDIDATES + 1) * 3;
  if (result.steps > bound) issues.push(`(vi) 단계 ${result.steps} > ${bound}`);
  // 밀어내기: 움직이지 않는 표(선택, M)와 간격 g 안에 남은 움직일 수 있는 표가 없다(그룹 없는 쌍, design.md §12)
  if (input.mode === 'push') {
    for (let i = 0; i < n; i++) {
      const t = scene.tables[i] as SceneTable;
      if (!t.movable || skipped(scene, i) || (t.group ?? -1) >= 0) continue;
      for (let j = 0; j < n; j++) {
        const u = scene.tables[j] as SceneTable;
        if (u.movable || skipped(scene, j) || (u.group ?? -1) >= 0) continue;
        if (!gapAtLeast(rect(i), rect(j), g)) issues.push(`(push) ${i}~고정 ${j} 간격`);
      }
    }
  }
  return issues;
}
