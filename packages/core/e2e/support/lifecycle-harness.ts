// M7a 수명 주기·미지원 안내 시험 페이지 조각 (SPEC-ENGINE-001 T-057·T-059, AC-ENG-010·025). harness-entry.ts가 window.erdLifecycle에 건다
// (패키지가 sideEffects: false라 부수 효과만 있는 import는 묶을 때 빠진다).
// 에디터 두 개: a는 화면 전체(1280×800, 드로잉 버퍼 1280×800), b는 화면 밖 아래쪽의 작은 에디터(스크린숏에 섞이지 않게).
// 시험은 공개 API(readFrame·on·release)와, 마운트 때 받아 둔 WEBGL_lose_context로만 엔진을 움직인다.
// 에디터별 requestAnimationFrame 수는 개발 빌드 내부 연결(frameRequests)로 센다(창 전체 수는 다른 에디터 것이 섞인다).
import {
  createErd,
  type EditorInternals,
  type ErdEditor,
  type InternalCreateErdOptions,
} from '../../src/editor/create-erd.js';
import type { Schema } from '../../src/model/types.js';
import { createGLRecorder, type GLRecorder } from '../../src/render/instrumentation.js';
import { keyboardSchema } from '../../test/support/keyboard-schema.js';
import type {
  ErdLifecycleHarness,
  FrameImage,
  LifecycleSlot,
  UnsupportedResult,
} from './harness-types.js';

interface Entry {
  readonly editor: ErdEditor;
  readonly internals: EditorInternals;
  readonly recorder: GLRecorder;
  readonly container: HTMLDivElement;
  readonly gl: WebGL2RenderingContext | null;
  readonly loseExt: WEBGL_lose_context | null;
  readonly events: string[];
  subscribed: boolean;
}

const entries = new Map<LifecycleSlot, Entry>();
const extraRoots: HTMLElement[] = [];

const PLACEMENT: Readonly<Record<LifecycleSlot, string>> = {
  a: 'position:fixed;left:0;top:0;width:1280px;height:800px;overflow:hidden',
  // 뷰포트(1280×800) 아래: 스크린숏 영역에 들어오지 않지만 rAF·그리기는 그대로 돈다
  b: 'position:fixed;left:0;top:820px;width:320px;height:200px;overflow:hidden',
};

function entry(slot: LifecycleSlot): Entry {
  const e = entries.get(slot);
  if (!e) throw new Error(`mount(${slot}) first`);
  return e;
}

async function benchSchema(tables: number): Promise<Schema> {
  const response = await fetch(`schema-${tables}.json`);
  if (!response.ok) throw new Error(`schema-${tables}.json: HTTP ${response.status}`);
  return (await response.json()) as Schema;
}

function toBase64(data: Uint8ClampedArray): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < data.length; i += chunk) {
    binary += String.fromCharCode(...data.subarray(i, i + chunk));
  }
  return btoa(binary);
}

type GetContext = (this: HTMLCanvasElement, type: string, ...rest: unknown[]) => unknown;

