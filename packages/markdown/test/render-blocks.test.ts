// @vitest-environment happy-dom
// renderErdBlocks DOM 연결 시험 (SPEC-UI-001 M2, design.md §6, REQ-UI-014·015·016·024, 결정 O8).
// happy-dom에는 WebGL2가 없으므로 엔진은 가짜(createEditor 옵션)로 바꾸고, IntersectionObserver·requestAnimationFrame은 손으로 돌린다.
// 실제 엔진·컨텍스트 손실·스크롤은 e2e/markdown.spec.ts가 본다. O8(WebGL2 미지원)만 실제 createErd로 본다.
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
import { RENDERED_ATTR } from '../src/find-blocks.js';
import { renderErdBlocks, type RenderErdBlocksOptions } from '../src/render-blocks.js';
import { a0 } from '../../core/test/support/area-schema.js';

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

const TEXT_A = serializeErd(schemaWith('a'));
const TEXT_B = serializeErd(schemaWith('b'));
const TEXT_C = serializeErd(schemaWith('c'));

type Listener = (value: unknown) => void;
type LoadInput = Parameters<ErdEditor['load']>[0];

/** 가짜 엔진: 캔버스 하나를 붙이고, 알림을 손으로 낸다. 직렬화·외부 교체는 core 형식 함수로 흉내 낸다 */
class FakeEngine {
  schema: Schema;
  viewport: Viewport = { x: 0, y: 0, zoom: 1 };
  released = false;
  frameNull = false;
  readonly frames: ImageData[] = [];
  readonly loads: LoadInput[] = [];
  readonly setViewports: Viewport[] = [];
  readonly listeners = new Map<string, Set<Listener>>();
  constructor(
    readonly container: HTMLElement,
    readonly options: CreateErdOptions,
  ) {
    this.schema = options.schema ?? schemaWith('empty');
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
      if (this.frameNull) return null;
      const frame = { width: 4, height: 2, data: new Uint8ClampedArray(32) } as ImageData;
      this.frames.push(frame);
      return frame;
    },
    getViewport: () => ({ ...this.viewport }),
    setViewport: (v: Viewport) => {
      this.setViewports.push(v);
      this.viewport = { ...v };
    },
    load: (input: LoadInput) => {
      this.loads.push(input);
      const read = loadSchema(input.text, erdAdapter);
      this.schema = read.schema;
      this.emit('change', { cause: 'replace' });
      return { ok: true, changed: true, errors: read.errors, findings: [] };
    },
    release: () => {
      this.released = true;
    },
  };
}

class FakeIO {
  static instances: FakeIO[] = [];
  readonly targets = new Set<Element>();
  disconnected = false;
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
    this.disconnected = true;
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

let frameQueue: (FrameRequestCallback | null)[] = [];
/** 예약된 프레임을 모두 돌린다(돌리는 중 새로 예약한 것도) */
function flushFrames(): void {
  for (let guard = 0; guard < 100; guard++) {
    const queue = frameQueue;
    frameQueue = [];
    const live = queue.filter((f): f is FrameRequestCallback => f !== null);
    if (live.length === 0) return;
    for (const f of live) f(0);
  }
}

const engines: FakeEngine[] = [];
const createEditor = (container: HTMLElement, options: CreateErdOptions): ErdEditor => {
  const engine = new FakeEngine(container, options);
  engines.push(engine);
  return engine.api as unknown as ErdEditor;
};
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

function placeholder(parent: HTMLElement, text: string, line: number): HTMLDivElement {
  const div = document.createElement('div');
  div.className = 'erd-js-block';
  div.setAttribute('data-erd-js', '1');
  div.setAttribute('data-erd-line', String(line));
  codeBlock(div, text);
  parent.append(div);
  return div;
}

/** 프레임(에디터 자리)의 화면 사각형을 정한다: 세로 위치 top, 높이 100 */
function placeAt(frame: Element, top: number): void {
  Object.defineProperty(frame, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({ top, bottom: top + 100, left: 0, right: 100, width: 100, height: 100 }),
  });
}

