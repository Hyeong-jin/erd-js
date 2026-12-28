// @vitest-environment happy-dom
// 이미지 캐시 시험 (SPEC-MDVIEW-001 M2, design.md §6, AC-MDV-014 (가)·015 (가)·016).
// activation.test.ts와 같은 방법(가짜 엔진, 손으로 돌리는 IntersectionObserver·ResizeObserver·requestAnimationFrame)에,
// 2D 캔버스 인코더·해독기를 가짜로 둔다: happy-dom에는 2D 컨텍스트가 없으므로 getContext('2d')·toBlob·createImageBitmap·Image를
// 바꿔, 캔버스마다 픽셀(가로·세로·바이트)을 기록하고 "PNG"는 [가로, 세로, 바이트…]를 담은 image/png Blob으로 만든다.
// 실제 무손실 비교·스크롤·메모리는 e2e/cache.spec.ts가 본다.
import { serializeErd, type CreateErdOptions, type ErdEditor, type Schema } from '@erd-js/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  renderErdBlocks,
  blockRecords,
  type RenderErdBlocksOptions,
} from '../src/render-blocks.js';
import { cacheKey, fitsFrame, type ErdImageStore } from '../src/still-cache.js';
import { a0, a0Plus } from '../../core/test/support/area-schema.js';

function schemaOf(names: readonly string[], positioned = true): Schema {
  return {
    version: 1,
    tables: names.map((name, i) => ({
      id: name,
      physicalName: name,
      ...(positioned ? { position: { x: i * 300, y: 0 } } : {}),
      columns: [
        {
          id: `${name}.id`,
          physicalName: 'id',
          dataType: 'INT',
          nullable: false,
          primaryKey: true,
        },
      ],
    })),
    relationships: [],
    groups: [],
    subjectAreas: [],
  };
}
const textOf = (name: string, positioned = true) => serializeErd(schemaOf([name], positioned));

// ── 가짜 2D 캔버스 ──
interface Pixels {
  width: number;
  height: number;
  data: Uint8Array;
}
const pixels = new WeakMap<HTMLCanvasElement, Pixels>();
const pixelsOf = (canvas: HTMLCanvasElement | null | undefined) =>
  canvas ? (pixels.get(canvas) ?? null) : null;
/** 해독한 그림(가짜 ImageBitmap·Image)이 가진 픽셀 */
const decoded = new WeakMap<object, Pixels>();
const pngOf = (p: Pixels) =>
  new Blob([new Uint8Array([p.width, p.height, ...p.data])], { type: 'image/png' });
async function pixelsOfPng(blob: Blob): Promise<Pixels> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return { width: bytes[0] as number, height: bytes[1] as number, data: bytes.slice(2) };
}

/** 가짜 인코더·해독기 설치. bitmap: createImageBitmap 동작(성공·실패·없음) */
function installCodec(bitmap: 'ok' | 'reject' | 'absent' = 'ok') {
  const log = { putImageData: 0, drawImage: 0, toBlob: 0, bitmaps: 0, images: 0, closed: 0 };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
    type: string,
  ) {
    if (type !== '2d') return null;
    return {
      putImageData: (image: ImageData) => {
        log.putImageData++;
        pixels.set(this, {
          width: image.width,
          height: image.height,
          data: new Uint8Array(image.data),
        });
      },
      drawImage: (source: object) => {
        log.drawImage++;
        const p = decoded.get(source);
        if (p) pixels.set(this, { ...p, data: p.data.slice() });
      },
    } as unknown as CanvasRenderingContext2D;
  } as unknown as HTMLCanvasElement['getContext']);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (
    this: HTMLCanvasElement,
    callback: BlobCallback,
    type?: string,
  ) {
    log.toBlob++;
    const p = pixels.get(this);
    expect(type).toBe('image/png');
    queueMicrotask(() => callback(p ? pngOf(p) : null));
  });
  if (bitmap === 'absent') vi.stubGlobal('createImageBitmap', undefined);
  else
    vi.stubGlobal('createImageBitmap', async (blob: Blob) => {
      log.bitmaps++;
      if (bitmap === 'reject') throw new Error('decode refused');
      const p = await pixelsOfPng(blob);
      const bmp = {
        width: p.width,
        height: p.height,
        close: () => {
          log.closed++;
        },
      };
      decoded.set(bmp, p);
      return bmp;
    });
  // 대체 경로(FileReader → data: URL → Image)
  class FakeImage {
    onload: (() => void) | null = null;
    onerror: ((e: unknown) => void) | null = null;
    naturalWidth = 0;
    naturalHeight = 0;
    set src(url: string) {
      log.images++;
      const base64 = url.slice(url.indexOf(',') + 1);
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      const p = { width: bytes[0] as number, height: bytes[1] as number, data: bytes.slice(2) };
      decoded.set(this, p);
      this.naturalWidth = p.width;
      this.naturalHeight = p.height;
      setTimeout(() => this.onload?.(), 0);
    }
  }
  vi.stubGlobal('Image', FakeImage);
  return log;
}

