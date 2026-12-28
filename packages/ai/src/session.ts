// 대화 진행. 요청마다 AI와 도구 호출을 주고받고, 편집은 사본에 모았다가 끝에 문서에 한 번 적용한다(요청 하나 = 실행 취소 한 번).
// 문서·모델 연결은 호스트가 준다. 화면에는 상태(AiState) 전체를 알린다.
import type { Schema } from '@erd-js/core/model';
import {
  applyEdit,
  changesBetween,
  parseEdit,
  targetsOf,
  unseenIn,
  type DiagramEdit,
} from './edit.ts';
import { ASK_TOOL, EDIT_TOOL, instructions, READ_TOOL, TOOLS } from './prompt.ts';
import { splitStatements } from './statements.ts';
import { readStatements, viewDiagram, type DiagramView } from './view.ts';
import {
  isRunning,
  type AiAction,
  type AiChange,
  type AiConversation,
  type AiMessage,
  type AiModelOption,
  type AiModelSettings,
  type AiPart,
  type AiProvider,
  type AiState,
  type AiToolCall,
  type AiTurn,
} from './types.ts';

/** 한 요청에서 모델을 부르는 최대 횟수(끝없이 되풀이하지 않게) */
export const MAX_ROUNDS = 8;
/** 다음 요청에 함께 보내는 앞 대화의 수 */
const REMEMBERED = 4;
/** 앞 대화의 요청 글을 다시 보낼 때의 길이 한도 */
const REQUEST_LIMIT = 500;
/** 다이어그램마다 남기는 대화 수와 대화마다 남기는 요청 수. 넘으면 오래된 것부터 버린다 */
export const KEPT_CONVERSATIONS = 30;
export const KEPT_TURNS = 100;
/** AI에 이름을 늘어놓을 때의 한도. 넘으면 수만 적는다 */
const NAMES_LIMIT = 10;

/** 호스트가 주는 문서. 읽을 수 없으면 던진다 */
export interface AiDocument {
  read(): Schema;
  /** 바뀔 때마다 달라지는 값 */
  version(): number;
  /** 문서에 한 번에 쓴다. 쓰지 못했으면 false */
  write(schema: Schema): Promise<boolean>;
  undo(): Promise<void>;
}

/** 화면에 보일 문구. 진행 코드가 만드는 문장은 이것뿐이다 */
export interface AiSessionTexts {
  readonly applied: string;
  readonly nothing: string;
  readonly conflict: string;
  readonly tooLong: string;
  readonly cutShort: string;
}

export const SESSION_TEXTS: AiSessionTexts = {
  applied: '적용했어요.',
  nothing: '바뀐 것이 없어요.',
  conflict: '작업하는 동안 다이어그램이 바뀌어 적용하지 못했어요. 다시 요청해 주세요.',
  tooLong: '여러 번 고쳐 봤지만 맞는 결과를 만들지 못했어요. 요청을 나눠서 말해 주세요.',
  cutShort: '다이어그램은 고쳤지만, 설명을 받는 중에 연결이 끊겼어요.',
};

/** 대화를 두는 곳. 호스트가 정한다 */
export interface AiHistoryStore {
  load(): Promise<readonly AiConversation[]>;
  save(conversations: readonly AiConversation[]): void;
}

export interface AiSessionOptions {
  readonly document: AiDocument;
  /** 요청할 때마다 부른다. 사용자가 고르지 않았으면 null */
  readonly provider: () => Promise<AiProvider | null>;
  /** 고를 수 있는 모델과 지금 고른 것, 이을 수 있는 서비스 */
  readonly models: () => Promise<Pick<AiState, 'model' | 'models' | 'connections'>>;
  readonly setModel: (id: string, settings: AiModelSettings) => Promise<void>;
  /** 서비스를 잇거나 끊는다. 키를 묻고 두는 일은 호스트가 한다 */
  readonly connect?: (id: string, on: boolean) => Promise<void>;
  /** 없으면 대화는 이 진행이 살아 있는 동안만 남는다 */
  readonly history?: AiHistoryStore;
  readonly onState: (state: AiState) => void;
  readonly texts?: AiSessionTexts;
}

