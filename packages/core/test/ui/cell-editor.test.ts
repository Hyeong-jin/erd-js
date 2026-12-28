// @vitest-environment happy-dom
// SPEC-UI-003 M2 칸 편집기 (REQ-TED-010·011, design.md §6.1~§6.3, AC-TED-010·011, 위험 R16).
// 엔진의 editrequest 알림과 getCellRect는 시험 도구(kit)가 흉내 낸다. 실제 브라우저 흐름은 e2e/ui-cell-edit.spec.ts가 본다.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CellField, CellRect } from '../../src/editor/types.js';
import { key, modelOf, mountKit, typeInto, type Kit } from './kit.js';

let kits: Kit[] = [];
afterEach(() => {
  for (const k of kits) k.destroy();
  kits = [];
  vi.restoreAllMocks();
});
const kit = (...args: Parameters<typeof mountKit>): Kit => {
  const k = mountKit(...args);
  kits.push(k);
  return k;
};
const executes = (k: Kit) =>
  k.calls.filter((c) => c.name === 'execute').map((c) => c.args[0] as Record<string, unknown>);
const setFocusCalls = (k: Kit) =>
  k.calls.filter((c) => c.name === 'setFocus').map((c) => c.args[0]);
const input = (k: Kit): HTMLInputElement | null =>
  k.root.querySelector('[data-erd-part="inlineEditor"] input');
const must = (k: Kit): HTMLInputElement => {
  const found = input(k);
  if (!found) throw new Error('cell editor did not open');
  return found;
};

/** T2 memo 행의 칸 사각형(행 y 94, 높이 24). 기본값 칸은 자리가 없어 가상 칸이다 */
const MEMO: Record<CellField, CellRect | null> = {
  key: { x: 400, y: 94, width: 20, height: 24, virtual: false },
  name: { x: 420, y: 94, width: 60, height: 24, virtual: false },
  physical: null,
  type: { x: 480, y: 94, width: 70, height: 24, virtual: false },
  nn: { x: 550, y: 94, width: 30, height: 24, virtual: false },
  comment: { x: 580, y: 94, width: 80, height: 24, virtual: false },
  default: { x: 676, y: 94, width: 120, height: 24, virtual: true },
};
const withMemo = (k: Kit, rects: Record<string, CellRect | null> = MEMO): Kit => {
  for (const [field, rect] of Object.entries(rects)) {
    if (rect) k.cellRects.set(`orders.memo|${field}`, rect);
  }
  return k;
};
const request = (
  k: Kit,
  field: 'name' | 'physical' | 'type' | 'default' | 'comment',
  seed: string | null = null,
  columnId = 'orders.memo',
): void => {
  k.emit('editrequest', {
    type: 'cell',
    tableId: columnId.split('.')[0] as string,
    columnId,
    field,
    seed,
    source: 'keyboard',
  });
};
const cell = (field: CellField) => ({
  kind: 'column',
  id: 'orders.memo',
  level: 'cell',
  tableId: 'orders',
  field,
});

describe('AC-TED-010 칸 편집기 열기와 자리 (REQ-TED-010)', () => {
  it('(1) 설명 칸 Enter: 값 "메모", 캐럿 끝, 칸 초점 고리와 같은 상자(왼쪽 5px·위 2px 밖, 아래는 칸 경계)에 놓인다', () => {
    const k = withMemo(kit());
    request(k, 'comment');
    const box = must(k);
    expect(box.value).toBe('메모');
    expect(box.selectionStart).toBe(2);
    expect(box.selectionEnd).toBe(2);
    expect(box.style.left).toBe('575px');
    expect(box.style.top).toBe('92px');
    expect(box.style.height).toBe('26px');
    expect(box.style.borderWidth).toBe('2px');
    expect(document.activeElement).toBe(box);
  });

  it('(2) 이름 칸에서 글자 x로 시작하면 값은 "x"다', () => {
    const k = withMemo(kit());
    request(k, 'name', 'x');
    expect(must(k).value).toBe('x');
  });

  it('(3) 편집기를 연 채 확대하면 새 칸 사각형에 다시 놓인다', async () => {
    const k = withMemo(kit());
    request(k, 'comment');
    k.cellRects.set('orders.memo|comment', {
      x: 700,
      y: 110,
      width: 100,
      height: 30,
      virtual: false,
    });
    k.editor.zoomBy(1.25);
    await k.frame();
    const box = must(k);
    expect(box.style.left).toBe('695px');
    expect(box.style.top).toBe('108px');
    expect(box.style.height).toBe('32px');
  });

  it('(4) getCellRect가 null이면(배율 0.3) 열지 않는다', () => {
    const k = kit();
    request(k, 'comment');
    expect(input(k)).toBeNull();
  });

  it('(5) inlineEditor: false면 열지 않는다', () => {
    const k = withMemo(kit({ ui: { inlineEditor: false } }));
    request(k, 'comment');
    expect(k.root.querySelector('input[data-element-id]')).toBeNull();
  });

  it('(6) 읽기 전용이면 열지 않는다', () => {
    const k = withMemo(kit({ readOnly: true }));
    request(k, 'comment');
    expect(input(k)).toBeNull();
  });

  it('R16 고른 요소가 컬럼이면 DOM 두 번 누름 처리기는 아무것도 하지 않는다(엔진 editrequest가 연다)', () => {
    const k = withMemo(kit());
    k.nameRects.set('orders.memo', { x: 420, y: 100, width: 40, height: 12 });
    k.select(['orders.memo']);
    k.host.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 430, clientY: 105 }));
    expect(input(k)).toBeNull();
    expect(executes(k)).toHaveLength(0);
  });
});

