import { describe, expect, it } from 'vitest';
import {
  createGLRecorder,
  instrumentGL,
  type FrameRecord,
} from '../../src/render/instrumentation.js';
import { VERTEX_PRELUDE } from '../../src/render/gl-program.js';
import { createRenderData } from '../../src/render/render-data/index.js';
import {
  MARKER_EMPTY,
  MARKER_STRIDE,
  createMarkerData,
} from '../../src/render/render-data/markers.js';
import { EDGE_WIDTH_MAX, createRenderer, edgeWidthAt } from '../../src/render/renderer.js';
import { createFakeGL, type FakeGL } from '../support/fake-gl.js';
import { createTestGlyphs } from '../support/glyph-system.js';
import { layeringSchema } from '../support/layering-schema.js';

// T-092 끝 기호 선 파이프라인 (design.md §3.1 표의 3, §3.4 "끝 기호 그리기", D-25, REQ-ENG-008·REQ-ENG-001).
// 선 층에서 관계선 바로 다음에 그린다(깊이 시험·쓰기 끔). 해석적 도형 네 가지(선분·고리·원판·빈 마름모), 획 굵기 = 관계선 굵기
// (굵기 ÷ 배율 식이 관계선 셰이더와 같음), 고리·빈 마름모 안은 캔버스 색 채움, 가장자리 안티에일리어싱(저사양 옵션에서 끔).

function setup(options: { lowEnd?: boolean } = {}) {
  const recorder = createGLRecorder();
  const fake = createFakeGL({ parameters: { [0x0d56]: 24 } });
  const gl = instrumentGL(fake, recorder);
  const data = createRenderData(layeringSchema());
  const renderer = createRenderer(gl, {
    data,
    glyphs: createTestGlyphs(recorder),
    recorder,
    ...options,
  });
  const frame = (zoom: number): FrameRecord =>
    renderer.frame({
      viewport: { x: -320, y: -60, zoom },
      cssWidth: 1280,
      cssHeight: 800,
      pixelRatio: 1,
    }) as FrameRecord;
  return { fake, data, frame };
}

/** 끝 기호 선 프로그램의 셰이더 원본(정점, 조각) */
function markerSources(fake: FakeGL): { vs: string; fs: string; edge: string } {
  const sources = fake.calls('shaderSource').map((c) => c.args[1] as string);
  const vs = sources.find((s) => s.includes('a_shape'));
  const vsIndex = sources.indexOf(vs as string);
  const edge = sources.find((s) => s.includes('a_along'));
  if (!vs || !edge) throw new Error('no marker or edge shader');
  return { vs, fs: sources[vsIndex + 1] as string, edge };
}

/** 이름이 같은 유니폼에 마지막으로 넣은 값(가짜 GL의 유니폼 위치는 { name }) */
function lastUniform(fake: FakeGL, from: number, method: string, name: string): unknown[] {
  const calls = fake.log
    .slice(from)
    .filter((c) => c.name === method && (c.args[0] as { name?: string } | null)?.name === name);
  return [...(calls.at(-1)?.args ?? [])].slice(1);
}

