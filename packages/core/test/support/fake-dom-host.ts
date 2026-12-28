// createErd 단위 시험용 가짜 DOM 호스트 (SPEC-ENGINE-001 M2b T-041·T-044·T-045·T-047).
// 엔진은 전역 window·document를 읽지 않고 컨테이너의 ownerDocument·defaultView만 쓰므로, 그 둘과 컨테이너·캔버스를 흉내 낸다.
// test/editor/create-erd.test.ts의 fakeHost(M1~M2a)와 같은 방식에 M2b가 쓰는 것(일반 요소, 타이머, navigator.platform,
// focus·blur·copy·paste 이벤트, stopPropagation 감시)을 더했다.
import { createFakeGL, type FakeGL } from './fake-gl.js';

type Listener = (event: unknown) => void;

export interface DispatchResult {
  readonly prevented: boolean;
  readonly stopped: boolean;
}

function eventTarget() {
  const listeners = new Map<string, Listener[]>();
  return {
    listeners,
    addEventListener(type: string, fn: Listener) {
      listeners.set(type, [...(listeners.get(type) ?? []), fn]);
    },
    removeEventListener(type: string, fn: Listener) {
      listeners.set(
        type,
        (listeners.get(type) ?? []).filter((f) => f !== fn),
      );
    },
    /** 이벤트를 보낸다. 기본 동작 막기와 전파 멈추기 여부를 돌려준다 */
    send(type: string, event: Record<string, unknown> = {}): DispatchResult {
      let prevented = false;
      let stopped = false;
      const e = {
        target: {},
        ...event,
        type,
        preventDefault: () => {
          prevented = true;
        },
        stopPropagation: () => {
          stopped = true;
        },
        stopImmediatePropagation: () => {
          stopped = true;
        },
      };
      for (const fn of listeners.get(type) ?? []) fn(e);
      return { prevented, stopped };
    },
  };
}

export interface FakeElement {
  tag: string;
  style: Record<string, string>;
  textContent: string;
  attributes: Map<string, string>;
  setAttribute(name: string, value: string): void;
  getAttribute(name: string): string | null;
  offsetWidth: number;
  offsetHeight: number;
  offsetParent: unknown;
}

export interface FakeClipboard {
  readonly data: Map<string, string>;
  setData(type: string, value: string): void;
  getData(type: string): string;
}

export function fakeClipboard(initial: Record<string, string> = {}): FakeClipboard {
  const data = new Map(Object.entries(initial));
  return {
    data,
    setData: (type, value) => data.set(type, value),
    getData: (type) => data.get(type) ?? '',
  };
}