describe('AC-TED-011 확정·취소·이동·거절 (REQ-TED-011)', () => {
  it('(1) 설명 "주문 메모" Enter: updateColumn 하나, 닫힘, 엔진 초점 그대로, DOM 초점 캔버스 호스트', () => {
    const k = withMemo(kit());
    request(k, 'comment');
    const box = must(k);
    typeInto(box, '주문 메모');
    key(box, 'Enter');
    expect(executes(k)).toEqual([
      {
        type: 'updateColumn',
        tableId: 'orders',
        columnId: 'orders.memo',
        set: { comment: '주문 메모' },
      },
    ]);
    expect(input(k)).toBeNull();
    expect(setFocusCalls(k)).toEqual([]);
    expect(document.activeElement).toBe(k.host);
  });

  it('(2) 값을 바꾸지 않고 Enter: 명령 0개', () => {
    const k = withMemo(kit());
    request(k, 'comment');
    key(must(k), 'Enter');
    expect(executes(k)).toHaveLength(0);
    expect(input(k)).toBeNull();
  });

  it('(3) 이름 "memo2" Tab: 논리명 명령 하나, 칸 초점 (memo, type), 닫힘', () => {
    const k = withMemo(kit());
    request(k, 'name');
    const box = must(k);
    expect(box.value).toBe('memo');
    typeInto(box, 'memo2');
    key(box, 'Tab');
    expect(executes(k)).toEqual([
      {
        type: 'updateColumn',
        tableId: 'orders',
        columnId: 'orders.memo',
        set: { logicalName: 'memo2' },
      },
    ]);
    expect(setFocusCalls(k)).toEqual([cell('type')]);
    expect(input(k)).toBeNull();
  });

  it('(4) 이름 칸에서 바꾸지 않고 Shift+Tab: 명령 0개, 칸 초점 (memo, key), 닫힘', () => {
    const k = withMemo(kit());
    request(k, 'name');
    key(must(k), 'Tab', { shiftKey: true });
    expect(executes(k)).toHaveLength(0);
    expect(setFocusCalls(k)).toEqual([cell('key')]);
    expect(input(k)).toBeNull();
  });

  it('(5) 설명을 지우고 Enter: comment 없음 명령 하나', () => {
    const k = withMemo(kit());
    request(k, 'comment');
    const box = must(k);
    typeInto(box, '');
    key(box, 'Enter');
    const [cmd] = executes(k);
    expect(executes(k)).toHaveLength(1);
    expect(cmd?.type).toBe('updateColumn');
    const set = cmd?.set as Record<string, unknown>;
    expect(Object.keys(set)).toEqual(['comment']);
    expect(set.comment).toBeUndefined();
    const memo = modelOf(k.editor).tables[1]?.columns.find((c) => c.id === 'orders.memo');
    expect(memo?.comment).toBeUndefined();
  });

  it('(6) 이름을 지우고 Enter: 명령 0개, 닫힘', () => {
    const k = withMemo(kit());
    request(k, 'name');
    const box = must(k);
    typeInto(box, '');
    key(box, 'Enter');
    expect(executes(k)).toHaveLength(0);
    expect(input(k)).toBeNull();
  });

  it('(7) Escape: 명령 0개, 칸 초점 그대로', () => {
    const k = withMemo(kit());
    request(k, 'type');
    const box = must(k);
    typeInto(box, 'BIGINT');
    key(box, 'Escape');
    expect(executes(k)).toHaveLength(0);
    expect(setFocusCalls(k)).toEqual([]);
    expect(input(k)).toBeNull();
  });

  it('(8) 입력 중 다른 곳을 누르면(초점 이탈) 확정 명령 하나', () => {
    const k = withMemo(kit());
    request(k, 'comment');
    const box = must(k);
    typeInto(box, '바뀐 메모');
    box.dispatchEvent(new FocusEvent('blur'));
    expect(executes(k)).toHaveLength(1);
    expect(input(k)).toBeNull();
  });

  it('(9) 거절 결과: execute 한 번, 모델 그대로, 입력칸 열린 채 글자 "x", role=alert 이유와 aria-describedby', () => {
    const k = withMemo(kit());
    const before = JSON.stringify(modelOf(k.editor));
    const rejected = vi.fn(() => ({
      ok: false as const,
      reason: { code: 'INVALID_VALUE' as const, message: 'rejected for test' },
    }));
    k.editor.execute = rejected;
    request(k, 'comment');
    const box = must(k);
    typeInto(box, 'x');
    key(box, 'Enter');
    expect(rejected).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(modelOf(k.editor))).toBe(before);
    expect(input(k)).toBe(box);
    expect(box.value).toBe('x');
    const alert = k.root.querySelector('[role="alert"]:not([hidden])');
    expect(alert?.textContent).toBe('rejected for test');
    expect(box.getAttribute('aria-describedby')).toBe(alert?.id);
  });

  it('(10) 한글 조합 중 Enter는 확정하지 않는다', () => {
    const k = withMemo(kit());
    request(k, 'comment');
    const box = must(k);
    box.dispatchEvent(new CompositionEvent('compositionstart'));
    typeInto(box, '메모ㅎ');
    key(box, 'Enter', { isComposing: true });
    expect(executes(k)).toHaveLength(0);
    expect(input(k)).toBe(box);
  });
});
