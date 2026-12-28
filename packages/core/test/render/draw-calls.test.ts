import { describe, expect, it } from 'vitest';
import type { CanvasObject, Schema } from '../../src/model/index.js';
import {
  createGLRecorder,
  instrumentGL,
  type FrameRecord,
} from '../../src/render/instrumentation.js';
import { createRenderData } from '../../src/render/render-data/index.js';
import { MAX_DRAW_CALLS, createRenderer } from '../../src/render/renderer.js';
import { fitBounds } from '../../src/render/view.js';
import { BENCH_TABLE_COUNTS, benchSchemaWithPositions } from '../support/bench-schema.js';
import { createFakeGL } from '../support/fake-gl.js';
import { groupSchema } from '../support/group-schema.js';
import { createTestGlyphs } from '../support/glyph-system.js';

// T-014 그리기 호출 상한 — AC-ENG-001 본판(가짜 GL + 계측 래퍼).
// 1,000 / 5,000 / 10,000 테이블에서 전체 보기와 컬럼 수준 확대(배율 1) 한 프레임씩 그려 기록을 비교한다.
// 같은 시험의 실제 브라우저 판은 e2e/draw-calls.spec.ts다.

const CSS_WIDTH = 1280;
const CSS_HEIGHT = 800;

function recorded(frame: FrameRecord | undefined): FrameRecord {
  if (!frame) throw new Error('recorder is not attached');
  return frame;
}

function renderStates(tableCount: number): {
  fit: FrameRecord;
  column: FrameRecord;
  idle: FrameRecord;
} {
  const data = createRenderData(noShadow(benchSchemaWithPositions(tableCount)));
  const recorder = createGLRecorder();
  const gl = instrumentGL(createFakeGL(), recorder);
  const glyphs = createTestGlyphs(recorder);
  const renderer = createRenderer(gl, { data, glyphs, recorder });
  const size = { cssWidth: CSS_WIDTH, cssHeight: CSS_HEIGHT, pixelRatio: 1 };

  const fit = renderer.frame({
    viewport: fitBounds(data.bounds(), CSS_WIDTH, CSS_HEIGHT),
    ...size,
  });
  // 컬럼 수준 확대: 배율 1(컬럼 글자 12px), 첫 테이블 왼쪽 위로 이동
  const first = data.tables.rect(0);
  const column = { x: first.x - 40, y: first.y - 40, zoom: 1 };
  const columnFrame = renderer.frame({ viewport: column, ...size });
  const idle = renderer.frame({ viewport: column, ...size });
  return { fit: recorded(fit), column: recorded(columnFrame), idle: recorded(idle) };
}

const results = new Map(BENCH_TABLE_COUNTS.map((n) => [n, renderStates(n)]));
const at = (n: number): ReturnType<typeof renderStates> => {
  const found = results.get(n as (typeof BENCH_TABLE_COUNTS)[number]);
  if (!found) throw new Error(`no result for ${n}`);
  return found;
};
const withoutGlyph = (frame: FrameRecord): Record<string, number> =>
  Object.fromEntries(
    Object.entries(frame.drawCallsByPipeline).filter(([name]) => name !== 'glyph'),
  );