export interface AiSession {
  state(): AiState;
  handle(action: AiAction): Promise<void>;
  /** 문서가 바뀌었다(되돌리기 단추를 켜고 끄는 데 쓴다) */
  documentChanged(): void;
  dispose(): void;
}

const plainText = (messages: readonly AiMessage[]): string =>
  messages
    .map((m) => {
      if (m.role === 'user') return m.text;
      if (m.role === 'tool') return m.results.map((r) => r.text).join('\n');
      return m.parts
        .flatMap((p) =>
          p.type === 'text' ? p.text : p.type === 'toolCall' ? JSON.stringify(p.input) : [],
        )
        .join('\n');
    })
    .join('\n');

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

const nameList = (names: readonly string[]): string =>
  names.length <= NAMES_LIMIT
    ? names.join(', ')
    : `${names.slice(0, NAMES_LIMIT).join(', ')} and ${names.length - NAMES_LIMIT} more`;

/** 편집 도구가 준 마무리 말. 있으면 다시 부르지 않고 끝낸다(한 번 더 부르면 같은 내용을 통째로 또 보낸다) */
const summaryOf = (input: unknown): string => {
  const { summary } = (input ?? {}) as Record<string, unknown>;
  return typeof summary === 'string' ? summary.trim() : '';
};

/** 질문 도구의 입력을 읽는다. 모양이 다르면 null */
function parseQuestion(input: unknown): { text: string; choices: string[] } | null {
  const { question, choices } = (input ?? {}) as Record<string, unknown>;
  if (typeof question !== 'string' || !Array.isArray(choices)) return null;
  const list = choices.filter((c): c is string => typeof c === 'string' && c.trim() !== '');
  return list.length > 0 ? { text: question, choices: list.slice(0, 4) } : null;
}

const newConversation = (): AiConversation => ({
  id: crypto.randomUUID(),
  updated: Date.now(),
  turns: [],
});

