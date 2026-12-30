// 경로 A: 연결 묶음 하나의 단순 계층 배치 (plan.md §C.2 후보 A, design.md §9.1).
// 층 배정(고리 끊기 포함) → 교차 줄이기 → 좌표 배정. 세 단계마다 시간 예산을 단계 안에서도 검사한다.
import type { StageBudgetName } from './budget.js';
import { take } from './graph.js';
import type { Adjacency } from './graph.js';
import type { LayoutInput } from './input.js';
import { TARGET_ASPECT, aspectDistance } from './pack.js';

/** 위아래 번갈아 도는 barycenter 반복 횟수 */
const SWEEPS = 4;
/** 같은 층 안 테이블 사이, 같은 층 안 감싼 줄(열) 사이 */
const GAP = 40;
/** 층 사이 */
const GAP_LAYER = 80;
/** 층 배정 단계 반복 루프는 이 횟수마다 시계를 읽는다(시계 읽기 비용을 줄이려고) */
const TICK_MASK = 255;

export interface StageTimes {
  layer: number;
  crossing: number;
  coordinate: number;
  grid: number;
}

export interface Box {
  readonly width: number;
  readonly height: number;
}

/** 단계 시간 제한. `limit`은 전체 예산에서 나온 마감(전체 마감 − 여유)이다 */
export interface StageClock {
  readonly now: () => number;
  readonly budgets: Readonly<Record<StageBudgetName, number>>;
  readonly limit: number;
}

/** 묶음마다 다시 쓰는 작업 배열(테이블 번호로 색인) */
export interface Workspace {
  readonly state: Uint8Array;
  readonly cursor: Int32Array;
  readonly stack: Int32Array;
  readonly rank: Int32Array;
  readonly layer: Int32Array;
  readonly pos: Float64Array;
  readonly key: Float64Array;
}

export function createWorkspace(n: number): Workspace {
  return {
    state: new Uint8Array(n),
    cursor: new Int32Array(n),
    stack: new Int32Array(n),
    rank: new Int32Array(n),
    layer: new Int32Array(n),
    pos: new Float64Array(n),
    key: new Float64Array(n),
  };
}

/** 묶음 방향. down = 층이 위→아래, right = 층이 왼쪽→오른쪽 */
export type LayoutDirection = 'down' | 'right';

export type LayeredOutcome =
  | {
      readonly ok: true;
      /** 고른 방향의 상자 */
      readonly box: Box;
      readonly direction: LayoutDirection;
      readonly down: Box;
      /** 왼쪽→오른쪽 상자. 그 패스 중에 좌표 예산이 다 되면 없다 */
      readonly right: Box | undefined;
    }
  /** 예산을 넘겼다. 단계 예산이면 그 단계 이름, 전체 예산의 여유 마감이면 'total' */
  | { readonly ok: false; readonly exceeded: StageBudgetName | 'total' };

class Deadline {
  readonly started: number;
  private readonly at: number;
  private readonly exceeded: StageBudgetName | 'total';

  constructor(
    private readonly clock: StageClock,
    stage: StageBudgetName,
  ) {
    this.started = clock.now();
    const own = this.started + clock.budgets[stage];
    this.at = Math.min(own, clock.limit);
    this.exceeded = own <= clock.limit ? stage : 'total';
  }

  /** 마감을 넘겼으면 넘긴 예산 이름, 아니면 null. 시계를 한 번 읽는다 */
  check(): StageBudgetName | 'total' | null {
    return this.clock.now() > this.at ? this.exceeded : null;
  }
}

