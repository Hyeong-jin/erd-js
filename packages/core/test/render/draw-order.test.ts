import { describe, expect, it } from 'vitest';
import type { Schema } from '../../src/model/types.js';
import { WEBGL2_CONTEXT_ATTRIBUTES } from '../../src/render/context.js';
import { VERTEX_PRELUDE } from '../../src/render/gl-program.js';
import {
  createGLRecorder,
  instrumentGL,
  type FrameRecord,
} from '../../src/render/instrumentation.js';
import { createRenderData } from '../../src/render/render-data/index.js';
import { SYMBOL_STRIDE } from '../../src/render/render-data/symbols.js';
import { createRenderer } from '../../src/render/renderer.js';
import { createFakeGL, type FakeGL } from '../support/fake-gl.js';
import { createTestGlyphs } from '../support/glyph-system.js';
import { LAYER, layeringSchema } from '../support/layering-schema.js';

// T-086(RED)·T-088·T-089 그리기 순서와 파이프라인별 깊이 (design.md §3.1 표·"깊이 규칙"·"깊이의 비트 일치", D-24).
// 선 층(그룹 상자·관계선) 깊이 끔 → 표 층(상자 LEQUAL·씀, 행·표 층 기호·글리프 LEQUAL·쓰지 않음) → 그림자 단계(표 층 끝,
// LESS·쓰지 않음·혼합) → 위 층 깊이 끔. 끝 기호·갈림점은 선 층 끝 기호 선(T-092·T-093)이다.

const withShadow = (schema: Schema, on: boolean): Schema => ({
  ...schema,
  view: { names: 'logical', notation: 'ie', tableShadow: on },
});

interface DrawState {
  readonly pipeline: string | null;
  readonly depthTest: boolean;
  readonly depthFunc: unknown;
  readonly depthMask: unknown;
  readonly blend: boolean;
}

function setup(schema: Schema) {
  const recorder = createGLRecorder();
  const fake = createFakeGL({ parameters: { [0x0d56]: 24 } }); // DEPTH_BITS
  const gl = instrumentGL(fake, recorder);
  const data = createRenderData(schema);
  const renderer = createRenderer(gl, { data, glyphs: createTestGlyphs(recorder), recorder });
  const frame = (zoom = 1): { record: FrameRecord; draws: DrawState[] } => {
    const from = fake.log.length;
    const record = renderer.frame({
      viewport: { x: -320, y: -60, zoom },
      cssWidth: 1280,
      cssHeight: 800,
      pixelRatio: 1,
    }) as FrameRecord;
    return { record, draws: drawStates(fake, from, record) };
  };
  return { fake, gl, data, frame, recorder };
}

/** 그리기 호출마다 그 순간의 깊이·혼합 상태(가짜 GL 기록을 처음부터 따라가며 계산) */
function drawStates(fake: FakeGL, from: number, record: FrameRecord): DrawState[] {
  let depthTest = false;
  let blend = false;
  let depthFunc: unknown = fake.LESS;
  let depthMask: unknown = true;
  const pipelines = record.calls.filter((c) => c.kind === 'draw').map((c) => c.pipeline);
  const out: DrawState[] = [];
  for (let k = 0; k < fake.log.length; k++) {
    const c = fake.log[k] as { name: string; args: readonly unknown[] };
    if (c.name === 'enable' || c.name === 'disable') {
      const on = c.name === 'enable';
      if (c.args[0] === fake.DEPTH_TEST) depthTest = on;
      if (c.args[0] === fake.BLEND) blend = on;
    } else if (c.name === 'depthFunc') depthFunc = c.args[0];
    else if (c.name === 'depthMask') depthMask = c.args[0];
    else if (k >= from && c.name.startsWith('drawArrays')) {
      out.push({ pipeline: pipelines[out.length] ?? null, depthTest, depthFunc, depthMask, blend });
    }
  }
  return out;
}

