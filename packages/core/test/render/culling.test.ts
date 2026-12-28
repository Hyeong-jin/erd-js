import { describe, expect, it } from 'vitest';
import type { Schema } from '../../src/model/index.js';
import { createGLRecorder, instrumentGL } from '../../src/render/instrumentation.js';
import { createRenderData, type RenderData } from '../../src/render/render-data/index.js';
import { createRenderer } from '../../src/render/renderer.js';
import {
  REBUILD_PENDING_THRESHOLD,
  createSpatialIndex,
  viewRectOf,
  type ViewRect,
} from '../../src/render/spatial-index/index.js';
import { createDrawList } from '../../src/render/draw-list.js';
import { createF32Field, createU32Field } from '../../src/render/render-data/field.js';
import { isHidden } from '../../src/render/render-data/field.js';
import { benchSchemaWithPositions } from '../support/bench-schema.js';
import { createFakeGL } from '../support/fake-gl.js';
import { smallSchema } from '../support/render-schema.js';
import { createTestGlyphs } from '../support/glyph-system.js';

// T-018 화면 밖 생략 (design.md §5, REQ-ENG-004). 공간 인덱스 질의로 보이는 테이블만 그린다.
// 드래그 중에는 인덱스를 고치지 않고, 움직인 테이블은 별도 목록에서 직접 검사한다.

/** 전수 검사: 칸 사각형이 화면 사각형과 넓이 있게 겹치는 살아 있는 테이블(경계에 닿기만 하면 제외) */
function bruteVisible(data: RenderData, v: ViewRect): number[] {
  const out: number[] = [];
  for (let i = 0; i < data.tables.count; i++) {
    if (isHidden(data.tables.flags.array[i] as number)) continue;
    const r = data.tables.rect(i);
    if (r.x < v.maxX && r.x + r.w > v.minX && r.y < v.maxY && r.y + r.h > v.minY) out.push(i);
  }
  return out;
}

const bench = benchSchemaWithPositions(1_000);

describe('화면 사각형', () => {
  it('화면 왼쪽 위 월드 좌표와 CSS 크기 ÷ 배율로 정한다', () => {
    expect(viewRectOf({ x: 10, y: 20, zoom: 2 }, 100, 50)).toEqual({
      minX: 10,
      minY: 20,
      maxX: 60,
      maxY: 45,
    });
  });
});

