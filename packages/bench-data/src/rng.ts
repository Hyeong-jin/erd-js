// 시드 고정 의사 난수 (design.md §10).

// @MX:NOTE: [AUTO] 결정성 계약 — 생성기의 모든 무작위 선택은 이 xorshift32 한 개의 수열에서만 나온다.
// Math.random, Date, 객체 키 순서 같은 외부 상태를 쓰지 않으므로 같은 시드는 바이트 단위로 같은 출력을 만든다.
// 호출 순서가 바뀌면 출력이 바뀐다. 생성 단계의 순서를 바꾸면 기준 해시(테스트·보고서)를 함께 갱신해야 한다.

export interface Rng {
  /** [0, 1) 구간의 수 */
  next(): number;
  /** [min, max] 정수 */
  int(minInclusive: number, maxInclusive: number): number;
  bool(probability: number): boolean;
  pick<T>(items: readonly T[]): T;
  /** 배열을 제자리에서 섞는다 (Fisher–Yates) */
  shuffle<T>(items: T[]): T[];
}

/** 32비트 xorshift (Marsaglia 13·17·5). 시드는 섞은 뒤 쓰고, 0이 되면 고정 상수로 바꾼다. */
export function createXorshift32(seed: number): Rng {
  let state = Math.imul((seed ^ 0x9e3779b9) >>> 0, 0x85ebca6b) >>> 0;
  state = (state ^ (state >>> 13)) >>> 0;
  if (state === 0) state = 0x6d2b79f5;
  const next = (): number => {
    let x = state;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    state = x >>> 0;
    return state / 4294967296;
  };
  const int = (min: number, max: number): number => min + Math.floor(next() * (max - min + 1));
  return {
    next,
    int,
    bool: (probability) => next() < probability,
    pick: (items) => {
      const item = items[Math.floor(next() * items.length)];
      if (item === undefined) throw new Error('pick from empty list');
      return item;
    },
    shuffle: (items) => {
      for (let i = items.length - 1; i > 0; i--) {
        const j = int(0, i);
        const tmp = items[i] as (typeof items)[number];
        items[i] = items[j] as (typeof items)[number];
        items[j] = tmp;
      }
      return items;
    },
  };
}