describe('AC-ENG-001 본판: 그리기 호출 상한', () => {
  // SPEC-CANVAS-001 design.md §6.3(D8): 캔버스 물건 두 층·뒤 층 글·미니맵 물건 상자로 12 + 4. 물건 없는 장면은 아래처럼 12 그대로다
  it('상한 상수는 16이다 (REQ-ENG-001, SPEC-CANVAS-001 D8)', () => {
    expect(MAX_DRAW_CALLS).toBe(16);
  });

  it.each(BENCH_TABLE_COUNTS)('테이블 %i개: 모든 프레임의 그리기 호출 수가 12 이하', (n) => {
    const { fit, column, idle } = at(n);
    for (const frame of [fit, column, idle]) expect(frame.drawCalls).toBeLessThanOrEqual(12);
  });

  it('같은 확대 상태에서는 글리프를 뺀 파이프라인별 호출 수가 세 데이터에서 같다', () => {
    const fits = BENCH_TABLE_COUNTS.map((n) => withoutGlyph(at(n).fit));
    const columns = BENCH_TABLE_COUNTS.map((n) => withoutGlyph(at(n).column));
    expect(fits[1]).toEqual(fits[0]);
    expect(fits[2]).toEqual(fits[0]);
    expect(columns[1]).toEqual(columns[0]);
    expect(columns[2]).toEqual(columns[0]);
    // 전체 보기는 멀리 단계: 상자와 선만(끝 기호 선 없음). 컬럼 확대는 가까이 단계: 상자·행·선·끝 기호 선(M9 T-092)(+글리프)
    expect(fits[0]).toEqual({ 'table-box': 1, edge: 1 });
    expect(columns[0]).toEqual({ 'table-box': 1, row: 1, edge: 1, marker: 1, symbol: 1 });
  });

  it('글리프 파이프라인 호출 수는 아틀라스 페이지 상한(4) 이하이고, 컬럼 확대에서는 1 이상이다', () => {
    for (const n of BENCH_TABLE_COUNTS) {
      const { fit, column } = at(n);
      // 전체 보기(멀리)는 테이블 이름만 그리므로 0 또는 1 이상
      expect(fit.drawCallsByPipeline.glyph ?? 0).toBeLessThanOrEqual(4);
      expect(column.drawCallsByPipeline.glyph).toBeGreaterThanOrEqual(1);
      expect(column.drawCallsByPipeline.glyph).toBeLessThanOrEqual(4);
    }
  });

  it('상자 인스턴스 수 = 테이블 수 (인스턴싱으로 테이블 수와 무관하게 호출 1회)', () => {
    for (const n of BENCH_TABLE_COUNTS) {
      expect(at(n).fit.instancesByPipeline['table-box']).toBe(n);
    }
  });

  it('업로드는 모두 첫 그리기 호출 전에 끝난다 (REQ-ENG-002)', () => {
    for (const n of BENCH_TABLE_COUNTS) {
      const { fit, column, idle } = at(n);
      for (const frame of [fit, column, idle]) expect(frame.uploadsAfterFirstDraw).toBe(0);
    }
  });

  it('렌더링 데이터는 첫 프레임에만 올리고, 같은 화면을 다시 그릴 때는 업로드가 없다', () => {
    const { fit, idle } = at(1_000);
    // 테이블 1,000개 × (x, y, w, h, 헤더색, 상태 비트) 4바이트씩 이상
    expect(fit.uploadBytes).toBeGreaterThan(1_000 * 6 * 4);
    expect(idle.uploadBytes).toBe(0);
  });
});

