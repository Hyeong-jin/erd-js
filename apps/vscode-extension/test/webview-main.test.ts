// @vitest-environment happy-dom
// 웹뷰 시작 코드 시험 (SPEC-VSCODE-001 AC-VSC-016, 017, 018 웹뷰 부분, design.md §4.4·§4.5·§4.7).
// 실제 src/webview/main.ts를 시험마다 새로 불러온다. createErd(@erd-js/core)와 erdUi(@erd-js/core/ui)는 기록 가짜로 바꾸고,
// acquireVsCodeApi는 메시지를 기록하는 가짜, 캔버스 getContext는 시험이 정한 WebGL2 결과를 준다.
// 웹뷰 메시지는 window 'message' 사건으로 넣는다(VS Code 웹뷰가 postMessage를 전하는 방식과 같다).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  UI_LABELS,
  type UiPartContext,
  type UiPartFactory,
  type UiSubscribe,
  type UiHistory,
} from '@erd-js/core/ui';
import type { KeymapOverrides } from '@erd-js/core';
import { BRIDGE_KEYS, WEBVIEW_KEYMAP } from '../src/logic/actions.ts';
import type { HostMessage } from '../src/logic/protocol.ts';

interface FakeEditor {
  readonly loads: string[];
  readonly themeCalls: string[];
  setTheme(theme: string): void;
  /** 엔진 공개 API 중 가로채기가 쓰는 것과 쓰면 안 되는 것(undo·redo)의 호출 기록 */
  readonly calls: string[];
  readonly pasted: string[];
  released: boolean;
}

const mocks = vi.hoisted(() => ({
  createErd: vi.fn(),
  erdUi: vi.fn(),
}));

vi.mock('@erd-js/core', async (importOriginal) => ({
  DEFAULT_KEYMAP: (await importOriginal<typeof import('@erd-js/core')>()).DEFAULT_KEYMAP,
  createErd: (...args: unknown[]) => mocks.createErd(...args),
}));
vi.mock('@erd-js/core/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@erd-js/core/ui')>()),
  erdUi: (...args: unknown[]) => mocks.erdUi(...args),
}));

const UI_MARKER = { ui: 'erdUi result' };

let posted: unknown[] = [];
let editors: FakeEditor[] = [];
let loseContextCalls = 0;
const added: [string, EventListenerOrEventListenerObject, unknown][] = [];

function fakeEditor(): FakeEditor & Record<string, unknown> {
  const editor = {
    loads: [] as string[],
    themeCalls: [] as string[],
    themeListeners: [] as ((value: unknown) => void)[],
    calls: [] as string[],
    pasted: [] as string[],
    released: false,
    text: '',
    copySelection() {
      editor.calls.push('copySelection');
      return { text: 'fragment' };
    },
    paste(text: string) {
      editor.calls.push('paste');
      editor.pasted.push(text);
      return { ok: true };
    },
    undo() {
      editor.calls.push('undo');
    },
    redo() {
      editor.calls.push('redo');
    },
    // 진단 모드의 스파이크 보고가 부른다(그림 없음)
    readFrame: () => null,
    zoomBy(factor: number) {
      editor.calls.push(`zoomBy ${factor}`);
    },
    getSelection: () => ['book'],
    clearSelection: () => undefined,
    fitAll() {
      editor.calls.push('fitAll');
    },
    fitSelection() {
      editor.calls.push('fitSelection');
    },
    load(input: { format: string; text: string }) {
      editor.loads.push(input.text);
      editor.text = input.text;
      return { ok: true, errors: [] };
    },
    serialize: () => editor.text,
    // SPEC-AREA-001 A9(design.md §3.1): 어댑터가 탭을 getView().subjectAreaId로 읽으므로 실제 모양을 더함(탭 없음)
    getView: () => ({ subjectAreaId: null }),
    on(name: string, listener: (value: unknown) => void) {
      if (name === 'themechange') editor.themeListeners.push(listener);
      return () => undefined;
    },
    getViewport: () => ({ x: 0, y: 0, zoom: 1 }),
    setViewport: () => undefined,
    setTheme(theme: string) {
      editor.themeCalls.push(theme);
      for (const listener of editor.themeListeners) listener(theme);
    },
    release() {
      editor.released = true;
    },
  };
  return editor;
}

