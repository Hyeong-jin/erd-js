// AI 명령창 화면. 다이어그램 위에 뜨는 작은 창 하나에 대화·진행·결과·되돌리기를 모두 보인다(알림 창을 쓰지 않는다).
// 상태는 받아서 그리기만 하고, 누른 것은 onAction으로 알린다. 색과 단추 모양은 내장 UI(@erd-js/core/ui)의 [data-erd-part] 규칙을 따른다.
import { uiIcon, type UiIconName } from '@erd-js/core/ui';
import { EMPTY_STATE, isRunning, type AiAction, type AiChange, type AiState } from '../types.ts';
import type { AiConversationInfo, AiModelOption, AiModelSettings, AiTurn } from '../types.ts';
import { AI_LABELS, type AiPanelLabels } from './labels.ts';
import { renderMarkdown } from './markdown.ts';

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
  /**
   * 호스트의 칸(@erd-js/core/ui의 오른쪽 날개 탭) 안에 둔다. 칸을 꽉 채우고 여닫기는 칸이 맡는다. 여기서 준 함수가 그 칸을 보이게 하고,
   * 칸이 보이면 호스트가 open()을 부른다. 없으면 다이어그램 위에 뜨는 창이다
   */
  readonly reveal?: () => void;
}

export interface AiPanel {
  readonly isOpen: boolean;
  /** 호스트의 칸 안에 있는가(다이어그램을 가리지 않는다) */
  readonly inside?: boolean;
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
/** 입력칸 위에 보이는 대상 수 */
const CHIPS = 3;

// 빈 화면([data-erd-empty])·나란한 단추([data-erd-choices])·색은 내장 UI의 패널 모양([data-erd-face])을 함께 쓴다
const A = '[data-erd-part][data-erd-ai]';
const P = '[data-erd-part][data-erd-ai-picker]';
const STYLE = [
  `${A}{position:absolute;top:56px;left:8px;width:min(${AI_PANEL_WIDTH}px,calc(100% - 16px));max-height:calc(100% - 112px);display:flex;flex-direction:column;padding:0;border-radius:8px;overflow:hidden;z-index:calc(var(--erd-ui-z,0) + 5);box-shadow:var(--erd-ui-card-shadow)}`,
  `${A}[data-erd-ai-inside]{position:static;flex:1;width:100%;min-height:0;max-height:none;border:0;border-radius:0;box-shadow:none}`,
  '[data-erd-ai-inside]>:is([data-erd-ai-log],[data-erd-ai-history]){flex:1}',
  `${A}[hidden],:is([data-erd-ai],[data-erd-ai-picker]) [hidden]{display:none!important}`,
  // 창이 최대 높이에 닿으면 대화와 기록만 줄어 스크롤된다. 입력칸과 나머지 줄은 눌리지 않는다
  '[data-erd-ai]>:not([data-erd-ai-log],[data-erd-ai-history]){flex:none}',
  '[data-erd-ai-row]{display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
  '[data-erd-ai-gap]{flex:1}',
  '[data-erd-ai-head]{display:flex;align-items:center;gap:2px;height:44px;padding:0 8px 0 16px;border-bottom:1px solid var(--erd-border)}',
  '[data-erd-ai-head]>b{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px}',
  `:is(${A},${P}) [data-erd-ai-quiet]{display:inline-flex;align-items:center;justify-content:center;gap:6px;flex:none;min-height:28px;border-color:transparent;background:none;color:var(--erd-soft);font-size:12px}`,
  `:is(${A},${P}) [data-erd-ai-quiet]:is(:hover,[aria-expanded="true"]){background:var(--erd-active);color:var(--erd-text)}`,
  ':is([data-erd-ai],[data-erd-ai-picker]) svg{flex:none;width:14px;height:14px}',
  '[data-erd-ai-log]{overflow:auto;display:flex;flex-direction:column;gap:20px;min-height:0;padding:16px;font-size:13px}',
  '[data-erd-ai-log]>[data-erd-empty]{margin:auto 0;width:100%}',
  '[data-erd-ai-turn]{display:flex;flex-direction:column;gap:12px}',
  '[data-erd-ai-turn] p{margin:0;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.6}',
  // 답의 마크다운(markdown.ts). 칸보다 넓은 표와 코드는 그 안에서 가로로 민다
  '[data-erd-ai-answer]{display:flex;flex-direction:column;gap:10px;line-height:1.6;overflow-wrap:anywhere}',
  '[data-erd-ai-answer] :is(h4,ul,ol,pre,blockquote,hr){margin:0}[data-erd-ai-answer] h4{margin-top:4px;font-size:13px}',
  '[data-erd-ai-answer] :is(ul,ol){padding-left:20px}[data-erd-ai-answer] li+li{margin-top:4px}',
  '[data-erd-ai-answer] li>*+*{margin-top:6px}',
  '[data-erd-ai-answer] hr{border:0;border-top:1px solid var(--erd-border)}',
  '[data-erd-ai-answer] blockquote{display:grid;gap:6px;padding-left:10px;border-left:2px solid var(--erd-border);color:var(--erd-soft)}',
  '[data-erd-ai-answer] code{padding:1px 4px;border-radius:4px;background:var(--erd-active);font:12px ui-monospace,Menlo,Consolas,monospace}',
  '[data-erd-ai-answer] pre{overflow:auto;padding:10px;border:1px solid var(--erd-border);border-radius:8px;background:var(--erd-well)}[data-erd-ai-answer] pre code{padding:0;background:none;white-space:pre;overflow-wrap:normal}',
  '[data-erd-ai-table]{overflow:auto;border:1px solid var(--erd-border);border-radius:8px}',
  '[data-erd-ai-table] table{width:100%;overflow-wrap:break-word;border-collapse:collapse;font-size:12px;line-height:1.5}',
  '[data-erd-ai-table] :is(th,td){min-width:56px;padding:6px 10px;text-align:left;vertical-align:top}',
  '[data-erd-ai-table] code{font-size:11px}',
  '[data-erd-ai-table] th{color:var(--erd-soft);font-size:11px;font-weight:600;white-space:nowrap}',
  '[data-erd-ai-table] td{border-top:1px solid var(--erd-border)}',
  '[data-erd-ai-request]{align-self:flex-end;max-width:88%;background:var(--erd-active);border-radius:10px 10px 2px 10px;padding:8px 11px}',
  '[data-erd-ai-muted]{color:var(--erd-soft);font-size:12px}',
  // 예와 되물음의 답: 한 줄에 하나씩, 오른쪽에 ›
  '[data-erd-ai-options]{display:flex;flex-direction:column;gap:6px;width:100%;margin-top:12px}',
  '[data-erd-ai-turn]>[data-erd-ai-options]{margin:0}',
  `${A} [data-erd-ai-options] button{display:flex;align-items:center;gap:8px;min-height:38px;padding:6px 12px;border-radius:8px;background:none;text-align:left;font-size:13px;color:var(--erd-text)}`,
  '[data-erd-ai-options] button>span{flex:1}[data-erd-ai-options] svg{transform:rotate(-90deg);color:var(--erd-soft)}',
  `${A} [data-erd-ai-action]{align-self:flex-start;display:inline-flex;align-items:center;gap:6px;min-height:30px;padding:0 11px;border-radius:6px;background:none}`,
  // 그리는 중: 도는 고리와 글 자리를 대신하는 막대
  '[data-erd-ai-wait]{display:flex;align-items:center;gap:8px;color:var(--erd-soft)}',
  '[data-erd-ai-wait]::before{content:"";width:10px;height:10px;border:2px solid var(--erd-active);border-top-color:var(--erd-focus);border-radius:50%;animation:erd-ai-turn 1s linear infinite}',
  '@keyframes erd-ai-turn{to{transform:rotate(1turn)}}',
  '[data-erd-ai-bars]{display:grid;gap:12px}[data-erd-ai-bars] i{height:9px;border-radius:4px;background:var(--erd-active);width:90%}[data-erd-ai-bars] i+i{width:70%}[data-erd-ai-bars] i+i+i{width:45%}',
  '@media (prefers-reduced-motion:reduce){[data-erd-ai-wait]::before{animation:none}}',
  // 바뀐 내용 표
  '[data-erd-ai-changes]{border:1px solid var(--erd-border);border-radius:8px;font-size:12px}',
  '[data-erd-ai-changes]>b{display:block;padding:7px 10px;color:var(--erd-soft);font-size:11px}',
  '[data-erd-ai-change]{display:flex;gap:12px;padding:4px 10px;border-top:1px solid var(--erd-border);line-height:22px}',
  '[data-erd-ai-change]>b{flex:none;min-width:44px;color:var(--erd-pk)}',
  '[data-erd-ai-change="removed"]>b,[data-erd-ai-failed]>b{color:var(--erd-danger)}',
  '[data-erd-ai-change="added"]>b{color:var(--erd-fk)}',
  '[data-erd-ai-change]>div{flex:1;min-width:0;display:flex;flex-wrap:wrap;gap:0 10px;overflow-wrap:anywhere}',
  `${A} button[data-erd-ai-name]{border:0;min-height:22px;padding:0;background:none;text-decoration:underline;text-underline-offset:3px;text-align:left;font-size:12px}`,
  '[data-erd-ai-failed]{display:flex;flex-direction:column;gap:8px;padding:12px;border:1px solid color-mix(in srgb,var(--erd-danger) 45%,transparent);border-radius:8px;background:color-mix(in srgb,var(--erd-danger) 10%,transparent)}',
  // 입력 상자: 대상, 글, 모델과 보내기
  '[data-erd-ai-box]{margin:0 12px;padding:10px;border:1px solid var(--erd-border);border-radius:10px;background:var(--erd-well)}',
  '[data-erd-ai-box]:focus-within{border-color:var(--erd-focus)}',
  '[data-erd-ai-box]>[data-erd-ai-row]{gap:6px}',
  '[data-erd-ai-chip]{display:inline-flex;align-items:center;gap:5px;min-height:24px;border:1px solid var(--erd-border);border-radius:12px;padding:0 9px;font-size:12px;overflow-wrap:anywhere;background:var(--erd-bg)}',
  `${A} [data-erd-ai-chip] button{min-width:20px;min-height:20px;margin-right:-7px;padding:0;border:0;background:none;display:grid;place-items:center}[data-erd-ai-chip] svg{width:12px;height:12px}`,
  `${A} [data-erd-ai-box] textarea{display:block;width:100%;height:auto;margin:6px 0;padding:2px;border:0;outline:0;background:none;resize:none;line-height:1.5;font-size:13px;max-height:160px}`,
  `${A} [data-erd-ai-model]{display:inline-flex;align-items:center;gap:6px;min-width:0;max-width:calc(100% - 40px);min-height:30px;padding:0 10px;border-radius:6px;background:var(--erd-bg);font-size:12px}`,
  '[data-erd-ai-model]>span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
  `:is(${A},${P}) button[data-erd-ai-main]{border-color:transparent;border-radius:7px;background:var(--erd-focus);color:var(--erd-bg);font-weight:600}`,
  `${A} button[data-erd-ai-main]{display:grid;place-items:center;width:30px;height:30px;padding:0}`,
  `${A} button[data-erd-ai-main="stop"]{background:var(--erd-active);color:var(--erd-text)}`,
  '[data-erd-ai]>[data-erd-ai-muted]{padding:6px 12px 10px;text-align:center;font-size:11px}',
  '[data-erd-ai-notice]{justify-content:center;padding:0 12px 10px;font-size:12px}[data-erd-ai-notice] a{color:inherit;text-decoration:underline}',
  // 기록
  '[data-erd-ai-history]{display:flex;flex-direction:column;gap:2px;overflow:auto;min-height:64px;padding:8px;font-size:13px}',
  '[data-erd-ai-history]>:is(b,span){padding:8px 10px 4px;color:var(--erd-soft);font-size:11px}',
  '[data-erd-ai-history]>div{display:flex;align-items:center;border-radius:6px;padding-right:6px}',
  '[data-erd-ai-history]>div:is(:hover,[data-erd-ai-now]){background:var(--erd-active)}',
  `${A} [data-erd-ai-open]{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px;padding:7px 10px;border-color:transparent;background:none;outline-offset:-2px;text-align:left}`,
  '[data-erd-ai-open]>span{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
  // 모델 설정 대화상자. 자리·가림막·초점 가두기는 브라우저의 <dialog>가 맡는다
  `${P}{position:fixed;inset:0;margin:auto;width:min(420px,calc(100% - 32px));height:fit-content;max-height:calc(100% - 32px);padding:0;border-radius:10px;box-shadow:var(--erd-ui-card-shadow);font-size:13px}`,
  `${P}:not([open]){display:none}`,
  `${P}[open]{display:flex;flex-direction:column}`,
  '[data-erd-ai-picker]::backdrop{background:rgb(0 0 0/.35)}',
  '[data-erd-ai-foot]{display:flex;justify-content:flex-end;padding:12px 16px;border-top:1px solid var(--erd-border)}',
  `${P} [data-erd-ai-foot] button{min-height:32px;padding:0 16px}`,
  '[data-erd-ai-settings]{min-height:0;overflow:auto}',
  '[data-erd-ai-settings]>section{padding:12px 16px}[data-erd-ai-settings]>section+section{border-top:1px solid var(--erd-border)}',
  '[data-erd-ai-settings] h3{margin:0 0 8px;font-size:11px;color:var(--erd-soft)}',
  '[data-erd-ai-settings] [data-erd-choices]{display:flex}[data-erd-ai-settings] [data-erd-choices]+span{display:block;margin-top:6px;font-size:11px}',
  '[data-erd-ai-info]{margin-bottom:12px;padding:10px 12px;border:1px solid color-mix(in srgb,var(--erd-focus) 50%,transparent);border-radius:8px;background:color-mix(in srgb,var(--erd-focus) 12%,transparent);line-height:1.5}',
  '[data-erd-ai-find]{position:relative}[data-erd-ai-find]>svg{position:absolute;left:10px;top:9px}',
  `${P} [data-erd-ai-find]>input{width:100%;height:32px;padding:0 10px 0 32px}`,
  '[data-erd-ai-models]{display:flex;flex-direction:column;overflow:auto;margin:0 -8px;max-height:260px}',
  `${P} [data-erd-ai-models]>h3{margin:10px 8px 2px}`,
  `${P} [data-erd-ai-models] button{flex:none;min-height:32px;padding:0 8px;outline-offset:-2px;display:flex;align-items:center;gap:10px;border-color:transparent;background:none;text-align:left}`,
  `${P} [data-erd-ai-models] button:hover,${P} [data-erd-ai-models] button[aria-checked="true"]{background:var(--erd-active)}`,
  '[data-erd-ai-models] svg{visibility:hidden;color:var(--erd-focus)}[data-erd-ai-models] [aria-checked="true"]>svg{visibility:visible}',
  '[data-erd-ai-models] button>span:first-of-type{flex:1;overflow-wrap:anywhere}',
  '[data-erd-ai-service]{display:flex;align-items:center;gap:10px;min-height:38px}',
  '[data-erd-ai-service]::before{content:"";flex:none;width:8px;height:8px;border-radius:50%;background:var(--erd-soft);opacity:.6}',
  '[data-erd-ai-service="on"]::before{background:var(--erd-fk);opacity:1}',
  `${P} [data-erd-ai-service] button{min-height:30px;padding:0 11px;border-radius:6px;background:none}`,
].join('');

type Attributes = Readonly<Record<string, string | boolean>>;

export function createAiPanel(root: HTMLElement, options: AiPanelOptions): AiPanel {
  const doc = root.ownerDocument;
  const labels: AiPanelLabels = { ...AI_LABELS, ...options.labels };
  const inside = options.reveal !== undefined;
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
  const svg = (name: UiIconName): SVGSVGElement => uiIcon(doc, name);
  const button = (text: string, onClick: () => void, attributes: Attributes = {}) => {
    const node = el('button', { type: 'button', ...attributes }, text);
    node.addEventListener('click', onClick);
    return node;
  };
  /** 아이콘만 있는 단추. 이름은 툴팁과 화면 읽기가 읽는다 */
  const iconButton = (
    name: string,
    mark: UiIconName,
    onClick: () => void,
    more: Attributes = {},
  ) => {
    const node = button('', onClick, {
      'data-erd-ai-quiet': true,
      'aria-label': name,
      title: name,
      ...more,
    });
    node.append(svg(mark));
    return node;
  };
  /** 아이콘과 글자가 함께 보이는 단추 */
  const markButton = (
    text: string,
    mark: UiIconName,
    onClick: () => void,
    more: Attributes = {},
  ) => {
    const node = button('', onClick, more);
    node.append(svg(mark), el('span', {}, text));
    return node;
  };
  /** 고르면 바로 진행하는 줄들(첫 화면의 예, 되물음의 답) */
  const optionRows = (
    texts: readonly string[],
    pick: (text: string) => void,
    more: Attributes = {},
  ) =>
    el(
      'div',
      { 'data-erd-ai-options': true, ...more },
      ...texts.map((text) => {
        const row = button('', () => pick(text));
        row.append(el('span', {}, text), svg('dropdown'));
        return row;
      }),
    );
  /** 빈 화면 안내 */
  const empty = (title: string, hint: string, ...rest: HTMLElement[]) =>
    el(
      'div',
      { 'data-erd-empty': true },
      el('span', { 'data-erd-mark': 'none' }, svg('spark')),
      el('b', {}, title),
      el('span', {}, hint),
      ...rest,
    );

  if (!doc.querySelector('style[data-erd-ai-style]')) {
    doc.head.append(el('style', { 'data-erd-ai-style': true }, STYLE));
  }

  const log = el('div', { 'data-erd-ai-log': true, role: 'log', 'aria-label': labels.title });
  const target = el('div', { 'data-erd-ai-row': true, role: 'group' });
  const input = el('textarea', { rows: '2', 'aria-label': labels.title });
  const main = button('', () => (busy() && !asking() ? stop() : send()), {
    'data-erd-ai-main': true,
  });
  const settings = el('div', { 'data-erd-ai-settings': true });
  const done = button(labels.done, () => showPicker(false), { 'data-erd-ai-main': true });
  const shut = iconButton(labels.close, 'close', () => showPicker(false));
  const picker = el(
    'dialog',
    {
      'data-erd-part': 'aiModel',
      'data-erd-panel': true,
      'data-erd-face': true,
      'data-erd-ai-picker': true,
      'aria-label': labels.model,
    },
    el('div', { 'data-erd-ai-head': true }, el('b', {}, labels.model), shut),
    settings,
    el('div', { 'data-erd-ai-foot': true }, done),
  );
  const find = el('input', {
    type: 'text',
    placeholder: labels.findModel,
    'aria-label': labels.findModel,
    'data-erd-ai-key': 'find',
  });
  const findBox = el('div', { 'data-erd-ai-find': true }, svg('search'), find);
  find.addEventListener('input', () => filterModels());
  const modelText = el('span');
  const model = button('', () => showPicker(true), {
    'data-erd-ai-model': true,
    title: labels.model,
    'aria-haspopup': 'dialog',
  });
  model.append(svg('spark'), modelText, svg('dropdown'));
  /** 고른 모델의 안내(요금제 표시 등) */
  const notice = el('div', { 'data-erd-ai-row': true, 'data-erd-ai-notice': true, hidden: true });
  const heading = el('b');
  const reset = markButton(
    labels.reset,
    'plus',
    () => {
      if (state.turns.length > 0) options.onAction({ action: 'reset' });
      showHistory(false);
      input.focus();
    },
    { 'data-erd-ai-quiet': true },
  );
  const pastList = el('div', {
    'data-erd-ai-history': true,
    role: 'group',
    'aria-label': labels.history,
    hidden: true,
  });
  const past = markButton(labels.history, 'clock', () => showHistory(pastList.hidden === true), {
    'data-erd-ai-quiet': true,
    'aria-expanded': 'false',
  });
  const composer = el(
    'div',
    { 'data-erd-ai-box': true },
    target,
    input,
    el('div', { 'data-erd-ai-row': true }, model, el('span', { 'data-erd-ai-gap': true }), main),
  );
  // 입력 상자의 빈 곳을 눌러도 이어서 쓴다
  composer.addEventListener('click', (event) => {
    if (event.target === composer) input.focus();
  });
  const panel = el(
    'section',
    {
      'data-erd-part': 'aiCommand',
      'data-erd-panel': true,
      'data-erd-face': true,
      'data-erd-ai': true,
      'data-erd-ai-inside': inside,
      role: inside ? 'group' : 'dialog',
      'aria-label': labels.title,
      hidden: !inside,
    },
    el(
      'div',
      { 'data-erd-ai-head': true },
      heading,
      past,
      reset,
      ...(inside ? [] : [iconButton(labels.close, 'close', () => close())]),
    ),
    pastList,
    log,
    composer,
    el('span', { 'data-erd-ai-muted': true }, inside ? labels.hintInside : labels.hint),
    notice,
  );
  root.append(panel, picker);

  /** 대화는 맨 끝을, 첫 화면은 맨 위를 보인다 */
  const toEnd = (): void => {
    log.scrollTop = state.turns.length === 0 ? 0 : log.scrollHeight;
  };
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
    if (ask(request)) input.value = '';
  }
  /** 요청을 보낸다. 보내지 못했으면 false */
  function ask(request: string): boolean {
    if (busy()) return false;
    // 모델을 고르지 않았으면 쓴 글을 둔 채 고르게 한다
    if (state.models.length > 0 && !chosen()) {
      showPicker(true);
      return false;
    }
    showPicker(false);
    showHistory(false);
    options.onAction({ action: 'ask', request, selection: [...options.selection()] });
    return true;
  }

