// 자동 배치 파이프라인 (design.md §9.1·§9.2·§9.5, REQ-CORE-022).
//
// 입력 준비 → 연결 묶음 분리(같은 그룹 덩어리 안 관계만), 인접 목록 → 묶음별 배치(A, 예산 초과 묶음은 C)
// → 그룹 덩어리 모으기와 패킹 → 좌표 배열.
// 순수 함수다. DOM을 쓰지 않고, 입력·결과는 문자열 배열·형식 배열·평범한 객체라 Web Worker로 넘길 수 있다.
// 결정성: 같은 입력과 옵션이면 같은 위치를 낸다. 예산이 유한하면 어느 묶음이 C로 가는지는 실행 속도에 따라 달라질 수 있다.
import { defaultNow, resolveBudgets } from './budget.js';
import type { BudgetName, LayoutBudgets } from './budget.js';
import { buildAdjacency, splitComponents } from './graph.js';
// 그룹 덩어리 여백(왼·오른·아래, 위 제목 띠)은 그룹 상자 규칙 하나를 쓴다(design.md §4.2)
import { GROUP_SIDE, GROUP_TITLE } from './group-box.js';
import { degreeGrid } from './grid.js';
import { buildLayoutInput } from './input.js';
import type { LayoutInput, LayoutInputOptions } from './input.js';
import { createWorkspace, layeredComponent } from './layered.js';
import type { Box, LayeredOutcome, LayoutDirection, StageTimes } from './layered.js';
import { aspectDistance, skylinePack } from './pack.js';
import type { Schema } from '../model/types.js';

/**
 * 묶음 배치 경로. A = 계층 배치, B = 힘 기반 배치, C = 격자 배치.
 * B의 묶음 크기 기준은 ∞(design.md §9.1)라 지금은 B를 만드는 경로가 없다. 이후 기준을 정할 때를 위해 타입에만 남긴다.
 */
export type LayoutPath = 'A' | 'B' | 'C';

/** 경로를 고른 이유. sizeThreshold = 크기 기준(정상 경로), budgetExceeded = 예산 초과(대체 경로, C만) */
export type LayoutReason = 'sizeThreshold' | 'budgetExceeded';

/** 연결 묶음 하나의 결과 기록 (design.md §9.5) */
export interface ComponentRecord {
  readonly path: LayoutPath;
  readonly reason: LayoutReason;
  /** 예산 초과일 때 넘긴 예산. 단계 예산이면 단계 이름, 남은 전체 예산이 여유 아래였으면 'total' */
  readonly exceeded?: BudgetName;
  /** 묶음의 테이블 수 */
  readonly size: number;
  /** 묶음에서 가장 작은 테이블 번호. 묶음을 가리키는 값이다 */
  readonly firstTable: number;
  /** 단계별 시간, ms */
  readonly stages: Readonly<StageTimes>;
  /** 경로 A만: 고른 방향과 두 방향 상자(SPEC-LAYOUT-001 REQ-LAY-005). right는 그 패스가 좌표 예산에 잘렸으면 없다 */
  readonly direction?: LayoutDirection;
  readonly down?: Box;
  readonly right?: Box | undefined;
}

/** 배치 한 번의 시간, ms. prepare는 입력 준비, total은 입력 준비 시작부터 끝까지 */
export interface LayoutTimings {
  readonly prepare: number;
  readonly split: number;
  readonly adjacency: number;
  readonly pack: number;
  readonly total: number;
}

export interface LayoutResult {
  /** 테이블 순서대로 [x0, y0, x1, y1, …]. 워커에서 복사 없이 넘길 수 있다 */
  readonly positions: Float32Array;
  /** 묶음 번호 순(가장 작은 테이블 번호 순) 기록 */
  readonly components: readonly ComponentRecord[];
  /** 테이블 번호 → `components` 번호. 이번 배치 대상이 아닌 테이블(선택 배치)은 -1 */
  readonly componentOf: Int32Array;
  readonly timings: LayoutTimings;
}

export interface LayoutOptions {
  /** 기본값은 design.md §9.1 확정값. 무제한은 Infinity */
  readonly budgets?: Partial<LayoutBudgets> | undefined;
  /** 시계(ms). 기본 `performance.now` */
  readonly now?: (() => number) | undefined;
  /** 입력 준비를 시작한 시각(`now` 기준). 전체 예산은 이때부터 잰다. 기본은 함수에 들어온 시각 */
  readonly startedAt?: number | undefined;
}

