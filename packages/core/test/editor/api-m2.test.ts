import { describe, expect, it } from 'vitest';
import { CLIPBOARD_JSON_MIME, createClipboardFragment } from '../../src/clipboard/index.js';
import {
  DEFAULT_MARQUEE_MODE,
  createErd,
  type EditorInternals,
  type InternalCreateErdOptions,
} from '../../src/editor/create-erd.js';
import type { FocusValue } from '../../src/editor/types.js';
import type { Schema } from '../../src/model/types.js';
import { createFakeDomHost, fakeClipboard } from '../support/fake-dom-host.js';
import { connectSchema, keyboardSchema } from '../support/keyboard-schema.js';
import { selectionSchema } from '../support/selection-schema.js';

// T-047 에디터 객체의 M2 몫 공개 API(design.md §8.1: execute·undo·redo, 화면 항목, 초점 항목, getSelection, focuschange)와
// T-041·T-044·T-045·T-046 DOM 연결(거부 이유 문구 요소, 초점·키, copy·paste 이벤트, 읽기 전용).

function mount(
  schema: Schema = keyboardSchema(),
  hostOptions: Parameters<typeof createFakeDomHost>[0] = {},
  extra: Partial<InternalCreateErdOptions> = {},
) {
  const host = createFakeDomHost(hostOptions);
  let internals: EditorInternals | undefined;
  const editor = createErd(host.container, {
    schema,
    fonts: { webFonts: [] },
    glyphBudgetMs: Number.POSITIVE_INFINITY,
    onInternals: (value) => {
      internals = value;
    },
    ...extra,
  } as InternalCreateErdOptions);
  host.flush();
  const key = (k: string, mods: Record<string, unknown> = {}) =>
    host.containerEvents.send('keydown', { key: k, ...mods });
  const keyUp = (k: string) => host.containerEvents.send('keyup', { key: k });
  return { host, editor, internals: internals as EditorInternals, key, keyUp };
}

describe('영역 선택 기본 방식 (사용자 결정 2026-11-09)', () => {
  it('기본값은 겹치면 선택(intersect): 테이블 일부만 덮어도 선택된다', () => {
    expect(DEFAULT_MARQUEE_MODE).toBe('intersect');
    const { host, editor, internals } = mount(selectionSchema());
    editor.setViewport({ x: -100, y: -100, zoom: 1 });
    const t1 = internals.renderData.tables.rect(internals.renderData.tables.indexOf('t1'));
    // 빈 곳(t1 왼쪽 위 바깥)에서 t1 가운데까지: t1을 절반만 덮는다. 화면 = 월드 + 100, 캔버스 왼쪽 위 = (10, 20)
    const at = (x: number, y: number) => ({ clientX: x + 100 + 10, clientY: y + 100 + 20 });
    const send = (type: string, p: { clientX: number; clientY: number }) =>
      host
        .canvas()
        .send(type, { pointerId: 1, pointerType: 'mouse', button: 0, shiftKey: false, ...p });
    send('pointerdown', at(t1.x - 30, t1.y - 30));
    send('pointermove', at(t1.x + t1.w / 2, t1.y + t1.h / 2));
    send('pointerup', at(t1.x + t1.w / 2, t1.y + t1.h / 2));
    expect(editor.getSelection()).toEqual(['t1']);
  });
});

describe('T-047 명령 공개 API', () => {
  it('execute는 SPEC-CORE-001 명령을 실행하고 결과를 돌려준다. undo·redo는 했는지 돌려준다', () => {
    const { editor, internals } = mount();
    expect(editor.undo()).toBe(false);
    const result = editor.execute({
      type: 'updateTable',
      tableId: 'T1',
      set: { logicalName: '주문서' },
    });
    expect(result.ok).toBe(true);
    expect(internals.store.getSchema().tables[0]?.logicalName).toBe('주문서');
    expect(editor.undo()).toBe(true);
    expect(internals.store.getSchema().tables[0]?.logicalName).toBe('주문');
    expect(editor.redo()).toBe(true);
    expect(editor.redo()).toBe(false);
  });

  it('AC-ENG-014 (4): 거부된 명령은 이유를 결과로 돌려주고 캔버스에 문구를 띄우지 않는다. 모델·실행 취소 기록 그대로', () => {
    const { host, editor, internals } = mount(connectSchema());
    const before = JSON.stringify(internals.store.getSchema());
    const result = editor.execute({
      type: 'addRelationship',
      relationship: {
        parentTableId: 'B',
        childTableId: 'A',
        identifying: true,
        parentCardinality: 'one',
        childCardinality: 'zeroOrMany',
      },
    });
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected rejection');
    expect(result.reason.message.length).toBeGreaterThan(0);
    expect(host.elements()).toEqual([]);
    expect(JSON.stringify(internals.store.getSchema())).toBe(before);
    expect(internals.store.canUndo()).toBe(false);
  });

  it('읽기 전용에서도 호스트의 공개 API 명령은 실행된다(사용자 입력만 막는다)', () => {
    const { editor } = mount(keyboardSchema(), {}, { readOnly: true });
    expect(editor.execute({ type: 'removeTable', tableId: 'T3' }).ok).toBe(true);
    expect(editor.undo()).toBe(true);
  });
});

