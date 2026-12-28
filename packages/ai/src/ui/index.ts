// AI 명령창 화면. 다이어그램 위에 뜨는 작은 창 하나에 대화·진행·결과·되돌리기를 모두 보인다(알림 창을 쓰지 않는다).
// 상태는 받아서 그리기만 하고, 누른 것은 onAction으로 알린다. 색과 단추 모양은 내장 UI(@erd-js/core/ui)의 [data-erd-part] 규칙을 따른다.
import { EMPTY_STATE, isRunning, type AiAction, type AiChange, type AiState } from '../types.ts';
import type { AiConversationInfo, AiModelOption, AiModelSettings, AiTurn } from '../types.ts';
import { AI_LABELS, type AiPanelLabels } from './labels.ts';

export { AI_LABELS };
export { createResultFit, type FitEditor, type FitOptions } from './fit.ts';
export type { AiPanelLabels };

export interface AiPanelOptions {
  readonly onAction: (action: AiAction) => void;
  /** 지금 고른 요소 ID */
  readonly selection: () => readonly string[];
  readonly clearSelection: () => void;
  /** 결과에서 요소 이름을 눌렀다. 지금 없는 요소면 false */
  readonly onReveal: (id: string) => boolean;
  /** 창을 닫았다(캔버스로 초점을 돌려준다) */
  readonly onClose: () => void;
  readonly labels?: Partial<AiPanelLabels>;
}

export interface AiPanel {
  readonly isOpen: boolean;
  open(): void;
  close(): void;
  /** 닫혀 있거나 초점이 밖이면 열고 초점을 준다. 초점이 안이면 닫는다 */
  toggle(): void;
  setState(state: AiState): void;
  setTheme(theme: string): void;
  /** 고른 것이 바뀌었다. 열려 있을 때만 알린다 */
  selectionChanged(): void;
  destroy(): void;
}

/** 창 폭(px). 왼쪽에 세워 다이어그램을 보면서 고르고 이어서 말할 수 있게 한다 */
export const AI_PANEL_WIDTH = 360;

/** 토큰 수를 짧게: 200000 → 200K. 90만이 넘으면 서비스들이 부르는 대로 1M */
export function tokensText(tokens: number): string {
  if (tokens > 900_000) return `${Math.max(1, Math.floor(tokens / 100_000) / 10)}M`;
  return `${Math.round(tokens / 1000)}K`;
}

/** 쓴 토큰 수: 적은 수도 보이게 1000부터 소수 한 자리로 줄인다 */
const usedText = (tokens: number): string =>
  tokens < 1000 ? String(tokens) : `${(tokens / 1000).toFixed(1)}K`;

/** 결과에서 종류마다 바로 보이는 이름 수 */
const SHOWN = 8;

