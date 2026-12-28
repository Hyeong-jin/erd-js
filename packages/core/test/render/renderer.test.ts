import { describe, expect, it } from 'vitest';
import type { Schema } from '../../src/model/index.js';
import { createGLRecorder, instrumentGL } from '../../src/render/instrumentation.js';
import { createRenderData } from '../../src/render/render-data/index.js';
import { PIPELINE_ORDER, createRenderer } from '../../src/render/renderer.js';
import { createFakeGL, GL } from '../support/fake-gl.js';
import { smallSchema } from '../support/render-schema.js';
import { createTestGlyphs } from '../support/glyph-system.js';

// T-014 본 파이프라인과 그리기 순서 (design.md §3.1). 렌더링 데이터 필드 버퍼를 VAO로 묶어 종류별 인스턴싱으로 그린다.

const grouped: Schema = {
  ...smallSchema,
  tables: smallSchema.tables.map((t) => (t.id === 'nopos' ? t : { ...t, groupId: 'g' })),
  groups: [{ id: 'g', name: '그룹' }],
};

function setup(schema: Schema) {
  const recorder = createGLRecorder();
  const fake = createFakeGL();
  const gl = instrumentGL(fake, recorder);
  const data = createRenderData(noShadow(schema));
  const glyphs = createTestGlyphs(recorder);
  const renderer = createRenderer(gl, { data, glyphs, recorder });
  const near = {
    viewport: { x: -50, y: -50, zoom: 1 },
    cssWidth: 1280,
    cssHeight: 800,
    pixelRatio: 1,
  };
  return { recorder, fake, data, renderer, near };
}