  /** 첫 화면의 예를 그대로 요청한다. 바로 보낼 수 없으면 입력칸에 둔다(쓰던 글은 덮지 않는다) */
  function suggest(text: string): void {
    if (!ask(text)) input.value ||= text;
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
    find.value = '';
    renderPicker();
    options.onAction({ action: 'models' });
    const first =
      settings.querySelector<HTMLElement>('[aria-checked="true"]') ??
      settings.querySelector('button') ??
      shut;
    first.focus();
  }

  function showHistory(visible: boolean): void {
    if (pastList.hidden !== visible) return;
    pastList.hidden = !visible;
    log.hidden = visible;
    toEnd();
    past.setAttribute('aria-expanded', String(visible));
    renderHeading();
    renderHistory();
    if (visible) (pastList.querySelector('button') ?? past).focus();
    else if (pastList.contains(doc.activeElement) || doc.activeElement === doc.body) input.focus();
  }

  const isToday = (time: number): boolean =>
    new Date(time).toDateString() === new Date().toDateString();
  const whenText = (time: number): string =>
    new Intl.DateTimeFormat(
      labels.locale,
      isToday(time) ? { timeStyle: 'short' } : { month: 'long', day: 'numeric' },
    ).format(time);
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
    const when = `${whenText(updated)} · ${labels.requests.replace('{n}', String(requests))}`;
    open.append(el('span', {}, title), el('span', { 'data-erd-ai-muted': true }, when));
    const forget = iconButton(
      `${labels.forget}: ${title}`,
      'trash',
      () => options.onAction({ action: 'forget', id }),
      { 'data-erd-ai-key': `forget/${id}`, title: labels.forget },
    );
    return el('div', { 'data-erd-ai-now': id === state.conversation }, open, forget);
  }
  function renderHeading(): void {
    const title =
      state.history.find((c) => c.id === state.conversation)?.title ?? state.turns[0]?.request;
    heading.textContent = pastList.hidden ? (title ?? labels.reset) : labels.history;
    heading.title = heading.textContent;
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
        : [true, false].flatMap((today) => {
            const rows = state.history.filter((c) => isToday(c.updated) === today).map(historyRow);
            return rows.length === 0
              ? []
              : [el('b', {}, today ? labels.today : labels.earlier), ...rows];
          })),
    );
    if (!focused) return;
    // 지운 줄에 있던 초점은 그 자리에 온 줄로 옮긴다
    const next = [...pastList.querySelectorAll('button')];
    (next.find((b) => b.dataset.erdAiKey === key) ?? next[index] ?? next.at(-1) ?? input).focus();
  }

  /** 하나만 고르는 단추 줄. key는 다시 그린 뒤 초점을 되찾는 데 쓴다 */
  function choice(key: string, checked: boolean, pick: () => void, ...content: Element[]) {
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
      el('h3', {}, title),
      el('div', { 'data-erd-choices': true, role: 'radiogroup', 'aria-label': title }, ...row),
    ];
  }

  /** 찾는 글이 이름에 든 모델만 보인다. 남은 것이 없는 묶음은 제목도 감춘다 */
  function filterModels(): void {
    const wanted = find.value.trim().toLowerCase();
    let title: HTMLElement | null = null;
    for (const row of settings.querySelectorAll<HTMLElement>('[data-erd-ai-models]>*')) {
      if (row.tagName === 'H3') {
        title = row;
        row.hidden = true;
        continue;
      }
      row.hidden = !(row.textContent ?? '').toLowerCase().includes(wanted);
      if (title && !row.hidden) title.hidden = false;
    }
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
      (same ?? shut).focus();
    };
    const rows = state.connections.map(({ id, name, connected, kind, label }) => {
      const key = kind === 'key';
      const full = labels[
        connected ? (key ? 'disconnect' : 'signOut') : key ? 'connect' : 'signIn'
      ].replace('{name}', name);
      const text = labels[connected ? (key ? 'dropKey' : 'logout') : key ? 'addKey' : 'login'];
      const given = connected ? undefined : label;
      return el(
        'div',
        { 'data-erd-ai-service': connected ? 'on' : 'off' },
        el('span', {}, name),
        el(
          'span',
          { 'data-erd-ai-muted': true },
          labels[connected ? (key ? 'keyOn' : 'loginOn') : key ? 'keyOff' : 'loginOff'],
        ),
        el('span', { 'data-erd-ai-gap': true }),
        button(
          given ?? text,
          () => options.onAction({ action: connected ? 'disconnect' : 'connect', id }),
          { 'data-erd-ai-key': `service/${id}`, 'aria-label': given ?? full },
        ),
      );
    });
    const services =
      rows.length > 0 ? [el('section', {}, el('h3', {}, labels.connections), ...rows)] : [];
    const now = chosen();
    done.disabled = !now;
    if (state.models.length === 0) {
      settings.replaceChildren(
        el('section', {}, empty(labels.noModelsTitle, labels.noModels)),
        ...services,
      );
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
    const list = el('div', {
      'data-erd-ai-models': true,
      role: 'radiogroup',
      'aria-label': labels.model,
    });
    let service: string | undefined;
    for (const m of state.models) {
      if (m.service !== undefined && m.service !== service) {
        const own = state.connections.some((c) => c.kind === 'key' && c.name === m.service);
        list.append(el('h3', {}, own ? labels.ownKey.replace('{name}', m.service) : m.service));
      }
      service = m.service;
      list.append(
        choice(
          `model/${m.id}`,
          m.id === state.model,
          () => set(m, {}),
          svg('check'),
          el('span', {}, m.name),
          el(
            'span',
            { 'data-erd-ai-muted': true },
            /\/auto$/.test(m.id) ? labels.autoPick : settingsText(m),
          ),
        ),
      );
    }
    const rest: HTMLElement[] = [];
    if (now) {
      if (now.efforts.length > 0) {
        rest.push(
          el(
            'section',
            {},
            ...segments(labels.effort, now.efforts, now.effort, effortText, (effort) =>
              set(now, { effort }),
            ),
            ...(now.effortsExact
              ? []
              : [el('span', { 'data-erd-ai-muted': true }, labels.settingsHint)]),
          ),
        );
      }
      if (now.contexts.length > 1) {
        rest.push(
          el(
            'section',
            {},
            ...segments(labels.context, now.contexts, now.context, tokensText, (context) =>
              set(now, { context }),
            ),
          ),
        );
      } else if (now.contexts[0] !== undefined) {
        const size = `${labels.context}: ${tokensText(now.contexts[0])}`;
        rest.push(el('section', { 'data-erd-ai-muted': true }, size));
      }
    }
    const first = now ? [] : [el('div', { 'data-erd-ai-info': true }, labels.pickFirst)];
    settings.replaceChildren(el('section', {}, ...first, findBox, list), ...rest, ...services);
    filterModels();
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
    const row = el('div');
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
    return el(
      'div',
      { 'data-erd-ai-change': kind },
      el('b', {}, `${labels[kind]} ${list.length}`),
      row,
    );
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
    const foot: HTMLElement[] = [];
    if (turn.status === 'thinking' || turn.status === 'drawing') {
      const bars = el('div', { 'data-erd-ai-bars': true, 'aria-hidden': 'true' });
      bars.append(el('i'), el('i'), el('i'));
      view.append(el('p', { 'data-erd-ai-wait': true }, labels[turn.status]), bars);
    } else if (turn.status === 'asking' && turn.question) {
      view.append(
        renderMarkdown(doc, turn.question.text),
        optionRows(turn.question.choices, (text) => options.onAction({ action: 'answer', text }), {
          role: 'group',
          'aria-label': labels.asking,
        }),
        markButton(labels.stop, 'stop', stop, { 'data-erd-ai-action': true }),
      );
    } else if (turn.status === 'stopped') {
      view.append(el('p', { 'data-erd-ai-muted': true }, labels.stopped));
    } else {
      if (turn.status === 'failed') {
        const box = el('div', { 'data-erd-ai-failed': true }, el('b', {}, labels.failed));
        if (turn.answer) box.append(el('p', {}, turn.answer));
        if (last) {
          const act = { 'data-erd-ai-action': true };
          box.append(
            el(
              'div',
              { 'data-erd-ai-row': true },
              button(labels.retry, () => ask(turn.request), act),
              button(labels.changeModel, () => showPicker(true), act),
            ),
          );
        }
        view.append(box);
      } else if (turn.answer) view.append(renderMarkdown(doc, turn.answer));
      // 지운 것을 맨 위에 보인다: 묻지 않고 적용하므로 놓치지 않아야 한다
      const changed = (['removed', 'added', 'changed'] as const)
        .map((kind) => changeRow(kind, turn.changes))
        .filter((row) => row !== null);
      if (changed.length > 0) {
        view.append(
          el('div', { 'data-erd-ai-changes': true }, el('b', {}, labels.change), ...changed),
        );
      }
      if (last && state.canUndo) {
        foot.push(
          markButton(labels.undo, 'undo', () => options.onAction({ action: 'undo' }), {
            'data-erd-ai-action': true,
          }),
        );
      }
    }
    if (turn.tokens) {
      const { sent, received } = turn.tokens;
      const text = labels.tokens
        .replace('{sent}', usedText(sent))
        .replace('{received}', usedText(received));
      foot.push(
        el('span', { 'data-erd-ai-gap': true }),
        el('span', { 'data-erd-ai-muted': true }, text),
      );
    }
    if (foot.length > 0) view.append(el('div', { 'data-erd-ai-row': true }, ...foot));
    return view;
  }

  function render(): void {
    const inLog = log.contains(doc.activeElement);
    log.replaceChildren(
      ...(state.turns.length === 0
        ? [empty(labels.welcome, labels.welcomeHint, optionRows(labels.suggestions, suggest))]
        : state.turns.map((t, i) => turnView(t, i === state.turns.length - 1))),
    );
    toEnd();
    const { selected } = state;
    const chips = selected
      .slice(0, CHIPS)
      .map((name) => el('span', { 'data-erd-ai-chip': true }, svg('table'), name));
    if (selected.length === 0) {
      target.replaceChildren(el('span', { 'data-erd-ai-chip': true }, labels.wholeDiagram));
    } else {
      const clear = iconButton(labels.clearTarget, 'close', () => options.clearSelection());
      if (chips.length === 1) chips[0]?.append(clear);
      target.replaceChildren(...chips);
      if (selected.length > CHIPS) {
        target.append(labels.more.replace('{n}', String(selected.length - CHIPS)));
      }
      if (chips.length > 1) target.append(clear);
    }
    target.setAttribute('aria-label', labels.target);
    const running = busy();
    const stops = running && !asking();
    const mainName = stops ? labels.stop : labels.send;
    main.replaceChildren(svg(stops ? 'stop' : 'arrow-end'));
    main.title = mainName;
    main.setAttribute('aria-label', mainName);
    main.dataset.erdAiMain = stops ? 'stop' : '';
    const now = chosen();
    renderNotice(now?.notice);
    modelText.textContent = now
      ? [now.name, settingsText(now)].filter(Boolean).join(' · ')
      : labels.noModel;
    model.disabled = running;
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
    renderHeading();
    renderHistory();
    // 누른 단추가 다시 그려져 사라졌으면 초점을 입력칸으로 옮긴다
    if (inLog) input.focus();
  }

  /** 칸 안이면 그 칸이 보이는가, 창이면 떠 있는가 */
  const shownNow = (): boolean => !panel.hidden && !(inside && panel.closest('[hidden]'));
  function selectionChanged(): void {
    if (shownNow()) options.onAction({ action: 'select', selection: [...options.selection()] });
  }
  function open(): void {
    panel.hidden = false;
    options.onAction({ action: 'models' });
    selectionChanged();
    toEnd();
    input.focus();
  }
  function close(): void {
    if (panel.hidden) return;
    showPicker(false);
    showHistory(false);
    panel.hidden = !inside;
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
      return shownNow();
    },
    inside,
    open,
    close,
    toggle() {
      if (picker.open) showPicker(false);
      else if (shownNow() && panel.contains(doc.activeElement)) close();
      else if (inside && !shownNow()) options.reveal?.();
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
