// 쌓기 순위 상태 (SPEC-ENGINE-001 T-087, design.md §3.7, D-24, REQ-ENG-001·013).
// 테이블 칸마다 정수 순위 하나(클수록 위). 엔진 상태이며 모델·실행 취소 기록·직렬화에 넣지 않는다(사용자 결정 "화면에서만 기억").
// 처음 순위 = 모델 순서(넣은 순서), 올리기 = 지금 순위가 낮은 것부터 ++c(상대 순서 유지), 새로 들어온 테이블 = ++c(맨 위),
// 지운 테이블 순위는 버린다. 깊이 d(r) = 1 − (r + 1) × 2^−(B−1), 쓸 수 있는 순위 0 ≤ r ≤ L = 2^(B−1) − 2(B = B_eff).
// 순위 텍스처(stacking-texture.ts)는 바뀐 칸 목록(takeChanges)만 올린다. 모듈 최상위에는 상수와 함수 정의만 둔다(REQ-ENG-024).

/** 순위 없음(빈 칸·지운 칸) */
export const RANK_NONE = -1;
/** 깊이 버퍼 비트 수 상한: float32로 이웃 순위가 갈리는 최대(2^−23 간격, design.md §3.7) */
export const MAX_DEPTH_BITS = 24;
/** 층을 지킬 수 있는 최소 깊이 비트 수. 미만이면 미지원 안내 경로(REQ-ENG-010) */
export const MIN_DEPTH_BITS = 16;

/** B_eff = min(DEPTH_BITS, 24). 16 미만(0 포함)이면 null(미지원) */
export function effectiveDepthBits(depthBits: number): number | null {
  if (!(depthBits >= MIN_DEPTH_BITS)) return null;
  return Math.min(Math.floor(depthBits), MAX_DEPTH_BITS);
}

/** 이웃 순위 사이 깊이 간격 s = 2^−(B−1) */
export const depthStep = (bits: number): number => 2 ** -(bits - 1);

/** 순위 r의 깊이(창 좌표) d(r) = 1 − (r + 1) × s. 셰이더 공용 깊이 함수(gl-program.ts VERTEX_PRELUDE)와 같은 식 */
export const depthOfRank = (rank: number, bits: number): number => 1 - (rank + 1) * depthStep(bits);

/** 쓸 수 있는 순위 상한 L = 2^(B−1) − 2 (d ≥ s > 0) */
export const rankLimit = (bits: number): number => 2 ** (bits - 1) - 2;

export interface StackingChanges {
  /** 전체를 다시 올려야 하는가(처음, 압축) */
  readonly full: boolean;
  /** 순위가 바뀐 칸(오름차순) */
  readonly slots: readonly number[];
}

export interface Stacking {
  /** 마지막으로 준 순위(없으면 −1) */
  readonly counter: number;
  readonly limit: number;
  /** 칸의 순위. 없으면 RANK_NONE */
  rankOf(slot: number): number;
  /** 새로 들어온 테이블을 맨 위에 둔다(이미 순위가 있으면 그대로) */
  place(slot: number): void;
  /** 지운 테이블의 순위를 버린다 */
  drop(slot: number): void;
  /** 칸들을 상대 순서를 지켜 맨 위로 올린다. 이미 맨 위 자리들을 같은 순서로 차지하면 바꾸지 않고 false */
  raise(slots: readonly number[]): boolean;
  /** 상한을 바꾼다(깊이 비트 수가 정해질 때). 넘는 순위가 있으면 압축한다 */
  setLimit(limit: number): void;
  /** 바뀐 칸 목록을 꺼내고 비운다 */
  takeChanges(): StackingChanges;
  /** 다음 takeChanges가 전체를 돌려주게 한다(순위 텍스처를 새로 만들 때) */
  markAll(): void;
  clear(): void;
}

export interface StackingOptions {
  /** 순위 상한 L. 기본 rankLimit(24). 시험이 압축을 보려고 낮춘다 */
  readonly limit?: number;
}

