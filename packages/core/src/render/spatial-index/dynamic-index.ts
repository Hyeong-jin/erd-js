// 정적 R-tree 위의 "움직인 항목" 별도 목록 (SPEC-ENGINE-001 T-018, design.md §5, plan.md §G).
// 트리는 만든 뒤 고치지 않는다. 만든 뒤 경계가 바뀐 항목(이동·추가·크기 변화·삭제)은 별도 목록에 두고,
// 질의 때 트리 결과에서 빼고 현재 경계로 직접 검사한다. 별도 목록이 상한을 넘거나 붙잡기(드래그)가 끝나면 다시 만든다.
// 드래그 중(hold)에는 상한을 넘어도 다시 만들지 않는다("드래그 중 공간 인덱스를 다시 만드는 것" 금지).
import { buildPackedRTree, type PackedRTree } from './rtree.js';

// @MX:NOTE: [AUTO] 별도 목록 상한 64 — 넘으면 다음 질의 때 다시 만든다(붙잡은 동안 제외). 테이블 하나 드래그는 목록 1개라 다시 만들지 않는다
export const REBUILD_PENDING_THRESHOLD = 64;

/** 인덱스에 넣을 항목의 원본. 항목 번호는 0..count-1 */
export interface IndexSource {
  readonly count: number;
  /** 항목 경계 [minX, minY, maxX, maxY]를 out에 쓴다. 지웠거나 숨긴 항목이면 false */
  bounds(item: number, out: Float64Array): boolean;
  /** 마지막 호출 뒤 경계가 바뀐 항목을 visit에 넘긴다. 원본을 통째로 지운 뒤면 true */
  drainChanged(visit: (item: number) => void): boolean;
}

export interface DynamicIndex {
  /** 트리에 든 항목 수(마지막으로 만들 때 살아 있던 항목) */
  readonly indexedCount: number;
  /** 별도 목록(트리를 만든 뒤 바뀐 항목) 수 */
  readonly pendingCount: number;
  /** 트리를 만든 횟수 */
  readonly builds: number;
  readonly held: boolean;
  /** 바뀐 항목을 받아 들이고, 필요하면(처음, 원본 지움, 상한 초과이고 붙잡지 않음) 다시 만든다 */
  refresh(): void;
  rebuild(): void;
  /** 붙잡기(드래그 시작) / 놓기(드래그 끝). 놓을 때 별도 목록이 있으면 다시 만든다 */
  hold(on: boolean): void;
  /** 현재 경계가 사각형과 겹치는(경계 포함) 항목. 항목 번호 오름차순 */
  query(minX: number, minY: number, maxX: number, maxY: number, out?: number[]): number[];
  /**
   * 모든 항목의 현재 경계가 사각형 안(경계에 닿지 않음)에 있는가. 참이면 어떤 겹침 판정으로도 모든 항목이 보인다.
   * 트리를 만든 뒤 움직인 항목은 옛 경계와 현재 경계를 모두 따지므로(보수적) 참일 때만 믿는다.
   */
  within(minX: number, minY: number, maxX: number, maxY: number): boolean;
  /**
   * query 결과 수(같은 겹침 기준). 센 수가 limit을 넘으면 그 자리에서 멈추고 limit보다 큰 값을 돌려준다.
   * 결과 배열을 만들지 않으므로, 상한을 넘을 질의(전체 보기의 멀리 단계 관계선)를 싸게 판정한다(M6a)
   */
  count(minX: number, minY: number, maxX: number, maxY: number, limit: number): number;
}

const overlaps = (b: Float64Array, x0: number, y0: number, x1: number, y1: number): boolean =>
  (b[2] as number) >= x0 &&
  (b[0] as number) <= x1 &&
  (b[3] as number) >= y0 &&
  (b[1] as number) <= y1;

/** 경계 b가 사각형 안(경계에 닿지 않음)에 있는가 */
const inside = (b: ArrayLike<number>, x0: number, y0: number, x1: number, y1: number): boolean =>
  x0 < (b[0] as number) && y0 < (b[1] as number) && (b[2] as number) < x1 && (b[3] as number) < y1;

