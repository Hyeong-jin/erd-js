// @vitest-environment happy-dom
// 클릭 활성화 시험 (SPEC-MDVIEW-001 M1, design.md §2~§5, AC-MDV-001·003·005·006·007(5)·009(나)·010·012).
// render-blocks.test.ts와 같은 방법이다: happy-dom에는 WebGL2가 없으므로 엔진은 가짜(createEditor 옵션)로 바꾸고,
// IntersectionObserver·ResizeObserver·requestAnimationFrame은 손으로 돌린다. 실제 엔진·스크롤·초점 이동은 e2e/click.spec.ts가 본다.
import {
  erdAdapter,
  loadSchema,
  serializeErd,
  serializeJsonSchema,
  type CreateErdOptions,
  type ErdEditor,
  type Schema,
  type Viewport,
} from '@erd-js/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STABLE_MIN_FRAMES, STABLE_TIMEOUT_MS } from '../src/activation.js';
import { renderErdBlocks, type RenderErdBlocksOptions } from '../src/render-blocks.js';

function schemaWith(table: string, type = 'INT'): Schema {
  return {
    version: 1,
    tables: [
      {
        id: table,
        physicalName: table,
        position: { x: 0, y: 0 },
        columns: [
          {
            id: `${table}.id`,
            physicalName: 'id',
            dataType: type,
            nullable: false,
            primaryKey: true,
          },
        ],
      },
    ],
    relationships: [],
    groups: [],
    subjectAreas: [],
  };
}

const textOf = (table: string, type = 'INT') => serializeErd(schemaWith(table, type));

type Listener = (value: unknown) => void;
type LoadInput = Parameters<ErdEditor['load']>[0];

/** 호출 순서 기록(모든 가짜 엔진이 함께 쓴다): "엔진 번호:함수" */
const calls: string[] = [];

/**
 * 가짜 엔진: 캔버스 하나를 붙이고, 알림을 손으로 낸다. readFrame은 frameSeq(읽기 번호 → 프레임 값)로 돌려준다.
 * 기본은 늘 같은 프레임(첫 프레임에 안정)이다
 */
class FakeEngine {
  static next = 1;
  readonly id = FakeEngine.next++;
  schema: Schema;
  viewport: Viewport = { x: 0, y: 0, zoom: 1 };
  released = false;
  frameNull = false;
  reads = 0;
  frameSeq: (read: number) => number = () => 0;
  readonly overviews: unknown[] = [];
  readonly frames: ImageData[] = [];
  readonly loads: LoadInput[] = [];
  readonly listeners = new Map<string, Set<Listener>>();
  uiRelease: (() => void) | null = null;
  constructor(
    readonly container: HTMLElement,
    readonly options: CreateErdOptions,
  ) {
    this.schema = options.schema ?? schemaWith('empty');
    container.tabIndex = 0;
    container.append(container.ownerDocument.createElement('canvas'));
  }
  emit(type: string, value?: unknown): void {
    for (const fn of [...(this.listeners.get(type) ?? [])]) fn(value);
  }
  readonly api = {
    on: (type: string, fn: Listener) => {
      const set = this.listeners.get(type) ?? new Set<Listener>();
      this.listeners.set(type, set);
      set.add(fn);
      return () => set.delete(fn);
    },
    serialize: (format: string) =>
      format === 'erd' ? serializeErd(this.schema) : serializeJsonSchema(this.schema),
    readFrame: () => {
      calls.push(`${this.id}:readFrame`);
      if (this.frameNull) return null;
      this.reads++;
      const value = this.frameSeq(this.reads);
      const frame = {
        width: 4,
        height: 2,
        data: new Uint8ClampedArray(32).fill(value),
      } as unknown as ImageData;
      this.frames.push(frame);
      return frame;
    },
    drawOverview: (rect: unknown) => {
      calls.push(`${this.id}:drawOverview(${rect === null ? 'null' : 'rect'})`);
      this.overviews.push(rect);
      return null;
    },
    getViewport: () => ({ ...this.viewport }),
    setViewport: (v: Viewport) => {
      this.viewport = { ...v };
    },
    getSelection: () => [],
    load: (input: LoadInput) => {
      this.loads.push(input);
      const read = loadSchema(input.text, erdAdapter);
      this.schema = read.schema;
      this.emit('change', { cause: 'replace' });
      return { ok: true, changed: true, errors: read.errors, findings: [] };
    },
    release: () => {
      calls.push(`${this.id}:release`);
      this.uiRelease?.();
      this.released = true;
    },
  };
}

class FakeIO {
  static instances: FakeIO[] = [];
  readonly targets = new Set<Element>();
  constructor(
    readonly callback: IntersectionObserverCallback,
    readonly options: IntersectionObserverInit | undefined,
  ) {
    FakeIO.instances.push(this);
  }
  observe(target: Element): void {
    this.targets.add(target);
  }
  unobserve(target: Element): void {
    this.targets.delete(target);
  }
  disconnect(): void {
    this.targets.clear();
  }
  fire(entries: readonly (readonly [Element, boolean])[]): void {
    this.callback(
      entries.map(
        ([target, isIntersecting]) => ({ target, isIntersecting }) as IntersectionObserverEntry,
      ),
      this as unknown as IntersectionObserver,
    );
  }
}

class FakeRO {
  static instances: FakeRO[] = [];
  readonly targets = new Set<Element>();
  constructor(readonly callback: ResizeObserverCallback) {
    FakeRO.instances.push(this);
  }
  observe(target: Element): void {
    this.targets.add(target);
  }
  unobserve(target: Element): void {
    this.targets.delete(target);
  }
  disconnect(): void {
    this.targets.clear();
  }
  fire(targets: readonly Element[]): void {
    this.callback(
      targets.map((target) => ({ target }) as ResizeObserverEntry),
      this as unknown as ResizeObserver,
    );
  }
}

let frameQueue: (FrameRequestCallback | null)[] = [];
/** 예약된 프레임을 한 차례 돌린다. 돌린 콜백 수 */
function step(): number {
  const queue = frameQueue;
  frameQueue = [];
  const live = queue.filter((f): f is FrameRequestCallback => f !== null);
  for (const f of live) f(0);
  return live.length;
}
/** 예약된 프레임을 모두 돌린다(돌리는 중 새로 예약한 것도) */
function flushFrames(limit = 1000): void {
  for (let guard = 0; guard < limit; guard++) if (step() === 0) return;
}