export function createAiSession(options: AiSessionOptions): AiSession {
  const { document } = options;
  const texts = options.texts ?? SESSION_TEXTS;
  let model: string | null = null;
  let models: readonly AiModelOption[] = [];
  let connections: AiState['connections'] = [];
  /** 보고 있는 대화. 요청은 turns에 있고, 끝날 때마다 kept에 옮긴다 */
  let current = newConversation();
  let turns: readonly AiTurn[] = [];
  /** 기록(최근 것부터) */
  let kept: readonly AiConversation[] = [];
  let selected: readonly string[] = [];
  let nextId = 0;
  /** 진행 중인 요청이 끝나는 때 */
  let ended: Promise<void> = Promise.resolve();
  let running: { readonly abort: AbortController; answer?: (text: string) => void } | null = null;
  /** 마지막으로 쓴 뒤의 문서 버전. 같을 때만 되돌릴 수 있다 */
  let written: number | null = null;
  let couldUndo = false;
  let disposed = false;

  const state = (): AiState => ({
    model,
    models,
    connections,
    selected,
    turns,
    conversation: current.id,
    history: kept.map(({ id, updated, turns: all }) => ({
      id,
      updated,
      title: all[0]?.request ?? '',
      requests: all.length,
    })),
    canUndo: !running && written !== null && written === document.version(),
  });
  const emit = (): void => {
    if (disposed) return;
    const now = state();
    couldUndo = now.canUndo;
    options.onState(now);
  };
  const update = (id: number, patch: Partial<AiTurn>): void => {
    // 늦게 센 토큰은 대화를 옮긴 뒤에 올 수 있다
    if (!turns.some((t) => t.id === id)) return;
    turns = turns.map((t) => {
      if (t.id !== id) return t;
      const { question, ...rest } = t;
      // 질문은 그 단계에서만 보인다. 단계가 그대로면(토큰 수만 왔을 때) 남긴다
      const keep = question && patch.status === undefined ? { question } : {};
      return { ...rest, ...keep, ...patch };
    });
    if (!isRunning(turns.find((t) => t.id === id))) keepCurrent();
    emit();
  };
  const save = (): void => options.history?.save(kept);
  /** 끝난 요청까지의 대화를 기록 맨 위에 둔다 */
  function keepCurrent(): void {
    const finished = turns.filter((t) => !isRunning(t)).slice(-KEPT_TURNS);
    if (finished.length === 0) return;
    current = { ...current, updated: Date.now(), turns: finished };
    kept = [current, ...kept.filter((c) => c.id !== current.id)].slice(0, KEPT_CONVERSATIONS);
    save();
  }
  function show(conversation: AiConversation): void {
    current = conversation;
    turns = conversation.turns;
    // 앞의 결과를 되돌리는 단추는 그 결과를 보고 있을 때만 맞다
    written = null;
    emit();
  }

  /** 저장된 기록을 한 번 읽어 가장 최근 대화에서 이어 간다. 읽지 못하면 새로 시작한다 */
  let loading: Promise<void> | null = options.history
    ? options.history
        .load()
        .catch(() => [])
        .then((saved) => {
          loading = null;
          kept = saved;
          nextId = Math.max(0, ...saved.flatMap((c) => c.turns.map((t) => t.id)));
          if (saved[0]) show(saved[0]);
        })
    : null;

  async function loadModels(): Promise<void> {
    // 목록을 읽지 못하면 쓸 모델이 없는 것과 같다. 이유는 요청할 때 보인다
    ({ model, models, connections } = await options
      .models()
      .catch(() => ({ model: null, models: [], connections: [] })));
    emit();
  }

  /** 고른 것의 이름. 문서를 읽을 수 없으면 비운다 */
  function labels(selection: readonly string[]): string[] {
    try {
      return targetsOf(document.read(), selection).map((t) => t.label);
    } catch {
      return [];
    }
  }

  /** 앞 대화(요청과 답만)와 이번 요청 */
  function opening(
    schema: Schema,
    request: string,
    selection: readonly string[],
  ): { messages: AiMessage[]; view: DiagramView } {
    const past = turns
      .filter((t) => t.status === 'done')
      .slice(-REMEMBERED)
      .flatMap((t): AiMessage[] => [
        {
          role: 'user',
          text: `Request: ${t.request.slice(0, REQUEST_LIMIT)}${t.targets.length > 0 ? `\nSelected: ${nameList(t.targets)}` : ''}`,
        },
        {
          role: 'assistant',
          parts: [
            {
              type: 'text',
              // 바뀐 결과는 지금 다이어그램에 있으므로 이름만 짧게 남긴다
              text: [
                ...(t.asked ?? []).map((q) => `Asked: ${q.question} User: ${q.answer}`),
                t.answer ?? '',
                ...(['removed', 'added', 'changed'] as const).flatMap((kind) => {
                  const names = t.changes.filter((c) => c.kind === kind).map((c) => c.label);
                  return names.length > 0 ? [`${kind}: ${nameList(names)}`] : [];
                }),
              ].join('\n'),
            },
          ],
        },
      ]);
    const recent = turns.filter((t) => t.changes.length > 0).at(-1)?.changes ?? [];
    const view = viewDiagram(
      schema,
      selection,
      request,
      recent.flatMap((c) => c.id ?? []),
    );
    const chosen = targetsOf(schema, selection).map((t) => t.key);
    const all = schema.tables.length > NAMES_LIMIT && chosen.length >= schema.tables.length;
    const names = all ? 'the whole diagram' : nameList(chosen);
    const messages: AiMessage[] = [
      ...past,
      {
        role: 'user',
        text:
          `Current diagram:\n\`\`\`erd\n${view.text}\n\`\`\`\n` +
          `Selected: ${names === '' ? '(nothing)' : names}\n\nRequest: ${request}`,
      },
    ];
    return { messages, view };
  }

  async function ask(request: string, selection: readonly string[]): Promise<void> {
    if (request.trim() === '') return;
    const abort = new AbortController();
    running = { abort };
    const id = (nextId += 1);
    let started = false;
    try {
      const provider = await options.provider();
      if (!provider || abort.signal.aborted) return;
      const start = document.read();
      const targets = targetsOf(start, selection).map((t) => t.label);
      const { messages, view } = opening(start, request, selection);
      turns = [...turns, { id, request, targets, status: 'thinking', changes: [] }];
      started = true;
      emit();
      const result = await converse(id, provider, messages, view, start, document.version(), abort);
      running = null;
      update(id, { status: 'done', ...result });
    } catch (error) {
      running = null;
      if (!started) {
        turns = [...turns, { id, request, targets: [], status: 'failed', changes: [] }];
      }
      update(
        id,
        abort.signal.aborted
          ? { status: 'stopped' }
          : { status: 'failed', answer: messageOf(error) },
      );
    } finally {
      running = null;
    }
  }

  async function converse(
    id: number,
    provider: AiProvider,
    messages: AiMessage[],
    view: DiagramView,
    start: Schema,
    startVersion: number,
    abort: AbortController,
  ): Promise<{ answer: string; changes: readonly AiChange[] }> {
    const edits: DiagramEdit[] = [];
    let draft = start;
    let answer: string | null = null;
    const seen = new Set(view.seen);
    const show = ({ text, seen: keys }: DiagramView): string => {
      for (const key of keys) seen.add(key);
      return text;
    };
    for (let round = 0; round < MAX_ROUNDS && answer === null; round += 1) {
      const parts: AiPart[] = [];
      try {
        for await (const part of provider.send({
          instructions: instructions(),
          messages,
          tools: TOOLS,
          signal: abort.signal,
        })) {
          abort.signal.throwIfAborted();
          if (part.type === 'usage') addTokens(id, part.sent, part.received);
          else parts.push(part);
        }
      } catch (error) {
        // 그림은 이미 완성했는데 마무리 말에서 실패했으면 그림은 살린다
        if (abort.signal.aborted || edits.length === 0) throw error;
        answer = texts.cutShort;
        break;
      }
      abort.signal.throwIfAborted();
      void count(id, provider, messages, parts);
      const calls = parts.filter((p): p is AiToolCall => p.type === 'toolCall');
      if (calls.length === 0) {
        answer = parts
          .map((p) => (p.type === 'text' ? p.text : ''))
          .join('')
          .trim();
        break;
      }
      messages.push({ role: 'assistant', parts });
      const results: { id: string; text: string }[] = [];
      let closing = '';
      let settled = true;
      for (const call of calls) {
        let text: string;
        if (call.name === EDIT_TOOL) {
          update(id, { status: 'drawing' });
          const edit = parseEdit(call.input);
          const blind = edit ? unseenIn(draft, edit, seen) : [];
          const outcome = !edit
            ? ({ ok: false, reason: 'The input does not match the tool schema.' } as const)
            : blind.length > 0
              ? ({
                  ok: false,
                  reason: `These exist and you had not seen them. Base the edit on this:\n${show(readStatements(draft, blind))}`,
                } as const)
              : applyEdit(draft, edit);
          if (!outcome.ok || outcome.notes.length > 0) settled = false;
          if (edit && outcome.ok) {
            draft = outcome.schema;
            edits.push(edit);
            // 방금 쓴 것은 본 것이다
            for (const { key } of splitStatements(edit.put).items) seen.add(key);
            for (const { table, to } of edit.rename) {
              if (seen.has(`table ${table}`)) seen.add(`table ${to}`);
            }
            closing = summaryOf(call.input) || closing;
            text = [
              'Applied.',
              ...outcome.notes.slice(0, NAMES_LIMIT).map((n) => `Note: ${n}`),
            ].join('\n');
          } else {
            text = `Not applied. Fix this and call the tool again:\n${outcome.ok ? '' : outcome.reason}`;
          }
        } else if (call.name === READ_TOOL) {
          settled = false;
          const { names } = (call.input ?? {}) as { names?: unknown };
          text = Array.isArray(names)
            ? show(readStatements(draft, names.map(String)))
            : 'names must be a list of table names.';
        } else if (call.name === ASK_TOOL) {
          settled = false;
          text = await question(id, call.input, abort.signal);
        } else {
          settled = false;
          text = `Unknown tool "${call.name}".`;
        }
        results.push({ id: call.id, text });
      }
      messages.push({ role: 'tool', results });
      if (settled && closing !== '') {
        answer = closing;
        break;
      }
      update(id, { status: 'thinking' });
    }
    if (edits.length === 0) {
      if (answer === null) throw new Error(texts.tooLong);
      return { answer: answer === '' ? texts.nothing : answer, changes: [] };
    }
    // 그동안 사용자가 다이어그램을 고쳤으면 새 내용에 같은 편집을 다시 적용한다
    let base = start;
    if (document.version() !== startVersion) {
      base = document.read();
      draft = base;
      for (const edit of edits) {
        const outcome = applyEdit(draft, edit);
        if (!outcome.ok) throw new Error(texts.conflict);
        draft = outcome.schema;
      }
    }
    const changes = changesBetween(base, draft);
    if (changes.length > 0) {
      if (!(await document.write(draft))) throw new Error(texts.conflict);
      written = document.version();
    }
    const fallback = changes.length > 0 ? texts.applied : texts.nothing;
    return { answer: answer === null || answer === '' ? fallback : answer, changes };
  }

  function addTokens(id: number, sent: number, received: number): void {
    const before = turns.find((t) => t.id === id)?.tokens ?? { sent: 0, received: 0 };
    update(id, { tokens: { sent: before.sent + sent, received: before.received + received } });
  }

  /** 주고받은 양을 센다. 셀 수 없으면 보이지 않을 뿐 요청에는 영향이 없다 */
  async function count(
    id: number,
    provider: AiProvider,
    messages: readonly AiMessage[],
    parts: readonly AiPart[],
  ): Promise<void> {
    if (!provider.count) return;
    try {
      const [sent, received] = await Promise.all([
        provider.count(`${instructions()}\n${JSON.stringify(TOOLS)}\n${plainText(messages)}`),
        provider.count(plainText([{ role: 'assistant', parts }])),
      ]);
      addTokens(id, sent, received);
    } catch {
      // 세기는 참고용이다
    }
  }

  function question(id: number, input: unknown, signal: AbortSignal): Promise<string> {
    const asked = parseQuestion(input);
    if (!asked) return Promise.resolve('The question needs a text and at least one choice.');
    return new Promise((resolve, reject) => {
      const stop = (): void => reject(new Error('stopped'));
      signal.addEventListener('abort', stop, { once: true });
      if (running) {
        running.answer = (text) => {
          signal.removeEventListener('abort', stop);
          if (running) delete running.answer;
          const before = turns.find((t) => t.id === id)?.asked ?? [];
          update(id, {
            status: 'thinking',
            asked: [...before, { question: asked.text, answer: text }],
          });
          resolve(`The user answered: ${text}`);
        };
      }
      update(id, { status: 'asking', question: asked });
    });
  }

  return {
    state,
    async handle(action) {
      if (loading) await loading;
      switch (action.action) {
        case 'ask':
          // 진행 중이면 받지 않는다(화면이 막지만, 나란히 열린 다른 창에서 올 수 있다)
          if (running) return;
          ended = ask(action.request, action.selection);
          return ended;
        case 'select': {
          const names = action.selection.length === 0 ? [] : labels(action.selection);
          if (names.join('\n') === selected.join('\n')) return;
          selected = names;
          emit();
          return;
        }
        case 'answer':
          running?.answer?.(action.text);
          return;
        case 'stop':
          running?.abort.abort();
          return;
        case 'undo':
          if (!state().canUndo) return;
          written = null;
          await document.undo();
          emit();
          return;
        case 'reset':
        case 'open':
        case 'forget': {
          // 하던 요청은 제 대화에 멈춘 것으로 남긴 뒤에 옮긴다
          const leaves =
            action.action === 'reset' || (action.action === 'open') !== (action.id === current.id);
          if (leaves) {
            running?.abort.abort();
            await ended;
          }
          if (action.action === 'reset') return show(newConversation());
          if (action.action === 'open') {
            const found = kept.find((c) => c.id === action.id);
            return found && found.id !== current.id ? show(found) : emit();
          }
          kept = kept.filter((c) => c.id !== action.id);
          save();
          return action.id === current.id ? show(newConversation()) : emit();
        }
        case 'connect':
        case 'disconnect':
          await options.connect?.(action.id, action.action === 'connect');
          return loadModels();
        case 'setModel':
          await options.setModel(action.id, { effort: action.effort, context: action.context });
          return loadModels();
        case 'models':
          return loadModels();
      }
    },
    documentChanged() {
      if (state().canUndo !== couldUndo) emit();
    },
    dispose() {
      disposed = true;
      running?.abort.abort();
    },
  };
}

/** 가장 최근 요청이 진행 중인가 */
export const isBusy = (state: AiState): boolean => isRunning(state.turns.at(-1));
