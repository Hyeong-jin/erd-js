import { describe, expect, it } from 'vitest';
import { createGLRecorder, instrumentGL } from '../../src/render/instrumentation.js';
import { createRenderData, type RenderData } from '../../src/render/render-data/index.js';
import { isHidden } from '../../src/render/render-data/field.js';
import { createRenderer } from '../../src/render/renderer.js';
import {
  createDynamicIndex,
  type IndexSource,
} from '../../src/render/spatial-index/dynamic-index.js';
import {
  createSpatialIndex,
  viewRectOf,
  type SpatialIndex,
  type ViewRect,
} from '../../src/render/spatial-index/index.js';
import { fitBounds } from '../../src/render/view.js';
import { benchSchemaWithPositions } from '../support/bench-schema.js';
import { createFakeGL } from '../support/fake-gl.js';
import { createTestGlyphs } from '../support/glyph-system.js';

// M4 성능 조사 (SPEC-ENGINE-001 AC-ENG-022, progress.md M4 성능 조사). 기준 기기의 전체 보기 패닝 프레임(p50 49.7 ms)은
// CPU 몫이었다: 화면이 데이터를 모두 담고 있어 보이는 목록이 그대로인데도 프레임마다 테이블 1만·관계 1.2만 항목을
// 공간 인덱스로 다시 찾고(트리 후보마다 경계를 다시 읽고, 비교 함수로 정렬), 그리기 목록을 값마다 다시 비교했다.
// 이 파일은 그 비용 요인의 회귀 막이다. 시간 대신 일의 양(질의 수, 경계 읽기 수, 업로드 바이트)으로 단언한다.

const W = 1920;
const H = 1065;

/** 전수 검사: 칸 사각형이 화면 사각형과 넓이 있게 겹치는 살아 있는 테이블 */
function bruteVisible(data: RenderData, v: ViewRect): number[] {
  const out: number[] = [];
  for (let i = 0; i < data.tables.count; i++) {
    if (isHidden(data.tables.flags.array[i] as number)) continue;
    const r = data.tables.rect(i);
    if (r.x < v.maxX && r.x + r.w > v.minX && r.y < v.maxY && r.y + r.h > v.minY) out.push(i);
  }
  return out;
}

/** 공간 질의 수를 세는 공간 인덱스 묶음 */
function countingIndex(index: SpatialIndex) {
  const counts = { tables: 0, edges: 0 };
  const wrapped: SpatialIndex = {
    ...index,
    visibleTables(view, out) {
      counts.tables++;
      return index.visibleTables(view, out);
    },
    visibleEdges(view, far, margin, out) {
      counts.edges++;
      return index.visibleEdges(view, far, margin, out);
    },
  };
  return { counts, wrapped };
}

const bench = benchSchemaWithPositions(1_000);

function setup() {
  const recorder = createGLRecorder();
  const gl = instrumentGL(createFakeGL(), recorder);
  const data = createRenderData(bench);
  const { counts, wrapped } = countingIndex(createSpatialIndex(data));
  const renderer = createRenderer(gl, {
    data,
    glyphs: createTestGlyphs(recorder),
    recorder,
    index: wrapped,
  });
  return { data, renderer, counts, recorder };
}

describe('전체 보기 패닝: 보이는 목록이 그대로면 다시 찾지 않는다', () => {
  it('화면이 모든 테이블·관계선을 담은 채 움직이면 공간 질의와 업로드가 0이고 모든 테이블을 그린다', () => {
    const { data, renderer, counts } = setup();
    const fit = fitBounds(data.bounds(), W, H);
    // 전체 보기의 절반 배율: 데이터가 화면 가운데 절반 안에 있어 좌우로 흔들어도 모두 화면 안이다
    const zoom = fit.zoom / 2;
    const cx = fit.x + W / 2 / fit.zoom;
    const cy = fit.y + H / 2 / fit.zoom;
    const at = (dx: number) => ({
      viewport: { x: cx - W / 2 / zoom + dx / zoom, y: cy - H / 2 / zoom, zoom },
      cssWidth: W,
      cssHeight: H,
      pixelRatio: 1,
    });
    renderer.frame(at(0));
    const before = { ...counts };
    for (let k = 1; k <= 30; k++) {
      const frame = renderer.frame(at(Math.sin(k / 5) * 200));
      expect(frame?.uploadBytes).toBe(0);
      expect(frame?.drawnTableIds.length).toBe(data.tables.live);
    }
    expect(counts.tables - before.tables).toBe(0);
    expect(counts.edges - before.edges).toBe(0);
  });

  it('모두 화면 안이어도 데이터가 바뀐 프레임은 다시 찾고, 그린 목록이 전수 검사와 같다', () => {
    const { data, renderer, counts } = setup();
    const fit = fitBounds(data.bounds(), W, H);
    const zoom = fit.zoom / 2;
    const cx = fit.x + W / 2 / fit.zoom;
    const cy = fit.y + H / 2 / fit.zoom;
    const input = {
      viewport: { x: cx - W / 2 / zoom, y: cy - H / 2 / zoom, zoom },
      cssWidth: W,
      cssHeight: H,
      pixelRatio: 1,
    };
    renderer.frame(input);
    const before = { ...counts };
    const r = data.tables.rect(3);
    data.moveTable(3, r.x + 7, r.y + 5);
    const frame = renderer.frame(input);
    expect(counts.tables - before.tables).toBe(1);
    expect(counts.edges - before.edges).toBe(1);
    const view = viewRectOf(input.viewport, W, H);
    expect(frame?.drawnTableIds).toEqual(bruteVisible(data, view).map((i) => data.tables.idAt(i)));
  });

  it('화면이 데이터를 일부만 담으면 프레임마다 다시 찾고, 그린 목록이 전수 검사와 같다', () => {
    const { data, renderer, counts } = setup();
    const fit = fitBounds(data.bounds(), W, H);
    const zoom = fit.zoom * 3;
    const before = { ...counts };
    for (let k = 0; k < 5; k++) {
      const input = {
        viewport: { x: fit.x + k * 400, y: fit.y + k * 300, zoom },
        cssWidth: W,
        cssHeight: H,
        pixelRatio: 1,
      };
      const frame = renderer.frame(input);
      const view = viewRectOf(input.viewport, W, H);
      expect(frame?.drawnTableIds).toEqual(
        bruteVisible(data, view).map((i) => data.tables.idAt(i)),
      );
    }
    expect(counts.tables - before.tables).toBe(5);
    expect(counts.edges - before.edges).toBe(5);
  });
});