const framesIn = (root: ParentNode) => [...root.querySelectorAll<HTMLElement>('.erd-js-frame')];
const stillOf = (frame: Element) => frame.querySelector<HTMLElement>('.erd-js-still');
const io = () => FakeIO.instances[FakeIO.instances.length - 1] as FakeIO;

function render(root: ParentNode, options: RenderErdBlocksOptions = {}) {
  return renderErdBlocks(root, { createEditor, height: 300, ...options });
}

let root: HTMLElement;
beforeEach(() => {
  document.body.replaceChildren();
  root = document.createElement('article');
  document.body.append(root);
  engines.length = 0;
  FakeIO.instances = [];
  frameQueue = [];
  vi.stubGlobal('IntersectionObserver', FakeIO);
  vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frameQueue.push(f));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => {
    frameQueue[id - 1] = null;
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('블록 자리 (design.md §6.1)', () => {
  it('블록마다 원문 뒤에 같은 폭의 에디터 자리를 두고 원문을 숨긴다. 붙기 전에는 자리에 원문 코드 블록을 보인다', () => {
    const pre = codeBlock(root, TEXT_A);
    const holder = placeholder(root, TEXT_B, 42);
    const handle = render(root);
    expect(handle.blocks).toEqual([pre, holder]);
    expect(pre.style.display).toBe('none');
    expect(holder.querySelector('pre')?.style.display).toBe('none');
    const [f1, f2] = framesIn(root);
    expect(pre.nextElementSibling).toBe(f1);
    expect(f2?.parentElement).toBe(holder);
    expect(f1?.style.height).toBe('300px');
    expect(stillOf(f1 as Element)?.querySelector('pre > code.language-erd')?.textContent).toBe(
      TEXT_A,
    );
    expect(pre.hasAttribute(RENDERED_ATTR)).toBe(true);
    expect(handle.stateOf(pre)).toBe('pending');
    expect(handle.editorOf(pre)).toBeNull();
    expect(io().targets.size).toBe(2);
  });

  it('두 번 불러도 이미 바꾼 블록은 다시 바꾸지 않는다', () => {
    codeBlock(root, TEXT_A);
    render(root);
    const again = render(root);
    expect(again.blocks).toEqual([]);
    expect(framesIn(root)).toHaveLength(1);
  });

  it('높이 옵션이 없으면 원문 높이와 최소 높이 240px 중 큰 값이다', () => {
    codeBlock(root, TEXT_A);
    renderErdBlocks(root, { createEditor });
    expect(framesIn(root)[0]?.style.height).toBe('240px');
  });

  it('IntersectionObserver 여유 영역 기본값은 한 화면(위·아래 100%)이고 옵션으로 바꿀 수 있다', () => {
    codeBlock(root, TEXT_A);
    render(root);
    expect(io().options?.rootMargin).toBe('100% 0px');
    render(document.createElement('div'), { rootMargin: '0px' });
    expect(io().options?.rootMargin).toBe('0px');
  });

  it('루트가 Document여도 찾는다', () => {
    codeBlock(root, TEXT_A);
    expect(render(document).blocks).toHaveLength(1);
  });
});

describe('부착과 상한 (REQ-UI-015)', () => {
  it('보이면 다음 프레임에 엔진을 붙인다: 원문을 읽은 스키마와 엔진 옵션을 넘기고 자리 덮개를 걷는다', () => {
    const pre = codeBlock(root, TEXT_A);
    const handle = render(root, { editor: { readOnly: true, theme: 'dark' } });
    const [frame] = framesIn(root) as [HTMLElement];
    placeAt(frame, 0);
    io().fire([[frame, true]]);
    expect(engines).toHaveLength(0);
    flushFrames();
    expect(engines).toHaveLength(1);
    const engine = engines[0] as FakeEngine;
    expect(engine.options.readOnly).toBe(true);
    expect(engine.options.theme).toBe('dark');
    expect(engine.options.schema?.tables.map((t) => t.id)).toEqual(['a']);
    expect(frame.contains(engine.container)).toBe(true);
    expect(handle.stateOf(pre)).toBe('attached');
    expect(handle.editorOf(pre)).toBe(engine.api);
    expect(stillOf(frame)?.style.display).toBe('none');
  });

  // SPEC-AREA-001 AC-AREA-022 (2): 탭이 있는 블록은 그 탭과 탭 자리를 엔진에 넘기고, 띠는 없다(R8, §12.1 영역 칸 추가)
  it('AC-AREA-022 (2) `@view area=a1` 블록은 탭 a1과 탭 자리를 넘기고 띠 요소가 없다', () => {
    const text = serializeErd({
      ...a0(),
      view: { names: 'logical', notation: 'ie', subjectAreaId: 'a1' },
    });
    codeBlock(root, text);
    render(root);
    const [frame] = framesIn(root) as [HTMLElement];
    placeAt(frame, 0);
    io().fire([[frame, true]]);
    flushFrames();
    const schema = (engines[0] as FakeEngine).options.schema;
    expect(schema?.view?.subjectAreaId).toBe('a1');
    expect(schema?.subjectAreas.find((a) => a.id === 'a1')?.positions).toEqual({
      orders: { x: 40, y: 40 },
      order_item: { x: 40, y: 260 },
    });
    expect(frame.querySelector('[data-erd-area-strip]')).toBeNull();
  });

  it('보이는 블록이 상한보다 많으면 화면 가운데에 가까운 블록만 붙인다(한 프레임에 하나씩)', () => {
    const pres = [codeBlock(root, TEXT_A), codeBlock(root, TEXT_B), codeBlock(root, TEXT_C)];
    const handle = render(root, { maxEngines: 2 });
    const frames = framesIn(root);
    // 화면 가운데(innerHeight / 2)에서 먼 순: 첫 블록이 가장 멀다
    const mid = (globalThis.innerHeight || 768) / 2;
    frames.forEach((f, i) => placeAt(f, mid - 50 + ([5000, 0, 200][i] ?? 0)));
    io().fire(frames.map((f) => [f, true] as const));
    expect(frameQueue.filter(Boolean)).toHaveLength(1);
    flushFrames();
    expect(pres.map((p) => handle.stateOf(p))).toEqual(['pending', 'attached', 'attached']);
    expect(engines).toHaveLength(2);
  });

  it('IntersectionObserver가 없으면 모든 블록을 보이는 블록으로 다룬다', () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    const pre = codeBlock(root, TEXT_A);
    const handle = render(root);
    flushFrames();
    expect(handle.stateOf(pre)).toBe('attached');
  });

  it('스크롤·창 크기 변화 때 순위를 다시 세운다', () => {
    const pres = [codeBlock(root, TEXT_A), codeBlock(root, TEXT_B)];
    const handle = render(root, { maxEngines: 1 });
    const frames = framesIn(root);
    placeAt(frames[0] as Element, 300);
    placeAt(frames[1] as Element, 3000);
    io().fire(frames.map((f) => [f, true] as const));
    flushFrames();
    expect(pres.map((p) => handle.stateOf(p))).toEqual(['attached', 'pending']);
    placeAt(frames[0] as Element, -3000);
    placeAt(frames[1] as Element, 300);
    window.dispatchEvent(new Event('scroll'));
    flushFrames();
    expect(pres.map((p) => handle.stateOf(p))).toEqual(['detached', 'attached']);
    window.dispatchEvent(new Event('resize'));
    flushFrames();
    expect(engines).toHaveLength(2);
  });
});

function attachedBlock(options: RenderErdBlocksOptions = {}) {
  const onChange = vi.fn();
  const pre = codeBlock(root, TEXT_A);
  const holder = placeholder(root, TEXT_B, 42);
  const handle = render(root, { onChange, ...options });
  const frames = framesIn(root);
  frames.forEach((f, i) => placeAt(f, 100 + i * 120));
  io().fire(frames.map((f) => [f, true] as const));
  flushFrames();
  return { pre, holder, handle, frames, onChange };
}

describe('편집 결과 전달 (REQ-UI-014, design.md §6.4)', () => {
  it('편집 변경 알림마다 표준 모양 텍스트를 블록 요소·줄 번호와 함께 onChange로 넘기고 정지 이미지를 만든다', () => {
    const { pre, holder, handle, onChange } = attachedBlock();
    const p1 = engineOf(handle.editorOf(holder)) as FakeEngine;
    p1.schema = schemaWith('b', 'BIGINT');
    p1.emit('change', { cause: 'command' });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith(holder, serializeErd(schemaWith('b', 'BIGINT')), {
      line: 42,
    });
    expect(p1.frames).toHaveLength(1);
    const b1 = engineOf(handle.editorOf(pre)) as FakeEngine;
    b1.emit('change', { cause: 'undo' });
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onChange).toHaveBeenLastCalledWith(pre, TEXT_A, { line: undefined });
  });

  it('외부 교체(replace)는 onChange로 되돌려 보내지 않는다', () => {
    const { holder, handle, onChange } = attachedBlock();
    engineOf(handle.editorOf(holder))?.emit('change', { cause: 'replace' });
    expect(onChange).not.toHaveBeenCalled();
  });

  it('onChange가 없어도 편집 알림을 처리한다', () => {
    const pre = codeBlock(root, TEXT_A);
    const handle = render(root);
    io().fire([[framesIn(root)[0] as Element, true]]);
    flushFrames();
    expect(() =>
      engineOf(handle.editorOf(pre))?.emit('change', { cause: 'command' }),
    ).not.toThrow();
  });
});

