// Gemini·Anthropic API 키 연결 시험. 진짜 서버를 부르지 않는다: 공식 문서의 응답 모양을 흉내 낸다.
import { describe, expect, it, vi } from 'vitest';
import {
  anthropicKeyProblem,
  anthropicMessages,
  anthropicModels,
  anthropicProvider,
} from '../src/anthropic.ts';
import {
  geminiInput,
  geminiKeyModels,
  geminiKeyProblem,
  geminiModels,
  geminiProvider,
} from '../src/gemini.ts';
import { OwnerError, type AiMessage, type AiPart, type AiProvider } from '../src/index.ts';

const KEY = 'sk-ant-test-0123456789';
type Fetch = typeof fetch;

/** 사건들을 한 바이트씩 끊어 보내는 응답(한글도 중간에서 끊긴다) */
function stream(events: readonly object[]): Response {
  const bytes = new TextEncoder().encode(
    events.map((e) => `event: x\ndata: ${JSON.stringify(e)}\n\n`).join(''),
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
const refuse = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status });

const HELLO: readonly AiMessage[] = [{ role: 'user', text: '안녕' }];
const TOOLS = [{ name: 't', description: 'd', inputSchema: { type: 'object' } }];
async function read(
  connect: (fetch: Fetch) => AiProvider,
  answer: Response | Error,
  signal = new AbortController().signal,
) {
  const fetch = vi.fn<Fetch>(() =>
    answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer),
  );
  const parts: AiPart[] = [];
  const sending = connect(fetch).send({
    instructions: '안내',
    messages: HELLO,
    tools: TOOLS,
    signal,
  });
  for await (const part of sending) parts.push(part);
  const [url, init] = fetch.mock.calls[0] ?? [];
  return { parts, url, headers: init?.headers, body: JSON.parse(String(init?.body)) as unknown };
}

const claude =
  (effort: string | null = null) =>
  (fetch: Fetch) =>
    anthropicProvider({ key: KEY, fetch }, 'claude-opus-5-6', { effort });
const gemini =
  (effort: string | null = null) =>
  (fetch: Fetch) =>
    geminiProvider({ key: KEY, fetch }, 'gemini-helium', { effort });

const start = (index: number, content_block: object) => ({
  type: 'content_block_start',
  index,
  content_block,
});
const delta = (index: number, value: object) => ({
  type: 'content_block_delta',
  index,
  delta: value,
});
const stop = (index: number) => ({ type: 'content_block_stop', index });
const end = (stop_reason: string) => [
  { type: 'message_delta', delta: { stop_reason }, usage: { output_tokens: 8 } },
  { type: 'message_stop' },
];
const BEGIN = {
  type: 'message_start',
  message: {
    usage: { input_tokens: 10, cache_creation_input_tokens: 30, cache_read_input_tokens: 50 },
  },
};
const THOUGHT = { type: 'thinking', thinking: '', signature: 'sig' };
const CALL = { type: 'tool_use', id: 'toolu_1', name: 'edit_diagram', input: { put: '표' } };

