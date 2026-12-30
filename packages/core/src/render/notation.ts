// 표기 계산 (SPEC-ENGINE-001 T-068·T-075, design.md §3.5 "표기 설정 파일", D-13, D-20).
// 값은 표기 설정 파일(notation.config.ts) 하나에 있고, 이 파일은 그 값에서 나오는 값(끝 거리, 실선 구간 등)을 계산한다.
// 공개하지 않는다: 패키지 진입점에서 내보내지 않고 생성 옵션으로도 열지 않는다(§8.3). 실행 중에 크기를 바꾸려면 크기 다시 맞추기,
// 재배치, 경로 재계산이 따라야 하므로 공개는 이후 별도 SPEC에서 한다. 색은 테마 토큰(theme.ts)이 맡는다.
// 모듈 최상위에는 상수와 함수 정의만 둔다(REQ-ENG-024).

import type { ChildCardinality, Notation, ParentCardinality } from '../model/types.js';

import { NOTATION } from './notation.config.js';

export { NOTATION } from './notation.config.js';

/** 자식 쪽 최소 길이 c = 자식 끝 기호가 옆면에서 끝나는 거리 + 꺾임 여유 12(design.md §3.4 "꺾임 여유") */
export function childMinLength(endDistance: number): number {
  return endDistance + NOTATION.bendClearance;
}

/** 끝 실선 구간 길이 = 끝 기호 끝 거리 + 4(옆면부터 선을 따라 잰 길이) */
export function endSolidLength(endDistance: number): number {
  return endDistance + NOTATION.solidExtension;
}

/** 끝 기호가 옆면에서 끝나는 거리(표기법·끝·카디널리티별, design.md §3.4 "끝 기호(IE)"·"끝 기호(IDEF1X)") */
export function endDistance(
  notation: Notation,
  role: 'parent' | 'child',
  cardinality: ParentCardinality | ChildCardinality,
): number {
  if (notation === 'ie') return NOTATION.ieEndDistance[cardinality];
  const d = NOTATION.idef1xEndDistance;
  if (role === 'parent')
    return cardinality === 'zeroOrOne' ? d.diamond : cardinality === 'one' ? d.none : d.dot;
  return cardinality === 'zeroOrMany' ? d.dot : d.letter;
}

/**
 * 끝 기호 안을 지나는 관계선을 비울 모양(2026-11-21): IE 고리(zeroOrOne·zeroOrMany), IDEF1X 부모 끝 빈 마름모. 그 밖은 없음
 * (막대·까마귀발은 선 위에 겹쳐 그리고, IDEF1X 점은 채운 원이라 비울 필요가 없다)
 */
export function endGap(
  notation: Notation,
  role: 'parent' | 'child',
  cardinality: ParentCardinality | ChildCardinality,
): 'ring' | 'diamond' | null {
  if (notation === 'ie')
    return cardinality === 'zeroOrOne' || cardinality === 'zeroOrMany' ? 'ring' : null;
  return role === 'parent' && cardinality === 'zeroOrOne' ? 'diamond' : null;
}

// 다대다 끝은 넣지 않는다: 넣으면 모든 관계선의 통로가 밀린다. 까마귀발 끝(23)도 이 거리(33) 안에 든다
const PARENT_CARDINALITIES: readonly ParentCardinality[] = ['one', 'zeroOrOne'];

/**
 * 부모 쪽 통로 기본 거리 laneBase = 그 표기법에서 부모 쪽 끝 기호 끝 거리의 최댓값 + 꺾임 여유 12(IE 33, IDEF1X 26).
 * 표기법마다 상수 하나라 줄기의 부모 카디널리티와 무관하다(design.md §3.4 "꺾임 여유")
 */
export function laneBase(notation: Notation): number {
  let max = 0;
  for (const c of PARENT_CARDINALITIES) max = Math.max(max, endDistance(notation, 'parent', c));
  return max + NOTATION.bendClearance;
}

/**
 * 그림자 크기 = 오프셋(가로·세로 중 큰 쪽) + 흐림 반경 + 퍼짐(8 월드 px, design.md §3.3.3).
 * 정점 셰이더가 그림자 단계에서 사각형을 이만큼 넓히고, 화면 밖 생략 질의 사각형도 이만큼 넓힌다
 */
export function shadowExtent(): number {
  const s = NOTATION.shadow;
  return Math.max(Math.abs(s.offsetX), Math.abs(s.offsetY)) + s.blur + s.spread;
}