describe('분리와 재부착 (REQ-UI-015·016)', () => {
  it('화면 밖으로 나가면 정지 이미지를 남기고 엔진을 해제한다. 다시 보이면 보관한 스키마·화면 위치로 새 엔진을 붙인다', () => {
    const { holder, handle, frames } = attachedBlock();
    const first = engineOf(handle.editorOf(holder)) as FakeEngine;
    first.schema = schemaWith('b', 'TEXT');
    first.viewport = { x: 12, y: -7, zoom: 1.5 };
    io().fire([[frames[1] as Element, false]]);
    flushFrames();
    expect(handle.stateOf(holder)).toBe('detached');
    expect(first.released).toBe(true);
    expect(frames[1]?.contains(first.container)).toBe(false);
    expect(handle.editorOf(holder)).toBeNull();
    const still = stillOf(frames[1] as Element) as HTMLElement;
    expect(still.style.display).not.toBe('none');
    const canvas = still.querySelector('canvas');
    expect(canvas?.width).toBe(4);
    expect(canvas?.height).toBe(2);
    expect(still.querySelector('pre')).toBeNull();

    io().fire([[frames[1] as Element, true]]);
    flushFrames();
    const second = engineOf(handle.editorOf(holder)) as FakeEngine;
    expect(second).not.toBe(first);
    expect(second.options.schema?.tables[0]?.columns[0]?.dataType).toBe('TEXT');
    expect(second.setViewports).toEqual([{ x: 12, y: -7, zoom: 1.5 }]);
    expect(still.style.display).toBe('none');
  });

  it('정지 이미지가 없으면(프레임을 읽을 수 없었음) 분리 표시는 원문 코드 블록이다', () => {
    const { pre, handle, frames } = attachedBlock();
    (engineOf(handle.editorOf(pre)) as FakeEngine).frameNull = true;
    io().fire([[frames[0] as Element, false]]);
    flushFrames();
    const still = stillOf(frames[0] as Element) as HTMLElement;
    expect(still.querySelector('canvas')).toBeNull();
    expect(still.querySelector('pre > code.language-erd')?.textContent).toBe(TEXT_A);
  });

  it('2D 컨텍스트를 얻지 못해도 정지 이미지 캔버스는 이미지 크기로 만든다', () => {
    const { pre, handle, frames } = attachedBlock();
    const spy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    io().fire([[frames[0] as Element, false]]);
    flushFrames();
    spy.mockRestore();
    expect(handle.stateOf(pre)).toBe('detached');
    expect(stillOf(frames[0] as Element)?.querySelector('canvas')?.width).toBe(4);
  });
});