// SPEC-CANVAS-001 AC-CAN-011 (REQ-CAN-011, design.md §6.2, D8): 접힌 그룹·그림자·미니맵이 있는 G0에 두 층 물건(글 있는 메모·도형·글자·선)을
// 더해 배율 1과 0.3에서 한 프레임씩 그린다. 앞 층 물건 글은 표 층 글리프 호출에 합쳐 그리므로(K13 조건 없음) 상한은 16이다.
// 고른 관계·겹침 사각형을 더한 실제 최악 장면은 e2e/draw-calls.spec.ts "AC-CAN-011"이 본다.
describe('AC-CAN-011 캔버스 물건을 더한 그리기 호출 상한', () => {
  const objects: CanvasObject[] = [
    {
      id: 'b1',
      kind: 'shape',
      x: 900,
      y: -200,
      w: 160,
      h: 100,
      text: '뒤 도형',
      shape: 'cylinder',
    },
    { id: 'b2', kind: 'note', layer: 'back', x: 1100, y: -200, w: 160, h: 100, text: '뒤 메모' },
    { id: 'f1', kind: 'note', x: 900, y: 600, w: 200, h: 120, text: '앞 메모', bold: true },
    { id: 'f2', kind: 'shape', layer: 'front', x: 1150, y: 600, w: 160, h: 100, text: '앞 도형' },
    { id: 'f3', kind: 'text', x: 900, y: 800, w: 240, text: '글자' },
    { id: 'l1', kind: 'line', from: { ref: 'b1' }, to: { ref: 'f1' }, arrow: 'both' },
  ];
  /** G0(g1 접음, 그림자 켬)에 물건을 더하거나 뺀 장면을 배율 zoom으로 그린 기록(미니맵 포함) */
  const frameOf = (withObjects: boolean, zoom: number): FrameRecord => {
    const base = groupSchema();
    const schema: Schema = {
      ...base,
      groups: base.groups.map((g) => (g.id === 'g1' ? { ...g, collapsed: true } : g)),
      view: { names: 'logical', notation: 'ie', tableShadow: true },
      ...(withObjects ? { canvasObjects: objects } : {}),
    };
    const data = createRenderData(schema);
    const recorder = createGLRecorder();
    const gl = instrumentGL(createFakeGL(), recorder);
    const renderer = createRenderer(gl, {
      data,
      glyphs: createTestGlyphs(recorder),
      recorder,
      overview: () => ({ x: 1040, y: 560, width: 220, height: 220 }),
    });
    return recorded(
      renderer.frame({
        viewport: { x: -40, y: -260, zoom },
        cssWidth: CSS_WIDTH,
        cssHeight: CSS_HEIGHT,
        pixelRatio: 1,
      }),
    );
  };
  /** 그리기 호출의 파이프라인 차례(잇단 같은 이름은 하나로) */
  const order = (frame: FrameRecord): string[] => {
    const out: string[] = [];
    for (const call of frame.calls) {
      if (call.kind !== 'draw' || call.pipeline === null) continue;
      if (out[out.length - 1] !== call.pipeline) out.push(call.pipeline);
    }
    return out;
  };

  it.each([1, 0.3])(
    'AC-CAN-011 (1)(2) 배율 %s: 앞 층 물건과 테이블 상자 사이에 따로 그리는 glyph가 없고 상한 16 안이다',
    (zoom) => {
      expect(MAX_DRAW_CALLS).toBe(16);
      const frame = frameOf(true, zoom);
      const seq = order(frame);
      const front = seq.lastIndexOf('canvas-object');
      const box = seq.indexOf('table-box');
      expect(front).toBeGreaterThan(0);
      expect(box).toBeGreaterThan(front);
      expect(seq.slice(front + 1, box)).not.toContain('glyph');
      expect(frame.drawCalls).toBeLessThanOrEqual(MAX_DRAW_CALLS);
    },
  );

  it.each([1, 0.3])(
    'AC-CAN-011 (3) 배율 %s: 물건 없는 장면은 물건 호출이 없고, 늘어난 호출은 물건 두 층·뒤 글·미니맵 물건 상자 하나씩이다',
    (zoom) => {
      const none = frameOf(false, zoom);
      const some = frameOf(true, zoom);
      expect(none.drawCallsByPipeline['canvas-object'] ?? 0).toBe(0);
      expect(none.drawCalls).toBeLessThanOrEqual(12);
      const grown = (name: string): number =>
        (some.drawCallsByPipeline[name] ?? 0) - (none.drawCallsByPipeline[name] ?? 0);
      expect(grown('canvas-object')).toBe(2);
      expect(grown('glyph')).toBeLessThanOrEqual(1);
      expect(grown('overview')).toBe(1);
      expect(some.drawCalls - none.drawCalls).toBeLessThanOrEqual(4);
    },
  );
});

/** 그림자 없이 그리기(이 시험은 그림자 단계를 세지 않는다. 그림자는 기본으로 켜져 있다) */
function noShadow(schema: Schema): Schema {
  return { ...schema, view: Object.assign({}, schema.view, { tableShadow: false }) };
}
