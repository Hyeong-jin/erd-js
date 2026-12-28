// 컨테이너 크기 변화 (SPEC-ENGINE-001 T-052, REQ-ENG-017, AC-ENG-017). 화면 중심(월드 좌표)과 배율을 유지한 새 화면 상태.
// 드로잉 버퍼 크기는 context.ts drawingBufferSize로 다시 정한다(createErd). 순수 계산만 둔다.
import type { Viewport } from '../model/types.js';

const positive = (v: number): number => (Number.isFinite(v) && v > 0 ? v : 1);

export function resizeViewport(
  viewport: Viewport,
  oldWidth: number,
  oldHeight: number,
  newWidth: number,
  newHeight: number,
): Viewport {
  const { zoom } = viewport;
  const cx = viewport.x + positive(oldWidth) / 2 / zoom;
  const cy = viewport.y + positive(oldHeight) / 2 / zoom;
  return {
    x: cx - positive(newWidth) / 2 / zoom,
    y: cy - positive(newHeight) / 2 / zoom,
    zoom,
  };
}
