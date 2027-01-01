// 관계 라벨의 자리 (SPEC-REL-001 REQ-REL-021, design.md §10.4). 글리프 배치(glyph-atlas/instances.ts)와 이름 사각형(getNameRect, editor/api-overlay.ts)이
// 같은 함수를 쓴다(글자 폭 함수만 다르다: 아틀라스 진행 폭 / TextMeasure). 순수 계산만 둔다(REQ-ENG-024).
//  - 보기 설정 relationshipLabels를 끄지 않았을 때(2026-12-31 사용자 결정: 기본 켬). 글자는 phrase.parent, 없으면 name, 둘 다 없으면 없음.
//  - 자리: 끝 기호 구간을 뺀 선분의 가운데·앞·뒤, 가로 선분이면 선 위쪽·아래쪽 2px, 세로 선분이면 선 오른쪽·왼쪽 4px가 후보다.
//    테이블과 겹치는 후보는 버리고, 지나가는 선이 적은 것 → 선분 안에 들어가는 것 → 긴 선분 → 앞선 후보 순서로 고른다.
//    줄기를 함께 쓰는 관계(줄기 구성원 둘 이상)와 남은 후보가 없는 관계는 그리지 않는다.
import { isHidden, type Field } from '../render-data/field.js';
import { SEGMENTS_PER_EDGE } from '../render-data/edges.js';
import type { RenderData } from '../render-data/index.js';
import type { Relationship } from '../../model/types.js';
import type { Rect } from '../render-data/tables.js';
import type { SpatialIndex } from '../spatial-index/index.js';
import { TEXT_SIZE } from '../table-size.js';

/** 라벨 글자 크기(월드 px): 타입 칸과 같은 11 */
export const LABEL_SIZE = TEXT_SIZE.type;

/** 그릴 라벨: 글자와 사각형(월드, 세로는 글자 크기 높이) */
export interface LabelBox extends Rect {
  readonly text: string;
}

/** 라벨 둘레의 테이블·선을 찾는 공간 인덱스 */
export type LabelSearch = Pick<SpatialIndex, 'visibleTables' | 'visibleEdges'>;

/** 라벨 글자: 부모 쪽 동사구, 없으면 관계 이름 */
export const labelText = (rel: Relationship | undefined): string | undefined =>
  rel?.phrase?.parent ?? rel?.name;

/** 관계 칸 slot의 라벨. 그리지 않으면 null. width는 (글자, 크기) → 진행 폭 */
export function relationshipLabel(
  data: RenderData,
  slot: number,
  width: (text: string, size: number) => number,
  index: LabelSearch,
): LabelBox | null {
  const rel = data.relationshipAt(slot);
  const text = labelText(rel);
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
  const e = data.edges;
  const w = width(text, LABEL_SIZE);
  const h = LABEL_SIZE;
  const base = slot * SEGMENTS_PER_EDGE;
  let best: LabelBox | null = null;
  let least = Infinity;
  for (let k = base; k < base + SEGMENTS_PER_EDGE; k++) {
    if (isHidden(e.style.array[k] as number)) continue;
    const at = (f: Field<Float32Array>): number => f.array[k] as number;
    const [x0, y0] = [at(e.x0), at(e.y0)];
    const [dx, dy] = [at(e.x1) - x0, at(e.y1) - y0];
    const length = Math.abs(dx) + Math.abs(dy);
    // 끝 기호 구간을 뺀, 선분 시작점에서 잰 쓸 수 있는 구간
    const from = Math.max(0, at(e.solidHead) - at(e.along));
    const room = Math.min(length, at(e.total) - at(e.solidTail) - at(e.along)) - from;
    if (room <= 0) continue;
    const flat = dy === 0;
    // 글자가 선분 밖으로 나가지 않는 만큼만 앞뒤로 옮긴다
    const slack = (room - (flat ? w : h) - 4) / 2;
    const cost = (slack < 0 ? 1 : 0) - room / 1e6;
    for (const shift of slack > 0 ? [0, -slack, slack] : [0]) {
      const t = (from + room / 2 + shift) / length;
      const [x, y] = [x0 + dx * t, y0 + dy * t];
      for (const second of [false, true]) {
        const box: LabelBox = flat
          ? { text, x: x - w / 2, y: second ? y + 2 : y - 2 - h, w, h }
          : { text, x: second ? x - 4 - w : x + 4, y: y - h / 2, w, h };
        const view = { minX: box.x, minY: box.y, maxX: box.x + w, maxY: box.y + h };
        if (index.visibleTables(view).length > 0) continue;
        // 지나가는 관계 하나 = 2
        const total = cost + index.visibleEdges(view, false, 0).length * 2;
        if (total < least) [best, least] = [box, total];
      }
    }
  }
  return best;
}
