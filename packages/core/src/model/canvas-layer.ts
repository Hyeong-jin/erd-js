// 캔버스 물건의 층·상자 높이 규칙(SPEC-CANVAS-001 design.md §4.3). 가져오는 것이 없다(타입만):
// 편집기(model/canvas-objects.ts가 다시 내보냄)와 erd check·erd layout --fix-overlaps(/layout 진입이 내보냄)가 같은 규칙을 쓴다.
import type { CanvasBoxObject, CanvasLayer, CanvasObject, CanvasObjectKind } from './types.js';

/** 상자 물건의 최소 높이. 메모·도형에 높이가 없으면 이 값이다(design.md §4.3) */
export const CANVAS_MIN_HEIGHT = 24;

/** 층이 없을 때 종류 기본값: 도형은 뒤, 메모·글자는 앞 */
export function defaultCanvasLayer(kind: CanvasObjectKind): CanvasLayer {
  return kind === 'shape' ? 'back' : 'front';
}

/** 물건의 실제 층(없으면 종류 기본값) */
export function canvasLayerOf(object: Pick<CanvasObject, 'kind' | 'layer'>): CanvasLayer {
  return object.layer ?? defaultCanvasLayer(object.kind);
}

/** 메모·도형의 실제 높이(없으면 최소 높이). 글자 높이는 글 줄 수로 정하므로 따로 잰다 */
export function canvasBoxHeight(object: Pick<CanvasBoxObject, 'h'>): number {
  return object.h ?? CANVAS_MIN_HEIGHT;
}
