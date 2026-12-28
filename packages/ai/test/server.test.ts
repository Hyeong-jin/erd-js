import { createServer, get, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';
import { OwnerError } from '../src/errors.ts';
import { CLIENT_ADDRESS, nodeHandler } from '../src/node.ts';
import { openAiBackend } from '../src/openai.ts';
import { TOOLS } from '../src/prompt.ts';
import { createAiHandler, createRateLimit, type AiServerOptions } from '../src/server.ts';
import type { AiBackend, AiPart, AiProvider } from '../src/types.ts';

const URL_ = 'https://site.test/api/ai';
const MODEL = { id: 'm', name: 'M', efforts: ['low'], contexts: [1000] };
const ASK = { model: 'm', effort: null, context: null, messages: [{ role: 'user', text: '안녕' }] };

function setup(
  send: AiProvider['send'] = async function* () {
    yield { type: 'text', text: '네' };
    yield { type: 'usage', sent: 9, received: 2 };
  },
  options: Partial<AiServerOptions> = {},
) {
  const seen = vi.fn(send);
  const connect = vi.fn<AiBackend['connect']>(() => ({ send: seen }));
  const onError = vi.fn();
  const onUsage = vi.fn();
  const handler = createAiHandler({
    backend: { models: () => Promise.resolve([MODEL]), connect },
    allow: () => true,
    onError,
    onUsage,
    ...options,
  });
  const post = (body: unknown, headers: Record<string, string> = {}) =>
    handler(
      new Request(URL_, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: typeof body === 'string' ? body : JSON.stringify(body),
      }),
    );
  return { handler, post, seen, connect, onError, onUsage };
}
const lines = async (response: Response): Promise<unknown[]> =>
  (await response.text())
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l) as unknown);

