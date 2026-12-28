// OpenAI API 키 연결 시험. 진짜 서버를 부르지 않는다: 공식 문서의 응답 모양을 흉내 낸다.
import type { AiMessage, AiPart } from '../src/index.ts';
import { describe, expect, it, vi } from 'vitest';
import {
  keyProblem,
  openAiErrorText,
  openAiInput,
  openAiKeyModels,
  openAiModels,
  openAiProvider,
} from '../src/openai.ts';
import { readEvents } from '../src/http.ts';

const KEY = 'sk-test-0123456789';
type Fetch = typeof fetch;

/** 사건들을 한 바이트씩 끊어 보내는 응답(한글도 중간에서 끊긴다) */
function stream(events: readonly object[], end = '\n\n'): Response {
  const bytes = new TextEncoder().encode(
    events.map((e) => `event: x\r\ndata: ${JSON.stringify(e)}\r\n`).join('\r\n') + end,
  );
  return new Response(
    new ReadableStream({
      start(controller) {
        for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
        controller.close();
      },
    }),
  );
}
const refuse = (status: number, error: object): Response =>
  new Response(JSON.stringify({ error }), { status });

const CALL = {
  type: 'function_call',
  id: 'fc_1',
  call_id: 'call_1',
  name: 'edit_diagram',
  arguments: '{"put":"표"}',
};
const THOUGHT = { type: 'reasoning', id: 'rs_1', encrypted_content: 'abc', summary: [] };
const DONE = {
  type: 'response.completed',
  response: { usage: { input_tokens: 90, output_tokens: 8 } },
};
const item = (value: object) => ({
  type: 'response.output_item.done',
  output_index: 0,
  item: value,
});

async function run(
  answer: Response | Error,
  messages: readonly AiMessage[] = [{ role: 'user', text: '안녕' }],
  signal = new AbortController().signal,
) {
  const fetch = vi.fn<Fetch>(() =>
    answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer),
  );
  const provider = openAiProvider({ key: KEY, fetch }, 'gpt-6.2-sol', { effort: 'low' });
  const parts: AiPart[] = [];
  const send = async (): Promise<AiPart[]> => {
    for await (const part of provider.send({
      instructions: '안내',
      messages,
      tools: [{ name: 't', description: 'd', inputSchema: { type: 'object' } }],
      signal,
    })) {
      parts.push(part);
    }
    return parts;
  };
  return { fetch, send, parts };
}

