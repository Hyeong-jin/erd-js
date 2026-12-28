// @vitest-environment happy-dom
// SPEC-UI-003 M2 가상 칸의 떠 있는 칸 (REQ-TED-001·010, design.md §6.8, DD17, AC-TED-025).
// 엔진 칸 초점·getCellRect(virtual)·editrequest는 시험 도구(kit)가 흉내 낸다. 테이블 크기·연결 손잡이·배율은 e2e가 본다.
import { afterEach, describe, expect, it } from 'vitest';
import type { CellRect, FocusValue } from '../../src/editor/types.js';
import { LABELS } from '../../src/ui/labels.js';
import { key, mountKit, typeInto, type Kit } from './kit.js';

let kits: Kit[] = [];
afterEach(() => {
  for (const k of kits) k.destroy();
  kits = [];
});
/** T1 email 행(y 54, 높이 24): 설명 칸은 진짜 칸, 기본값 칸은 자리가 없어 행 오른쪽 끝 + 16px의 가상 칸 */
const COMMENT: CellRect = { x: 120, y: 54, width: 80, height: 24, virtual: false };
const DEFAULT: CellRect = { x: 216, y: 54, width: 120, height: 24, virtual: true };
const kit = (readOnly = false): Kit => {
  const k = mountKit({ readOnly });
  kits.push(k);
  k.cellRects.set('member.email|name', { x: 20, y: 54, width: 50, height: 24, virtual: false });
  k.cellRects.set('member.email|comment', COMMENT);
  if (!readOnly) k.cellRects.set('member.email|default', DEFAULT);
  return k;
};
const at = (field: 'comment' | 'default'): FocusValue => ({
  kind: 'column',
  id: 'member.email',
  level: 'cell',
  tableId: 'member',
  field,
});
const floating = (k: Kit): HTMLButtonElement | null =>
  k.root.querySelector('button[data-erd-virtual-cell]');
const shown = (k: Kit): boolean => {
  const b = floating(k);
  return b !== null && !b.hidden;
};
const editorInput = (k: Kit): HTMLInputElement | null =>
  k.root.querySelector('[data-erd-part="inlineEditor"] input');
const executes = (k: Kit) =>
  k.calls.filter((c) => c.name === 'execute').map((c) => c.args[0] as Record<string, unknown>);
const settle = async (k: Kit): Promise<void> => {
  await k.frame();
  await k.frame();
};
const request = (k: Kit, field: 'comment' | 'default'): void => {
  k.emit('editrequest', {
    type: 'cell',
    tableId: 'member',
    columnId: 'member.email',
    field,
    seed: null,
    source: 'keyboard',
  });
};

describe('AC-TED-025 가상 칸의 떠 있는 칸', () => {
  it('(1) 칸 초점 (email, default): 떠 있는 칸 하나가 가상 사각형에 보이고 글자에 "기본값", 접근 이름은 virtualCell + 칸 이름', async () => {
    const k = kit();
    k.editor.setFocus(at('default'));
    await settle(k);
    const b = floating(k) as HTMLButtonElement;
    expect(shown(k)).toBe(true);
    expect(k.root.querySelectorAll('button[data-erd-virtual-cell]')).toHaveLength(1);
    expect(b.style.left).toBe('216px');
    expect(b.style.top).toBe('54px');
    expect(b.style.width).toBe('120px');
    expect(b.style.height).toBe('24px');
    expect(b.textContent).toContain(LABELS.defaultValue);
    expect(b.getAttribute('aria-label')).toBe(`${LABELS.virtualCell}: ${LABELS.defaultValue}`);
  });

  it('(2) 편집기가 떠 있는 칸 사각형을 덮어 열리고 now() Enter는 defaultValue 명령 하나, 진짜 칸이 되면 떠 있는 칸은 hidden', async () => {
    const k = kit();
    k.editor.setFocus(at('default'));
    await settle(k);
    request(k, 'default');
    const input = editorInput(k) as HTMLInputElement;
    expect(input.style.left).toBe('211px');
    expect(input.style.top).toBe('49px');
    typeInto(input, 'now()');
    key(input, 'Enter');
    expect(executes(k)).toEqual([
      {
        type: 'updateColumn',
        tableId: 'member',
        columnId: 'member.email',
        set: { defaultValue: 'now()' },
      },
    ]);
    // 다음 배치에서 그 테이블에 진짜 기본값 칸 자리가 생긴다(엔진 흉내)
    k.cellRects.set('member.email|default', { ...COMMENT, x: 120, virtual: false });
    await settle(k);
    expect(shown(k)).toBe(false);
    expect(k.calls.filter((c) => c.name === 'setFocus')).toHaveLength(1);
  });

  it('(4) 설명 칸 편집기의 Tab은 명령 없이 가상 칸으로, 가상 칸 편집기의 Shift+Tab은 진짜 설명 칸으로', async () => {
    const k = kit();
    k.editor.setFocus(at('comment'));
    request(k, 'comment');
    key(editorInput(k) as HTMLInputElement, 'Tab');
    expect(executes(k)).toHaveLength(0);
    expect(k.editor.getFocus()).toEqual(at('default'));
    expect(editorInput(k)).toBeNull();
    await settle(k);
    expect(shown(k)).toBe(true);
    request(k, 'default');
    key(editorInput(k) as HTMLInputElement, 'Tab', { shiftKey: true });
    expect(k.editor.getFocus()).toEqual(at('comment'));
  });

  it('(5) 떠 있는 칸을 한 번 누르면 편집기가 열리고, Escape 뒤 명령 0개, 떠 있는 칸은 그대로 보인다', async () => {
    const k = kit();
    k.editor.setFocus(at('default'));
    await settle(k);
    (floating(k) as HTMLButtonElement).click();
    const input = editorInput(k) as HTMLInputElement;
    expect(input.getAttribute('data-field')).toBe('default');
    key(input, 'Escape');
    expect(executes(k)).toHaveLength(0);
    await settle(k);
    expect(shown(k)).toBe(true);
  });

  it('(7) 진짜 칸(설명)에 칸 초점이면 떠 있는 칸 없음', async () => {
    const k = kit();
    k.editor.setFocus(at('comment'));
    await settle(k);
    expect(shown(k)).toBe(false);
  });

  it('읽기 전용이면 떠 있는 칸이 없다', async () => {
    const k = kit(true);
    k.editor.setFocus(at('comment'));
    await settle(k);
    expect(floating(k)).toBeNull();
  });
});
