import { describe, expect, it } from 'vitest';
import {
  createErd,
  type EditorInternals,
  type InternalCreateErdOptions,
} from '../../src/editor/create-erd.js';
import { createGLRecorder, type GLRecorder } from '../../src/render/instrumentation.js';
import { createFrameScheduler } from '../../src/render/scheduler.js';
import { createFakeDomHost } from '../support/fake-dom-host.js';
import { keyboardSchema } from '../support/keyboard-schema.js';

// M7a T-059 수명 주기 (design.md §8·§8.1, REQ-ENG-025·021, AC-ENG-025).
//  - readFrame(): 한 프레임을 그리게 하고 같은 작업 안에서 픽셀을 읽어 이미지로 돌려준다(preserveDrawingBuffer 없이).
//  - on('contextlost')·on('contextrestored'): 손실 이벤트에서 preventDefault 직후, 복원 뒤 첫 프레임을 그린 직후에 한 번씩.
//  - release(): 프레임 예약을 멈추고 이벤트 연결을 끊은 뒤 컨텍스트를 내놓는다. 해제 뒤에는 손실·복원 알림이 없다(손실 중 해제 포함).

interface Mounted {
  host: ReturnType<typeof createFakeDomHost>;
  editor: ReturnType<typeof createErd>;
  internals: EditorInternals;
  recorder: GLRecorder;
}