describe('공간 인덱스 질의: 트리 후보의 경계를 다시 읽지 않는다', () => {
  /** 경계 읽기 수를 세는 항목 원본(정사각형 n개를 격자로) */
  function gridSource(n: number) {
    const reads = { count: 0 };
    let changed: number[] = [];
    const xs = Array.from({ length: n }, (_, i) => (i % 100) * 10);
    const ys = Array.from({ length: n }, (_, i) => Math.floor(i / 100) * 10);
    const source: IndexSource = {
      count: n,
      bounds(i, out) {
        reads.count++;
        out[0] = xs[i] as number;
        out[1] = ys[i] as number;
        out[2] = (xs[i] as number) + 5;
        out[3] = (ys[i] as number) + 5;
        return true;
      },
      drainChanged(visit) {
        for (const i of changed) visit(i);
        changed = [];
        return false;
      },
    };
    const move = (i: number, x: number, y: number) => {
      xs[i] = x;
      ys[i] = y;
      changed.push(i);
    };
    return { source, reads, move };
  }

  it('별도 목록이 비었으면 질의는 경계를 읽지 않고, 결과는 오름차순이며 전수 검사와 같다', () => {
    const { source, reads } = gridSource(10_000);
    const index = createDynamicIndex(source);
    index.refresh();
    reads.count = 0;
    const found = index.query(-1, -1, 2_000, 2_000);
    expect(reads.count).toBe(0);
    expect(found).toEqual(Array.from({ length: 10_000 }, (_, i) => i));
    const part = index.query(95, 95, 305, 105);
    expect(reads.count).toBe(0);
    const brute: number[] = [];
    for (let i = 0; i < 10_000; i++) {
      const x = (i % 100) * 10;
      const y = Math.floor(i / 100) * 10;
      if (x + 5 >= 95 && x <= 305 && y + 5 >= 95 && y <= 105) brute.push(i);
    }
    expect(part).toEqual(brute);
  });

  it('움직인 항목만 현재 경계로 읽는다', () => {
    const { source, reads, move } = gridSource(10_000);
    const index = createDynamicIndex(source);
    index.refresh();
    move(7, 5_000, 5_000);
    index.refresh();
    reads.count = 0;
    expect(index.query(4_999, 4_999, 5_001, 5_001)).toEqual([7]);
    // 옛 자리(70~75)에서는 찾지 않는다
    expect(index.query(66, -1, 74, 1)).toEqual([]);
    expect(reads.count).toBe(2);
  });

  it('결과가 많은 질의도 움직인 항목을 새 자리에서만 찾고, 오름차순이며 전수 검사와 같다', () => {
    const { source, move } = gridSource(10_000);
    const index = createDynamicIndex(source);
    index.refresh();
    // 움직인 항목 3개: 하나는 질의 밖으로, 하나는 질의 안의 다른 자리로, 하나는 제자리
    move(5, 50_000, 50_000);
    move(9_999, 3, 3);
    move(4_200, (4_200 % 100) * 10, Math.floor(4_200 / 100) * 10);
    const xs = (i: number) => (i === 5 ? 50_000 : i === 9_999 ? 3 : (i % 100) * 10);
    const ys = (i: number) => (i === 5 ? 50_000 : i === 9_999 ? 3 : Math.floor(i / 100) * 10);
    for (const [x0, y0, x1, y1] of [
      [-1, -1, 2_000, 2_000],
      [0, 0, 600, 990],
      [95, 95, 305, 105],
    ] as const) {
      const brute: number[] = [];
      for (let i = 0; i < 10_000; i++) {
        if (xs(i) + 5 >= x0 && xs(i) <= x1 && ys(i) + 5 >= y0 && ys(i) <= y1) brute.push(i);
      }
      expect(index.query(x0, y0, x1, y1)).toEqual(brute);
    }
    // 덧붙이기: out에 이미 있던 값 뒤에 붙인다
    expect(index.query(96, 96, 104, 104, [-1])).toEqual([-1, 1_010]);
  });

  it('within: 모든 항목이 사각형 안(경계 제외)에 있을 때만 참이다', () => {
    const { source, move } = gridSource(400);
    const index = createDynamicIndex(source);
    expect(index.within(-1, -1, 1_000, 40)).toBe(true);
    expect(index.within(0, -1, 1_000, 40)).toBe(false);
    move(5, 2_000, 0);
    expect(index.within(-1, -1, 1_000, 40)).toBe(false);
    expect(index.within(-1, -1, 2_006, 40)).toBe(true);
  });
});