export interface SchemaLayoutOptions extends LayoutOptions, LayoutInputOptions {}

/** 묶음 사이 간격, 위치가 있는 테이블과 새로 놓는 영역 사이 간격 */
const COMPONENT_GAP = 80;
/** 상자가 적을 때 시험하는 줄 너비 배율. 1이 먼저라 비 거리가 같으면 기본 줄 너비를 쓴다 */
const PACK_SCALES = [1, 0.8, 1.25, 1.6, 2];

/**
 * 상자가 적을 때의 패킹: 기본 줄 너비로는 한 줄에 하나씩 쌓여 세로로 길어지기 쉽다(progress.md §E.2 M3).
 * 줄 너비 배율 몇 개로 패킹해 전체 상자의 비 거리가 가장 작은 것을 고른다. 결정적이다.
 */
function packBest(width: Float64Array, height: Float64Array): { x: Float64Array; y: Float64Array } {
  let best = skylinePack(width, height, COMPONENT_GAP);
  let bestDistance = Infinity;
  for (const scale of PACK_SCALES) {
    const packed = scale === 1 ? best : skylinePack(width, height, COMPONENT_GAP, scale);
    let right = 0;
    let bottom = 0;
    for (let i = 0; i < width.length; i++) {
      right = Math.max(right, (packed.x[i] as number) + (width[i] as number));
      bottom = Math.max(bottom, (packed.y[i] as number) + (height[i] as number));
    }
    const distance = aspectDistance(right, bottom);
    if (distance < bestDistance - 1e-9) {
      best = packed;
      bestDistance = distance;
    }
  }
  return best;
}