async function boot(webgl2: boolean): Promise<void> {
  document.body.className = '';
  document.body.innerHTML = '<div id="erd"></div>';
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((id: string) =>
    id === 'webgl2' && webgl2
      ? {
          getExtension: (name: string) =>
            name === 'WEBGL_lose_context' ? { loseContext: () => (loseContextCalls += 1) } : null,
        }
      : null) as unknown as HTMLCanvasElement['getContext']);
  vi.stubGlobal('acquireVsCodeApi', () => ({
    postMessage: (message: unknown) => posted.push(message),
    getState: () => undefined,
    setState: () => undefined,
  }));
  vi.resetModules();
  await import('../src/webview/main.ts');
}

function send(message: HostMessage | Record<string, unknown>): void {
  window.dispatchEvent(new MessageEvent('message', { data: message }));
}

const init = (themeKind: number, text = 'T0'): HostMessage => ({
  type: 'init',
  text,
  version: 1,
  format: 'erd',
  themeKind,
  diagnostics: false,
});

function buttonByText(root: ParentNode, text: string): HTMLButtonElement | null {
  return [...root.querySelectorAll('button')].find((b) => b.textContent === text) ?? null;
}

beforeEach(() => {
  posted = [];
  editors = [];
  loseContextCalls = 0;
  mocks.createErd.mockImplementation(() => {
    const editor = fakeEditor();
    editors.push(editor);
    return editor;
  });
  mocks.erdUi.mockImplementation(() => UI_MARKER);
  // 시험마다 불러온 main.ts가 단 window 듣개를 시험 끝에 뗀다(다음 시험의 메시지를 받지 않게)
  const original = window.addEventListener.bind(window);
  vi.spyOn(window, 'addEventListener').mockImplementation(((
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: unknown,
  ) => {
    added.push([type, listener, options]);
    original(type, listener, options as AddEventListenerOptions);
  }) as typeof window.addEventListener);
});

