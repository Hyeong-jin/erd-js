// 그룹 상자 규칙(design.md §4.2): 소속 표 경계 상자 둘레에 왼·오른·아래 16, 위 48(제목 띠) 여백을 더한다.
// 렌더러(render-data), 배치(layout.ts 그룹 덩어리), 겹침 풀이(overlap.ts), 겹침 쌍 찾기(overlap-pairs.ts, erd check)가 같은 값을 쓴다.
// 아무것도 가져오지 않는다(루트·/layout·워커 어디서 가져와도 번들에 더해지는 것이 상수 둘과 함수 하나뿐이다).

/** 그룹 상자 여백: 왼·오른·아래 */
export const GROUP_SIDE = 16;
/** 그룹 상자 위 여백 = 제목 띠 높이 */
export const GROUP_TITLE = 48;

export interface GroupBox {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** 소속 경계 상자(왼 l, 위 t, 오른 r, 아래 b)의 그룹 상자 */
export function groupBoxOf(l: number, t: number, r: number, b: number): GroupBox {
  return {
    x: l - GROUP_SIDE,
    y: t - GROUP_TITLE,
    w: r - l + 2 * GROUP_SIDE,
    h: b - t + GROUP_SIDE + GROUP_TITLE,
  };
}
