import { describe, expect, it } from 'vitest';
import type { OverlayRect } from '../../src/interaction/controller.js';
import { createGLRecorder, instrumentGL } from '../../src/render/instrumentation.js';
import { MAX_OVERLAY_RECTS } from '../../src/render/pipelines/overlay.js';
import { createRenderData } from '../../src/render/render-data/index.js';
import { createRenderer } from '../../src/render/renderer.js';
import { createFakeGL } from '../support/fake-gl.js';
import { createTestGlyphs } from '../support/glyph-system.js';
import { smallSchema } from '../support/render-schema.js';

// 파이프라인 7: 선택·보조선·영역 선택 사각형 (design.md §3.1, T-037·T-038).
// 사각형 몇 개를 유니폼 배열로 넘겨 인스턴스로 그린다: 버퍼 업로드가 없고(REQ-ENG-002·007), 그릴 것이 없으면 호출도 없다.

const rect = (x: number): OverlayRect => ({ x, y: 0, w: 10, h: 1, color: [1, 0, 0, 1] });

function setup(rects: OverlayRect[]) {
  const recorder = createGLRecorder();
  const fake = createFakeGL();
  const gl = instrumentGL(fake, recorder);
  const data = createRenderData(smallSchema);
  const renderer = createRenderer(gl, {
    data,
    glyphs: createTestGlyphs(recorder),
    recorder,
    overlay: () => rects,
  });
  const input = {
    viewport: { x: -50, y: -50, zoom: 1 },
    cssWidth: 800,
    cssHeight: 600,
    pixelRatio: 1,
  };
  return { recorder, fake, renderer, input };
}

describe('오버레이 파이프라인', () => {
  it('사각형이 있으면 마지막에 overlay 그리기 호출 하나, 인스턴스 수 = 사각형 수, 업로드 없음', () => {
    const { renderer, input } = setup([rect(0), rect(20), rect(40)]);
    renderer.frame(input);
    const frame = renderer.frame(input);
    const draws = (frame?.calls ?? []).filter((c) => c.kind === 'draw');
    expect(draws.at(-1)?.pipeline).toBe('overlay');
    expect(draws.at(-1)?.instances).toBe(3);
    expect(frame?.drawCalls).toBeLessThanOrEqual(12);
    expect(frame?.uploadsAfterFirstDraw).toBe(0);
    const overlayUploads = (frame?.calls ?? []).filter(
      (c) => c.kind === 'upload' && c.pipeline === 'overlay',
    );
    expect(overlayUploads).toEqual([]);
  });

  it('사각형이 없으면 overlay 그리기 호출이 없다', () => {
    const { renderer, input } = setup([]);
    const frame = renderer.frame(input);
    expect((frame?.calls ?? []).some((c) => c.pipeline === 'overlay')).toBe(false);
  });

  it(`사각형은 ${MAX_OVERLAY_RECTS}개까지만 그린다`, () => {
    const many = Array.from({ length: MAX_OVERLAY_RECTS + 5 }, (_, k) => rect(k));
    const { renderer, input, fake } = setup(many);
    const frame = renderer.frame(input);
    const draw = (frame?.calls ?? []).find((c) => c.pipeline === 'overlay' && c.kind === 'draw');
    expect(draw?.instances).toBe(MAX_OVERLAY_RECTS);
    const uniform = fake.calls('uniform4fv').at(-1);
    expect((uniform?.args[1] as Float32Array).length).toBe(MAX_OVERLAY_RECTS * 4);
  });
});
