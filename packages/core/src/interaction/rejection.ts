// 거부 이유 표시 위치 (SPEC-ENGINE-001 T-041, design.md §6.5, REQ-ENG-014).
// 순수 계산이다: 기준점·문구 크기·캔버스 크기 → 문구 왼쪽 위(캔버스 왼쪽 위 기준 CSS px). DOM 요소는 dom.ts가 만든다.
// 기준점 세 가지: 포인터가 캔버스 안이면 마지막 포인터 위치, 밖이고 선택이 있으면 선택한 순서가 가장 이른 요소의 화면 사각형,
// 둘 다 아니면 캔버스 가운데(문구 사각형이 중심점을 포함). 포인터·요소 기준은 문구 사각형의 가장 가까운 변이 기준점에서 16px 이내.
// 3초 뒤 또는 다음 입력에서 닫는다(dom.ts). 공개 API로 실행한 명령의 거부는 표시하지 않는다(create-erd.ts가 결과로 돌려준다).

/** 문구가 열려 있는 시간(ms) */
export const REJECTION_CLOSE_MS = 3000;
/** 기준점과 문구 사이 간격(px). 판정 상한 16px보다 작게 둔다 */
export const REJECTION_GAP_PX = 8;

export interface ScreenRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export type RejectionAnchor =
  | { readonly kind: 'pointer'; readonly x: number; readonly y: number }
  | { readonly kind: 'element'; readonly rect: ScreenRect }
  | { readonly kind: 'center' };

interface Size {
  readonly width: number;
  readonly height: number;
}

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/** 점에서 사각형까지 거리(안이면 0) */
export function distanceToRect(p: { x: number; y: number }, r: ScreenRect): number {
  const dx = Math.max(r.x - p.x, 0, p.x - (r.x + r.w));
  const dy = Math.max(r.y - p.y, 0, p.y - (r.y + r.h));
  return Math.hypot(dx, dy);
}

/** 문구 왼쪽 위 위치 */
export function placeRejection(
  anchor: RejectionAnchor,
  bubble: Size,
  canvas: Size,
): { x: number; y: number } {
  const maxX = Math.max(0, canvas.width - bubble.width);
  const maxY = Math.max(0, canvas.height - bubble.height);
  const g = REJECTION_GAP_PX;
  if (anchor.kind === 'center') {
    return {
      x: clamp(canvas.width / 2 - bubble.width / 2, 0, maxX),
      y: clamp(canvas.height / 2 - bubble.height / 2, 0, maxY),
    };
  }
  if (anchor.kind === 'pointer') {
    // 오른쪽 아래가 기본, 넘치면 왼쪽·위로 뒤집는다
    const x =
      anchor.x + g + bubble.width <= canvas.width ? anchor.x + g : anchor.x - g - bubble.width;
    const y =
      anchor.y + g + bubble.height <= canvas.height ? anchor.y + g : anchor.y - g - bubble.height;
    return { x: clamp(x, 0, maxX), y: clamp(y, 0, maxY) };
  }
  const r = anchor.rect;
  const below = r.y + r.h + g;
  const y = below + bubble.height <= canvas.height ? below : r.y - g - bubble.height;
  return { x: clamp(r.x, 0, maxX), y: clamp(y, 0, maxY) };
}