const STYLE = [
  `[data-erd-part][data-erd-ai]{position:absolute;top:56px;left:8px;width:min(${AI_PANEL_WIDTH}px,calc(100% - 16px));max-height:calc(100% - 112px);display:flex;flex-direction:column;gap:8px;padding:10px;z-index:calc(var(--erd-ui-z,0) + 5);box-shadow:var(--erd-ui-card-shadow)}`,
  '[data-erd-part][data-erd-ai][hidden],[data-erd-ai] [hidden]{display:none}',
  // 창이 최대 높이에 닿으면 대화와 기록만 줄어 스크롤된다. 입력칸과 나머지 줄은 눌리지 않는다
  '[data-erd-ai]>:not([data-erd-ai-log],[data-erd-ai-history]){flex:none}',
  '[data-erd-ai-row]{display:flex;align-items:center;gap:6px;flex-wrap:wrap}',
  '[data-erd-ai-row]>[data-erd-ai-gap]{flex:1}',
  '[data-erd-ai-notice]{font-size:12px}[data-erd-ai-notice] a{color:inherit;text-decoration:underline}',
  '[data-erd-ai-log]{overflow:auto;display:flex;flex-direction:column;gap:12px;min-height:0}',
  '[data-erd-ai-log]:empty{display:none}',
  '[data-erd-ai-turn]{display:flex;flex-direction:column;gap:6px}',
  '[data-erd-ai-turn] p{margin:0;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.5}',
  '[data-erd-ai-request]{background:var(--erd-active);border-radius:3px;padding:6px 8px}',
  '[data-erd-ai-muted]{opacity:.75;font-size:12px}',
  '[data-erd-ai-chip]{border:1px solid var(--erd-border);border-radius:3px;padding:1px 6px;font-size:12px;overflow-wrap:anywhere}',
  '[data-erd-part][data-erd-ai] button[data-erd-ai-name]{border:0;background:transparent;padding:2px 4px;text-decoration:underline;text-align:left}',
  '[data-erd-ai-change]{display:flex;flex-wrap:wrap;align-items:center;gap:2px 6px;font-size:12px}',
  '[data-erd-ai-change] b{flex:none}',
  '[data-erd-ai-change="removed"] b,[data-erd-ai-failed]{color:var(--erd-warn)}',
  // 모델 설정 대화상자. 자리·가림막·초점 가두기는 브라우저의 <dialog>가 맡는다
  '[data-erd-part][data-erd-ai-picker]{position:fixed;inset:0;margin:auto;width:min(400px,calc(100% - 32px));height:fit-content;max-height:calc(100% - 32px);padding:12px;box-shadow:var(--erd-ui-card-shadow)}',
  '[data-erd-part][data-erd-ai-picker]:not([open]){display:none}',
  '[data-erd-part][data-erd-ai-picker][open],[data-erd-ai-settings]{display:flex;flex-direction:column;gap:8px}',
  '[data-erd-ai-picker]::backdrop{background:rgb(0 0 0/.35)}',
  '[data-erd-ai-settings]{min-height:0;overflow:auto;padding:2px}',
  '[data-erd-ai-history]{display:flex;flex-direction:column;gap:2px;overflow:auto;min-height:64px}',
  '[data-erd-ai-history]>div{display:flex;align-items:center;gap:4px}',
  '[data-erd-part][data-erd-ai] [data-erd-ai-history] button{outline-offset:-2px;border-color:transparent;background:transparent}',
  '[data-erd-part][data-erd-ai] [data-erd-ai-open]{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px;text-align:left}',
  '[data-erd-ai-open]>span{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
  '[data-erd-part][data-erd-ai] [data-erd-ai-open][aria-current="true"]{background:var(--erd-active)}',
  '[data-erd-ai-models]{display:flex;flex-direction:column;overflow:auto;padding-right:12px;min-height:64px;max-height:280px}',
  '[data-erd-part][data-erd-ai-picker] [data-erd-ai-models] button{flex:none;outline-offset:-2px;display:flex;gap:6px;border-color:transparent;background:transparent;text-align:left}',
  '[data-erd-part][data-erd-ai-picker] [data-erd-ai-models] button::before{content:"";flex:none;width:1em}',
  '[data-erd-part][data-erd-ai-picker] [data-erd-ai-models] button[aria-checked="true"]::before{content:"✓"}',
  '[data-erd-ai-models] button>span:first-child{flex:1;overflow-wrap:anywhere}',
  '[data-erd-ai-segments]{display:flex;gap:4px}',
  '[data-erd-part][data-erd-ai-picker] [data-erd-ai-segments] button{flex:1 1 auto;padding:4px 2px;font-size:12px;white-space:nowrap}',
  '[data-erd-part][data-erd-ai-picker] button[aria-checked="true"]{background:var(--erd-active);border-color:var(--erd-focus)}',
  '[data-erd-part][data-erd-ai] textarea{width:100%;resize:none;padding:8px;line-height:1.4;font-size:14px;max-height:160px}',
  '[data-erd-part] button[data-erd-ai-main]{border-color:var(--erd-focus)}',
].join('');

type Attributes = Readonly<Record<string, string | boolean>>;