describe('컨텍스트 손실 (REQ-UI-016, design.md §6.3)', () => {
  it('손실 알림이면 같은 엔진을 둔 채 덮개를 걸고, 복원 알림이면 덮개를 걷는다', () => {
    const { pre, handle, frames } = attachedBlock();
    const editor = handle.editorOf(pre);
    const engine = engineOf(editor) as FakeEngine;
    engine.emit('contextlost');
    const still = stillOf(frames[0] as Element) as HTMLElement;
    expect(handle.stateOf(pre)).toBe('restoring');
    expect(handle.editorOf(pre)).toBe(editor);
    expect(engine.released).toBe(false);
    expect(still.style.display).not.toBe('none');
    // 정지 이미지가 없는 블록(편집도 분리도 없었음)의 덮개는 원문 코드 블록이다
    expect(still.querySelector('pre > code.language-erd')?.textContent).toBe(TEXT_A);
    engine.emit('contextrestored');
    expect(handle.stateOf(pre)).toBe('attached');
    expect(still.style.display).toBe('none');
  });

  it('복원 대기 시간 상한을 넘으면 엔진을 해제하고 분리 표시를 한다', () => {
    // requestAnimationFrame은 손으로 돌리는 것을 그대로 둔다
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { pre, handle } = attachedBlock({ restoreTimeoutMs: 1000 });
    const engine = engineOf(handle.editorOf(pre)) as FakeEngine;
    engine.emit('contextlost');
    vi.advanceTimersByTime(999);
    expect(engine.released).toBe(false);
    vi.advanceTimersByTime(1);
    expect(engine.released).toBe(true);
    expect(handle.stateOf(pre)).toBe('detached');
  });
});

