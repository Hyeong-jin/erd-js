import { parseErd, serializeErd } from '@erd-js/core/model';
import { describe, expect, it, vi } from 'vitest';
import {
  createAiSession,
  isBusy,
  KEPT_CONVERSATIONS,
  MAX_ROUNDS,
  SESSION_TEXTS,
  type AiHistoryStore,
} from '../src/session.ts';
import { EMPTY_STATE } from '../src/types.ts';
import type {
  AiConversation,
  AiMessage,
  AiModelOption,
  AiModelSettings,
  AiPart,
  AiProvider,
  AiState,
} from '../src/types.ts';

/** 시험에서 있어야 하는 값 */
const must = <T>(value: T | null | undefined): T => {
  if (value === null || value === undefined) throw new Error('missing value');
  return value;
};

const TABLE = (name: string): string => `table ${name} "${name}표" {\n  id "번호" BIGINT [pk]\n}`;
type Step = AiPart[] | Error | ((messages: readonly AiMessage[]) => AiPart[] | Promise<AiPart[]>);
const say = (text: string): AiPart => ({ type: 'text', text });
const draw = (input: unknown, id = 'c'): AiPart => ({
  type: 'toolCall',
  id,
  name: 'edit_diagram',
  input,
});

function setup(steps: Step[], text = 'erd 1\n', history?: AiHistoryStore) {
  let version = 1;
  const past: string[] = [];
  const doc = {
    text,
    read: () => parseErd(doc.text).schema,
    version: () => version,
    write: vi.fn((schema: Parameters<typeof serializeErd>[0]) => {
      past.push(doc.text);
      doc.set(serializeErd(schema));
      return Promise.resolve(true);
    }),
    undo: vi.fn(() => {
      doc.set(past.pop() ?? doc.text);
      return Promise.resolve();
    }),
    set(next: string) {
      doc.text = next;
      version += 1;
    },
  };
  let model: AiModelOption = {
    id: 'm',
    name: '시험 모델',
    efforts: ['low', 'high'],
    contexts: [100],
    effort: null,
    context: null,
  };
  const models = vi.fn(() =>
    Promise.resolve({ model: model.id, models: [model], connections: [] }),
  );
  const setModel = vi.fn((id: string, settings: AiModelSettings) => {
    model = { ...model, id, ...settings };
    return Promise.resolve();
  });
  const connect = vi.fn(() => Promise.resolve());
  const states: AiState[] = [];
  const seen: AiMessage[][] = [];
  const provider: { -readonly [K in keyof AiProvider]: AiProvider[K] } = {
    async *send({ messages }) {
      seen.push([...messages]);
      const step = steps.shift() ?? [say('끝')];
      if (step instanceof Error) throw step;
      yield* typeof step === 'function' ? await step(messages) : step;
    },
  };
  const session = createAiSession({
    document: doc,
    provider: () => Promise.resolve(provider),
    models: () => models(),
    setModel,
    connect,
    onState: (s) => states.push(s),
    ...(history && { history }),
  });
  const ask = (request: string, selection: string[] = []): Promise<void> =>
    session.handle({ action: 'ask', request, selection });
  return {
    doc,
    provider,
    session,
    states,
    seen,
    ask,
    models,
    setModel,
    connect,
    last: () => must(session.state().turns.at(-1)),
  };
}