// ── 가짜 엔진·관찰자·프레임(activation.test.ts와 같은 모양) ──
type Listener = (value: unknown) => void;
const calls: string[] = [];

class FakeEngine {
  static next = 1;
  readonly id = FakeEngine.next++;
  released = false;
  reads = 0;
  /** 읽기 번호 → 픽셀 값 */
  frameSeq: (read: number) => number = () => 1;
  readonly listeners = new Map<string, Set<Listener>>();
  viewport = { x: 0, y: 0, zoom: 1 };
  constructor(
    readonly container: HTMLElement,
    readonly options: CreateErdOptions,
  ) {
    container.tabIndex = 0;
    container.append(container.ownerDocument.createElement('canvas'));
  }
  readonly api = {
    on: (type: string, fn: Listener) => {
      const set = this.listeners.get(type) ?? new Set<Listener>();
      this.listeners.set(type, set);
      set.add(fn);
      return () => set.delete(fn);
    },
    serialize: (format: string) =>
      format === 'erd'
        ? serializeErd(this.options.schema as Schema)
        : JSON.stringify(this.options.schema),
    readFrame: () => {
      this.reads++;
      return {
        width: 4,
        height: 2,
        data: new Uint8ClampedArray(32).fill(this.frameSeq(this.reads)),
      } as unknown as ImageData;
    },
    drawOverview: () => null,
    getViewport: () => ({ ...this.viewport }),
    setViewport: (v: { x: number; y: number; zoom: number }) => {
      this.viewport = { ...v };
    },
    getSelection: () => [],
    release: () => {
      calls.push(`release:${this.name}`);
      this.released = true;
    },
  };
  get name(): string {
    return this.options.schema?.tables[0]?.id ?? '?';
  }
}