export function createFakeDomHost(
  options: {
    platform?: string;
    /** false면 getContext('webgl2')가 null, 'throw'면 예외를 던진다(AC-ENG-010) */
    webgl2?: boolean | 'throw';
    /** 2D 캔버스 measureText 폭(기본 글자당 18). ctx.font를 함께 받는다 */
    measureText?: (text: string, font: string) => number;
    /** document.fonts.load(웹 글꼴 대기, M4). 없으면 document.fonts가 없다 */
    fontLoad?: (spec: string) => Promise<unknown[]>;
    /** getParameter(DEPTH_BITS)가 돌려줄 값(M9). 없으면 null(가짜 컨텍스트 기본) */
    depthBits?: number;
    /** 창의 matchMedia(SPEC-UI-005 AC-FIT-004 애니메이션 호스트). 없으면 창에 matchMedia가 없다(화면 맞춤도 즉시 이동) */
    matchMedia?: (query: string) => { matches: boolean };
  } = {},
) {
  // 컨텍스트 손실·복원 흉내(M7a T-058·T-059): 확장의 loseContext·restoreContext가 캔버스에 손실·복원 이벤트를 보낸다.
  // 브라우저처럼 손실 이벤트의 기본 동작을 막지 않았으면 restoreContext는 아무 일도 하지 않는다
  let lost = false;
  let restorable = false;
  const loseCalls: number[] = [];
  const loseContext = (): DispatchResult | null => {
    loseCalls.push(1);
    if (lost) return null;
    lost = true;
    const r = (canvases[0] as ReturnType<typeof eventTarget> | undefined)?.send(
      'webglcontextlost',
    ) ?? { prevented: false, stopped: false };
    restorable = r.prevented;
    return r;
  };
  const restoreContext = (): boolean => {
    if (!lost || !restorable) return false;
    lost = false;
    restorable = false;
    (canvases[0] as ReturnType<typeof eventTarget> | undefined)?.send('webglcontextrestored');
    return true;
  };
  const gl: FakeGL = createFakeGL({
    extensions: { WEBGL_lose_context: { loseContext, restoreContext } },
    ...(options.depthBits === undefined ? {} : { parameters: { [0x0d56]: options.depthBits } }),
  });
  (gl as unknown as { isContextLost: () => boolean }).isContextLost = () => lost;
  const frames: (() => void)[] = [];
  const timers = new Map<number, { at: number; fn: () => void }>();
  let clock = 0;
  let timerSeq = 0;
  const ctx2d = {
    font: '',
    fillStyle: '',
    textBaseline: '',
    textAlign: '',
    clearRect() {},
    fillText() {},
    measureText(t: string) {
      return { width: options.measureText ? options.measureText(t, ctx2d.font) : t.length * 18 };
    },
    getImageData: (_x: number, _y: number, w: number, h: number) => ({
      data: new Uint8ClampedArray(w * h * 4),
    }),
  };
  /** ResizeObserver 콜백(M6a 컨테이너 크기 변화 시험) */
  const resizeCallbacks: (() => void)[] = [];
  class FakeResizeObserver {
    private readonly cb: () => void;
    constructor(cb: () => void) {
      this.cb = cb;
    }
    observe() {
      resizeCallbacks.push(this.cb);
    }
    disconnect() {
      const k = resizeCallbacks.indexOf(this.cb);
      if (k >= 0) resizeCallbacks.splice(k, 1);
    }
  }
  class FakeImageData {
    readonly data: Uint8ClampedArray;
    readonly width: number;
    readonly height: number;
    constructor(data: Uint8ClampedArray, width: number, height: number) {
      this.data = data;
      this.width = width;
      this.height = height;
    }
  }
  const win = {
    ResizeObserver: FakeResizeObserver,
    ImageData: FakeImageData,
    devicePixelRatio: 1,
    navigator: { platform: options.platform ?? 'Linux x86_64' },
    requestAnimationFrame: (cb: () => void) => frames.push(cb),
    cancelAnimationFrame: () => undefined,
    setTimeout: (fn: () => void, ms: number) => {
      timers.set(++timerSeq, { at: clock + ms, fn });
      return timerSeq;
    },
    clearTimeout: (id: number) => {
      timers.delete(id);
    },
    ...(options.matchMedia ? { matchMedia: options.matchMedia } : {}),
  };
  const canvases: (ReturnType<typeof eventTarget> & Record<string, unknown>)[] = [];
  const doc = {
    defaultView: win,
    ...(options.fontLoad ? { fonts: { load: options.fontLoad } } : {}),
    createElement(tag: string) {
      if (tag === 'canvas') {
        const captured = new Set<number>();
        const canvas = {
          ...eventTarget(),
          width: 300,
          height: 150,
          style: {} as Record<string, string>,
          getBoundingClientRect: () => ({ left: 10, top: 20, width: 640, height: 400 }),
          setPointerCapture: (id: number) => captured.add(id),
          releasePointerCapture: (id: number) => captured.delete(id),
          hasPointerCapture: (id: number) => captured.has(id),
          getContext(type: string) {
            if (type === 'webgl2') {
              if (options.webgl2 === 'throw') throw new Error('fake: webgl2 creation failed');
              if (options.webgl2 === false) return null;
              (gl as unknown as { canvas: unknown }).canvas = canvas;
              return gl;
            }
            return type === '2d' ? ctx2d : null;
          },
        };
        canvases.push(canvas);
        return canvas;
      }
      const attributes = new Map<string, string>();
      const el: FakeElement = {
        tag,
        style: {},
        textContent: '',
        attributes,
        setAttribute: (name, value) => attributes.set(name, value),
        getAttribute: (name) => attributes.get(name) ?? null,
        offsetWidth: 220,
        offsetHeight: 28,
        offsetParent: null,
      };
      return el;
    },
  };
  const children: unknown[] = [];
  const attributes = new Map<string, string>();
  const container = {
    ...eventTarget(),
    tabIndex: -1,
    hasAttribute: (name: string) => attributes.has(name),
    setAttribute: (name: string, value: string) => attributes.set(name, value),
    focus: () => undefined,
    ownerDocument: doc,
    clientWidth: 640,
    clientHeight: 400,
    appendChild: (el: unknown) => children.push(el),
    removeChild: (el: unknown) => children.splice(children.indexOf(el), 1),
  };
  return {
    gl,
    win,
    container: container as unknown as HTMLElement,
    containerEvents: container,
    children,
    canvas: () => canvases[0] as ReturnType<typeof eventTarget>,
    /** 컨텍스트를 잃게 한다(WEBGL_lose_context.loseContext와 같음). 이미 잃었으면 null */
    loseContext,
    /** 복원한다. 손실 이벤트의 기본 동작을 막지 않았거나 잃지 않았으면 false */
    restoreContext,
    /** WEBGL_lose_context.loseContext 호출 수(엔진 release 포함) */
    loseCalls: () => loseCalls.length,
    /** 예약된 프레임 수 */
    pendingFrames: () => frames.length,
    /** 컨테이너에 붙은 일반 요소(캔버스 제외) */
    elements: () => children.filter((c) => (c as FakeElement).tag !== undefined) as FakeElement[],
    flush() {
      for (const cb of frames.splice(0)) cb();
    },
    /** 컨테이너 크기를 바꾸고 ResizeObserver 콜백을 부른다 */
    resize(width: number, height: number) {
      container.clientWidth = width;
      container.clientHeight = height;
      for (const cb of [...resizeCallbacks]) cb();
    },
    /** 연결된 ResizeObserver 수 */
    observers: () => resizeCallbacks.length,
    /** 가짜 시계를 ms만큼 진행하고 때가 된 타이머를 부른다 */
    advance(ms: number) {
      clock += ms;
      for (const [id, t] of [...timers]) {
        if (t.at <= clock) {
          timers.delete(id);
          t.fn();
        }
      }
    },
  };
}