describe('AI session', () => {
  it('draws a draft in one write, shows each step and undoes it once', async () => {
    const s = setup([
      [draw({ put: TABLE('book') })],
      [draw({ put: TABLE('loan') })],
      [say('두 표를 그렸어요.')],
    ]);
    await s.ask('도서관');
    expect(s.doc.write).toHaveBeenCalledTimes(1);
    expect(s.last()).toMatchObject({ status: 'done', answer: '두 표를 그렸어요.' });
    expect(s.last().changes.map((c) => c.label)).toEqual(['book표 (book)', 'loan표 (loan)']);
    expect([...new Set(s.states.map((x) => x.turns[0]?.status))]).toEqual([
      'thinking',
      'drawing',
      'done',
    ]);
    expect(s.session.state()).toMatchObject({ canUndo: true });
    await s.session.handle({ action: 'undo' });
    expect(s.doc.text).toBe('erd 1\n');
    expect(s.session.state().canUndo).toBe(false);
    await s.session.handle({ action: 'undo' });
    expect(s.doc.undo).toHaveBeenCalledTimes(1);
  });

  it('sends the selection and the earlier conversation with a follow-up', async () => {
    const s = setup([[draw({ put: TABLE('book') })], [say('그렸어요.')], [say('네.')]]);
    await s.ask('도서관');
    await s.ask('이걸 고쳐 줘', [s.doc.read().tables[0]?.id ?? '']);
    const sent = JSON.stringify(s.seen[2]);
    expect(sent).toContain('Request: 도서관');
    expect(sent).toContain('added: book표 (book)');
    expect(sent).toContain('Selected: table book');
    expect(sent).not.toContain('@pos');
    expect(s.last()).toMatchObject({ targets: ['book표 (book)'], answer: '네.', changes: [] });
  });

  it('returns a wrong edit to the model with the reason and applies the corrected one', async () => {
    const s = setup([
      [draw({ put: 'rel x(id) ||..o{ y(id)' })],
      [draw(3)],
      [draw({ put: TABLE('a') })],
      [say('')],
    ]);
    await s.ask('x');
    expect(JSON.stringify(s.seen[1]?.at(-1))).toContain('Not applied');
    expect(JSON.stringify(s.seen[2]?.at(-1))).toContain('does not match the tool schema');
    expect(s.last()).toMatchObject({ status: 'done', answer: SESSION_TEXTS.applied });
  });

  it('keeps a finished drawing when only the closing words fail', async () => {
    const s = setup([[draw({ put: TABLE('a') })], new Error('Auto mode needs a prompt')]);
    await s.ask('x');
    expect(s.last()).toMatchObject({ status: 'done', answer: SESSION_TEXTS.cutShort });
    expect(s.doc.text).toContain('table a');
  });

  it('shows the reason when the request fails and can take the next one', async () => {
    const s = setup([new Error('한도를 넘었어요'), [say('안녕')]]);
    await s.ask('x');
    expect(s.last()).toMatchObject({ status: 'failed', answer: '한도를 넘었어요' });
    await s.ask('y');
    expect(s.last()).toMatchObject({ status: 'done', answer: '안녕' });
    // 실패한 요청은 다음 대화에 넣지 않는다
    expect(s.seen[1]).toHaveLength(1);
  });

  it('ends in one call when the edit brings the closing words, and counts the tokens', async () => {
    const s = setup([[draw({ put: TABLE('a'), summary: ' 그렸어요. ' })], [say('부르면 안 됨')]]);
    s.provider.count = (text) => Promise.resolve(text.length);
    await s.ask('x');
    expect(s.seen).toHaveLength(1);
    expect(s.last()).toMatchObject({ status: 'done', answer: '그렸어요.' });
    await vi.waitFor(() => expect(s.last().tokens?.received).toBeGreaterThan(10));
    expect(s.last().tokens?.sent).toBeGreaterThan(1_000);
    s.provider.count = () => Promise.reject(new Error('x'));
    await s.ask('y');
    expect(s.last()).toMatchObject({ status: 'done' });
    expect(s.last().tokens).toBeUndefined();
  });

  it('calls again despite the closing words when the edit has something to fix', async () => {
    const s = setup([
      [draw({ put: TABLE('a'), remove: ['nope'], summary: '끝' })],
      [say('다시 봤어요.')],
    ]);
    await s.ask('x');
    expect(JSON.stringify(s.seen[1]?.at(-1))).toContain('nothing to remove: nope');
    expect(s.last().answer).toBe('다시 봤어요.');
  });

  it('shows a table before it may be replaced, and reads tables on request', async () => {
    const many = Array.from({ length: 200 }, (_, i) => TABLE(`t${i}`)).join('\n');
    const read = (names: unknown): AiPart => ({
      type: 'toolCall',
      id: 'r',
      name: 'read_tables',
      input: { names },
    });
    const blind = `table t70 "새로" {\n  code "코드" INT [pk]\n}`;
    const s = setup(
      [
        [read(['t5']), read('t5')],
        [draw({ put: blind, summary: '끝' })],
        [draw({ rename: [{ table: 't70', to: 'kept' }] })],
        [draw({ columns: [{ table: 'kept', put: 'id "키" BIGINT [pk]' }], summary: '바꿨어요.' })],
      ],
      `erd 1\n${many}\n`,
    );
    await s.ask('코드로 바꿔 줘');
    expect(JSON.stringify(s.seen[0])).not.toContain('t70표\\" {');
    expect(JSON.stringify(s.seen[1]?.at(-1))).toContain('table t5');
    expect(JSON.stringify(s.seen[1]?.at(-1))).toContain('must be a list');
    expect(JSON.stringify(s.seen[2]?.at(-1))).toContain('had not seen them');
    expect(JSON.stringify(s.seen[2]?.at(-1))).toContain('table t70');
    expect(s.seen).toHaveLength(4);
    expect(s.last()).toMatchObject({ status: 'done', answer: '바꿨어요.' });
    expect(s.doc.text).toContain('id "키" BIGINT [pk]');
  });

  it('gives up after too many rounds without a valid edit', async () => {
    const s = setup(Array.from({ length: 20 }, () => [draw({ put: 'rel x(id) ||..o{ y(id)' })]));
    await s.ask('x');
    expect(s.seen).toHaveLength(MAX_ROUNDS);
    expect(s.last()).toMatchObject({ status: 'failed', answer: SESSION_TEXTS.tooLong });
  });

  it('asks the user and passes the answer on', async () => {
    const asked: AiPart = {
      type: 'toolCall',
      id: 'q',
      name: 'ask_user',
      input: { question: '어느 쪽?', choices: ['가', '나'] },
    };
    const s = setup([[asked], [say('나로 했어요.')]]);
    // 토큰 수가 질문보다 늦게 와도 질문은 남는다
    s.provider.count = (text) => new Promise((r) => setTimeout(() => r(text.length), 5));
    const done = s.ask('x');
    await vi.waitFor(() => expect(s.last().tokens).toBeDefined());
    expect(s.last().status).toBe('asking');
    expect(s.last().question).toEqual({ text: '어느 쪽?', choices: ['가', '나'] });
    expect(isBusy(s.session.state())).toBe(true);
    await s.session.handle({ action: 'answer', text: '나' });
    await done;
    expect(JSON.stringify(s.seen[1]?.at(-1))).toContain('The user answered: 나');
    expect(s.last().question).toBeUndefined();
  });

  it('answers a malformed question and an unknown tool without stopping', async () => {
    const s = setup([
      [
        { type: 'toolCall', id: 'q', name: 'ask_user', input: { question: 1 } },
        { type: 'toolCall', id: 'z', name: 'shell', input: {} },
      ],
      [say('네')],
    ]);
    await s.ask('x');
    expect(JSON.stringify(s.seen[1]?.at(-1))).toContain('Unknown tool');
    expect(s.last().status).toBe('done');
  });

  it('stops without touching the diagram, also while a question is open', async () => {
    const s = setup([
      [draw({ put: TABLE('a') })],
      [{ type: 'toolCall', id: 'q', name: 'ask_user', input: { question: '?', choices: ['가'] } }],
    ]);
    const done = s.ask('x');
    await s.ask('둘째 요청은 무시');
    await vi.waitFor(() => expect(s.last().status).toBe('asking'));
    await s.session.handle({ action: 'stop' });
    await done;
    expect(s.last().status).toBe('stopped');
    expect(s.session.state().turns).toHaveLength(1);
    expect(s.doc.write).not.toHaveBeenCalled();
  });

  it('puts the edit on top of what the user changed meanwhile', async () => {
    const s = setup([
      () => {
        s.doc.set(`erd 1\n${TABLE('mine')}\n`);
        return [draw({ put: TABLE('a') })];
      },
      [say('네')],
    ]);
    await s.ask('x');
    expect(s.doc.text).toContain('table mine');
    expect(s.doc.text).toContain('table a');
    expect(s.last().changes.map((c) => c.label)).toEqual(['a표 (a)']);
  });

  it('does not apply when the meanwhile change no longer fits or the write fails', async () => {
    const gone = setup(
      [
        () => {
          gone.doc.set('erd 1\n');
          return [draw({ put: `${TABLE('b')}\nrel mine(id) ||..o{ b(id)` })];
        },
        [say('네')],
      ],
      `erd 1\n${TABLE('mine')}\n`,
    );
    await gone.ask('x');
    expect(gone.last()).toMatchObject({ status: 'failed', answer: SESSION_TEXTS.conflict });
    const refused = setup([[draw({ put: TABLE('a') })], [say('네')]]);
    refused.doc.write.mockResolvedValueOnce(false);
    await refused.ask('x');
    expect(refused.last().status).toBe('failed');
  });

  it('turns undo off once the document changes', async () => {
    const s = setup([[draw({ put: TABLE('a') })], [say('네')]]);
    await s.ask('x');
    const before = s.states.length;
    s.session.documentChanged();
    expect(s.states).toHaveLength(before);
    s.doc.set('erd 1\n');
    s.session.documentChanged();
    expect(s.states.at(-1)?.canUndo).toBe(false);
  });

  it('reads the models, saves the choice with its settings and survives a failed list', async () => {
    const s = setup([]);
    expect(s.session.state()).toMatchObject({ model: null, models: [] });
    await s.session.handle({ action: 'models' });
    expect(s.session.state()).toMatchObject({ model: 'm', models: [{ effort: null }] });
    await s.session.handle({ action: 'setModel', id: 'm', effort: 'high', context: null });
    expect(s.setModel).toHaveBeenCalledWith('m', { effort: 'high', context: null });
    expect(s.states.at(-1)).toMatchObject({ model: 'm', models: [{ effort: 'high' }] });
    s.models.mockRejectedValueOnce(new Error('x'));
    await s.session.handle({ action: 'models' });
    expect(s.session.state()).toMatchObject({ model: null, models: [] });
  });

  it('starts over and stays quiet after dispose', async () => {
    const s = setup([[say('네')]]);
    await s.ask('x');
    await s.session.handle({ action: 'reset' });
    expect(s.session.state().turns).toEqual([]);
    const count = s.states.length;
    s.session.dispose();
    await s.ask('y');
    expect(s.states).toHaveLength(count);
  });

  it('names the current selection for the next request', async () => {
    const s = setup([], `erd 1\n${TABLE('a')}\n`);
    const [table] = s.doc.read().tables;
    await s.session.handle({ action: 'select', selection: [must(table).id] });
    expect(s.session.state().selected).toEqual(['a표 (a)']);
    const count = s.states.length;
    await s.session.handle({ action: 'select', selection: [must(table).id] });
    expect(s.states).toHaveLength(count);
    s.doc.read = () => {
      throw new Error('broken');
    };
    await s.session.handle({ action: 'select', selection: ['x'] });
    expect(s.session.state().selected).toEqual([]);
  });

  it('does nothing when no model is chosen', async () => {
    const session = createAiSession({
      document: setup([]).doc,
      provider: () => Promise.resolve(null),
      models: () => Promise.resolve({ model: null, models: [], connections: [] }),
      setModel: () => Promise.resolve(),
      onState: () => undefined,
    });
    await session.handle({ action: 'ask', request: 'x', selection: [] });
    expect(session.state()).toEqual({
      ...EMPTY_STATE,
      conversation: session.state().conversation,
    });
  });
});

