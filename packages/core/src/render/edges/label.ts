// 관계 라벨의 자리 (SPEC-REL-001 REQ-REL-021, design.md §10.4). 글리프 배치(glyph-atlas/instances.ts)와 이름 사각형(getNameRect, editor/api-overlay.ts)이
// 같은 함수를 쓴다(글자 폭 함수만 다르다: 아틀라스 진행 폭 / TextMeasure). 순수 계산만 둔다(REQ-ENG-024).
//  - 보기 설정 relationshipLabels가 켜져 있을 때만. 글자는 phrase.parent, 없으면 name, 둘 다 없으면 없음.
//  - 자리: 자식 쪽 끝 기호 다음(옆면에서 끝 거리 + 4) 가로 선분 위, 선 위쪽 2px. 줄기를 함께 쓰는 관계(줄기 구성원 둘 이상)와
//    자식 쪽 가로 선분이 끝 기호 + 글자 폭 + 4보다 짧으면 그리지 않는다. 통로(세로 선분)에는 두지 않는다.
import { endDistance } from '../notation.js';
import { isHidden } from '../render-data/field.js';
import type { RenderData } from '../render-data/index.js';
import type { Rect } from '../render-data/tables.js';
import { TEXT_SIZE } from '../table-size.js';

/** 라벨 글자 크기(월드 px): 타입 칸과 같은 11 */
export const LABEL_SIZE = TEXT_SIZE.type;

/** 그릴 라벨: 글자와 사각형(월드, 세로는 글자 크기 높이) */
export interface LabelBox extends Rect {
  readonly text: string;
}

/** 관계 칸 slot의 라벨. 그리지 않으면 null. width는 (글자, 크기) → 진행 폭 */
export function relationshipLabel(
  data: RenderData,
  slot: number,
  width: (text: string, size: number) => number,
): LabelBox | null {
  const rel = data.relationshipAt(slot);
  const text = rel?.phrase?.parent ?? rel?.name;
  const ends = data.edgeEnds(slot);
  const trunk = rel ? data.trunkOf(rel.id) : undefined;
  if (
    !data.view.relationshipLabels ||
    !rel ||
    !text ||
    !ends ||
    // 관계 여럿을 합친 선은 라벨이 없다(SPEC-EDIT-001 design.md §3.3)
    ends.members !== undefined ||
    !trunk ||
    data.trunkSize(trunk) > 1
  )
    return null;
  // 자식 쪽 선분 = 숨기지 않은 마지막 선분(가로)
  const e = data.edges;
  let k = slot * 5 + 4;
  while (k >= slot * 5 && isHidden(e.style.array[k] as number)) k--;
  const { x, y, side } = ends.child;
  const d = endDistance(data.view.notation, 'child', rel.childCardinality) + 4;
  const w = width(text, LABEL_SIZE);
  if (k < slot * 5 || Math.abs((e.x1.array[k] as number) - (e.x0.array[k] as number)) < d + w + 4) {
    return null;
  }
  return { text, x: side === 1 ? x + d : x - d - w, y: y - 2 - LABEL_SIZE, w, h: LABEL_SIZE };
}