const engines: FakeEngine[] = [];
/** 새 엔진을 만들 때 먼저 부르는 설정(프레임 순서 등) */
let configure: (engine: FakeEngine) => void = () => {};
const createEditor = (container: HTMLElement, options: CreateErdOptions): ErdEditor => {
  const engine = new FakeEngine(container, options);
  calls.push(`${engine.id}:create`);
  configure(engine);
  engines.push(engine);
  const api = engine.api as unknown as ErdEditor;
  const release = options.ui?.(api);
  if (typeof release === 'function') engine.uiRelease = release;
  return api;
};
const live = () => engines.filter((e) => !e.released);
const engineOf = (editor: ErdEditor | null) => engines.find((e) => e.api === (editor as unknown));

function codeBlock(parent: HTMLElement, text: string): HTMLPreElement {
  const pre = document.createElement('pre');
  const code = document.createElement('code');
  code.className = 'language-erd';
  code.textContent = text;
  pre.append(code);
  parent.append(pre);
  return pre;
}

/** 자리(frame)의 화면 사각형을 정한다: 가운데가 화면 가운데에서 세로로 offset 떨어진 폭 width, 높이 100 */
function placeAt(frame: Element, offset: number, width = 100): void {
  const top = (globalThis.innerHeight || 768) / 2 + offset - 50;
  const left = (globalThis.innerWidth || 1024) / 2 - width / 2;
  Object.defineProperty(frame, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({ top, bottom: top + 100, left, right: left + width, width, height: 100 }),
  });
}

const framesIn = (root: ParentNode) => [...root.querySelectorAll<HTMLElement>('.erd-js-frame')];
const stillOf = (frame: Element) =>
  frame.querySelector<HTMLElement>('.erd-js-still') as HTMLElement;
const nameOf = (e: FakeEngine) => e.options.schema?.tables[0]?.id;

function render(root: ParentNode, options: RenderErdBlocksOptions = {}) {
  return renderErdBlocks(root, { createEditor, height: 300, activation: 'click', ...options });
}

/** 블록 이름 목록으로 블록을 만들고 자리를 offsets대로 둔다 */
function scene(
  names: readonly string[],
  offsets: readonly number[] = names.map((_, i) => i * 200),
) {
  const pres = names.map((n) => codeBlock(root, textOf(n)));
  return { pres, offsets };
}

