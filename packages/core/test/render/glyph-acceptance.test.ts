import { describe, expect, it } from 'vitest';
import { createStore } from '../../src/model/store.js';
import { createGlyphLayer } from '../../src/render/glyph-atlas/instances.js';
import { createGLRecorder } from '../../src/render/instrumentation.js';
import { lodBand, lodPlan } from '../../src/render/lod.js';
import { createRenderData } from '../../src/render/render-data/index.js';
import { createSpatialIndex, viewRectOf } from '../../src/render/spatial-index/index.js';
import {
  GLYPH_POSITION_COUNT,
  GLYPH_TEST_CHARS,
  expectedGlyphChars,
  glyphPosition,
  glyphSchema,
} from '../support/glyph-schema.js';
import { createTestGlyphs } from '../support/glyph-system.js';

// AC-ENG-006 (a)의 단위 판 (T-030·T-031). 브라우저 판은 e2e/glyph.spec.ts다.
// 시험 데이터(test/support/glyph-schema.ts)의 위치 P1~P6을 차례로 방문해, 각 위치에서 대기가 꺼진 프레임의
// 글리프 인스턴스 글자 집합이 그 위치에서 보여야 할 글자 집합과 같은지(누락 0), 프레임당 생성 시간이 예산 안인지 본다.
// 페이지를 작게(1024²) 잡아 여섯 위치를 도는 동안 LRU로 페이지를 비우는 경로도 지난다.

describe('AC-ENG-006 시험 데이터', () => {
  it('한글 10,000·한자 500·이모지 50 = 10,550자, 위치 6곳이 모두 덮고 각 위치 2,000자 이하, P0은 200자 이하', () => {
    expect(new Set(GLYPH_TEST_CHARS).size).toBe(10_550);
    expect(GLYPH_POSITION_COUNT).toBe(6);
    const covered = new Set<string>();
    for (let k = 1; k <= GLYPH_POSITION_COUNT; k++) {
      const chars = expectedGlyphChars(k);
      expect(chars.size).toBeLessThanOrEqual(2_000);
      for (const ch of chars) covered.add(ch);
    }
    for (const ch of GLYPH_TEST_CHARS) expect(covered.has(ch)).toBe(true);
    expect(expectedGlyphChars(0).size).toBeLessThanOrEqual(200);
  });

  it('SPEC-CORE-001 저장소가 받아들이는 모델이다', () => {
    expect(() => createStore(glyphSchema())).not.toThrow();
  });
});

describe('AC-ENG-006 (a) 단위 판: 위치마다 대기가 꺼진 프레임의 글자 집합 = 보여야 할 글자 집합', () => {
  it('P1~P6을 차례로 방문하는 동안 누락 0, 아틀라스 가득 참 0, 프레임당 생성 시간 ≤ 4 ms', () => {
    const recorder = createGLRecorder({ maxFrames: 100_000 });
    const data = createRenderData(glyphSchema());
    const index = createSpatialIndex(data);
    const glyphs = createTestGlyphs(recorder, { pageSize: 1024, costMs: 0.05 });
    const layer = createGlyphLayer(data, glyphs, recorder);
    for (let k = 1; k <= GLYPH_POSITION_COUNT; k++) {
      const viewport = glyphPosition(k);
      const view = viewRectOf(viewport, 1280, 800);
      const frame = {
        plan: lodPlan(lodBand(viewport.zoom)),
        zoom: viewport.zoom,
        viewKey: `${viewport.x},${viewport.y},${viewport.zoom}`,
        view,
        visible: index.visibleTables(view),
      };
      let pending = true;
      let frames = 0;
      while (pending && frames < 1_000) {
        recorder.beginFrame();
        pending = layer.update(frame);
        recorder.endFrame();
        frames++;
      }
      expect(pending, `P${k}`).toBe(false);
      const drawn = new Set<string>();
      for (let i = 0; i < data.glyphs.count; i++) drawn.add(data.glyphs.charAt(i));
      expect(drawn, `P${k}`).toEqual(expectedGlyphChars(k));
    }
    expect(recorder.frames.every((f) => f.glyphGenMs <= 4)).toBe(true);
    expect(recorder.frames.reduce((n, f) => n + f.atlasFull, 0)).toBe(0);
    expect(glyphs.atlas.evictions).toBeGreaterThan(0);
  });
});