export function createAiPanel(root: HTMLElement, options: AiPanelOptions): AiPanel {
  const doc = root.ownerDocument;
  const labels: AiPanelLabels = { ...AI_LABELS, ...options.labels };
  let state: AiState = EMPTY_STATE;

  const el = <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    attributes: Attributes = {},
    ...children: (Node | string)[]
  ): HTMLElementTagNameMap[K] => {
    const node = doc.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) {
      if (value !== false) node.setAttribute(name, value === true ? '' : value);
    }
    node.append(...children);
    return node;
  };
  const button = (text: string, onClick: () => void, attributes: Attributes = {}) => {
    const node = el('button', { type: 'button', ...attributes }, text);
    node.addEventListener('click', onClick);
    return node;
  };

  if (!doc.querySelector('style[data-erd-ai-style]')) {
    doc.head.append(el('style', { 'data-erd-ai-style': true }, STYLE));
  }

  const log = el('div', { 'data-erd-ai-log': true, role: 'log', 'aria-label': labels.title });
  const target = el('div', { 'data-erd-ai-row': true });
  const input = el('textarea', { rows: '2', 'aria-label': labels.title });
  const main = button('', () => (busy() && !asking() ? stop() : send()), {
    'data-erd-ai-main': true,
  });
  const settings = el('div', { 'data-erd-ai-settings': true });
  const done = button(labels.done, () => showPicker(false), { 'data-erd-ai-main': true });
  const picker = el(
    'dialog',
    {
      'data-erd-part': 'aiModel',
      'data-erd-panel': true,
      'data-erd-ai-picker': true,
      'aria-label': labels.model,
    },
    el(
      'div',
      { 'data-erd-ai-row': true },
      el('b', {}, labels.model),
      el('span', { 'data-erd-ai-gap': true }),
      button('×', () => showPicker(false), { 'aria-label': labels.close, title: labels.close }),
    ),
    settings,
    el('div', { 'data-erd-ai-row': true }, el('span', { 'data-erd-ai-gap': true }), done),
  );
  const model = button('', () => showPicker(true), {
    title: labels.model,
    'aria-haspopup': 'dialog',
  });
  /** 고른 모델의 안내(요금제 표시 등) */
  const notice = el('div', { 'data-erd-ai-row': true, 'data-erd-ai-notice': true, hidden: true });
  const reset = button(labels.reset, () => {
    options.onAction({ action: 'reset' });
    showHistory(false);
    input.focus();
  });
  const pastList = el('div', {
    'data-erd-ai-history': true,
    role: 'group',
    'aria-label': labels.history,
    hidden: true,
  });
  const past = button(labels.history, () => showHistory(pastList.hidden === true), {
    'aria-expanded': 'false',
  });
  const panel = el(
    'section',
    {
      'data-erd-part': 'aiCommand',
      'data-erd-panel': true,
      'data-erd-ai': true,
      role: 'dialog',
      'aria-label': labels.title,
      hidden: true,
    },
    el(
      'div',
      { 'data-erd-ai-row': true },
      el('b', {}, labels.title),
      el('span', { 'data-erd-ai-gap': true }),
      past,
      reset,
      button('×', () => close(), { 'aria-label': labels.close, title: labels.close }),
    ),
    pastList,
    log,
    target,
    input,
    el('span', { 'data-erd-ai-muted': true }, labels.hint),
    el('div', { 'data-erd-ai-row': true }, model, el('span', { 'data-erd-ai-gap': true }), main),
    notice,
  );
  root.append(panel, picker);

  const busy = (): boolean => isRunning(state.turns.at(-1));
  const asking = (): boolean => state.turns.at(-1)?.status === 'asking';
  const stop = (): void => options.onAction({ action: 'stop' });

  function renderNotice(given: AiModelOption['notice']): void {
    // 링크는 서비스가 준 것이므로 웹 주소만 연다
    const shown = given && /^https:\/\//.test(given.url) ? given : null;
    notice.hidden = !shown;
    const link = notice.querySelector('a');
    if (!shown || (link?.href === shown.url && link.textContent === shown.link)) return;
    notice.replaceChildren(
      el('span', { 'data-erd-ai-muted': true }, shown.text),
      el('a', { href: shown.url, target: '_blank', rel: 'noreferrer' }, shown.link),
    );
  }

  function send(): void {
    const request = input.value.trim();
    if (request === '') return;
    if (asking()) {
      input.value = '';
      options.onAction({ action: 'answer', text: request });
      return;
    }
    if (busy()) return;
    // 모델을 고르지 않았으면 쓴 글을 둔 채 고르게 한다
    if (state.models.length > 0 && !chosen()) {
      showPicker(true);
      return;
    }
    showPicker(false);
    showHistory(false);
    input.value = '';
    options.onAction({ action: 'ask', request, selection: [...options.selection()] });
  }

  const chosen = (): AiModelOption | undefined => state.models.find((m) => m.id === state.model);
  const effortText = (effort: string): string => labels.efforts[effort] ?? effort;
  /** 기본값이 아닌 설정만: "높음 · 1M" */
  const settingsText = ({ effort, context }: AiModelSettings): string =>
    [effort === null ? '' : effortText(effort), context === null ? '' : tokensText(context)]
      .filter(Boolean)
      .join(' · ');

  function showPicker(visible: boolean): void {
    if (picker.open === visible) return;
    if (!visible) {
      picker.close();
      input.focus();
      return;
    }
    picker.showModal();
    renderPicker();
    options.onAction({ action: 'models' });
    const first =
      settings.querySelector<HTMLElement>('[aria-checked="true"]') ??
      settings.querySelector('button') ??
      done;
    first.focus();
  }

  function showHistory(visible: boolean): void {
    if (pastList.hidden !== visible) return;
    pastList.hidden = !visible;
    log.hidden = visible;
    log.scrollTop = log.scrollHeight;
    past.setAttribute('aria-expanded', String(visible));
    renderHistory();
    if (visible) (pastList.querySelector('button') ?? past).focus();
    else if (pastList.contains(doc.activeElement) || doc.activeElement === doc.body) input.focus();
  }

  const timeText = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  function historyRow({ id, title, updated, requests }: AiConversationInfo): HTMLElement {
    const open = button(
      '',
      () => {
        options.onAction({ action: 'open', id });
        showHistory(false);
      },
      {
        'data-erd-ai-open': true,
        'data-erd-ai-key': `open/${id}`,
        title,
        'aria-current': id === state.conversation ? 'true' : false,
      },
    );
    const when = `${timeText.format(updated)} · ${labels.requests.replace('{n}', String(requests))}`;
    open.append(el('span', {}, title), el('span', { 'data-erd-ai-muted': true }, when));
    const forget = button('×', () => options.onAction({ action: 'forget', id }), {
      'data-erd-ai-key': `forget/${id}`,
      'aria-label': `${labels.forget}: ${title}`,
      title: labels.forget,
    });
    return el('div', {}, open, forget);
  }
  function renderHistory(): void {
    if (pastList.hidden) return;
    const focused = pastList.contains(doc.activeElement)
      ? (doc.activeElement as HTMLElement)
      : null;
    const buttons = [...pastList.querySelectorAll('button')];
    const index = buttons.findIndex((b) => b === focused);
    const key = focused?.dataset.erdAiKey;
    pastList.replaceChildren(
      ...(state.history.length === 0
        ? [el('span', { 'data-erd-ai-muted': true }, labels.noHistory)]
        : state.history.map(historyRow)),
    );
    if (!focused) return;
    // 지운 줄에 있던 초점은 그 자리에 온 줄로 옮긴다
    const next = [...pastList.querySelectorAll('button')];
    (next.find((b) => b.dataset.erdAiKey === key) ?? next[index] ?? next.at(-1) ?? input).focus();
  }

  /** 하나만 고르는 단추 줄. key는 다시 그린 뒤 초점을 되찾는 데 쓴다 */
  function choice(key: string, checked: boolean, pick: () => void, ...content: HTMLElement[]) {
    const node = button('', pick, {
      role: 'radio',
      'aria-checked': String(checked),
      'data-erd-ai-key': key,
    });
    node.append(...content);
    return node;
  }

  function segments<T extends string | number>(
    title: string,
    values: readonly T[],
    now: T | null,
    text: (value: T) => string,
    pick: (value: T | null) => void,
  ): HTMLElement[] {
    const row = [null, ...values].map((value) =>
      choice(
        `${title}/${String(value)}`,
        value === now,
        () => pick(value),
        el('span', {}, value === null ? labels.defaultValue : text(value)),
      ),
    );
    return [
      el('b', {}, title),
      el('div', { 'data-erd-ai-segments': true, role: 'radiogroup', 'aria-label': title }, ...row),
    ];
  }

  let shown = '';
  function renderPicker(): void {
    if (!picker.open) {
      shown = '';
      return;
    }
    // 보일 것이 같으면 그대로 둔다: 누르는 사이에 단추를 새로 만들면 누른 것이 사라진다
    const next = JSON.stringify([state.model, state.models, state.connections]);
    if (next === shown) return;
    shown = next;
    const focused = settings.contains(doc.activeElement);
    const key = focused ? (doc.activeElement as HTMLElement).dataset.erdAiKey : undefined;
    const scroll = settings.querySelector('[data-erd-ai-models]')?.scrollTop ?? 0;
    const refocus = (): void => {
      if (!focused) return;
      const same = [...settings.querySelectorAll<HTMLElement>('[data-erd-ai-key]')].find(
        (node) => node.dataset.erdAiKey === key,
      );
      (same ?? done).focus();
    };
    const services = state.connections.map(({ id, name, connected, kind, label }) =>
      button(
        !connected && label
          ? label
          : (kind === 'login'
              ? labels[connected ? 'signOut' : 'signIn']
              : labels[connected ? 'disconnect' : 'connect']
            ).replace('{name}', name),
        () => options.onAction({ action: connected ? 'disconnect' : 'connect', id }),
        { 'data-erd-ai-key': `service/${id}` },
      ),
    );
    if (state.models.length === 0) {
      settings.replaceChildren(el('span', {}, labels.noModels), ...services);
      refocus();
      return;
    }
    const set = (m: AiModelOption, change: Partial<AiModelSettings>): void =>
      options.onAction({
        action: 'setModel',
        id: m.id,
        effort: m.effort,
        context: m.context,
        ...change,
      });
    const list = el(
      'div',
      { 'data-erd-ai-models': true, role: 'radiogroup', 'aria-label': labels.model },
      ...state.models.map((m) =>
        choice(
          `model/${m.id}`,
          m.id === state.model,
          () => set(m, {}),
          el('span', {}, m.name),
          el('span', { 'data-erd-ai-muted': true }, settingsText(m)),
        ),
      ),
    );
    const now = chosen();
    const rest: HTMLElement[] = [];
    if (!now) rest.push(el('span', {}, labels.pickFirst));
    else {
      if (now.efforts.length > 0) {
        rest.push(
          ...segments(labels.effort, now.efforts, now.effort, effortText, (effort) =>
            set(now, { effort }),
          ),
        );
        if (!now.effortsExact) {
          rest.push(el('span', { 'data-erd-ai-muted': true }, labels.settingsHint));
        }
      }
      if (now.contexts.length > 1) {
        rest.push(
          ...segments(labels.context, now.contexts, now.context, tokensText, (context) =>
            set(now, { context }),
          ),
        );
      } else if (now.contexts[0] !== undefined) {
        rest.push(el('span', {}, `${labels.context}: ${tokensText(now.contexts[0])}`));
      }
    }
    settings.replaceChildren(list, ...rest, ...services);
    list.scrollTop = scroll;
    refocus();
  }

  function nameButton(label: string, id: string): HTMLElement {
    const name = button(
      label,
      () => {
        if (options.onReveal(id)) return;
        name.disabled = true;
        name.title = labels.missing;
        input.focus();
      },
      { 'data-erd-ai-name': true },
    );
    return name;
  }

  function changeRow(kind: AiChange['kind'], changes: readonly AiChange[]): HTMLElement | null {
    const list = changes.filter((c) => c.kind === kind);
    if (list.length === 0) return null;
    const row = el(
      'div',
      { 'data-erd-ai-change': kind },
      el('b', {}, `${labels[kind]} ${list.length}`),
    );
    for (const { label, id } of list.slice(0, SHOWN)) {
      row.append(id === undefined ? el('span', {}, label) : nameButton(label, id));
    }
    if (list.length > SHOWN) {
      const rest = list.slice(SHOWN);
      row.append(
        el(
          'span',
          { title: rest.map((c) => c.label).join('\n') },
          labels.more.replace('{n}', String(rest.length)),
        ),
      );
    }
    return row;
  }

  function turnView(turn: AiTurn, last: boolean): HTMLElement {
    const view = el('div', { 'data-erd-ai-turn': turn.status });
    const request = el('div', { 'data-erd-ai-request': true }, el('p', {}, turn.request));
    if (turn.targets.length > 0) {
      request.append(
        el('p', { 'data-erd-ai-muted': true }, `${labels.target}: ${turn.targets.join(', ')}`),
      );
    }
    view.append(request);
    for (const { question, answer } of turn.asked ?? []) {
      view.append(el('p', { 'data-erd-ai-muted': true }, `${question} → ${answer}`));
    }
    if (turn.status === 'thinking' || turn.status === 'drawing') {
      view.append(el('p', { 'data-erd-ai-muted': true }, labels[turn.status]));
    } else if (turn.status === 'asking' && turn.question) {
      const choices = turn.question.choices.map((text) =>
        button(text, () => options.onAction({ action: 'answer', text })),
      );
      view.append(
        el('p', {}, turn.question.text),
        el(
          'div',
          { 'data-erd-ai-row': true, role: 'group', 'aria-label': labels.asking },
          ...choices,
          el('span', { 'data-erd-ai-gap': true }),
          button(labels.stop, stop),
        ),
      );
    } else if (turn.status === 'stopped') {
      view.append(el('p', { 'data-erd-ai-muted': true }, labels.stopped));
    } else {
      const failed = turn.status === 'failed';
      const text = [failed ? labels.failed : '', turn.answer ?? ''].filter(Boolean).join(' ');
      // 지운 것을 맨 위에 보인다: 묻지 않고 적용하므로 놓치지 않아야 한다
      for (const kind of ['removed', 'added', 'changed'] as const) {
        const row = changeRow(kind, turn.changes);
        if (row) view.append(row);
      }
      view.append(el('p', failed ? { 'data-erd-ai-failed': true } : {}, text));
      if (last && state.canUndo) {
        view.append(
          el(
            'div',
            { 'data-erd-ai-row': true },
            button(labels.undo, () => options.onAction({ action: 'undo' })),
          ),
        );
      }
    }
    if (turn.tokens) {
      const { sent, received } = turn.tokens;
      const text = labels.tokens
        .replace('{sent}', usedText(sent))
        .replace('{received}', usedText(received));
      view.append(el('span', { 'data-erd-ai-muted': true }, text));
    }
    return view;
  }

  function render(): void {
    const inLog = log.contains(doc.activeElement);
    log.replaceChildren(...state.turns.map((t, i) => turnView(t, i === state.turns.length - 1)));
    log.scrollTop = log.scrollHeight;
    target.replaceChildren(el('span', { 'data-erd-ai-muted': true }, `${labels.target}:`));
    if (state.selected.length === 0) {
      target.append(el('span', { 'data-erd-ai-muted': true }, labels.wholeDiagram));
    } else {
      target.append(
        ...state.selected
          .slice(0, SHOWN)
          .map((name) => el('span', { 'data-erd-ai-chip': true }, name)),
      );
      if (state.selected.length > SHOWN) {
        target.append(labels.more.replace('{n}', String(state.selected.length - SHOWN)));
      }
      target.append(
        button('×', () => options.clearSelection(), { 'aria-label': labels.clearTarget }),
      );
    }
    const running = busy();
    main.textContent = running && !asking() ? labels.stop : labels.send;
    const now = chosen();
    renderNotice(now?.notice);
    model.textContent = now
      ? [now.name, settingsText(now)].filter(Boolean).join(' · ')
      : labels.noModel;
    model.disabled = running;
    reset.hidden = state.turns.length === 0;
    past.hidden = state.history.length === 0 && pastList.hidden;
    // 진행 중에 대화를 옮기면 요청이 멈추므로 먼저 멈추게 한다
    past.disabled = running;
    reset.disabled = running;
    input.placeholder = asking()
      ? labels.answerHint
      : state.turns.length === 0
        ? labels.placeholder
        : labels.followUp;
    if (running) {
      showPicker(false);
      showHistory(false);
    }
    renderPicker();
    renderHistory();
    // 누른 단추가 다시 그려져 사라졌으면 초점을 입력칸으로 옮긴다
    if (inLog) input.focus();
  }

  function selectionChanged(): void {
    if (!panel.hidden) options.onAction({ action: 'select', selection: [...options.selection()] });
  }
  function open(): void {
    panel.hidden = false;
    options.onAction({ action: 'models' });
    selectionChanged();
    log.scrollTop = log.scrollHeight;
    input.focus();
  }
  function close(): void {
    if (panel.hidden) return;
    showPicker(false);
    showHistory(false);
    panel.hidden = true;
    options.onClose();
  }

  /** 글자·편집 키는 창 안에서 끝난다(캔버스 단축키와 호스트 단축키로 새지 않게). 그 밖의 조합 키는 그대로 올려 보낸다 */
  function keepInside(event: KeyboardEvent): void {
    const mod = event.metaKey || event.ctrlKey;
    if (!mod || /^[azyxcv]$/i.test(event.key)) event.stopPropagation();
  }
  panel.addEventListener('keydown', (event) => {
    keepInside(event);
    if (event.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      if (!pastList.hidden) showHistory(false);
      else close();
    } else if (event.key === 'Enter' && event.target === input && !event.shiftKey) {
      event.preventDefault();
      send();
    }
  });
  picker.addEventListener('keydown', (event) => {
    keepInside(event);
    if (event.key !== 'Escape') return;
    event.preventDefault();
    showPicker(false);
  });
  // 초점이 대화상자 밖에 있을 때의 Esc는 브라우저가 cancel로 알린다
  picker.addEventListener('cancel', (event) => {
    event.preventDefault();
    showPicker(false);
  });
  // 가림막을 누르면 닫는다. 가림막의 누름은 <dialog> 자신에게 오므로 상자 안쪽인지 자리로 가른다
  picker.addEventListener('pointerdown', (event) => {
    const { left, right, top, bottom } = picker.getBoundingClientRect();
    const { clientX: x, clientY: y } = event;
    if (event.target !== picker || (x >= left && x <= right && y >= top && y <= bottom)) return;
    event.preventDefault();
    showPicker(false);
  });

  render();
  return {
    get isOpen() {
      return !panel.hidden;
    },
    open,
    close,
    toggle() {
      if (picker.open) showPicker(false);
      else if (!panel.hidden && panel.contains(doc.activeElement)) close();
      else open();
    },
    setState(next) {
      const ended = busy() && !isRunning(next.turns.at(-1));
      state = next;
      render();
      // 호스트의 모델 고르기 창 등으로 초점이 빠졌으면 끝날 때 돌려받는다. 캔버스를 쓰고 있으면 그대로 둔다
      if (ended && !panel.hidden && doc.activeElement === doc.body) input.focus();
    },
    setTheme(theme) {
      panel.dataset.erdTheme = theme;
      picker.dataset.erdTheme = theme;
    },
    selectionChanged,
    destroy() {
      panel.remove();
      picker.remove();
    },
  };
}