let root: HTMLElement;
beforeEach(() => {
  document.body.replaceChildren();
  root = document.createElement('article');
  document.body.append(root);
  engines.length = 0;
  calls.length = 0;
  FakeEngine.next = 1;
  configure = () => {};
  FakeIO.instances = [];
  FakeRO.instances = [];
  frameQueue = [];
  vi.stubGlobal('IntersectionObserver', FakeIO);
  vi.stubGlobal('ResizeObserver', FakeRO);
  vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frameQueue.push(f));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => {
    frameQueue[id - 1] = null;
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('엔진 옵션 주입 (AC-MDV-010)', () => {
  it('캡처 엔진은 editor 옵션만, 활성 엔진은 active.editor를 그 위에 합친 옵션을 받고, 부착 함수는 활성 엔진에서만 한 번 불린다', () => {
    const ui = vi.fn(() => () => {});
    const { pres } = scene(['a']);
    const handle = render(root, {
      editor: { theme: 'dark', fonts: { webFonts: [] } },
      active: { editor: { readOnly: true, theme: 'light', ui } },
    });
    placeAt(framesIn(root)[0] as Element, 0);
    flushFrames();
    expect(engines).toHaveLength(1);
    const capture = engines[0] as FakeEngine;
    expect(capture.released).toBe(true);
    expect(capture.options).toEqual({
      theme: 'dark',
      fonts: { webFonts: [] },
      schema: loadSchema(textOf('a'), erdAdapter).schema,
    });
    expect('ui' in capture.options).toBe(false);
    expect('readOnly' in capture.options).toBe(false);

    expect(handle.activate(pres[0] as HTMLElement)).toBe(true);
    expect(engines).toHaveLength(2);
    const active = engines[1] as FakeEngine;
    expect(active.options).toEqual({
      theme: 'light',
      fonts: { webFonts: [] },
      readOnly: true,
      ui,
      schema: expect.objectContaining({ tables: [expect.objectContaining({ id: 'a' })] }),
    });
    expect(ui).toHaveBeenCalledTimes(1);
    expect(ui).toHaveBeenCalledWith(active.api);
  });
});

describe('기본 방식 그대로 (AC-MDV-001)', () => {
  /** 같은 장면(블록 8개, 모두 보임)에서 엔진 생성·해제·정지 이미지 호출 순서 */
  function record(options: RenderErdBlocksOptions): string[] {
    document.body.replaceChildren();
    root = document.createElement('article');
    document.body.append(root);
    engines.length = 0;
    calls.length = 0;
    FakeEngine.next = 1;
    FakeIO.instances = [];
    const names = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    names.forEach((n) => codeBlock(root, textOf(n)));
    const handle = renderErdBlocks(root, { createEditor, height: 300, ...options });
    const frames = framesIn(root);
    frames.forEach((f, i) => placeAt(f, i * 120));
    const io = FakeIO.instances.at(-1) as FakeIO;
    io.fire(frames.map((f) => [f, true] as const));
    flushFrames();
    const log = [
      `attached=${live().length}`,
      ...frames.map((f) => (stillOf(f).style.display === 'none' ? 'hidden' : 'shown')),
    ];
    io.fire(frames.slice(0, 4).map((f) => [f, false] as const));
    flushFrames();
    log.push(...frames.map((f) => (stillOf(f).querySelector('canvas') ? 'snapshot' : 'other')));
    handle.release();
    return [...calls, ...log];
  }

  it("activation을 주지 않은 호출과 'visible'을 준 호출의 기록이 같고, 붙은 엔진은 기본 상한 6개다", () => {
    const absent = record({});
    const visible = record({ activation: 'visible' });
    expect(visible).toEqual(absent);
    expect(absent).toContain('attached=6');
    // 클릭 방식이 아니면 activate는 false
    const pre = codeBlock(root, textOf('z'));
    expect(renderErdBlocks(pre.parentElement as HTMLElement, { createEditor }).activate(pre)).toBe(
      false,
    );
  });
});

/** 블록 하나의 캡처가 끝날 때까지(그 엔진이 해제될 때까지) 프레임을 돌린다 */
function runCapture(): void {
  for (let guard = 0; guard < 1000; guard++) {
    const before = engines.length;
    if (step() === 0) return;
    const created = engines.length > before;
    if (!created && engines.length > 0 && engines.every((e) => e.released)) return;
  }
}

describe('캡처 대기열 (AC-MDV-005)', () => {
  const OFFSETS = [300, 0, 900, 100, 600, 1200];
  const NAMES = ['b1', 'b2', 'b3', 'b4', 'b5', 'b6'];

  it('(1) 화면 가운데에 가까운 블록부터 하나씩 찍고, 엔진은 늘 1개 이하이며 그 블록 캡처 뒤 해제된다', () => {
    scene(NAMES);
    render(root);
    framesIn(root).forEach((f, i) => placeAt(f, OFFSETS[i] as number));
    let maxLive = 0;
    for (let guard = 0; guard < 1000 && step() > 0; guard++) {
      maxLive = Math.max(maxLive, live().length);
    }
    expect(engines.map(nameOf)).toEqual(['b2', 'b4', 'b1', 'b5', 'b3', 'b6']);
    expect(maxLive).toBe(1);
    expect(engines.every((e) => e.released)).toBe(true);
    // 다음 엔진을 만들기 전에 앞 엔진을 해제했다
    for (let i = 1; i < engines.length; i++) {
      expect(calls.indexOf(`${i}:release`)).toBeLessThan(calls.indexOf(`${i + 1}:create`));
    }
    // 모든 블록이 이미지를 보인다
    expect(framesIn(root).every((f) => stillOf(f).querySelector('canvas') !== null)).toBe(true);
  });

  it('(2) 다음 블록은 고르는 순간의 위치로 정한다: 캡처 둘 뒤 B6이 가장 가까워지면 셋째는 B6이다', () => {
    scene(NAMES);
    render(root);
    const frames = framesIn(root);
    frames.forEach((f, i) => placeAt(f, OFFSETS[i] as number));
    runCapture();
    runCapture();
    expect(engines.map(nameOf)).toEqual(['b2', 'b4']);
    placeAt(frames[5] as Element, 0);
    placeAt(frames[0] as Element, 2000);
    runCapture();
    expect(engines.map(nameOf)).toEqual(['b2', 'b4', 'b6']);
  });

  it('(3) 찍은 블록에 updateBlock이 오면 대기열로 돌아가고, 새 이미지가 나올 때까지 앞 이미지를 보이며, 다음 캡처는 새 원문으로 한다', () => {
    const { pres } = scene(['b1']);
    const handle = render(root);
    const frame = framesIn(root)[0] as HTMLElement;
    placeAt(frame, 0);
    flushFrames();
    expect(engines).toHaveLength(1);
    const before = stillOf(frame).querySelector('canvas');
    expect(before).not.toBeNull();
    expect(handle.updateBlock(pres[0] as HTMLElement, textOf('b1', 'TEXT'))).toBe(true);
    // 앞 이미지 그대로
    expect(stillOf(frame).querySelector('canvas')).toBe(before);
    flushFrames();
    expect(engines).toHaveLength(2);
    expect(engines[1]?.options.schema?.tables[0]?.columns[0]?.dataType).toBe('TEXT');
    expect(stillOf(frame).querySelector('canvas')).not.toBeNull();
  });

  it('(4) 찍은 블록의 자리 CSS 크기가 바뀌면 대기열로 돌아간다', () => {
    scene(['b1', 'b2']);
    render(root);
    const frames = framesIn(root);
    frames.forEach((f, i) => placeAt(f, i * 200));
    flushFrames();
    expect(engines.map(nameOf)).toEqual(['b1', 'b2']);
    placeAt(frames[1] as Element, 200, 300);
    const ro = FakeRO.instances.at(-1) as FakeRO;
    expect(ro.targets.has(frames[1] as Element)).toBe(true);
    ro.fire([frames[0] as Element, frames[1] as Element]);
    flushFrames();
    expect(engines.map(nameOf)).toEqual(['b1', 'b2', 'b2']);
  });
});

describe('안정 프레임 규칙 (AC-MDV-006, design.md §3.3)', () => {
  it('상수: 최소 프레임 수는 2 이상, 시간 상한은 3,000 ms 이하', () => {
    expect(STABLE_MIN_FRAMES).toBeGreaterThanOrEqual(2);
    expect(STABLE_TIMEOUT_MS).toBeGreaterThan(0);
    expect(STABLE_TIMEOUT_MS).toBeLessThanOrEqual(3000);
  });

  it('첫 읽기만 다른 엔진은 max(m, 3)번째 읽기에서 판정하고, 판정 뒤 drawOverview(null), 그다음 읽기(B)를 이미지로 쓰고 해제한다', () => {
    configure = (e) => {
      e.frameSeq = (read) => (read === 1 ? 1 : 2);
    };
    scene(['a']);
    render(root);
    placeAt(framesIn(root)[0] as Element, 0);
    flushFrames();
    const k = Math.max(STABLE_MIN_FRAMES, 3);
    expect(calls).toEqual([
      '1:create',
      ...Array.from({ length: k }, () => '1:readFrame'),
      '1:drawOverview(null)',
      '1:readFrame',
      '1:release',
    ]);
    const engine = engines[0] as FakeEngine;
    expect(engine.frames).toHaveLength(k + 1);
    expect(engine.frames.at(-1)?.data[0]).toBe(2);
  });

  it('늘 다른 프레임을 돌려주는 엔진은 시간 상한이 지난 뒤 판정한다', () => {
    let clock = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    configure = (e) => {
      e.frameSeq = (read) => read;
    };
    scene(['a']);
    render(root);
    placeAt(framesIn(root)[0] as Element, 0);
    const reads: number[] = [];
    for (let guard = 0; guard < 1000; guard++) {
      clock += 100;
      if (step() === 0) break;
      const e = engines[0];
      if (e && !e.released) reads.push(clock);
    }
    const engine = engines[0] as FakeEngine;
    expect(engine.released).toBe(true);
    const created = calls.indexOf('1:create');
    const overview = calls.indexOf('1:drawOverview(null)');
    const before = calls.slice(created, overview).filter((c) => c === '1:readFrame').length;
    // 부착 뒤 첫 읽기가 100 ms 뒤이므로 시간 상한에 닿는 읽기는 T / 100번째다
    expect(before).toBe(Math.ceil(STABLE_TIMEOUT_MS / 100));
    expect(calls.slice(overview)).toEqual(['1:drawOverview(null)', '1:readFrame', '1:release']);
  });
});

describe('엔진 수와 대기열 멈춤 (AC-MDV-003 단위)', () => {
  it('maxEngines 1이면 활성 블록이 있는 동안 캡처가 멈추고, 비활성화 뒤 이어진다. 엔진은 늘 1개 이하다', () => {
    const { pres } = scene(['b1', 'b2', 'b3', 'b4']);
    const handle = render(root, { maxEngines: 1 });
    framesIn(root).forEach((f, i) => placeAt(f, i * 200));
    runCapture();
    expect(engines.map(nameOf)).toEqual(['b1']);
    expect(handle.activate(pres[0] as HTMLElement)).toBe(true);
    let maxLive = live().length;
    for (let i = 0; i < 50; i++) {
      step();
      maxLive = Math.max(maxLive, live().length);
    }
    // 활성 엔진 하나뿐, 캡처는 멈췄다
    expect(engines.map(nameOf)).toEqual(['b1', 'b1']);
    expect(handle.activeBlock()).toBe(pres[0]);
    handle.deactivate();
    expect(handle.activeBlock()).toBeNull();
    for (let guard = 0; guard < 1000 && step() > 0; guard++) {
      maxLive = Math.max(maxLive, live().length);
    }
    expect(engines.map(nameOf)).toEqual(['b1', 'b1', 'b2', 'b3', 'b4']);
    expect(maxLive).toBe(1);
  });

  it('기본 상한이면 활성 1 + 캡처 1까지 함께 둔다(2개 이하)', () => {
    const { pres } = scene(['b1', 'b2', 'b3']);
    const handle = render(root);
    framesIn(root).forEach((f, i) => placeAt(f, i * 200));
    handle.activate(pres[2] as HTMLElement);
    let maxLive = 0;
    for (let guard = 0; guard < 1000 && step() > 0; guard++) {
      maxLive = Math.max(maxLive, live().length);
    }
    expect(maxLive).toBe(2);
    expect(live().map(nameOf)).toEqual(['b3']);
    expect(engines.filter((e) => nameOf(e) !== 'b3').map(nameOf)).toEqual(['b1', 'b2']);
  });
});

const key = (target: EventTarget, k: string) => {
  const event = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
};
const pointerDown = (target: EventTarget) =>
  target.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, composed: true }));

