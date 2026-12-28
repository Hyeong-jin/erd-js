// 패닝·확대 시나리오의 화면 단계 (SPEC-SITE-002 REQ-PERF-006, AC-PERF-006).
// bench/engine-device/src/page.ts의 panFit·zoom 시나리오와 같은 식이다.
import { describe, expect, it } from 'vitest';
import { SCENARIO_FRAMES, panSteps, zoomSteps } from '../src/perf/scenario';

const fit = { x: -500, y: -300, zoom: 0.125 };
const width = 1200;
const height = 800;

describe('pan steps (AC-PERF-006)', () => {
  const steps = panSteps(fit, width, 240);

  it('has 240 viewports and the default frame count is 240', () => {
    expect(SCENARIO_FRAMES).toBe(240);
    expect(steps).toHaveLength(240);
    expect(panSteps(fit, width)).toEqual(steps);
  });

  it('keeps the fit zoom and y and stays within ±0.25 × width / zoom of the fit x', () => {
    const reach = (0.25 * width) / fit.zoom;
    for (const step of steps) {
      expect(step.zoom).toBe(fit.zoom);
      expect(step.y).toBe(fit.y);
      expect(Math.abs(step.x - fit.x)).toBeLessThanOrEqual(reach + 1e-9);
    }
    // 사인 한 주기: 1/4 지점이 오른쪽 끝, 3/4 지점이 왼쪽 끝
    expect(steps[0]?.x).toBe(fit.x);
    expect(steps[60]?.x).toBeCloseTo(fit.x + reach, 9);
    expect(steps[180]?.x).toBeCloseTo(fit.x - reach, 9);
  });

  it('two generations are identical', () => {
    expect(panSteps(fit, width, 240)).toEqual(steps);
  });
});

describe('zoom steps (AC-PERF-006)', () => {
  const center = { x: fit.x + width / 2 / fit.zoom, y: fit.y + height / 2 / fit.zoom };

  it('has 240 viewports, starting at the fit zoom', () => {
    const steps = zoomSteps(fit, width, height, 240);
    expect(steps).toHaveLength(240);
    expect(zoomSteps(fit, width, height)).toEqual(steps);
    expect(steps[0]?.zoom).toBe(fit.zoom);
    // 반 주기에서 배율 1에 닿는다
    expect(steps[120]?.zoom).toBeCloseTo(1, 12);
  });

  it('every step lies between the fit zoom and 1 inclusive and keeps the fit center', () => {
    for (const step of zoomSteps(fit, width, height, 240)) {
      expect(step.zoom).toBeGreaterThanOrEqual(fit.zoom);
      expect(step.zoom).toBeLessThanOrEqual(1);
      expect(step.x + width / 2 / step.zoom).toBeCloseTo(center.x, 6);
      expect(step.y + height / 2 / step.zoom).toBeCloseTo(center.y, 6);
    }
  });

  it('also stays between 1 and a fit zoom above 1 (a small schema)', () => {
    const near = { x: 10, y: 20, zoom: 2 };
    const steps = zoomSteps(near, width, height, 240);
    expect(steps[0]?.zoom).toBe(2);
    for (const step of steps) {
      expect(step.zoom).toBeGreaterThanOrEqual(1);
      expect(step.zoom).toBeLessThanOrEqual(2);
    }
  });

  it('two generations are identical', () => {
    expect(zoomSteps(fit, width, height, 240)).toEqual(zoomSteps(fit, width, height, 240));
  });
});