describe('깊이 버퍼와 그리기 순서', () => {
  it('컨텍스트를 depth: true로 만든다', () => {
    expect(WEBGL2_CONTEXT_ATTRIBUTES.depth).toBe(true);
  });

  it('가까이 단계: 선 층 → 표 층 → 그림자 단계 순서와 파이프라인별 깊이 상태', () => {
    const { fake, frame } = setup(withShadow(layeringSchema(), true));
    const { draws } = frame(1);
    const names = draws.map((d) => d.pipeline);
    // 선 층(그룹 상자, 관계선, 끝 기호 선)이 모든 표 층보다 먼저, 그림자 단계(두 번째 table-box)는 글리프 뒤
    expect(names).toEqual([
      'group-box',
      'edge',
      'marker',
      'table-box',
      'row',
      'symbol',
      'glyph',
      'table-box',
    ]);
    const [group, edge, marker, box, row, symbol, glyph, shadow] = draws as DrawState[];
    for (const line of [group, edge, marker]) expect(line?.depthTest).toBe(false);
    expect(box).toMatchObject({ depthTest: true, depthFunc: fake.LEQUAL, depthMask: true });
    for (const d of [row, symbol, glyph]) {
      expect(d).toMatchObject({ depthTest: true, depthFunc: fake.LEQUAL, depthMask: false });
    }
    expect(shadow).toMatchObject({
      depthTest: true,
      depthFunc: fake.LESS,
      depthMask: false,
      blend: true,
    });
  });

  it('프레임마다 색과 깊이를 함께 지우고(깊이 쓰기를 켠 채), 깊이 지움 값은 1.0이다', () => {
    const { fake, frame } = setup(layeringSchema());
    const from = fake.log.length;
    frame(1);
    const log = fake.log.slice(from);
    const clear = log.findIndex((c) => c.name === 'clear');
    expect(clear).toBeGreaterThanOrEqual(0);
    expect(((log[clear]?.args[0] as number) & (fake.DEPTH_BUFFER_BIT as number)) !== 0).toBe(true);
    const maskBefore = log
      .slice(0, clear)
      .filter((c) => c.name === 'depthMask')
      .at(-1);
    expect(maskBefore?.args[0]).toBe(true);
    expect(fake.calls('clearDepth').at(-1)?.args[0] ?? 1).toBe(1);
  });

  it('위 층(오버레이)은 깊이 시험을 끈다. 멀리 단계도 선 층 → 표 층 순서다', () => {
    const recorder = createGLRecorder();
    const fake = createFakeGL();
    const gl = instrumentGL(fake, recorder);
    const data = createRenderData(layeringSchema());
    const renderer = createRenderer(gl, {
      data,
      glyphs: createTestGlyphs(recorder),
      recorder,
      overlay: () => [{ x: 0, y: 0, w: 10, h: 10, color: [1, 0, 0, 1] }],
    });
    const from = fake.log.length;
    const record = renderer.frame({
      viewport: { x: -320, y: -60, zoom: 0.2 },
      cssWidth: 1280,
      cssHeight: 800,
      pixelRatio: 1,
    }) as FrameRecord;
    const draws = drawStates(fake, from, record);
    // 멀리 단계도 테이블 이름 글리프를 표 층(깊이 시험 켬)에 그린다
    expect(draws.map((d) => d.pipeline)).toEqual([
      'group-box',
      'edge',
      'table-box',
      'glyph',
      'overlay',
    ]);
    expect(draws[2]?.depthTest).toBe(true);
    expect(draws[3]?.depthTest).toBe(true);
    expect(draws[4]?.depthTest).toBe(false);
  });

  it('깊이 비트를 초기화 때 한 번 읽어 계측 기록에 읽은 값과 쓴 B_eff를 남긴다', () => {
    const recorder = createGLRecorder();
    const fake = createFakeGL({ parameters: { [0x0d56]: 32 } });
    const gl = instrumentGL(fake, recorder);
    createRenderer(gl, {
      data: createRenderData(layeringSchema()),
      glyphs: createTestGlyphs(recorder),
      recorder,
    });
    expect(recorder.depthBits).toEqual({ read: 32, effective: 24 });
  });

  it('관계선 파이프라인의 획 굵기 유니폼 값을 계측 기록에 남긴다(CSS px)', () => {
    const { frame } = setup(layeringSchema());
    expect(frame(1).record.strokeWidths.edge).toBe(1);
  });
});

