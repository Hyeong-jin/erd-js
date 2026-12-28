import { describe, expect, it } from 'vitest';
import {
  createErd,
  type EditorInternals,
  type InternalCreateErdOptions,
} from '../../src/editor/create-erd.js';
import type { Schema } from '../../src/model/index.js';
import { createGLRecorder } from '../../src/render/instrumentation.js';
import { createFakeGL, type FakeGL } from '../support/fake-gl.js';
import { selectionSchema } from '../support/selection-schema.js';

// T-003 createErd 최소 골격 (REQ-ENG-009, REQ-ENG-024). 마운트 시점에만 브라우저 API를 쓴다.
// 진짜 DOM 대신 컨테이너의 ownerDocument·defaultView를 흉내 낸 객체로 시험한다(엔진은 전역 window·document를 읽지 않는다).

const schema: Schema = {
  version: 1,
  tables: [
    {
      id: 't1',
      physicalName: 't1',
      logicalName: '회원',
      position: { x: 0, y: 0 },
      columns: [
        { id: 't1.id', physicalName: 'id', dataType: 'BIGINT', nullable: false, primaryKey: true },
      ],
    },
  ],
  relationships: [],
  groups: [],
  subjectAreas: [],
};

type Listener = (event: unknown) => void;

/** 가짜 이벤트 대상: 등록한 리스너를 이름별로 모은다(M2 입력 연결 시험) */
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
    dispatch(type: string, event: Record<string, unknown>) {
      let prevented = false;
      const e = {
        ...event,
        type,
        preventDefault: () => {
          prevented = true;
        },
      };
      for (const fn of listeners.get(type) ?? []) fn(e);
      return prevented;
    },
  };
}

interface FakeCanvas extends ReturnType<typeof eventTarget> {
  width: number;
  height: number;
  style: Record<string, string>;
  getContext(type: string, attrs?: unknown): unknown;
  contextAttributes?: unknown;
  getBoundingClientRect(): { left: number; top: number };
  setPointerCapture(id: number): void;
  releasePointerCapture(id: number): void;
  hasPointerCapture(id: number): boolean;
}

function fakeHost(
  options: {
    dpr?: number;
    webgl2?: boolean;
    fontLoad?: () => Promise<unknown[]>;
    /** prefers-reduced-motion: reduce 여부. 없으면 창에 matchMedia가 없다 */
    reducedMotion?: boolean;
    now?: () => number;
  } = {},
) {
  const gl: FakeGL = createFakeGL({
    extensions: {
      WEBGL_lose_context: { loseContext: () => gl.log.push({ name: 'loseContext', args: [] }) },
    },
  });
  const frames: (() => void)[] = [];
  const cancelled: number[] = [];
  const children: unknown[] = [];
  const canvases: FakeCanvas[] = [];
  const ctx2d = {
    font: '',
    fillStyle: '',
    textBaseline: '',
    textAlign: '',
    clearRect() {},
    fillText() {},
    measureText: (t: string) => ({ width: t.length * 18 }),
    getImageData: (_x: number, _y: number, w: number, h: number) => ({
      data: new Uint8ClampedArray(w * h * 4),
    }),
  };
  const win = {
    ...(options.reducedMotion === undefined
      ? {}
      : {
          matchMedia: (query: string) => ({
            matches: query.includes('reduce') ? options.reducedMotion : false,
          }),
        }),
    ...(options.now ? { performance: { now: options.now } } : {}),
    devicePixelRatio: options.dpr ?? 2,
    requestAnimationFrame: (cb: () => void) => frames.push(cb),
    cancelAnimationFrame: (id: number) => cancelled.push(id),
  };
  const doc = {
    defaultView: win,
    ...(options.fontLoad ? { fonts: { load: options.fontLoad } } : {}),
    createElement(tag: string) {
      if (tag !== 'canvas') return { tag, style: {}, textContent: '' };
      const captured = new Set<number>();
      const canvas: FakeCanvas = {
        ...eventTarget(),
        getBoundingClientRect: () => ({ left: 10, top: 20 }),
        setPointerCapture: (id) => captured.add(id),
        releasePointerCapture: (id) => captured.delete(id),
        hasPointerCapture: (id) => captured.has(id),
        width: 300,
        height: 150,
        style: {},
        getContext(type, attrs) {
          if (type === 'webgl2') {
            canvas.contextAttributes = attrs;
            return options.webgl2 === false ? null : gl;
          }
          return type === '2d' ? ctx2d : null;
        },
      };
      canvases.push(canvas);
      return canvas;
    },
  };
  const attributes = new Map<string, string>();
  const focusCalls: unknown[] = [];
  const container = {
    ...eventTarget(),
    tabIndex: -1,
    hasAttribute: (name: string) => attributes.has(name),
    setAttribute: (name: string, value: string) => attributes.set(name, value),
    focus: (opts: unknown) => focusCalls.push(opts),
    focusCalls,
    ownerDocument: doc,
    clientWidth: 640,
    clientHeight: 400,
    appendChild: (el: unknown) => children.push(el),
    removeChild: (el: unknown) => children.splice(children.indexOf(el), 1),
  } as unknown as HTMLElement;
  const flush = () => {
    const pending = frames.splice(0);
    for (const cb of pending) cb();
  };
  const containerEvents = container as unknown as ReturnType<typeof eventTarget> & {
    tabIndex: number;
    focusCalls: unknown[];
  };
  return {
    gl,
    container,
    containerEvents,
    children,
    canvases,
    frames,
    cancelled,
    flush,
    ctx2d,
  };
}

