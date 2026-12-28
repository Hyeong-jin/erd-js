import { describe, expect, it } from 'vitest';
import { createErd, type ErdEditor } from '../../src/editor/create-erd.js';
import { createStore } from '../../src/model/store.js';
import type { Command } from '../../src/model/commands/types.js';
import { createEditorPluginContext, createPluginGate } from '../../src/plugins/context.js';
import { findElement } from '../../src/plugins/snapshot.js';
import { createFakeDomHost } from '../support/fake-dom-host.js';
import { keyboardSchema } from '../support/keyboard-schema.js';

// AC-PLG-011 (SPEC-PLUGIN-001 REQ-PLG-011, design.md S-6·§3.3): 스냅숏은 저장소의 지금 스키마 객체이고 타입만 깊은 읽기 전용이다.
// 같은 판이면 같은 객체, 알린 변경(보기 변경 포함) 뒤에는 다른 객체. 요소 조회는 스키마 객체마다 색인을 한 번 만든다.

const COMMAND: Command = { type: 'updateTable', tableId: 'T1', set: { comment: 'memo' } };

function mount(): ErdEditor {
  const host = createFakeDomHost();
  const editor = createErd(host.container, { schema: keyboardSchema(), fonts: { webFonts: [] } });
  host.flush();
  return editor;
}

describe('A2: 저장소 스키마 객체의 동일성', () => {
  it('변경마다 새 스키마 객체를 만들고, 보기 변경(setView notation)도 새 객체다. 거절된 명령은 그대로다', () => {
    const store = createStore(keyboardSchema());
    const s0 = store.getSchema();
    expect(store.getSchema()).toBe(s0);
    expect(store.execute(COMMAND).ok).toBe(true);
    const s1 = store.getSchema();
    expect(s1).not.toBe(s0);
    expect(
      store.execute({ type: 'setView', view: { names: 'physical', notation: 'idef1x' } }).ok,
    ).toBe(true);
    const s2 = store.getSchema();
    expect(s2).not.toBe(s1);
    expect(store.execute({ type: 'updateTable', tableId: 'nope', set: { comment: 'x' } }).ok).toBe(
      false,
    );
    expect(store.getSchema()).toBe(s2);
  });
});

describe('스냅숏과 조회', () => {
  it('변경 없이는 같은 객체, 명령 뒤와 보기 변경 뒤는 앞과 다른 객체', () => {
    const editor = mount();
    const context = createEditorPluginContext(editor, { pluginId: 'p', gate: createPluginGate() });
    const a = context.schema();
    expect(context.schema()).toBe(a);
    expect(editor.execute(COMMAND).ok).toBe(true);
    const b = context.schema();
    expect(b).not.toBe(a);
    expect(b.tables[0]?.comment).toBe('memo');
    const notation = editor.getView().notation === 'ie' ? 'idef1x' : 'ie';
    expect(editor.setView({ notation }).ok).toBe(true);
    const c = context.schema();
    expect(c).not.toBe(b);
    expect(c.view?.notation).toBe(notation);
    editor.release();
  });

  it('테이블·컬럼·관계를 ID로 찾고 없는 ID는 undefined', () => {
    const editor = mount();
    const context = createEditorPluginContext(editor, { pluginId: 'p', gate: createPluginGate() });
    expect(context.find('T2')).toMatchObject({ kind: 'table', table: { id: 'T2' } });
    expect(context.find('c3')).toMatchObject({
      kind: 'column',
      table: { id: 'T1' },
      column: { id: 'c3' },
    });
    expect(context.find('r1')).toMatchObject({ kind: 'relationship', relationship: { id: 'r1' } });
    expect(context.find('none')).toBeUndefined();
    // 변경 뒤에는 새 스키마로 다시 찾는다
    expect(editor.execute(COMMAND).ok).toBe(true);
    const found = context.find('T1');
    expect(found?.kind === 'table' && found.table.comment).toBe('memo');
    editor.release();
  });

  it('조회 색인은 스키마 객체마다 한 번만 만든다(같은 스키마면 같은 결과 객체)', () => {
    const schema = keyboardSchema();
    const first = findElement(schema, 'T1');
    expect(findElement(schema, 'T1')).toBe(first);
    expect(findElement(keyboardSchema(), 'T1')).not.toBe(first);
  });

  it('같은 ID가 둘이면 모델 차례로 먼저 만난 요소를 돌려준다', () => {
    const base = keyboardSchema();
    const [t1] = base.tables;
    if (t1 === undefined) throw new Error('no table');
    // 검증 전 스키마(로드 전 결과물 등)에서 컬럼 ID가 테이블 ID와 겹친 경우
    const clash = {
      ...base,
      tables: [{ ...t1, columns: [...t1.columns, { ...t1.columns[0], id: 'T1' }] }],
    } as typeof base;
    expect(findElement(clash, 'T1')).toMatchObject({ kind: 'table' });
  });

  it('스냅숏 속성에 대입하면 타입 검사가 실패한다(깊은 읽기 전용)', () => {
    const editor = mount();
    const snapshot = createEditorPluginContext(editor, {
      pluginId: 'p',
      gate: createPluginGate(),
    }).schema();
    const [table] = snapshot.tables;
    const [relationship] = snapshot.relationships;
    const assign = (): void => {
      // @ts-expect-error 스냅숏은 읽기 전용이다
      snapshot.tables = [];
      if (table === undefined || relationship === undefined) return;
      // @ts-expect-error 깊은 곳도 읽기 전용이다
      table.physicalName = 'x';
      // @ts-expect-error 배열도 읽기 전용이다
      snapshot.relationships.push(relationship);
    };
    expect(typeof assign).toBe('function');
    editor.release();
  });

  it('createErd로 만들지 않은 편집기 객체는 받지 않는다', () => {
    expect(() =>
      createEditorPluginContext({} as ErdEditor, { pluginId: 'p', gate: createPluginGate() }),
    ).toThrow(TypeError);
  });
});
