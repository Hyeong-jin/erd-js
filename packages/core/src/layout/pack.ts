// 묶음 패킹: skyline bottom-left (plan.md §C.2 후보 A의 마지막 단계).
// 전체 그래프 단계라 예산과 대체 경로가 없다. C로 내려간 묶음도 여기서 함께 놓는다 (design.md §9.1, O2).

// @MX:NOTE: [AUTO] 하나뿐인 목표 가로세로 비(SPEC-LAYOUT-001 D4·D-3). 묶음 패킹, 층 줄·열 감싸기, 방향 고르기, 위치 없는 덩어리 놓는 쪽이 모두 이 값을 쓴다.
// M2에서 1.6 → 1.4로 조정(progress.md §E.2 M2): 1.6이면 왼쪽→오른쪽 열 한도 √(넓이/T)가 낮아 깊은 묶음이 너무 넓어지고
// 픽스처 다섯의 비 중앙값이 2.85로 AC-LAY-010 상한 2.56을 넘는다. 1.4에서 중앙값 2.18, 다섯 모두 비 거리가 기준보다 작다.
// 시험의 비 거리 정의(acceptance.md §0)는 1.6 그대로다. 모듈 안 내보내기이며 /layout 진입점과 루트에는 더하지 않는다.
/** 목표 가로세로 비(너비 / 높이) */
export const TARGET_ASPECT = 1.4;
const EPSILON = 1e-6;

/** 비 거리 max(r / T, T / r), r = 너비 / 높이. 1이 목표 비와 같음이고 클수록 멀다 */
export const aspectDistance = (width: number, height: number): number =>
  Math.max(width / height / TARGET_ASPECT, (TARGET_ASPECT * height) / width);

interface Segment {
  x: number;
  width: number;
  /** 이 구간의 현재 윗변. 아래로 쌓이므로 y가 커진다 */
  y: number;
}

/**
 * 상자를 높이 내림차순(같으면 너비 내림차순, 번호 순)으로 놓되, 놓을 수 있는 자리 가운데
 * 윗변이 가장 위(y 최소), 같으면 가장 왼쪽을 고른다. 놓은 상자는 skyline 위에만 쌓이므로 서로 겹치지 않는다.
 * 줄 너비 = max(가장 넓은 상자, √(넓이 합 × 목표 비) × `scale`). 상자 사이 간격은 `gap`.
 */
export function skylinePack(
  width: Float64Array,
  height: Float64Array,
  gap: number,
  scale = 1,
): { x: Float64Array; y: Float64Array } {
  const count = width.length;
  let area = 0;
  let widest = 0;
  for (let i = 0; i < count; i++) {
    area += ((width[i] as number) + gap) * ((height[i] as number) + gap);
    widest = Math.max(widest, (width[i] as number) + gap);
  }
  const limit = Math.max(widest, Math.sqrt(area * TARGET_ASPECT) * scale);
  const order = Array.from({ length: count }, (_, i) => i).sort(
    (a, b) =>
      (height[b] as number) - (height[a] as number) ||
      (width[b] as number) - (width[a] as number) ||
      a - b,
  );
  let skyline: Segment[] = [{ x: 0, width: limit, y: 0 }];
  const x = new Float64Array(count);
  const y = new Float64Array(count);
  for (const box of order) {
    const boxWidth = (width[box] as number) + gap;
    const boxHeight = (height[box] as number) + gap;
    let bestLeft = 0;
    let bestTop = Infinity;
    for (let i = 0; i < skyline.length; i++) {
      const left = (skyline[i] as Segment).x;
      if (left + boxWidth > limit + EPSILON) break;
      let top = 0;
      for (let j = i; j < skyline.length && (skyline[j] as Segment).x < left + boxWidth; j++) {
        top = Math.max(top, (skyline[j] as Segment).y);
      }
      if (top < bestTop) {
        bestTop = top;
        bestLeft = left;
      }
    }
    x[box] = bestLeft;
    y[box] = bestTop;
    skyline = raise(skyline, bestLeft, bestLeft + boxWidth, bestTop + boxHeight);
  }
  return { x, y };
}

/** [left, right) 구간의 윗변을 `top`으로 올리고, 높이가 같은 이웃 구간을 합친다 */
function raise(skyline: Segment[], left: number, right: number, top: number): Segment[] {
  const next: Segment[] = [];
  for (const s of skyline) {
    const end = s.x + s.width;
    if (end <= left || s.x >= right) {
      next.push(s);
      continue;
    }
    if (s.x < left) next.push({ x: s.x, width: left - s.x, y: s.y });
    if (s.x <= left) next.push({ x: left, width: right - left, y: top });
    if (end > right) next.push({ x: right, width: end - right, y: s.y });
  }
  const merged: Segment[] = [];
  for (const s of next) {
    const last = merged[merged.length - 1];
    if (last && last.y === s.y && Math.abs(last.x + last.width - s.x) < EPSILON)
      last.width += s.width;
    else merged.push(s);
  }
  return merged;
}