describe('clearSelection (2026-11-21)', () => {
  it('선택을 모두 해제하고 selectionchange를 한 번 낸다. 이미 비었으면 알림이 없다. 키보드 초점과 화면은 그대로', () => {
    const { editor, key } = mount();
    key('Tab');
    expect(editor.getSelection()).toEqual(['T1']);
    const focus = editor.getFocus();
    const viewport = editor.getViewport();
    const seen: (readonly string[])[] = [];
    editor.on('selectionchange', (ids) => seen.push(ids));
    editor.clearSelection();
    expect(editor.getSelection()).toEqual([]);
    expect(seen).toEqual([[]]);
    editor.clearSelection();
    expect(seen).toHaveLength(1);
    expect(editor.getFocus()).toEqual(focus);
    expect(editor.getViewport()).toEqual(viewport);
  });
});

describe('T-044·T-047 키보드 초점 공개 API와 focuschange', () => {
  it('처음에는 초점이 없고, Tab으로 옮기면 focuschange가 한 번 나온다. 알림을 끊을 수 있다', () => {
    const { editor, key } = mount();
    const seen: (FocusValue | null)[] = [];
    const off = editor.on('focuschange', (f) => seen.push(f));
    expect(editor.getFocus()).toBeNull();
    expect(key('Tab').prevented).toBe(true);
    expect(editor.getFocus()).toEqual({ kind: 'table', id: 'T1', level: 'table', tableId: null });
    expect(editor.getSelection()).toEqual(['T1']);
    expect(seen).toEqual([{ kind: 'table', id: 'T1', level: 'table', tableId: null }]);
    off();
    key('Tab');
    expect(seen).toHaveLength(1);
  });

  it('마지막 테이블에서 Tab은 기본 동작을 막지 않는다(초점이 컨테이너 밖으로)', () => {
    const { editor, key } = mount();
    editor.setFocus('T3');
    expect(key('Tab').prevented).toBe(false);
    expect(editor.getSelection()).toEqual([]);
  });

  it('setFocus는 선택을 바꾸지 않고, getFocus 값을 되살린다. 맞지 않는 대상은 무시한다', () => {
    const { editor, key } = mount();
    key('Tab');
    key('Enter');
    key('Tab');
    const v = editor.getFocus();
    expect(v).toEqual({ kind: 'column', id: 'c2', level: 'inner', tableId: 'T1' });
    const seen: (FocusValue | null)[] = [];
    editor.on('focuschange', (f) => seen.push(f));
    editor.setFocus('T3');
    expect(editor.getFocus()).toEqual({ kind: 'table', id: 'T3', level: 'table', tableId: null });
    expect(editor.getSelection()).toEqual(['c2']);
    editor.setFocus(v as FocusValue);
    expect(editor.getFocus()).toEqual(v);
    editor.setFocus('nothing');
    expect(seen).toHaveLength(2);
    key('Tab');
    expect(editor.getFocus()?.id).toBe('c3');
  });

  it('getFocus는 사본을 돌려준다(고쳐도 엔진 초점은 그대로)', () => {
    const { editor } = mount();
    editor.setFocus('T2');
    const copy = editor.getFocus() as { id: string };
    copy.id = 'changed';
    expect(editor.getFocus()?.id).toBe('T2');
  });

  it('F6·Shift+F6: 처리하지 않고 기본 동작도 막지 않으며 전파도 멈추지 않는다. 초점·선택·알림 그대로', () => {
    const { editor, key } = mount();
    key('Tab');
    const seen: unknown[] = [];
    editor.on('focuschange', (f) => seen.push(f));
    for (const shiftKey of [false, true]) {
      expect(key('F6', { shiftKey })).toEqual({ prevented: false, stopped: false });
    }
    expect(editor.getFocus()?.id).toBe('T1');
    expect(editor.getSelection()).toEqual(['T1']);
    expect(seen).toEqual([]);
  });

  it('컨테이너가 DOM 초점을 얻어도 초점 링을 그리지 않는다(SPEC-UI-003 개정 E8). 엔진 초점 값은 그대로', () => {
    const { host, editor, internals } = mount();
    editor.setFocus('T1');
    host.containerEvents.send('focus');
    expect(internals.interaction.overlay(1)).toEqual([]);
    host.containerEvents.send('blur');
    expect(internals.interaction.overlay(1)).toEqual([]);
    expect(editor.getFocus()?.id).toBe('T1');
  });

  it('macOS(navigator.platform)에서는 Cmd, 그 밖에서는 Ctrl이 Mod다', () => {
    for (const [platform, mod] of [
      ['MacIntel', 'metaKey'],
      ['Win32', 'ctrlKey'],
    ] as const) {
      const { editor, key } = mount(keyboardSchema(), { platform });
      editor.execute({ type: 'removeTable', tableId: 'T3' });
      expect(key('z', { [mod]: true }).prevented).toBe(true);
      expect(editor.getSelection()).toEqual([]);
      expect(editor.redo()).toBe(true);
    }
  });

  it('방향키를 누른 채 컨테이너가 초점을 잃으면 그때까지 옮긴 것을 확정한다', () => {
    const { host, editor, internals, key } = mount();
    key('Tab');
    key('ArrowDown', { shiftKey: true });
    host.containerEvents.send('blur');
    expect(internals.store.getSchema().tables[0]?.position).toEqual({ x: 0, y: 10 });
    expect(editor.undo()).toBe(true);
  });
});