// @MX:ANCHOR: [AUTO] 쌓기 순위 상태 — 렌더링 데이터(추가·삭제), 올리기(상호작용), 순위 텍스처(렌더러), 마우스 아래 찾기가 함께 쓴다
// @MX:REASON: 그리는 순서(깊이)와 찾는 순서가 같은 순위를 봐야 사용자가 보는 테이블을 집는다(design.md §3.7·§5). 순위를 모델에 넣으면 "화면에서만 기억" 결정이 깨진다
export function createStacking(options: StackingOptions = {}): Stacking {
  let limit = options.limit ?? rankLimit(MAX_DEPTH_BITS);
  let ranks = new Float64Array(16).fill(RANK_NONE);
  let counter = -1;
  let full = true;
  const changed = new Set<number>();

  const ensure = (slot: number): void => {
    if (slot < ranks.length) return;
    let n = ranks.length;
    while (n <= slot) n *= 2;
    const grown = new Float64Array(n).fill(RANK_NONE);
    grown.set(ranks);
    ranks = grown;
  };
  const set = (slot: number, rank: number): void => {
    ensure(slot);
    ranks[slot] = rank;
    if (!full) changed.add(slot);
  };
  /** 살아 있는 칸을 지금 순서대로 0…n−1로 다시 매긴다(순서 그대로, 전체 다시 올림) */
  const compact = (): void => {
    const live: number[] = [];
    for (let s = 0; s < ranks.length; s++) if ((ranks[s] as number) !== RANK_NONE) live.push(s);
    live.sort((a, b) => (ranks[a] as number) - (ranks[b] as number));
    live.forEach((s, r) => {
      ranks[s] = r;
    });
    counter = live.length - 1;
    full = true;
    changed.clear();
  };
  /** k개를 더 줄 수 있게 한다(c + k가 L을 넘으면 먼저 압축) */
  const room = (k: number): void => {
    if (counter + k > limit) compact();
  };

  return {
    get counter() {
      return counter;
    },
    get limit() {
      return limit;
    },
    rankOf: (slot) => (slot >= 0 && slot < ranks.length ? (ranks[slot] as number) : RANK_NONE),
    place(slot) {
      ensure(slot);
      if ((ranks[slot] as number) !== RANK_NONE) return;
      room(1);
      set(slot, ++counter);
    },
    drop(slot) {
      if (slot < 0 || slot >= ranks.length || (ranks[slot] as number) === RANK_NONE) return;
      ranks[slot] = RANK_NONE;
      // 지운 칸의 텍스처 값은 쓰이지 않으므로 올리지 않는다
      changed.delete(slot);
    },
    raise(slots) {
      const set0 = [...new Set(slots)].filter(
        (s) => s >= 0 && s < ranks.length && (ranks[s] as number) !== RANK_NONE,
      );
      if (set0.length === 0) return false;
      set0.sort((a, b) => (ranks[a] as number) - (ranks[b] as number));
      // 이미 맨 위 k 자리를 차지하는가: 그보다 순위가 높은 다른 테이블이 없다
      const lowest = ranks[set0[0] as number] as number;
      let above = 0;
      for (let s = 0; s < ranks.length; s++) if ((ranks[s] as number) >= lowest) above++;
      if (above === set0.length) return false;
      room(set0.length);
      for (const s of set0) set(s, ++counter);
      return true;
    },
    setLimit(next) {
      limit = next;
      if (counter > limit) compact();
    },
    takeChanges() {
      const out: StackingChanges = {
        full,
        slots: full ? [] : [...changed].sort((a, b) => a - b),
      };
      full = false;
      changed.clear();
      return out;
    },
    markAll() {
      full = true;
      changed.clear();
    },
    clear() {
      ranks = new Float64Array(16).fill(RANK_NONE);
      counter = -1;
      full = true;
      changed.clear();
    },
  };
}
