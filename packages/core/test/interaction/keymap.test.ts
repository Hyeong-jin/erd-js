import { describe, expect, it } from 'vitest';
import {
  DEFAULT_KEYMAP,
  KEY_ACTIONS,
  compileKeymap,
  matchAction,
  parseKey,
  type KeyInput,
} from '../../src/interaction/shortcuts.js';
import { createErd } from '../../src/editor/create-erd.js';
import { createFakeDomHost } from '../support/fake-dom-host.js';
import { keyboardSchema } from '../support/keyboard-schema.js';
import { setupInteraction } from '../support/rel-m2.js';
import { rel015Schema } from '../support/rel-m3.js';

// 키 지도: 동작 → 키 문자열 목록. 기본 지도(DEFAULT_KEYMAP)가 이전 하드코딩 단축키와 같고, 호스트가 동작마다 덮어쓰거나 끌 수 있다.

const k = (key: string, extra: Partial<KeyInput> = {}): KeyInput => ({ key, ...extra });
const defaults = (mac: boolean) => compileKeymap(undefined, mac);

describe('키 문자열 읽기', () => {
  it('Mod는 macOS에서 Cmd(meta), 그 밖에서 Ctrl이다', () => {
    expect(parseKey('Mod+Z', true)).toEqual({ key: 'z', mods: 4 });
    expect(parseKey('Mod+Z', false)).toEqual({ key: 'z', mods: 2 });
    expect(parseKey('Shift+Mod+Z', true)).toEqual({ key: 'z', mods: 5 });
  });

  it('수식 키 이름은 대소문자를 가리지 않고 별칭(Cmd·Meta, Ctrl·Control, Alt·Option)을 받는다', () => {
    expect(parseKey('ctrl+y', true)).toEqual({ key: 'y', mods: 2 });
    expect(parseKey('Cmd+Alt+K', false)).toEqual({ key: 'k', mods: 12 });
    expect(parseKey('Control+Option+Meta+Shift+x', false)).toEqual({ key: 'x', mods: 15 });
  });

  it('이름 있는 키와 기능 키, + 키 자체를 읽는다', () => {
    expect(parseKey('delete', false)).toEqual({ key: 'Delete', mods: 0 });
    expect(parseKey('Shift+F10', false)).toEqual({ key: 'F10', mods: 1 });
    expect(parseKey('Shift+ArrowLeft', false)).toEqual({ key: 'ArrowLeft', mods: 1 });
    expect(parseKey('Mod++', false)).toEqual({ key: '+', mods: 2 });
    expect(parseKey('Mod+=', false)).toEqual({ key: '=', mods: 2 });
    expect(parseKey('Mod+-', false)).toEqual({ key: '-', mods: 2 });
  });

  it('읽을 수 없는 문자열은 null', () => {
    for (const bad of ['', 'Mod+', 'Hyper+Z', 'Mod+Foo', 'Space', ' ', 'Mod+ ', 'F25', 'Shift']) {
      expect(parseKey(bad, false), bad).toBeNull();
    }
  });
});

