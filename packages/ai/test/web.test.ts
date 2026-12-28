// @vitest-environment happy-dom
// 브라우저 쪽과 서버 쪽을 진짜로 이어 본다: 가짜는 AI 서비스와 화면(그리는 엔진)뿐이다.
import { createStore, parseErd } from '@erd-js/core/model';
import type { ErdEditor } from '@erd-js/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { demoBackend } from '../src/demo.ts';
import { createAiHandler } from '../src/server.ts';
import type { AiConversation, AiPart, AiProvider } from '../src/types.ts';
import { createResultFit } from '../src/ui/index.ts';
import { browserHistory, mountAi, webBackend, type WebAi, type WebAiOptions } from '../src/web.ts';

const URL_ = 'https://site.test/api/ai';
const MODELS = ['a', 'b'].map((id) => ({ id, name: id, efforts: ['low'], contexts: [1000] }));
const draw = (put: string): AiPart[] => [
  { type: 'toolCall', id: 'c', name: 'edit_diagram', input: { put, summary: '그렸어요' } },
];

/** 저장소와 알림만 진짜인 편집기 */
function fakeEditor() {
  const store = createStore(parseErd('erd 1\ntable member "회원" {\n  id BIGINT [pk]\n}').schema);
  const listeners = new Map<string, Set<(value: unknown) => void>>();
  const emit = (type: string, value: unknown): void =>
    listeners.get(type)?.forEach((listener) => listener(value));
  store.subscribe((event) => emit('change', event));
  let left = 0;
  const editor = {
    execute: store.execute,
    undo: () => store.undo() !== null,
    serialize: vi.fn(() => JSON.stringify(store.getSchema())),
    getSelection: () => [] as string[],
    clearSelection: vi.fn(),
    focusElement: vi.fn(() => true),
    getTheme: () => 'light',
    fitAll: vi.fn(),
    getViewInsets: () => ({ left }),
    setViewInsets: vi.fn((insets: { left: number }) => (left = insets.left)),
    on(type: string, listener: (value: unknown) => void) {
      const set = listeners.get(type) ?? new Set();
      listeners.set(type, set.add(listener));
      return () => set.delete(listener);
    },
  };
  return { editor: editor as unknown as ErdEditor, raw: editor, store, emit, listeners };
}

let ai: WebAi | undefined;
beforeEach(() => localStorage.clear());
afterEach(() => {
  ai?.destroy();
  document.body.replaceChildren();
});

function setup(send: AiProvider['send'], options: Partial<WebAiOptions> = {}) {
  const connect = vi.fn(() => ({ send }));
  const handler = createAiHandler({
    backend: { models: () => Promise.resolve(MODELS), connect },
    allow: () => true,
  });
  const fetch = vi.fn((url: unknown, init?: RequestInit) =>
    handler(new Request(url as string, init)),
  ) as unknown as typeof globalThis.fetch;
  const e = fakeEditor();
  const root = document.createElement('div');
  const host = document.createElement('div');
  host.tabIndex = 0;
  root.append(host);
  document.body.append(root);
  ai = mountAi(e.editor, { host, url: URL_, fetch, ...options });
  const press = (init: KeyboardEventInit, on: HTMLElement = host): boolean =>
    on.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
  const ask = async (text: string): Promise<void> => {
    if (!ai?.panel.isOpen) ai?.panel.open();
    await vi.waitFor(() => expect(root.textContent).toMatch(/[ab]/));
    const input = root.querySelector('textarea');
    if (!input) throw new Error('no input');
    input.value = text;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    press({ key: 'Enter' }, input);
  };
  const names = (): string[] => e.store.getSchema().tables.map((t) => t.physicalName);
  return { ...e, root, host, press, ask, names, connect, fetch };
}