describe('T-045 시스템 클립보드 이벤트', () => {
  it('copy: 선택이 있으면 text/plain(erd 텍스트)과 JSON 봉투를 쓰고 기본 동작을 막는다. 없으면 막지 않는다', () => {
    const { host, editor, internals, key } = mount();
    const empty = fakeClipboard();
    expect(host.containerEvents.send('copy', { clipboardData: empty }).prevented).toBe(false);
    expect(empty.data.size).toBe(0);
    key('Tab');
    const clip = fakeClipboard();
    expect(host.containerEvents.send('copy', { clipboardData: clip }).prevented).toBe(true);
    const expected = createClipboardFragment(internals.store.getSchema(), ['T1']);
    expect(clip.getData('text/plain')).toBe(expected.text);
    expect(clip.getData(CLIPBOARD_JSON_MIME)).toBe(expected.json);
    void editor;
  });

  it('paste: 클립보드 내용을 붙인다(JSON 봉투 우선). 입력칸 안의 copy·paste는 처리하지 않는다', () => {
    const { host, internals } = mount();
    const fragment = createClipboardFragment(keyboardSchema(), ['T3']);
    const clip = fakeClipboard({
      'text/plain': fragment.text,
      [CLIPBOARD_JSON_MIME]: fragment.json,
    });
    expect(
      host.containerEvents.send('paste', { clipboardData: clip, target: { tagName: 'INPUT' } })
        .prevented,
    ).toBe(false);
    expect(internals.store.getSchema().tables).toHaveLength(3);
    expect(host.containerEvents.send('paste', { clipboardData: clip }).prevented).toBe(true);
    expect(internals.store.getSchema().tables).toHaveLength(4);
    expect(
      host.containerEvents.send('copy', { clipboardData: clip, target: { tagName: 'TEXTAREA' } })
        .prevented,
    ).toBe(false);
  });

  it('읽을 수 없는 붙여넣기: 거부 이유 문구 요소를 캔버스 가운데에 띄우고 3초 뒤 닫는다. 모델 그대로', () => {
    const { host, internals } = mount();
    const before = JSON.stringify(internals.store.getSchema());
    host.containerEvents.send('paste', {
      clipboardData: fakeClipboard({ 'text/plain': '%%% }}}' }),
    });
    expect(JSON.stringify(internals.store.getSchema())).toBe(before);
    const [bubble] = host.elements();
    expect(bubble?.textContent.length).toBeGreaterThan(0);
    expect(bubble?.getAttribute('role')).toBe('status');
    expect(bubble?.getAttribute('data-erd-rejection')).toBe('');
    // 가운데 기준: 캔버스 (320, 200) − 문구 반(110, 14) + 캔버스 왼쪽 위(10, 20)
    expect(bubble?.style.left).toBe('220px');
    expect(bubble?.style.top).toBe('206px');
    expect(bubble?.style.boxShadow ?? '').toBe('');
    host.advance(2999);
    expect(host.elements()).toHaveLength(1);
    host.advance(1);
    expect(host.elements()).toEqual([]);
  });

  it('다음 입력(키·포인터·휠)이 오면 문구를 닫는다', () => {
    const { host, key } = mount();
    const bad = () =>
      host.containerEvents.send('paste', { clipboardData: fakeClipboard({ 'text/plain': '%%%' }) });
    bad();
    key('Shift');
    expect(host.elements()).toEqual([]);
    bad();
    host.canvas().send('pointerdown', {
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      shiftKey: false,
      clientX: 15,
      clientY: 25,
    });
    expect(host.elements()).toEqual([]);
    bad();
    host
      .canvas()
      .send('wheel', { clientX: 15, clientY: 25, deltaY: 1, deltaMode: 0, ctrlKey: false });
    expect(host.elements()).toEqual([]);
    // 새 거부는 앞 문구를 바꿔 하나만 남긴다
    bad();
    bad();
    expect(host.elements()).toHaveLength(1);
  });

  it('포인터가 캔버스 안이면 포인터 옆, 캔버스를 떠나면(pointerleave) 기준이 바뀐다', () => {
    const { host } = mount();
    host.canvas().send('pointermove', {
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      shiftKey: false,
      clientX: 110,
      clientY: 120,
    });
    host.containerEvents.send('paste', { clipboardData: fakeClipboard({ 'text/plain': '%%%' }) });
    // 포인터 캔버스 (100, 100) + 간격 8 + 캔버스 왼쪽 위(10, 20)
    expect(host.elements()[0]?.style.left).toBe('118px');
    expect(host.elements()[0]?.style.top).toBe('128px');
    host.canvas().send('pointerleave');
    host.containerEvents.send('paste', { clipboardData: fakeClipboard({ 'text/plain': '%%%' }) });
    expect(host.elements()[0]?.style.left).toBe('220px');
  });
});