describe('createErd 마운트', () => {
  it('컨테이너에 캔버스 하나를 붙이고 CSS 크기는 컨테이너를 채운다', () => {
    const host = fakeHost();
    createErd(host.container, { schema });
    expect(host.children).toHaveLength(1);
    const canvas = host.children[0] as FakeCanvas;
    expect(canvas.style).toMatchObject({ display: 'block', width: '100%', height: '100%' });
  });

  it('AC-ENG-009: 장치 픽셀 비율 2에서 저사양 옵션을 끄면 드로잉 버퍼가 CSS 크기의 2배', () => {
    const host = fakeHost({ dpr: 2 });
    createErd(host.container, { schema });
    const canvas = host.children[0] as FakeCanvas;
    expect([canvas.width, canvas.height]).toEqual([1280, 800]);
  });

  it('AC-ENG-009: 상한 1로 켜면 드로잉 버퍼가 CSS 크기와 같다', () => {
    const host = fakeHost({ dpr: 2 });
    createErd(host.container, { schema, lowEnd: { maxPixelRatio: 1 } });
    const canvas = host.children[0] as FakeCanvas;
    expect([canvas.width, canvas.height]).toEqual([640, 400]);
  });

  it('WebGL2 컨텍스트를 보존 버퍼 없이 요청한다', () => {
    const host = fakeHost();
    createErd(host.container, { schema });
    expect(host.canvases[0]?.contextAttributes).toMatchObject({ preserveDrawingBuffer: false });
  });

  it('마운트하면 프레임 하나를 예약하고, 그 프레임은 그리기 호출 12회 이하로 그린다', () => {
    const host = fakeHost();
    const recorder = createGLRecorder();
    createErd(host.container, { schema, instrumentation: recorder } as Parameters<
      typeof createErd
    >[1]);
    expect(host.frames).toHaveLength(1);
    host.flush();
    expect(recorder.frames).toHaveLength(1);
    const drawCalls = recorder.frames[0]?.drawCalls ?? 0;
    expect(drawCalls).toBeGreaterThan(0);
    expect(drawCalls).toBeLessThanOrEqual(12);
  });

  it('프레임 예약은 한 번만 건다(여러 번 바꿔도 다음 프레임 하나)', () => {
    const host = fakeHost();
    // 글꼴 대기(M4)가 다음 프레임을 걸지 않게 웹 글꼴을 정하지 않고 예산 없이 만든다
    const editor = createErd(host.container, {
      schema,
      fonts: { webFonts: [] },
      glyphBudgetMs: Number.POSITIVE_INFINITY,
    } as InternalCreateErdOptions);
    editor.setViewport({ x: 1, y: 2, zoom: 0.5 });
    editor.setViewport({ x: 3, y: 4, zoom: 0.5 });
    expect(host.frames).toHaveLength(1);
    host.flush();
    expect(host.frames).toHaveLength(0);
  });

  it('getViewport·setViewport는 화면 상태를 주고받고, 배율은 0.005~4로 자른다', () => {
    const host = fakeHost();
    const editor = createErd(host.container, { schema });
    editor.setViewport({ x: 10, y: 20, zoom: 9 });
    expect(editor.getViewport()).toEqual({ x: 10, y: 20, zoom: 4 });
    editor.setViewport({ x: 0, y: 0, zoom: 0 });
    expect(editor.getViewport().zoom).toBe(0.005);
  });

  it('처음 화면은 전체 보기이고 fitAll은 다시 전체 보기로 돌아간다', () => {
    const host = fakeHost();
    const editor = createErd(host.container, { schema });
    const initial = editor.getViewport();
    editor.setViewport({ x: 999, y: 999, zoom: 1 });
    editor.fitAll();
    expect(editor.getViewport()).toEqual(initial);
  });

  it('release는 캔버스를 떼고 예약한 프레임을 취소하며 컨텍스트를 내놓는다. 그 뒤에는 프레임을 예약하지 않는다', () => {
    const host = fakeHost();
    const editor = createErd(host.container, { schema });
    editor.release();
    expect(host.children).toHaveLength(0);
    expect(host.cancelled).toHaveLength(1);
    expect(host.gl.calls('loseContext')).toHaveLength(1);
    host.frames.length = 0;
    editor.setViewport({ x: 1, y: 1, zoom: 1 });
    editor.fitAll();
    expect(host.frames).toHaveLength(0);
    expect(() => editor.release()).not.toThrow();
  });

  it('WebGL2를 쓸 수 없으면 예외 없이 안내 문구를 넣는다', () => {
    const host = fakeHost({ webgl2: false });
    const editor = createErd(host.container, { schema });
    const notice = host.children.find((c) => (c as { tag?: string }).tag === 'div') as {
      textContent: string;
    };
    expect(notice.textContent).toBe('이 브라우저에서는 표시할 수 없습니다');
    expect(host.frames).toHaveLength(0);
    expect(() => editor.setViewport({ x: 0, y: 0, zoom: 1 })).not.toThrow();
    editor.release();
    expect(host.children).toHaveLength(0);
  });

  it('WebGL2가 없어도 화면 상태는 자르고(setViewport) 전체 보기로 돌아간다(fitAll)', () => {
    const host = fakeHost({ webgl2: false });
    const editor = createErd(host.container, { schema });
    const initial = editor.getViewport();
    editor.setViewport({ x: 1, y: 2, zoom: 99 });
    expect(editor.getViewport()).toEqual({ x: 1, y: 2, zoom: 4 });
    editor.fitAll();
    expect(editor.getViewport()).toEqual(initial);
  });

  it('스키마 없이 만들면 빈 장면을 그린다', () => {
    const host = fakeHost();
    const editor = createErd(host.container);
    expect(editor.getViewport().zoom).toBe(1);
    host.flush();
  });
});

