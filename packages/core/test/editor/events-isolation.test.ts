import { describe, expect, it } from 'vitest';
import { createErd } from '../../src/editor/create-erd.js';
import { createEditorEvents } from '../../src/editor/events.js';
import type { Command } from '../../src/model/commands/types.js';
import { createFakeDomHost } from '../support/fake-dom-host.js';
import { keyboardSchema } from '../support/keyboard-schema.js';

// AC-PLG-012 (SPEC-PLUGIN-001 REQ-PLG-012, SPEC-ENGINE-001 design.md §8.2 0.8.16 개정):
// 알림 처리기 하나가 던져도 같은 알림의 나머지 처리기를 등록 차례로 모두 부르고, 그 뒤 첫 오류를 다시 던진다.

const COMMAND: Command = { type: 'updateTable', tableId: 'T1', set: { comment: 'memo' } };

function mount() {
  const host = createFakeDomHost();
  const editor = createErd(host.container, {
    schema: keyboardSchema(),
    fonts: { webFonts: [] },
  });
  host.flush();
  return editor;
}

describe('알림 처리기 가두기', () => {
  it('둘째가 던져도 첫째·셋째가 등록 차례로 한 번씩 불리고, execute는 둘째의 오류를 던진다', () => {
    const editor = mount();
    const calls: string[] = [];
    const boom = new Error('second');
    editor.on('change', () => calls.push('first'));
    editor.on('change', () => {
      calls.push('second');
      throw boom;
    });
    editor.on('change', () => calls.push('third'));
    expect(() => editor.execute(COMMAND)).toThrow(boom);
    expect(calls).toEqual(['first', 'second', 'third']);
    // 명령은 반영됐다(오류는 저장소 반영 뒤 처리기에서 왔다)
    // 명령은 적용되어 있다(처리기 예외는 저장소를 되돌리지 않는다)
    expect(editor.serialize('erd')).toContain('memo');
    editor.release();
  });

  it('처리기 둘이 던지면 첫 오류가 나오고 나머지도 모두 불린다', () => {
    const events = createEditorEvents();
    const calls: number[] = [];
    const first = new Error('first');
    events.on('focuschange', () => {
      calls.push(1);
      throw first;
    });
    events.on('focuschange', () => calls.push(2));
    events.on('focuschange', () => {
      calls.push(3);
      throw new Error('later');
    });
    expect(() => events.emit('focuschange', null)).toThrow(first);
    expect(calls).toEqual([1, 2, 3]);
  });

  it('던지는 처리기가 없으면 예외 없이 모두 불린다', () => {
    const events = createEditorEvents();
    const calls: number[] = [];
    events.on('focuschange', () => calls.push(1));
    events.on('focuschange', () => calls.push(2));
    expect(() => events.emit('focuschange', null)).not.toThrow();
    expect(calls).toEqual([1, 2]);
  });
});