describe('표 층 인스턴스의 테이블 칸 번호', () => {
  it('표 층 기호(노치·아이콘)는 모두 붙은 테이블 칸이다. 끝 기호·덮개·갈림점은 기호가 아니라 선 층 끝 기호 선이다(M9 T-093)', () => {
    const { data, frame } = setup(layeringSchema());
    frame(1);
    const a = data.symbols.field.array;
    expect(SYMBOL_STRIDE).toBe(12);
    expect(data.symbols.count).toBeGreaterThan(0);
    for (let at = 0; at < data.symbols.count; at++) {
      expect(a[at * SYMBOL_STRIDE + 11]).toBeGreaterThanOrEqual(0);
    }
    for (const r of data.symbols.instances()) expect(['notch', 'key', 'chain']).toContain(r.kind);
    expect(data.markers.parts().length).toBeGreaterThan(0);
  });

  it('상자·행·글리프 인스턴스는 자기 테이블 칸 번호를 담는다', () => {
    const { data, frame } = setup(layeringSchema());
    frame(1);
    const i = data.tables.indexOf(LAYER.L);
    expect(data.tables.slot?.array[i]).toBe(i);
    const range = data.rows.rangeOf(i);
    expect(range).toBeDefined();
    expect(data.rows.slot?.array[(range?.start ?? 0) + 1]).toBe(i);
    const g = data.glyphs.rangeOf(i);
    expect(g).toBeDefined();
    const stride = data.glyphs.field.components;
    expect(data.glyphs.field.array[(g?.[0] ?? 0) * stride + stride - 1]).toBe(i);
  });
});

describe('공용 깊이 함수(정점 셰이더 원본 검사)', () => {
  /** 렌더러를 만들 때 컴파일한 정점 셰이더 원본 */
  function vertexSources(): string[] {
    const fake = createFakeGL();
    createRenderer(fake, {
      data: createRenderData(layeringSchema()),
      glyphs: createTestGlyphs(),
    });
    const out: string[] = [];
    let type: unknown = null;
    for (const c of fake.log) {
      if (c.name === 'createShader') type = c.args[0];
      else if (c.name === 'shaderSource' && type === fake.VERTEX_SHADER)
        out.push(c.args[1] as string);
    }
    return out;
  }

  it('공용 머리말에 invariant gl_Position, highp 순위 샘플러, 공용 깊이 함수가 있다', () => {
    expect(VERTEX_PRELUDE).toContain('invariant gl_Position;');
    expect(VERTEX_PRELUDE).toContain('uniform highp sampler2D u_rank;');
    expect(VERTEX_PRELUDE).toMatch(/vec4 tableClip\(vec2 world, float slot\)/);
    expect(VERTEX_PRELUDE).toContain('texelFetch(u_rank');
  });

  it('모든 정점 셰이더가 머리말을 쓰고, 표 층 네 프로그램은 깊이를 공용 함수로만 낸다', () => {
    const sources = vertexSources();
    const usingPrelude = sources.filter((s) => s.startsWith(VERTEX_PRELUDE));
    const bodies = usingPrelude.map((s) => s.slice(VERTEX_PRELUDE.length));
    const tableLayer = bodies.filter((b) => b.includes('tableClip('));
    // 상자(그림자 단계 포함)·행·표 층 기호·글리프
    expect(tableLayer).toHaveLength(4);
    for (const s of sources) {
      expect(s).not.toMatch(/(?<!highp )sampler2D u_rank/);
      expect(s).not.toContain('gl_FragDepth');
    }
    for (const b of bodies) {
      // 깊이(z)를 다른 식으로 계산하는 곳이 없다. 선 층의 그룹 상자만 예외다: 접힌 상자를 관계선보다 앞에 둔다(renderer.ts가 표 층 전에 깊이를 지운다)
      if (b.includes('v_chevron')) continue;
      expect(b).not.toMatch(/gl_Position\.z|\.z\s*=|depthOfRank|u_depthStep/);
    }
  });
});
