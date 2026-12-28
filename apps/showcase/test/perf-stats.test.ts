// 성능 페이지의 통계 함수 (SPEC-SITE-002 REQ-PERF-006·007, AC-PERF-005).
// 백분위수는 bench/engine-device/src/metrics.ts percentile과 같은 최근접 순위 정의여야 한다.
import { describe, expect, it } from 'vitest';
import {
  formatMs,
  frameIntervals,
  intervalStats,
  latencyStats,
  mean,
  median,
  percentile,
  refreshInterval,
} from '../src/perf/stats';

const range = (n: number): number[] => Array.from({ length: n }, (_, i) => i + 1);

describe('mean and nearest-rank percentile (AC-PERF-005)', () => {
  it('mean([10, 20, 30]) is 20', () => {
    expect(mean([10, 20, 30])).toBe(20);
  });

  it('p95 of 1..100 is 95 and of 1..20 is 19, as in bench/engine-device percentile', () => {
    expect(percentile(range(100), 95)).toBe(95);
    expect(percentile(range(20), 95)).toBe(19);
  });

  it('sorts a copy and leaves the input order unchanged', () => {
    const values = [30, 10, 20];
    expect(percentile(values, 50)).toBe(20);
    expect(values).toEqual([30, 10, 20]);
  });

  it('p0 takes the smallest value (rank is at least 1)', () => {
    expect(percentile([5, 3, 9], 0)).toBe(3);
  });

  it('the median is the nearest-rank 50th percentile: the lower middle value for an even count', () => {
    expect(median([16, 17, 18, 100])).toBe(17);
    expect(median([18, 16, 17])).toBe(17);
  });

  it('empty input yields NaN for mean, percentile, and median', () => {
    expect(mean([])).toBeNaN();
    expect(percentile([], 95)).toBeNaN();
    expect(median([])).toBeNaN();
  });
});

describe('frame intervals (AC-PERF-005)', () => {
  it('drops the warm-up timestamps before differencing', () => {
    // 앞 두 시각(0, 100)을 버리면 간격은 110→126→142 사이의 16, 16
    expect(frameIntervals([0, 100, 110, 126, 142], 2)).toEqual([16, 16]);
  });

  it('a single timestamp left after warm-up gives no interval', () => {
    expect(frameIntervals([0, 16, 32], 2)).toEqual([]);
  });

  it('interval stats report the count, mean, p95, and FPS = 1000 / mean interval', () => {
    // 간격 10, 20, 30, 40 → 평균 25, p95 40, FPS 40
    const stats = intervalStats([0, 10, 30, 60, 100], 0);
    expect(stats).toEqual({ frames: 4, mean: 25, p95: 40, fps: 40 });
  });

  it('interval stats of too few frames are all NaN with zero frames', () => {
    const stats = intervalStats([5], 0);
    expect(stats.frames).toBe(0);
    expect(stats.mean).toBeNaN();
    expect(stats.p95).toBeNaN();
    expect(stats.fps).toBeNaN();
  });

  it('the refresh interval is the median of the idle frame intervals', () => {
    // 간격 16, 17, 18, 100 → 중앙값 17
    expect(refreshInterval([0, 16, 33, 51, 151])).toBe(17);
    expect(refreshInterval([])).toBeNaN();
  });
});

describe('latency stats (AC-PERF-005)', () => {
  it('reports the sample count, mean, and p95', () => {
    expect(latencyStats([10, 20, 30])).toEqual({ samples: 3, mean: 20, p95: 30 });
  });

  it('no samples gives NaN mean and p95', () => {
    const stats = latencyStats([]);
    expect(stats.samples).toBe(0);
    expect(stats.mean).toBeNaN();
    expect(stats.p95).toBeNaN();
  });
});

describe('formatting (AC-PERF-005)', () => {
  it('formats a number with one decimal by default and a given digit count', () => {
    expect(formatMs(16.666)).toBe('16.7');
    expect(formatMs(20, 0)).toBe('20');
  });

  it('formats NaN and non-finite values as an em dash', () => {
    expect(formatMs(Number.NaN)).toBe('—');
    expect(formatMs(Number.POSITIVE_INFINITY)).toBe('—');
  });
});
