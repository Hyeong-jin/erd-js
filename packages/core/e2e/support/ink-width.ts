// 잉크 비율 굵기 측정 도구 (SPEC-ENGINE-001 T-086, acceptance.md AC-ENG-008 (10)·(11)). 브라우저 시험 전용(Node).
// 잉크 비율: 픽셀마다 (그 픽셀과 캔버스 색의 RGB 채널 차이 최댓값) ÷ (획 색과 캔버스 색의 RGB 채널 차이 최댓값)을 0~1로 자른 값.
// 획 굵기: 잴 줄(장치 픽셀 한 행 또는 한 열) 위에서 적분 창(획 중심 ± (w/2 + 1.5) 장치 px 안에 가운데가 드는 픽셀) 잉크 비율의 합.
// 창의 격리: 창 안 모든 픽셀 가운데에서 잰 획이 아닌 모든 부품까지 거리가 w/2 + 1.5 이상이어야 측정한다(아니면 장면 결함).
import type { RgbaImage } from './png.js';

export type Rgb255 = readonly [number, number, number];

/** 적분 창 반폭(장치 px) = w/2 + 1.5 */
export const windowHalf = (w: number): number => w / 2 + 1.5;

/** 픽셀 (x, y)의 잉크 비율 */
export function inkRatio(
  img: RgbaImage,
  x: number,
  y: number,
  canvas: Rgb255,
  stroke: Rgb255,
): number {
  const at = (y * img.width + x) * 4;
  let d = 0;
  let full = 0;
  for (let c = 0; c < 3; c++) {
    d = Math.max(d, Math.abs((img.data[at + c] as number) - (canvas[c] as number)));
    full = Math.max(full, Math.abs((stroke[c] as number) - (canvas[c] as number)));
  }
  return full === 0 ? 0 : Math.min(1, d / full);
}

/** 가로 행 row 위에서 가운데 x = center(장치 px, 연속 좌표)인 획의 굵기(잉크 비율 합) */
export function strokeAlongRow(
  img: RgbaImage,
  row: number,
  center: number,
  w: number,
  canvas: Rgb255,
  stroke: Rgb255,
): number {
  const half = windowHalf(w);
  let sum = 0;
  for (let x = Math.ceil(center - half - 0.5); x <= Math.floor(center + half - 0.5); x++) {
    if (Math.abs(x + 0.5 - center) <= half) sum += inkRatio(img, x, row, canvas, stroke);
  }
  return sum;
}

/** 세로 열 col 위에서 가운데 y = center인 획의 굵기 */
export function strokeAlongColumn(
  img: RgbaImage,
  col: number,
  center: number,
  w: number,
  canvas: Rgb255,
  stroke: Rgb255,
): number {
  const half = windowHalf(w);
  let sum = 0;
  for (let y = Math.ceil(center - half - 0.5); y <= Math.floor(center + half - 0.5); y++) {
    if (Math.abs(y + 0.5 - center) <= half) sum += inkRatio(img, col, y, canvas, stroke);
  }
  return sum;
}

/** 격리 판정에 쓰는 다른 부품(장치 px). line은 중심선, ring은 원 둘레, disc는 원판 가장자리, rect는 사각형 네 변 */
export type Obstacle =
  | {
      readonly type: 'line';
      readonly x0: number;
      readonly y0: number;
      readonly x1: number;
      readonly y1: number;
    }
  | { readonly type: 'ring'; readonly cx: number; readonly cy: number; readonly r: number }
  | { readonly type: 'disc'; readonly cx: number; readonly cy: number; readonly r: number }
  | {
      readonly type: 'rect';
      readonly x: number;
      readonly y: number;
      readonly w: number;
      readonly h: number;
    };

const segmentDistance = (
  px: number,
  py: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): number => {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - x0) * dx + (py - y0) * dy) / l2));
  return Math.hypot(px - (x0 + t * dx), py - (y0 + t * dy));
};

export function obstacleDistance(o: Obstacle, px: number, py: number): number {
  switch (o.type) {
    case 'line':
      return segmentDistance(px, py, o.x0, o.y0, o.x1, o.y1);
    case 'ring':
      return Math.abs(Math.hypot(px - o.cx, py - o.cy) - o.r);
    case 'disc':
      return Math.max(0, Math.hypot(px - o.cx, py - o.cy) - o.r);
    case 'rect':
      return Math.min(
        segmentDistance(px, py, o.x, o.y, o.x + o.w, o.y),
        segmentDistance(px, py, o.x + o.w, o.y, o.x + o.w, o.y + o.h),
        segmentDistance(px, py, o.x, o.y + o.h, o.x + o.w, o.y + o.h),
        segmentDistance(px, py, o.x, o.y, o.x, o.y + o.h),
      );
  }
}

/** 창의 픽셀 가운데들(장치 px). axis 'row'면 가로 행 row 위, 'column'이면 세로 열 위 */
export function windowPixels(
  axis: 'row' | 'column',
  line: number,
  center: number,
  w: number,
): [number, number][] {
  const half = windowHalf(w);
  const out: [number, number][] = [];
  for (let k = Math.ceil(center - half - 0.5); k <= Math.floor(center + half - 0.5); k++) {
    if (Math.abs(k + 0.5 - center) > half) continue;
    out.push(axis === 'row' ? [k + 0.5, line + 0.5] : [line + 0.5, k + 0.5]);
  }
  return out;
}

/** 창의 격리: 창 안 모든 픽셀에서 모든 다른 부품까지 거리가 w/2 + 1.5 이상인가. 어긋나면 가장 가까운 거리를 돌려준다 */
export function windowIsolation(
  pixels: readonly [number, number][],
  obstacles: readonly Obstacle[],
  w: number,
): { ok: boolean; nearest: number } {
  let nearest = Infinity;
  for (const [x, y] of pixels)
    for (const o of obstacles) nearest = Math.min(nearest, obstacleDistance(o, x, y));
  return { ok: nearest >= windowHalf(w), nearest };
}

/** 가로 창(행 위 가운데 center ± 창 반폭) 잉크 비율 합이 0.5 이상인 행 수(세로 잉크 길이, AC-ENG-008 (11)) */
export function inkRunRows(
  img: RgbaImage,
  center: number,
  w: number,
  rows: readonly [number, number],
  canvas: Rgb255,
  stroke: Rgb255,
): number {
  let n = 0;
  for (let y = rows[0]; y <= rows[1]; y++)
    if (strokeAlongRow(img, y, center, w, canvas, stroke) >= 0.5) n++;
  return n;
}

/** 세로 열 col에서 잉크 비율 0.5 이상인 가장 위 픽셀부터 가장 아래 픽셀까지의 픽셀 수(원 바깥 지름) */
export function inkSpanInColumn(
  img: RgbaImage,
  col: number,
  rows: readonly [number, number],
  canvas: Rgb255,
  stroke: Rgb255,
): number {
  let top = -1;
  let bottom = -1;
  for (let y = rows[0]; y <= rows[1]; y++) {
    if (inkRatio(img, col, y, canvas, stroke) >= 0.5) {
      if (top < 0) top = y;
      bottom = y;
    }
  }
  return top < 0 ? 0 : bottom - top + 1;
}

export const hexRgb = (hex: string): Rgb255 => {
  const v = Number.parseInt(hex.replace('#', ''), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
};