describe('테이블 공간 인덱스와 보이는 테이블', () => {
  it('인덱스 항목 수 = 살아 있는 테이블 수 (컬럼은 넣지 않는다)', () => {
    const data = createRenderData(noShadow(bench));
    const index = createSpatialIndex(data);
    index.tables.refresh();
    expect(index.tables.indexedCount).toBe(bench.tables.length);
  });

  it('보이는 테이블은 전수 검사와 같고 칸 번호 오름차순이다', () => {
    const data = createRenderData(noShadow(bench));
    const index = createSpatialIndex(data);
    const b = data.bounds();
    if (!b) throw new Error('no bounds');
    for (const view of [
      { minX: b.x, minY: b.y, maxX: b.x + 2_000, maxY: b.y + 1_200 },
      { minX: b.x + b.w / 2, minY: b.y + b.h / 3, maxX: b.x + b.w / 2 + 900, maxY: b.y + b.h },
      { minX: b.x - 5_000, minY: b.y - 5_000, maxX: b.x - 10, maxY: b.y - 10 },
    ]) {
      expect(index.visibleTables(view)).toEqual(bruteVisible(data, view));
    }
  });

  it('경계에 닿기만 한 테이블은 보이지 않는다', () => {
    const data = createRenderData(noShadow(smallSchema));
    const index = createSpatialIndex(data);
    const member = data.tables.rect(data.tables.indexOf('member'));
    const view = {
      minX: member.x + member.w,
      minY: member.y,
      maxX: member.x + member.w + 10,
      maxY: member.y + 10,
    };
    expect(index.visibleTables(view)).not.toContain(data.tables.indexOf('member'));
  });

  it('움직인 테이블은 인덱스를 다시 만들지 않고 별도 목록으로 검사한다(드래그 한 개)', () => {
    const data = createRenderData(noShadow(bench));
    const index = createSpatialIndex(data);
    index.tables.refresh();
    const builds = index.tables.builds;
    const i = 5;
    const r = data.tables.rect(i);
    data.moveTable(i, r.x + 50_000, r.y + 50_000);
    const view = { minX: r.x + 49_990, minY: r.y + 49_990, maxX: r.x + 50_100, maxY: r.y + 50_100 };
    expect(index.visibleTables(view)).toEqual([i]);
    expect(index.tables.builds).toBe(builds);
    expect(index.tables.pendingCount).toBe(1);
    // 옛 자리에서는 보이지 않는다
    const old = { minX: r.x, minY: r.y, maxX: r.x + 1, maxY: r.y + 1 };
    expect(index.visibleTables(old)).toEqual(bruteVisible(data, old));
  });

  it('움직인 테이블이 상한을 넘으면 다시 만들지만, 붙잡은 동안(hold)은 다시 만들지 않는다', () => {
    const data = createRenderData(noShadow(bench));
    const index = createSpatialIndex(data);
    index.tables.refresh();
    const builds = index.tables.builds;
    index.tables.hold(true);
    for (let i = 0; i <= REBUILD_PENDING_THRESHOLD; i++) {
      const r = data.tables.rect(i);
      data.moveTable(i, r.x + 3, r.y + 3);
    }
    index.tables.refresh();
    expect(index.tables.builds).toBe(builds);
    expect(index.tables.pendingCount).toBe(REBUILD_PENDING_THRESHOLD + 1);
    const b = data.bounds();
    if (!b) throw new Error('no bounds');
    const view = { minX: b.x, minY: b.y, maxX: b.x + 3_000, maxY: b.y + 3_000 };
    expect(index.visibleTables(view)).toEqual(bruteVisible(data, view));
    // 놓으면(드래그 끝) 다시 만든다
    index.tables.hold(false);
    expect(index.tables.builds).toBe(builds + 1);
    expect(index.tables.pendingCount).toBe(0);
    expect(index.visibleTables(view)).toEqual(bruteVisible(data, view));
  });

  it('붙잡지 않은 상태에서 상한을 넘으면 다음 질의 때 다시 만든다', () => {
    const data = createRenderData(noShadow(bench));
    const index = createSpatialIndex(data);
    index.tables.refresh();
    const builds = index.tables.builds;
    for (let i = 0; i <= REBUILD_PENDING_THRESHOLD; i++) {
      const r = data.tables.rect(i);
      data.moveTable(i, r.x + 3, r.y + 3);
    }
    index.tables.refresh();
    expect(index.tables.builds).toBe(builds + 1);
    expect(index.tables.indexedCount).toBe(bench.tables.length);
  });

  it('지운 테이블은 빠지고, 더한 테이블은 다시 만들기 전에도 찾는다', () => {
    const data = createRenderData(noShadow(smallSchema));
    const index = createSpatialIndex(data);
    index.tables.refresh();
    const member = data.tables.indexOf('member');
    data.removeTable('member');
    const all = { minX: -1e6, minY: -1e6, maxX: 1e6, maxY: 1e6 };
    expect(index.visibleTables(all)).not.toContain(member);
    data.syncTable({
      id: 'added',
      physicalName: 'added',
      position: { x: 5_000, y: 5_000 },
      columns: [],
    });
    const added = data.tables.indexOf('added');
    expect(index.visibleTables(all)).toContain(added);
    expect(index.visibleTables(all)).toEqual(bruteVisible(data, all));
  });

  it('렌더링 데이터를 지우면 인덱스도 비고, 다시 채우면 다시 만든다', () => {
    const data = createRenderData(noShadow(smallSchema));
    const index = createSpatialIndex(data);
    index.tables.refresh();
    data.clear();
    const all = { minX: -1e6, minY: -1e6, maxX: 1e6, maxY: 1e6 };
    expect(index.visibleTables(all)).toEqual([]);
    expect(index.tables.indexedCount).toBe(0);
    expect(index.visibleEdges(all, false, 1)).toEqual([]);
    expect(index.visibleEdges(all, true, 1)).toEqual([]);
  });

  it('묶음의 hold는 테이블·선분·중심선 인덱스를 함께 붙잡고 놓는다', () => {
    const data = createRenderData(noShadow(smallSchema));
    const index = createSpatialIndex(data);
    index.hold(true);
    expect([index.tables.held, index.edges.segments.held, index.edges.lines.held]).toEqual([
      true,
      true,
      true,
    ]);
    index.hold(false);
    expect([index.tables.held, index.edges.segments.held, index.edges.lines.held]).toEqual([
      false,
      false,
      false,
    ]);
  });

  it('멀리 단계 관계선(중심 잇는 선분)도 화면과 겹치는 관계만 고른다', () => {
    const data = createRenderData(noShadow(smallSchema));
    const index = createSpatialIndex(data);
    const all = { minX: -1e6, minY: -1e6, maxX: 1e6, maxY: 1e6 };
    const slots = index.visibleEdges(all, true, 1);
    expect(slots.map((s) => data.edges.idAt(s)).sort()).toEqual(['r1', 'self']);
    expect(index.visibleEdges({ minX: -1e6, minY: -1e6, maxX: -1e5, maxY: -1e5 }, true, 1)).toEqual(
      [],
    );
  });
});