// @MX:WARN: [AUTO] 복잡도 높음 — 고리 끊기(반복 DFS), longest-path 층 배정, barycenter 교차 줄이기, 두 방향 줄 감싸기 좌표 배정과 방향 고르기를 한 함수에서 처리한다.
// @MX:REASON: 단계마다 단계 안 예산 검사(design.md §9.1)가 들어 있어 나누면 중간 상태(순서·층 배열)를 넘기는 비용과 검사 누락 위험이 커진다. 검사 위치를 옮기면 AC-CORE-022 (3)의 1 ms 예산 시험이 의미를 잃는다.
// @MX:NOTE: [AUTO] 고리 끊기 = DFS 역후위 순서(rank)로 모든 관계를 낮은 rank → 높은 rank로 둔다. 트리·전진·교차 간선은 방향이 그대로이고 역방향 간선만 뒤집힌다. 재귀 없는 명시적 스택이라 깊이 2만 사슬에서도 스택이 넘치지 않는다.
/**
 * 묶음 하나를 (0, 0) 기준 좌표로 배치한다. 좌표는 `x`, `y`(테이블 번호 색인)에 쓴다.
 * 예산을 넘기면 그 자리에서 멈추고 넘긴 예산 이름을 돌려준다(좌표는 쓰다 만 상태일 수 있으므로 호출자가 C로 덮어쓴다).
 */
