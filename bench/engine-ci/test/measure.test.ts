import { describe, expect, it } from 'vitest';
import { percentile } from '../../engine-device/src/metrics.js';
import { SCENARIO_FRAMES, SCENARIO_TABLES, singleFrameScenarios } from '../src/measure.js';
import { SCENARIOS } from '../src/scenarios.js';

// CI 대리 지표 측정 걸음 수 (SPEC-ENGINE-001 M8a 후속, AC-ENG-023, design.md §9.2).
// 사용자 결정(2026-11-09, "측정 걸음 늘리기 (권장)"): 프레임이 1 ms 남짓인 시나리오(tableDrag)의 CPU p95가 +25% 띠를 넘나들어,
// 허용 오차를 넓히지 않고 측정 걸음을 60 → 240으로 늘린다. 240은 기준 기기 측정 키트(bench/engine-device/src/page.ts)의
// 움직임 한 주기(2π · i / 240)와 같아, 걸음당 움직임이 기준 기기와 같아진다.

describe('여러 프레임 시나리오 측정 걸음 수', () => {
  it('기준 기기 키트의 한 주기와 같은 240걸음이다', () => {
    expect(SCENARIO_FRAMES).toBe(240);
  });

  it('p95(nearest-rank)를 정하는 값 위로 12개가 남는다(60걸음이면 3개 — 느린 프레임 하나가 p95를 바로 옮긴다)', () => {
    const values = Array.from({ length: SCENARIO_FRAMES }, (_, i) => i + 1);
    const p95 = percentile(values, 95);
    expect(p95).toBe(228);
    expect(values.filter((v) => v > p95)).toHaveLength(12);
  });
});

// 그림자 켬 경로 감시(SPEC-ENGINE-001 T-081, design.md §3.3.3·§9.2): 한 프레임 시나리오 tables-1000/columnShadow를 더한다(24 → 25개)
describe('측정 시나리오 이름', () => {
  it('한 프레임 시나리오 19개(1,000은 columnShadow 포함 7개, 5,000·10,000은 6개)와 여러 프레임 6개, 모두 25개', () => {
    const single = singleFrameScenarios();
    expect(single).toHaveLength(19);
    expect(single.filter((s) => s.startsWith('tables-1000/'))).toEqual([
      'tables-1000/fit',
      'tables-1000/middle',
      'tables-1000/column',
      'tables-1000/columnRepeat',
      'tables-1000/columnShadow',
      'tables-1000/drag',
      'tables-1000/edit',
    ]);
    expect(single.filter((s) => s.endsWith('/columnShadow'))).toEqual(['tables-1000/columnShadow']);
    const all = [...single, ...SCENARIOS.map((n) => `tables-${SCENARIO_TABLES}/${n}`)];
    expect(all).toHaveLength(25);
    expect(new Set(all).size).toBe(25);
  });
});
