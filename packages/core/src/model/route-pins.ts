// 관계선을 옮겨 둔 자리(route)는 두 그리기 방식이 따로 갖는다: 컬럼 행에 붙이는 방식의 값들과, 네 변에 나눠 붙이는 방식의 `sides`
// (2026-12-28 사용자 결정). 초기화는 지금 방식의 것만 지우고 다른 방식의 것은 남긴다.
import type { RelationshipRoute } from './types.js';

/** 지금 방식(sides = 네 변에 나눠 붙이기)에서 옮겨 둔 자리가 있는가 */
export const hasRoutePins = (route: RelationshipRoute | undefined, sides: boolean): boolean =>
  Object.keys(route ?? {}).some((key) => (key === 'sides') === sides);

/** 지금 방식의 자리를 지운 값. 남는 것이 없으면 undefined */
export function withoutRoutePins(
  route: RelationshipRoute | undefined,
  sides: boolean,
): RelationshipRoute | undefined {
  const { sides: kept, ...rest } = route ?? {};
  if (sides) return Object.keys(rest).length > 0 ? rest : undefined;
  return kept && { sides: kept };
}