describe('createErd M3 구성: 저장소 → 렌더링 데이터 → 그리기 일정 (개발 빌드 내부 연결)', () => {
  function mount() {
    const host = fakeHost();
    const recorder = createGLRecorder();
    let internals: EditorInternals | undefined;
    const options: InternalCreateErdOptions = {
      schema,
      instrumentation: recorder,
      // M4: 웹 글꼴을 정하지 않아 글꼴 대기 없이 대체 글꼴로 바로 만들고, 예산 없이 한 프레임에 다 만든다
      // (가짜 창에는 performance가 없어 Date.now 1 ms 눈금으로 예산을 재므로, 첫 프레임 뒤 상태 비트 0을 결정적으로 보려고)
      fonts: { webFonts: [] },
      glyphBudgetMs: Number.POSITIVE_INFINITY,
      onInternals: (value) => {
        internals = value;
      },
    };
    const editor = createErd(host.container, options);
    host.flush();
    if (!internals) throw new Error('onInternals was not called');
    return { host, recorder, editor, internals };
  }

  it('첫 프레임 뒤에는 상태 비트가 모두 꺼져 프레임을 걸지 않는다 (REQ-ENG-003)', () => {
    const { host, internals } = mount();
    expect(internals.scheduler.bits).toBe(0);
    expect(host.frames).toHaveLength(0);
  });

  it('저장소 명령(속성 편집)은 렌더링 데이터를 고치고 프레임 하나를 건다', () => {
    const { host, recorder, internals } = mount();
    const result = internals.store.execute({
      type: 'updateColumn',
      tableId: 't1',
      columnId: 't1.id',
      set: { logicalName: '아이디' },
    });
    expect(result.ok).toBe(true);
    expect(internals.renderData.schema).toBe(internals.store.getSchema());
    expect(host.frames).toHaveLength(1);
    host.flush();
    expect(recorder.frames).toHaveLength(2);
    expect(recorder.frames[1]?.uploadsAfterFirstDraw).toBe(0);
  });

  it('이동 경로는 모델을 바꾸지 않고 렌더링 데이터만 옮기며 프레임 하나를 건다. 제자리 이동은 걸지 않는다', () => {
    const { host, internals } = mount();
    const model = internals.store.getSchema();
    expect(internals.moveTables([{ tableId: 't1', x: 0, y: 0 }])).toBe(0);
    expect(host.frames).toHaveLength(0);
    expect(internals.moveTables([{ tableId: 't1', x: 30, y: 40 }])).toBe(1);
    expect(host.frames).toHaveLength(1);
    expect(internals.store.getSchema()).toBe(model);
    expect(internals.renderData.tables.rect(0)).toMatchObject({ x: 30, y: 40 });
  });

  it('M5: 내부 연결의 공간 인덱스로 마우스 아래 요소·영역 선택을 찾는다(렌더러와 같은 인덱스)', () => {
    const { internals } = mount();
    const r = internals.renderData.tables.rect(0);
    const id = internals.renderData.tables.idAt(0) as string;
    expect(internals.hitTest(r.x + 2, r.y + 2)).toEqual({ kind: 'table', tableId: id });
    expect(internals.hitTest(r.x - 10_000, r.y - 10_000)).toBeNull();
    expect(internals.marquee({ minX: r.x, minY: r.y, maxX: r.x + 1, maxY: r.y + 1 })).toContain(id);
    expect(internals.index.tables.indexedCount).toBe(internals.renderData.tables.live);
  });

  it('release 뒤에는 이동·저장소 변경이 프레임을 걸지 않는다', () => {
    const { host, editor, internals } = mount();
    editor.release();
    host.frames.length = 0;
    expect(internals.moveTables([{ tableId: 't1', x: 5, y: 5 }])).toBe(0);
    internals.store.execute({
      type: 'updateTable',
      tableId: 't1',
      set: { position: { x: 9, y: 9 } },
    });
    expect(host.frames).toHaveLength(0);
  });
});

