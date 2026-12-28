// 캔버스 물건 두 층 그리기 차례 (SPEC-CANVAS-001 REQ-CAN-007, design.md §6.2, AC-CAN-007).
// 가짜 GL과 계측 기록으로 파이프라인 호출 차례를 읽는다. 겹친 곳의 픽셀(2)(3)은 실제 GL이 있어야 하므로
// e2e/canvas-shapes.spec.ts가 본다. 여기서는 (1) 기록 차례와 (4) 기본 층을 본다.
import { describe, expect, it } from 'vitest';
import { canvasLayerOf, defaultCanvasLayer } from '../../src/model/canvas-objects.js';
import { createGLRecorder, instrumentGL } from '../../src/render/instrumentation.js';
import { createRenderData } from '../../src/render/render-data/index.js';
import { createRenderer } from '../../src/render/renderer.js';
import { createFakeGL } from '../support/fake-gl.js';
import { createTestGlyphs } from '../support/glyph-system.js';
import { canvasFixture } from '../support/canvas-fixture.js';
import { canvasInteraction, emptySchema } from '../support/canvas-interaction.js';

/** 한 프레임의 그리기 호출 파이프라인 차례(같은 이름이 잇달아 나오면 하나로) */
function drawOrder(): string[] {
  const data = createRenderData(canvasFixture());
  const recorder = createGLRecorder();
  const gl = instrumentGL(createFakeGL(), recorder);
  const renderer = createRenderer(gl, { data, glyphs: createTestGlyphs(recorder), recorder });
  const frame = renderer.frame({
    viewport: { x: -20, y: 0, zoom: 1 },
    cssWidth: 1280,
    cssHeight: 800,
    pixelRatio: 1,
  });
  if (!frame) throw new Error('no frame record');
  const order: string[] = [];
  for (const call of frame.calls) {
    if (call.kind !== 'draw' || call.pipeline === null) continue;
    if (order[order.length - 1] !== call.pipeline) order.push(call.pipeline);
  }
  return order;
}

describe('AC-CAN-007 두 층 그리기 차례', () => {
  it('AC-CAN-007 (1) 뒤 층 물건 → 뒤 글 → 그룹 상자 … → 앞 층 물건 → 테이블 상자 차례다', () => {
    const order = drawOrder();
    expect(order.slice(0, 3)).toEqual(['canvas-object', 'glyph', 'group-box']);
    const front = order.indexOf('canvas-object', 1);
    expect(front).toBeGreaterThan(order.indexOf('group-box'));
    expect(front).toBeGreaterThan(order.indexOf('edge'));
    expect(order[front + 1]).toBe('table-box');
  });

  it('AC-CAN-007 (4) 기본 층: 새 도형은 뒤, 새 메모·글자·선은 앞', () => {
    expect(defaultCanvasLayer('shape')).toBe('back');
    for (const kind of ['note', 'text', 'line'] as const)
      expect(defaultCanvasLayer(kind)).toBe('front');
    // 도구로 만든 물건은 층 키를 두지 않고 기본 층을 따른다
    const t = canvasInteraction(emptySchema());
    t.ui.keyDown('s');
    t.click(100, 100);
    t.ui.keyDown('n');
    t.click(400, 100);
    const made = t.store.getSchema().canvasObjects ?? [];
    expect(made.map((o) => [o.kind, o.layer, canvasLayerOf(o)])).toEqual([
      ['shape', undefined, 'back'],
      ['note', undefined, 'front'],
    ]);
  });
});
