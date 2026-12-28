// @vitest-environment happy-dom
// 실행 취소·클립보드 가로채기 시험 (SPEC-VSCODE-001 AC-VSC-012, AC-VSC-019 단위 부분, design.md §3.2·§3.3·§4.6).
// 가짜 엔진은 실제 엔진처럼 캔버스 호스트(컨테이너)에 대상 단계 keydown·copy·paste 듣개를 달고,
// 툴바 자리에 문구(UI_LABELS)를 접근 이름으로 단 버튼을 둔다. 버튼은 실제 툴바처럼 엔진 undo·redo·copySelection·paste를 부른다.
// 가로채기는 window 캡처 단계에 달리므로 엔진 듣개보다 먼저 돈다. 경로 M만 쓴다(run M1-2 결정).
import { UI_LABELS } from '@erd-js/core/ui';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  installIntercept,
  isMacPlatform,
  isStyleKey,
  keyAction,
  type Intercept,
  type InterceptAction,
} from '../src/logic/intercept.ts';
import type { WebviewMessage } from '../src/logic/protocol.ts';

const FRAGMENT = 'table t {\n  id int\n}\n';

interface Fake {
  /** 엔진 공개 API 호출 기록(undo·redo·copySelection·paste) */
  readonly calls: string[];
  /** paste에 넘어온 글자 */
  readonly pasted: string[];
  /** 캔버스 호스트의 엔진 듣개가 받은 사건 종류 */
  readonly reached: string[];
  fragment: { text: string } | null;
}

let fake: Fake;
let posted: WebviewMessage[];
let logs: string[];
let intercept: Intercept | null;
let container: HTMLElement;
let input: HTMLInputElement;
let toolbar: HTMLElement;

function setup(mac = true): void {
  document.body.innerHTML = '';
  fake = { calls: [], pasted: [], reached: [], fragment: { text: FRAGMENT } };
  posted = [];
  logs = [];
  container = document.createElement('div');
  container.tabIndex = 0;
  input = document.createElement('input');
  container.append(input);
  // 엔진 대역: 컨테이너 대상 단계 듣개(엔진처럼 편집 가능한 대상은 건너뛰지 않고 받은 것을 모두 기록한다)
  for (const type of ['keydown', 'copy', 'paste']) {
    container.addEventListener(type, () => fake.reached.push(type));
  }
  toolbar = document.createElement('div');
  toolbar.setAttribute('role', 'toolbar');
  const engineButton = (label: string, run: () => void): HTMLButtonElement => {
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('aria-label', label);
    button.textContent = label;
    button.addEventListener('click', run);
    toolbar.append(button);
    return button;
  };
  engineButton(UI_LABELS.undo, () => fake.calls.push('undo'));
  engineButton(UI_LABELS.redo, () => fake.calls.push('redo'));
  engineButton(UI_LABELS.copy, () => fake.calls.push('copySelection'));
  engineButton(UI_LABELS.paste, () => fake.calls.push('paste'));
  engineButton(UI_LABELS.addTable, () => fake.calls.push('addTable'));
  document.body.append(container, toolbar);
  intercept = installIntercept(window, {
    mac,
    labels: UI_LABELS,
    engine: () =>
      fake.fragment === undefined
        ? null
        : {
            copySelection() {
              fake.calls.push('copySelection');
              return fake.fragment;
            },
            paste(text: string) {
              fake.calls.push('paste');
              fake.pasted.push(text);
            },
          },
    post: (message) => posted.push(message),
    log: (line) => logs.push(line),
  });
}

function key(target: EventTarget, init: KeyboardEventInit & { key: string }): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}