describe('실시간 미리보기 updateBlock (REQ-UI-024)', () => {
  it('붙어 있는 블록은 새 원문을 외부 교체 경로(load erd)로 넘긴다', () => {
    const { holder, handle } = attachedBlock();
    const next = serializeErd(schemaWith('b', 'TEXT'));
    expect(handle.updateBlock(holder, next)).toBe(true);
    const engine = engineOf(handle.editorOf(holder)) as FakeEngine;
    expect(engine.loads).toEqual([{ format: 'erd', text: next }]);
  });

  it('붙어 있는 블록의 새 원문에 문법 오류가 있으면 블록 위에 줄 번호가 든 오류 목록을 보이고, 고치면 지운다', () => {
    const { holder, handle } = attachedBlock();
    handle.updateBlock(holder, 'erd 1\ntable x {\n  ???\n}\n');
    const list = holder.querySelector('.erd-js-errors');
    expect(list?.textContent).toContain('3:');
    handle.updateBlock(holder, TEXT_B);
    expect(holder.querySelector('.erd-js-errors')).toBeNull();
  });

  it('붙지 않은 블록은 보관한 원문을 바꾸고 분리 표시를 새 원문으로 바꾼다. 다음 부착은 새 원문으로 한다', () => {
    const pre = codeBlock(root, TEXT_A);
    const handle = render(root);
    const frame = framesIn(root)[0] as HTMLElement;
    expect(handle.updateBlock(pre, TEXT_C)).toBe(true);
    expect(stillOf(frame)?.querySelector('code')?.textContent).toBe(TEXT_C);
    io().fire([[frame, true]]);
    flushFrames();
    expect(engines[0]?.options.schema?.tables[0]?.id).toBe('c');
  });

  it('분리된 블록에 새 원문이 오면 낡은 정지 이미지 대신 새 원문을 보인다', () => {
    const { pre, handle, frames } = attachedBlock();
    io().fire([[frames[0] as Element, false]]);
    flushFrames();
    handle.updateBlock(pre, TEXT_C);
    const still = stillOf(frames[0] as Element) as HTMLElement;
    expect(still.querySelector('canvas')).toBeNull();
    expect(still.querySelector('code')?.textContent).toBe(TEXT_C);
  });

  it('모르는 요소면 false', () => {
    const handle = render(root);
    expect(handle.updateBlock(document.createElement('pre'), TEXT_A)).toBe(false);
  });
});

