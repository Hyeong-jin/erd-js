// SPEC-AREA-001 M1 AC-AREA-004 — 탭 바꾸기(활성 주제 영역)는 실행 취소 기록 밖이다(REQ-AREA-004, design.md §3.1).
// 실행 취소 단계는 `change` 알림 중 cause 'command'의 수(commandSteps)로만 잰다.
// 에디터 경로(setView·execute·undo·redo·load)와 저장소 경로(createStore의 execute·batch)를 함께 본다.
import { describe, expect, it } from 'vitest';
import {
  createErd,
  type EditorInternals,
  type InternalCreateErdOptions,
} from '../../src/editor/create-erd.js';
import type { Command, Store } from '../../src/model/commands/types.js';
import { createStore } from '../../src/model/store.js';
import type { Schema, ViewSettings } from '../../src/model/types.js';
import { createGLRecorder } from '../../src/render/instrumentation.js';
import { a0, A0_ERD, recordChanges } from '../support/area-schema.js';
import { createFakeDomHost } from '../support/fake-dom-host.js';

function mount(schema: Schema = a0()) {
  const host = createFakeDomHost();
  let internals: EditorInternals | undefined;
  const editor = createErd(host.container, {
    schema,
    fonts: { webFonts: [] },
    glyphBudgetMs: Number.POSITIVE_INFINITY,
    instrumentation: createGLRecorder(),
    onInternals: (value) => {
      internals = value;
    },
  } as InternalCreateErdOptions);
  host.flush();
  const store = (internals as EditorInternals).store;
  const changes = recordChanges((listener) => editor.on('change', listener));
  return { editor, store, changes };
}

/** Given: A0 에디터, 탭 없음, `execute(updateTable member logicalName '회원')` 뒤 */
function given() {
  const m = mount();
  const r = m.editor.execute({
    type: 'updateTable',
    tableId: 'member',
    set: { logicalName: '회원' },
  });
  expect(r.ok).toBe(true);
  m.changes.clear();
  return m;
}

const memberName = (store: Store): string | undefined =>
  store.getSchema().tables.find((t) => t.id === 'member')?.logicalName;

const viewOfStore = (store: Store): ViewSettings => store.getSchema().view as ViewSettings;