afterEach(() => {
  for (const [type, listener, options] of added.splice(0)) {
    window.removeEventListener(type, listener, options as EventListenerOptions);
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  mocks.createErd.mockReset();
  mocks.erdUi.mockReset();
});

describe('webview start: engine options and host part (AC-VSC-016, design.md §4.7)', () => {
  it('sends ready at start and creates nothing before init', async () => {
    await boot(true);
    expect(posted).toEqual([{ type: 'ready' }]);
    expect(mocks.createErd).not.toHaveBeenCalled();
  });

  it('creates the editor with the YAML adapter, no web fonts, the init theme and erdUi replacing only the import/export menu', async () => {
    await boot(true);
    send(init(1));
    expect(mocks.createErd).toHaveBeenCalledTimes(1);
    const [host, options] = mocks.createErd.mock.calls[0] as [HTMLElement, Record<string, unknown>];
    expect(host).toBe(document.getElementById('erd'));
    const formats = options.formats as readonly { name: string }[];
    expect(formats.map((f) => f.name)).toContain('yaml');
    expect(options.fonts).toEqual({ webFonts: [] });
    expect(options.theme).toBe('light');
    expect(options.readOnly).toBe(false);
    expect(options.ui).toBe(UI_MARKER);

    expect(mocks.erdUi).toHaveBeenCalledTimes(1);
    const [uiOptions] = mocks.erdUi.mock.calls[0] as [Record<string, unknown>];
    // 다른 부품 옵션과 labels는 넘기지 않는다(기본 부품, 기본 한국어 문구)
    expect(Object.keys(uiOptions)).toEqual(['importExportMenu', 'shortcuts', 'history']);
    // VS Code가 대신 받는 키도 메뉴에 보인다(엔진 키 지도에서는 꺼져 있다)
    expect((uiOptions.shortcuts as KeymapOverrides).connect).toEqual(['R']);
    expect(typeof uiOptions.importExportMenu).toBe('function');
    expect(editors[0]?.loads).toEqual(['T0']);
  });

  it('feeds the document undo/redo state from history messages to the toolbar', async () => {
    await boot(true);
    send(init(1));
    const [{ history }] = mocks.erdUi.mock.calls[0] as [{ history: UiHistory }];
    let notified = 0;
    const off = history.subscribe(() => (notified += 1));
    expect([history.canUndo(), history.canRedo()]).toEqual([false, false]);
    send({ type: 'history', undo: true, redo: false });
    expect([history.canUndo(), history.canRedo(), notified]).toEqual([true, false, 1]);
    off();
    send({ type: 'history', undo: false, redo: true });
    expect([history.canUndo(), history.canRedo(), notified]).toEqual([false, true, 1]);
  });

  it('wires the host part buttons to runCommand messages (import hidden while read-only)', async () => {
    await boot(true);
    send(init(1));
    const [uiOptions] = mocks.erdUi.mock.calls[0] as [{ importExportMenu: UiPartFactory }];
    const factory = uiOptions.importExportMenu;
    const subscribe: UiSubscribe = () => () => undefined;
    const editable = document.createElement('div');
    const context: UiPartContext = { part: 'importExportMenu', readOnly: false };
    const dispose = factory(editable, editors[0] as never, subscribe, context);
    posted = [];
    buttonByText(editable, '가져오기…')?.click();
    buttonByText(editable, '내보내기…')?.click();
    expect(posted).toEqual([
      { type: 'runCommand', command: 'erdJs.import' },
      { type: 'runCommand', command: 'erdJs.export' },
    ]);
    dispose();
    expect(editable.childElementCount).toBe(0);

    const readOnly = document.createElement('div');
    factory(readOnly, editors[0] as never, subscribe, { ...context, readOnly: true });
    expect(buttonByText(readOnly, '가져오기…')).toBe(null);
    expect(buttonByText(readOnly, '내보내기…')).not.toBe(null);
  });

  it('releases the probe canvas context before creating the editor (design.md §4.4)', async () => {
    await boot(true);
    send(init(1));
    expect(loseContextCalls).toBe(1);
    expect(mocks.createErd).toHaveBeenCalledTimes(1);
  });
});

describe('webview start without WebGL2 (AC-VSC-017, design.md §4.4)', () => {
  it('does not create the editor, shows a Korean WebGL2 notice and asks to reopen as text once', async () => {
    await boot(false);
    send(init(1));
    expect(mocks.createErd).not.toHaveBeenCalled();
    expect(mocks.erdUi).not.toHaveBeenCalled();
    const notice = document.querySelector('[role="alert"]:not([hidden])') as HTMLElement | null;
    expect(notice?.textContent).toContain('WebGL2');
    expect(notice?.textContent).toContain('이 환경에서는 ERD를 표시할 수 없습니다');

    posted = [];
    buttonByText(notice as HTMLElement, '텍스트 편집기로 다시 열기')?.click();
    expect(posted).toEqual([{ type: 'runCommand', command: 'erdJs.reopenAsText' }]);

    send({ type: 'update', text: 'T1', version: 2 });
    send({ type: 'theme', themeKind: 2 });
    expect(mocks.createErd).not.toHaveBeenCalled();
  });
});

describe('webview start wires the undo/clipboard interception (AC-VSC-012, 019, design.md §3.2, §4.6)', () => {
  const toolbarButton = (label: string): HTMLButtonElement => {
    const button = document.createElement('button');
    button.setAttribute('aria-label', label);
    document.body.append(button);
    return button;
  };

  it('turns Ctrl+Y and the built-in toolbar undo button into undo/redo messages without the engine', async () => {
    await boot(true);
    send(init(1));
    posted = [];
    const host = document.getElementById('erd') as HTMLElement;
    const event = new KeyboardEvent('keydown', {
      key: 'y',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    host.dispatchEvent(event);
    toolbarButton(UI_LABELS.undo).click();
    expect(posted).toEqual([{ type: 'redo' }, { type: 'undo' }]);
    expect(event.defaultPrevented).toBe(true);
    expect(editors[0]?.calls).toEqual(['fitAll']); // 처음 열 때의 전체 보기뿐;
  });

  it('copies through clipboardWrite and pastes the clipboardText answer into the current engine once', async () => {
    await boot(true);
    send(init(1));
    posted = [];
    toolbarButton(UI_LABELS.copy).click();
    toolbarButton(UI_LABELS.paste).click();
    expect(posted).toEqual([
      { type: 'clipboardWrite', text: 'fragment' },
      { type: 'clipboardRead' },
    ]);
    send({ type: 'clipboardText', text: 'pasted' });
    send({ type: 'clipboardText', text: '' });
    expect(editors[0]?.calls).toEqual(['fitAll', 'copySelection', 'paste']);
    expect(editors[0]?.pasted).toEqual(['pasted']);
  });

  it('shows no spike route bar in diagnostics mode (route M is the only route)', async () => {
    await boot(true);
    send({ ...init(1), diagnostics: true });
    expect(document.querySelector('[data-erd-spike]')).toBe(null);
  });
});

describe('webview start theme (AC-VSC-018 webview part, design.md §4.5)', () => {
  it('creates a dark editor for themeKind 2 and calls setTheme("light") once for theme 4, with no edit', async () => {
    await boot(true);
    send(init(2));
    const [, options] = mocks.createErd.mock.calls[0] as [HTMLElement, Record<string, unknown>];
    expect(options.theme).toBe('dark');
    posted = [];
    send({ type: 'theme', themeKind: 4 });
    expect(editors[0]?.themeCalls).toEqual(['light']);
    expect(posted.filter((m) => (m as { type: string }).type === 'edit')).toEqual([]);
  });

  it('keeps the AI panels on the editor theme, also when the toolbar changes it', async () => {
    await boot(true);
    send(init(2));
    const themes = (): (string | undefined)[] =>
      ['aiCommand', 'aiModel'].map(
        (part) =>
          document.querySelector<HTMLElement>(`[data-erd-part="${part}"]`)?.dataset.erdTheme,
      );
    expect(themes()).toEqual(['dark', 'dark']);
    // 툴바의 테마 단추는 호스트를 거치지 않고 엔진에 바로 적는다
    editors[0]?.setTheme('light');
    expect(themes()).toEqual(['light', 'light']);
    send({ type: 'theme', themeKind: 2 });
    expect(themes()).toEqual(['dark', 'dark']);
  });

  it('ignores a malformed theme message', async () => {
    await boot(true);
    send(init(1));
    send({ type: 'theme', themeKind: 'dark' });
    send({ type: 'theme' });
    expect(editors[0]?.themeCalls).toEqual([]);
  });

  it('decides the theme from the host themeKind, never from body vscode-* classes (X-4)', async () => {
    await boot(true);
    document.body.classList.add('vscode-dark', 'vscode-high-contrast');
    send(init(1));
    const [, options] = mocks.createErd.mock.calls[0] as [HTMLElement, Record<string, unknown>];
    expect(options.theme).toBe('light');
  });
});

describe('webview start: AI command window', () => {
  const turn = (id: number, status: string, kind = 'added') => ({
    id,
    request: '도서관',
    targets: [],
    status,
    changes: [{ kind, label: '책 (book)', id: 'book' }],
  });
  const state = (...turns: unknown[]) => ({
    type: 'aiState',
    state: {
      model: null,
      models: [],
      connections: [],
      conversation: 'c',
      history: [],
      selected: [],
      turns,
      canUndo: false,
    },
  });

  it('opens on the command, sends the request with the selection and closes on the next one', async () => {
    await boot(true);
    send(init(1));
    send({ type: 'aiToggle' });
    const input = document.querySelector<HTMLTextAreaElement>('[data-erd-ai] textarea');
    if (!input) throw new Error('no AI window');
    expect(document.activeElement).toBe(input);
    input.value = '도서관';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(posted).toContainEqual({
      type: 'ai',
      action: { action: 'ask', request: '도서관', selection: ['book'] },
    });
    send({ type: 'aiToggle' });
    expect(document.querySelector<HTMLElement>('[data-erd-ai]')?.hidden).toBe(true);
  });

  it('fits the view once when a request it watched adds tables, not when it is only shown again', async () => {
    await boot(true);
    send(init(1));
    const fits = (): number => editors[0]?.calls.filter((c) => c === 'fitAll').length ?? 0;
    const before = fits();
    send(state(turn(1, 'done')));
    expect(fits()).toBe(before);
    send(state(turn(2, 'thinking')));
    send(state(turn(2, 'done')));
    send(state(turn(2, 'done')));
    expect(fits()).toBe(before + 1);
    send(state(turn(3, 'thinking')));
    send(state(turn(3, 'done', 'changed')));
    expect(fits()).toBe(before + 1);
  });
});

describe('webview start: editor action commands (VS Code keybindings)', () => {
  it('creates the engine with the keymap that hands VS Code-owned keys over', async () => {
    await boot(true);
    send(init(1));
    const [, options] = mocks.createErd.mock.calls[0] as [HTMLElement, Record<string, unknown>];
    expect(options.keymap).toEqual(WEBVIEW_KEYMAP);
  });

  it('runs an action message on the engine: view actions by API, others by the bridge key on the host', async () => {
    await boot(true);
    send(init(1));
    const host = document.getElementById('erd') as HTMLElement;
    const keys: KeyboardEvent[] = [];
    host.addEventListener('keydown', (e) => keys.push(e));
    send({ type: 'action', action: 'fitAll' });
    send({ type: 'action', action: 'zoomOut' });
    send({ type: 'action', action: 'delete' });
    send({ type: 'action', action: 'undo' });
    expect(editors[0]?.calls).toEqual(['fitAll', 'fitAll', 'zoomBy 0.8']);
    expect(keys.map((e) => [e.key, e.ctrlKey && e.altKey && e.shiftKey && e.metaKey])).toEqual([
      [BRIDGE_KEYS.delete.key, true],
    ]);
  });

  it('skips actions while a text field inside the webview has focus', async () => {
    await boot(true);
    send(init(1));
    const input = document.createElement('input');
    document.body.append(input);
    input.focus();
    send({ type: 'action', action: 'fitAll' });
    expect(editors[0]?.calls).toEqual(['fitAll']); // 처음 열 때의 전체 보기뿐;
  });

  it('blocks only the browser default of Mod+A outside text fields and lets it propagate', async () => {
    await boot(true);
    send(init(1));
    const host = document.getElementById('erd') as HTMLElement;
    let reachedWindow = false;
    window.addEventListener('keydown', () => (reachedWindow = true));
    const mod = /Mac|iPhone|iPad|iPod/.test(navigator.platform)
      ? { metaKey: true }
      : { ctrlKey: true };
    const event = new KeyboardEvent('keydown', {
      key: 'a',
      ...mod,
      bubbles: true,
      cancelable: true,
    });
    host.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(reachedWindow).toBe(true);
    const input = document.createElement('input');
    document.body.append(input);
    const inField = new KeyboardEvent('keydown', {
      key: 'a',
      ...mod,
      bubbles: true,
      cancelable: true,
    });
    input.dispatchEvent(inField);
    expect(inField.defaultPrevented).toBe(false);
  });
});