describe('기본 키 지도', () => {
  it('모든 동작에 항목이 있고, 확대·축소는 기본 키가 없다(브라우저·VS Code 확대와 겹침)', () => {
    expect(Object.keys(DEFAULT_KEYMAP).sort()).toEqual([...KEY_ACTIONS].sort());
    expect(DEFAULT_KEYMAP.zoomIn).toEqual([]);
    expect(DEFAULT_KEYMAP.zoomOut).toEqual([]);
  });

  it('이전 단축키를 그대로 낸다', () => {
    const mac = defaults(true);
    const pc = defaults(false);
    expect(matchAction(k('z', { meta: true }), mac)).toBe('undo');
    expect(matchAction(k('Z', { ctrl: true, shift: true }), pc)).toBe('redo');
    expect(matchAction(k('y', { ctrl: true }), mac)).toBe('redo');
    expect(matchAction(k('a', { ctrl: true }), pc)).toBe('selectAll');
    expect(matchAction(k('Backspace', { shift: true }), pc)).toBe('delete');
    expect(matchAction(k('ArrowUp', { shift: true }), pc)).toBe('moveUpFar');
    expect(matchAction(k('Tab', { shift: true }), pc)).toBe('focusPrevious');
    expect(matchAction(k('F10', { shift: true }), pc)).toBe('contextMenu');
    expect(matchAction(k('ContextMenu'), pc)).toBe('contextMenu');
    // 수식 키는 정확히 맞아야 한다
    expect(matchAction(k('z', { ctrl: true }), mac)).toBeNull();
    expect(matchAction(k('Enter', { shift: true }), pc)).toBeNull();
    expect(matchAction(k('ArrowRight', { alt: true }), pc)).toBeNull();
  });

  it('글자·숫자는 입력기·Shift가 바꾼 key 대신 물리 키 code로도 맞춘다', () => {
    const pc = defaults(false);
    expect(matchAction(k('ㄱ', { code: 'KeyR' }), pc)).toBe('connect');
    expect(matchAction(k('Process', { code: 'KeyR' }), pc)).toBe('connect');
    expect(matchAction(k('!', { shift: true, code: 'Digit1' }), pc)).toBe('fitAll');
    expect(matchAction(k('@', { shift: true, code: 'Digit2' }), pc)).toBe('fitSelection');
    // 라틴 글자가 나오면 key로만 본다(다른 배열의 자판에서 다른 글자를 낸 물리 키 R)
    expect(matchAction(k('p', { code: 'KeyR' }), pc)).toBeNull();
  });
});

describe('SPEC-LAYOUT-001 AC-LAY-032 (3) 배치 단축키 셋', () => {
  /** 키 문자열을 플랫폼마다 읽은 꼴로(Mod는 플랫폼 수식 키). 같은 꼴이면 같은 키다 */
  const norm = (text: string, mac: boolean) => JSON.stringify(parseKey(text, mac));

  it('기본 키: 전체 자동 배치 Shift+L, 선택 자동 배치 Shift+Alt+L, 겹침 풀기 Shift+O', () => {
    expect(DEFAULT_KEYMAP.layoutAll).toEqual(['Shift+L']);
    expect(DEFAULT_KEYMAP.layoutSelection).toEqual(['Shift+Alt+L']);
    expect(DEFAULT_KEYMAP.fixOverlaps).toEqual(['Shift+O']);
  });

  it('기본 키 지도의 다른 모든 키, VS Code 확장 keybindings, plan.md §I VS Code 기본 키와 겹치지 않는다', async () => {
    const { readFileSync } = await import('node:fs');
    const pkg = JSON.parse(
      readFileSync(
        new URL('../../../../apps/vscode-extension/package.json', import.meta.url),
        'utf8',
      ),
    ) as { contributes: { keybindings: { key: string; mac?: string }[] } };
    const vscodeDefaults = [
      'Shift+Alt+F',
      'Shift+Alt+O',
      'Shift+Alt+A',
      'Shift+Alt+ArrowUp',
      'Shift+Alt+ArrowDown',
      'Shift+Alt+I',
      'Ctrl+Shift+L',
    ];
    const ours = ['layoutAll', 'layoutSelection', 'fixOverlaps'] as const;
    for (const mac of [false, true]) {
      const others = KEY_ACTIONS.filter((a) => !(ours as readonly string[]).includes(a)).flatMap(
        (a) => DEFAULT_KEYMAP[a].map((t) => norm(t, mac)),
      );
      const extension = pkg.contributes.keybindings.map((b) =>
        norm(
          (mac && b.mac ? b.mac : b.key)
            .split('+')
            .map((p) => (p.length === 1 ? p.toUpperCase() : p))
            .join('+'),
          mac,
        ),
      );
      const vscode = vscodeDefaults.map((t) => norm(t, mac));
      const mine = ours.flatMap((a) => DEFAULT_KEYMAP[a].map((t) => norm(t, mac)));
      expect(new Set(mine).size).toBe(3);
      for (const key of mine) {
        expect(others, `${key} 기본 지도`).not.toContain(key);
        expect(extension, `${key} 확장`).not.toContain(key);
        expect(vscode, `${key} VS Code`).not.toContain(key);
      }
    }
  });

  it('글자 key로 먼저 맞추고, 한글 입력 상태(key가 한글, code KeyL·KeyO)에서도 같은 동작이다', () => {
    for (const mac of [false, true]) {
      const map = defaults(mac);
      expect(matchAction(k('L', { shift: true }), map)).toBe('layoutAll');
      expect(matchAction(k('ㅣ', { shift: true, code: 'KeyL' }), map)).toBe('layoutAll');
      expect(matchAction(k('L', { shift: true, alt: true }), map)).toBe('layoutSelection');
      // macOS Option이 바꾼 글자(Ò)·한글도 물리 키로 맞춘다
      expect(matchAction(k('Ò', { shift: true, alt: true, code: 'KeyL' }), map)).toBe(
        'layoutSelection',
      );
      expect(matchAction(k('ㅣ', { shift: true, alt: true, code: 'KeyL' }), map)).toBe(
        'layoutSelection',
      );
      expect(matchAction(k('O', { shift: true }), map)).toBe('fixOverlaps');
      expect(matchAction(k('ㅐ', { shift: true, code: 'KeyO' }), map)).toBe('fixOverlaps');
      expect(matchAction(k('ㅒ', { shift: true, code: 'KeyO' }), map)).toBe('fixOverlaps');
      // 수식 키 없는 L은 여전히 선 도구, 다른 배열 자판의 라틴 글자는 key로만 본다
      expect(matchAction(k('l'), map)).toBe('toolLine');
      expect(matchAction(k('P', { shift: true, code: 'KeyO' }), map)).toBeNull();
    }
  });
});

