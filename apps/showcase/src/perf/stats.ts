// 성능 페이지의 통계 함수 (SPEC-SITE-002 REQ-PERF-006·007, plan.md §D.3, 결정 D3).
// 순수 함수만 둔다. 백분위수와 프레임 간격 정의는 bench/engine-device/src/metrics.ts(percentile·frameStats)와 같다
// (그 모듈은 import하지 않고 같은 정의를 여기 둔다). 평균은 새 코드다. 빈 입력은 NaN이고 화면에는 "—"로 보인다.

/** 산술 평균. 빈 입력은 NaN */
export function mean(values: readonly number[]): number {
  if (values.length === 0) return Number.NaN;
  let sum = 0;
  for (const value of values) sum += value;
  return sum / values.length;
}

// @MX:ANCHOR: [AUTO] 모든 측정값의 백분위수 정의 — 패닝·확대 p95, 편집 p95, 화면 갱신 간격(중앙값)이 이 함수를 지난다.
// @MX:REASON: bench/engine-device/src/metrics.ts percentile과 같은 최근접 순위 정의여야 기준 기기 측정과 같은 뜻의 값이 된다(AC-PERF-005). 바꾸면 페이지의 모든 숫자가 바뀐다.
/** 최근접 순위 백분위수: 정렬한 사본에서 순위 max(1, ⌈p/100 × n⌉)의 값. 빈 입력은 NaN */
export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return Number.NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
  return sorted[rank - 1] as number;
}

/** 중앙값 = 최근접 순위 50번째 백분위수(개수가 짝수면 가운데 두 값 중 작은 값) */
export const median = (values: readonly number[]): number => percentile(values, 50);

/** requestAnimationFrame 시각 목록에서 앞쪽 준비 프레임(warmup개) 시각을 버린 뒤 이웃 시각의 차이를 낸다 */
export function frameIntervals(timestamps: readonly number[], warmup: number): number[] {
  const used = timestamps.slice(warmup);
  const intervals: number[] = [];
  for (let i = 1; i < used.length; i++)
    intervals.push((used[i] as number) - (used[i - 1] as number));
  return intervals;
}

export interface IntervalStats {
  /** 간격 수 */
  readonly frames: number;
  readonly mean: number;
  readonly p95: number;
  /** 1000 / 평균 간격 */
  readonly fps: number;
}

/** 프레임 간격 통계(준비 프레임은 버린다). FPS는 평균 간격에서 낸다 */
export function intervalStats(timestamps: readonly number[], warmup: number): IntervalStats {
  const intervals = frameIntervals(timestamps, warmup);
  const average = mean(intervals);
  return {
    frames: intervals.length,
    mean: average,
    p95: percentile(intervals, 95),
    fps: 1000 / average,
  };
}

/** 화면 갱신 간격 추정: 쉬는 프레임 시각들의 간격 중앙값 */
export const refreshInterval = (timestamps: readonly number[]): number =>
  median(frameIntervals(timestamps, 0));

export interface LatencyStats {
  readonly samples: number;
  readonly mean: number;
  readonly p95: number;
}

/** 지연 표본 통계(편집 반영) */
export const latencyStats = (samples: readonly number[]): LatencyStats => ({
  samples: samples.length,
  mean: mean(samples),
  p95: percentile(samples, 95),
});

/** 화면 표시용 숫자. NaN·무한대는 "—" */
export const formatMs = (value: number, digits = 1): string =>
  Number.isFinite(value) ? value.toFixed(digits) : '—';