describe('끝 기호 선 렌더링 데이터(인스턴스 값 8개: 도형 4, 종류 1, 색 3)', () => {
  it('부품 하나는 값 8개이고, 빈 칸은 종류 0(넓이 0)이며 기록에 들지 않는다', () => {
    const m = createMarkerData();
    expect(MARKER_STRIDE).toBe(8);
    m.begin();
    m.push({
      relationshipId: 'r',
      role: 'child',
      part: 'bar',
      shape: line(1, 2, 1, 16),
      color: [0.1, 0.2, 0.3],
    });
    m.pushEmpty();
    m.finish('k');
    expect(m.count).toBe(2);
    expect([...m.field.array.slice(0, 8)].map((v) => Math.round(v * 10) / 10)).toEqual([
      1, 2, 1, 16, 1, 0.1, 0.2, 0.3,
    ]);
    expect(m.field.array[MARKER_STRIDE + 4]).toBe(MARKER_EMPTY);
    expect(m.parts()).toHaveLength(1);
  });

  it('다시 만들 때 직전 내용과 같은 자리는 올리지 않는다(바뀐 자리만 더러운 구간)', () => {
    const m = createMarkerData();
    const fill = (y: number) => {
      m.begin();
      for (let k = 0; k < 12; k++)
        m.push({
          relationshipId: 'r',
          role: 'child',
          part: 'bar',
          shape: line(k, y, k, 14),
          color: [0, 0, 0],
        });
      m.finish(`k${y}`);
    };
    fill(0);
    m.field.markClean();
    fill(0);
    expect(m.field.dirty.ranges()).toEqual([]);
    m.begin();
    for (let k = 0; k < 12; k++)
      m.push({
        relationshipId: 'r',
        role: 'child',
        part: 'bar',
        shape: line(k, k === 5 ? 1 : 0, k, 14),
        color: [0, 0, 0],
      });
    m.finish('k2');
    expect(m.field.dirty.ranges()).toEqual([[5, 6]]);
  });

  it('고리·원판은 (중심, 반지름, 반지름), 빈 마름모는 (중심, 반폭, 반높이)로 올린다', () => {
    const m = createMarkerData();
    m.begin();
    m.push({
      relationshipId: 'r',
      role: 'child',
      part: 'ring',
      shape: { type: 'ring', cx: 5, cy: 6, r: 4.5 },
      color: [0, 0, 0],
    });
    m.push({
      relationshipId: 'r',
      role: 'parent',
      part: 'diamond',
      shape: {
        type: 'diamond',
        points: [
          [0, 0],
          [7, -4.5],
          [14, 0],
          [7, 4.5],
        ],
      },
      color: [0, 0, 0],
    });
    m.finish('k');
    const a = [...m.field.array.slice(0, 16)];
    expect(a.slice(0, 5)).toEqual([5, 6, 4.5, 4.5, 2]);
    expect(a.slice(8, 13)).toEqual([7, 0, 7, 4.5, 4]);
  });
});