describe('mountAi', () => {
  it('draws what the AI answers, as one undo step, and fits it into view', async () => {
    const s = setup(async function* () {
      yield* draw('table book "책" {\n  id BIGINT [pk]\n}');
    });
    await s.ask('책 테이블');
    await vi.waitFor(() => expect(s.names()).toEqual(['member', 'book']));
    await vi.waitFor(() => expect(s.root.textContent).toContain('그렸어요'));
    expect(s.raw.fitAll).toHaveBeenCalledOnce();
    [...s.root.querySelectorAll('button')].find((b) => b.textContent === '되돌리기')?.click();
    await vi.waitFor(() => expect(s.names()).toEqual(['member']));
    expect(s.store.canUndo()).toBe(false);
  });

  it('shows why the AI failed and changes nothing', async () => {
    // eslint-disable-next-line require-yield
    const s = setup(async function* () {
      throw new Error('나눠서 말해 주세요.');
    });
    await s.ask('책');
    await vi.waitFor(() => expect(s.root.textContent).toContain('나눠서 말해 주세요.'));
    expect(s.store.canUndo()).toBe(false);
  });

  it('keeps conversations per diagram and the chosen model in the browser', async () => {
    const send: AiProvider['send'] = async function* () {
      yield { type: 'text', text: '안녕하세요' };
    };
    const s = setup(send, { diagram: 'one' });
    await s.ask('인사');
    await vi.waitFor(() => expect(localStorage.getItem('erd-js:ai:one')).toContain('인사'));
    ai?.destroy();
    localStorage.setItem(
      'erd-js:ai-model',
      JSON.stringify({ model: 'b', settings: { b: { effort: 'low', context: 5 } } }),
    );
    const again = setup(send, { diagram: 'one' });
    await vi.waitFor(() => expect(again.root.textContent).toContain('안녕하세요'));
    await again.ask('또');
    await vi.waitFor(() =>
      expect(again.connect).toHaveBeenCalledWith('b', { effort: 'low', context: null }),
    );
    ai?.destroy();
    expect(setup(send, { diagram: 'two' }).root.textContent).not.toContain('안녕하세요');
  });

  it('opens with Cmd/Ctrl+K inside the editor only, on a Korean keyboard too', () => {
    const none: AiProvider['send'] = async function* () {};
    const s = setup(none);
    const open = () => ai?.panel.isOpen;
    s.press({ key: 'k', ctrlKey: true }, document.body);
    s.press({ key: 'k' });
    s.press({ key: 'k', ctrlKey: true, shiftKey: true });
    expect(open()).toBe(false);
    expect(s.press({ key: 'ㅏ', code: 'KeyK', metaKey: true })).toBe(false);
    expect(open()).toBe(true);
    ai?.destroy();
    expect(s.root.querySelector('[data-erd-ai]')).toBeNull();
    expect([...s.listeners.values()].every((set) => set.size === 0)).toBe(true);
    const off = setup(none, { shortcut: null });
    off.press({ key: 'k', ctrlKey: true });
    expect(open()).toBe(false);
  });

  it('reads the diagram again only after it changed', async () => {
    const s = setup(async function* () {
      yield { type: 'text', text: '네' };
    });
    ai?.panel.open();
    s.raw.getSelection = () => [s.store.getSchema().tables[0]?.id ?? ''];
    for (let i = 0; i < 3; i++) s.emit('selectionchange', []);
    expect(s.raw.serialize).toHaveBeenCalledOnce();
    await s.ask('인사');
    await vi.waitFor(() => expect(s.root.textContent).toContain('네'));
  });

  it('says so when the server has no answer', async () => {
    const s = setup(async function* () {}, {
      fetch: () => Promise.reject(new TypeError('Failed to fetch')),
    });
    ai?.panel.open();
    const input = s.root.querySelector('textarea') as HTMLTextAreaElement;
    input.value = '책';
    s.press({ key: 'Enter' }, input);
    await vi.waitFor(() => expect(s.root.textContent).toContain('AI 서버에 연결하지 못했어요'));
  });
});