describe('본 렌더러 파이프라인과 그리기 순서', () => {
  it('파이프라인 순서는 design.md §3.1의 선 층 → 표 층 → 위 층이다(M9)', () => {
    expect(PIPELINE_ORDER).toEqual([
      // SPEC-CANVAS-001 design.md §6.2: 뒤 층 캔버스 물건이 선 층 첫머리다
      'canvas-object',
      'group-box',
      'edge',
      'marker',
      'table-box',
      'row',
      'symbol',
      'glyph',
      'overlay',
      'overview',
    ]);
  });

  it('그리기 호출은 그룹 상자 → 관계선 → 테이블 상자 → 행 → 기호 → 글리프 순서로 나온다(M9 선 층 먼저)', () => {
    const { renderer, near } = setup(grouped);
    const frame = renderer.frame(near);
    const order = (frame?.calls ?? [])
      .filter((c) => c.kind === 'draw')
      .map((c) => c.pipeline as string);
    expect(order).toEqual(['group-box', 'edge', 'marker', 'table-box', 'row', 'symbol', 'glyph']);
    const ranks = order.map((name) =>
      PIPELINE_ORDER.indexOf(name as (typeof PIPELINE_ORDER)[number]),
    );
    expect([...ranks].sort((a, b) => a - b)).toEqual(ranks);
  });

  it('그룹이 없으면 그룹 상자 파이프라인을 부르지 않는다', () => {
    const { renderer, near } = setup(smallSchema);
    const frame = renderer.frame(near);
    expect(frame?.drawCallsByPipeline['group-box']).toBeUndefined();
  });

  it('인스턴스 수는 칸 수다: 상자 = 테이블 칸, 행 = 행 칸, 관계선 = 관계 칸 × 5', () => {
    const { renderer, near, data } = setup(smallSchema);
    const frame = renderer.frame(near);
    expect(frame?.instancesByPipeline['table-box']).toBe(data.tables.count);
    expect(frame?.instancesByPipeline.row).toBe(data.rows.count);
    expect(frame?.instancesByPipeline.edge).toBe(data.edges.slots * 5);
  });

  it('필드 버퍼는 정수 필드에 vertexAttribIPointer, 실수 필드에 vertexAttribPointer를 쓰고 인스턴스 나눔수 1', () => {
    const { fake } = setup(smallSchema);
    const ints = fake.calls('vertexAttribIPointer');
    const floats = fake.calls('vertexAttribPointer');
    expect(ints.length).toBeGreaterThan(0);
    expect(ints.every((c) => c.args[2] === GL.UNSIGNED_INT)).toBe(true);
    expect(floats.every((c) => c.args[2] === GL.FLOAT)).toBe(true);
    expect(fake.calls('vertexAttribDivisor').every((c) => c.args[1] === 1)).toBe(true);
  });

  it('바뀐 칸만 올린다: 위치를 옮긴 테이블 하나는 bufferSubData로, 업로드는 첫 그리기 전에', () => {
    const { renderer, near, data, recorder } = setup(smallSchema);
    renderer.frame(near);
    data.moveTable(data.tables.indexOf('orders'), 420, 100);
    const frame = renderer.frame(near);
    const uploads = (frame?.calls ?? []).filter((c) => c.kind === 'upload');
    expect(uploads.length).toBeGreaterThan(0);
    expect(uploads.every((c) => c.name === 'bufferSubData')).toBe(true);
    expect(frame?.uploadsAfterFirstDraw).toBe(0);
    expect(recorder.frames).toHaveLength(2);
  });

  it('화면이 바뀐 프레임은 글리프를 그대로 두고 대기를 켜며, 화면이 멈춘 다음 프레임에 다시 만든다(M4 T-030)', () => {
    const { renderer, near, data } = setup(smallSchema);
    renderer.frame(near);
    const key = data.glyphs.key;
    renderer.frame(near);
    expect(data.glyphs.key).toBe(key);
    expect(renderer.glyphPending).toBe(false);
    const moved = { ...near, viewport: { x: -60, y: -50, zoom: 1 } };
    const first = renderer.frame(moved);
    expect(data.glyphs.key).toBe(key);
    expect(renderer.glyphPending).toBe(true);
    expect(first?.glyphPending).toBe(true);
    renderer.frame(moved);
    expect(data.glyphs.key).not.toBe(key);
    expect(renderer.glyphPending).toBe(false);
  });

  it('글리프는 아틀라스 페이지 수와 무관하게 한 번에 그린다: 페이지 텍스처 4장을 샘플러 4개로 묶는다', () => {
    const recorder = createGLRecorder();
    const fake = createFakeGL();
    const gl = instrumentGL(fake, recorder);
    const data = createRenderData(noShadow(smallSchema));
    // 64² 페이지에 20×30 글리프 → 페이지당 6자: smallSchema 글자는 페이지 4장에 걸친다
    const glyphs = createTestGlyphs(recorder, { pageSize: 64 });
    const renderer = createRenderer(gl, { data, glyphs, recorder });
    const frame = renderer.frame({
      viewport: { x: -50, y: -50, zoom: 1 },
      cssWidth: 1280,
      cssHeight: 800,
      pixelRatio: 1,
    });
    expect(glyphs.atlas.pageCount).toBe(4);
    expect(frame?.drawCallsByPipeline.glyph).toBe(1);
    const samplers = fake
      .calls('getUniformLocation')
      .map((c) => (c.args[1] as string) ?? '')
      .filter((n) => n.startsWith('u_page'));
    expect(samplers).toEqual(['u_page0', 'u_page1', 'u_page2', 'u_page3', 'u_pageSize']);
    // 새 페이지 텍스처는 그 프레임 업로드 단계에서 만든다(첫 그리기 전)
    const glyphUploads = (frame?.calls ?? []).filter(
      (c) => c.pipeline === 'glyph' && c.kind === 'upload',
    );
    expect(glyphUploads.filter((c) => c.name === 'texImage2D')).toHaveLength(3);
    expect(frame?.uploadsAfterFirstDraw).toBe(0);
  });

  it('예산 때문에 못 만든 글자가 남으면 glyphPending을 켜고, 다 만들면 끈다', () => {
    const recorder = createGLRecorder();
    const gl = instrumentGL(createFakeGL(), recorder);
    const data = createRenderData(noShadow(smallSchema));
    const glyphs = createTestGlyphs(recorder, { costMs: 1 });
    const renderer = createRenderer(gl, { data, glyphs, recorder });
    const input = {
      viewport: { x: -50, y: -50, zoom: 1 },
      cssWidth: 1280,
      cssHeight: 800,
      pixelRatio: 1,
    };
    renderer.frame(input);
    expect(renderer.glyphPending).toBe(true);
    let frames = 1;
    while (renderer.glyphPending && frames < 50) {
      renderer.frame(input);
      frames++;
    }
    expect(renderer.glyphPending).toBe(false);
    expect(recorder.frames.every((f) => f.glyphGenMs <= 4)).toBe(true);
  });

  it('멀리 단계에서는 행을 그리지 않고 글리프는 테이블 이름만 그린다', () => {
    const { renderer, near } = setup(smallSchema);
    const frame = renderer.frame({ ...near, viewport: { x: 0, y: 0, zoom: 0.1 } });
    expect(frame?.drawCallsByPipeline).toEqual({ 'table-box': 1, edge: 1, glyph: 1 });
  });

  it('계측 없이도 그린다', () => {
    const fake = createFakeGL();
    const data = createRenderData(noShadow(smallSchema));
    const glyphs = createTestGlyphs();
    const renderer = createRenderer(fake, { data, glyphs });
    expect(
      renderer.frame({
        viewport: { x: 0, y: 0, zoom: 1 },
        cssWidth: 100,
        cssHeight: 100,
        pixelRatio: 2,
      }),
    ).toBeUndefined();
    expect(fake.calls('drawArraysInstanced').length).toBeGreaterThan(0);
  });
});

/** 그림자 없이 그리기(이 시험은 그림자 단계를 세지 않는다. 그림자는 기본으로 켜져 있다) */
function noShadow(schema: Schema): Schema {
  return { ...schema, view: Object.assign({}, schema.view, { tableShadow: false }) };
}