describe('AC-AREA-004 에디터 — (1)~(11) 차례대로', () => {
  it('탭 바꾸기는 기록 밖이고, 실행 취소·다시 실행은 탭을 바꾸지 않는다', () => {
    const { editor, store, changes } = given();

    // (1) setView a1
    expect(editor.setView({ subjectAreaId: 'a1' })).toEqual({ ok: true });
    expect(editor.getView().subjectAreaId, '(1) 탭').toBe('a1');
    expect(changes.commandSteps(), '(1) 단계').toBe(0);
    expect(store.canUndo(), '(1) canUndo').toBe(true);
    expect(store.canRedo(), '(1) canRedo').toBe(false);
    expect(changes.causes(), '(1) 알림').toEqual(['view']);

    // (2) 같은 호출을 다시: 알림 없음
    changes.clear();
    expect(editor.setView({ subjectAreaId: 'a1' })).toEqual({ ok: true });
    expect(changes.causes(), '(2) 알림').toEqual([]);

    // (3) undo: 논리명이 돌아가고 탭은 a1
    expect(editor.undo()).toBe(true);
    expect(memberName(store), '(3) 논리명').toBeUndefined();
    expect(editor.getView().subjectAreaId, '(3) 탭').toBe('a1');
    expect(store.canRedo(), '(3) canRedo').toBe(true);

    // (4) setView a2: 'view' 하나, 다시 실행 목록은 그대로
    changes.clear();
    editor.setView({ subjectAreaId: 'a2' });
    expect(changes.causes(), '(4) 알림').toEqual(['view']);
    expect(store.canRedo(), '(4) canRedo').toBe(true);

    // (5) redo: 논리명 '회원', 탭 a2
    expect(editor.redo()).toBe(true);
    expect(memberName(store), '(5) 논리명').toBe('회원');
    expect(editor.getView().subjectAreaId, '(5) 탭').toBe('a2');

    // (6) setView {a1, names physical} → 'command' 다음 'view', 단계 +1. undo → 이름 표시만 돌아가고 탭 a1
    changes.clear();
    editor.setView({ subjectAreaId: 'a1', names: 'physical' });
    expect(changes.causes(), '(6) 알림').toEqual(['command', 'view']);
    expect(changes.commandSteps(), '(6) 단계').toBe(1);
    editor.undo();
    expect(editor.getView().names, '(6) undo 이름 표시').toBe('logical');
    expect(editor.getView().subjectAreaId, '(6) undo 탭').toBe('a1');

    // (7) setView null: 탭 없음, 'view' 하나
    changes.clear();
    editor.setView({ subjectAreaId: null });
    expect(editor.getView().subjectAreaId, '(7) 탭').toBeNull();
    expect(changes.causes(), '(7) 알림').toEqual(['view']);

    // (8) setView a1 뒤 명령 setView(subjectAreaId 없는 보기 설정 전체) → 이름 both, 탭 없음. undo → 이름만 돌아가고 탭 없음
    editor.setView({ subjectAreaId: 'a1' });
    changes.clear();
    const set8 = editor.execute({
      type: 'setView',
      view: { names: 'both', notation: 'ie', visibleFields: [] },
    });
    expect(set8.ok, '(8) 결과').toBe(true);
    expect(editor.getView().names, '(8) 이름 표시').toBe('both');
    expect(editor.getView().subjectAreaId, '(8) 탭').toBeNull();
    expect(changes.causes(), '(8) 알림').toEqual(['command', 'view']);
    editor.undo();
    expect(editor.getView().names, '(8) undo 이름 표시').toBe('logical');
    expect(editor.getView().subjectAreaId, '(8) undo 탭').toBeNull();

    // (9) 없는 영역 'zz'로 명령 setView → NOT_FOUND, 모델·탭 그대로, 알림 없음
    const before9 = store.getSchema();
    changes.clear();
    const set9 = editor.execute({
      type: 'setView',
      view: { ...viewOfStore(store), subjectAreaId: 'zz' },
    });
    expect(set9.ok ? 'ok' : set9.reason.code, '(9) 결과').toBe('NOT_FOUND');
    expect(store.getSchema(), '(9) 모델').toBe(before9);
    expect(editor.getView().subjectAreaId, '(9) 탭').toBeNull();
    expect(changes.causes(), '(9) 알림').toEqual([]);

    // (10) setView a1 → removeSubjectArea a1 → 탭 없음. undo → a1이 돌아와도 탭 없음
    editor.setView({ subjectAreaId: 'a1' });
    expect(editor.execute({ type: 'removeSubjectArea', subjectAreaId: 'a1' }).ok).toBe(true);
    expect(editor.getView().subjectAreaId, '(10) 지운 뒤 탭').toBeNull();
    editor.undo();
    expect(
      store.getSchema().subjectAreas.map((a) => a.id),
      '(10) undo 영역',
    ).toContain('a1');
    expect(editor.getView().subjectAreaId, '(10) undo 탭').toBeNull();

    // (11) setView a2 → .erd의 @view 줄에 area=a2
    editor.setView({ subjectAreaId: 'a2' });
    const text = editor.serialize('erd');
    const viewLine = (typeof text === 'string' ? text : '')
      .split('\n')
      .find((line) => line.startsWith('@view '));
    expect(viewLine, '(11) @view 줄').toContain('area=a2');
  });
});