/** 블록 넷을 모두 찍은 장면 */
function captured(options: RenderErdBlocksOptions = {}) {
  const { pres } = scene(['b1', 'b2', 'b3', 'b4']);
  const handle = render(root, options);
  const frames = framesIn(root);
  frames.forEach((f, i) => placeAt(f, i * 200));
  flushFrames();
  return { pres, handle, frames };
}

describe('활성화와 비활성화 (AC-MDV-004·007, design.md §4.1·§4.2)', () => {
  it('이미지를 누르면 그 블록에 엔진을 붙이고 엔진 컨테이너에 초점을 준다. Enter·Space도 같다', () => {
    const { pres, handle, frames } = captured();
    stillOf(frames[1] as Element).click();
    expect(handle.activeBlock()).toBe(pres[1]);
    const first = engineOf(handle.editorOf(pres[1] as HTMLElement)) as FakeEngine;
    expect(document.activeElement).toBe(first.container);
    expect(stillOf(frames[1] as Element).style.display).toBe('none');

    const enter = key(stillOf(frames[2] as Element), 'Enter');
    expect(enter.defaultPrevented).toBe(true);
    expect(handle.activeBlock()).toBe(pres[2]);
    // 앞 블록을 먼저 뗐다
    const second = engineOf(handle.editorOf(pres[2] as HTMLElement)) as FakeEngine;
    expect(calls.indexOf(`${first.id}:release`)).toBeLessThan(calls.indexOf(`${second.id}:create`));
    expect(first.released).toBe(true);

    key(stillOf(frames[3] as Element), ' ');
    expect(handle.activeBlock()).toBe(pres[3]);
    expect(live()).toHaveLength(1);
  });

  it('다시 붙일 때 보관한 화면 위치를 되살린다', () => {
    const { pres, handle } = captured();
    handle.activate(pres[0] as HTMLElement);
    const engine = engineOf(handle.editorOf(pres[0] as HTMLElement)) as FakeEngine;
    engine.viewport = { x: 40, y: 30, zoom: 1.5 };
    handle.deactivate();
    handle.activate(pres[0] as HTMLElement);
    expect(handle.editorOf(pres[0] as HTMLElement)?.getViewport()).toEqual({
      x: 40,
      y: 30,
      zoom: 1.5,
    });
  });

  it('막히지 않은 Esc는 비활성화하고 이미지에 초점을 돌린다. 비활성화 이미지는 drawOverview(null) 뒤에 읽는다', () => {
    const { pres, handle, frames } = captured();
    handle.activate(pres[0] as HTMLElement);
    const engine = engineOf(handle.editorOf(pres[0] as HTMLElement)) as FakeEngine;
    calls.length = 0;
    const esc = key(engine.container, 'Escape');
    expect(esc.defaultPrevented).toBe(true);
    expect(handle.activeBlock()).toBeNull();
    expect(engine.released).toBe(true);
    expect(calls).toEqual([
      `${engine.id}:drawOverview(null)`,
      `${engine.id}:readFrame`,
      `${engine.id}:release`,
    ]);
    const still = stillOf(frames[0] as Element);
    expect(document.activeElement).toBe(still);
    expect(still.style.display).not.toBe('none');
    expect(still.querySelector('canvas')).not.toBeNull();
  });

  it('엔진이 처리해 막은 Esc(선택 해제 등)는 비활성화하지 않는다 (AC-MDV-007 (1)·(5))', () => {
    const { pres, handle } = captured();
    handle.activate(pres[0] as HTMLElement);
    const engine = engineOf(handle.editorOf(pres[0] as HTMLElement)) as FakeEngine;
    const stop = (e: Event) => e.preventDefault();
    engine.container.addEventListener('keydown', stop);
    key(engine.container, 'Escape');
    expect(handle.activeBlock()).toBe(pres[0]);
    engine.container.removeEventListener('keydown', stop);
    // 다른 키는 무시한다
    key(engine.container, 'a');
    expect(handle.activeBlock()).toBe(pres[0]);
  });

  it('자리 밖을 누르면 비활성화하고 초점은 옮기지 않는다. 자리 안을 누르면 그대로다', () => {
    const { pres, handle, frames } = captured();
    const outside = document.createElement('button');
    document.body.append(outside);
    handle.activate(pres[0] as HTMLElement);
    const engine = engineOf(handle.editorOf(pres[0] as HTMLElement)) as FakeEngine;
    pointerDown(engine.container);
    expect(handle.activeBlock()).toBe(pres[0]);
    outside.focus();
    pointerDown(outside);
    expect(handle.activeBlock()).toBeNull();
    expect(document.activeElement).toBe(outside);
    expect(stillOf(frames[0] as Element).querySelector('canvas')).not.toBeNull();
  });

  it('손잡이 activate의 focus: false는 줄 안 활성화·크게 보기 열기 모두 초점을 옮기지 않고, 기본값은 옮긴다 (AC-MDV-004 (5))', () => {
    const { pres, handle, frames } = captured();
    const still2 = stillOf(frames[1] as Element);
    still2.focus();
    expect(document.activeElement).toBe(still2);
    expect(handle.activate(pres[0] as HTMLElement, { expanded: true, focus: false })).toBe(true);
    expect(handle.activeBlock()).toBe(pres[0]);
    expect(handle.isExpanded()).toBe(true);
    expect(document.activeElement).toBe(still2);

    expect(handle.activate(pres[1] as HTMLElement)).toBe(true);
    const second = engineOf(handle.editorOf(pres[1] as HTMLElement)) as FakeEngine;
    expect(document.activeElement).toBe(second.container);
  });

  it('이미 활성인 블록에 focus: false로 activate하면 초점을 옮기지 않고 크게 보기만 연다', () => {
    const { pres, handle } = captured();
    const outside = document.createElement('button');
    document.body.append(outside);
    handle.activate(pres[0] as HTMLElement);
    outside.focus();
    expect(handle.activate(pres[0] as HTMLElement, { focus: false })).toBe(true);
    expect(document.activeElement).toBe(outside);
    expect(handle.activate(pres[0] as HTMLElement, { expanded: true, focus: false })).toBe(true);
    expect(handle.isExpanded()).toBe(true);
    expect(document.activeElement).toBe(outside);
  });

  it('release 뒤에는 누름·키·문서 누름에 반응하지 않는다', () => {
    const { pres, handle, frames } = captured();
    handle.activate(pres[0] as HTMLElement);
    const still = stillOf(frames[1] as Element);
    handle.release();
    still.click();
    key(still, 'Enter');
    pointerDown(document.body);
    expect(live()).toHaveLength(0);
    expect(handle.activate(pres[1] as HTMLElement)).toBe(false);
  });
});