describe('T-046 읽기 전용 (DOM 경로)', () => {
  it('삭제 키·붙여넣기는 모델을 바꾸지 않고, Tab 초점 이동과 복사는 동작한다', () => {
    const { host, editor, internals, key } = mount(keyboardSchema(), {}, { readOnly: true });
    let changes = 0;
    internals.store.subscribe(() => changes++);
    key('Tab');
    expect(editor.getFocus()?.id).toBe('T1');
    key('Delete');
    const fragment = createClipboardFragment(keyboardSchema(), ['T3']);
    host.containerEvents.send('paste', {
      clipboardData: fakeClipboard({ 'text/plain': fragment.text }),
    });
    const clip = fakeClipboard();
    host.containerEvents.send('copy', { clipboardData: clip });
    expect(clip.getData('text/plain').length).toBeGreaterThan(0);
    expect(changes).toBe(0);
    expect(host.elements()).toEqual([]);
  });
});

describe('WebGL2를 쓸 수 없을 때의 M2 공개 API', () => {
  it('명령·실행 취소는 headless로 동작하고, 초점은 없으며 알림 연결은 끊을 수 있다', () => {
    const { editor } = mount(keyboardSchema(), { webgl2: false });
    expect(editor.execute({ type: 'removeTable', tableId: 'T3' }).ok).toBe(true);
    expect(editor.undo()).toBe(true);
    expect(editor.redo()).toBe(true);
    expect(editor.getFocus()).toBeNull();
    editor.setFocus('T1');
    expect(editor.getFocus()).toBeNull();
    const off = editor.on('focuschange', () => undefined);
    expect(() => off()).not.toThrow();
  });
});