describe('AC-AREA-004 에디터 — 따로 하는 칸', () => {
  it('(16) 영역 추가·탭 a3·undo → a3 없음·탭 없음(undo 다음 view). redo → a3 있음·탭 없음, view 없음', () => {
    const { editor, store, changes } = given();
    const add = editor.execute({
      type: 'addSubjectArea',
      subjectArea: { id: 'a3', name: '결제', tableIds: [] },
    });
    expect(add.ok).toBe(true);
    editor.setView({ subjectAreaId: 'a3' });
    changes.clear();
    editor.undo();
    expect(store.getSchema().subjectAreas.map((a) => a.id)).not.toContain('a3');
    expect(editor.getView().subjectAreaId).toBeNull();
    expect(changes.causes()).toEqual(['undo', 'view']);
    changes.clear();
    editor.redo();
    expect(store.getSchema().subjectAreas.map((a) => a.id)).toContain('a3');
    expect(editor.getView().subjectAreaId).toBeNull();
    expect(changes.causes()).toEqual(['redo']);
  });

  it('(17) 지금 보기 설정에 subjectAreaId만 a2로 바꾼 명령 setView → ok, 단계 0, view 하나, 탭 a2, canRedo 그대로', () => {
    const { editor, store, changes } = given();
    editor.setView({ subjectAreaId: 'a1' });
    const redoBefore = store.canRedo();
    changes.clear();
    const r = editor.execute({
      type: 'setView',
      view: { ...viewOfStore(store), subjectAreaId: 'a2' },
    });
    expect(r.ok).toBe(true);
    expect(changes.commandSteps()).toBe(0);
    expect(changes.causes()).toEqual(['view']);
    expect(editor.getView().subjectAreaId).toBe('a2');
    expect(store.canRedo()).toBe(redoBefore);
  });
});

describe('AC-AREA-004 에디터 — 다시 읽기(load, A9)', () => {
  const withArea2 = `${A0_ERD}@view names=logical notation=ie area=a2\n`;

  it('(12) 파일의 @view area=a2를 따른다', () => {
    const { editor } = mount();
    expect(editor.load({ format: 'erd', text: withArea2 }).ok).toBe(true);
    expect(editor.getView().subjectAreaId).toBe('a2');
  });

  it('(13) subjectAreaId a1을 주면 파일 대신 a1을 쓰고, 탭이 그대로면 view 알림이 없다', () => {
    const { editor, changes } = mount();
    editor.setView({ subjectAreaId: 'a1' });
    changes.clear();
    expect(editor.load({ format: 'erd', text: withArea2, subjectAreaId: 'a1' }).ok).toBe(true);
    expect(editor.getView().subjectAreaId).toBe('a1');
    expect(changes.causes()).not.toContain('view');
  });

  it('(14) 새 모델에 없는 영역이면 탭 없음', () => {
    const { editor } = mount();
    const text = withArea2
      .split('\n')
      .filter((line) => !line.startsWith('area a1 ') && !line.startsWith('@apos a1 '))
      .join('\n');
    expect(editor.load({ format: 'erd', text, subjectAreaId: 'a1' }).ok).toBe(true);
    expect(editor.getView().subjectAreaId).toBeNull();
  });

  it('(15) subjectAreaId null이면 파일의 area=a2를 버리고 탭 없음', () => {
    const { editor } = mount();
    expect(editor.load({ format: 'erd', text: withArea2, subjectAreaId: null }).ok).toBe(true);
    expect(editor.getView().subjectAreaId).toBeNull();
  });
});

// ── 저장소 경로(createStore 직접): execute·batch ───────────────────────────────

/** 보기 설정이 있는 A0 저장소(탭 없음)와 논리명 한 단계 */
function storeGiven() {
  const store = createStore({ ...a0(), view: { names: 'logical', notation: 'ie' } });
  const r = store.execute({ type: 'updateTable', tableId: 'member', set: { logicalName: '회원' } });
  expect(r.ok).toBe(true);
  const changes = recordChanges((listener) => store.subscribe(listener));
  return { store, changes };
}

/** 지금 보기 설정에서 탭만 바꾸는 명령 */
function tabCommand(store: Store, id: string | null): Command {
  const view = { ...viewOfStore(store) };
  delete view.subjectAreaId;
  return { type: 'setView', view: id === null ? view : { ...view, subjectAreaId: id } };
}

const tabOf = (store: Store): string | undefined => store.getSchema().view?.subjectAreaId;