describe('SPEC-LAYOUT-001 AC-LAY-032 (3) 배치 단축키 실행', () => {
  function mountWith(readOnly: boolean) {
    const host = createFakeDomHost();
    const editor = createErd(host.container, { schema: keyboardSchema(), readOnly });
    host.flush();
    const calls: unknown[] = [];
    const real = editor.relayout.bind(editor);
    editor.relayout = (target) => {
      calls.push(target);
      real(target);
    };
    const press = (key: string, extra: Record<string, unknown> = {}, target: unknown = {}) =>
      host.containerEvents.send('keydown', { key, shiftKey: true, ...extra, target }).prevented;
    return { host, editor, calls, press };
  }

  it('캔버스에 초점이 있으면 세 키가 세 명령을 부른다(한글 입력 상태 포함)', () => {
    const m = mountWith(false);
    expect(m.press('L')).toBe(true);
    expect(m.press('L', { altKey: true })).toBe(true);
    expect(m.press('O')).toBe(true);
    m.press('ㅣ', { code: 'KeyL' });
    m.press('ㅣ', { code: 'KeyL', altKey: true });
    m.press('ㅐ', { code: 'KeyO' });
    expect(m.calls).toEqual(['all', 'selection', 'overlaps', 'all', 'selection', 'overlaps']);
  });

  it('글 입력 중(입력칸·편집 가능 요소)이면 부르지 않는다', () => {
    const m = mountWith(false);
    m.press('L', {}, { tagName: 'INPUT' });
    m.press('O', {}, { tagName: 'TEXTAREA' });
    m.press('L', { altKey: true }, { isContentEditable: true });
    expect(m.calls).toEqual([]);
  });

  it('읽기 전용 편집기는 세 키를 무시하고 기본 동작도 막지 않는다', () => {
    const m = mountWith(true);
    expect(m.press('L')).toBe(false);
    expect(m.press('L', { altKey: true })).toBe(false);
    expect(m.press('O')).toBe(false);
    expect(m.calls).toEqual([]);
  });
});

