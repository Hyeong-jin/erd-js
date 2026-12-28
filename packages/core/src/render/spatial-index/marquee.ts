// 영역 선택 질의 (SPEC-ENGINE-001 T-020, design.md §5·§6.1, REQ-ENG-004).
// 화면 밖 생략·마우스 아래 요소 찾기와 같은 테이블 인덱스를 쓴다. 선택 상태와 입력(드래그)은 M2(T-034·T-037)가 맡는다.
import { tableOverlaps, type ViewRect } from './culling.js';
import type { SpatialIndex } from './index.js';

/**
 * 고르는 방식. intersect: 테이블 사각형이 영역과 넓이 있게 겹치면 고른다. contain: 테이블 사각형 전체가 영역 안(경계 포함)이면 고른다.
 * 어느 쪽을 기본 동작으로 쓸지는 M2 선택(T-037)에서 정한다.
 */
export type MarqueeMode = 'intersect' | 'contain';

/** 영역 안의 테이블 ID(칸 번호 순서). 끝점 순서가 거꾸로인 사각형도 받는다 */
export function marqueeTables(
  index: SpatialIndex,
  rect: ViewRect,
  mode: MarqueeMode = 'intersect',
): string[] {
  const q: ViewRect = {
    minX: Math.min(rect.minX, rect.maxX),
    minY: Math.min(rect.minY, rect.maxY),
    maxX: Math.max(rect.minX, rect.maxX),
    maxY: Math.max(rect.minY, rect.maxY),
  };
  const { tables } = index.data;
  const out: string[] = [];
  for (const i of index.tables.query(q.minX, q.minY, q.maxX, q.maxY)) {
    let ok: boolean;
    if (mode === 'intersect') ok = tableOverlaps(tables, i, q);
    else {
      const r = tables.rect(i);
      ok = r.x >= q.minX && r.x + r.w <= q.maxX && r.y >= q.minY && r.y + r.h <= q.maxY;
    }
    if (ok) out.push(tables.idAt(i) as string);
  }
  return out;
}