describe('AC-AREA-004 저장소 경로', () => {
  it('탭만 바꾸는 명령은 기록 단계 없이 view 하나, 같은 탭이면 알림 없음', () => {
    const { store, changes } = storeGiven();
    const r = store.execute(tabCommand(store, 'a1'));
    expect(r.ok).toBe(true);
    expect(tabOf(store)).toBe('a1');
    expect(changes.causes()).toEqual(['view']);
    changes.clear();
    expect(store.execute(tabCommand(store, 'a1')).ok).toBe(true);
    expect(changes.causes()).toEqual([]);
    store.undo();
    expect(memberName(store)).toBeUndefined();
    expect(tabOf(store)).toBe('a1');
  });

  it('(8) 탭이 없는 보기 설정 명령 → command 다음 view, undo는 이름만 되돌리고 탭 없음', () => {
    const { store, changes } = storeGiven();
    store.execute(tabCommand(store, 'a1'));
    changes.clear();
    const r = store.execute({
      type: 'setView',
      view: { names: 'both', notation: 'ie', visibleFields: [] },
    });
    expect(r.ok).toBe(true);
    expect(changes.causes()).toEqual(['command', 'view']);
    expect(viewOfStore(store).names).toBe('both');
    expect(tabOf(store)).toBeUndefined();
    store.undo();
    expect(viewOfStore(store).names).toBe('logical');
    expect(tabOf(store)).toBeUndefined();
  });

  it('(9) 없는 영역이면 NOT_FOUND, 모델·탭 그대로, 알림 없음', () => {
    const { store, changes } = storeGiven();
    const before = store.getSchema();
    const r = store.execute(tabCommand(store, 'zz'));
    expect(r.ok ? 'ok' : r.reason.code).toBe('NOT_FOUND');
    expect(store.getSchema()).toBe(before);
    expect(changes.causes()).toEqual([]);
  });

  it('(10) 활성 영역을 지우면 탭 없음, undo로 영역이 돌아와도 탭 없음', () => {
    const { store } = storeGiven();
    store.execute(tabCommand(store, 'a1'));
    expect(store.execute({ type: 'removeSubjectArea', subjectAreaId: 'a1' }).ok).toBe(true);
    expect(tabOf(store)).toBeUndefined();
    store.undo();
    expect(store.getSchema().subjectAreas.map((a) => a.id)).toContain('a1');
    expect(tabOf(store)).toBeUndefined();
  });

  it('(16) 영역 추가 취소로 활성 영역이 없어지면 undo 다음 view, redo는 탭을 되살리지 않는다', () => {
    const { store, changes } = storeGiven();
    store.execute({
      type: 'addSubjectArea',
      subjectArea: { id: 'a3', name: '결제', tableIds: [] },
    });
    store.execute(tabCommand(store, 'a3'));
    changes.clear();
    store.undo();
    expect(tabOf(store)).toBeUndefined();
    expect(changes.causes()).toEqual(['undo', 'view']);
    changes.clear();
    store.redo();
    expect(store.getSchema().subjectAreas.map((a) => a.id)).toContain('a3');
    expect(tabOf(store)).toBeUndefined();
    expect(changes.causes()).toEqual(['redo']);
  });

  it('(17) 탭만 다른 명령: ok, 단계 0, view 하나, canRedo 그대로', () => {
    const { store, changes } = storeGiven();
    store.execute(tabCommand(store, 'a1'));
    store.undo();
    const redoBefore = store.canRedo();
    changes.clear();
    const r = store.execute(tabCommand(store, 'a2'));
    expect(r.ok).toBe(true);
    expect(changes.commandSteps()).toBe(0);
    expect(changes.causes()).toEqual(['view']);
    expect(tabOf(store)).toBe('a2');
    expect(store.canRedo()).toBe(redoBefore);
  });

  it('batch 안의 setView도 같은 규칙: 기록 몫은 한 단계, 탭은 기록 밖', () => {
    const { store, changes } = storeGiven();
    const view = { ...viewOfStore(store), subjectAreaId: 'a1' };
    const r = store.execute({
      type: 'batch',
      commands: [
        { type: 'setView', view },
        { type: 'updateTable', tableId: 'orders', set: { logicalName: '주문' } },
      ],
    });
    expect(r.ok).toBe(true);
    expect(changes.causes()).toEqual(['command', 'view']);
    expect(tabOf(store)).toBe('a1');
    store.undo();
    expect(store.getSchema().tables.find((t) => t.id === 'orders')?.logicalName).toBeUndefined();
    expect(tabOf(store)).toBe('a1');
  });
});