class FakeIO {
  static instances: FakeIO[] = [];
  readonly targets = new Set<Element>();
  constructor(readonly callback: IntersectionObserverCallback) {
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
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

let frameQueue: (FrameRequestCallback | null)[] = [];
function step(): number {
  const queue = frameQueue;
  frameQueue = [];
  const live = queue.filter((f): f is FrameRequestCallback => f !== null);
  for (const f of live) f(0);
  return live.length;
}
/** 프레임과 비동기 작업(저장소·인코딩·해독)이 모두 멈출 때까지 돌린다 */
async function settle(): Promise<void> {
  let idle = 0;
  for (let guard = 0; guard < 2000 && idle < 4; guard++) {
    await new Promise((r) => setTimeout(r, 0));
    idle = step() === 0 ? idle + 1 : 0;
  }
}

const engines: FakeEngine[] = [];
let configure: (engine: FakeEngine) => void = () => {};
const createEditor = (container: HTMLElement, options: CreateErdOptions): ErdEditor => {
  const engine = new FakeEngine(container, options);
  calls.push(`create:${engine.name}`);
  configure(engine);
  engines.push(engine);
  return engine.api as unknown as ErdEditor;
};

/** 기록 저장소: 호출과 값을 남긴다. 실패 흉내 */
function recordingStore(fail: { get?: boolean; set?: boolean } = {}) {
  const values = new Map<string, Blob>();
  const sets: string[] = [];
  const gets: string[] = [];
  const store: ErdImageStore = {
    get(key) {
      gets.push(key);
      calls.push(`get:${key}`);
      if (fail.get) return Promise.reject(new Error('get refused'));
      return Promise.resolve(values.get(key) ?? null);
    },
    set(key, image) {
      sets.push(key);
      calls.push(`set:${key}`);
      if (fail.set) throw new Error('set refused');
      values.set(key, image);
      return Promise.resolve();
    },
  };
  return { store, values, sets, gets };
}

function codeBlock(parent: HTMLElement, text: string): HTMLPreElement {
  const pre = document.createElement('pre');
  const code = document.createElement('code');
  code.className = 'language-erd';
  code.textContent = text;
  pre.append(code);
  parent.append(pre);
  return pre;
}

/** 자리의 화면 사각형: 가운데가 화면 가운데에서 세로 offset, 폭 200 높이 100(가짜 프레임 4×2와 같은 비) */
function placeAt(frame: Element, offset: number, width = 200, height = 100): void {
  const top = (globalThis.innerHeight || 768) / 2 + offset - height / 2;
  const left = (globalThis.innerWidth || 1024) / 2 - width / 2;
  Object.defineProperty(frame, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({ top, bottom: top + height, left, right: left + width, width, height }),
  });
}

const framesIn = () => [...root.querySelectorAll<HTMLElement>('.erd-js-frame')];
const stillCanvas = (frame: Element) =>
  frame.querySelector<HTMLCanvasElement>('.erd-js-still > canvas');
const keyOf = (text: string, theme = 'light', width = 200, height = 100, version = 't1') =>
  cacheKey({ text, theme, width, height, pixelRatio: globalThis.devicePixelRatio || 1, version });

let root: HTMLElement;
function render(texts: readonly string[], options: RenderErdBlocksOptions = {}) {
  const pres = texts.map((t) => codeBlock(root, t));
  const handle = renderErdBlocks(root, {
    createEditor,
    height: 100,
    activation: 'click',
    ...options,
  });
  framesIn().forEach((f, i) => placeAt(f, i * 150));
  return { pres, handle, frames: framesIn() };
}

beforeEach(() => {
  document.body.replaceChildren();
  root = document.createElement('article');
  document.body.append(root);
  engines.length = 0;
  calls.length = 0;
  FakeEngine.next = 1;
  configure = () => {};
  FakeIO.instances = [];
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

describe('캐시 키 (AC-MDV-014 (가), design.md §6.1)', () => {
  const base = {
    text: textOf('a'),
    theme: 'light',
    width: 800,
    height: 300,
    pixelRatio: 2,
    version: 't1',
  };

  it('같은 입력의 두 키는 같고, 원문·테마·폭·높이·창 픽셀 비율·버전 문자열을 하나씩 바꾼 여섯 키는 서로 다르며 처음 키와도 다르다', () => {
    expect(cacheKey(base)).toBe(cacheKey({ ...base }));
    const variants = [
      cacheKey({ ...base, text: textOf('b') }),
      cacheKey({ ...base, theme: 'dark' }),
      cacheKey({ ...base, width: 801 }),
      cacheKey({ ...base, height: 301 }),
      cacheKey({ ...base, pixelRatio: 1 }),
      cacheKey({ ...base, version: 't2' }),
    ];
    expect(new Set([cacheKey(base), ...variants]).size).toBe(7);
  });

  it('사람이 읽을 수 있는 모양이다: v1:<16진 16자>:<원문 길이>:<테마>:<폭>x<높이>@<비율>', () => {
    expect(cacheKey(base)).toMatch(
      new RegExp(`^v1:[0-9a-f]{16}:${base.text.length}:light:800x300@2$`),
    );
  });

  it('원문과 버전 문자열의 경계가 바뀌면 키가 다르다(이어 붙인 글자가 같아도)', () => {
    expect(cacheKey({ ...base, text: 'ab', version: 'c' })).not.toBe(
      cacheKey({ ...base, text: 'a', version: 'bc' }),
    );
  });
});

describe('읽은 이미지 크기 검사 (spec.md §4.3, design.md §6.1)', () => {
  it('가로세로 비가 자리 CSS 크기의 비와 1 px 반올림 안이면 받아들이고, 넘거나 크기가 0이면 버린다', () => {
    expect(fitsFrame(1600, 600, 800, 300)).toBe(true);
    expect(fitsFrame(800, 300, 800, 300)).toBe(true);
    expect(fitsFrame(1001, 376, 667, 250)).toBe(true); // 비율 1.5, 반올림 차이
    expect(fitsFrame(1600, 602, 800, 300)).toBe(false);
    expect(fitsFrame(800, 800, 800, 300)).toBe(false);
    expect(fitsFrame(0, 0, 800, 300)).toBe(false);
    expect(fitsFrame(800, 300, 0, 300)).toBe(false);
  });
});

describe('저장소 찾기와 적중 (AC-MDV-014 (가))', () => {
  it('B1은 저장된 이미지를 엔진 없이 그리고, B2는 비가 맞지 않는 이미지를 버리고 다시 찍어 B2 키로 저장하며, 블록마다 get이 createEditor보다 먼저다', async () => {
    installCodec();
    const { store, values, sets } = recordingStore();
    const texts = [textOf('b1'), textOf('b2'), textOf('b3')];
    values.set(
      keyOf(texts[0] as string),
      pngOf({ width: 4, height: 2, data: new Uint8Array(32).fill(7) }),
    );
    values.set(
      keyOf(texts[1] as string),
      pngOf({ width: 4, height: 4, data: new Uint8Array(64).fill(8) }),
    );
    const { frames } = render(texts, { cache: { store, version: 't1' } });
    await settle();

    expect(engines.map((e) => e.name)).toEqual(['b2', 'b3']);
    // B1: 저장된 픽셀(7)이 그려졌다
    expect(pixelsOf(stillCanvas(frames[0] as Element))).toMatchObject({ width: 4, height: 2 });
    expect(pixelsOf(stillCanvas(frames[0] as Element))?.data[0]).toBe(7);
    // B2: 새로 찍은 프레임(1)이 보이고 B2 키로 저장되었다
    expect(pixelsOf(stillCanvas(frames[1] as Element))?.data[0]).toBe(1);
    expect(sets).toEqual([keyOf(texts[1] as string), keyOf(texts[2] as string)]);
    expect((await pixelsOfPng(values.get(keyOf(texts[1] as string)) as Blob)).height).toBe(2);
    // 블록마다 get이 그 블록 createEditor보다 먼저
    for (const [i, name] of ['b2', 'b3'].entries()) {
      expect(calls.indexOf(`get:${keyOf(texts[i + 1] as string)}`)).toBeLessThan(
        calls.indexOf(`create:${name}`),
      );
    }
    // 적중한 블록은 한 번도 붙지 않은 상태(pending), 이미지를 보인다
    expect(stillCanvas(frames[0] as Element)).not.toBeNull();
  });

  it('비가 맞지 않아 버리는 해독 이미지는 close로 놓는다 (sync-audit F3)', async () => {
    const log = installCodec();
    const { store, values } = recordingStore();
    const text = textOf('b1');
    values.set(keyOf(text), pngOf({ width: 4, height: 4, data: new Uint8Array(64).fill(8) }));
    render([text], { cache: { store, version: 't1' } });
    await settle();
    expect(log.bitmaps).toBe(1);
    expect(log.closed).toBe(1);
    expect(engines.map((e) => e.name)).toEqual(['b1']);
  });

  it('찾는 동안 한 번에 하나만: 앞 블록의 찾기·캡처가 끝나기 전에는 다음 블록을 찾지 않는다', async () => {
    installCodec();
    let resolveFirst: (v: Blob | null) => void = () => {};
    const gets: string[] = [];
    const store: ErdImageStore = {
      get: (key) => {
        gets.push(key);
        return gets.length === 1
          ? new Promise<Blob | null>((r) => {
              resolveFirst = r;
            })
          : Promise.resolve(null);
      },
      set: () => Promise.resolve(),
    };
    render([textOf('b1'), textOf('b2')], { cache: { store, version: 't1' } });
    for (let i = 0; i < 20; i++) {
      step();
      await new Promise((r) => setTimeout(r, 0));
    }
    expect(gets).toHaveLength(1);
    expect(engines).toHaveLength(0);
    resolveFirst(null);
    await settle();
    expect(gets).toHaveLength(2);
    expect(engines.map((e) => e.name)).toEqual(['b1', 'b2']);
  });

  it('저장소가 없으면 찾지 않고 M1처럼 바로 찍는다(인코딩은 한다)', async () => {
    const log = installCodec();
    render([textOf('b1')]);
    await settle();
    expect(engines).toHaveLength(1);
    expect(log.toBlob).toBe(1);
  });

  it('maxEngines 1: 다른 블록을 찾는 사이 활성화되면 찾기가 없음으로 끝나도 찍지 않고, 비활성화 뒤 다시 찾아 찍는다', async () => {
    installCodec();
    let resolve: (v: Blob | null) => void = () => {};
    const gets: string[] = [];
    const store: ErdImageStore = {
      get: (key) => {
        gets.push(key);
        return gets.length === 1
          ? new Promise<Blob | null>((r) => {
              resolve = r;
            })
          : Promise.resolve(null);
      },
      set: () => Promise.resolve(),
    };
    const texts = [textOf('b1'), textOf('b2')];
    const { pres, handle } = render(texts, { maxEngines: 1, cache: { store, version: 't1' } });
    step();
    await new Promise((r) => setTimeout(r, 0));
    expect(gets).toEqual([keyOf(texts[0] as string)]);
    expect(handle.activate(pres[1] as HTMLElement)).toBe(true);
    resolve(null);
    for (let i = 0; i < 20; i++) {
      step();
      await new Promise((r) => setTimeout(r, 0));
    }
    expect(engines.map((e) => e.name)).toEqual(['b2']);
    handle.deactivate();
    await settle();
    expect(gets).toEqual([keyOf(texts[0] as string), keyOf(texts[0] as string)]);
    expect(engines.map((e) => e.name)).toEqual(['b2', 'b1']);
  });

  it('찾는 중인 블록을 활성화하면 늦게 온 결과를 쓰지 않는다', async () => {
    installCodec();
    let resolve: (v: Blob | null) => void = () => {};
    const store: ErdImageStore = {
      get: () =>
        new Promise<Blob | null>((r) => {
          resolve = r;
        }),
      set: () => Promise.resolve(),
    };
    const texts = [textOf('b1')];
    const { pres, handle, frames } = render(texts, { cache: { store, version: 't1' } });
    step();
    await new Promise((r) => setTimeout(r, 0));
    expect(handle.activate(pres[0] as HTMLElement)).toBe(true);
    resolve(pngOf({ width: 4, height: 2, data: new Uint8Array(32).fill(7) }));
    await settle();
    expect(handle.activeBlock()).toBe(pres[0]);
    expect(pixelsOf(stillCanvas(frames[0] as Element))).toBeNull();
  });

  it('찾는 동안 updateBlock이 오면 앞 결과를 버리고 새 원문의 키로 다시 찾는다', async () => {
    installCodec();
    let resolve: (v: Blob | null) => void = () => {};
    const gets: string[] = [];
    const store: ErdImageStore = {
      get: (key) => {
        gets.push(key);
        return gets.length === 1
          ? new Promise<Blob | null>((r) => {
              resolve = r;
            })
          : Promise.resolve(null);
      },
      set: () => Promise.resolve(),
    };
    const { pres, handle } = render([textOf('b1')], { cache: { store, version: 't1' } });
    step();
    await new Promise((r) => setTimeout(r, 0));
    handle.updateBlock(pres[0] as HTMLElement, textOf('b9'));
    resolve(pngOf({ width: 4, height: 2, data: new Uint8Array(32).fill(7) }));
    await settle();
    expect(gets).toEqual([keyOf(textOf('b1')), keyOf(textOf('b9'))]);
    expect(engines.map((e) => e.name)).toEqual(['b9']);
  });

  it('release 뒤에 온 찾기·인코딩 결과는 아무것도 바꾸지 않는다', async () => {
    const log = installCodec();
    const { store, sets } = recordingStore();
    const { handle } = render([textOf('b1')], { cache: { store, version: 't1' } });
    // 캡처까지 돌리고, 인코딩 콜백 전에 해제한다
    for (let i = 0; i < 50 && engines.length === 0; i++) {
      step();
      await Promise.resolve();
      await new Promise((r) => setTimeout(r, 0));
    }
    for (let i = 0; i < 20; i++) step();
    expect(engines[0]?.released).toBe(true);
    expect(log.toBlob).toBe(1);
    handle.release();
    await settle();
    expect(sets).toEqual([]);
    expect(root.querySelectorAll('.erd-js-frame')).toHaveLength(0);
  });
});

describe('무손실 인코딩과 ImageData 버림 (AC-MDV-015 (가), design.md §6.2)', () => {
  it('첫 캡처 뒤 image/png Blob으로 set이 한 번이고 기록에 ImageData가 없다. 비활성화 뒤에도 ImageData가 없고 set은 그대로 한 번이다', async () => {
    installCodec();
    const { store, values, sets } = recordingStore();
    const { pres, handle } = render([textOf('b1')], { cache: { store, version: 't1' } });
    await settle();
    const record = blockRecords.get(handle)?.(pres[0] as HTMLElement);
    expect(sets).toHaveLength(1);
    const blob = values.get(sets[0] as string) as Blob;
    expect(blob.type).toBe('image/png');
    expect(record?.snapshot).toBeNull();
    expect(record?.image).toBe(blob);

    handle.activate(pres[0] as HTMLElement);
    handle.deactivate();
    await settle();
    expect(record?.snapshot).toBeNull();
    expect(record?.image).toBeInstanceOf(Blob);
    expect(record?.image).not.toBe(blob);
    expect(sets).toHaveLength(1);
  });

  it('인코딩이 실패하면(빈 Blob) ImageData를 그대로 두고 저장하지 않는다', async () => {
    installCodec();
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((cb: BlobCallback) =>
      queueMicrotask(() => cb(new Blob([], { type: 'image/png' }))),
    );
    const { store, sets } = recordingStore();
    const { pres, handle } = render([textOf('b1')], { cache: { store, version: 't1' } });
    await settle();
    const record = blockRecords.get(handle)?.(pres[0] as HTMLElement);
    expect(record?.snapshot).not.toBeNull();
    expect(record?.image).toBeNull();
    expect(sets).toEqual([]);
  });

  it('toBlob이 던지면 인코딩 실패로 보고 ImageData를 그대로 둔다', async () => {
    installCodec();
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(() => {
      throw new Error('tainted');
    });
    const { pres, handle } = render([textOf('b1')]);
    await settle();
    const record = blockRecords.get(handle)?.(pres[0] as HTMLElement);
    expect(record?.snapshot).not.toBeNull();
    expect(record?.image).toBeNull();
  });

  it('해독 대체 경로: createImageBitmap이 없거나 거부하면 data: URL과 Image로 그린다', async () => {
    for (const mode of ['absent', 'reject'] as const) {
      document.body.replaceChildren();
      root = document.createElement('article');
      document.body.append(root);
      engines.length = 0;
      vi.restoreAllMocks();
      const log = installCodec(mode);
      const { store, values } = recordingStore();
      const text = textOf('b1');
      values.set(keyOf(text), pngOf({ width: 4, height: 2, data: new Uint8Array(32).fill(5) }));
      const { frames, handle } = render([text], { cache: { store, version: 't1' } });
      await settle();
      expect(engines, mode).toHaveLength(0);
      expect(log.images, mode).toBe(1);
      expect(pixelsOf(stillCanvas(frames[0] as Element))?.data[0], mode).toBe(5);
      handle.release();
    }
  });

  it('저장된 값을 해독할 수 없으면(둘 다 실패) 없는 것으로 보고 찍는다', async () => {
    installCodec('reject');
    vi.stubGlobal(
      'Image',
      class {
        onerror: ((e: unknown) => void) | null = null;
        set src(_: string) {
          setTimeout(() => this.onerror?.(new Error('bad')), 0);
        }
      },
    );
    const { store, values } = recordingStore();
    const text = textOf('b1');
    values.set(keyOf(text), new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }));
    render([text], { cache: { store, version: 't1' } });
    await settle();
    expect(engines.map((e) => e.name)).toEqual(['b1']);
  });
});

describe('여유 영역 밖 표시 캔버스 비우기 (design.md §6.3, AC-MDV-015 (나) 단위)', () => {
  it('여유 영역 밖으로 나간 블록은 표시 캔버스를 0×0으로 줄이고, 돌아오면 압축 이미지에서 같은 픽셀로 다시 그린다', async () => {
    const log = installCodec();
    const { frames } = render([textOf('b1'), textOf('b2')]);
    await settle();
    const before = pixelsOf(stillCanvas(frames[0] as Element));
    expect(before?.data[0]).toBe(1);
    const io = FakeIO.instances.at(-1) as FakeIO;
    io.fire([[frames[0] as Element, false]]);
    await settle();
    const shrunk = stillCanvas(frames[0] as Element) as HTMLCanvasElement;
    expect([shrunk.width, shrunk.height]).toEqual([0, 0]);
    // 다른 블록은 그대로
    expect((stillCanvas(frames[1] as Element) as HTMLCanvasElement).width).toBe(4);
    const decodes = log.bitmaps;
    io.fire([[frames[0] as Element, true]]);
    await settle();
    expect(log.bitmaps).toBe(decodes + 1);
    const back = stillCanvas(frames[0] as Element) as HTMLCanvasElement;
    expect([back.width, back.height]).toEqual([4, 2]);
    expect(pixelsOf(back)).toEqual(before);
  });

  it('캡처가 끝날 때 이미 여유 영역 밖이면 인코딩 뒤 바로 줄인다', async () => {
    installCodec();
    const { frames } = render([textOf('b1')]);
    const io = FakeIO.instances.at(-1) as FakeIO;
    io.fire([[frames[0] as Element, false]]);
    await settle();
    const canvas = stillCanvas(frames[0] as Element) as HTMLCanvasElement;
    expect([canvas.width, canvas.height]).toEqual([0, 0]);
  });

  it('인코딩 전(ImageData만 있는) 블록은 줄이지 않는다', async () => {
    installCodec();
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(() => {});
    const { frames } = render([textOf('b1')]);
    await settle();
    const io = FakeIO.instances.at(-1) as FakeIO;
    io.fire([[frames[0] as Element, false]]);
    await settle();
    expect((stillCanvas(frames[0] as Element) as HTMLCanvasElement).width).toBe(4);
  });

  it('찾기에서 적중했을 때 이미 여유 영역 밖이면 그린 뒤 바로 줄인다', async () => {
    installCodec();
    const { store, values } = recordingStore();
    const text = textOf('b1');
    values.set(keyOf(text), pngOf({ width: 4, height: 2, data: new Uint8Array(32).fill(7) }));
    const { frames, pres, handle } = render([text], { cache: { store, version: 't1' } });
    (FakeIO.instances.at(-1) as FakeIO).fire([[frames[0] as Element, false]]);
    await settle();
    expect(engines).toHaveLength(0);
    const canvas = stillCanvas(frames[0] as Element) as HTMLCanvasElement;
    expect([canvas.width, canvas.height]).toEqual([0, 0]);
    expect(blockRecords.get(handle)?.(pres[0] as HTMLElement)?.image).toBe(values.get(keyOf(text)));
  });

  it('컨텍스트를 잃어 비활성화 프레임을 읽지 못하면 앞 압축 이미지를 그대로 보이고(비웠으면 다시 그린다), 저장하지 않는다', async () => {
    const log = installCodec();
    configure = (e) => {
      if (e.options.readOnly) e.api.readFrame = () => null as unknown as ImageData;
    };
    const { store, sets } = recordingStore();
    const { pres, handle, frames } = render([textOf('b1')], {
      active: { editor: { readOnly: true } },
      cache: { store, version: 't1' },
    });
    await settle();
    const record = blockRecords.get(handle)?.(pres[0] as HTMLElement);
    const image = record?.image;
    const shown = stillCanvas(frames[0] as Element);
    handle.activate(pres[0] as HTMLElement);
    handle.deactivate();
    await settle();
    expect(stillCanvas(frames[0] as Element)).toBe(shown);
    expect(record?.image).toBe(image);
    expect(sets).toHaveLength(1);
    // 비운 상태에서 같은 일을 하면 다시 그린다
    const io = FakeIO.instances.at(-1) as FakeIO;
    io.fire([[frames[0] as Element, false]]);
    await settle();
    const decodes = log.bitmaps;
    handle.activate(pres[0] as HTMLElement);
    (record as { inMargin?: boolean }).inMargin = true;
    handle.deactivate();
    await settle();
    expect(log.bitmaps).toBe(decodes + 1);
    expect((stillCanvas(frames[0] as Element) as HTMLCanvasElement).width).toBe(4);
  });

  it('updateBlock은 압축 이미지를 그대로 보이며 대기열로 돌아간다', async () => {
    installCodec();
    const { pres, handle, frames } = render([textOf('b1')]);
    await settle();
    const before = stillCanvas(frames[0] as Element);
    handle.updateBlock(pres[0] as HTMLElement, textOf('b2'));
    expect(stillCanvas(frames[0] as Element)).toBe(before);
    await settle();
    expect(engines.map((e) => e.name)).toEqual(['b1', 'b2']);
  });
});

describe('저장소 실패와 저장 제외 (AC-MDV-016, REQ-MDV-016·017)', () => {
  it.each([
    ['(1) get 거부', { get: true }],
    ['(2) set 던짐', { set: true }],
    ['(3) 둘 다 실패', { get: true, set: true }],
  ] as const)(
    '%s: 모든 블록이 찍혀 이미지를 보이고 예외가 나가지 않으며 경고는 손잡이마다 한 번',
    async (_, fail) => {
      installCodec();
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { store } = recordingStore(fail);
      const { frames } = render([textOf('b1'), textOf('b2'), textOf('b3')], {
        cache: { store, version: 't1' },
      });
      await settle();
      expect(engines).toHaveLength(3);
      expect(frames.every((f) => stillCanvas(f) !== null)).toBe(true);
      expect(warn).toHaveBeenCalledTimes(1);
      // 두 번째 손잡이는 따로 한 번
      root.replaceChildren();
      render([textOf('c1')], { cache: { store, version: 't1' } });
      await settle();
      expect(warn).toHaveBeenCalledTimes(2);
    },
  );

  it('get이 동기로 던지거나 Blob이 아닌 값을 주어도 없는 것으로 본다', async () => {
    installCodec();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let n = 0;
    const store = {
      get: () => {
        n++;
        if (n === 1) throw new Error('sync');
        return Promise.resolve('not a blob');
      },
      set: () => Promise.resolve(),
    } as unknown as ErdImageStore;
    render([textOf('b1'), textOf('b2')], { cache: { store, version: 't1' } });
    await settle();
    expect(engines).toHaveLength(2);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('(4)(5) 위치 있는 P만 한 번 저장하고 위치 없는 U는 저장하지 않는다. P를 활성화해 바꾼 뒤 Esc로 비활성화해도 새 set이 없고 값은 첫 Blob 그대로, 화면에는 비활성화 이미지', async () => {
    installCodec();
    // 활성 엔진(readOnly)은 첫 캡처 프레임(1)과 다른 프레임(9)을 돌려준다
    configure = (e) => {
      if (e.options.readOnly) e.frameSeq = () => 9;
    };
    const { store, values, sets } = recordingStore();
    const p = textOf('P');
    const u = textOf('U', false);
    const { pres, handle, frames } = render([p, u], {
      editor: { theme: 'dark' },
      active: { editor: { theme: 'light', readOnly: true } },
      cache: { store, version: 't1' },
    });
    await settle();
    const keyP = keyOf(p, 'dark');
    expect(sets).toEqual([keyP]);
    const first = values.get(keyP) as Blob;
    expect(stillCanvas(frames[1] as Element)).not.toBeNull();

    handle.activate(pres[0] as HTMLElement);
    const active = engines.at(-1) as FakeEngine;
    expect(active.options.theme).toBe('light');
    active.viewport = { x: 50, y: 20, zoom: 2 };
    const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    (active.container as HTMLElement).dispatchEvent(esc);
    expect(handle.activeBlock()).toBeNull();
    await settle();
    expect(sets).toEqual([keyP]);
    expect(values.get(keyP)).toBe(first);
    expect(new Uint8Array(await first.arrayBuffer())).toEqual(
      new Uint8Array(
        await pngOf({ width: 4, height: 2, data: new Uint8Array(32).fill(1) }).arrayBuffer(),
      ),
    );
    expect(pixelsOf(stillCanvas(frames[0] as Element))?.data[0]).toBe(9);
  });

  it('캐시 키의 테마는 editor 테마(없으면 light)다', async () => {
    installCodec();
    const { store, gets } = recordingStore();
    render([textOf('b1')], { cache: { store, version: 'v9' } });
    await settle();
    expect(gets).toEqual([keyOf(textOf('b1'), 'light', 200, 100, 'v9')]);
  });
});

describe('그만둔 캡처는 저장하지 않는다 (sync-audit F2, REQ-MDV-005·006·015)', () => {
  /** 캡처 엔진 프레임: 읽기 1·2는 서로 다르고 3부터 5로 같다(넷째 읽기에서 안정 판정) */
  const unstableFirst = () => {
    configure = (e) => {
      e.frameSeq = (read) => (read <= 2 ? read : 5);
    };
  };
  /** 첫 블록의 캡처 엔진이 붙고 안정 판정 전 프레임을 두 번 읽을 때까지 돌린다 */
  async function midCapture(): Promise<void> {
    for (let i = 0; i < 50 && engines.length === 0; i++) {
      await new Promise((r) => setTimeout(r, 0));
      step();
    }
    expect(engines).toHaveLength(1);
    for (let i = 0; i < 5 && (engines[0]?.reads ?? 0) < 2; i++) step();
    expect(engines[0]?.reads).toBe(2);
    expect(engines[0]?.released).toBe(false);
  }

  it('maxEngines 1: 다른 블록을 활성화해 그만둔 캡처는 set이 없고 원문을 그대로 보이며, 비활성화 뒤 다시 찍어 안정 프레임을 한 번 저장한다', async () => {
    installCodec();
    unstableFirst();
    const { store, values, sets } = recordingStore();
    const texts = [textOf('b1'), textOf('b2')];
    const { pres, handle, frames } = render(texts, {
      maxEngines: 1,
      cache: { store, version: 't1' },
    });
    await midCapture();
    expect(handle.activate(pres[1] as HTMLElement)).toBe(true);
    expect(engines[0]?.released).toBe(true);
    await settle();
    expect(sets).toEqual([]);
    // 그만둔 캡처의 프레임은 보이지 않는다(새 이미지가 나올 때까지 앞 표시 = 원문 사본)
    expect(stillCanvas(frames[0] as Element)).toBeNull();
    expect(frames[0]?.querySelector('.erd-js-still > pre')).not.toBeNull();

    handle.deactivate();
    await settle();
    expect(engines.map((e) => e.name)).toEqual(['b1', 'b2', 'b1']);
    const key1 = keyOf(texts[0] as string);
    expect(sets).toEqual([key1]);
    expect((await pixelsOfPng(values.get(key1) as Blob)).data[0]).toBe(5);
  });

  it('캡처 중인 같은 블록을 활성화하면 그만둔 캡처를 저장하지 않고, 비활성화 이미지도 저장하지 않는다', async () => {
    installCodec();
    unstableFirst();
    const { store, sets } = recordingStore();
    const { pres, handle } = render([textOf('b1')], { cache: { store, version: 't1' } });
    await midCapture();
    expect(handle.activate(pres[0] as HTMLElement)).toBe(true);
    expect(engines[0]?.released).toBe(true);
    expect(handle.activeBlock()).toBe(pres[0]);
    await settle();
    expect(sets).toEqual([]);
    handle.deactivate();
    await settle();
    expect(sets).toEqual([]);
  });
});

// ── SPEC-AREA-001 AC-AREA-022 (2)(3): 탭이 있는 블록의 이미지 저장 조건(R8, design.md §3.1) ──
describe('AC-AREA-022 마크다운 이미지 저장 조건', () => {
  /** A0 변형을 `@view area=a1`로 쓴 글 */
  const tabbed = (schema: Schema): string =>
    serializeErd({ ...schema, view: { names: 'logical', notation: 'ie', subjectAreaId: 'a1' } });
  const without = (schema: Schema, id: string): Schema => {
    const tables = schema.tables.map((t) => {
      if (t.id !== id) return t;
      const copy = { ...t };
      delete copy.position;
      return copy;
    });
    return { ...schema, tables };
  };
  /** SPEC-AREA-001 감사 F1: A0+의 t9 대신 Object.prototype에 같은 이름이 있는 constructor(자리 없음) */
  const protoPlus = (): Schema => {
    const s = a0();
    s.tables.push({
      id: 'constructor',
      physicalName: 'constructor',
      columns: [
        {
          id: 'constructor.id',
          physicalName: 'id',
          dataType: 'BIGINT',
          nullable: false,
          primaryKey: true,
        },
      ],
    });
    s.subjectAreas[0]?.tableIds.push('constructor');
    return s;
  };

  it.each([
    [
      '감사 F1, A0+ 변형: a1의 constructor 테이블에 탭 자리도 바탕 자리도 없다(상속 속성을 자리로 보지 않음)',
      tabbed(protoPlus()),
      0,
    ],
    ['(2) A0, area=a1: 모든 테이블에 자리가 있다', tabbed(a0()), 1],
    ['(3) A0+, area=a1: a1의 t9에 탭 자리도 바탕 자리도 없다', tabbed(a0Plus()), 0],
    ['(2) 변형: a1의 orders는 바탕 자리 없이 탭 자리만 있다', tabbed(without(a0(), 'orders')), 1],
    [
      '(2) 변형: a1 밖의 product는 바탕 자리가 없다(그리지 않음)',
      tabbed(without(a0(), 'product')),
      1,
    ],
  ] as const)('%s (저장 횟수는 표의 셋째 값)', async (_name, text, count) => {
    expect(text).toContain('@view names=logical notation=ie area=a1\n');
    installCodec();
    const { store, sets } = recordingStore();
    render([text], { cache: { store, version: 't1' } });
    await settle();
    expect(sets).toEqual(count === 1 ? [keyOf(text)] : []);
  });
});
