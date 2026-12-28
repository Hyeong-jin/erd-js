import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LOW_END_MAX_PIXEL_RATIO,
  WEBGL2_CONTEXT_ATTRIBUTES,
  drawingBufferSize,
  resolvePixelRatio,
} from '../../src/render/context.js';

// T-003 DPR 상한 (REQ-ENG-009, AC-ENG-009의 계산 부분). 브라우저 확인은 e2e/dpr.spec.ts.

describe('장치 픽셀 비율과 드로잉 버퍼 크기', () => {
  it('저사양 옵션이 꺼져 있으면 장치 픽셀 비율을 그대로 쓴다', () => {
    expect(resolvePixelRatio(2, undefined)).toBe(2);
    expect(resolvePixelRatio(2, false)).toBe(2);
  });

  it('저사양 옵션이 켜져 있으면 설정한 상한으로 자른다', () => {
    expect(resolvePixelRatio(2, { maxPixelRatio: 1 })).toBe(1);
    expect(resolvePixelRatio(2, { maxPixelRatio: 1.5 })).toBe(1.5);
    expect(resolvePixelRatio(1.25, { maxPixelRatio: 1.5 })).toBe(1.25);
  });

  it('저사양 옵션을 true로만 켜면 기본 상한을 쓴다', () => {
    expect(DEFAULT_LOW_END_MAX_PIXEL_RATIO).toBe(1);
    expect(resolvePixelRatio(2, true)).toBe(DEFAULT_LOW_END_MAX_PIXEL_RATIO);
    expect(resolvePixelRatio(2, {})).toBe(DEFAULT_LOW_END_MAX_PIXEL_RATIO);
  });

  it('장치 픽셀 비율 값이 이상하면 1로 본다', () => {
    expect(resolvePixelRatio(0, undefined)).toBe(1);
    expect(resolvePixelRatio(Number.NaN, undefined)).toBe(1);
  });

  it('상한 값이 양수가 아니면 오류를 낸다', () => {
    expect(() => resolvePixelRatio(2, { maxPixelRatio: 0 })).toThrow(RangeError);
  });

  it('드로잉 버퍼는 CSS 크기 × 픽셀 비율을 반올림하고 최소 1이다 (AC-ENG-009: 끔 = 2배, 상한 1 = 같음)', () => {
    expect(drawingBufferSize(640, 400, 2)).toEqual({ width: 1280, height: 800 });
    expect(drawingBufferSize(640, 400, 1)).toEqual({ width: 640, height: 400 });
    expect(drawingBufferSize(101, 33, 1.25)).toEqual({ width: 126, height: 41 });
    expect(drawingBufferSize(0, 0, 2)).toEqual({ width: 1, height: 1 });
  });

  it('컨텍스트는 드로잉 버퍼 보존과 기본 안티에일리어싱 없이 만든다 (design.md §3.1, §8)', () => {
    expect(WEBGL2_CONTEXT_ATTRIBUTES).toMatchObject({
      antialias: false,
      preserveDrawingBuffer: false,
      depth: true,
      stencil: false,
    });
  });
});