const expandButton = (frame: Element) =>
  frame.querySelector<HTMLButtonElement>('button[data-erd-js-control="expand"]');
const closeButton = (frame: Element) =>
  frame.querySelector<HTMLButtonElement>('button[data-erd-js-control="close"]');
const backdrop = () => document.querySelector<HTMLElement>('[data-erd-js-backdrop]');
const visible = (el: HTMLElement | null) => el !== null && el.style.display !== 'none';

describe('크게 보기 (AC-MDV-011 단위, design.md §4.3)', () => {
  it('크게 보기 단추는 같은 엔진을 화면을 덮는 모달 보기로 보이고, 자리 표시 요소가 문서 높이를 지킨다', () => {
    const { pres, handle, frames } = captured();
    const frame = frames[0] as HTMLElement;
    handle.activate(pres[0] as HTMLElement);
    const engine = engineOf(handle.editorOf(pres[0] as HTMLElement)) as FakeEngine;
    expect(frame.getAttribute('data-erd-js-view')).toBe('inline');
    expect(visible(expandButton(frame))).toBe(true);
    expect(visible(closeButton(frame))).toBe(false);
    expect(handle.isExpanded()).toBe(false);

    expandButton(frame)?.click();
    expect(handle.isExpanded()).toBe(true);
    expect(frame.getAttribute('data-erd-js-view')).toBe('expanded');
    expect(frame.getAttribute('role')).toBe('dialog');
    expect(frame.getAttribute('aria-modal')).toBe('true');
    expect(frame.getAttribute('aria-label')).toBe('ERD 크게 보기');
    expect(frame.style.position).toBe('fixed');
    const holder = frame.previousElementSibling as HTMLElement;
    expect(holder.getAttribute('data-erd-js-placeholder')).not.toBeNull();
    expect(holder.style.height).toBe('300px');
    expect(backdrop()).not.toBeNull();
    expect(visible(closeButton(frame))).toBe(true);
    expect(visible(expandButton(frame))).toBe(false);
    // 새 엔진 없음, 같은 엔진
    expect(engines.filter((e) => !e.released)).toEqual([engine]);
    expect(document.activeElement).toBe(engine.container);

    closeButton(frame)?.click();
    expect(handle.isExpanded()).toBe(false);
    expect(handle.activeBlock()).toBe(pres[0]);
    expect(frame.getAttribute('data-erd-js-view')).toBe('inline');
    expect(frame.hasAttribute('role')).toBe(false);
    expect(frame.style.position).toBe('relative');
    expect(frame.style.height).toBe('300px');
    expect(document.querySelector('[data-erd-js-placeholder]')).toBeNull();
    expect(backdrop()).toBeNull();
    expect(engine.released).toBe(false);
  });

  it('배경 누름과 막히지 않은 Esc는 크게 보기만 닫는다(비활성화하지 않는다)', () => {
    const { pres, handle, frames } = captured();
    handle.activate(pres[0] as HTMLElement, { expanded: true });
    expect(handle.isExpanded()).toBe(true);
    const engine = engineOf(handle.editorOf(pres[0] as HTMLElement)) as FakeEngine;
    // 배경은 "밖"이 아니다
    pointerDown(backdrop() as HTMLElement);
    expect(handle.activeBlock()).toBe(pres[0]);
    backdrop()?.click();
    expect(handle.isExpanded()).toBe(false);
    expect(handle.activeBlock()).toBe(pres[0]);

    expandButton(frames[0] as Element)?.click();
    const esc = key(engine.container, 'Escape');
    expect(esc.defaultPrevented).toBe(true);
    expect(handle.isExpanded()).toBe(false);
    expect(handle.activeBlock()).toBe(pres[0]);
    key(engine.container, 'Escape');
    expect(handle.activeBlock()).toBeNull();
  });

  it('크게 보기 중에 비활성화하면 먼저 닫고 뗀다. 다른 블록 활성화도 같다', () => {
    const { pres, handle, frames } = captured();
    handle.activate(pres[0] as HTMLElement, { expanded: true });
    handle.activate(pres[1] as HTMLElement);
    expect(handle.isExpanded()).toBe(false);
    expect(backdrop()).toBeNull();
    expect((frames[0] as HTMLElement).style.position).toBe('relative');
    expect(expandButton(frames[0] as Element)).toBeNull();
    handle.activate(pres[1] as HTMLElement, { expanded: true });
    expect(handle.isExpanded()).toBe(true);
    handle.deactivate();
    expect(handle.isExpanded()).toBe(false);
    expect(document.querySelector('[data-erd-js-placeholder]')).toBeNull();
  });

  it('열고 닫을 때 엔진이 새 크기를 반영한 뒤 화면 위치 값을 그대로 되살린다(크기 변화가 화면 위치를 옮기지 않는다)', () => {
    const { pres, handle, frames } = captured();
    handle.activate(pres[0] as HTMLElement);
    const engine = engineOf(handle.editorOf(pres[0] as HTMLElement)) as FakeEngine;
    engine.viewport = { x: 10, y: 20, zoom: 1.5 };
    const before = FakeRO.instances.length;
    expandButton(frames[0] as Element)?.click();
    // 엔진의 크기 반영(가운데 유지)을 흉내 낸 뒤 크기 알림이 온다
    engine.viewport = { x: -50, y: 200, zoom: 1.5 };
    const opened = FakeRO.instances.slice(before);
    expect(opened.length).toBeGreaterThan(0);
    for (const ro of opened) ro.fire([engine.container]);
    expect(engine.viewport).toEqual({ x: 10, y: 20, zoom: 1.5 });
    engine.viewport = { x: 1, y: 2, zoom: 2 };
    const mid = FakeRO.instances.length;
    closeButton(frames[0] as Element)?.click();
    engine.viewport = { x: 99, y: -99, zoom: 2 };
    for (const ro of FakeRO.instances.slice(mid)) ro.fire([engine.container]);
    expect(engine.viewport).toEqual({ x: 1, y: 2, zoom: 2 });
    // 한 번만 되살린다
    engine.viewport = { x: 5, y: 5, zoom: 1 };
    for (const ro of FakeRO.instances.slice(mid)) ro.fire([engine.container]);
    expect(engine.viewport).toEqual({ x: 5, y: 5, zoom: 1 });
  });

  it('active.expandable이 false면 크게 보기 단추를 두지 않는다', () => {
    const { pres, handle, frames } = captured({ active: { expandable: false } });
    handle.activate(pres[0] as HTMLElement);
    expect(expandButton(frames[0] as Element)).toBeNull();
    expect(handle.activate(pres[0] as HTMLElement, { expanded: true })).toBe(true);
    expect(handle.isExpanded()).toBe(false);
  });
});