describe('덮어쓰기와 끄기', () => {
  it('동작의 키를 바꾸면 새 키만 그 동작이고 옛 키는 더 이상 아니다', () => {
    const map = compileKeymap({ delete: ['Mod+D'] }, false);
    expect(matchAction(k('d', { ctrl: true }), map)).toBe('delete');
    expect(matchAction(k('Delete'), map)).toBeNull();
    expect(matchAction(k('z', { ctrl: true }), map)).toBe('undo');
  });

  it('null이나 빈 배열은 그 동작을 끈다', () => {
    const map = compileKeymap({ selectAll: null, fitAll: [] }, true);
    expect(matchAction(k('a', { meta: true }), map)).toBeNull();
    expect(matchAction(k('!', { shift: true, code: 'Digit1' }), map)).toBeNull();
  });

  it('덮어쓴 동작이 같은 키의 기본 동작보다 먼저다', () => {
    const map = compileKeymap({ zoomIn: ['Shift+1'] }, false);
    expect(matchAction(k('!', { shift: true, code: 'Digit1' }), map)).toBe('zoomIn');
  });

  it('모르는 동작, 배열이 아닌 값, 읽을 수 없는 키는 분명한 오류로 거부한다', () => {
    expect(() => compileKeymap({ jump: ['J'] } as never, false)).toThrow(
      /keymap: unknown action "jump"/,
    );
    expect(() => compileKeymap({ undo: 'Mod+Z' } as never, false)).toThrow(
      /keymap\.undo: expected an array of key strings or null/,
    );
    expect(() => compileKeymap({ undo: ['Mod+Foo'] }, false)).toThrow(
      /keymap\.undo: invalid key "Mod\+Foo"/,
    );
    expect(() => compileKeymap([] as never, false)).toThrow(/keymap: expected an object/);
  });
});

describe('상호작용 연결의 keymap 옵션', () => {
  it('덮어쓴 키로 동작하고 끈 동작의 키는 처리하지 않는다(기본 동작을 막지 않게 false)', () => {
    const m = setupInteraction(rel015Schema(), {
      keymap: { contextMenu: ['Mod+M'], connect: null },
    });
    m.ui.setFocus('p1');
    expect(m.ui.keyDown({ key: 'F10', shift: true })).toBe(false);
    expect(m.ui.keyDown({ key: 'm', ctrl: true })).toBe(true);
    expect(m.menus).toHaveLength(1);
    expect(m.ui.keyDown({ key: 'r', code: 'KeyR' })).toBe(false);
    expect(m.connectRequests).toEqual([]);
  });

  it('잘못된 keymap 옵션은 연결을 만들 때 오류다', () => {
    expect(() => setupInteraction(rel015Schema(), { keymap: { undo: ['Hyper+Z'] } })).toThrow(
      /invalid key "Hyper\+Z"/,
    );
  });

  it('보기 동작(확대·축소·맞춤)은 호스트 viewAction으로 넘긴다', () => {
    const m = setupInteraction(rel015Schema(), { keymap: { zoomIn: ['Mod+='] } });
    expect(m.ui.keyDown({ key: '=', ctrl: true })).toBe(true);
    expect(m.ui.keyDown({ key: '!', shift: true, code: 'Digit1' })).toBe(true);
    expect(m.viewActions).toEqual(['zoomIn', 'fitAll']);
  });
});

describe('createErd keymap 옵션', () => {
  it('잘못된 keymap이면 캔버스를 붙이기 전에 TypeError를 던진다', () => {
    const host = createFakeDomHost();
    expect(() =>
      createErd(host.container, { fonts: { webFonts: [] }, keymap: { fly: ['F'] } as never }),
    ).toThrow(TypeError);
    expect(host.children).toEqual([]);
  });

  it('보기 단축키는 공개 API로 화면을 바꾸고, 끈 동작의 키는 막지 않는다', () => {
    const host = createFakeDomHost();
    const editor = createErd(host.container, {
      schema: keyboardSchema(),
      fonts: { webFonts: [] },
      keymap: { zoomIn: ['Mod+='], selectAll: null },
    });
    editor.setViewport({ x: 0, y: 0, zoom: 1 });
    const key = (e: Record<string, unknown>) => host.containerEvents.send('keydown', e).prevented;
    expect(key({ key: '=', ctrlKey: true })).toBe(true);
    expect(editor.getViewport().zoom).toBeCloseTo(1.25);
    expect(key({ key: 'a', ctrlKey: true })).toBe(false);
    expect(editor.getSelection()).toEqual([]);
    editor.release();
  });
});