function mount(): Mounted {
  const host = createFakeDomHost();
  const recorder = createGLRecorder();
  let internals: EditorInternals | undefined;
  const editor = createErd(host.container, {
    schema: keyboardSchema(),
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

function settle(m: Mounted): void {
  for (let k = 0; k < 20 && m.host.pendingFrames() > 0; k++) m.host.flush();
}

/** 가짜 GL readPixels: 아래에서부터 센 줄 번호를 R 채널에, 열 번호를 G 채널에 쓴다 */
function fakePixels(m: Mounted): string[] {
  const order: string[] = [];
  const gl = m.host.gl as unknown as Record<string, unknown>;
  const canvas = m.host.canvas() as unknown as { width: number; height: number };
  gl.drawingBufferWidth = canvas.width;
  gl.drawingBufferHeight = canvas.height;
  const draw = gl.drawArraysInstanced as (...a: unknown[]) => unknown;
  gl.drawArraysInstanced = (...a: unknown[]) => {
    order.push('draw');
    return draw(...a);
  };
  gl.readPixels = (
    _x: number,
    _y: number,
    w: number,
    h: number,
    _f: number,
    _t: number,
    out: Uint8Array,
  ) => {
    order.push('readPixels');
    for (let row = 0; row < h; row++) {
      for (let col = 0; col < w; col++) {
        const k = (row * w + col) * 4;
        out[k] = row % 256;
        out[k + 1] = col % 256;
        out[k + 2] = 7;
        out[k + 3] = 255;
      }
    }
  };
  return order;
}

describe('그리기 일정: 지금 그리기(readFrame용)', () => {
  it('걸린 프레임을 취소하고 바로 한 프레임을 그리며, 남길 비트가 있으면 다시 건다', () => {
    const requests: (() => void)[] = [];
    const cancelled: number[] = [];
    const drawn: number[] = [];
    const keep: ('glyphPending' | 'animating')[][] = [['glyphPending']];
    const scheduler = createFrameScheduler({
      request: (cb) => requests.push(cb),
      cancel: (id) => cancelled.push(id),
      frame: (bits) => {
        drawn.push(bits);
        return keep.shift() ?? [];
      },
    });
    scheduler.invalidate('viewDirty');
    expect(scheduler.drawNow()).toBe(true);
    expect(drawn).toEqual([1]);
    expect(cancelled).toHaveLength(1);
    expect(scheduler.bits).toBe(4);
    expect(scheduler.scheduled).toBe(true);
  });

  it('비트가 없어도 그리고, 멈춘 동안·해제 뒤에는 그리지 않는다(false)', () => {
    const drawn: number[] = [];
    const scheduler = createFrameScheduler({
      request: () => 1,
      cancel: () => undefined,
      frame: (bits) => {
        drawn.push(bits);
        return [];
      },
    });
    expect(scheduler.drawNow()).toBe(true);
    scheduler.suspend();
    expect(scheduler.drawNow()).toBe(false);
    scheduler.resume();
    scheduler.dispose();
    expect(scheduler.drawNow()).toBe(false);
    expect(drawn).toEqual([0]);
  });
});

describe('readFrame', () => {
  it('드로잉 버퍼 크기 이미지를 돌려주고, 같은 호출 안에서 그린 뒤 읽으며 줄 순서를 위가 먼저로 뒤집는다', () => {
    const m = mount();
    const order = fakePixels(m);
    const framesBefore = m.recorder.frames.length;
    const image = m.editor.readFrame();
    if (!image) throw new Error('readFrame returned null');
    expect([image.width, image.height]).toEqual([640, 400]);
    expect(image.data).toHaveLength(640 * 400 * 4);
    expect(m.recorder.frames.length).toBe(framesBefore + 1);
    expect(order[order.length - 1]).toBe('readPixels');
    expect(order.indexOf('draw')).toBeGreaterThanOrEqual(0);
    // 맨 위 줄 = GL의 맨 아래에서 센 마지막 줄(399), 맨 아래 줄 = 0
    expect(image.data[0]).toBe(399 % 256);
    expect(image.data[(399 * 640 + 5) * 4]).toBe(0);
    expect(image.data[(399 * 640 + 5) * 4 + 1]).toBe(5);
    expect(image.data[3]).toBe(255);
  });

  it('손실 중이면 그리지 않고 null, 해제 뒤에도 null', () => {
    const m = mount();
    fakePixels(m);
    m.host.loseContext();
    const before = m.recorder.frames.length;
    expect(m.editor.readFrame()).toBeNull();
    expect(m.recorder.frames.length).toBe(before);
    m.editor.release();
    expect(m.editor.readFrame()).toBeNull();
  });
});

describe('contextlost·contextrestored 알림', () => {
  it('손실·복원에 한 번씩, 손실이 먼저. 복원 알림은 복원 뒤 첫 프레임을 그린 직후', () => {
    const m = mount();
    const log: string[] = [];
    m.editor.on('contextlost', () => log.push('lost'));
    m.editor.on('contextrestored', () => log.push(`restored@${m.recorder.frames.length}`));
    m.host.loseContext();
    expect(log).toEqual(['lost']);
    const before = m.recorder.frames.length;
    m.host.restoreContext();
    // 복원 이벤트만으로는 알리지 않는다(아직 그리지 않음)
    expect(log).toEqual(['lost']);
    settle(m);
    expect(log).toEqual(['lost', `restored@${before + 1}`]);
  });

  it('리스너를 끊으면 받지 않는다', () => {
    const m = mount();
    const log: string[] = [];
    const off = m.editor.on('contextlost', () => log.push('lost'));
    off();
    m.host.loseContext();
    expect(log).toEqual([]);
  });
});

describe('release', () => {
  it('컨텍스트를 내놓고(손실 상태) 프레임 예약을 멈추며, 해제 뒤에는 손실·복원 알림이 없다', () => {
    const m = mount();
    const log: string[] = [];
    m.editor.on('contextlost', () => log.push('lost'));
    m.editor.on('contextrestored', () => log.push('restored'));
    m.editor.setViewport({ x: 1, y: 1, zoom: 1 });
    const requests = m.internals.frameRequests();
    m.editor.release();
    expect(m.host.loseCalls()).toBe(1);
    expect(m.host.gl.isContextLost()).toBe(true);
    // 해제의 loseContext가 일으킨 손실 이벤트도 알리지 않고, 기본 동작을 막지 않았으므로 복원도 되지 않는다
    expect(log).toEqual([]);
    expect(m.host.restoreContext()).toBe(false);
    m.editor.setViewport({ x: 2, y: 2, zoom: 1 });
    m.editor.fitAll();
    m.host.flush();
    expect(m.internals.frameRequests()).toBe(requests);
    expect(log).toEqual([]);
    expect(() => m.editor.release()).not.toThrow();
    expect(m.host.loseCalls()).toBe(1);
  });

  it('손실 중 해제: 예외 없이 복원 대기를 그만두고, 그 뒤 복원돼도 알림·프레임이 없다', () => {
    const m = mount();
    const log: string[] = [];
    m.editor.on('contextlost', () => log.push('lost'));
    m.editor.on('contextrestored', () => log.push('restored'));
    m.host.loseContext();
    expect(log).toEqual(['lost']);
    const frames = m.recorder.frames.length;
    const requests = m.internals.frameRequests();
    expect(() => m.editor.release()).not.toThrow();
    // 이미 잃은 컨텍스트에는 loseContext를 다시 부르지 않는다
    expect(m.host.loseCalls()).toBe(1);
    m.host.restoreContext();
    settle(m);
    expect(log).toEqual(['lost']);
    expect(m.recorder.frames.length).toBe(frames);
    expect(m.internals.frameRequests()).toBe(requests);
  });

  it('호스트가 캔버스를 먼저 떼어 냈어도(removeChild 예외) release는 예외 없이 끝난다', () => {
    const m = mount();
    (m.host.container as unknown as { removeChild: () => void }).removeChild = () => {
      throw new Error('NotFoundError');
    };
    expect(() => m.editor.release()).not.toThrow();
  });
});