describe('Anthropic requests', () => {
  it('sends the effort, keeps the fixed part in the cache and reads thoughts, text, calls and tokens', async () => {
    const { parts, url, headers, body } = await read(
      claude('low'),
      stream([
        BEGIN,
        { type: 'ping' },
        start(0, { type: 'thinking', thinking: '', signature: '' }),
        delta(0, { type: 'signature_delta', signature: 'sig' }),
        stop(0),
        start(1, { type: 'text', text: '' }),
        delta(1, { type: 'text_delta', text: '그렸' }),
        delta(1, { type: 'text_delta', text: '어요' }),
        stop(1),
        start(2, { ...CALL, input: {} }),
        delta(2, { type: 'input_json_delta', partial_json: '{"put":' }),
        delta(2, { type: 'input_json_delta', partial_json: '"표"}' }),
        stop(2),
        ...end('tool_use'),
      ]),
    );
    expect(parts).toEqual([
      { type: 'raw', data: THOUGHT },
      { type: 'raw', data: { type: 'text', text: '그렸어요' } },
      { type: 'text', text: '그렸어요' },
      { type: 'raw', data: CALL },
      { type: 'toolCall', id: 'toolu_1', name: 'edit_diagram', input: { put: '표' } },
      { type: 'usage', sent: 90, received: 8 },
    ]);
    expect(url).toBe('https://api.anthropic.com/v1/messages');
    expect(headers).toMatchObject({ 'x-api-key': KEY, 'anthropic-version': '2026-10-21' });
    expect(body).toEqual({
      model: 'claude-opus-5-6',
      max_tokens: 64_000,
      thinking: { type: 'adaptive' },
      output_config: { effort: 'low' },
      tools: [{ name: 't', description: 'd', input_schema: { type: 'object' } }],
      system: [{ type: 'text', text: '안내', cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content: '안녕' }],
      stream: true,
    });
  });

  it('sends the received blocks back unchanged, with every tool result in one message', () => {
    expect(
      anthropicMessages([
        ...HELLO,
        { role: 'assistant', parts: [{ type: 'text', text: '앞의 답' }] },
        { role: 'assistant', parts: [] },
        {
          role: 'assistant',
          parts: [
            { type: 'raw', data: THOUGHT },
            { type: 'raw', data: { type: 'function_call' } },
            { type: 'raw', data: CALL },
            { type: 'toolCall', id: 'toolu_1', name: 'edit_diagram', input: {} },
          ],
        },
        {
          role: 'tool',
          results: [
            { id: 'toolu_1', text: 'Applied.' },
            { id: 'toolu_2', text: 'No.' },
          ],
        },
      ]),
    ).toEqual([
      { role: 'user', content: '안녕' },
      { role: 'assistant', content: '앞의 답' },
      { role: 'assistant', content: [THOUGHT, CALL] },
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 'toolu_1', content: 'Applied.' },
          { type: 'tool_result', tool_use_id: 'toolu_2', content: 'No.' },
        ],
      },
    ]);
  });

  it('gives an unreadable tool input as empty but sends an object back', async () => {
    const { parts, body } = await read(
      claude(),
      stream([
        start(0, { ...CALL, input: {} }),
        delta(0, { type: 'input_json_delta', partial_json: '{' }),
        stop(0),
        ...end('tool_use'),
      ]),
    );
    expect(parts[0]).toEqual({ type: 'raw', data: { ...CALL, input: {} } });
    expect(parts[1]).toMatchObject({ type: 'toolCall', input: null });
    expect(body).not.toHaveProperty('output_config');
  });

  it.each([
    ['cut', [BEGIN], /끊겼어요/],
    ['too long', end('max_tokens'), /너무 길어/],
    ['blocked', end('refusal'), /안전 기준/],
    ['too big', end('model_context_window_exceeded'), /양보다 커요/],
    ['overloaded', [{ type: 'error', error: { type: 'overloaded_error' } }], /서버/],
  ])('explains an answer that is %s', async (_name, events, text) => {
    await expect(read(claude(), stream(events))).rejects.toThrow(text);
  });

  it.each([
    [401, { type: 'authentication_error', message: KEY }, /키가 맞지 않아요/, true],
    [402, { type: 'billing_error' }, /잔액/, true],
    [
      429,
      { type: 'rate_limit_error', details: { error_code: 'enforced_spend_limit_reached' } },
      /잔액/,
      true,
    ],
    [429, { type: 'rate_limit_error' }, /잠시 뒤/, false],
    [404, { type: 'not_found_error' }, /다른 모델/, true],
    [403, { type: 'permission_error', message: 'No access' }, /No access/, true],
    [413, { type: 'request_too_large' }, /양보다 커요/, false],
    [529, {}, /서버/, false],
    [400, { type: 'invalid_request_error', message: 'Bad tool' }, /Bad tool/, false],
  ])('explains %i %j', async (status, error, text, owner) => {
    const failed = await read(claude(), refuse(status, { type: 'error', error })).catch(
      (e: unknown) => e as Error,
    );
    expect(String(failed)).toMatch(text);
    expect(String(failed)).not.toContain(KEY);
    expect(failed instanceof OwnerError).toBe(owner);
  });

  it('reads the models, their sizes and the efforts each one supports', async () => {
    const yes = { supported: true };
    const adaptive = { types: { adaptive: yes } };
    const answer = (response: Response) =>
      anthropicModels({ key: KEY, fetch: () => Promise.resolve(response), url: 'http://x' });
    expect(
      await answer(
        new Response(
          JSON.stringify({
            data: [
              {
                id: 'claude-a',
                display_name: 'Claude A',
                max_input_tokens: 1_000_000,
                capabilities: { thinking: adaptive, effort: { low: yes, xhigh: {}, max: yes } },
              },
              { id: 'claude-b', capabilities: { thinking: adaptive } },
              { id: 'claude-old', capabilities: { thinking: { types: { enabled: yes } } } },
              { id: 'claude-unknown' },
            ],
          }),
        ),
      ),
    ).toEqual([
      {
        id: 'claude-a',
        name: 'Claude A (Anthropic API)',
        efforts: ['low', 'max'],
        effortsExact: true,
        contexts: [1_000_000],
      },
      {
        id: 'claude-b',
        name: 'claude-b (Anthropic API)',
        efforts: [],
        effortsExact: true,
        contexts: [],
      },
    ]);
    expect(await answer(new Response('{}'))).toEqual([]);
    await expect(answer(refuse(401, {}))).rejects.toThrow(/키가 맞지 않아요/);
    await expect(answer(refuse(500, {}))).rejects.toThrow(/서버/);
  });
});

