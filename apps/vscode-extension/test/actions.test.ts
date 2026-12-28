// 편집기 동작 명령 시험: VS Code 명령 ↔ 웹뷰 엔진 동작 연결.
// 확장 호스트는 명령을 활성 패널 하나에 action 메시지로 보내고, 웹뷰는 그 메시지를 엔진 공개 API나 다리 키로 실행한다.
// 다리 키가 실제 엔진 키 지도에서 그 동작이 되는지는 core 키 지도 함수로 확인한다.
import { describe, expect, it } from 'vitest';
import { compileKeymap, matchAction } from '../../../packages/core/src/interaction/shortcuts.ts';
import {
  ActionRouter,
  BRIDGE_KEYS,
  EDITOR_ACTIONS,
  WEBVIEW_KEYMAP,
  isSelectAllKey,
  runEditorAction,
  type ActionDeps,
  type BridgeKey,
} from '../src/logic/actions.ts';
import { parseHostMessage, type HostMessage } from '../src/logic/protocol.ts';

describe('webview engine keymap', () => {
  it.each([true, false])(
    'turns VS Code-owned keys off and maps each bridge key (mac=%s)',
    (mac) => {
      const map = compileKeymap(WEBVIEW_KEYMAP, mac);
      for (const [action, key] of Object.entries(BRIDGE_KEYS)) {
        expect(matchAction({ ...key, ctrl: true, alt: true, shift: true, meta: true }, map)).toBe(
          action,
        );
      }
      // VS Code가 가진 기본 키는 엔진이 처리하지 않는다(키가 VS Code로 전달돼 명령이 실행된다)
      expect(matchAction({ key: 'Delete' }, map)).toBeNull();
      expect(matchAction({ key: 'a', meta: mac, ctrl: !mac }, map)).toBeNull();
      expect(matchAction({ key: 'F10', shift: true }, map)).toBeNull();
      expect(matchAction({ key: 'r', code: 'KeyR' }, map)).toBeNull();
      expect(matchAction({ key: '!', shift: true, code: 'Digit1' }, map)).toBeNull();
      // 엔진이 계속 가지는 키: 실행 취소(가로채기), 방향키, Tab, ContextMenu 키
      expect(matchAction({ key: 'ArrowLeft' }, map)).toBe('moveLeft');
      expect(matchAction({ key: 'Tab' }, map)).toBe('focusNext');
      expect(matchAction({ key: 'ContextMenu' }, map)).toBe('contextMenu');
    },
  );
});

/** 기록 가짜: 엔진 공개 API 호출과 다리 키 보내기 */
function deps(active: ActionDeps['activeElement'] = null, engine = true) {
  const calls: string[] = [];
  const keys: BridgeKey[] = [];
  const value: ActionDeps = {
    engine: engine
      ? {
          zoomBy: (f) => calls.push(`zoomBy ${f}`),
          fitAll: () => calls.push('fitAll'),
          fitSelection: () => calls.push('fitSelection'),
        }
      : null,
    activeElement: active,
    dispatchKey: (key) => keys.push(key),
  };
  return { value, calls, keys };
}

describe('runEditorAction (webview)', () => {
  it('runs view actions through the public API', () => {
    const d = deps();
    for (const action of ['zoomIn', 'zoomOut', 'fitAll', 'fitSelection'] as const) {
      expect(runEditorAction(action, d.value)).toBe(true);
    }
    expect(d.calls).toEqual(['zoomBy 1.25', 'zoomBy 0.8', 'fitAll', 'fitSelection']);
    expect(d.keys).toEqual([]);
  });

  it('sends the bridge key for actions without a public API', () => {
    const d = deps({ tagName: 'DIV' });
    for (const action of ['delete', 'selectAll', 'contextMenu', 'connect'] as const) {
      expect(runEditorAction(action, d.value)).toBe(true);
    }
    expect(d.keys).toEqual([
      BRIDGE_KEYS.delete,
      BRIDGE_KEYS.selectAll,
      BRIDGE_KEYS.contextMenu,
      BRIDGE_KEYS.connect,
    ]);
  });

  it('does nothing while a text field has focus (the key belongs to the field) or without an engine', () => {
    for (const active of [
      { tagName: 'input' },
      { tagName: 'TEXTAREA' },
      { tagName: 'SELECT' },
      { tagName: 'DIV', isContentEditable: true },
    ]) {
      const d = deps(active);
      expect(runEditorAction('delete', d.value)).toBe(false);
      expect(runEditorAction('fitAll', d.value)).toBe(false);
      expect([...d.calls, ...d.keys]).toEqual([]);
    }
    const none = deps(null, false);
    expect(runEditorAction('fitAll', none.value)).toBe(false);
    expect(runEditorAction('delete', none.value)).toBe(false);
    expect(none.keys).toEqual([]);
  });
});

describe('isSelectAllKey (browser select-all default)', () => {
  const ev = (
    key: string,
    mods: Partial<Record<'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey', boolean>>,
  ) => ({
    key,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    ...mods,
  });
  it('is Mod+A only', () => {
    expect(isSelectAllKey(ev('a', { metaKey: true }), true)).toBe(true);
    expect(isSelectAllKey(ev('A', { ctrlKey: true }), false)).toBe(true);
    expect(isSelectAllKey(ev('a', { ctrlKey: true }), true)).toBe(false);
    expect(isSelectAllKey(ev('a', { ctrlKey: true, shiftKey: true }), false)).toBe(false);
    expect(isSelectAllKey(ev('z', { ctrlKey: true }), false)).toBe(false);
  });
});

describe('ActionRouter (extension host)', () => {
  it('posts one action message to the active panel only', () => {
    const router = new ActionRouter();
    const posted: [string, HostMessage][] = [];
    const panel = (id: string, active: boolean) => ({
      active,
      post: (m: HostMessage) => posted.push([id, m]),
    });
    const a = panel('a', false);
    router.add('a', a);
    router.add('b', panel('b', true));
    expect(router.run('fitAll')).toBe(true);
    expect(posted).toEqual([['b', { type: 'action', action: 'fitAll' }]]);
    router.remove('b');
    expect(router.run('delete')).toBe(false);
    a.active = true;
    expect(router.run('delete')).toBe(true);
    expect(posted.at(-1)).toEqual(['a', { type: 'action', action: 'delete' }]);
  });
});

describe('action message shape', () => {
  it('accepts every editor action and rejects anything else', () => {
    for (const action of EDITOR_ACTIONS) {
      expect(parseHostMessage({ type: 'action', action, extra: 1 })).toEqual({
        type: 'action',
        action,
      });
    }
    expect(parseHostMessage({ type: 'action', action: 'undo' })).toBeNull();
    expect(parseHostMessage({ type: 'action' })).toBeNull();
  });
});