// SPEC-UI-002 M5: 줄 안 숨김은 core 공개 속성 data-erd-ui-hide(SPEC-UI-002 design.md §6.1)를 블록 틀에 다는 것으로 한다.
// 패키지는 스타일 요소를 넣지 않는다. 실제 숨김(계산된 display)은 e2e AC-MDV-013 (가)가 실제 erdUi로 본다
describe('AC-UIH-020 줄 안 숨김 속성 (REQ-UIH-019, SPEC-UI-002 design.md §6.1)', () => {
  const HIDE = 'data-erd-ui-hide';

  it('줄 안에서 블록 틀의 data-erd-ui-hide가 hideInline 목록(형식이 틀린 이름은 버림)이고, 크게 보기에서 없고, 닫으면 다시 있고, 비활성화 뒤 없다', () => {
    const { pres, handle, frames } = captured({
      active: { hideInline: ['inspector', 'minimap', 'x"}a{'] },
    });
    const frame = frames[0] as HTMLElement;
    handle.activate(pres[0] as HTMLElement);
    expect(frame.getAttribute(HIDE)).toBe('inspector minimap');
    // 다른 블록 틀에는 달지 않는다(속성은 그 블록 에디터만 담은 틀에 단다)
    expect(frames[1]?.getAttribute(HIDE)).toBeNull();
    expandButton(frame)?.click();
    expect(handle.isExpanded()).toBe(true);
    expect(frame.hasAttribute(HIDE)).toBe(false);
    closeButton(frame)?.click();
    expect(handle.isExpanded()).toBe(false);
    expect(frame.getAttribute(HIDE)).toBe('inspector minimap');
    handle.deactivate();
    expect(frame.hasAttribute(HIDE)).toBe(false);
    // 패키지는 스타일 요소를 넣지 않는다
    expect(document.querySelectorAll('style')).toHaveLength(0);
  });

  it('크게 보기로 바로 열면 속성이 없고, 닫으면 생긴다. 다른 블록을 활성화하면 앞 블록 틀에서 뗀다', () => {
    const { pres, handle, frames } = captured({ active: { hideInline: ['minimap'] } });
    handle.activate(pres[1] as HTMLElement, { expanded: true });
    expect(frames[1]?.hasAttribute(HIDE)).toBe(false);
    handle.activate(pres[1] as HTMLElement);
    expect(handle.isExpanded()).toBe(true);
    closeButton(frames[1] as Element)?.click();
    expect(frames[1]?.getAttribute(HIDE)).toBe('minimap');
    handle.activate(pres[2] as HTMLElement);
    expect(frames[1]?.hasAttribute(HIDE)).toBe(false);
    expect(frames[2]?.getAttribute(HIDE)).toBe('minimap');
  });

  it('부품을 붙이는 순간(활성 엔진의 ui 부착 함수가 불릴 때) 블록 틀에 이미 속성이 있다', () => {
    const seen: (string | null)[] = [];
    const { pres, handle, frames } = captured({
      active: {
        hideInline: ['inspector', 'minimap'],
        editor: {
          ui: () => {
            seen.push(frames[0]?.getAttribute(HIDE) ?? null);
            return () => {};
          },
        },
      },
    });
    stillOf(frames[0] as Element).click();
    expect(handle.activeBlock()).toBe(pres[0]);
    expect(seen).toEqual(['inspector minimap']);
  });

  it('hideInline이 없거나 맞는 이름이 없으면 활성 블록에도 속성을 달지 않는다. 손잡이마다 자기 목록을 쓴다', () => {
    const { pres, handle, frames } = captured({ active: { hideInline: ['x"}a{', ''] } });
    handle.activate(pres[0] as HTMLElement);
    expect(frames[0]?.hasAttribute(HIDE)).toBe(false);
    handle.deactivate();
    const second = document.createElement('div');
    document.body.append(second);
    const otherPre = codeBlock(second, textOf('z'));
    const other = render(second, { active: { hideInline: ['toolbar'] } });
    const otherFrame = framesIn(second)[0] as HTMLElement;
    placeAt(otherFrame, 0);
    flushFrames();
    expect(other.activate(otherPre)).toBe(true);
    expect(otherFrame.getAttribute(HIDE)).toBe('toolbar');
    expect(document.querySelectorAll('style')).toHaveLength(0);
  });
});