describe('원문 문법 오류 (acceptance.md §2 경계 사례)', () => {
  it('붙일 때 읽을 수 있는 부분을 그리고 블록 위에 줄 번호가 든 오류 목록을 텍스트로 보인다', () => {
    const pre = codeBlock(root, 'erd 1\ntable a {\n  id INT [pk]\n  ???\n}\n');
    render(root);
    io().fire([[framesIn(root)[0] as Element, true]]);
    flushFrames();
    const list = pre.previousElementSibling;
    expect(list?.className).toBe('erd-js-errors');
    expect(list?.querySelectorAll('li')).toHaveLength(1);
    expect(list?.textContent).toMatch(/^4:\d+ /);
    expect(engines[0]?.options.schema?.tables.map((t) => t.id)).toEqual(['a']);
  });
});

describe('WebGL2 미지원 (결정 O8, SPEC-ENGINE-001 REQ-ENG-010)', () => {
  it('실제 createErd가 안내 문구만 두면 엔진을 해제하고 원문 코드 블록을 그대로 보이며 상한 계산에서 뺀다', () => {
    const a = codeBlock(root, TEXT_A);
    const b = codeBlock(root, TEXT_B);
    // createEditor를 주지 않으면 실제 createErd. happy-dom에는 WebGL2가 없다
    const handle = renderErdBlocks(root, { maxEngines: 1, height: 300 });
    io().fire(framesIn(root).map((f) => [f, true] as const));
    flushFrames();
    expect(handle.stateOf(a)).toBe('unsupported');
    expect(handle.stateOf(b)).toBe('unsupported');
    expect(handle.editorOf(a)).toBeNull();
    expect(a.style.display).toBe('');
    expect(framesIn(root)).toHaveLength(0);
    expect(root.textContent).not.toContain('이 브라우저에서는 표시할 수 없습니다');
    // 미지원 블록에 새 원문이 오면 원문 코드 블록 글자를 바꾼다
    expect(handle.updateBlock(a, TEXT_C)).toBe(true);
    expect(a.textContent).toBe(TEXT_C);
  });

  it('엔진 생성이 예외를 던지면 미지원과 같이 원문을 보이고 이유를 오류 목록에 보인다', () => {
    const pre = codeBlock(root, TEXT_A);
    const handle = render(root, {
      createEditor: () => {
        throw new Error('boom');
      },
    });
    io().fire([[framesIn(root)[0] as Element, true]]);
    flushFrames();
    expect(handle.stateOf(pre)).toBe('unsupported');
    expect(pre.style.display).toBe('');
    expect(pre.previousElementSibling?.textContent).toContain('boom');
  });
});

describe('해제 (acceptance.md §2 경계 사례)', () => {
  it('release는 엔진·관찰자·이벤트·예약 프레임을 정리하고 원문을 되돌린다', () => {
    const { pre, holder, handle } = attachedBlock();
    const live = engines.slice();
    const observer = io();
    window.dispatchEvent(new Event('scroll'));
    handle.release();
    expect(live.every((e) => e.released)).toBe(true);
    expect(observer.disconnected).toBe(true);
    expect(framesIn(root)).toHaveLength(0);
    expect(pre.style.display).toBe('');
    expect(pre.hasAttribute(RENDERED_ATTR)).toBe(false);
    expect(holder.querySelector('pre')?.style.display).toBe('');
    expect(handle.stateOf(pre)).toBeNull();
    flushFrames();
    expect(engines).toHaveLength(live.length);
    // 두 번 불러도 된다
    expect(() => handle.release()).not.toThrow();
  });

  it('해제한 블록은 다시 renderErdBlocks로 바꿀 수 있다', () => {
    codeBlock(root, TEXT_A);
    render(root).release();
    expect(render(root).blocks).toHaveLength(1);
  });
});
