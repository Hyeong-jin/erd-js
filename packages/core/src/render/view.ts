// 화면 상태 계산 (SPEC-ENGINE-001 design.md §6.2). 배율 범위와 전체 보기.
// 휠·핀치·패닝·애니메이션은 M2(T-035)다.
import type { ViewInsets } from '../editor/types.js';
import type { Viewport } from '../model/types.js';
import type { Rect } from './render-data/tables.js';

// @MX:NOTE: [AUTO] 배율 범위 기본 0.005~4 (design.md §6.2, 2026-11-07 사용자 결정 SPEC v0.4.2).
// 하한 0.005로 1만 개 벤치마크 배치(필요 배율 약 0.011)도 전체 보기에 다 들어간다
export const MIN_ZOOM = 0.005;
export const MAX_ZOOM = 4;

/** 전체 보기 여백(CSS px) */
const FIT_PADDING = 24;

export const clampZoom = (zoom: number): number =>
  Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number.isFinite(zoom) ? zoom : 1));

// @MX:ANCHOR: [AUTO] 화면 맞춤 계산의 단일 입구 — 처음 맞춤, fitAll, fitSelection, 첫 여백 변경 다시 맞춤, WebGL2 미지원 fitAll·처음 맞춤, 시험이 부른다
// @MX:REASON: 여백이 없거나 모두 0이면 결과가 SPEC-UI-005 이전 값과 같아야 한다(AC-FIT-003 (1)). 남은 칸이 없으면 여백을 무시한다(REQ-FIT-003)
// @MX:SPEC: SPEC-UI-005
/**
 * 경계 상자가 CSS 크기 안에 모두 들어오는 화면 상태(즉시 이동). 경계 상자가 없으면 원점·배율 1.
 * 보기 여백(insets)을 주면 그만큼 뺀 남은 칸 안에 맞추고 남은 칸 가운데에 둔다. 남은 칸이 맞춤 여백 뒤 폭이나 높이가 없으면 여백을 무시한다
 */
export function fitBounds(
  bounds: Rect | null,
  cssWidth: number,
  cssHeight: number,
  insets?: ViewInsets,
): Viewport {
  if (!bounds) return { x: 0, y: 0, zoom: 1 };
  let left = 0;
  let top = 0;
  let width = cssWidth;
  let height = cssHeight;
  if (insets) {
    const w = cssWidth - insets.left - insets.right;
    const h = cssHeight - insets.top - insets.bottom;
    if (w > 2 * FIT_PADDING && h > 2 * FIT_PADDING) {
      left = insets.left;
      top = insets.top;
      width = w;
      height = h;
    }
  }
  const zoom = clampZoom(
    Math.min(
      Math.max(1, width - 2 * FIT_PADDING) / Math.max(1e-9, bounds.w),
      Math.max(1, height - 2 * FIT_PADDING) / Math.max(1e-9, bounds.h),
    ),
  );
  return {
    x: bounds.x + bounds.w / 2 - (left + width / 2) / zoom,
    y: bounds.y + bounds.h / 2 - (top + height / 2) / zoom,
    zoom,
  };
}

// @MX:NOTE: [AUTO] 보기 여백 합치기(SPEC-UI-005 REQ-FIT-002): 준 키만 바꾸고, 유한한 0 이상이 아니면 0, 다른 키·객체 아닌 인자는 무시.
// 정상 경로와 WebGL2 미지원 경로가 함께 쓴다. 저장된 값이 실제로 바뀌었으면 true(첫 변경 다시 맞춤의 판정)
export function mergeInsets(
  insets: { -readonly [K in keyof ViewInsets]: number },
  next: unknown,
): boolean {
  let changed = false;
  if (next !== null && typeof next === 'object') {
    for (const key of ['top', 'right', 'bottom', 'left'] as const) {
      if (!(key in next)) continue;
      const v = (next as Record<string, unknown>)[key];
      const value = typeof v === 'number' && v >= 0 && v < Infinity ? v : 0;
      if (value !== insets[key]) {
        insets[key] = value;
        changed = true;
      }
    }
  }
  return changed;
}
