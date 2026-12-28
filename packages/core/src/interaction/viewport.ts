// 화면 상태 계산 (SPEC-ENGINE-001 T-035, design.md §6.2, REQ-ENG-012).
// 휠·핀치(ctrl+휠)는 포인터 위치 기준 확대, 이동은 화면 이동량을 월드로 옮긴다. 배율 범위는 render/view.ts(0.005~4).
// 화면 맞춤·선택 영역 확대는 짧은 애니메이션이고, prefers-reduced-motion이면 즉시 이동한다(판단은 호출하는 쪽).
// 순수 계산이다. 브라우저 객체를 읽지 않는다(REQ-ENG-024).
import type { Viewport } from '../model/types.js';
import type { Rect } from '../render/render-data/tables.js';
import { clampZoom } from '../render/view.js';

/** 휠 delta 한 줄(deltaMode 1)의 CSS px 환산값 */
export const LINE_HEIGHT_PX = 16;

// @MX:NOTE: [AUTO] 휠 감도: 1 CSS px당 배율 e^(-0.002), 핀치(ctrl+휠)는 e^(-0.01). 마우스 휠 한 칸(약 100px)은 약 18% 확대·축소.
// 트랙패드 핀치는 delta가 작게 여러 번 오므로 더 크게 반응시킨다(design.md §11 "브라우저별 휠 차이"는 M8 기준 기기 확인)
const WHEEL_SENSITIVITY = 0.002;
const PINCH_SENSITIVITY = 0.01;

/** 화면 맞춤·선택 영역 확대 애니메이션 길이(ms) */
export const FIT_ANIMATION_MS = 200;

export interface WheelInput {
  readonly deltaY: number;
  /** 0 px, 1 줄, 2 쪽 */
  readonly deltaMode: number;
  /** 트랙패드 핀치는 ctrl+휠로 온다 */
  readonly ctrlKey: boolean;
  /** 가로 이동량(트랙패드 두 손가락, Shift+휠). 없으면 0 */
  readonly deltaX?: number;
  /** Cmd(macOS)+휠은 확대·축소다 */
  readonly metaKey?: boolean;
  /** Shift+휠(가로 delta가 없을 때)은 가로 이동이다 */
  readonly shiftKey?: boolean;
}

/** 휠 입력이 확대·축소인가. Ctrl(트랙패드 핀치 포함)·Cmd를 누른 휠만 확대·축소, 나머지는 화면 이동 */
export const isZoomWheel = (input: WheelInput): boolean => input.ctrlKey || input.metaKey === true;

/** 휠 입력 하나의 화면 이동량(CSS px). 내용이 delta 반대로 움직이도록 panBy에 그대로 넘길 값의 부호를 뒤집어 돌려준다 */
export function wheelPanDelta(input: WheelInput, pageHeight: number): { dx: number; dy: number } {
  const unit = input.deltaMode === 1 ? LINE_HEIGHT_PX : input.deltaMode === 2 ? pageHeight : 1;
  let x = (input.deltaX ?? 0) * unit;
  let y = input.deltaY * unit;
  // Shift+휠로 가로 delta를 주지 않는 환경(일부 Windows 마우스)은 세로 delta를 가로로 쓴다
  if (input.shiftKey === true && x === 0) {
    x = y;
    y = 0;
  }
  return {
    dx: Number.isFinite(x) ? -x : 0,
    dy: Number.isFinite(y) ? -y : 0,
  };
}

export const screenToWorld = (v: Viewport, sx: number, sy: number): { x: number; y: number } => ({
  x: v.x + sx / v.zoom,
  y: v.y + sy / v.zoom,
});

export const worldToScreen = (v: Viewport, wx: number, wy: number): { x: number; y: number } => ({
  x: (wx - v.x) * v.zoom,
  y: (wy - v.y) * v.zoom,
});

/** 화면 점 (sx, sy) 아래의 월드 점을 그 자리에 둔 채 배율을 factor배 한다 */
export function zoomAt(v: Viewport, factor: number, sx: number, sy: number): Viewport {
  const zoom = clampZoom(v.zoom * factor);
  const w = screenToWorld(v, sx, sy);
  return { x: w.x - sx / zoom, y: w.y - sy / zoom, zoom };
}

/** 화면 가운데 기준 확대(공개 API zoomBy) */
export const zoomAroundCenter = (
  v: Viewport,
  factor: number,
  cssWidth: number,
  cssHeight: number,
): Viewport => zoomAt(v, factor, cssWidth / 2, cssHeight / 2);

/** 화면 이동량(CSS px)만큼 내용을 따라 옮긴다 */
export const panBy = (v: Viewport, dx: number, dy: number): Viewport => ({
  x: v.x - dx / v.zoom,
  y: v.y - dy / v.zoom,
  zoom: v.zoom,
});

/** 휠 입력 하나의 배율. 아래로(양수) 축소, 위로 확대 */
export function wheelZoomFactor(input: WheelInput, pageHeight: number): number {
  const unit = input.deltaMode === 1 ? LINE_HEIGHT_PX : input.deltaMode === 2 ? pageHeight : 1;
  const pixels = input.deltaY * unit;
  if (!Number.isFinite(pixels) || pixels === 0) return 1;
  return Math.exp(-pixels * (input.ctrlKey ? PINCH_SENSITIVITY : WHEEL_SENSITIVITY));
}

/** 사각형들의 경계 상자. 없으면 null */
export function boundsOfRects(rects: Iterable<Rect>): Rect | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const r of rects) {
    minX = Math.min(minX, r.x);
    minY = Math.min(minY, r.y);
    maxX = Math.max(maxX, r.x + r.w);
    maxY = Math.max(maxY, r.y + r.h);
  }
  return Number.isFinite(minX) ? { x: minX, y: minY, w: maxX - minX, h: maxY - minY } : null;
}

export interface ViewportAnimation {
  /** 시각 now의 화면 상태. 끝났으면 done(마지막 상태는 정확히 도착 상태) */
  at(now: number): { viewport: Viewport; done: boolean };
}

/**
 * 출발 → 도착 애니메이션. 배율은 로그 보간, 화면 가운데의 월드 점은 직선 보간, 감속(ease-out cubic).
 */
export function createViewportAnimation(
  from: Viewport,
  to: Viewport,
  start: number,
  cssWidth: number,
  cssHeight: number,
  duration: number = FIT_ANIMATION_MS,
): ViewportAnimation {
  const c0 = screenToWorld(from, cssWidth / 2, cssHeight / 2);
  const c1 = screenToWorld(to, cssWidth / 2, cssHeight / 2);
  const z0 = Math.log(from.zoom);
  const z1 = Math.log(to.zoom);
  return {
    at(now) {
      const t = duration <= 0 ? 1 : Math.min(1, Math.max(0, (now - start) / duration));
      if (t >= 1) return { viewport: { ...to }, done: true };
      if (t <= 0) return { viewport: { ...from }, done: false };
      const e = 1 - (1 - t) ** 3;
      const zoom = Math.exp(z0 + (z1 - z0) * e);
      const cx = c0.x + (c1.x - c0.x) * e;
      const cy = c0.y + (c1.y - c0.y) * e;
      return {
        viewport: { x: cx - cssWidth / 2 / zoom, y: cy - cssHeight / 2 / zoom, zoom },
        done: false,
      };
    },
  };
}