const step = (index: number, value: object) => ({ event_type: 'step.start', index, step: value });
const more = (index: number, value: object) => ({ event_type: 'step.delta', index, delta: value });
const close = (index: number) => ({ event_type: 'step.stop', index });
const completed = (status: string, usage?: object) => ({
  event_type: 'interaction.completed',
  interaction: { status, usage },
});
const FC = {
  type: 'function_call',
  id: 'fc1',
  name: 'edit_diagram',
  signature: 's2',
  arguments: { put: '표' },
};

describe('Gemini requests', () => {
  it('asks without storing and reads thoughts, text, calls and tokens', async () => {
    const { parts, url, headers, body } = await read(
      gemini('minimal'),
      stream([
        { event_type: 'interaction.created', interaction: {} },
        step(0, { type: 'thought' }),
        more(0, { type: 'thought_signature', signature: 's1' }),
        close(0),
        step(1, { type: 'model_output' }),
        step(2, { ...FC, arguments: {} }),
        more(1, { type: 'text', text: '그렸' }),
        more(2, { type: 'arguments_delta', arguments: '{"put":' }),
        more(1, { type: 'text', text: '어요' }),
        more(2, { type: 'arguments_delta', arguments: '"표"}' }),
        close(1),
        close(2),
        completed('requires_action', {
          total_input_tokens: 90,
          total_output_tokens: 8,
          total_thought_tokens: 20,
        }),
      ]),
    );
    expect(parts).toEqual([
      { type: 'raw', data: { type: 'thought', signature: 's1' } },
      {
        type: 'raw',
        data: { type: 'model_output', content: [{ type: 'text', text: '그렸어요' }] },
      },
      { type: 'text', text: '그렸어요' },
      { type: 'raw', data: FC },
      { type: 'toolCall', id: 'fc1', name: 'edit_diagram', input: { put: '표' } },
      { type: 'usage', sent: 90, received: 28 },
    ]);
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/interactions');
    expect(headers).toMatchObject({ 'x-goog-api-key': KEY });
    expect(body).toEqual({
      model: 'gemini-helium',
      system_instruction: '안내',
      input: [{ type: 'user_input', content: '안녕' }],
      tools: [{ type: 'function', name: 't', description: 'd', parameters: { type: 'object' } }],
      generation_config: { thinking_level: 'minimal' },
      store: false,
      stream: true,
    });
  });

  it('takes arguments that come whole with the call, and gives unreadable ones as empty', async () => {
    const { parts, body } = await read(
      gemini(),
      stream([
        step(0, FC),
        close(0),
        step(1, { ...FC, arguments: {} }),
        more(1, { type: 'arguments_delta', arguments: '{' }),
        close(1),
        step(2, { type: 'model_output' }),
        close(2),
        more(9, { type: 'text', text: '?' }),
        close(9),
        completed('completed'),
      ]),
    );
    const calls = parts.filter((p) => p.type === 'toolCall').map((p) => p.input);
    expect(calls).toEqual([{ put: '표' }, null]);
    expect(parts).toHaveLength(5);
    expect(body).not.toHaveProperty('generation_config');
  });

  it('sends the received steps back unchanged, with the tool results', () => {
    const thought = { type: 'thought', signature: 's1' };
    expect(
      geminiInput([
        ...HELLO,
        { role: 'assistant', parts: [{ type: 'text', text: '앞의 답' }] },
        { role: 'assistant', parts: [] },
        {
          role: 'assistant',
          parts: [
            { type: 'raw', data: thought },
            { type: 'raw', data: { type: 'tool_use' } },
            { type: 'raw', data: FC },
          ],
        },
        { role: 'tool', results: [{ id: 'fc1', text: 'Applied.' }] },
      ]),
    ).toEqual([
      { type: 'user_input', content: '안녕' },
      { type: 'model_output', content: [{ type: 'text', text: '앞의 답' }] },
      thought,
      FC,
      { type: 'function_result', call_id: 'fc1', result: [{ type: 'text', text: 'Applied.' }] },
    ]);
  });

  it.each([
    ['cut', [step(0, FC)], /끊겼어요/],
    ['too long', [completed('incomplete')], /너무 길어/],
    [
      'failed',
      [
        {
          event_type: 'interaction.completed',
          interaction: { status: 'failed', errors: [{ code: 'internal_error' }] },
        },
      ],
      /서버/,
    ],
    ['late', [{ event_type: 'error', error: { code: 'gateway_timeout' } }], /서버/],
  ])('explains an answer that is %s', async (_name, events, text) => {
    await expect(read(gemini(), stream(events))).rejects.toThrow(text);
  });

  it.each([
    // 진짜 서버의 모양(2026-12-27에 틀린 키로 확인): 배열로 감싸 보낸다
    [
      400,
      [{ error: { code: 400, message: KEY, details: [{ reason: 'API_KEY_INVALID' }] } }],
      /키가 맞지 않아요/,
      true,
    ],
    [429, { error: { status: 'RESOURCE_EXHAUSTED' } }, /잠시 뒤.*사용 한도/, false],
    [429, { error: { code: 'quota_exceeded' } }, /잔액/, true],
    [403, { error: { status: 'PERMISSION_DENIED', message: 'Denied' } }, /Denied/, true],
    [404, { error: { status: 'NOT_FOUND' } }, /다른 모델/, true],
    [503, null, /서버/, false],
    [400, { error: { message: 'Bad schema' } }, /Bad schema/, false],
  ])('explains %i %j', async (status, body, text, owner) => {
    const failed = await read(gemini(), refuse(status, body)).catch((e: unknown) => e as Error);
    expect(String(failed)).toMatch(text);
    expect(String(failed)).not.toContain(KEY);
    expect(failed instanceof OwnerError).toBe(owner);
  });

  it('checks the key by reading the models and offers the ones we know', async () => {
    const answer = (response: Response) =>
      geminiModels({ key: KEY, fetch: () => Promise.resolve(response), url: 'http://x' });
    const found = await answer(
      new Response('{"models":[{"name":"models/gemini-helium"},{"name":"models/other"}]}'),
    );
    expect(found).toEqual(['gemini-helium', 'other']);
    expect(geminiKeyModels(found)).toMatchObject([
      { id: 'gemini-helium', name: 'Gemini Helium (Gemini API)', effortsExact: true },
    ]);
    expect(await answer(new Response('{}'))).toEqual([]);
    await expect(
      answer(refuse(400, { error: { details: [{ reason: 'API_KEY_INVALID' }] } })),
    ).rejects.toThrow('붙여 넣은 키가 맞지 않아요.');
    await expect(answer(refuse(500, {}))).rejects.toThrow(/서버/);
  });
});

describe('both', () => {
  it.each([
    ['Anthropic', claude()],
    ['Gemini', gemini()],
  ])('%s: explains no network and an empty answer; a stop stays a stop', async (_name, connect) => {
    await expect(read(connect, new TypeError('fetch failed'))).rejects.toThrow(/인터넷/);
    await expect(read(connect, new Response(null))).rejects.toThrow(/끊겼어요/);
    await expect(read(connect, new Response('data: {oops\n\n'))).rejects.toThrow(/끊겼어요/);
    const stopped = new Error('aborted');
    await expect(read(connect, stopped, AbortSignal.abort())).rejects.toBe(stopped);
  });

  it('refuses text that is not a key before sending it', () => {
    expect(anthropicKeyProblem(` ${KEY}\n`)).toBeNull();
    expect(geminiKeyProblem(` ${KEY}\n`)).toBeNull();
    for (const text of [
      'sk-test-0123456789',
      'sk-ant-',
      '한글한글한글한글한글한글한글한글한글한글',
    ]) {
      expect(anthropicKeyProblem(text)).not.toBeNull();
    }
    for (const text of ['hello', 'two words are not a key at all']) {
      expect(geminiKeyProblem(text)).not.toBeNull();
    }
  });
});