describe('demoBackend', () => {
  const SHOP = `erd 1
table customer "고객" {
  id BIGINT [pk]
}
table orders "주문" {
  id BIGINT [pk]
}`;
  const demo = (text = SHOP) => {
    const s = setup(
      demoBackend({ delay: 0 }).connect('demo', { effort: null, context: null }).send,
    );
    s.store.setSchema(parseErd(text).schema);
    return s;
  };
  const choose = async (s: ReturnType<typeof setup>, text: string): Promise<void> => {
    const find = () => [...s.root.querySelectorAll('button')].find((b) => b.textContent === text);
    await vi.waitFor(() => expect(find()).toBeDefined());
    find()?.click();
  };
  it.each([
    ['쿠폰 기능 추가해줘', ['customer', 'orders', 'coupon', 'customer_coupon']],
    ['Add coupons', ['customer', 'orders', 'coupon', 'customer_coupon']],
  ])('draws for %s', async (request, tables) => {
    const s = demo();
    ai?.ask(request);
    ai?.ask('두 번째 요청은 앞의 것이 끝날 때까지 받지 않는다');
    await vi.waitFor(() => expect(s.names()).toEqual(tables));
    expect(ai?.panel.isOpen).toBe(true);
    expect(s.root.textContent).not.toContain('두 번째');
  });
  it('adds a column', async () => {
    const s = demo();
    ai?.ask('고객에 전화번호 추가해줘');
    await vi.waitFor(() =>
      expect(s.store.getSchema().tables[0]?.columns.map((c) => c.physicalName)).toContain('phone'),
    );
  });
  it.each([
    ['배송 추가해줘', '네, 나눠 보내요'],
    ['Add shipping', 'No, only one'],
  ])('asks back for %s', async (request, choice) => {
    const s = demo();
    ai?.ask(request);
    await choose(s, choice);
    await vi.waitFor(() => expect(s.names()).toContain('shipment'));
    const order = s.store.getSchema().tables.find((t) => t.physicalName === 'shipment')?.columns[1];
    expect(order?.unique ?? false).toBe(choice.startsWith('No'));
  });
  it('explains what it can do, and what it needs', async () => {
    const s = demo();
    ai?.ask('도서관');
    await vi.waitFor(() => expect(s.root.textContent).toContain('정해진 답만 하는 데모'));
    ai?.destroy();
    const empty = demo('erd 1\n');
    ai?.ask('쿠폰 추가해줘');
    await vi.waitFor(() => expect(empty.root.textContent).toContain('테이블이 있어야'));
  });
});

describe('webBackend', () => {
  const collect = async (response: () => Response | Promise<Response>) => {
    const backend = webBackend({ url: URL_, fetch: async () => response() });
    const out: AiPart[] = [];
    const parts = backend.connect('a', { effort: null, context: null }).send({
      instructions: '',
      messages: [],
      tools: [],
      signal: new AbortController().signal,
    });
    for await (const part of parts) out.push(part);
    return out;
  };
  it('reads lines cut anywhere', async () => {
    const bytes = new TextEncoder().encode('{"type":"text","text":"한글"}\n{"type":"end"}\n');
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        for (const b of bytes) c.enqueue(Uint8Array.of(b));
        c.close();
      },
    });
    expect(await collect(() => new Response(body))).toEqual([{ type: 'text', text: '한글' }]);
  });
  it.each([
    ['a cut answer', new Response('{"type":"text","text":"x"}\n'), '중간에 끊겼어요'],
    ['a broken answer', new Response('<html>\n'), '중간에 끊겼어요'],
    ['a page instead of the handler', new Response('no', { status: 404 }), '연결하지 못했어요'],
    ['a refusal', Response.json({ error: '너무 많아요' }, { status: 403 }), '너무 많아요'],
  ])('explains %s', async (_name, response, text) => {
    await expect(collect(() => response)).rejects.toThrow(text);
  });
  it('explains a model list it cannot read', async () => {
    const backend = webBackend({ url: URL_, fetch: async () => new Response('<html>') });
    await expect(backend.models()).rejects.toThrow('연결하지 못했어요');
  });
});

describe('browserHistory', () => {
  const talk = (id: string): AiConversation => ({
    id,
    updated: 1,
    turns: [{ id: 1, request: id, targets: [], status: 'done', changes: [] }],
  });
  it('drops the oldest when the browser is full, and ignores what it cannot read', async () => {
    let data: string | null = '{';
    const storage = {
      getItem: () => data,
      setItem: (_key: string, value: string) => {
        if (value.length > 150) throw new Error('quota');
        data = value;
      },
      removeItem: () => (data = null),
    } as unknown as Storage;
    const history = browserHistory('d', storage);
    expect(await history.load()).toEqual([]);
    history.save(['new', 'b', 'c', 'old'].map(talk));
    expect((await history.load()).map((c) => c.id)).toEqual(['new']);
    history.save([talk('x'.repeat(200))]);
    expect(await history.load()).toEqual([]);
  });
});

describe('createResultFit', () => {
  it('fits beside an open panel when there is room', () => {
    const { raw } = fakeEditor();
    const fit = createResultFit({ panel: { isOpen: true }, editor: () => raw, width: () => 1200 });
    const at = (status: 'thinking' | 'done') =>
      ({
        turns: [{ id: 1, status, changes: [{ kind: 'added', label: 'x' }] }],
      }) as unknown as Parameters<typeof fit>[0];
    fit(at('done'));
    expect(raw.fitAll).not.toHaveBeenCalled();
    fit(at('thinking'));
    fit(at('done'));
    expect(raw.fitAll).toHaveBeenCalledOnce();
    expect(raw.setViewInsets.mock.calls.map(([i]) => i.left)).toEqual([376, 0]);
  });
});
