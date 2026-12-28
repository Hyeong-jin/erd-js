// 화면 밖 생략 — 테이블 (SPEC-ENGINE-001 T-018, design.md §5, REQ-ENG-004).
// 테이블 사각형만 공간 인덱스에 넣는다(컬럼은 넣지 않는다). 보이는 테이블 = 칸 사각형이 화면 사각형과 넓이 있게 겹치는 살아 있는 칸.
import type { Viewport } from '../../model/types.js';
import { isHidden } from '../render-data/field.js';
import type { BoxData } from '../render-data/tables.js';
import type { DynamicIndex, IndexSource } from './dynamic-index.js';

/** 월드 좌표 사각형 [minX, maxX) × [minY, maxY) */
export interface ViewRect {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

/** 화면 상태(왼쪽 위 월드 좌표, 배율)와 CSS 크기에서 화면 사각형 */
export function viewRectOf(viewport: Viewport, cssWidth: number, cssHeight: number): ViewRect {
  return {
    minX: viewport.x,
    minY: viewport.y,
    maxX: viewport.x + cssWidth / viewport.zoom,
    maxY: viewport.y + cssHeight / viewport.zoom,
  };
}

/** 사각형을 네 변 모두 margin만큼 넓힌다(그림자를 켰을 때 화면 밖 생략 질의, design.md §3.3.3) */
export function expandRect(v: ViewRect, margin: number): ViewRect {
  return {
    minX: v.minX - margin,
    minY: v.minY - margin,
    maxX: v.maxX + margin,
    maxY: v.maxY + margin,
  };
}

/** 테이블 칸을 인덱스 항목으로 내준다. 숨긴(지운) 칸은 항목이 아니다 */
export function tableIndexSource(tables: BoxData): IndexSource {
  return {
    get count() {
      return tables.count;
    },
    bounds(i, out) {
      if (isHidden(tables.flags.array[i] as number)) return false;
      const x = tables.x.array[i] as number;
      const y = tables.y.array[i] as number;
      out[0] = x;
      out[1] = y;
      out[2] = x + (tables.w.array[i] as number);
      out[3] = y + (tables.h.array[i] as number);
      return true;
    },
    drainChanged: (visit) => tables.drainChanged(visit),
  };
}

/** 칸 사각형이 사각형 v와 넓이 있게 겹치는가(경계에 닿기만 하면 아님) */
export function tableOverlaps(tables: BoxData, i: number, v: ViewRect): boolean {
  const x = tables.x.array[i] as number;
  const y = tables.y.array[i] as number;
  return (
    x < v.maxX &&
    x + (tables.w.array[i] as number) > v.minX &&
    y < v.maxY &&
    y + (tables.h.array[i] as number) > v.minY
  );
}

/**
 * 보이는 테이블 칸 번호(오름차순). 인덱스 후보(경계 포함)에 넓이 있는 겹침 판정(tableOverlaps와 같은 식)을 다시 적용한다.
 * scratch는 후보를 담을 작업 배열이다(프레임마다 새 배열을 만들지 않으려고 호출하는 쪽이 넘긴다).
 */
export function visibleTables(
  index: DynamicIndex,
  tables: BoxData,
  view: ViewRect,
  out: number[] = [],
  scratch: number[] = [],
): number[] {
  const { minX, minY, maxX, maxY } = view;
  scratch.length = 0;
  const candidates = index.query(minX, minY, maxX, maxY, scratch);
  const xs = tables.x.array;
  const ys = tables.y.array;
  const ws = tables.w.array;
  const hs = tables.h.array;
  for (let k = 0; k < candidates.length; k++) {
    const i = candidates[k] as number;
    const x = xs[i] as number;
    const y = ys[i] as number;
    if (x < maxX && x + (ws[i] as number) > minX && y < maxY && y + (hs[i] as number) > minY) {
      out.push(i);
    }
  }
  return out;
}
