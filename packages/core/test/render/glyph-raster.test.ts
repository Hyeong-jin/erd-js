import { describe, expect, it } from 'vitest';
import {
  GLYPH_RASTER_PX,
  GLYPH_SDF_BUFFER,
  GLYPH_SDF_RADIUS,
  createCanvasRasterizer,
} from '../../src/render/glyph-atlas/raster.js';

// T-030 Canvas2D 래스터라이저 (design.md §4: Canvas2D로 글자를 그리고 거리 변환으로 SDF).
// 래스터 크기는 M4에서 정한 32px(T-031에서 design.md §4에 기록), 둘레 여백 6px, SDF 반경 8px.
// 글자마다 진행 폭에 맞춘 너비(진행 폭 + 여백 × 2)와 고정 높이의 알파 비트맵을 돌려준다(가변 너비 선반 배치용).

function fakeDoc() {
  const ops: string[] = [];
  const ctx = {
    font: '',
    fillStyle: '',
    textBaseline: '',
    textAlign: '',
    clearRect: () => ops.push('clear'),
    fillText: (text: string, x: number, y: number) => ops.push(`fill:${text}@${x},${y}`),
    measureText: (text: string) => ({ width: text === ' ' ? 9 : 29.4 }),
    getImageData: (_x: number, _y: number, w: number, h: number) => {
      const data = new Uint8ClampedArray(w * h * 4);
      data[3] = 200; // 첫 픽셀 알파
      return { data, width: w, height: h };
    },
  };
  const canvas = { width: 0, height: 0, getContext: () => ctx };
  const doc = { createElement: () => canvas } as unknown as Document;
  return { doc, ctx, canvas, ops };
}

describe('Canvas2D 래스터라이저', () => {
  it('래스터 32px, 여백 6px, SDF 반경 8px', () => {
    expect([GLYPH_RASTER_PX, GLYPH_SDF_BUFFER, GLYPH_SDF_RADIUS]).toEqual([32, 6, 8]);
    const { doc } = fakeDoc();
    const raster = createCanvasRasterizer(doc);
    expect(raster.fontPx).toBe(32);
    expect(raster.radius).toBe(8);
  });

  it('요청한 글꼴 목록으로 그리고, 너비는 ⌈진행 폭⌉ + 여백 × 2, 높이는 ⌈글자 크기 × 1.25⌉ + 여백 × 2', () => {
    const { doc, ctx, ops } = fakeDoc();
    const raster = createCanvasRasterizer(doc);
    const bitmap = raster.rasterize('가', '"ErdTestFont", sans-serif');
    expect(ctx.font).toBe('32px "ErdTestFont", sans-serif');
    expect(bitmap.width).toBe(30 + 12);
    expect(bitmap.height).toBe(40 + 12);
    expect(bitmap.advance).toBe(29.4);
    expect(bitmap.data.length).toBe(bitmap.width * bitmap.height);
    expect(bitmap.data[0]).toBe(200);
    // 왼쪽 여백 6px, 세로 가운데 기준선
    expect(ops).toEqual(['clear', 'fill:가@6,26']);
  });

  it('공백 글자는 픽셀 없이 진행 폭만 돌려준다', () => {
    const { doc, ops } = fakeDoc();
    const bitmap = createCanvasRasterizer(doc).rasterize(' ', 'sans-serif');
    expect(bitmap).toMatchObject({ width: 0, height: 0, advance: 9 });
    expect(ops).toEqual([]);
  });

  it('warm은 그 글꼴로 한글·라틴·한자·이모지 한 글자씩 그리고 픽셀을 읽어, 글꼴(대체 글꼴 포함)·캔버스 첫 사용 비용을 프레임 밖으로 옮긴다', () => {
    const { doc, ctx, ops } = fakeDoc();
    const raster = createCanvasRasterizer(doc);
    raster.warm?.('"ErdTestFont", sans-serif');
    expect(ctx.font).toBe('32px "ErdTestFont", sans-serif');
    expect(ops).toEqual(['clear', 'fill:가@6,26', 'fill:A@6,26', 'fill:一@6,26', 'fill:😀@6,26']);
  });

  it('2D 컨텍스트를 만들 수 없으면 오류를 낸다', () => {
    const doc = { createElement: () => ({ getContext: () => null }) } as unknown as Document;
    expect(() => createCanvasRasterizer(doc)).toThrow(/2d/);
  });
});
