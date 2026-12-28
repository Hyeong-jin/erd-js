import { describe, expect, it } from 'vitest';
import {
  createErd,
  type EditorInternals,
  type InternalCreateErdOptions,
} from '../../src/editor/create-erd.js';
import type { Command } from '../../src/model/commands/types.js';
import { createEditorPluginContext, createPluginGate } from '../../src/plugins/context.js';
import { createFakeDomHost } from '../support/fake-dom-host.js';
import { keyboardSchema } from '../support/keyboard-schema.js';

// AC-PLG-013 (SPEC-PLUGIN-001 REQ-PLG-013, design.md S-10): 플러그인 처리기가 도는 동안에는 어느 플러그인 context로든
// execute를 거절한다(plugin-execute-in-change). 문서와 되돌리기 기록은 그대로다. 처리기 밖에서는 성공한다.

const HOST: Command = { type: 'updateTable', tableId: 'T1', set: { comment: 'host' } };
const PLUGIN: Command = { type: 'updateTable', tableId: 'T2', set: { comment: 'plugin' } };

function mount() {
  const host = createFakeDomHost();
  let internals: EditorInternals | undefined;
  const editor = createErd(host.container, {
    schema: keyboardSchema(),
    fonts: { webFonts: [] },
    onInternals: (value) => {
      internals = value;
    },
  } as InternalCreateErdOptions);
  host.flush();
  return { editor, internals: internals as EditorInternals };
}

describe('변경 처리 중 실행 거절', () => {
  it('change 처리기 안의 execute는 거절되고, 저장소는 호스트 명령만 반영하며 되돌리기 기록은 1단계만 는다', () => {
    const { editor, internals } = mount();
    const gate = createPluginGate();
    const p = createEditorPluginContext(editor, { pluginId: 'p', gate });
    const other = createEditorPluginContext(editor, { pluginId: 'q', gate });
    const results: unknown[] = [];
    p.on('change', () => {
      results.push(p.execute(PLUGIN));
      // 다른 플러그인 context로도 거절한다
      results.push(other.execute(PLUGIN));
    });
    expect(editor.execute(HOST).ok).toBe(true);
    expect(results).toHaveLength(2);
    for (const r of results) {
      expect(r).toMatchObject({ ok: false, reason: { code: 'plugin-execute-in-change' } });
    }
    const tables = internals.store.getSchema().tables;
    expect(tables.find((t) => t.id === 'T1')?.comment).toBe('host');
    expect(tables.find((t) => t.id === 'T2')?.comment).toBeUndefined();
    // 되돌리기 한 번으로 호스트 명령이 사라지고, 더 되돌릴 것이 없다
    expect(editor.undo()).toBe(true);
    expect(editor.undo()).toBe(false);
    editor.release();
  });

  it('처리기 밖(다음 작업 차례)에서 부른 execute는 성공한다', async () => {
    const { editor, internals } = mount();
    const p = createEditorPluginContext(editor, { pluginId: 'p', gate: createPluginGate() });
    let later: Promise<unknown> | undefined;
    p.on('change', () => {
      later ??= Promise.resolve().then(() => p.execute(PLUGIN));
    });
    expect(editor.execute(HOST).ok).toBe(true);
    await expect(later).resolves.toMatchObject({ ok: true });
    expect(internals.store.getSchema().tables.find((t) => t.id === 'T2')?.comment).toBe('plugin');
    editor.release();
  });

  it('처리기가 던져도 거절 깊이는 원래대로 돌아온다', () => {
    const { editor } = mount();
    const p = createEditorPluginContext(editor, { pluginId: 'p', gate: createPluginGate() });
    const off = p.on('change', () => {
      throw new Error('boom');
    });
    expect(() => editor.execute(HOST)).toThrow('boom');
    off();
    expect(p.execute(PLUGIN)).toMatchObject({ ok: true });
    editor.release();
  });

  it('해제한 처리기는 더 불리지 않는다', () => {
    const { editor } = mount();
    const p = createEditorPluginContext(editor, { pluginId: 'p', gate: createPluginGate() });
    let calls = 0;
    const off = p.on('change', () => {
      calls++;
    });
    expect(editor.execute(HOST).ok).toBe(true);
    off();
    expect(editor.execute(PLUGIN).ok).toBe(true);
    expect(calls).toBe(1);
    editor.release();
  });
});