export function createDynamicIndex(
  source: IndexSource,
  threshold: number = REBUILD_PENDING_THRESHOLD,
): DynamicIndex {
  let tree: PackedRTree | null = null;
  let items = new Uint32Array(0);
  /** 트리를 만들 때의 항목 경계(트리 항목 번호 순서)와, 원본 항목 → 트리 항목 번호(-1 = 트리에 없음) */
  let treeBoxes = new Float64Array(0);
  let treeSlot = new Int32Array(0);
  const pending = new Set<number>();
  const box = new Float64Array(4);
  /** 질의마다 다시 쓰는 작업 배열(트리 후보, 정렬할 항목 번호) */
  const candidates: number[] = [];
  let sorted = new Uint32Array(0);
  /** 결과가 많은 질의의 항목 번호 표시(질의가 끝나면 모두 0으로 돌려놓는다) */
  let marks = new Uint8Array(0);
  let builds = 0;
  let held = false;

  const rebuild = (): void => {
    source.drainChanged(() => undefined);
    pending.clear();
    const boxes: number[] = [];
    const ids: number[] = [];
    for (let i = 0; i < source.count; i++) {
      if (!source.bounds(i, box)) continue;
      boxes.push(box[0] as number, box[1] as number, box[2] as number, box[3] as number);
      ids.push(i);
    }
    tree = buildPackedRTree(boxes);
    items = Uint32Array.from(ids);
    treeBoxes = Float64Array.from(boxes);
    treeSlot = new Int32Array(source.count).fill(-1);
    for (let c = 0; c < ids.length; c++) treeSlot[ids[c] as number] = c;
    builds++;
  };

  const refresh = (): void => {
    if (source.drainChanged((i) => pending.add(i))) tree = null;
    if (tree === null || (!held && pending.size > threshold)) rebuild();
  };

  return {
    get indexedCount() {
      return tree?.size ?? 0;
    },
    get pendingCount() {
      return pending.size;
    },
    get builds() {
      return builds;
    },
    get held() {
      return held;
    },
    refresh,
    rebuild,
    hold(on) {
      held = on;
      if (!on) {
        refresh();
        if (pending.size > 0) rebuild();
      }
    },
    query(x0, y0, x1, y1, out = []) {
      refresh();
      candidates.length = 0;
      (tree as PackedRTree | null)?.search(x0, y0, x1, y1, candidates);
      const need = candidates.length + pending.size;
      if (sorted.length < need) sorted = new Uint32Array(Math.max(need, sorted.length * 2));
      // 트리 후보 중 별도 목록에 없는 항목은 만든 뒤 경계가 그대로이고 트리가 이미 정확히 판정했다: 경계를 다시 읽지 않는다
      // @MX:NOTE: [AUTO] 경계가 바뀐 항목은 drainChanged로 반드시 별도 목록에 온다는 IndexSource 계약에 기댄다(M4 성능 조사)
      let k = 0;
      const anyPending = pending.size > 0;
      for (const c of candidates) {
        const i = items[c] as number;
        if (anyPending && pending.has(i)) continue;
        sorted[k++] = i;
      }
      for (const i of pending) {
        if (source.bounds(i, box) && overlaps(box, x0, y0, x1, y1)) sorted[k++] = i;
      }
      // 결과가 많으면(항목 수의 1/8 초과, 전체 보기 근처) 정렬 대신 항목 번호마다 표시한 뒤 번호 순으로 훑는다(O(항목 수)).
      // 적으면 숫자 배열 정렬(비교 함수 없음). 어느 쪽이든 항목 번호 오름차순이다
      if (k * 8 > source.count) {
        let top = 0;
        for (let j = 0; j < k; j++) top = Math.max(top, (sorted[j] as number) + 1);
        if (marks.length < top) marks = new Uint8Array(Math.max(top, marks.length * 2));
        for (let j = 0; j < k; j++) marks[sorted[j] as number] = 1;
        for (let i = 0; i < top; i++) {
          if (marks[i] === 1) {
            marks[i] = 0;
            out.push(i);
          }
        }
        return out;
      }
      const found = sorted.subarray(0, k).sort();
      for (let j = 0; j < k; j++) out.push(found[j] as number);
      return out;
    },
    count(x0, y0, x1, y1, limit) {
      refresh();
      // 트리 수에서 "별도 목록에 있으면서 옛 경계가 겹치는" 항목을 빼고, 별도 목록의 현재 경계로 다시 센다(query와 같은 결과)
      let inTree = 0;
      for (const i of pending) if ((treeSlot[i] ?? -1) >= 0) inTree++;
      const t = tree === null ? 0 : tree.count(x0, y0, x1, y1, limit + inTree);
      if (t > limit + inTree) return t - inTree;
      let n = t;
      for (const i of pending) {
        const c = treeSlot[i] ?? -1;
        if (c >= 0 && overlaps(treeBoxes.subarray(c * 4, c * 4 + 4), x0, y0, x1, y1)) n--;
        if (source.bounds(i, box) && overlaps(box, x0, y0, x1, y1)) n++;
      }
      return n;
    },
    within(x0, y0, x1, y1) {
      refresh();
      const b = (tree as PackedRTree | null)?.bounds;
      if (b && !inside(b, x0, y0, x1, y1)) return false;
      for (const i of pending) {
        if (source.bounds(i, box) && !inside(box, x0, y0, x1, y1)) return false;
      }
      return true;
    },
  };
}
