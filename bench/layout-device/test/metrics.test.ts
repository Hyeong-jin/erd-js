import { describe, expect, it } from 'vitest';
import { countOverlaps, judge, meanRelationshipLength } from '../src/metrics.mjs';

describe('countOverlaps', () => {
  it('내부가 겹치는 쌍만 센다 (변만 닿는 것은 겹침이 아니다)', () => {
    const width = [10, 10, 10];
    const height = [10, 10, 10];
    // 0과 1은 변만 닿고, 2(x -5~5)는 0과만 내부가 겹친다.
    expect(countOverlaps([0, 0, 10, 0, -5, 5], width, height)).toBe(1);
  });

  it('위치가 유한하지 않은 테이블은 뺀다', () => {
    expect(countOverlaps([0, 0, NaN, NaN], [10, 10], [10, 10])).toBe(0);
  });

  it('세로로 긴 사슬에서도 겹침을 찾는다 (넓게 퍼진 축으로 정렬)', () => {
    const n = 50;
    const positions = Array.from({ length: n }, (_, i) => [0, i * 10]).flat();
    positions[2 * 49 + 1] = 485; // 마지막 테이블이 바로 앞 테이블(480~490)과 겹친다
    expect(countOverlaps(positions, Array(n).fill(10), Array(n).fill(10))).toBe(1);
  });
});

describe('meanRelationshipLength', () => {
  it('양 끝 사각형 중심 사이 거리의 평균이고 자기 참조는 0이다', () => {
    const input = {
      width: [10, 10],
      height: [10, 10],
      edgeParent: [0, 0],
      edgeChild: [1, 0],
    };
    expect(meanRelationshipLength([0, 0, 30, 40], input)).toBe(25);
  });

  it('관계가 없으면 0이다', () => {
    const input = { width: [10], height: [10], edgeParent: [], edgeChild: [] };
    expect(meanRelationshipLength([0, 0], input)).toBe(0);
  });
});

describe('judge — 기준 기기 판정', () => {
  const ok = (totalMs: number, overlaps = 0) => ({ status: 'ok', totalMs, overlaps });

  it('3회 모두 성공하고 중앙값이 목표 이하, 겹침 0이면 통과한다', () => {
    expect(judge([ok(300), ok(100), ok(200)], 3, 10_000)).toEqual({ pass: true, medianMs: 200 });
  });

  it('중앙값이 목표를 넘으면 실패한다', () => {
    expect(judge([ok(9_000), ok(11_000), ok(12_000)], 3, 10_000).pass).toBe(false);
  });

  it('한 번이라도 겹침이 있으면 실패한다', () => {
    expect(judge([ok(100), ok(100, 1), ok(100)], 3, 10_000).pass).toBe(false);
  });

  it('실패·시간 초과한 실행이 있으면 실패한다', () => {
    const outcomes = [ok(100), ok(100), { status: 'timeout' }];
    expect(judge(outcomes, 3, 10_000)).toEqual({ pass: false, medianMs: 100 });
  });

  it('성공한 실행이 없으면 중앙값이 없다', () => {
    expect(judge([{ status: 'error' }], 3, 10_000)).toEqual({ pass: false, medianMs: null });
  });
});
