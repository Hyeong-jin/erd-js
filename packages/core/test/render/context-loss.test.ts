import { describe, expect, it } from 'vitest';
import {
  createErd,
  type EditorInternals,
  type InternalCreateErdOptions,
} from '../../src/editor/create-erd.js';
import type { Schema } from '../../src/model/types.js';
import { watchContextLoss } from '../../src/render/context-loss.js';
import {
  createGLRecorder,
  instrumentGL,
  type GLRecorder,
} from '../../src/render/instrumentation.js';
import { createF32Field } from '../../src/render/render-data/field.js';
import { GLYPH_STRIDE } from '../../src/render/render-data/glyphs.js';
import { createFrameScheduler } from '../../src/render/scheduler.js';
import { createFieldBuffer } from '../../src/render/upload.js';
import { createFakeDomHost } from '../support/fake-dom-host.js';
import { createFakeGL } from '../support/fake-gl.js';
import { keyboardSchema } from '../support/keyboard-schema.js';

// M7a T-058 컨텍스트 손실·복원 (design.md §8, REQ-ENG-011, AC-ENG-011).
// 손실 이벤트에서 preventDefault(복원 요청)를 부르고 그리기를 멈춘다. 복원 이벤트에서 셰이더·VAO·버퍼·기호 아틀라스·
// 글리프 아틀라스를 CPU 쪽 데이터에서 다시 만들고 전체를 한 번 올린 뒤 그린다. 호스트는 아무것도 부르지 않는다.
// 누수 확인: GL 계측 래퍼가 센 살아 있는 GPU 리소스(버퍼·텍스처·프로그램·VAO) 수가 손실 전과 같다.

describe('계측 래퍼: 살아 있는 GPU 리소스 수', () => {
  it('만들기는 더하고 지우기는 뺀다(종류별)', () => {
    const gl = createFakeGL();
    const recorder = createGLRecorder();
    instrumentGL(gl, recorder);
    const b1 = gl.createBuffer();
    gl.createBuffer();
    gl.createTexture();
    const p = gl.createProgram();
    gl.createVertexArray();
    expect(recorder.liveResources()).toEqual({
      buffers: 2,
      textures: 1,
      programs: 1,
      vertexArrays: 1,
    });
    gl.deleteBuffer(b1);
    gl.deleteProgram(p);
    // 같은 객체를 두 번 지우거나 null을 지워도 한 번만 빠진다
    gl.deleteBuffer(b1);
    gl.deleteTexture(null);
    expect(recorder.liveResources()).toEqual({
      buffers: 1,
      textures: 1,
      programs: 0,
      vertexArrays: 1,
    });
  });

  it('컨텍스트를 잃으면(캔버스 webglcontextlost) 그 컨텍스트의 리소스는 모두 사라진 것으로 센다', () => {
    const host = createFakeDomHost();
    const canvas = host.container.ownerDocument.createElement('canvas');
    const gl = canvas.getContext('webgl2') as WebGL2RenderingContext;
    const recorder = createGLRecorder();
    instrumentGL(gl, recorder);
    gl.createBuffer();
    gl.createTexture();
    expect(recorder.liveResources().buffers).toBe(1);
    host.loseContext();
    expect(recorder.liveResources()).toEqual({
      buffers: 0,
      textures: 0,
      programs: 0,
      vertexArrays: 0,
    });
  });

  it('reset은 살아 있는 리소스 수를 지우지 않는다(프레임 기록만 지움)', () => {
    const gl = createFakeGL();
    const recorder = createGLRecorder();
    instrumentGL(gl, recorder);
    gl.createBuffer();
    recorder.reset();
    expect(recorder.liveResources().buffers).toBe(1);
  });
});

describe('손실·복원 이벤트 연결', () => {
  it('손실 이벤트에서 기본 동작을 막고(복원 요청) onLost, 복원 이벤트에서 onRestored를 부른다', () => {
    const host = createFakeDomHost();
    const canvas = host.container.ownerDocument.createElement(
      'canvas',
    ) as unknown as HTMLCanvasElement;
    const log: string[] = [];
    const watch = watchContextLoss(canvas, {
      onLost: () => log.push('lost'),
      onRestored: () => log.push('restored'),
    });
    expect(watch.lost).toBe(false);
    const r = host.canvas().send('webglcontextlost');
    expect(r.prevented).toBe(true);
    expect(watch.lost).toBe(true);
    host.canvas().send('webglcontextrestored');
    expect(watch.lost).toBe(false);
    expect(log).toEqual(['lost', 'restored']);
  });

  it('detach 뒤에는 부르지 않고 손실 이벤트의 기본 동작도 막지 않는다(복원 대기를 그만둠)', () => {
    const host = createFakeDomHost();
    const canvas = host.container.ownerDocument.createElement(
      'canvas',
    ) as unknown as HTMLCanvasElement;
    const log: string[] = [];
    const watch = watchContextLoss(canvas, {
      onLost: () => log.push('lost'),
      onRestored: () => log.push('restored'),
    });
    watch.detach();
    watch.detach();
    expect(host.canvas().send('webglcontextlost').prevented).toBe(false);
    host.canvas().send('webglcontextrestored');
    expect(log).toEqual([]);
  });
});

