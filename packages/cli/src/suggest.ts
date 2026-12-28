// 비슷한 이름 제안(SPEC-CLI-001 design.md §6.2, REQ-CLI-017, 결정 DD12). 후보 하나만, 결정적으로, 비용 상한을 두고 고른다.
// @MX:NOTE: [AUTO] 순서 규칙(§6.2 4단계) — (가) 소문자로 바꿔 같음 (나) 거리 작음 (다) 길이 차이 작음 (라) 후보 순서 앞.
// 대소문자만 다른 후보(TABLE → table)는 거리와 상관없이 문턱 안으로 본다(DD12 "대소문자만 다른 경우를 맨 앞에").
// 그 밖의 후보는 대소문자를 가리는 최적 정렬 거리(OSA)가 문턱 이하일 때만 쓴다.
// 상한: 질의 64글자(UTF-16 단위), 후보 앞 2,000개(바꿔 쓰기 표 후보는 세지 않음), 쌍마다 O(|q|·(2t+1)).

/** 후보 하나: 비교할 이름과 보일 값. 받는 키·테이블·컬럼·고정 목록 후보는 둘이 같다 */
export interface Candidate {
  readonly compare: string;
  readonly show: string;
}

export interface SuggestOptions {
  /** 바꿔 쓰기 표: 받지 않는 낱말(소문자) → 보일 erd 낱말(§6.2 표) */
  readonly rewrites?: ReadonlyMap<string, string>;
  /** 시험용 계수기: 거리를 잰 후보 수를 더한다 */
  readonly stats?: { measured: number };
}

/** 질의 최대 길이(UTF-16 단위) */
export const MAX_QUERY = 64;
/** 거리를 재는 후보 수 상한(바꿔 쓰기 표 후보 제외) */
export const MAX_CANDIDATES = 2000;

/** 문턱: 4글자 이하 1, 8글자 이하 2, 그보다 길면 3 */
export const threshold = (length: number): number => (length <= 4 ? 1 : length <= 8 ? 2 : 3);

/**
 * 최적 정렬 거리(삽입·삭제·바꾸기·이웃 바꿈, 비용 1). 대각선 띠 너비 `2·limit + 1`만 계산하고,
 * 거리가 `limit`을 넘으면 `limit + 1`을 돌려준다(띠 안 최솟값이 넘는 순간 멈춘다).
 */
export function boundedDistance(a: string, b: string, limit: number): number {
  const over = limit + 1;
  if (Math.abs(a.length - b.length) > limit) return over;
  let before: number[] = [];
  let previous = Array.from({ length: b.length + 1 }, (_, j) => (j <= limit ? j : over));
  for (let i = 1; i <= a.length; i++) {
    const current = new Array<number>(b.length + 1).fill(over);
    if (i <= limit) current[0] = i;
    let rowMin = current[0] ?? over;
    const from = Math.max(1, i - limit);
    const to = Math.min(b.length, i + limit);
    for (let j = from; j <= to; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let value = Math.min(
        (previous[j] ?? over) + 1,
        (current[j - 1] ?? over) + 1,
        (previous[j - 1] ?? over) + cost,
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        value = Math.min(value, (before[j - 2] ?? over) + 1);
      }
      current[j] = Math.min(value, over);
      rowMin = Math.min(rowMin, current[j] ?? over);
    }
    if (rowMin > limit) return over;
    before = previous;
    previous = current;
  }
  return Math.min(previous[b.length] ?? over, over);
}

const toCandidate = (name: string | Candidate): Candidate =>
  typeof name === 'string' ? { compare: name, show: name } : name;

type Rank = readonly [caseOnly: number, distance: number, lengthGap: number, order: number];

function before(a: Rank, b: Rank): boolean {
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return (a[i] ?? 0) < (b[i] ?? 0);
  }
  return false;
}

/**
 * 질의에 가장 가까운 후보의 보일 값 하나를 돌려준다. 문턱 안에 후보가 없으면 null.
 * 0단계: 질의를 소문자로 바꾼 값이 바꿔 쓰기 표의 키이면 거리를 재지 않고 그 값을 돌려준다(C14 increment → auto).
 */
export function suggest(
  query: string,
  names: readonly (string | Candidate)[],
  options: SuggestOptions = {},
): string | null {
  const rewrites = options.rewrites ?? new Map<string, string>();
  const exact = rewrites.get(query.toLowerCase());
  if (exact !== undefined) return exact;
  if (query.length === 0 || query.length > MAX_QUERY) return null;

  const limit = threshold(query.length);
  const lower = query.toLowerCase();
  const pool = [
    ...names.slice(0, MAX_CANDIDATES).map(toCandidate),
    ...[...rewrites].map(([compare, show]) => ({ compare, show })),
  ];
  let best: { rank: Rank; show: string } | null = null;
  pool.forEach((candidate, order) => {
    // 5단계: 대소문자까지 같은 후보는 제안하지 않는다
    if (candidate.compare === query) return;
    const caseOnly = candidate.compare.toLowerCase() === lower;
    const lengthGap = Math.abs(candidate.compare.length - query.length);
    let distance = 0;
    if (!caseOnly) {
      if (lengthGap > limit) return;
      if (options.stats !== undefined) options.stats.measured++;
      distance = boundedDistance(query, candidate.compare, limit);
      if (distance > limit) return;
    }
    const rank: Rank = [caseOnly ? 0 : 1, distance, lengthGap, order];
    if (best === null || before(rank, best.rank)) best = { rank, show: candidate.show };
  });
  return (best as { show: string } | null)?.show ?? null;
}