export const lifecycleHarness: ErdLifecycleHarness = {
  async mount(slot, tables) {
    entries.get(slot)?.editor.release();
    entries.get(slot)?.container.remove();
    const schema = await benchSchema(tables);
    const container = document.createElement('div');
    container.style.cssText = PLACEMENT[slot];
    document.body.appendChild(container);
    const recorder = createGLRecorder({ maxFrames: 2_000 });
    let internals: EditorInternals | null = null;
    const editor = createErd(container, {
      schema,
      instrumentation: recorder,
      fonts: { webFonts: [] },
      onInternals: (value) => {
        internals = value;
      },
    } as InternalCreateErdOptions);
    const gl = container.querySelector('canvas')?.getContext('webgl2') ?? null;
    entries.set(slot, {
      editor,
      internals: internals as unknown as EditorInternals,
      recorder,
      container,
      gl,
      loseExt: gl?.getExtension('WEBGL_lose_context') ?? null,
      events: [],
      subscribed: false,
    });
    await lifecycleHarness.settle(slot);
  },
  async settle(slot) {
    const { scheduler } = entry(slot).internals;
    for (let frames = 0; scheduler.bits !== 0 && frames < 2_000; frames++) {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    }
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  },
  setViewport: (slot, viewport) => entry(slot).editor.setViewport(viewport),
  readFrame(slot): FrameImage | null {
    const image = entry(slot).editor.readFrame();
    return image
      ? { width: image.width, height: image.height, rgbaBase64: toBase64(image.data) }
      : null;
  },
  subscribe(slot) {
    const e = entry(slot);
    if (e.subscribed) return;
    e.subscribed = true;
    e.editor.on('contextlost', () => e.events.push('contextlost'));
    e.editor.on('contextrestored', () => e.events.push('contextrestored'));
  },
  events: (slot) => [...entry(slot).events],
  async waitForEvents(slot, count, timeoutMs = 20_000) {
    const e = entry(slot);
    const start = performance.now();
    while (e.events.length < count) {
      if (performance.now() - start > timeoutMs)
        throw new Error(`events ${JSON.stringify(e.events)} < ${count}`);
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    return [...e.events];
  },
  loseContext(slot) {
    const ext = entry(slot).loseExt;
    if (!ext) throw new Error('no WEBGL_lose_context');
    ext.loseContext();
  },
  restoreContext(slot) {
    const ext = entry(slot).loseExt;
    if (!ext) throw new Error('no WEBGL_lose_context');
    ext.restoreContext();
  },
  isContextLost(slot) {
    const gl = entry(slot).gl;
    if (!gl) throw new Error('no context');
    return gl.isContextLost();
  },
  frameRequests: (slot) => entry(slot).internals.frameRequests(),
  frameCount: (slot) => entry(slot).recorder.frames.length,
  release(slot) {
    try {
      entry(slot).editor.release();
      return null;
    } catch (error) {
      return String(error);
    }
  },
  mountUnsupported(mode): UnsupportedResult {
    const proto = HTMLCanvasElement.prototype as unknown as { getContext: GetContext };
    const original = proto.getContext;
    if (mode !== 'browser') {
      proto.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
        if (type === 'webgl2') {
          if (mode === 'throw') throw new Error('webgl2 disabled for test');
          return null;
        }
        return original.call(this, type, ...rest);
      };
    }
    const container = document.createElement('div');
    container.style.cssText = 'position:fixed;left:0;top:0;width:480px;height:240px';
    document.body.appendChild(container);
    extraRoots.push(container);
    let editor: ErdEditor | null = null;
    let threw = false;
    try {
      editor = createErd(container, { schema: keyboardSchema() });
    } catch {
      threw = true;
    } finally {
      proto.getContext = original;
    }
    const notice = container.firstElementChild as HTMLElement | null;
    const result = {
      threw,
      containerText: container.textContent ?? '',
      canvasCount: container.querySelectorAll('canvas').length,
      noticeVisible: notice !== null && notice.getBoundingClientRect().height > 0,
      executeOk: false,
      changeEvents: 0,
      serializedHasChange: false,
      jsonOk: false,
      undoOk: false,
      readFrameNull: false,
      releaseOk: false,
    };
    if (!editor) return result;
    let changes = 0;
    editor.on('change', () => changes++);
    const before = editor.serialize('erd');
    const executeOk = editor.execute({
      type: 'updateTable',
      tableId: 'T1',
      set: { logicalName: '미지원회원' },
    }).ok;
    const serializedHasChange = editor.serialize('erd').includes('미지원회원');
    let jsonOk: boolean;
    try {
      jsonOk = typeof JSON.parse(editor.serialize('json')) === 'object';
    } catch {
      jsonOk = false;
    }
    const undoOk = editor.undo() && editor.serialize('erd') === before;
    const readFrameNull = editor.readFrame() === null;
    let releaseOk = true;
    try {
      editor.release();
      editor.release();
    } catch {
      releaseOk = false;
    }
    return {
      ...result,
      executeOk,
      changeEvents: changes,
      serializedHasChange,
      jsonOk,
      undoOk,
      readFrameNull,
      releaseOk,
    };
  },
  releaseAll() {
    for (const e of entries.values()) {
      try {
        e.editor.release();
      } catch {
        // 시험이 이미 해제했다
      }
      e.container.remove();
    }
    entries.clear();
    for (const el of extraRoots) el.remove();
    extraRoots.length = 0;
  },
};
