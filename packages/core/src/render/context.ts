// WebGL2 컨텍스트와 드로잉 버퍼 크기 (SPEC-ENGINE-001 design.md §3.1·§8, REQ-ENG-009).
// 모듈 최상위에는 상수와 함수 정의만 둔다. 브라우저 객체는 함수 인자로만 받는다(REQ-ENG-024).

/** 저사양 옵션. true면 기본 상한, 객체면 지정한 상한으로 장치 픽셀 비율을 자른다 */
export type LowEndOption = boolean | { readonly maxPixelRatio?: number };

// @MX:NOTE: [AUTO] 저사양 옵션 DPR 상한 기본값 1 — M1 스파이크 결정.
// 픽셀 처리량이 병목이라(research.md R1) DPR 2 화면에서 픽셀 수를 4분의 1로 줄인다. 기준 기기 측정 뒤 재검토.
export const DEFAULT_LOW_END_MAX_PIXEL_RATIO = 1;

/**
 * 컨텍스트 속성. 드로잉 버퍼를 보존하지 않고(design.md §8 readFrame), 기본 MSAA를 끈다(선 안티에일리어싱은 셰이더 거리 기반, §3.1).
 * 깊이 버퍼를 둔다(M9 D-24): 표 층에서 테이블 사이 위아래를 쌓기 순위의 깊이로 가른다. WebGL2는 16비트 이상을 보장한다.
 * powerPreference는 정하지 않는다: GPU 선택은 운영체제 설정을 따르고, 측정 기록은 실제 렌더러 문자열로 확인한다.
 */
export const WEBGL2_CONTEXT_ATTRIBUTES: Readonly<WebGLContextAttributes> = {
  alpha: false,
  antialias: false,
  depth: true,
  stencil: false,
  premultipliedAlpha: true,
  preserveDrawingBuffer: false,
};

/** 실제로 쓸 픽셀 비율. 저사양 옵션이 켜져 있으면 상한으로 자른다 (REQ-ENG-009) */
export function resolvePixelRatio(
  devicePixelRatio: number,
  lowEnd: LowEndOption | undefined,
): number {
  const ratio = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  if (lowEnd === undefined || lowEnd === false) return ratio;
  const cap =
    lowEnd === true
      ? DEFAULT_LOW_END_MAX_PIXEL_RATIO
      : (lowEnd.maxPixelRatio ?? DEFAULT_LOW_END_MAX_PIXEL_RATIO);
  if (!(cap > 0)) throw new RangeError(`lowEnd.maxPixelRatio must be positive, got ${cap}`);
  return Math.min(ratio, cap);
}

/** 드로잉 버퍼 크기(장치 픽셀) = CSS 크기 × 픽셀 비율, 반올림, 최소 1 */
export function drawingBufferSize(
  cssWidth: number,
  cssHeight: number,
  pixelRatio: number,
): { width: number; height: number } {
  return {
    width: Math.max(1, Math.round(cssWidth * pixelRatio)),
    height: Math.max(1, Math.round(cssHeight * pixelRatio)),
  };
}

/**
 * 선 규칙 축별 비율(SPEC-VIEW-001 design.md §5.1): rx = 버퍼 폭 ÷ CSS 폭, ry = 버퍼 높이 ÷ CSS 높이.
 * 버퍼 크기는 축마다 따로 반올림되므로(1001×801·DPR 1.5 → 1502×1202) 두 비율이 DPR과 다를 수 있다
 */
export function lineRatios(
  cssWidth: number,
  cssHeight: number,
  pixelRatio: number,
): { rx: number; ry: number } {
  const b = drawingBufferSize(cssWidth, cssHeight, pixelRatio);
  return {
    rx: cssWidth > 0 ? b.width / cssWidth : pixelRatio,
    ry: cssHeight > 0 ? b.height / cssHeight : pixelRatio,
  };
}

/** 캔버스에서 WebGL2 컨텍스트를 만든다. 지원하지 않으면 null */
export function createWebGL2Context(canvas: HTMLCanvasElement): WebGL2RenderingContext | null {
  return canvas.getContext('webgl2', WEBGL2_CONTEXT_ATTRIBUTES);
}