/** 저장을 흉내 낸다. 파일처럼 글로 바꿔 두었다가 읽는다 */
function memory(first: readonly AiConversation[] = []) {
  let text = JSON.stringify(first);
  const store: AiHistoryStore = {
    load: () => Promise.resolve(JSON.parse(text) as AiConversation[]),
    save: (list) => (text = JSON.stringify(list)),
  };
  return { store, read: () => JSON.parse(text) as AiConversation[] };
}

describe('saved conversations', () => {
  it('goes on from the saved conversation after the window is made again', async () => {
    const { store, read } = memory();
    const first = setup([[draw({ put: TABLE('book'), summary: '그렸어요.' })]], undefined, store);
    await first.ask('도서관');
    expect(read()).toHaveLength(1);
    first.session.dispose();

    const s = setup([[say('네')]], first.doc.text, store);
    // 읽는 동안 온 요청도 앞 대화에 이어진다
    await s.ask('이어서');
    expect(s.session.state().turns.map((t) => t.request)).toEqual(['도서관', '이어서']);
    expect(new Set(s.session.state().turns.map((t) => t.id)).size).toBe(2);
    expect(must(s.seen[0])[0]).toEqual({ role: 'user', text: 'Request: 도서관' });
    expect(s.session.state().history).toMatchObject([{ title: '도서관', requests: 2 }]);
  });

  it('does not offer to undo a result from before', async () => {
    const { store } = memory();
    const first = setup([[draw({ put: TABLE('a'), summary: '끝' })]], undefined, store);
    await first.ask('x');
    expect(first.session.state().canUndo).toBe(true);
    const s = setup([], first.doc.text, store);
    await s.session.handle({ action: 'models' });
    expect(s.session.state()).toMatchObject({ canUndo: false, turns: [{ request: 'x' }] });
  });

  it('keeps the old conversation when a new one starts, and opens and deletes them', async () => {
    const { store, read } = memory();
    const s = setup([], undefined, store);
    await s.ask('첫째');
    const old = s.session.state().conversation;
    await s.session.handle({ action: 'reset' });
    expect(s.session.state()).toMatchObject({ turns: [], history: [{ title: '첫째' }] });
    await s.ask('둘째');
    // 새 대화에는 앞 대화가 섞이지 않는다
    expect(must(s.seen[1])).toHaveLength(1);
    expect(s.session.state().history.map((c) => c.title)).toEqual(['둘째', '첫째']);
    await s.session.handle({ action: 'open', id: old });
    expect(s.session.state().turns.map((t) => t.request)).toEqual(['첫째']);
    await s.session.handle({ action: 'open', id: 'none' });
    expect(s.session.state().conversation).toBe(old);
    await s.session.handle({ action: 'forget', id: old });
    expect(s.session.state().turns).toEqual([]);
    expect(read().map((c) => c.turns[0]?.request)).toEqual(['둘째']);
  });

  it('leaves a running request stopped in its own conversation', async () => {
    const { store, read } = memory();
    const s = setup(
      [
        [
          {
            type: 'toolCall',
            id: 'q',
            name: 'ask_user',
            input: { question: '?', choices: ['가'] },
          },
        ],
      ],
      undefined,
      store,
    );
    const done = s.ask('x');
    await vi.waitFor(() => expect(s.last().status).toBe('asking'));
    expect(read()).toEqual([]);
    await s.session.handle({ action: 'reset' });
    await done;
    expect(s.session.state().turns).toEqual([]);
    expect(read()).toMatchObject([{ turns: [{ request: 'x', status: 'stopped' }] }]);
    // 바로 다음 요청을 받는다
    await s.ask('y');
    expect(s.last()).toMatchObject({ request: 'y', status: 'done' });
  });

  it('drops the oldest conversations and starts fresh when the history cannot be read', async () => {
    const many = Array.from({ length: KEPT_CONVERSATIONS }, (_, i) => ({
      id: `c${i}`,
      updated: 1,
      turns: [{ id: i + 1, request: `r${i}`, targets: [], status: 'done', changes: [] }],
    })) satisfies AiConversation[];
    const { store, read } = memory(many);
    const s = setup([], undefined, store);
    await s.session.handle({ action: 'reset' });
    await s.ask('새것');
    expect(read()).toHaveLength(KEPT_CONVERSATIONS);
    expect(read()[0]?.turns[0]?.request).toBe('새것');
    expect(read().some((c) => c.id === `c${KEPT_CONVERSATIONS - 1}`)).toBe(false);

    const broken = setup([], undefined, {
      load: () => Promise.reject(new Error('disk')),
      save: () => undefined,
    });
    await broken.ask('x');
    expect(broken.last().status).toBe('done');
  });
});