describe('createErd M4: 글꼴 흐름과 glyphPending (REQ-ENG-006·003)', () => {
  function mountWith(
    fonts: InternalCreateErdOptions['fonts'],
    fontLoad?: () => Promise<unknown[]>,
  ) {
    const host = fakeHost(fontLoad ? { fontLoad } : {});
    const recorder = createGLRecorder();
    let internals: EditorInternals | undefined;
    const editor = createErd(host.container, {
      schema,
      instrumentation: recorder,
      glyphBudgetMs: Number.POSITIVE_INFINITY,
      ...(fonts ? { fonts } : {}),
      onInternals: (value) => {
        internals = value;
      },
    } as InternalCreateErdOptions);
    if (!internals) throw new Error('onInternals was not called');
    return { host, recorder, editor, internals };
  }

  it('웹 글꼴을 정하지 않으면(webFonts: []) 대체 글꼴로 바로 만들고 첫 프레임 뒤 대기가 없다', () => {
    const { host, recorder, internals } = mountWith({ webFonts: [] });
    host.flush();
    expect(internals.fontState()).toBe('fallback');
    expect(internals.scheduler.bits).toBe(0);
    expect(recorder.frames[0]?.glyphsGenerated.length).toBeGreaterThan(0);
    expect(recorder.frames[0]?.glyphsGenerated[0]?.font).toBe(
      '"Apple SD Gothic Neo", "Noto Sans KR", "Malgun Gothic", system-ui, sans-serif',
    );
  });

  it('기본 웹 글꼴(design-direction.md §4 Pretendard)을 기다리는 동안 글리프를 만들지 않고 glyphPending으로 다음 프레임을 건다', () => {
    const { host, recorder, internals } = mountWith(undefined);
    host.flush();
    expect(internals.fontState()).toBe('waiting');
    expect(recorder.frames[0]?.glyphsGenerated).toHaveLength(0);
    expect(recorder.frames[0]?.glyphPending).toBe(true);
    expect(host.frames).toHaveLength(1);
  });

  it('대체 글꼴 목록과 대기 시간 상한을 호스트가 정한다', () => {
    const { host, recorder, internals } = mountWith({
      webFonts: ['Brand Sans'],
      fallback: 'serif',
      timeoutMs: 0,
    });
    host.flush();
    expect(internals.fontState()).toBe('fallback');
    expect(recorder.frames[0]?.glyphsGenerated[0]?.font).toBe('serif');
  });

  it('마운트할 때 대체 글꼴로 래스터라이저를 데운다(글꼴 첫 사용 비용을 프레임 밖에서 치름)', () => {
    const { host } = mountWith({ webFonts: [], fallback: 'serif' });
    expect(host.ctx2d.font).toBe('32px serif');
  });

  it('웹 글꼴이 도착하면 그 글꼴로 데운 뒤 프레임을 깨운다', async () => {
    let resolve!: (faces: unknown[]) => void;
    const load = new Promise<unknown[]>((r) => (resolve = r));
    const { host, internals, editor } = mountWith(
      { webFonts: ['Brand Sans'], fallback: 'serif' },
      () => load,
    );
    // 멀리 단계(글자 없음)로 두어 글꼴 대기 프레임이 걸리지 않게 한다
    editor.setViewport({ x: 0, y: 0, zoom: 0.01 });
    host.flush();
    expect(host.frames).toHaveLength(0);
    resolve([{}]);
    await new Promise<void>((r) => setTimeout(r, 0));
    expect(internals.fontState()).toBe('web');
    expect(host.ctx2d.font).toBe('32px "Brand Sans", serif');
    expect(host.frames).toHaveLength(1);
  });

  it('release 뒤에는 글꼴 대기 프레임을 더 걸지 않는다', () => {
    const { host, editor } = mountWith(undefined);
    host.flush();
    editor.release();
    host.frames.length = 0;
    host.flush();
    expect(host.frames).toHaveLength(0);
  });
});

