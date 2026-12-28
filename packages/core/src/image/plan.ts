// PNG 내보내기의 계산과 이름 (2026-12-23 사용자 요청: 전체, 주제 영역별). 그리기와 픽셀 읽기는 capture.ts,
// 고르기와 저장은 부르는 쪽(내장 파일 메뉴 ui/menu.ts, VS Code 확장 host/commands.ts)이 한다. DOM을 쓰지 않는다.
import type { SubjectArea } from '../model/types.js';

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** 그림의 기본 배율. 100% 화면의 두 배라 문서에 넣고 키워도 글자가 또렷하다 */
export const IMAGE_SCALE = 2;
/** 다이어그램 둘레에 더 그리는 폭(월드 px). 테이블 바깥으로 돌아가는 관계선(최대 240 px)까지 담고, 남는 빈자리는 잘라 낸다 */
export const IMAGE_MARGIN = 264;
/** 잘라 낸 그림 둘레에 남기는 여백(월드 px) */
export const IMAGE_PADDING = 24;
/** 한 변과 넓이의 상한(장치 px). 넘으면 배율을 낮춘다. 2D 캔버스 한계(16,384)와 메모리(넓이 × 4바이트 × 2장)를 지킨다 */
export const IMAGE_MAX_SIDE = 16_384;
export const IMAGE_MAX_AREA = 48_000_000;

export interface ImagePlan {
  /** 왼쪽 위의 월드 자리 */
  readonly x: number;
  readonly y: number;
  readonly scale: number;
  readonly width: number;
  readonly height: number;
}

/** 다이어그램 범위에서 그릴 자리와 배율을 정한다 */
export function imagePlan(bounds: Box): ImagePlan {
  const w = bounds.width + 2 * IMAGE_MARGIN;
  const h = bounds.height + 2 * IMAGE_MARGIN;
  const scale = Math.min(
    IMAGE_SCALE,
    IMAGE_MAX_SIDE / w,
    IMAGE_MAX_SIDE / h,
    Math.sqrt(IMAGE_MAX_AREA / (w * h)),
  );
  return {
    x: bounds.x - IMAGE_MARGIN,
    y: bounds.y - IMAGE_MARGIN,
    scale,
    width: Math.max(1, Math.floor(w * scale)),
    height: Math.max(1, Math.floor(h * scale)),
  };
}

/** 픽셀 사각형. right·bottom은 마지막 픽셀 다음 */
export interface PixelBox {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** RGBA 픽셀에서 바탕색과 다른 점을 모두 감싸는 사각형. 없으면 null */
export function contentBox(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  background: readonly number[],
): PixelBox | null {
  let left = width;
  let top = -1;
  let right = 0;
  let bottom = 0;
  for (let y = 0; y < height; y++) {
    const row = y * width * 4;
    const drawn = (x: number): boolean =>
      data[row + x * 4] !== background[0] ||
      data[row + x * 4 + 1] !== background[1] ||
      data[row + x * 4 + 2] !== background[2];
    let first = 0;
    while (first < width && !drawn(first)) first++;
    if (first === width) continue;
    let last = width - 1;
    while (last >= right && !drawn(last)) last--;
    left = Math.min(left, first);
    right = Math.max(right, last + 1);
    if (top < 0) top = y;
    bottom = y + 1;
  }
  return top < 0 ? null : { left, top, right, bottom };
}

/** 두 사각형을 함께 감싸는 사각형 */
export const union = (a: PixelBox | null, b: PixelBox): PixelBox =>
  a === null
    ? b
    : {
        left: Math.min(a.left, b.left),
        top: Math.min(a.top, b.top),
        right: Math.max(a.right, b.right),
        bottom: Math.max(a.bottom, b.bottom),
      };

/** 그림이 있는 자리에 여백을 두른 자를 사각형(그린 범위를 넘지 않는다) */
export function cropBox(content: PixelBox, plan: ImagePlan): PixelBox {
  const pad = Math.round(IMAGE_PADDING * plan.scale);
  return {
    left: Math.max(0, content.left - pad),
    top: Math.max(0, content.top - pad),
    right: Math.min(plan.width, content.right + pad),
    bottom: Math.min(plan.height, content.bottom + pad),
  };
}

/** 그림 하나: 주제 영역 ID(전체면 null)와 파일 이름 */
export interface ImageTarget {
  readonly subjectAreaId: string | null;
  readonly fileName: string;
}

/** 파일 이름에 쓸 수 없는 글자를 밑줄로 바꾼다(Windows 규칙이 가장 좁다) */
function safeName(name: string): string {
  const safe = name
    // eslint-disable-next-line no-control-regex
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .trim()
    .replace(/[. ]+$/, '');
  return safe === '' ? '_' : safe;
}

/** 주제 영역마다 파일 하나. 이름이 겹치면(대소문자만 달라도) 뒤에 번호를 붙인다 */
export function areaTargets(base: string, areas: readonly SubjectArea[]): ImageTarget[] {
  const used = new Set<string>();
  return areas.map((area) => {
    const name = `${base}.${safeName(area.name)}`;
    let unique = name;
    for (let n = 2; used.has(unique.toLowerCase()); n++) unique = `${name}-${n}`;
    used.add(unique.toLowerCase());
    return { subjectAreaId: area.id, fileName: `${unique}.png` };
  });
}