// @MX:ANCHOR: [AUTO] 배치 실행 핵심 — layoutTables, layoutSchema, layoutSelection, applyAutoLayout이 모두 이 함수를 지나고, SPEC-ENGINE-001 워커가 같은 경로를 부른다.
// @MX:REASON: 예산 검사 순서(남은 전체 예산 확인 → 묶음 배치 → C 대체 → 패킹)와 결과 기록 모양이 AC-CORE-022 판정과 엔진 표시를 함께 정한다. 순서를 바꾸면 대체 경로 판정과 겹침 0 보장이 달라진다. 경로 A 기록의 direction·down·right와 정수 좌표(SPEC-LAYOUT-001 REQ-LAY-005·007)도 이 함수가 정한다. 그룹 덩어리(REQ-LAY-012, L7)도 여기서 한다: 덩어리가 다른 관계로는 묶음을 잇지 않고, 같은 그룹 묶음을 여백 둔 상자 하나로 모아 패킹하므로 그룹 상자끼리·남의 테이블과 겹치지 않는다. 덩어리 배열이 없거나 모두 -1이면 패킹 입력이 묶음 패킹과 같다.
// @MX:NOTE: [AUTO] 묶음은 큰 것부터 배치한다(사용자 결정, 2026-11-06). 남은 전체 예산이 여유 아래로 내려간 뒤의 묶음은 모두 C(예산 초과, 'total')다. 묶음 분리·인접 목록·패킹은 예산 없이 끝까지 한다(O2). 경로 A 묶음은 두 방향 가운데 고른 방향으로 놓이고(SPEC-LAYOUT-001 L6), 최종 좌표는 정수다(D-5).
function run(
  input: LayoutInput,
  budgets: LayoutBudgets,
  now: () => number,
  startedAt: number,
  entered: number,
): LayoutResult {
  const n = checkInput(input);
  const { cluster } = input;
  let { edgeParent, edgeChild } = input;
  if (cluster !== undefined) {
    // 그룹 덩어리(SPEC-LAYOUT-001 design.md §4.2 1단계): 두 끝의 덩어리가 같은 관계만 묶음을 잇는다(그룹 없음끼리도)
    const same = (_: number, e: number): boolean =>
      cluster[input.edgeParent[e] as number] === cluster[input.edgeChild[e] as number];
    edgeParent = edgeParent.filter(same);
    edgeChild = edgeChild.filter(same);
  }
  const components = splitComponents(n, edgeParent, edgeChild);
  const afterSplit = now();
  const out = buildAdjacency(n, edgeParent, edgeChild);
  const inc = buildAdjacency(n, edgeChild, edgeParent);
  const afterAdjacency = now();

  const totalDeadline = startedAt + budgets.total;
  const limit = totalDeadline - budgets.reserve;
  // 전체·여유가 모두 ∞이면 ∞ − ∞ = NaN이다. 이때는 여유 검사도 통과하므로 마감이 없는 것으로 본다.
  const clock = { now, budgets, limit: Number.isNaN(limit) ? Infinity : limit };
  const degree = (v: number): number =>
    (out.offsets[v + 1] as number) -
    (out.offsets[v] as number) +
    (inc.offsets[v + 1] as number) -
    (inc.offsets[v] as number);

  const { count, offsets, nodes: allNodes } = components;
  const size = (c: number): number => (offsets[c + 1] as number) - (offsets[c] as number);
  const localX = new Float64Array(n);
  const localY = new Float64Array(n);
  const boxWidth = new Float64Array(count);
  const boxHeight = new Float64Array(count);
  const records: ComponentRecord[] = [];
  const work = createWorkspace(n);
  const largestFirst = Array.from({ length: count }, (_, c) => c).sort(
    (a, b) => size(b) - size(a) || a - b,
  );
  for (const c of largestFirst) {
    const nodes = allNodes.subarray(offsets[c] as number, offsets[c + 1] as number);
    const stages: StageTimes = { layer: 0, crossing: 0, coordinate: 0, grid: 0 };
    let box: Box | undefined;
    let outcome: LayeredOutcome = { ok: false, exceeded: 'total' };
    if (totalDeadline - now() >= budgets.reserve) {
      outcome = layeredComponent(nodes, out, inc, input, localX, localY, work, clock, stages);
      if (outcome.ok) box = outcome.box;
    }
    if (box === undefined) {
      const gridStarted = now();
      box = degreeGrid(nodes, degree, input, localX, localY);
      stages.grid = now() - gridStarted;
    }
    boxWidth[c] = box.width;
    boxHeight[c] = box.height;
    const common = { size: nodes.length, firstTable: nodes[0] as number, stages };
    records[c] = outcome.ok
      ? {
          path: 'A',
          reason: 'sizeThreshold',
          ...common,
          direction: outcome.direction,
          down: outcome.down,
          right: outcome.right,
        }
      : { path: 'C', reason: 'budgetExceeded', exceeded: outcome.exceeded, ...common };
  }

  const packStarted = now();
  // 패킹 단위(design.md §4.2 3·4단계): 그룹 없는 묶음은 혼자, 같은 그룹 묶음은 덩어리 하나로 모은다.
  // 단위는 묶음 번호 순으로 생기므로 그룹이 없으면 묶음 패킹과 같은 입력·같은 결과다(M2와 같음).
  const unitOf = new Int32Array(count);
  const units: number[][] = [];
  const grouped: boolean[] = [];
  const unitOfGroup = new Map<number, number>();
  for (let c = 0; c < count; c++) {
    const g = cluster?.[allNodes[offsets[c] as number] as number] ?? -1;
    let k = unitOfGroup.get(g);
    if (k === undefined) {
      k = units.push([]) - 1;
      grouped.push(g >= 0);
      if (g >= 0) unitOfGroup.set(g, k);
    }
    (units[k] as number[]).push(c);
    unitOf[c] = k;
  }
  const insideX = new Float64Array(count);
  const insideY = new Float64Array(count);
  const unitWidth = new Float64Array(units.length);
  const unitHeight = new Float64Array(units.length);
  units.forEach((list, k) => {
    const c0 = list[0] as number;
    if (!grouped[k]) {
      unitWidth[k] = boxWidth[c0] as number;
      unitHeight[k] = boxHeight[c0] as number;
      return;
    }
    // 그룹 덩어리: 소속 묶음을 모으고 둘레에 그룹 상자 여백(왼·오른·아래 16, 위 48)을 더한다
    const w = Float64Array.from(list, (c) => boxWidth[c] as number);
    const h = Float64Array.from(list, (c) => boxHeight[c] as number);
    const inner = packBest(w, h);
    let right = 0;
    let bottom = 0;
    list.forEach((c, j) => {
      insideX[c] = (inner.x[j] as number) + GROUP_SIDE;
      insideY[c] = (inner.y[j] as number) + GROUP_TITLE;
      right = Math.max(right, (insideX[c] as number) + (w[j] as number));
      bottom = Math.max(bottom, (insideY[c] as number) + (h[j] as number));
    });
    unitWidth[k] = right + GROUP_SIDE;
    unitHeight[k] = bottom + GROUP_SIDE;
  });
  // 그룹 덩어리가 없으면 묶음 패킹 그대로(M2와 같음). 한 줄로만 쌓였으면 줄 너비를 시험한다
  let packed = skylinePack(unitWidth, unitHeight, COMPONENT_GAP);
  if (unitOfGroup.size > 0 || packed.x.every((left) => left === 0)) {
    packed = packBest(unitWidth, unitHeight);
  }
  const positions = new Float32Array(2 * n);
  // 정수 좌표(SPEC-LAYOUT-001 D-5): 묶음 안 좌표, 덩어리 안 위치, 패킹 위치를 더한 뒤 한 번 반올림한다. 간격이 40·80 px라 반올림으로 겹치지 않는다.
  for (let v = 0; v < n; v++) {
    const c = components.componentOf[v] as number;
    const k = unitOf[c] as number;
    positions[2 * v] = Math.round(
      (localX[v] as number) + (packed.x[k] as number) + (insideX[c] as number),
    );
    positions[2 * v + 1] = Math.round(
      (localY[v] as number) + (packed.y[k] as number) + (insideY[c] as number),
    );
  }
  const finished = now();
  return {
    positions,
    components: records,
    componentOf: components.componentOf,
    timings: {
      prepare: entered - startedAt,
      split: afterSplit - entered,
      adjacency: afterAdjacency - afterSplit,
      pack: finished - packStarted,
      total: finished - startedAt,
    },
  };
}