export function layeredComponent(
  nodes: Int32Array,
  out: Adjacency,
  inc: Adjacency,
  input: LayoutInput,
  x: Float64Array,
  y: Float64Array,
  work: Workspace,
  clock: StageClock,
  times: StageTimes,
): LayeredOutcome {
  const k = nodes.length;
  const { state, cursor, stack, rank, layer, pos, key } = work;
  const { width: w, height: h } = input;
  const both = [out, inc];
  let ticks = 0;

  // 1. 층 배정: DFS 역후위 순서로 고리를 끊고, 그 순서대로 longest-path 층을 매긴다.
  let deadline = new Deadline(clock, 'layer');
  const order = new Int32Array(k);
  let filled = k;
  for (let i = 0; i < k; i++) state[nodes[i] as number] = 0;
  for (let s = 0; s < k; s++) {
    const root = nodes[s] as number;
    if (state[root] !== 0) continue;
    let depth = 0;
    stack[depth++] = root;
    state[root] = 1;
    cursor[root] = out.offsets[root] as number;
    while (depth > 0) {
      const v = stack[depth - 1] as number;
      const edge = cursor[v] as number;
      if (edge < (out.offsets[v + 1] as number)) {
        cursor[v] = edge + 1;
        const next = out.targets[edge] as number;
        if (state[next] === 0) {
          state[next] = 1;
          cursor[next] = out.offsets[next] as number;
          stack[depth++] = next;
        }
      } else {
        state[v] = 2;
        depth--;
        order[--filled] = v;
      }
      if ((++ticks & TICK_MASK) === 0) {
        const exceeded = deadline.check();
        if (exceeded) return stop(times, 'layer', deadline, exceeded, clock);
      }
    }
  }
  for (let i = 0; i < k; i++) {
    const v = order[i] as number;
    rank[v] = i;
    layer[v] = 0;
  }
  let layerCount = 1;
  for (let i = 0; i < k; i++) {
    const u = order[i] as number;
    const next = (layer[u] as number) + 1;
    for (const adjacency of both) {
      for (let e = adjacency.offsets[u] as number; e < (adjacency.offsets[u + 1] as number); e++) {
        const v = adjacency.targets[e] as number;
        if ((rank[v] as number) > i && (layer[v] as number) < next) layer[v] = next;
      }
    }
    if (next > layerCount) layerCount = next;
    if ((++ticks & TICK_MASK) === 0) {
      const exceeded = deadline.check();
      if (exceeded) return stop(times, 'layer', deadline, exceeded, clock);
    }
  }
  // 층별로 모은다. 층 안 처음 순서는 DFS 순서(가까운 가지끼리 붙는다).
  const layerStart = new Int32Array(layerCount + 1);
  for (let i = 0; i < k; i++) take(layerStart, (layer[nodes[i] as number] as number) + 1);
  for (let l = 0; l < layerCount; l++) {
    layerStart[l + 1] = (layerStart[l + 1] as number) + (layerStart[l] as number);
  }
  const fill = layerStart.slice(0, layerCount);
  const ordered = new Int32Array(k);
  for (let i = 0; i < k; i++) {
    const v = order[i] as number;
    ordered[take(fill, layer[v] as number)] = v;
  }
  let exceeded = deadline.check();
  if (exceeded) return stop(times, 'layer', deadline, exceeded, clock);
  times.layer = clock.now() - deadline.started;

  // 2. 교차 줄이기: 위아래 번갈아 barycenter. 아래로 갈 때는 위 층 이웃, 위로 갈 때는 아래 층 이웃의 평균 위치로 정렬한다.
  deadline = new Deadline(clock, 'crossing');
  const setPositions = (l: number): void => {
    const from = layerStart[l] as number;
    const size = (layerStart[l + 1] as number) - from;
    for (let i = from; i < from + size; i++) pos[ordered[i] as number] = (i - from + 0.5) / size;
  };
  for (let l = 0; l < layerCount; l++) setPositions(l);
  for (let sweep = 0; sweep < SWEEPS && layerCount > 1; sweep++) {
    const down = sweep % 2 === 0;
    for (let step = 1; step < layerCount; step++) {
      const l = down ? step : layerCount - 1 - step;
      const from = layerStart[l] as number;
      const to = layerStart[l + 1] as number;
      for (let i = from; i < to; i++) {
        const v = ordered[i] as number;
        let sum = 0;
        let count = 0;
        for (const adjacency of both) {
          for (
            let e = adjacency.offsets[v] as number;
            e < (adjacency.offsets[v + 1] as number);
            e++
          ) {
            const u = adjacency.targets[e] as number;
            if (down ? (layer[u] as number) < l : (layer[u] as number) > l) {
              sum += pos[u] as number;
              count++;
            }
          }
        }
        key[v] = count > 0 ? sum / count : (pos[v] as number);
      }
      const segment = Array.from(ordered.subarray(from, to)).sort(
        (a, b) =>
          (key[a] as number) - (key[b] as number) || (pos[a] as number) - (pos[b] as number),
      );
      ordered.set(segment, from);
      setPositions(l);
      exceeded = deadline.check();
      if (exceeded) return stop(times, 'crossing', deadline, exceeded, clock);
    }
  }
  exceeded = deadline.check();
  if (exceeded) return stop(times, 'crossing', deadline, exceeded, clock);
  times.crossing = clock.now() - deadline.started;

  // 3. 좌표 배정 (SPEC-LAYOUT-001 design.md §2.1). 위→아래를 먼저 하고, 같은 좌표 예산 안에서 왼쪽→오른쪽도 해 고른다.
  deadline = new Deadline(clock, 'coordinate');
  let area = 0;
  let widest = 0;
  let tallest = 0;
  for (let i = 0; i < k; i++) {
    const v = nodes[i] as number;
    area += ((w[v] as number) + GAP) * ((h[v] as number) + GAP);
    widest = Math.max(widest, w[v] as number);
    tallest = Math.max(tallest, h[v] as number);
  }
  /**
   * 층마다 줄 하나를 열고 층 안 차례대로 `along` 축에 놓는다. 줄 길이 + 40 + 다음 테이블이 `limit`을 넘으면 같은 층 안에서 새 줄을 연다.
   * 줄은 `across` 축으로 쌓는다(같은 층 줄 사이 40, 층 사이 80). 줄은 가장 긴 줄 안에서 가운데 맞춘다.
   * 위→아래는 along = 가로, 왼쪽→오른쪽은 along = 세로(줄 = 열)다. 층마다 예산을 보고, 넘으면 넘긴 예산 이름을 돌려준다.
   * 돌려주는 상자는 { width: along 길이, height: across 길이 }다.
   */
  const place = (
    along: Float64Array,
    across: Float64Array,
    limit: number,
    outAlong: Float64Array,
    outAcross: Float64Array,
  ): Box | StageBudgetName | 'total' => {
    const lineStart: number[] = [];
    const lineLength: number[] = [];
    const lineDepth: number[] = [];
    const endsLayer: boolean[] = [];
    for (let l = 0; l < layerCount; l++) {
      for (let i = layerStart[l] as number; i < (layerStart[l + 1] as number); i++) {
        const v = ordered[i] as number;
        const r = lineStart.length - 1;
        if (i === layerStart[l] || (lineLength[r] as number) + GAP + (along[v] as number) > limit) {
          lineStart.push(i);
          lineLength.push(along[v] as number);
          lineDepth.push(across[v] as number);
          endsLayer.push(false);
        } else {
          lineLength[r] = (lineLength[r] as number) + GAP + (along[v] as number);
          lineDepth[r] = Math.max(lineDepth[r] as number, across[v] as number);
        }
      }
      endsLayer[endsLayer.length - 1] = true;
      const over = deadline.check();
      if (over) return over;
    }
    let length = 0;
    for (const value of lineLength) if (value > length) length = value;
    let depth = 0;
    for (let r = 0; r < lineStart.length; r++) {
      const end = r + 1 < lineStart.length ? (lineStart[r + 1] as number) : k;
      let offset = (length - (lineLength[r] as number)) / 2;
      for (let i = lineStart[r] as number; i < end; i++) {
        const v = ordered[i] as number;
        outAlong[v] = offset;
        outAcross[v] = depth;
        offset += (along[v] as number) + GAP;
      }
      depth += (lineDepth[r] as number) + (endsLayer[r] ? GAP_LAYER : GAP);
    }
    return { width: length, height: depth - GAP_LAYER };
  };
  // 줄 감싸기 한도(D-4): 위→아래 max(가장 넓은 폭, √(넓이×T)), 왼쪽→오른쪽 max(가장 큰 높이, √(넓이/T))
  let down = place(w, h, Math.max(widest, Math.sqrt(area * TARGET_ASPECT)), x, y);
  // 납작한 테이블은 넓이로 정한 한도가 층 간격을 모자라게 셈해, 나란히 놓을 층까지 한 줄로 쌓는다.
  // 한 줄로만 쌓였으면 접지 않은 배치도 해 보고, 비 거리가 더 작을 때 그것을 쓴다.
  if (typeof down !== 'string' && down.width === widest && k > layerCount) {
    const { width, height } = down;
    const flat = place(w, h, Infinity, key, pos);
    if (
      typeof flat !== 'string' &&
      aspectDistance(flat.width, flat.height) < aspectDistance(width, height) - 1e-9
    ) {
      down = flat;
      for (const v of nodes) {
        x[v] = key[v] as number;
        y[v] = pos[v] as number;
      }
    }
  }
  if (typeof down === 'string') return stop(times, 'coordinate', deadline, down, clock);
  exceeded = deadline.check();
  if (exceeded) return stop(times, 'coordinate', deadline, exceeded, clock);
  // 왼쪽→오른쪽 좌표는 교차 줄이기가 끝나 비어 있는 key(가로)·pos(세로) 작업 배열에 쓴다.
  // 이 패스 중에 예산이 다 되면 대체 경로로 가지 않고 위→아래 결과를 쓴다(REQ-LAY-005 예외, design.md §2.2).
  const column = place(h, w, Math.max(tallest, Math.sqrt(area / TARGET_ASPECT)), pos, key);
  const right =
    typeof column === 'string' ? undefined : { width: column.height, height: column.width };
  times.coordinate = clock.now() - deadline.started;
  // @MX:NOTE: [AUTO] 방향 고르기(D-2): 비 거리가 1e-9보다 더 작을 때만 왼쪽→오른쪽. 같거나 왼쪽→오른쪽 패스가 예산에 잘렸으면 위→아래(지금 결과를 지키는 쪽).
  if (
    right &&
    aspectDistance(right.width, right.height) < aspectDistance(down.width, down.height) - 1e-9
  ) {
    for (let i = 0; i < k; i++) {
      const v = nodes[i] as number;
      x[v] = key[v] as number;
      y[v] = pos[v] as number;
    }
    return { ok: true, box: right, direction: 'right', down, right };
  }
  return { ok: true, box: down, direction: 'down', down, right };
}

function stop(
  times: StageTimes,
  stage: StageBudgetName,
  deadline: Deadline,
  exceeded: StageBudgetName | 'total',
  clock: StageClock,
): LayeredOutcome {
  times[stage] = clock.now() - deadline.started;
  return { ok: false, exceeded };
}