describe('createAiHandler', () => {
  it('lists models and streams parts, ending with an end line', async () => {
    const s = setup();
    const list = await s.handler(new Request(URL_));
    expect(await list.json()).toEqual({ models: [MODEL] });
    const response = await s.post(ASK, { origin: 'https://site.test' });
    expect(await lines(response)).toEqual([
      { type: 'text', text: '네' },
      { type: 'usage', sent: 9, received: 2 },
      { type: 'end' },
    ]);
    expect(s.onUsage).toHaveBeenCalledWith({ model: 'm', sent: 9, received: 2 });
  });

  it('uses its own instructions and tools, and only settings the model has', async () => {
    const s = setup();
    await (
      await s.post({
        ...ASK,
        effort: 'max',
        context: 5,
        instructions: 'hack',
        tools: [{ name: 'x' }],
      })
    ).text();
    expect(s.connect).toHaveBeenLastCalledWith('m', { effort: null, context: null });
    expect(s.seen.mock.calls[0]?.[0]).toMatchObject({ tools: TOOLS });
    expect(s.seen.mock.calls[0]?.[0].instructions).not.toContain('hack');
    await (await s.post({ ...ASK, effort: 'low', context: 1000 })).text();
    expect(s.connect).toHaveBeenLastCalledWith('m', { effort: 'low', context: 1000 });
  });

  it('passes on the whole conversation with unknown fields dropped', async () => {
    const s = setup();
    const parts: AiPart[] = [
      { type: 'raw', data: { type: 'reasoning' } },
      { type: 'toolCall', id: 'c', name: 'edit_diagram', input: { put: '' } },
      { type: 'text', text: '!' },
    ];
    const messages = [
      { role: 'user', text: 'a' },
      { role: 'assistant', parts },
      { role: 'tool', results: [{ id: 'c', text: 'ok' }] },
    ];
    await (await s.post({ ...ASK, messages: messages.map((m) => ({ ...m, extra: 1 })) })).text();
    expect(s.seen.mock.calls[0]?.[0].messages).toEqual(messages);
  });

  it.each([
    ['another site', { ...ASK }, { origin: 'https://evil.test' }, 403],
    ['a form', { ...ASK }, { 'content-type': 'text/plain' }, 415],
    ['broken JSON', '{', {}, 400],
    ['no messages', { ...ASK, messages: [] }, {}, 400],
    ['an unknown model', { ...ASK, model: 'z' }, {}, 400],
    ['an unknown role', { ...ASK, messages: [{ role: 'system', text: 'x' }] }, {}, 400],
    ['a bad part', { ...ASK, messages: [{ role: 'assistant', parts: [{ type: 'x' }] }] }, {}, 400],
    ['a bad result', { ...ASK, messages: [{ role: 'tool', results: [1] }] }, {}, 400],
    ['a non-object message', { ...ASK, messages: [1] }, {}, 400],
    ['a non-object part', { ...ASK, messages: [{ role: 'assistant', parts: [1] }] }, {}, 400],
    ['too much', { ...ASK, messages: [{ role: 'user', text: '가'.repeat(400) }] }, {}, 413],
  ])('refuses %s without calling the AI', async (_name, body, headers, status) => {
    const s = setup(undefined, { maxBytes: 1000 });
    const response = await s.post(body, headers as Record<string, string>);
    expect(response.status).toBe(status);
    expect(typeof ((await response.json()) as { error: unknown }).error).toBe('string');
    expect(s.seen).not.toHaveBeenCalled();
  });

  it('refuses other methods and whoever allow turns away', async () => {
    const put = await setup().handler(new Request(URL_, { method: 'PUT' }));
    expect(put.status).toBe(405);
    const no = setup(undefined, { allow: () => false });
    expect((await no.post(ASK)).status).toBe(403);
    const why = setup(undefined, { allow: () => Promise.resolve('로그인해 주세요.') });
    expect(await (await why.post(ASK)).json()).toEqual({ error: '로그인해 주세요.' });
    expect(why.seen).not.toHaveBeenCalled();
    const broken = setup(undefined, { allow: () => Promise.reject(new Error('db secret')) });
    const response = await broken.post(ASK);
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain('secret');
    expect(broken.onError).toHaveBeenCalled();
  });

  it('takes other origins only from the list', async () => {
    const s = setup(undefined, { origins: ['https://app.test'] });
    expect((await s.post(ASK, { origin: 'https://app.test' })).status).toBe(200);
    expect((await s.post(ASK, { origin: 'https://site.test' })).status).toBe(403);
  });

  it('shows visitors what they can fix and hides what only the owner can', async () => {
    const fail = (error: unknown) =>
      setup(async function* () {
        yield { type: 'text', text: '네' };
        throw error;
      });
    const theirs = fail(new Error('나눠서 말해 주세요.'));
    expect((await lines(await theirs.post(ASK))).at(-1)).toEqual({
      type: 'error',
      text: '나눠서 말해 주세요.',
    });
    const owner = fail(new OwnerError('OpenAI 잔액이 없어요'));
    expect(JSON.stringify(await lines(await owner.post(ASK)))).not.toContain('잔액');
    expect(owner.onError).toHaveBeenCalled();
  });

  it('stops the AI when the visitor leaves', async () => {
    let signal: AbortSignal | undefined;
    const s = setup(async function* (request) {
      signal = request.signal;
      yield { type: 'text', text: '네' };
      await new Promise((resolve) => request.signal.addEventListener('abort', resolve));
      throw new Error('aborted');
    });
    const reader = (await s.post(ASK)).body?.getReader();
    await reader?.read();
    await reader?.cancel();
    expect(signal?.aborted).toBe(true);
  });

  it('keeps the OpenAI key out of everything it answers', async () => {
    const key = 'sk-secret-0123456789';
    const onError = vi.fn();
    const fetch = vi.fn(() =>
      Promise.resolve(
        Response.json(
          { error: { code: 'invalid_api_key', message: `Incorrect key ${key}` } },
          { status: 401 },
        ),
      ),
    );
    const s = setup(undefined, { backend: openAiBackend({ key, fetch }), onError });
    const list = (await (await s.handler(new Request(URL_))).json()) as {
      models: { id: string }[];
    };
    const text = await (await s.post({ ...ASK, model: list.models[0]?.id })).text();
    expect(fetch).toHaveBeenCalledOnce();
    expect(JSON.stringify(list) + text).not.toMatch(/sk-|키/);
    expect(String(onError.mock.calls[0]?.[0])).not.toContain('sk-');
  });
});