/** 워커로 넘어온 입력도 받으므로 모양을 검사한다. 테이블 수를 돌려준다 */
function checkInput(input: LayoutInput): number {
  const n = input.ids.length;
  const { width, height, edgeParent, edgeChild } = input;
  if (
    width.length !== n ||
    height.length !== n ||
    (input.cluster ?? width).length !== n ||
    edgeParent.length !== edgeChild.length
  ) {
    throw new RangeError('layout input arrays have inconsistent lengths');
  }
  for (let e = 0; e < edgeParent.length; e++) {
    const a = edgeParent[e] as number;
    const b = edgeChild[e] as number;
    if (a < 0 || a >= n || b < 0 || b >= n)
      throw new RangeError(`layout edge ${e} is out of range`);
  }
  return n;
}

/** 위치 없이 모든 테이블을 배치한다 (전체 다시 배치). */
export function layoutTables(input: LayoutInput, options: LayoutOptions = {}): LayoutResult {
  const now = options.now ?? defaultNow;
  const entered = now();
  return run(input, resolveBudgets(options.budgets), now, options.startedAt ?? entered, entered);
}

/** 스키마의 입력 준비(크기 추정, 관계 끝점 배열)부터 배치까지 한다. 전체 예산 시계는 입력 준비 시작부터 잰다. */
export function layoutSchema(schema: Schema, options: SchemaLayoutOptions = {}): LayoutResult {
  const now = options.now ?? defaultNow;
  const startedAt = options.startedAt ?? now();
  const budgets = resolveBudgets(options.budgets);
  const input = buildLayoutInput(schema, options);
  return run(input, budgets, now, startedAt, now());
}

/** 부분 배치의 지역 사각형(표 하나) */
export interface SubsetRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

// @MX:NOTE: [AUTO] 부분 결과는 표 사각형 경계 상자로 놓는다(SPEC-LAYOUT-001 D-17, REQ-LAY-027): `place`가 받는 지역 사각형은
// 왼쪽 위가 (0, 0)이고 그룹 여백은 들지 않는다. 그래서 같은 선택을 두 번 배치해도 자리가 같다
/**
 * 고른 테이블만 묶음 분리부터 다시 배치하고, `place`가 정한 기준점에 놓는다.
 * 나머지 테이블의 위치는 `positions` 그대로 복사한다. 편집기 선택 배치(overlap.ts `arrangeSelection`)도 이 함수로 놓는다.
 */