describe('이미지 버튼과 단추 접근성 (AC-MDV-012 단위, design.md §4.4)', () => {
  it('이미지는 블록 번호와 "열기"가 든 이름의 버튼이고, 단추·대화 상자도 이름을 가진다. 문구는 호스트가 바꾼다', () => {
    const { pres, handle, frames } = captured();
    const still = stillOf(frames[0] as Element);
    expect(still.getAttribute('role')).toBe('button');
    expect(still.tabIndex).toBe(0);
    expect(still.getAttribute('aria-label')).toBe('ERD 블록 1 — 눌러서 열기');
    expect(stillOf(frames[3] as Element).getAttribute('aria-label')).toBe(
      'ERD 블록 4 — 눌러서 열기',
    );
    expect(still.querySelector('canvas')?.getAttribute('aria-hidden')).toBe('true');
    handle.activate(pres[0] as HTMLElement);
    expect(expandButton(frames[0] as Element)?.getAttribute('aria-label')).toBe('크게 보기');
    expect(closeButton(frames[0] as Element)?.getAttribute('aria-label')).toBe('닫기');
    expect(expandButton(frames[0] as Element)?.type).toBe('button');
  });

  it('labels로 바꾼 문구를 쓴다', () => {
    const { pres, handle, frames } = captured({
      labels: {
        image: 'ERD block {n} — press to open',
        expand: 'Expand',
        close: 'Close',
        dialog: 'ERD expanded view',
      },
    });
    expect(stillOf(frames[1] as Element).getAttribute('aria-label')).toBe(
      'ERD block 2 — press to open',
    );
    handle.activate(pres[1] as HTMLElement, { expanded: true });
    expect(expandButton(frames[1] as Element)?.getAttribute('aria-label')).toBe('Expand');
    expect(closeButton(frames[1] as Element)?.getAttribute('aria-label')).toBe('Close');
    expect(frames[1]?.getAttribute('aria-label')).toBe('ERD expanded view');
  });

  it('기본 방식에서는 이미지에 버튼 속성을 달지 않는다', () => {
    codeBlock(root, textOf('a'));
    renderErdBlocks(root, { createEditor });
    const still = stillOf(framesIn(root)[0] as Element);
    expect(still.hasAttribute('role')).toBe(false);
    expect(still.hasAttribute('tabindex')).toBe(false);
  });
});

describe('실패 경로 (AC-MDV-009 (나))', () => {
  it('엔진을 만들 수 없는 블록은 원문과 오류 목록을 보이고 대기열에서 빠지며, 다른 블록의 캡처는 이어진다. 누를 수 없다', () => {
    const { pres } = scene(['b1', 'bad', 'b3']);
    const handle = render(root, {
      createEditor: (container, options) => {
        if (options.schema?.tables[0]?.id === 'bad') throw new Error('읽을 수 없음');
        return createEditor(container, options);
      },
    });
    framesIn(root).forEach((f, i) => placeAt(f, i * 200));
    flushFrames();
    expect(handle.stateOf(pres[1] as HTMLElement)).toBe('unsupported');
    expect((pres[1] as HTMLElement).style.display).toBe('');
    expect(pres[1]?.previousElementSibling?.textContent).toContain('읽을 수 없음');
    expect(engines.map(nameOf)).toEqual(['b1', 'b3']);
    expect(handle.activate(pres[1] as HTMLElement)).toBe(false);
    expect(engines).toHaveLength(2);
  });
});