describe('그리기 목록(보이는 칸만 모은 압축 필드)', () => {
  it('원본 칸을 순서대로 모으고, 같은 목록을 다시 맞추면 더러운 구간이 없다', () => {
    const x = createF32Field(1, 4);
    const k = createU32Field(1, 4);
    x.array.set([10, 11, 12, 13]);
    k.array.set([1, 2, 3, 4]);
    const list = createDrawList([x, k]);
    list.sync([1, 3], 2);
    expect(list.count).toBe(2);
    expect([...(list.fields[0]?.array ?? [])].slice(0, 2)).toEqual([11, 13]);
    expect([...(list.fields[1]?.array ?? [])].slice(0, 2)).toEqual([2, 4]);
    expect([...list.indices()]).toEqual([1, 3]);
    for (const f of list.fields) f.markClean();
    list.sync([1, 3], 2);
    expect(list.fields.every((f) => f.dirty.empty && !f.reallocated)).toBe(true);
  });

  it('원본 값이 바뀐 자리만 그 필드에서 더러워진다', () => {
    const x = createF32Field(1, 4);
    const y = createF32Field(1, 4);
    x.array.set([0, 1, 2, 3]);
    y.array.set([0, 1, 2, 3]);
    const list = createDrawList([x, y]);
    list.sync([0, 1, 2, 3], 4);
    for (const f of list.fields) f.markClean();
    x.array[2] = 99;
    list.sync([0, 1, 2, 3], 4);
    expect([...(list.fields[0]?.dirty.ranges() ?? [])]).toEqual([[2, 3]]);
    expect(list.fields[1]?.dirty.empty).toBe(true);
  });

  it('여러 값 필드(성분 2)도 칸 단위로 모은다', () => {
    const f = createF32Field(2, 3);
    f.array.set([1, 2, 3, 4, 5, 6]);
    const list = createDrawList([f]);
    list.sync([2, 0], 2);
    expect([...(list.fields[0]?.array ?? [])].slice(0, 4)).toEqual([5, 6, 1, 2]);
  });

  it('여러 값 필드도 값이 바뀐 자리만 칸 단위 구간으로 더러워진다(성분 1 필드와 같은 규칙)', () => {
    const wide = createF32Field(2, 4);
    const narrow = createF32Field(1, 4);
    wide.array.set([1, 1, 2, 2, 3, 3, 4, 4]);
    narrow.array.set([1, 2, 3, 4]);
    const list = createDrawList([wide, narrow]);
    list.sync([0, 1, 2, 3], 4);
    for (const f of list.fields) f.markClean();
    // 칸 1·3만 바꾼다: 같음/다름이 번갈아 나와 구간 둘
    wide.array[3] = 9;
    wide.array[6] = 9;
    narrow.array[1] = 9;
    narrow.array[3] = 9;
    list.sync([0, 1, 2, 3], 4);
    expect(list.fields[0]?.dirty.ranges()).toEqual([
      [1, 2],
      [3, 4],
    ]);
    expect(list.fields[1]?.dirty.ranges()).toEqual(list.fields[0]?.dirty.ranges());
  });
});

function setup(schema: Schema) {
  const recorder = createGLRecorder();
  const gl = instrumentGL(createFakeGL(), recorder);
  const data = createRenderData(noShadow(schema));
  const glyphs = createTestGlyphs(recorder);
  const index = createSpatialIndex(data);
  const renderer = createRenderer(gl, { data, glyphs, recorder, index });
  return { recorder, data, renderer, index };
}