describe('createErd M2a: 입력 연결과 화면·선택 공개 API (T-034~T-039, REQ-ENG-012·013·021)', () => {
  function mountM2(
    hostOptions: Parameters<typeof fakeHost>[0] = {},
    extra: Partial<InternalCreateErdOptions> = {},
  ) {
    const host = fakeHost(hostOptions);
    let internals: EditorInternals | undefined;
    const editor = createErd(host.container, {
      schema: selectionSchema(),
      fonts: { webFonts: [] },
      glyphBudgetMs: Number.POSITIVE_INFINITY,
      onInternals: (value) => {
        internals = value;
      },
      ...extra,
    } as InternalCreateErdOptions);
    host.flush();
    if (!internals) throw new Error('onInternals was not called');
    const canvas = host.canvases[0] as FakeCanvas;
    /** 월드 → 캔버스 클라이언트 좌표(캔버스 왼쪽 위 = (10, 20)) */
    const client = (x: number, y: number) => {
      const v = editor.getViewport();
      return { clientX: (x - v.x) * v.zoom + 10, clientY: (y - v.y) * v.zoom + 20 };
    };
    const pointer = (
      type: string,
      at: { clientX: number; clientY: number },
      extraEvent: Record<string, unknown> = {},
    ) =>
      canvas.dispatch(type, {
        pointerId: 1,
        pointerType: 'mouse',
        button: 0,
        shiftKey: false,
        ...at,
        ...extraEvent,
      });
    return { host, editor, internals: internals as EditorInternals, canvas, client, pointer };
  }

  it('컨테이너가 초점을 받을 수 있게 하고(tabindex 0), 캔버스의 브라우저 터치 동작을 끈다', () => {
    const { host, canvas } = mountM2();
    expect(host.containerEvents.tabIndex).toBe(0);
    expect(canvas.style.touchAction).toBe('none');
  });

  it('호스트가 tabindex를 정해 두었으면 바꾸지 않는다', () => {
    const host = fakeHost();
    (host.container as unknown as { setAttribute(n: string, v: string): void }).setAttribute(
      'tabindex',
      '-1',
    );
    createErd(host.container, { schema });
    expect(host.containerEvents.tabIndex).toBe(-1);
  });

  it('AC-ENG-003: 휠 이벤트 하나가 포인터 기준으로 확대하고 프레임 하나를 깨운다(기본 동작은 막는다)', () => {
    const { host, editor, canvas } = mountM2();
    const v0 = editor.getViewport();
    expect(host.frames).toHaveLength(0);
    const prevented = canvas.dispatch('wheel', {
      clientX: 110,
      clientY: 220,
      deltaY: -100,
      deltaMode: 0,
      ctrlKey: false,
      metaKey: true,
    });
    expect(prevented).toBe(true);
    expect(host.frames).toHaveLength(1);
    const v1 = editor.getViewport();
    expect(v1.zoom).toBeGreaterThan(v0.zoom);
    // 포인터(캔버스 안 100, 200) 아래 월드 점이 그대로다
    expect(v1.x + 100 / v1.zoom).toBeCloseTo(v0.x + 100 / v0.zoom, 9);
  });

  it('포인터로 테이블을 클릭하면 선택(getSelection), 끌면 위치 명령 하나(실행 취소 한 번)', () => {
    const { editor, internals, client, pointer, host } = mountM2({}, {
      snap: false,
    } as Partial<InternalCreateErdOptions>);
    editor.setViewport({ x: -100, y: -100, zoom: 1 });
    const at = client(50, 10);
    pointer('pointerdown', at);
    pointer('pointerup', at);
    expect(editor.getSelection()).toEqual(['t1']);
    pointer('pointerdown', at);
    pointer('pointermove', { clientX: at.clientX + 20, clientY: at.clientY + 30 });
    pointer('pointerup', { clientX: at.clientX + 20, clientY: at.clientY + 30 });
    expect(internals.store.getSchema().tables[0]?.position).toEqual({ x: 20, y: 30 });
    internals.store.undo();
    expect(internals.store.getSchema().tables[0]?.position).toEqual({ x: 0, y: 0 });
    expect(host.containerEvents.focusCalls.length).toBeGreaterThan(0);
  });

  it('스페이스 keydown은 기본 동작을 막고 스페이스+드래그로 화면을 옮긴다. F6은 막지 않는다', () => {
    const { host, editor, pointer } = mountM2();
    editor.setViewport({ x: 0, y: 0, zoom: 1 });
    expect(host.containerEvents.dispatch('keydown', { key: ' ', target: {} })).toBe(true);
    pointer('pointerdown', { clientX: 300, clientY: 300 });
    pointer('pointermove', { clientX: 320, clientY: 310 });
    pointer('pointerup', { clientX: 320, clientY: 310 });
    host.containerEvents.dispatch('keyup', { key: ' ', target: {} });
    expect(editor.getViewport()).toEqual({ x: -20, y: -10, zoom: 1 });
    expect(host.containerEvents.dispatch('keydown', { key: 'F6', target: {} })).toBe(false);
  });

  it('입력칸 안의 keydown은 처리하지 않는다', () => {
    const { host } = mountM2();
    expect(
      host.containerEvents.dispatch('keydown', { key: ' ', target: { tagName: 'INPUT' } }),
    ).toBe(false);
  });

  it('컨테이너가 초점을 잃으면 스페이스 누름 상태를 푼다', () => {
    const { host, editor, pointer, internals } = mountM2();
    editor.setViewport({ x: -100, y: -100, zoom: 1 });
    host.containerEvents.dispatch('keydown', { key: ' ', target: {} });
    host.containerEvents.dispatch('blur', {});
    // 월드 (50, 10) = t1 헤더 → 캔버스 (150, 110) → 클라이언트 (160, 130). 스페이스가 풀렸으니 이동이 아니라 테이블 드래그
    pointer('pointerdown', { clientX: 160, clientY: 130 });
    expect(internals.interaction.state.mode).toBe('dragging');
    pointer('pointercancel', { clientX: 160, clientY: 130 });
    expect(internals.interaction.state.mode).toBe('idle');
  });

  it('zoomBy는 화면 가운데 기준 확대다(즉시)', () => {
    const { editor } = mountM2();
    editor.setViewport({ x: 0, y: 0, zoom: 1 });
    editor.zoomBy(2);
    // 컨테이너 640 × 400: 가운데 (320, 200)이 그대로
    expect(editor.getViewport()).toEqual({ x: 160, y: 100, zoom: 2 });
  });

  it('fitSelection은 선택한 테이블을 모두 화면 안에 담고, 선택이 없으면 화면을 바꾸지 않는다', () => {
    const { editor, internals } = mountM2();
    const v = { x: 5000, y: 5000, zoom: 0.5 };
    editor.setViewport(v);
    editor.fitSelection();
    expect(editor.getViewport()).toEqual(v);
    internals.interaction.selection.replace([
      { kind: 'table', id: 't2' },
      { kind: 'table', id: 't9' },
    ]);
    editor.fitSelection();
    const after = editor.getViewport();
    for (const id of ['t2', 't9']) {
      const r = internals.renderData.tables.rect(internals.renderData.tables.indexOf(id));
      expect(r.x).toBeGreaterThanOrEqual(after.x);
      expect(r.y).toBeGreaterThanOrEqual(after.y);
      expect(r.x + r.w).toBeLessThanOrEqual(after.x + 640 / after.zoom);
      expect(r.y + r.h).toBeLessThanOrEqual(after.y + 400 / after.zoom);
    }
  });

  it('fitSelection은 컬럼·그룹 선택도 그 테이블로 담는다(관계는 두 끝 테이블)', () => {
    const { editor, internals } = mountM2();
    internals.interaction.selection.replace([
      { kind: 'column', id: 't3.id', tableId: 't3' },
      { kind: 'group', id: 'g1' },
      { kind: 'relationship', id: 'none' },
    ]);
    editor.fitSelection();
    const after = editor.getViewport();
    for (const id of ['t3', 't6', 't8']) {
      const r = internals.renderData.tables.rect(internals.renderData.tables.indexOf(id));
      expect(r.x).toBeGreaterThanOrEqual(after.x);
      expect(r.x + r.w).toBeLessThanOrEqual(after.x + 640 / after.zoom);
    }
  });

  it('움직임 줄이기가 아니면 fitAll은 짧은 애니메이션(animating 비트)으로 도착하고, 줄이기면 즉시 이동한다', () => {
    let t = 0;
    const animated = mountM2({ reducedMotion: false, now: () => t });
    animated.editor.setViewport({ x: 9000, y: 9000, zoom: 0.5 });
    animated.host.flush();
    animated.editor.fitAll();
    const start = animated.editor.getViewport();
    expect(start).toEqual({ x: 9000, y: 9000, zoom: 0.5 });
    expect(animated.internals.scheduler.bits & 8).toBe(8);
    t = 100;
    animated.host.flush();
    const mid = animated.editor.getViewport();
    expect(mid).not.toEqual(start);
    t = 1000;
    animated.host.flush();
    animated.host.flush();
    expect(animated.internals.scheduler.bits).toBe(0);
    const reduced = mountM2({ reducedMotion: true });
    reduced.editor.setViewport({ x: 9000, y: 9000, zoom: 0.5 });
    reduced.editor.fitAll();
    expect(animated.editor.getViewport()).toEqual(reduced.editor.getViewport());
  });

  it('애니메이션 중 사용자 입력(휠)이 오면 애니메이션을 멈춘다', () => {
    let t = 0;
    const m = mountM2({ reducedMotion: false, now: () => t });
    m.editor.setViewport({ x: 9000, y: 9000, zoom: 0.5 });
    m.editor.fitAll();
    m.canvas.dispatch('wheel', {
      clientX: 10,
      clientY: 20,
      deltaY: 10,
      deltaMode: 0,
      ctrlKey: false,
    });
    const v = m.editor.getViewport();
    t = 1000;
    m.host.flush();
    expect(m.editor.getViewport()).toEqual(v);
  });

  it('release는 입력 연결을 끊는다', () => {
    const { editor, canvas, host } = mountM2();
    editor.release();
    expect([...canvas.listeners.values()].every((l) => l.length === 0)).toBe(true);
    expect([...host.containerEvents.listeners.values()].every((l) => l.length === 0)).toBe(true);
  });

  it('호스트 옵션 emptyAreaDrag=pan이면 빈 곳 드래그가 화면 이동이다', () => {
    const { editor, pointer } = mountM2({}, { emptyAreaDrag: 'pan' });
    editor.setViewport({ x: -1000, y: -1000, zoom: 1 });
    pointer('pointerdown', { clientX: 60, clientY: 70 });
    pointer('pointermove', { clientX: 90, clientY: 70 });
    pointer('pointerup', { clientX: 90, clientY: 70 });
    expect(editor.getViewport().x).toBe(-1030);
  });

  it('터치 포인터는 한 손가락 이동만 한다(선택 없음)', () => {
    const { editor, pointer } = mountM2();
    editor.setViewport({ x: -100, y: -100, zoom: 1 });
    const touch = { pointerType: 'touch', pointerId: 7 };
    pointer('pointerdown', { clientX: 60, clientY: 130 }, touch);
    pointer('pointermove', { clientX: 70, clientY: 130 }, touch);
    pointer('pointerup', { clientX: 70, clientY: 130 }, touch);
    expect(editor.getViewport()).toEqual({ x: -110, y: -100, zoom: 1 });
    expect(editor.getSelection()).toEqual([]);
  });
});
