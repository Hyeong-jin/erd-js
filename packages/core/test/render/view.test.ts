import { describe, expect, it } from 'vitest';
import { createRenderData } from '../../src/render/render-data/index.js';
import { MAX_ZOOM, MIN_ZOOM, clampZoom, fitBounds } from '../../src/render/view.js';
import { benchSchemaWithPositions } from '../support/bench-schema.js';
import { smallSchema } from '../support/render-schema.js';
import { expectFit } from '../support/fit-judge.js';

// 화면 상태 계산: 배율 범위와 전체 보기 (design.md §6.2). M1 scene.ts의 화면 맞춤을 렌더링 데이터 경계 상자 기준으로 옮겼다.

describe('배율 범위', () => {
  it('배율 하한은 0.005, 상한은 4다 (design.md §6.2, 2026-11-07 사용자 결정, SPEC v0.4.2)', () => {
    expect(MIN_ZOOM).toBe(0.005);
    expect(MAX_ZOOM).toBe(4);
    expect(clampZoom(0)).toBe(0.005);
    expect(clampZoom(9)).toBe(4);
    expect(clampZoom(Number.NaN)).toBe(1);
  });
});

describe('전체 보기', () => {
  it('모든 테이블이 CSS 크기 안에 들어오는 배율과 위치다', () => {
    const rd = createRenderData(smallSchema);
    const view = fitBounds(rd.bounds(), 800, 600);
    for (let i = 0; i < rd.tables.count; i++) {
      const r = rd.tables.rect(i);
      expect((r.x - view.x) * view.zoom).toBeGreaterThanOrEqual(0);
      expect((r.x + r.w - view.x) * view.zoom).toBeLessThanOrEqual(800);
      expect((r.y + r.h - view.y) * view.zoom).toBeLessThanOrEqual(600);
    }
  });

  it('테이블이 없으면 배율 1, 아주 작으면 상한 4로 자른다', () => {
    expect(fitBounds(null, 800, 600)).toEqual({ x: 0, y: 0, zoom: 1 });
    expect(fitBounds({ x: 0, y: 0, w: 10, h: 10 }, 100_000, 100_000).zoom).toBe(4);
  });

  it('1만 개 mixed 벤치마크 배치의 전체 보기가 1280×800에 다 들어간다(배율 약 0.0205, 경계 상자 네 모서리 모두 화면 안)', () => {
    const rd = createRenderData(benchSchemaWithPositions(10_000));
    const b = rd.bounds();
    if (!b) throw new Error('no bounds');
    const view = fitBounds(b, 1280, 800);
    // 배율은 배치 결과 크기를 따른다. SPEC-LAYOUT-001 M2(방향 고르기·목표 비 1.6 줄 감싸기)에서 약 0.011 → 약 0.026,
    // M6(0.2.4 L23, 표 크기가 렌더러 규칙 머리 30·행 24·폭 상한 없음을 따름)에서 약 0.026 → 0.02053
    expect(view.zoom).toBeGreaterThan(0.019);
    expect(view.zoom).toBeLessThan(0.022);
    for (const [x, y] of [
      [b.x, b.y],
      [b.x + b.w, b.y],
      [b.x, b.y + b.h],
      [b.x + b.w, b.y + b.h],
    ] as const) {
      const sx = (x - view.x) * view.zoom;
      const sy = (y - view.y) * view.zoom;
      expect(sx).toBeGreaterThanOrEqual(0);
      expect(sx).toBeLessThanOrEqual(1280);
      expect(sy).toBeGreaterThanOrEqual(0);
      expect(sy).toBeLessThanOrEqual(800);
    }
  });
});

// SPEC-UI-005 REQ-FIT-003: 화면 맞춤이 보기 여백을 뺀 남은 칸 안에 맞춘다
describe('AC-FIT-003 보기 여백을 피하는 맞춤 (순수 함수)', () => {
  const target = { x: 0, y: 0, w: 1000, h: 500 };

  it('(1) 여백이 없으면 바꾸기 전 fitBounds 결과와 같다(특성 값: 142afe9에서 잰 값)', () => {
    // .local/verify/SPEC-UI-005-M1/preflight-char-fitbounds.txt
    const before = { x: -25.210084033613498, y: -117.64705882352945, zoom: 0.952 };
    for (const v of [
      fitBounds(target, 1000, 700),
      fitBounds(target, 1000, 700, { top: 0, right: 0, bottom: 0, left: 0 }),
    ]) {
      expect(Math.abs(v.x - before.x)).toBeLessThanOrEqual(1e-9);
      expect(Math.abs(v.y - before.y)).toBeLessThanOrEqual(1e-9);
      expect(Math.abs(v.zoom - before.zoom)).toBeLessThanOrEqual(1e-9);
    }
  });

  it('(2) 위쪽 여백 46이면 남은 칸 안에 맞춘다(판정 F)', () => {
    const insets = { top: 46, right: 0, bottom: 0, left: 0 };
    expectFit(target, fitBounds(target, 1000, 700, insets), 1000, 700, insets);
  });

  it('(3) 네 방향 (40, 30, 20, 10)이면 남은 칸 안에 맞춘다(판정 F)', () => {
    const insets = { top: 40, right: 30, bottom: 20, left: 10 };
    expectFit(target, fitBounds(target, 1000, 700, insets), 1000, 700, insets);
  });
});