describe('새 GPU 버퍼는 필드 전체를 올린다', () => {
  it('이미 올린(깨끗한) 필드라도 새 버퍼를 만들면 다음 업로드가 bufferData 전체다', () => {
    const field = createF32Field(1, 8);
    const gl = createFakeGL();
    const first = createFieldBuffer(gl, field);
    first.flush();
    expect(field.reallocated).toBe(false);
    // 복원 뒤 새 컨텍스트의 새 버퍼(빈 GPU 메모리)
    const second = createFieldBuffer(gl, field);
    second.flush();
    expect(gl.calls('bufferData')).toHaveLength(2);
    expect(gl.calls('bufferSubData')).toHaveLength(0);
  });
});

describe('그리기 일정: 멈춤과 다시 시작', () => {
  it('멈춘 동안은 비트를 모으기만 하고 프레임을 걸지 않으며, 걸려 있던 프레임은 그리지 않는다', () => {
    const requests: (() => void)[] = [];
    const cancelled: number[] = [];
    const drawn: number[] = [];
    const scheduler = createFrameScheduler({
      request: (cb) => requests.push(cb),
      cancel: (id) => cancelled.push(id),
      frame: (bits) => {
        drawn.push(bits);
        return [];
      },
    });
    scheduler.invalidate('dataDirty');
    expect(requests).toHaveLength(1);
    scheduler.suspend();
    expect(cancelled).toHaveLength(1);
    expect(scheduler.scheduled).toBe(false);
    // 취소가 늦어 이미 걸린 콜백이 불려도 그리지 않는다
    requests.shift()?.();
    scheduler.invalidate('viewDirty');
    expect(requests).toHaveLength(0);
    expect(drawn).toEqual([]);
    scheduler.resume();
    expect(requests).toHaveLength(1);
    requests.shift()?.();
    expect(drawn).toEqual([3]);
  });

  it('다시 시작할 비트가 없으면 프레임을 걸지 않는다', () => {
    const requests: (() => void)[] = [];
    const scheduler = createFrameScheduler({
      request: (cb) => requests.push(cb),
      cancel: () => undefined,
      frame: () => [],
    });
    scheduler.suspend();
    scheduler.resume();
    expect(requests).toHaveLength(0);
  });
});

interface Mounted {
  host: ReturnType<typeof createFakeDomHost>;
  editor: ReturnType<typeof createErd>;
  internals: EditorInternals;
  recorder: GLRecorder;
}

function mount(schema: Schema = keyboardSchema()): Mounted {
  const host = createFakeDomHost();
  const recorder = createGLRecorder();
  let internals: EditorInternals | undefined;
  const editor = createErd(host.container, {
    schema,
    fonts: { webFonts: [] },
    glyphBudgetMs: Number.POSITIVE_INFINITY,
    instrumentation: recorder,
    onInternals: (value) => {
      internals = value;
    },
  } as InternalCreateErdOptions);
  for (let k = 0; k < 3; k++) host.flush();
  return { host, editor, internals: internals as EditorInternals, recorder };
}

/** 프레임이 더 걸리지 않을 때까지 그린다 */
function settle(m: Mounted): void {
  for (let k = 0; k < 20 && m.host.pendingFrames() > 0; k++) m.host.flush();
}

function glyphInstances(m: Mounted): number[] {
  const g = m.internals.renderData.glyphs;
  return [...g.field.array.subarray(0, g.count * GLYPH_STRIDE)];
}

