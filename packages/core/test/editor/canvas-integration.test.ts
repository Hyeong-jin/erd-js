// 캔버스 물건과 미니맵·영역 선택·검색 연결 (SPEC-CANVAS-001 REQ-CAN-021, design.md §6.3·§7, AC-CAN-021).
import { describe, expect, it } from 'vitest';
import {
  createErd,
  type EditorInternals,
  type InternalCreateErdOptions,
} from '../../src/editor/create-erd.js';
import type { Schema } from '../../src/model/types.js';
import {
  createGLRecorder,
  instrumentGL,
  type FrameRecord,
} from '../../src/render/instrumentation.js';
import { createRenderData } from '../../src/render/render-data/index.js';
import { createRenderer } from '../../src/render/renderer.js';
import { canvasFixture } from '../support/canvas-fixture.js';
import { canvasInteraction } from '../support/canvas-interaction.js';
import { createFakeDomHost } from '../support/fake-dom-host.js';
import { createFakeGL } from '../support/fake-gl.js';
import { createTestGlyphs } from '../support/glyph-system.js';

/** 미니맵을 켠 한 프레임 */
function minimapFrame(schema: Schema): FrameRecord {
  const data = createRenderData(schema);
  const recorder = createGLRecorder();
  const gl = instrumentGL(createFakeGL(), recorder);
  const renderer = createRenderer(gl, {
    data,
    glyphs: createTestGlyphs(recorder),
    recorder,
    overview: () => ({ x: 1040, y: 560, width: 220, height: 220 }),
  });
  const frame = renderer.frame({
    viewport: { x: 0, y: 0, zoom: 1 },
    cssWidth: 1280,
    cssHeight: 800,
    pixelRatio: 1,
  });
  if (!frame) throw new Error('no frame record');
  return frame;
}
const overviewDraws = (f: FrameRecord) =>
  f.calls.filter((c) => c.kind === 'draw' && c.pipeline === 'overview');

describe('AC-CAN-021 미니맵, 영역 선택, 검색', () => {
  it('AC-CAN-021 (1) 미니맵 그리기 호출이 하나 늘고, 물건 상자 수가 보이는 물건 수이며, 미니맵 안 글리프가 0개다', () => {
    const none = minimapFrame({ ...canvasFixture(false), canvasObjects: [] });
    const boxesOnly = minimapFrame(canvasFixture(false));
    expect(overviewDraws(boxesOnly).length).toBe(overviewDraws(none).length + 1);
    // 늘어난 호출의 인스턴스 = "전체" 탭에 보이는 상자 물건 수(note_1·shape_1, text_1은 sales 탭)
    const extra = overviewDraws(boxesOnly).map((c) => c.instances);
    for (const n of overviewDraws(none).map((c) => c.instances)) extra.splice(extra.indexOf(n), 1);
    expect(extra).toEqual([2]);
    // 미니맵 단계 뒤에는 글리프 호출이 없다
    const first = boxesOnly.calls.findIndex((c) => c.kind === 'draw' && c.pipeline === 'overview');
    expect(
      boxesOnly.calls.slice(first).filter((c) => c.kind === 'draw' && c.pipeline === 'glyph'),
    ).toEqual([]);
  });

  it('AC-CAN-021 (2) note_1과 customer를 덮는 영역 선택에 둘 다 있다', () => {
    const t = canvasInteraction(canvasFixture());
    t.drag({ x: -10, y: 60 }, { x: 150, y: 450 });
    const ids = t.ui.selection.ids();
    expect(ids).toContain('note_1');
    expect(ids).toContain('customer');
  });

  it('AC-CAN-021 (3) search("색인")은 결과 하나, 종류 note, ID note_1', () => {
    const host = createFakeDomHost();
    let internals: EditorInternals | undefined;
    const editor = createErd(host.container, {
      schema: canvasFixture(),
      fonts: { webFonts: [] },
      instrumentation: createGLRecorder(),
      onInternals: (value) => {
        internals = value;
      },
    } as InternalCreateErdOptions);
    host.flush();
    expect(internals).toBeDefined();
    expect(editor.search('색인').map((r) => ({ kind: r.kind, id: r.id }))).toEqual([
      { kind: 'note', id: 'note_1' },
    ]);
    editor.release();
  });
});