describe('캡처와 활성화가 겹칠 때', () => {
  /** 늘 다른 프레임(시간 상한까지 캡처가 이어진다) */
  const slow = () => {
    configure = (e) => {
      e.frameSeq = (read) => read;
    };
  };

  it('캡처 중인 블록을 활성화하면 캡처 엔진을 떼고 활성 옵션으로 새로 붙인다', () => {
    slow();
    const ui = vi.fn(() => () => {});
    const { pres } = scene(['a', 'b']);
    const handle = render(root, { active: { editor: { ui } } });
    framesIn(root).forEach((f, i) => placeAt(f, i * 200));
    step();
    step();
    const capture = engines[0] as FakeEngine;
    expect(nameOf(capture)).toBe('a');
    expect(capture.released).toBe(false);
    expect(handle.activate(pres[0] as HTMLElement)).toBe(true);
    expect(capture.released).toBe(true);
    const active = engines[1] as FakeEngine;
    expect(nameOf(active)).toBe('a');
    expect(active.options.ui).toBe(ui);
    expect(ui).toHaveBeenCalledTimes(1);
  });

  it('상한 1이면 다른 블록 캡처를 그만두고(대기열로 되돌리고) 활성화한다', () => {
    slow();
    const { pres } = scene(['a', 'b']);
    const handle = render(root, { maxEngines: 1 });
    framesIn(root).forEach((f, i) => placeAt(f, i * 200));
    step();
    step();
    expect(nameOf(engines[0] as FakeEngine)).toBe('a');
    handle.activate(pres[1] as HTMLElement);
    expect(live().map(nameOf)).toEqual(['b']);
    handle.deactivate();
    flushFrames();
    // a는 다시 찍혔다
    expect(engines.map(nameOf)).toEqual(['a', 'b', 'a']);
  });

  it('release는 진행 중인 캡처를 멈추고 엔진을 해제한다', () => {
    slow();
    scene(['a']);
    const handle = render(root);
    placeAt(framesIn(root)[0] as Element, 0);
    step();
    step();
    handle.release();
    flushFrames();
    expect(engines).toHaveLength(1);
    expect(engines[0]?.released).toBe(true);
  });

  it('캡처 엔진이 복원 시간 상한으로 떼어지면 그 캡처를 끝내고 다음 블록으로 간다', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    slow();
    scene(['a', 'b']);
    render(root, { restoreTimeoutMs: 100 });
    framesIn(root).forEach((f, i) => placeAt(f, i * 200));
    step();
    step();
    const first = engines[0] as FakeEngine;
    first.emit('contextlost');
    vi.advanceTimersByTime(100);
    vi.useRealTimers();
    expect(first.released).toBe(true);
    flushFrames();
    expect(engines.map(nameOf)).toEqual(['a', 'b']);
  });

  it('엔진을 붙일 수 없으면(캔버스 없음) activate는 false이고 블록은 미지원이 된다', () => {
    const { pres } = scene(['a']);
    const handle = render(root, {
      createEditor: (container, options) => {
        const api = createEditor(container, options);
        container.replaceChildren();
        return api;
      },
    });
    expect(handle.activate(pres[0] as HTMLElement)).toBe(false);
    expect(handle.activeBlock()).toBeNull();
    expect(handle.stateOf(pres[0] as HTMLElement)).toBe('unsupported');
  });

  it('이미 활성인 블록을 다시 활성화하면 초점을 엔진으로 옮기거나 크게 보기를 연다. 이미지에서 다른 키는 무시한다', () => {
    const { pres, handle, frames } = captured();
    handle.activate(pres[0] as HTMLElement);
    const engine = engineOf(handle.editorOf(pres[0] as HTMLElement)) as FakeEngine;
    (document.body as HTMLElement).focus();
    expect(handle.activate(pres[0] as HTMLElement)).toBe(true);
    expect(document.activeElement).toBe(engine.container);
    expect(handle.activate(pres[0] as HTMLElement, { expanded: true })).toBe(true);
    expect(handle.isExpanded()).toBe(true);
    expect(live()).toHaveLength(1);
    const k = key(stillOf(frames[1] as Element), 'a');
    expect(k.defaultPrevented).toBe(false);
    expect(handle.activeBlock()).toBe(pres[0]);
    // 활성 블록에는 updateBlock이 외부 교체로 간다(대기열에 넣지 않는다)
    expect(handle.updateBlock(pres[0] as HTMLElement, textOf('a', 'TEXT'))).toBe(true);
    expect(engine.loads).toHaveLength(1);
  });

  it('ResizeObserver가 없어도 크게 보기가 열고 닫힌다', () => {
    vi.stubGlobal('ResizeObserver', undefined);
    const { pres, handle, frames } = captured();
    handle.activate(pres[0] as HTMLElement, { expanded: true });
    expect(handle.isExpanded()).toBe(true);
    closeButton(frames[0] as Element)?.click();
    expect(handle.isExpanded()).toBe(false);
  });
});

describe('캡처 중 컨텍스트 손실', () => {
  it('캡처 엔진이 손실·복원 알림을 내도 블록은 계속 원문·이미지를 보인다(가려지지 않는다)', () => {
    configure = (e) => {
      e.frameSeq = (read) => read;
    };
    scene(['a']);
    render(root);
    const frame = framesIn(root)[0] as HTMLElement;
    placeAt(frame, 0);
    step();
    const engine = engines[0] as FakeEngine;
    expect(engine.released).toBe(false);
    expect(stillOf(frame).style.display).not.toBe('none');
    engine.emit('contextlost');
    engine.emit('contextrestored');
    expect(stillOf(frame).style.display).not.toBe('none');
  });
});

describe('활성 블록의 컨텍스트 손실 (REQ-MDV-009, AC-UI-016 경로)', () => {
  it('손실이면 덮개를 걸고 복원이면 같은 엔진을 다시 보인다. 복원 대기 시간 상한을 넘으면 비활성이 된다', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { pres, handle, frames } = captured({ restoreTimeoutMs: 1000 });
    handle.activate(pres[0] as HTMLElement);
    const engine = engineOf(handle.editorOf(pres[0] as HTMLElement)) as FakeEngine;
    const still = stillOf(frames[0] as Element);
    engine.emit('contextlost');
    expect(still.style.display).not.toBe('none');
    engine.emit('contextrestored');
    expect(still.style.display).toBe('none');
    expect(handle.editorOf(pres[0] as HTMLElement)).toBe(engine.api);
    engine.emit('contextlost');
    vi.advanceTimersByTime(1000);
    vi.useRealTimers();
    expect(engine.released).toBe(true);
    expect(handle.activeBlock()).toBeNull();
    expect(handle.activate(pres[0] as HTMLElement)).toBe(true);
  });
});