describe('AC-ENG-011 createErd: 손실과 복원', () => {
  it('손실 이벤트의 기본 동작을 막고(defaultPrevented) 손실 중에는 그리지 않는다', () => {
    const m = mount();
    const before = m.recorder.frames.length;
    const r = m.host.loseContext();
    expect(r?.prevented).toBe(true);
    m.editor.setViewport({ x: 5, y: 5, zoom: 0.8 });
    m.editor.setTheme('dark');
    m.host.flush();
    m.host.flush();
    expect(m.recorder.frames.length).toBe(before);
  });

  it('복원하면 호스트 호출 없이 다시 그리고, 모든 버퍼·아틀라스를 그 프레임 첫 그리기 전에 다시 올린다', () => {
    const m = mount();
    m.editor.setViewport({ x: -50, y: -50, zoom: 1 });
    settle(m);
    m.host.loseContext();
    m.recorder.reset();
    expect(m.host.restoreContext()).toBe(true);
    settle(m);
    expect(m.recorder.frames.length).toBeGreaterThan(0);
    const first = m.recorder.frames[0];
    if (!first) throw new Error('no frame');
    expect(first.uploadsAfterFirstDraw).toBe(0);
    const uploads = first.calls.filter((c) => c.kind === 'upload');
    const byPipeline = (name: string, call: string): number =>
      uploads.filter((c) => c.pipeline === name && c.name === call).length;
    // 필드 버퍼는 전체(bufferData), 기호 아틀라스는 다시 한 번, 글리프는 다시 만든 글자를 올린다
    expect(byPipeline('table-box', 'bufferData')).toBeGreaterThan(0);
    expect(byPipeline('row', 'bufferData')).toBeGreaterThan(0);
    expect(byPipeline('edge', 'bufferData')).toBeGreaterThan(0);
    expect(byPipeline('symbol', 'bufferData')).toBe(1);
    expect(byPipeline('symbol', 'texSubImage2D')).toBe(1);
    // 글리프는 표 층 버퍼와 캔버스 뒤 층 글 버퍼(SPEC-CANVAS-001 design.md §6.2) 둘이다
    expect(byPipeline('glyph', 'bufferData')).toBe(2);
    expect(byPipeline('glyph', 'texSubImage2D')).toBeGreaterThan(0);
    expect(first.drawCalls).toBeGreaterThan(0);
  });

  it('5번 손실·복원해도 살아 있는 GPU 리소스 수가 손실 전·첫 복원 뒤와 같다(누수 없음), 선택과 화면 위치 유지', () => {
    const m = mount();
    m.editor.setViewport({ x: -50, y: -50, zoom: 1 });
    m.internals.interaction.select([
      { kind: 'table', id: 'T1' },
      { kind: 'table', id: 'T2' },
      { kind: 'table', id: 'T3' },
    ]);
    // 축소 그림(M6b 파이프라인 8)도 손실 전에 쓰고 있었다
    m.editor.drawOverview({ x: 400, y: 250, width: 200, height: 120 });
    settle(m);
    const preLoss = m.recorder.liveResources();
    const selection = m.editor.getSelection();
    const viewport = m.editor.getViewport();
    const glyphsBefore = glyphInstances(m);
    expect(preLoss.programs).toBeGreaterThan(0);
    const counts: ReturnType<GLRecorder['liveResources']>[] = [];
    for (let k = 0; k < 5; k++) {
      m.host.loseContext();
      expect(m.recorder.liveResources().buffers).toBe(0);
      m.host.restoreContext();
      settle(m);
      counts.push(m.recorder.liveResources());
    }
    for (const c of counts) expect(c).toEqual(preLoss);
    expect(m.editor.getSelection()).toEqual(selection);
    expect(m.editor.getViewport()).toEqual(viewport);
    // 글리프 아틀라스는 다시 만들어도 같은 자리(같은 글자 순서)라 인스턴스가 같다
    expect(glyphInstances(m)).toEqual(glyphsBefore);
    // 축소 그림도 다시 그린다
    const last = m.recorder.frames[m.recorder.frames.length - 1];
    expect(last?.drawCallsByPipeline.overview).toBe(1);
  });

  it('복원 뒤에도 바뀐 테이블만 다시 만드는 글리프 부분 갱신(M6b)이 손실 없는 에디터와 같은 결과를 낸다', () => {
    const a = mount();
    const b = mount();
    for (const m of [a, b]) {
      m.editor.setViewport({ x: -50, y: -50, zoom: 1 });
      settle(m);
    }
    b.host.loseContext();
    b.host.restoreContext();
    settle(b);
    for (const m of [a, b]) {
      const r = m.editor.execute({
        type: 'updateTable',
        tableId: 'T2',
        set: { logicalName: '주문내역' },
      });
      expect(r.ok).toBe(true);
      settle(m);
    }
    expect(glyphInstances(b)).toEqual(glyphInstances(a));
    expect(glyphInstances(b).length).toBeGreaterThan(0);
  });

  it('손실 중 바뀐 모델도 복원 뒤 화면에 반영된다(CPU 데이터에서 다시 올림)', () => {
    const a = mount();
    const b = mount();
    for (const m of [a, b]) {
      m.editor.setViewport({ x: -50, y: -50, zoom: 1 });
      settle(m);
    }
    b.host.loseContext();
    for (const m of [a, b]) {
      m.editor.execute({
        type: 'updateTable',
        tableId: 'T1',
        set: { position: { x: 300, y: 40 } },
      });
    }
    settle(a);
    b.host.restoreContext();
    settle(b);
    const rectOf = (m: Mounted) => {
      const d = m.internals.renderData;
      return d.tables.rect(d.tables.indexOf('T1'));
    };
    expect(rectOf(b)).toEqual(rectOf(a));
    expect(glyphInstances(b)).toEqual(glyphInstances(a));
  });
});