describe('화면 밖 생략으로 그리기', () => {
  it('상자 인스턴스는 보이는 테이블뿐이고, 기록된 그려진 테이블 목록이 전수 검사와 같다', () => {
    const { data, renderer } = setup(bench);
    const first = data.tables.rect(0);
    const viewport = { x: first.x - 40, y: first.y - 40, zoom: 1 };
    const frame = renderer.frame({ viewport, cssWidth: 1280, cssHeight: 800, pixelRatio: 1 });
    const expected = bruteVisible(data, viewRectOf(viewport, 1280, 800));
    expect(expected.length).toBeGreaterThan(0);
    expect(expected.length).toBeLessThan(bench.tables.length);
    expect(frame?.instancesByPipeline['table-box']).toBe(expected.length);
    expect(frame?.drawnTableIds).toEqual(expected.map((i) => data.tables.idAt(i)));
    const rows = expected.map((i) => data.rows.rangeOf(i)?.length ?? 0);
    expect(frame?.drawnRowCounts).toEqual(rows);
    expect(frame?.instancesByPipeline.row).toBe(rows.reduce((a, b) => a + b, 0));
  });

  it('관계선은 화면과 겹치는 관계만 그린다(관계 칸 × 5)', () => {
    const { data, renderer } = setup(benchSchemaWithPositions(5_000));
    const first = data.tables.rect(0);
    const viewport = { x: first.x - 40, y: first.y - 40, zoom: 1 };
    const frame = renderer.frame({ viewport, cssWidth: 1280, cssHeight: 800, pixelRatio: 1 });
    const edges = frame?.instancesByPipeline.edge ?? 0;
    expect(edges % 5).toBe(0);
    expect(edges).toBeGreaterThan(0);
    expect(edges).toBeLessThan(data.edges.slots * 5);
  });

  it('보이는 관계선이 0개여도 단계가 정한 관계선 파이프라인은 호출한다(인스턴스 0)', () => {
    const { data, renderer } = setup(bench);
    // 모든 테이블 경계 상자 왼쪽 위 바깥의 빈 화면. 배치 결과(방향·위치)에 기대지 않는다(SPEC-LAYOUT-001 L6에서 바꿈)
    const b = data.bounds();
    if (!b) throw new Error('no bounds');
    const viewport = { x: b.x - 5_000, y: b.y - 5_000, zoom: 1 };
    const frame = renderer.frame({ viewport, cssWidth: 1280, cssHeight: 800, pixelRatio: 1 });
    expect(frame?.drawCallsByPipeline.edge).toBe(1);
    expect(frame?.instancesByPipeline.edge).toBe(0);
  });

  it('같은 화면을 다시 그리면 업로드가 0이고, 화면 밖 테이블을 옮기면 상자 업로드가 없다', () => {
    const { data, renderer } = setup(bench);
    const first = data.tables.rect(0);
    const input = {
      viewport: { x: first.x - 40, y: first.y - 40, zoom: 1 },
      cssWidth: 1280,
      cssHeight: 800,
      pixelRatio: 1,
    };
    renderer.frame(input);
    expect(renderer.frame(input)?.uploadBytes).toBe(0);
    const view = viewRectOf(input.viewport, 1280, 800);
    const hidden = bruteVisible(data, { minX: -1e9, minY: -1e9, maxX: 1e9, maxY: 1e9 }).find(
      (i) =>
        !bruteVisible(data, view).includes(i) &&
        data.relationshipsOfTable(data.tables.idAt(i) ?? '').length === 0,
    );
    if (hidden === undefined) throw new Error('no off-screen table without relationships');
    const r = data.tables.rect(hidden);
    data.moveTable(hidden, r.x + 1, r.y + 1);
    const frame = renderer.frame(input);
    const boxUploads = (frame?.calls ?? []).filter(
      (c) => c.kind === 'upload' && c.pipeline === 'table-box',
    );
    expect(boxUploads).toEqual([]);
  });

  it('보이는 테이블을 옮기면 그 테이블 x·y만 bufferSubData로 올린다', () => {
    const { data, renderer, recorder } = setup(smallSchema);
    const input = {
      viewport: { x: -50, y: -50, zoom: 1 },
      cssWidth: 1280,
      cssHeight: 800,
      pixelRatio: 1,
    };
    renderer.frame(input);
    recorder.setPipeline(null);
    data.moveTable(data.tables.indexOf('orders'), 420, 110);
    const frame = renderer.frame(input);
    const box = (frame?.calls ?? []).filter(
      (c) => c.kind === 'upload' && c.pipeline === 'table-box',
    );
    expect(box.map((c) => [c.name, c.bytes])).toEqual([
      ['bufferSubData', 4],
      ['bufferSubData', 4],
    ]);
  });
});

/** 그림자 없이 그리기(이 시험은 그림자 단계를 세지 않는다. 그림자는 기본으로 켜져 있다) */
function noShadow(schema: Schema): Schema {
  return { ...schema, view: Object.assign({}, schema.view, { tableShadow: false }) };
}
