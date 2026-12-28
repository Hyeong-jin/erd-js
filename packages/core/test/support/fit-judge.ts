import { expect } from 'vitest';
import type { Viewport } from '../../src/model/types.js';
import { MAX_ZOOM, MIN_ZOOM } from '../../src/render/view.js';

// SPEC-UI-005 acceptance.md 공통 조건의 맞춤 판정 F(target, insets).
// 화면 맞춤 뒤 대상 사각형의 화면 상자 S와 남은 칸 A = [left, W − right] × [top, H − bottom]에 대해
// (a) S가 A를 24 CSS px 줄인 사각형 안에 있다(±0.5 px), (b) 가로나 세로 한쪽에서 S가 줄인 사각형의 두 변에 닿는다(±0.5 px),
// (c) S의 가운데가 A의 가운데다(±0.5 px).

export interface Insets4 {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface WorldBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const NO_INSETS: Insets4 = { top: 0, right: 0, bottom: 0, left: 0 };

export function expectFit(
  target: WorldBox,
  vp: Viewport,
  width: number,
  height: number,
  insets: Insets4,
): void {
  const tol = 0.5;
  const s = {
    left: (target.x - vp.x) * vp.zoom,
    top: (target.y - vp.y) * vp.zoom,
    right: (target.x + target.w - vp.x) * vp.zoom,
    bottom: (target.y + target.h - vp.y) * vp.zoom,
  };
  const inner = {
    left: insets.left + 24,
    top: insets.top + 24,
    right: width - insets.right - 24,
    bottom: height - insets.bottom - 24,
  };
  // (a) 줄인 사각형 안
  expect(s.left).toBeGreaterThanOrEqual(inner.left - tol);
  expect(s.top).toBeGreaterThanOrEqual(inner.top - tol);
  expect(s.right).toBeLessThanOrEqual(inner.right + tol);
  expect(s.bottom).toBeLessThanOrEqual(inner.bottom + tol);
  // (b) 한쪽 방향에서 두 변에 닿음(배율이 상하한에 걸리면 판정하지 않음)
  const clamped = vp.zoom === MAX_ZOOM || vp.zoom === MIN_ZOOM;
  const touchesX = Math.abs(s.left - inner.left) <= tol && Math.abs(s.right - inner.right) <= tol;
  const touchesY = Math.abs(s.top - inner.top) <= tol && Math.abs(s.bottom - inner.bottom) <= tol;
  if (!clamped) expect(touchesX || touchesY).toBe(true);
  // (c) 가운데가 남은 칸 가운데
  expect(
    Math.abs((s.left + s.right) / 2 - (insets.left + (width - insets.right)) / 2),
  ).toBeLessThanOrEqual(tol);
  expect(
    Math.abs((s.top + s.bottom) / 2 - (insets.top + (height - insets.bottom)) / 2),
  ).toBeLessThanOrEqual(tol);
}
