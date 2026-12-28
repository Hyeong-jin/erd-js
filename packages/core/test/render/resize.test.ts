import { describe, expect, it } from 'vitest';
import { resizeViewport } from '../../src/render/resize.js';

// 컨테이너 크기 변화 (SPEC-ENGINE-001 T-052, REQ-ENG-017, AC-ENG-017): 화면 중심(월드 좌표)과 배율을 유지한다.

const center = (v: { x: number; y: number; zoom: number }, w: number, h: number) => ({
  x: v.x + w / 2 / v.zoom,
  y: v.y + h / 2 / v.zoom,
});

describe('컨테이너 크기 변화', () => {
  it('새 크기에서도 화면 중심의 월드 좌표와 배율이 같다', () => {
    const v = { x: 100, y: -40, zoom: 0.5 };
    const next = resizeViewport(v, 1280, 800, 640, 480);
    expect(next.zoom).toBe(0.5);
    expect(center(next, 640, 480)).toEqual(center(v, 1280, 800));
  });

  it('크기가 같으면 그대로, 0 이하 크기는 1로 본다(숨겨진 컨테이너)', () => {
    const v = { x: 1, y: 2, zoom: 2 };
    expect(resizeViewport(v, 800, 600, 800, 600)).toEqual(v);
    const hidden = resizeViewport(v, 800, 600, 0, 0);
    expect(center(hidden, 1, 1)).toEqual(center(v, 800, 600));
  });
});
