// 웹사이트의 브라우저 쪽(@erd-js/ai/web). 편집기에 AI 명령창을 붙이고, 요청을 사이트의 서버(@erd-js/ai/server)로 보낸다.
// 브라우저는 AI 서비스를 직접 부르지 않고 키를 받지도 않는다(설계 §7 결정 3).
import type { ErdEditor } from '@erd-js/core';
import type { Schema } from '@erd-js/core/model';
import { addWingTab, showWingTab } from '@erd-js/core/ui';
import { readConversations } from './history.ts';
import {
  createAiSession,
  type AiDocument,
  type AiHistoryStore,
  type AiSessionTexts,
} from './session.ts';
import type { AiBackend, AiModel, AiModelSettings, AiPart } from './types.ts';
import { createAiPanel, type AiPanel, type AiPanelLabels } from './ui/index.ts';
import { createResultFit } from './ui/fit.ts';

/** 연결이 안 될 때 보일 문구 */
export interface AiWebTexts {
  readonly offline: string;
  readonly cut: string;
}

const TEXTS: AiWebTexts = {
  offline: 'AI 서버에 연결하지 못했어요. 잠시 뒤 다시 요청해 주세요.',
  cut: 'AI의 응답이 중간에 끊겼어요. 다시 요청해 주세요.',
};

export interface WebBackendOptions {
  /** createAiHandler를 연 주소 */
  readonly url: string;
  /** 요청마다 붙일 머리글(사이트의 로그인 표 등). AI 서비스의 키를 넣는 곳이 아니다 */
  readonly headers?: () => Record<string, string>;
  readonly fetch?: typeof fetch;
  readonly texts?: Partial<AiWebTexts>;
}

type Line = AiPart | { type: 'end' } | { type: 'error'; text: string };

/** 사이트 서버와 잇는 연결 */
export function webBackend(options: WebBackendOptions): AiBackend {
  const texts = { ...TEXTS, ...options.texts };

  async function call(init: RequestInit): Promise<Response> {
    const request = options.fetch ?? globalThis.fetch;
    let response: Response;
    try {
      response = await request(options.url, {
        ...init,
        headers: { ...options.headers?.(), 'content-type': 'application/json' },
      });
    } catch (error) {
      if (init.signal?.aborted) throw error;
      throw new Error(texts.offline, { cause: error });
    }
    if (response.ok) return response;
    const body = (await response.json().catch(() => null)) as { error?: unknown } | null;
    throw new Error(typeof body?.error === 'string' ? body.error : texts.offline);
  }

  return {
    async models() {
      const response = await call({ method: 'GET' });
      const body = (await response.json().catch(() => null)) as { models?: AiModel[] } | null;
      if (!Array.isArray(body?.models)) throw new Error(texts.offline);
      return body.models;
    },
    connect: (model, { effort, context }) => ({
      // 안내문과 도구는 서버가 정하므로 보내지 않는다
      async *send({ messages, signal }): AsyncGenerator<AiPart> {
        const response = await call({
          method: 'POST',
          signal,
          body: JSON.stringify({ model, effort, context, messages }),
        });
        if (!response.body) throw new Error(texts.cut);
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let rest = '';
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            const lines = (rest + decoder.decode(value, { stream: true })).split('\n');
            rest = lines.pop() ?? '';
            for (const line of lines) {
              const part = JSON.parse(line) as Line;
              if (part.type === 'end') return;
              if (part.type === 'error') throw new ServerError(part.text);
              yield part;
            }
          }
        } catch (error) {
          if (signal.aborted || error instanceof ServerError) throw error;
          throw new Error(texts.cut, { cause: error });
        } finally {
          // 끝까지 읽지 않고 멈췄으면 서버도 멈추게 한다
          void reader.cancel().catch(() => undefined);
        }
        throw new Error(texts.cut);
      },
    }),
  };
}

/** 서버가 알려 준 까닭 */
class ServerError extends Error {}