export function runSubset(
  input: LayoutInput,
  selected: readonly number[],
  positions: ArrayLike<number>,
  options: LayoutOptions,
  place: (local: SubsetRect[], chosen: number[]) => { x: number; y: number },
): LayoutResult {
  const now = options.now ?? defaultNow;
  const startedAt = options.startedAt ?? now();
  const budgets = resolveBudgets(options.budgets);
  const n = checkInput(input);
  if (positions.length !== 2 * n) {
    throw new RangeError(`positions must hold ${2 * n} numbers`);
  }
  for (const table of selected) {
    if (!Number.isInteger(table) || table < 0 || table >= n) {
      throw new RangeError(`selected table ${table} is out of range`);
    }
  }
  const chosen = [...new Set(selected)].sort((a, b) => a - b);
  const sub = subsetInput(input, chosen);
  const local = run(sub, budgets, now, startedAt, now());

  // 지역 결과는 그룹 여백(16, 48)이 든 덩어리 상자 기준이라, 표 사각형 경계 상자의 왼쪽 위가 (0, 0)이 되게 옮긴다(D-17).
  // 그러지 않으면 기준점에 여백만큼 더해져 같은 선택을 다시 배치할 때마다 밀린다
  let minX = Infinity;
  let minY = Infinity;
  for (let k = 0; k < chosen.length; k++) {
    minX = Math.min(minX, local.positions[2 * k] as number);
    minY = Math.min(minY, local.positions[2 * k + 1] as number);
  }
  const rects = chosen.map((table, k) => ({
    x: (local.positions[2 * k] as number) - minX,
    y: (local.positions[2 * k + 1] as number) - minY,
    w: input.width[table] as number,
    h: input.height[table] as number,
  }));
  const origin = place(rects, chosen);
  const result = Float32Array.from(positions);
  const componentOf = new Int32Array(n).fill(-1);
  chosen.forEach((table, k) => {
    result[2 * table] = origin.x + (rects[k] as SubsetRect).x;
    result[2 * table + 1] = origin.y + (rects[k] as SubsetRect).y;
    componentOf[table] = local.componentOf[k] as number;
  });
  return {
    positions: result,
    components: local.components.map((record) => ({
      ...record,
      firstTable: chosen[record.firstTable] as number,
    })),
    componentOf,
    timings: { ...local.timings, total: now() - startedAt },
  };
}

function subsetInput(input: LayoutInput, chosen: readonly number[]): LayoutInput {
  const { cluster } = input;
  const map = new Int32Array(input.ids.length).fill(-1);
  chosen.forEach((table, k) => {
    map[table] = k;
  });
  const parents: number[] = [];
  const children: number[] = [];
  for (let e = 0; e < input.edgeParent.length; e++) {
    const a = map[input.edgeParent[e] as number] as number;
    const b = map[input.edgeChild[e] as number] as number;
    if (a >= 0 && b >= 0) {
      parents.push(a);
      children.push(b);
    }
  }
  return {
    ids: chosen.map((table) => input.ids[table] as string),
    width: Float64Array.from(chosen, (table) => input.width[table] as number),
    height: Float64Array.from(chosen, (table) => input.height[table] as number),
    edgeParent: Int32Array.from(parents),
    edgeChild: Int32Array.from(children),
    // 덩어리 배열도 잘라 넘긴다: 새 테이블끼리 그룹 덩어리를 이룬다(design.md §4.4)
    cluster: cluster && Int32Array.from(chosen, (table) => cluster[table] as number),
  };
}

/** 위치가 유한한 테이블들의 사각형 */
function placedRects(
  input: LayoutInput,
  positions: ArrayLike<number>,
  skip: ReadonlySet<number>,
): SubsetRect[] {
  const rects: SubsetRect[] = [];
  for (let i = 0; i < input.ids.length; i++) {
    const x = positions[2 * i] as number;
    const y = positions[2 * i + 1] as number;
    if (skip.has(i) || !Number.isFinite(x) || !Number.isFinite(y)) continue;
    rects.push({ x, y, w: input.width[i] as number, h: input.height[i] as number });
  }
  return rects;
}

/**
 * 영역(`area`, 기준점 기준 사각형들)을 아래로 내릴 거리 가운데 `others`와 내부가 겹치지 않는 가장 작은 값(0 이상).
 * 가로로 겹치는 쌍마다 겹치는 dy 구간(열린 구간)을 모아 아래쪽 첫 빈자리를 찾는다. 정수 px로 올린다.
 */
function clearance(area: readonly SubsetRect[], others: readonly SubsetRect[]): number {
  const blocked: Array<[number, number]> = [];
  for (const s of area) {
    for (const u of others) {
      if (s.x >= u.x + u.w || u.x >= s.x + s.w) continue;
      const high = u.y + u.h - s.y;
      if (high > 0) blocked.push([u.y - s.y - s.h, high]);
    }
  }
  blocked.sort((a, b) => a[0] - b[0]);
  let dy = 0;
  for (const [low, high] of blocked) {
    if (low >= dy) break;
    if (high > dy) dy = Math.ceil(high);
  }
  return dy;
}