describe('끝 기호 선 파이프라인(그리기 순서·깊이·굵기)', () => {
  it('가까이·중간 단계: 관계선 바로 다음에 끝 기호 선을 1회 그린다(선 층, 깊이 시험 끔)', () => {
    const { fake, frame } = setup();
    for (const zoom of [1, 0.5]) {
      const from = fake.log.length;
      const record = frame(zoom);
      const draws = record.calls.filter((c) => c.kind === 'draw').map((c) => c.pipeline);
      expect(draws.indexOf('marker'), `zoom ${zoom}`).toBe(draws.indexOf('edge') + 1);
      expect(record.drawCallsByPipeline.marker).toBe(1);
      // 끝 기호 선을 그리는 순간 깊이 시험은 꺼져 있다(표 층 앞): 그 그리기 호출이 이 프레임의 첫 깊이 시험 켬보다 앞이다
      const log = fake.log.slice(from);
      const markerDraw = log.filter((c) => c.name.startsWith('drawArrays'))[
        draws.indexOf('marker')
      ];
      const enableDepth = log.findIndex(
        (c) => c.name === 'enable' && c.args[0] === fake.DEPTH_TEST,
      );
      expect(log.indexOf(markerDraw as (typeof log)[number])).toBeLessThan(enableDepth);
    }
  });

  it('멀리 단계에서는 끝 기호 선을 그리지 않는다', () => {
    const { frame } = setup();
    expect(frame(0.2).drawCallsByPipeline.marker).toBeUndefined();
  });

  it('획 굵기 유니폼은 관계선과 같은 값이고 계측 기록에 남는다: 배율 2면 2 CSS px', () => {
    const { fake, frame } = setup();
    const from = fake.log.length;
    const record = frame(2);
    expect(record.strokeWidths.marker).toBe(record.strokeWidths.edge);
    expect(record.strokeWidths.marker).toBe(2);
    expect(lastUniform(fake, from, 'uniform1f', 'u_width')).toEqual([2]);
  });

  it('획 굵기는 배율을 따르되 1 CSS px 아래로 내려가지 않고 EDGE_WIDTH_MAX(3)에서 멈춘다', () => {
    expect([0.3, 1, 1.5, 3, 8].map(edgeWidthAt)).toEqual([1, 1, 1.5, 3, EDGE_WIDTH_MAX]);
    expect(EDGE_WIDTH_MAX).toBe(3);
  });

  it('정점 셰이더의 화면 굵기 → 월드 굵기 식(굵기 ÷ 배율)이 관계선 셰이더와 같고, 깊이를 쓰지 않는다', () => {
    const { fake } = setup();
    const { vs, edge } = markerSources(fake);
    // 선 규칙(SPEC-VIEW-001 §5.1): 둘 다 장치 px 정수 굵기(deviceWidth)를 반으로 나눠 배율 × 비율로 나눈 값이 월드 반굵기
    expect(edge).toContain('float base = deviceWidth(u_width, r);');
    expect(edge).toContain('float half_w = 0.5 * w / (u_view.z * r);');
    expect(vs).toContain('float base = deviceWidth(u_width, u_view.w);');
    expect(vs).toContain('float s = u_view.z * u_view.w;');
    expect(vs).toContain(': base) / s;');
    // 표 층 깊이 함수(공용 머리말)를 부르지 않는다 — 선 층은 깊이를 쓰지 않음
    expect(vs.slice(VERTEX_PRELUDE.length)).not.toContain('tableClip(');
  });

  it('고리·빈 마름모 안은 칠하지 않고(채움 유니폼 없음), 그 안을 지나는 관계선은 관계선 셰이더가 비운다', () => {
    const { fake, frame } = setup();
    const from = fake.log.length;
    frame(1);
    expect(lastUniform(fake, from, 'uniform3f', 'u_fill')).toEqual([]);
    const { fs } = markerSources(fake);
    expect(fs).not.toContain('u_fill');
    // 관계선 조각 셰이더(정점 셰이더 다음 원본)
    const sources = fake.calls('shaderSource').map((c) => c.args[1] as string);
    const edge = sources[sources.findIndex((x) => x.includes('a_along')) + 1] as string;
    // 부모 끝 고리(32): 끝 기호 끝(실선 − 4)에서 지름 9만큼, 부모 끝 빈 마름모(64): 옆면부터, 자식 끝 고리(128)
    expect(edge).toContain('(v_style & 32u) != 0u && v_s > he - 9.0 && v_s < he) discard');
    expect(edge).toContain('(v_style & 64u) != 0u && v_s < he) discard');
    expect(edge).toContain('(v_style & 128u) != 0u && v_s > te && v_s < te + 9.0) discard');
    expect(edge).toContain('float he = v_solid.x - 4.0;');
    // 계보 강조(2)이고 선택(8)이 아니면 관계선 1.5배, 끝 기호도 lit(32)면 1.5배·bold(8)면 2배
    const edgeVs = sources.find((x) => x.includes('a_along')) as string;
    expect(edgeVs).toContain(
      'float m = (a_style & 8u) != 0u ? 2.0 : (a_style & 2u) != 0u ? 1.50 : 1.0;',
    );
    const { vs } = markerSources(fake);
    expect(vs).toContain('float mul = (code & 8) != 0 ? 2.0 : (code & 32) != 0 ? 1.50 : 1.0;');
  });

  it('가장자리 안티에일리어싱은 기본 켬, 저사양 옵션에서 끔', () => {
    const on = setup();
    let from = on.fake.log.length;
    on.frame(1);
    const soft = lastUniform(on.fake, from, 'uniform1f', 'u_sharp')[0] as number;
    const off = setup({ lowEnd: true });
    from = off.fake.log.length;
    off.frame(1);
    const hard = lastUniform(off.fake, from, 'uniform1f', 'u_sharp')[0] as number;
    expect(soft).toBe(1);
    expect(hard).toBeGreaterThan(100);
  });
});

function line(x0: number, y0: number, x1: number, y1: number) {
  return { type: 'line', x0, y0, x1, y1 } as const;
}