/** 브라우저 저장소. 막혀 있으면(개인 정보 설정 등) null */
function browserStorage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function readJson(storage: Storage, key: string): unknown {
  try {
    return JSON.parse(storage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}

/** 대화를 이 브라우저에 둔다. 자리가 모자라면 오래된 대화부터 버린다 */
export function browserHistory(diagram: string, storage: Storage): AiHistoryStore {
  const key = `erd-js:ai:${diagram}`;
  return {
    load: () => Promise.resolve(readConversations(readJson(storage, key)) ?? []),
    save(conversations) {
      let list = conversations;
      for (;;) {
        try {
          if (list.length === 0) storage.removeItem(key);
          else storage.setItem(key, JSON.stringify(list));
          return;
        } catch {
          // 저장하지 못해도 이 페이지에서는 대화가 이어진다
          if (list.length === 0) return;
          list = list.slice(0, Math.floor(list.length / 2));
        }
      }
    },
  };
}

/** 편집기를 AI가 읽고 쓰는 문서로 본다. changed는 문서가 바뀔 때마다 부른다 */
function editorDocument(
  editor: ErdEditor,
  changed: () => void,
): { document: AiDocument; stop: () => void } {
  let version = 0;
  // 고른 것이 바뀔 때마다 읽으므로, 큰 다이어그램을 매번 새로 풀지 않게 둔다
  let read: Schema | null = null;
  const stop = editor.on('change', (event) => {
    read = null;
    // 탭만 바꾼 것은 실행 취소에 남지 않는다. 되돌리기를 막지 않는다
    if (event.cause === 'view') return;
    version += 1;
    changed();
  });
  return {
    stop,
    document: {
      read: () => (read ??= JSON.parse(editor.serialize('json')) as Schema),
      version: () => version,
      write(schema) {
        const result = editor.execute({ type: 'replaceSchema', schema });
        return result.ok ? Promise.resolve(true) : Promise.reject(new Error(result.reason.message));
      },
      undo() {
        editor.undo();
        return Promise.resolve();
      },
    },
  };
}

export interface WebAiOptions extends WebBackendOptions {
  /**
   * createErd에 넘긴 요소. 내장 UI의 오른쪽 날개가 있으면(먼저 붙어 있어야 한다) 명령창은 그 "AI" 탭이 되고 툴바에 여는 단추가 생긴다.
   * 날개가 없으면 이 요소의 부모에 뜨는 창이다
   */
  readonly host: HTMLElement;
  /** 대화를 나누어 둘 다이어그램의 이름(문서 번호 등). 없으면 대화는 페이지를 떠날 때 사라진다 */
  readonly diagram?: string;
  /** 대화와 고른 모델을 둘 곳. 기본은 localStorage, null이면 두지 않는다 */
  readonly storage?: Storage | null;
  /** Cmd/Ctrl과 함께 눌러 명령창을 여닫는 영문자. 편집기 안에서만 받는다. 기본 'k', null이면 받지 않는다 */
  readonly shortcut?: string | null;
  readonly labels?: Partial<AiPanelLabels>;
  readonly sessionTexts?: AiSessionTexts;
}

export interface WebAi {
  readonly panel: AiPanel;
  /** 사용자가 쓴 것처럼 요청을 보낸다. 명령창이 열리고 진행이 보인다. 앞 요청이 끝나지 않았으면 보내지 않는다 */
  ask(request: string): void;
  /** 명령창을 치우고 진행 중인 요청을 멈춘다. editor.release()보다 먼저 부른다 */
  destroy(): void;
}

/** 기본 문구는 VS Code에서 할 일을 안내한다 */
const NO_MODELS = '잠시 뒤 다시 열어 주세요';
const SETTINGS_KEY = 'erd-js:ai-model';
interface Saved {
  readonly model?: string;
  readonly settings?: Record<string, AiModelSettings>;
}

/** 편집기에 AI 명령창을 붙인다 */
export function mountAi(editor: ErdEditor, options: WebAiOptions): WebAi {
  const { host, shortcut = 'k' } = options;
  const root = host.parentElement;
  if (!root) throw new Error('mountAi: host must have a parent element');
  const storage = options.storage === undefined ? browserStorage() : options.storage;
  const backend = webBackend(options);
  let saved = ((storage && readJson(storage, SETTINGS_KEY)) ?? {}) as Saved;
  let known: readonly AiModel[] = [];

  const settingsOf = (model: AiModel): AiModelSettings => {
    const { effort = null, context = null } = saved.settings?.[model.id] ?? {};
    return {
      effort: effort !== null && model.efforts.includes(effort) ? effort : null,
      context: context !== null && model.contexts.includes(context) ? context : null,
    };
  };
  /** 고른 모델. 고르지 않았으면 서버가 맨 앞에 둔 것 */
  const chosen = (): AiModel | undefined => known.find((m) => m.id === saved.model) ?? known[0];

  const tab = root.ownerDocument.createElement('div');
  const removeTab = addWingTab(editor, {
    id: 'ai',
    title: 'AI',
    icon: 'spark',
    content: tab,
    onShow: () => panel.open(),
  });
  const panel: AiPanel = createAiPanel(removeTab ? tab : root, {
    onAction: (action) => void session.handle(action),
    selection: () => editor.getSelection(),
    clearSelection: () => editor.clearSelection(),
    onReveal: (id) => editor.focusElement(id),
    onClose: () => host.focus(),
    ...(removeTab && { reveal: () => void showWingTab(editor, 'ai') }),
    labels: { noModels: NO_MODELS, ...options.labels },
  });
  const fit = createResultFit({ panel, editor: () => editor, width: () => host.clientWidth });
  const { document, stop } = editorDocument(editor, () => session.documentChanged());
  const session = createAiSession({
    document,
    async provider() {
      if (known.length === 0) known = await backend.models();
      const model = chosen();
      return model ? backend.connect(model.id, settingsOf(model)) : null;
    },
    async models() {
      known = await backend.models();
      return {
        model: chosen()?.id ?? null,
        models: known.map((m) => ({ ...m, ...settingsOf(m) })),
        connections: [],
      };
    },
    setModel(id, settings) {
      saved = { model: id, settings: { ...saved.settings, [id]: settings } };
      try {
        storage?.setItem(SETTINGS_KEY, JSON.stringify(saved));
      } catch {
        // 저장하지 못해도 이 페이지에서는 고른 대로 쓴다
      }
      return Promise.resolve();
    },
    onState(state) {
      panel.setState(state);
      fit(state);
    },
    ...(storage &&
      options.diagram !== undefined && { history: browserHistory(options.diagram, storage) }),
    ...(options.sessionTexts && { texts: options.sessionTexts }),
  });

  const onKey = (event: KeyboardEvent): void => {
    if (shortcut === null || event.isComposing || event.altKey || event.shiftKey) return;
    if (event.metaKey === event.ctrlKey) return;
    // 한글 자판에서는 key가 자모로 오므로 자리(code)도 본다
    const key = shortcut.toLowerCase();
    if (event.key.toLowerCase() !== key && event.code !== `Key${key.toUpperCase()}`) return;
    event.preventDefault();
    event.stopPropagation();
    panel.toggle();
  };
  root.addEventListener('keydown', onKey, true);
  panel.setTheme(editor.getTheme());
  const stops = [
    stop,
    editor.on('selectionchange', () => panel.selectionChanged()),
    editor.on('themechange', (theme) => panel.setTheme(theme)),
    () => root.removeEventListener('keydown', onKey, true),
  ];
  return {
    panel,
    ask(request) {
      if (!removeTab || !showWingTab(editor, 'ai')) panel.open();
      void session.handle({ action: 'ask', request, selection: editor.getSelection() });
    },
    destroy() {
      for (const off of stops.splice(0)) off();
      session.dispose();
      removeTab?.();
      panel.destroy();
    },
  };
}