describe('questions and services', () => {
  it('remembers what the user answered for the next request', async () => {
    const s = setup([
      [
        {
          type: 'toolCall',
          id: 'q',
          name: 'ask_user',
          input: { question: '예약도 받나요?', choices: ['네', '아니요'] },
        },
      ],
      [say('알겠어요.')],
      [say('네')],
    ]);
    const done = s.ask('도서관');
    await vi.waitFor(() => expect(s.last().status).toBe('asking'));
    await s.session.handle({ action: 'answer', text: '전화로만' });
    await done;
    expect(s.last().asked).toEqual([{ question: '예약도 받나요?', answer: '전화로만' }]);
    await s.ask('다음');
    expect(JSON.stringify(must(s.seen[2])[1])).toContain('Asked: 예약도 받나요? User: 전화로만');
  });

  it('hands raw parts back unchanged and adds up the reported tokens', async () => {
    const raw: AiPart = { type: 'raw', data: { type: 'reasoning', encrypted_content: 'x' } };
    const usage: AiPart = { type: 'usage', sent: 100, received: 7 };
    const s = setup([
      [raw, draw({ put: TABLE('a') }), usage],
      [say('끝'), usage],
    ]);
    await s.ask('x');
    const back = must(s.seen[1]).find((m) => m.role === 'assistant');
    expect(back).toEqual({ role: 'assistant', parts: [raw, draw({ put: TABLE('a') })] });
    expect(s.last().tokens).toEqual({ sent: 200, received: 14 });
  });

  it('connects a service through the host and reads the models again', async () => {
    const s = setup([]);
    await s.session.handle({ action: 'connect', id: 'openai' });
    expect(s.connect).toHaveBeenLastCalledWith('openai', true);
    await s.session.handle({ action: 'disconnect', id: 'openai' });
    expect(s.connect).toHaveBeenLastCalledWith('openai', false);
    expect(s.models).toHaveBeenCalledTimes(2);
  });
});