function clipboardEvent(target: EventTarget, type: 'copy' | 'paste'): Event {
  const event = new Event(type, { bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
}

const toolbarButton = (label: string): HTMLButtonElement =>
  toolbar.querySelector(`button[aria-label="${label}"]`) as HTMLButtonElement;

beforeEach(() => {
  intercept = null;
});

afterEach(() => {
  intercept?.dispose();
});

describe('key decision (design.md §3.2, §4.6; mirrors the engine shortcut table)', () => {
  const k = (init: Partial<KeyboardEvent> & { key: string }) => ({
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    ...init,
  });

  it.each<[string, boolean, ReturnType<typeof k>, InterceptAction | null]>([
    ['Cmd+Z on mac', true, k({ key: 'z', metaKey: true }), 'undo'],
    [
      'Cmd+Shift+Z on mac (shifted key letter)',
      true,
      k({ key: 'Z', metaKey: true, shiftKey: true }),
      'redo',
    ],
    ['Ctrl+Y on mac', true, k({ key: 'y', ctrlKey: true }), 'redo'],
    ['Cmd+C on mac', true, k({ key: 'c', metaKey: true }), 'copy'],
    ['Cmd+V on mac', true, k({ key: 'v', metaKey: true }), 'paste'],
    ['Ctrl+Z on mac is not undo', true, k({ key: 'z', ctrlKey: true }), null],
    ['Ctrl+C on mac is not copy', true, k({ key: 'c', ctrlKey: true }), null],
    ['Cmd+Ctrl+Z on mac', true, k({ key: 'z', metaKey: true, ctrlKey: true }), null],
    ['Ctrl+Z elsewhere', false, k({ key: 'z', ctrlKey: true }), 'undo'],
    ['Ctrl+Shift+Z elsewhere', false, k({ key: 'Z', ctrlKey: true, shiftKey: true }), 'redo'],
    ['Ctrl+Y elsewhere', false, k({ key: 'y', ctrlKey: true }), 'redo'],
    ['Ctrl+C elsewhere', false, k({ key: 'c', ctrlKey: true }), 'copy'],
    ['Ctrl+V elsewhere', false, k({ key: 'v', ctrlKey: true }), 'paste'],
    ['Meta+Z elsewhere', false, k({ key: 'z', metaKey: true }), null],
    ['Ctrl+Shift+Y', false, k({ key: 'Y', ctrlKey: true, shiftKey: true }), null],
    ['Ctrl+Alt+Z', false, k({ key: 'z', ctrlKey: true, altKey: true }), null],
    ['Ctrl+Shift+C', false, k({ key: 'C', ctrlKey: true, shiftKey: true }), null],
    ['Ctrl+Shift+V', false, k({ key: 'V', ctrlKey: true, shiftKey: true }), null],
    ['Ctrl+X (cut is not routed)', false, k({ key: 'x', ctrlKey: true }), null],
    ['plain z', false, k({ key: 'z' }), null],
  ])('%s', (_name, mac, event, expected) => {
    expect(keyAction(event, mac)).toBe(expected);
  });

  it('reads the platform like the engine (navigator.platform)', () => {
    expect(isMacPlatform('MacIntel')).toBe(true);
    expect(isMacPlatform('iPad')).toBe(true);
    expect(isMacPlatform('Win32')).toBe(false);
    expect(isMacPlatform('Linux x86_64')).toBe(false);
    expect(isMacPlatform(undefined)).toBe(false);
  });
});

describe('undo/redo route M (AC-VSC-012, design.md §3.2)', () => {
  it.each<[string, KeyboardEventInit & { key: string }, 'undo' | 'redo']>([
    ['Mod+Z', { key: 'z', metaKey: true }, 'undo'],
    ['Mod+Shift+Z', { key: 'Z', metaKey: true, shiftKey: true }, 'redo'],
    ['Ctrl+Y', { key: 'y', ctrlKey: true }, 'redo'],
  ])(
    '%s on the canvas host sends exactly one message, prevents default and never reaches the engine',
    (_name, init, type) => {
      setup(true);
      const event = key(container, init);
      expect(posted).toEqual([{ type }]);
      expect(event.defaultPrevented).toBe(true);
      expect(fake.reached).toEqual([]);
      expect(fake.calls).toEqual([]);
    },
  );

  it('uses Ctrl as the modifier off mac', () => {
    setup(false);
    const undo = key(container, { key: 'z', ctrlKey: true });
    const redo = key(container, { key: 'Z', ctrlKey: true, shiftKey: true });
    expect(posted).toEqual([{ type: 'undo' }, { type: 'redo' }]);
    expect(undo.defaultPrevented && redo.defaultPrevented).toBe(true);
    expect(fake.reached).toEqual([]);
  });

  it('leaves Mod+Z inside a text input alone (design.md §3.3)', () => {
    setup(true);
    const event = key(input, { key: 'z', metaKey: true });
    expect(posted).toEqual([]);
    expect(event.defaultPrevented).toBe(false);
    // 가로채지 않았으므로 사건은 거품 단계로 컨테이너까지 간다(엔진은 편집 가능한 대상을 스스로 건너뛴다)
    expect(fake.reached).toEqual(['keydown']);
  });

  it.each(['textarea', 'select'])('leaves Mod+Z inside a %s alone', (tag) => {
    setup(true);
    const field = document.createElement(tag);
    container.append(field);
    key(field, { key: 'z', metaKey: true });
    expect(posted).toEqual([]);
    expect(fake.reached).toEqual(['keydown']);
  });

  it('leaves Mod+Z inside a contenteditable element alone', () => {
    setup(true);
    const editable = document.createElement('div');
    editable.contentEditable = 'true';
    container.append(editable);
    key(editable, { key: 'z', metaKey: true });
    expect(posted).toEqual([]);
    expect(fake.reached).toEqual(['keydown']);
  });

  it('passes other keys through to the engine untouched', () => {
    setup(true);
    const event = key(container, { key: 'Delete' });
    expect(posted).toEqual([]);
    expect(event.defaultPrevented).toBe(false);
    expect(fake.reached).toEqual(['keydown']);
  });

  it('routes the toolbar undo and redo buttons to one message each and never calls the engine', () => {
    setup(true);
    toolbarButton(UI_LABELS.undo).click();
    toolbarButton(UI_LABELS.redo).click();
    expect(posted).toEqual([{ type: 'undo' }, { type: 'redo' }]);
    expect(fake.calls).toEqual([]);
  });

  it('lets other toolbar buttons run the engine as before', () => {
    setup(true);
    toolbarButton(UI_LABELS.addTable).click();
    expect(fake.calls).toEqual(['addTable']);
    expect(posted).toEqual([]);
  });

  it('matches a click on an element inside the button', () => {
    setup(true);
    const icon = document.createElement('span');
    toolbarButton(UI_LABELS.undo).append(icon);
    icon.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(posted).toEqual([{ type: 'undo' }]);
    expect(fake.calls).toEqual([]);
  });

  it('ignores clicks outside any button', () => {
    setup(true);
    container.click();
    toolbar.click();
    expect(posted).toEqual([]);
  });
});

describe('clipboard host route (AC-VSC-019, design.md §4.6)', () => {
  it('Mod+C copies the selection once through clipboardWrite and the engine copy listener is not reached', () => {
    setup(true);
    const keydown = key(container, { key: 'c', metaKey: true });
    const copy = clipboardEvent(container, 'copy');
    expect(fake.calls).toEqual(['copySelection']);
    expect(posted).toEqual([{ type: 'clipboardWrite', text: FRAGMENT }]);
    expect(keydown.defaultPrevented).toBe(true);
    expect(copy.defaultPrevented).toBe(true);
    expect(fake.reached).toEqual([]);
  });

  it('Mod+V asks the host clipboard once and pastes the answer once; the engine paste listener is not reached', () => {
    setup(true);
    const keydown = key(container, { key: 'v', metaKey: true });
    const paste = clipboardEvent(container, 'paste');
    expect(posted).toEqual([{ type: 'clipboardRead' }]);
    expect(keydown.defaultPrevented).toBe(true);
    expect(paste.defaultPrevented).toBe(true);
    intercept?.clipboardText(FRAGMENT);
    expect(fake.calls).toEqual(['paste']);
    expect(fake.pasted).toEqual([FRAGMENT]);
    expect(fake.reached).toEqual([]);
  });

  it('routes the toolbar copy and paste buttons the same way, without the engine button handlers', () => {
    setup(true);
    toolbarButton(UI_LABELS.copy).click();
    toolbarButton(UI_LABELS.paste).click();
    intercept?.clipboardText(FRAGMENT);
    // 엔진 버튼 처리(copySelection + navigator.clipboard)는 돌지 않고, 가로채기가 copySelection·paste를 한 번씩 부른다
    expect(fake.calls).toEqual(['copySelection', 'paste']);
    expect(posted).toEqual([{ type: 'clipboardWrite', text: FRAGMENT }, { type: 'clipboardRead' }]);
    expect(fake.pasted).toEqual([FRAGMENT]);
  });

  it('sends nothing when there is no selection to copy', () => {
    setup(true);
    fake.fragment = null;
    key(container, { key: 'c', metaKey: true });
    expect(fake.calls).toEqual(['copySelection']);
    expect(posted).toEqual([]);
  });

  it('does not paste an empty clipboard', () => {
    setup(true);
    key(container, { key: 'v', metaKey: true });
    intercept?.clipboardText('');
    expect(fake.calls).toEqual([]);
  });

  it('still blocks the shortcut but does nothing without an engine (unsupported state)', () => {
    setup(true);
    (fake as { fragment: unknown }).fragment = undefined;
    const copy = key(container, { key: 'c', metaKey: true });
    intercept?.clipboardText(FRAGMENT);
    expect(copy.defaultPrevented).toBe(true);
    expect(posted).toEqual([]);
    expect(fake.calls).toEqual([]);
  });

  it('leaves Mod+V and the paste event inside a text input alone', () => {
    setup(true);
    const keydown = key(input, { key: 'v', metaKey: true });
    const paste = clipboardEvent(input, 'paste');
    const copy = clipboardEvent(input, 'copy');
    expect(posted).toEqual([]);
    expect(keydown.defaultPrevented).toBe(false);
    expect(paste.defaultPrevented).toBe(false);
    expect(copy.defaultPrevented).toBe(false);
    expect(fake.reached).toEqual(['keydown', 'paste', 'copy']);
  });
});

describe('install and uninstall', () => {
  it('logs each intercepted action for diagnostics', () => {
    setup(true);
    key(container, { key: 'z', metaKey: true });
    toolbarButton(UI_LABELS.copy).click();
    clipboardEvent(container, 'paste');
    expect(logs).toEqual([
      'intercept key undo → message',
      'intercept toolbar copy → clipboardWrite',
      'intercept paste event blocked',
    ]);
  });

  it('removes every listener on dispose, so keys, clipboard events and buttons reach the engine again', () => {
    setup(true);
    intercept?.dispose();
    intercept?.dispose();
    const undo = key(container, { key: 'z', metaKey: true });
    clipboardEvent(container, 'copy');
    clipboardEvent(container, 'paste');
    toolbarButton(UI_LABELS.undo).click();
    expect(undo.defaultPrevented).toBe(false);
    expect(posted).toEqual([]);
    expect(fake.reached).toEqual(['keydown', 'copy', 'paste']);
    expect(fake.calls).toEqual(['undo']);
    intercept = null;
  });
});

// SPEC-STYLE-001 AC-STY-017 (design.md §8.2, 사용자 결정 13): 엔진이 처리한 꾸밈 키(Mod+B·I·U, Mod+Shift+X)는
// 문서 거품 단계에서 전파를 끊어 window(워크벤치 넘김 듣개 흉내)에 닿지 않는다. 엔진 대역은 컨테이너 거품 단계 keydown 듣개로,
// "처리함"이면 preventDefault만 한다(엔진 dom.ts:223과 같은 모양). 엔진처럼 편집 가능한 대상은 건너뛴다.
describe('AC-STY-017 style keys handled by the engine stop before the workbench (design.md §8.2)', () => {
  let handled: boolean;
  let workbench: string[];
  const forward = (event: Event): void => {
    workbench.push((event as KeyboardEvent).key);
  };
  const engineKeyDown = (event: Event): void => {
    const tag = (event.target as Element).tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (handled) event.preventDefault();
  };

  function styleSetup(mac: boolean): void {
    setup(mac);
    handled = true;
    workbench = [];
    container.addEventListener('keydown', engineKeyDown);
    window.addEventListener('keydown', forward);
  }

  afterEach(() => {
    window.removeEventListener('keydown', forward);
  });

  const mod = (mac: boolean): KeyboardEventInit => (mac ? { metaKey: true } : { ctrlKey: true });
  const platforms: [string, boolean][] = [
    ['mac', true],
    ['other', false],
  ];

  it.each(platforms)(
    'AC-STY-017 (1) Mod+B on a non-editable element in the container, engine handled: the workbench does not get it (%s)',
    (_name, mac) => {
      styleSetup(mac);
      const event = key(container, { key: 'b', ...mod(mac) });
      expect(event.defaultPrevented).toBe(true);
      expect(workbench).toEqual([]);
      expect(posted).toEqual([]);
    },
  );

  it.each(platforms)(
    'AC-STY-017 (2) Mod+B the engine did not handle (no target) still reaches the workbench (%s)',
    (_name, mac) => {
      styleSetup(mac);
      handled = false;
      const event = key(container, { key: 'b', ...mod(mac) });
      expect(event.defaultPrevented).toBe(false);
      expect(workbench).toEqual(['b']);
    },
  );

  it.each(platforms)(
    'AC-STY-017 (3) Mod+B in the cell editor input still reaches the workbench (%s)',
    (_name, mac) => {
      styleSetup(mac);
      key(input, { key: 'b', ...mod(mac) });
      expect(workbench).toEqual(['b']);
    },
  );

  it.each(platforms)(
    'AC-STY-017 (3) Mod+B in an editable element that is already defaultPrevented still reaches the workbench (%s)',
    (_name, mac) => {
      styleSetup(mac);
      // 편집 가능한 대상이면 defaultPrevented여도 끊지 않는다(조건 1)
      input.addEventListener('keydown', (event) => event.preventDefault());
      key(input, { key: 'b', ...mod(mac) });
      expect(workbench).toEqual(['b']);
    },
  );

  it.each(platforms)(
    'AC-STY-017 (4) Mod+B outside the container still reaches the workbench (%s)',
    (_name, mac) => {
      styleSetup(mac);
      key(toolbar, { key: 'b', ...mod(mac) });
      expect(workbench).toEqual(['b']);
    },
  );

  it.each<[string, boolean, KeyboardEventInit & { key: string }]>([
    ['Mod+I on mac', true, { key: 'i', metaKey: true }],
    ['Mod+U on mac', true, { key: 'u', metaKey: true }],
    ['Mod+Shift+X on mac', true, { key: 'X', metaKey: true, shiftKey: true }],
    ['Mod+Shift+X on mac (lower-case key)', true, { key: 'x', metaKey: true, shiftKey: true }],
    ['Mod+I elsewhere', false, { key: 'i', ctrlKey: true }],
    ['Mod+U elsewhere', false, { key: 'u', ctrlKey: true }],
    ['Mod+Shift+X elsewhere', false, { key: 'X', ctrlKey: true, shiftKey: true }],
  ])('AC-STY-017 (5) %s handled by the engine does not reach the workbench', (_name, mac, init) => {
    styleSetup(mac);
    const event = key(container, init);
    expect(event.defaultPrevented).toBe(true);
    expect(workbench).toEqual([]);
  });

  it.each(platforms)(
    'AC-STY-017 (6) Mod+Z still sends exactly one undo message (%s)',
    (_name, mac) => {
      styleSetup(mac);
      key(container, { key: 'z', ...mod(mac) });
      expect(posted).toEqual([{ type: 'undo' }]);
      expect(workbench).toEqual([]);
    },
  );

  it.each(platforms)(
    'AC-STY-017 (8) Mod+B with a Korean IME key (ㅠ, KeyB) handled by the engine does not reach the workbench (%s)',
    (_name, mac) => {
      styleSetup(mac);
      key(container, { key: 'ㅠ', code: 'KeyB', ...mod(mac) });
      expect(workbench).toEqual([]);
    },
  );

  it.each<[string, boolean, KeyboardEventInit & { key: string }]>([
    ['Mod+Shift+B on mac', true, { key: 'B', metaKey: true, shiftKey: true }],
    ['Mod+Alt+B on mac', true, { key: 'b', metaKey: true, altKey: true }],
    ['Mod+Shift+B elsewhere', false, { key: 'B', ctrlKey: true, shiftKey: true }],
    ['Mod+Alt+B elsewhere', false, { key: 'b', ctrlKey: true, altKey: true }],
    ['Mod+X without Shift', false, { key: 'x', ctrlKey: true }],
    ['Mod+K (not a style key)', false, { key: 'k', ctrlKey: true }],
    ['Ctrl+B on mac (not Mod)', true, { key: 'b', ctrlKey: true }],
    ['Meta+B elsewhere (not Mod)', false, { key: 'b', metaKey: true }],
    ['plain b', false, { key: 'b' }],
    ['Latin key q on the KeyB position', false, { key: 'q', code: 'KeyB', ctrlKey: true }],
  ])(
    'AC-STY-017 (9) %s handled by the engine still reaches the workbench (only the four default keys stop)',
    (_name, mac, init) => {
      styleSetup(mac);
      key(container, init);
      expect(workbench).toEqual([init.key]);
    },
  );

  it('AC-STY-017 dispose removes the document listener, so handled style keys reach the workbench again', () => {
    styleSetup(true);
    intercept?.dispose();
    key(container, { key: 'b', metaKey: true });
    expect(workbench).toEqual(['b']);
    intercept = null;
  });

  it.each<[string, boolean, Parameters<typeof isStyleKey>[0], boolean]>([
    [
      'Cmd+B on mac',
      true,
      { key: 'b', metaKey: true, ctrlKey: false, shiftKey: false, altKey: false },
      true,
    ],
    [
      'Ctrl+I elsewhere',
      false,
      { key: 'i', metaKey: false, ctrlKey: true, shiftKey: false, altKey: false },
      true,
    ],
    [
      'Ctrl+Shift+X elsewhere',
      false,
      { key: 'X', metaKey: false, ctrlKey: true, shiftKey: true, altKey: false },
      true,
    ],
    [
      'Ctrl+ㅕ (KeyU) elsewhere',
      false,
      { key: 'ㅕ', code: 'KeyU', metaKey: false, ctrlKey: true, shiftKey: false, altKey: false },
      true,
    ],
    [
      'Ctrl+ㅠ without code',
      false,
      { key: 'ㅠ', metaKey: false, ctrlKey: true, shiftKey: false, altKey: false },
      false,
    ],
    [
      'Ctrl+Shift+U elsewhere',
      false,
      { key: 'U', metaKey: false, ctrlKey: true, shiftKey: true, altKey: false },
      false,
    ],
    [
      'Cmd+Ctrl+B on mac',
      true,
      { key: 'b', metaKey: true, ctrlKey: true, shiftKey: false, altKey: false },
      false,
    ],
  ])('AC-STY-017 key test: %s', (_name, mac, event, expected) => {
    expect(isStyleKey(event, mac)).toBe(expected);
  });
});