// @MX:NOTE: [AUTO] 루트 계약(SPEC-LAYOUT-001 D-24, L21): 선택 밖 표는 움직이지 않고 겹치면 덩어리째 아래로 비킨다(clearance).
// 가운데 맞춤·밀어내기는 /layout의 arrangeSelection이 한다. 이 함수는 겹침 엔진을 부르지 않는다(루트 번들, R11)
/**
 * 선택한 테이블만 다시 배치한다 (design.md §9.2). 결과 영역은 선택 테이블들의 원래 경계 상자 왼쪽 위에 두고,
 * 선택하지 않은 테이블과 겹치면 영역 전체를 겹치지 않는 가장 가까운 아래쪽 위치로 함께 내린다.
 * 선택하지 않은 테이블의 위치는 바꾸지 않는다. 관계는 양 끝이 모두 선택된 것만 쓴다.
 */
export function layoutSelection(
  input: LayoutInput,
  selected: readonly number[],
  positions: ArrayLike<number>,
  options: LayoutOptions = {},
): LayoutResult {
  return runSubset(input, selected, positions, options, (local, chosen) => {
    let x = Infinity;
    let y = Infinity;
    for (const table of chosen) {
      const px = positions[2 * table] as number;
      const py = positions[2 * table + 1] as number;
      if (Number.isFinite(px) && Number.isFinite(py)) {
        x = Math.min(x, px);
        y = Math.min(y, py);
      }
    }
    if (!Number.isFinite(x)) x = y = 0;
    // 기준점을 먼저 정수로 하고(D-5) 내릴 거리도 정수라 새 좌표가 정수이고 반올림으로 겹침이 생기지 않는다.
    x = Math.round(x);
    y = Math.round(y);
    const others = placedRects(input, positions, new Set(chosen));
    const area = local.map((r) => ({ ...r, x: r.x + x, y: r.y + y }));
    return { x, y: y + clearance(area, others) };
  });
}

// @MX:NOTE: [AUTO] 놓는 쪽(SPEC-LAYOUT-001 D-6, REQ-LAY-008): 있는 테이블 상자 P 아래(왼쪽 맞춤) 또는 오른쪽(위쪽 맞춤)에 80 px 띄워 놓고,
// 전체 상자 P ∪ 새 덩어리의 비 거리가 1e-9보다 더 작을 때만 오른쪽, 아니면 아래. 기준점은 정수로 반올림한다(D-5).
/**
 * 위치가 없는 테이블(`pending`)만 배치해 위치가 있는 테이블들 아래 또는 오른쪽(간격 80px)에 둔다.
 * 위치가 있는 테이블이 없으면 (0, 0)부터 놓는다. 저장소 자동 위치 경로가 쓴다 (design.md §9.3).
 */
export function layoutPending(
  input: LayoutInput,
  pending: readonly number[],
  positions: ArrayLike<number>,
  options: LayoutOptions = {},
): LayoutResult {
  return runSubset(input, pending, positions, options, (local, chosen) => {
    const placed = placedRects(input, positions, new Set(chosen));
    if (placed.length === 0) return { x: 0, y: 0 };
    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;
    for (const r of placed) {
      left = Math.min(left, r.x);
      top = Math.min(top, r.y);
      right = Math.max(right, r.x + r.w);
      bottom = Math.max(bottom, r.y + r.h);
    }
    // 새 덩어리 상자(배치 결과는 (0, 0)부터)
    let width = 0;
    let height = 0;
    for (const r of local) {
      width = Math.max(width, r.x + r.w);
      height = Math.max(height, r.y + r.h);
    }
    const below = aspectDistance(
      Math.max(right, left + width) - left,
      bottom + COMPONENT_GAP + height - top,
    );
    const beside = aspectDistance(
      right + COMPONENT_GAP + width - left,
      Math.max(bottom, top + height) - top,
    );
    return beside < below - 1e-9
      ? { x: Math.round(right + COMPONENT_GAP), y: Math.round(top) }
      : { x: Math.round(left), y: Math.round(bottom + COMPONENT_GAP) };
  });
}