describe('OpenAI requests', () => {
  it('asks without storing and reads thoughts, text, calls and tokens', async () => {
    const message = { type: 'message', content: [{ type: 'output_text', text: '그렸어요' }] };
    const { fetch, send } = await run(
      stream([
        { type: 'response.created' },
        { type: 'response.output_text.delta', delta: '그' },
        item(THOUGHT),
        item(message),
        item(CALL),
        DONE,
      ]),
    );
    expect(await send()).toEqual([
      { type: 'raw', data: THOUGHT },
      { type: 'raw', data: message },
      { type: 'text', text: '그렸어요' },
      { type: 'raw', data: CALL },
      { type: 'toolCall', id: 'call_1', name: 'edit_diagram', input: { put: '표' } },
      { type: 'usage', sent: 90, received: 8 },
    ]);
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBe('https://api.openai.com/v1/responses');
    expect(init?.headers).toMatchObject({ authorization: `Bearer ${KEY}` });
    expect(JSON.parse(String(init?.body))).toEqual({
      model: 'gpt-6.2-sol',
      instructions: '안내',
      input: [{ role: 'user', content: '안녕' }],
      tools: [
        {
          type: 'function',
          name: 't',
          description: 'd',
          parameters: { type: 'object' },
          strict: false,
        },
      ],
      reasoning: { effort: 'low' },
      store: false,
      stream: true,
    });
  });

  it('sends the received items back once, with the tool results', () => {
    expect(
      openAiInput([
        { role: 'user', text: '앞' },
        { role: 'assistant', parts: [{ type: 'text', text: '앞의 답' }] },
        { role: 'assistant', parts: [] },
        {
          role: 'assistant',
          parts: [
            { type: 'raw', data: THOUGHT },
            { type: 'raw', data: CALL },
            { type: 'toolCall', id: 'call_1', name: 'edit_diagram', input: {} },
          ],
        },
        { role: 'tool', results: [{ id: 'call_1', text: 'Applied.' }] },
      ]),
    ).toEqual([
      { role: 'user', content: '앞' },
      { role: 'assistant', content: '앞의 답' },
      THOUGHT,
      CALL,
      { type: 'function_call_output', call_id: 'call_1', output: 'Applied.' },
    ]);
  });

  it('passes an unreadable tool input on as empty and shows a refusal as text', async () => {
    const { send } = await run(
      stream([
        item({ ...CALL, arguments: '{' }),
        item({ type: 'message', content: [{ type: 'refusal', refusal: '안 돼요' }] }),
        DONE,
      ]),
    );
    const parts = await send();
    expect(parts).toContainEqual({
      type: 'toolCall',
      id: 'call_1',
      name: 'edit_diagram',
      input: null,
    });
    expect(parts).toContainEqual({ type: 'text', text: '안 돼요' });
  });

  it.each([
    ['cut before the end', [item(CALL)], /끊겼어요/],
    [
      'too long',
      [
        {
          type: 'response.incomplete',
          response: { incomplete_details: { reason: 'max_output_tokens' } },
        },
      ],
      /너무 길어/,
    ],
    [
      'filtered',
      [
        {
          type: 'response.incomplete',
          response: { incomplete_details: { reason: 'content_filter' } },
        },
      ],
      /안전 기준/,
    ],
    [
      'failed',
      [{ type: 'response.failed', response: { error: { code: 'server_error', message: 'x' } } }],
      /서버/,
    ],
    ['an error event', [{ type: 'error', code: 'rate_limit_exceeded', message: 'x' }], /잠시 뒤/],
  ])('explains an answer that is %s', async (_name, events, text) => {
    const { send } = await run(stream(events));
    await expect(send()).rejects.toThrow(text);
  });

  it('explains a broken line, no network and a refused request; a stop stays a stop', async () => {
    await expect((await run(new Response('data: {oops\n\n'))).send()).rejects.toThrow(/끊겼어요/);
    await expect((await run(new Response(null))).send()).rejects.toThrow(/끊겼어요/);
    await expect((await run(new TypeError('fetch failed'))).send()).rejects.toThrow(/인터넷/);
    await expect(
      (await run(refuse(401, { message: `Incorrect API key: ${KEY}` }))).send(),
    ).rejects.toThrow(/키가 맞지 않아요/);
    const stopped = new Error('aborted');
    await expect((await run(stopped, undefined, AbortSignal.abort())).send()).rejects.toBe(stopped);
  });

  it('reads events split over several data lines and skips the closing mark', async () => {
    const chunks = (async function* () {
      await Promise.resolve();
      yield new TextEncoder().encode(': note\ndata: {"a":\ndata: 1}\n\ndata: [DONE]\n\n');
    })();
    const events: object[] = [];
    for await (const event of readEvents(chunks)) events.push(event);
    expect(events).toEqual([{ a: 1 }]);
  });
});

describe('OpenAI key and models', () => {
  it('never repeats the key in an error', () => {
    for (const status of [401, 0]) {
      const text = openAiErrorText(status, { code: 'invalid_api_key', message: `bad ${KEY}` });
      expect(text).not.toContain('sk-');
    }
  });

  it.each([
    [429, { type: 'insufficient_quota', code: 'credit_balance_exhausted' }, /한도/],
    [429, { code: 'slow_down' }, /잠시 뒤/],
    [404, { code: 'model_not_found' }, /다른 모델/],
    [400, { code: 'context_length_exceeded' }, /양보다 커요/],
    [503, {}, /서버/],
    [400, { message: 'Bad tool' }, /Bad tool/],
    [418, null, /418/],
  ])('explains %i %j', (status, error, text) => {
    expect(openAiErrorText(status, error)).toMatch(text);
  });

  it('checks the key by reading the models', async () => {
    const answer = (response: Response) =>
      openAiModels({ key: KEY, fetch: () => Promise.resolve(response), url: 'http://x' });
    expect(await answer(new Response('{"data":[{"id":"gpt-6-luna"}]}'))).toEqual(['gpt-6-luna']);
    expect(await answer(new Response('{}'))).toBeNull();
    expect(await answer(refuse(403, {}))).toBeNull();
    await expect(answer(refuse(401, {}))).rejects.toThrow(/키가 맞지 않아요/);
    await expect(answer(refuse(500, {}))).rejects.toThrow(/서버/);
  });

  it('offers only the models the key can use', () => {
    expect(openAiKeyModels(null)).toHaveLength(4);
    expect(openAiKeyModels(['gpt-6-luna', 'other'])).toMatchObject([
      { id: 'gpt-6-luna', name: 'GPT-6 Luna (OpenAI API)', effortsExact: true },
    ]);
  });

  it('refuses text that is not a key before sending it', () => {
    expect(keyProblem(` ${KEY}\n`)).toBeNull();
    for (const text of ['hello', 'sk-', 'sk-한글한글한글한글한글', 'sk-abc def ghi jkl']) {
      expect(keyProblem(text)).not.toBeNull();
    }
  });
});