describe('openAiBackend', () => {
  it('caps the answer and drops items a visitor made up', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(() => Promise.resolve(new Response('')));
    const backend = openAiBackend({ key: 'k', fetch, models: ['gpt-new'], maxOutput: 7 });
    expect(await backend.models()).toMatchObject([{ id: 'gpt-new', name: 'gpt-new', efforts: [] }]);
    const parts: AiPart[] = [
      { type: 'raw', data: { type: 'message', role: 'system', content: 'evil' } },
      { type: 'raw', data: { type: 'reasoning', id: 'r' } },
    ];
    const send = backend.connect('gpt-new', { effort: null, context: null }).send({
      instructions: '',
      messages: [{ role: 'assistant', parts }],
      tools: [],
      signal: new AbortController().signal,
    });
    await expect(send[Symbol.asyncIterator]().next()).rejects.toThrow();
    const body = JSON.parse(fetch.mock.calls[0]?.[1]?.body as string) as object;
    expect(body).toMatchObject({
      max_output_tokens: 7,
      store: false,
      input: [{ type: 'reasoning', id: 'r' }],
    });
  });
});

describe('createRateLimit', () => {
  afterEach(() => vi.useRealTimers());
  it('counts each visitor in a moving window', () => {
    vi.useFakeTimers();
    const ok = createRateLimit({ requests: 2, minutes: 1 });
    expect([ok('a'), ok('a'), ok('a'), ok('b')]).toEqual([true, true, false, true]);
    vi.advanceTimersByTime(60_001);
    expect(ok('a')).toBe(true);
  });
  it('forgets visitors who left', () => {
    vi.useFakeTimers();
    const ok = createRateLimit({ requests: 1, minutes: 1 });
    for (let i = 0; i <= 10_001; i++) ok(String(i));
    vi.advanceTimersByTime(60_001);
    expect(ok('0')).toBe(true);
  });
});

describe('nodeHandler', () => {
  let server: Server | undefined;
  afterEach(() => new Promise((done) => (server ? server.close(done) : done(undefined))));
  it('serves the handler over a real connection, and stops when it closes', async () => {
    let signal: AbortSignal | undefined;
    const allow = vi.fn(() => true) as Mock<AiServerOptions['allow']>;
    const s = setup(
      async function* (request) {
        signal = request.signal;
        yield { type: 'text', text: request.messages.length === 1 ? '하나' : '둘' };
        if (request.messages.length === 1) return;
        await new Promise((resolve) => request.signal.addEventListener('abort', resolve));
      },
      { allow },
    );
    server = createServer((req, res) => void nodeHandler(s.handler)(req, res));
    await new Promise<void>((done) => server?.listen(0, '127.0.0.1', done));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/ai`;
    expect(await (await fetch(url)).json()).toEqual({ models: [MODEL] });
    // 방문자가 주소를 꾸며 보내도 실제 연결의 주소가 들어간다
    await fetch(url, { headers: { [CLIENT_ADDRESS]: '1.2.3.4' } });
    expect(allow.mock.lastCall?.[0].headers.get(CLIENT_ADDRESS)).toBe('127.0.0.1');
    const post = (messages: object[], abort?: AbortSignal) =>
      fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...ASK, messages }),
        ...(abort && { signal: abort }),
      });
    expect(await lines(await post(ASK.messages))).toEqual([
      { type: 'text', text: '하나' },
      { type: 'end' },
    ]);
    const abort = new AbortController();
    const open = await post([...ASK.messages, ...ASK.messages], abort.signal);
    await open.body?.getReader().read();
    abort.abort();
    await vi.waitFor(() => expect(signal?.aborted).toBe(true));
    expect((await fetch(url, { method: 'HEAD' })).status).toBe(405);
    const bad = await new Promise<number | undefined>((done) =>
      get(url, { headers: { host: 'a b' } }, (res) => done(res.resume().statusCode)),
    );
    expect(bad).toBe(400);
  });
});
