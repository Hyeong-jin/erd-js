// @vitest-environment happy-dom
// SPEC-UI-003 M5 컬럼 옆 도구 (REQ-TED-025, design.md §16.3, AC-TED-005 (13)~(17)·(20)).
// 엔진 초점·getElementRect·getCellRect는 시험 도구(kit)가 흉내 낸다. 캔버스 호스트 1000×700, 겹침 층 기준 = 캔버스 왼쪽 위(0, 0).
// 손잡이 누름은 엔진 공개 함수 startColumnReorder를 한 번 부르는지만 본다(엔진 끌기는 test/interaction/column-reorder-api.test.ts, e2e).
import { afterEach, describe, expect, it } from 'vitest';
import type { FocusValue } from '../../src/editor/types.js';
import { LABELS } from '../../src/ui/labels.js';
import { modelOf, mountKit, s0Schema, type Kit } from './kit.js';

let kits: Kit[] = [];
afterEach(() => {
  for (const k of kits) k.destroy();
  kits = [];
});
/** T2 memo 줄 띠 R = (400, 56, 220, 24). 테이블 가운데(52) 높이의 연결 손잡이와 겹쳐 도구는 40 px 바깥이다: 손잡이 왼쪽 336, 막대 왼쪽 660 */
const ROW = { x: 400, y: 56, width: 220, height: 24 };
const kit = (options: NonNullable<Parameters<typeof mountKit>[0]> = {}): Kit => {
  const k = mountKit(options);
  kits.push(k);
  k.elementRects.set('orders', { x: 400, y: 0, width: 220, height: 104 });
  k.elementRects.set('orders.memo', ROW);
  k.elementRects.set('orders.order_id', { ...ROW, y: 32 });
  k.cellRects.set('orders.memo|name', { x: 424, y: 56, width: 60, height: 24, virtual: false });
  k.cellRects.set('orders.memo|comment', { x: 560, y: 56, width: 60, height: 24, virtual: false });
  k.cellRects.set('orders.memo|default', { x: 636, y: 56, width: 120, height: 24, virtual: true });
  k.cellRects.set('orders.order_id|name', { x: 424, y: 32, width: 60, height: 24, virtual: false });
  return k;
};
const memo = (level: 'inner' | 'cell', field?: FocusValue['field']): FocusValue => ({
  kind: 'column',
  id: 'orders.memo',
  level,
  tableId: 'orders',
  ...(field ? { field } : {}),
});
const handle = (k: Kit): HTMLButtonElement | null =>
  k.root.querySelector('button[data-erd-column-handle]');
const bar = (k: Kit): HTMLElement | null => k.root.querySelector('[data-erd-column-tools]');
const del = (k: Kit): HTMLButtonElement | null =>
  k.root.querySelector('button[data-erd-column-delete]');
const visible = (node: HTMLElement | null): boolean => node !== null && !node.hidden;
const settle = async (k: Kit): Promise<void> => {
  await k.frame();
  await k.frame();
};
const calls = (k: Kit, name: string) => k.calls.filter((c) => c.name === name);
const px = (v: string): number => Number.parseFloat(v);

describe('AC-TED-005 옆 도구 (REQ-TED-025)', () => {
  it('(13) 칸 초점 (T2.memo, name): 손잡이와 막대(role=group "컬럼 도구") 안 삭제 단추가 보이고, 자리·크기는 design.md §16.3 기하, 셋 다 tabindex=-1', async () => {
    const k = kit();
    k.editor.setFocus(memo('cell', 'name'));
    await settle(k);
    const h = handle(k);
    const b = bar(k);
    const d = del(k);
    expect(visible(h) && visible(b) && visible(d)).toBe(true);
    expect(h?.getAttribute('aria-label')).toBe(LABELS.columnHandle);
    expect(LABELS.columnHandle).toBe('끌어서 순서 바꾸기');
    expect(b?.getAttribute('role')).toBe('group');
    expect(b?.getAttribute('aria-label')).toBe('컬럼 도구');
    expect(d?.getAttribute('aria-label')).toBe('컬럼 삭제');
    for (const node of [h, d]) expect(node?.getAttribute('tabindex')).toBe('-1');
    expect(b?.hasAttribute('tabindex') ? b.getAttribute('tabindex') : '-1').toBe('-1');
    // 손잡이: 오른쪽 끝 = R.x − 40(연결 손잡이 띠), 폭 24, 높이 s(배율 1 → 24), 세로 가운데 = R 세로 가운데
    expect(px(h?.style.left ?? '') + px(h?.style.width ?? '')).toBe(ROW.x - 23);
    expect(px(h?.style.width ?? '')).toBe(24);
    expect(px(h?.style.height ?? '')).toBe(24);
    expect(px(h?.style.top ?? '') + 12).toBe(ROW.y + ROW.height / 2);
    // 막대: 왼쪽 끝 = R.x + R.width + 40, 단추 둘(꾸밈·삭제) 각 s × s와 사이 2 → 폭 2·s + 2(SPEC-STYLE-001 REQ-STY-013, §D.2)
    expect(px(b?.style.left ?? '')).toBe(ROW.x + ROW.width + 23);
    expect(px(b?.style.width ?? '')).toBe(2 * 24 + 2);
    expect(px(b?.style.height ?? '')).toBe(24);
    expect(px(b?.style.top ?? '') + 12).toBe(ROW.y + ROW.height / 2);
  });

  it('(13) 배율 2: s = min(28, max(24, round(24 × 2))) = 28(상한, 0.1.20), 손잡이 폭은 24 그대로', async () => {
    const k = kit();
    k.editor.setViewport({ x: 0, y: 0, zoom: 2 });
    k.editor.setFocus(memo('cell', 'name'));
    await settle(k);
    expect(px(handle(k)?.style.height ?? '')).toBe(28);
    expect(px(handle(k)?.style.width ?? '')).toBe(24);
    expect(px(bar(k)?.style.width ?? '')).toBe(2 * 28 + 2);
  });

  for (const [zoom, size] of [
    [0.75, 24],
    [1.25, 28],
    [4, 28],
  ] as const) {
    it(`(13) 배율 ${zoom}: s = ${size}(24~28로 묶음), 손잡이 폭 24, 막대 단추 s × s, 세로 가운데 = 줄 가운데`, async () => {
      const k = kit();
      k.editor.setViewport({ x: 0, y: 0, zoom });
      k.editor.setFocus(memo('cell', 'name'));
      await settle(k);
      const h = handle(k);
      const b = bar(k);
      expect(px(h?.style.height ?? '')).toBe(size);
      expect(px(h?.style.width ?? '')).toBe(24);
      expect(px(b?.style.width ?? '')).toBe(2 * size + 2);
      expect(px(b?.style.height ?? '')).toBe(size);
      expect(px(h?.style.top ?? '') + size / 2).toBe(ROW.y + ROW.height / 2);
    });
  }

  it('(14) 줄 수준·칸 편집기 열림에서는 보이고, 테이블 수준·머리만 누름·관계 초점·선택 없음에서는 숨는다', async () => {
    const k = kit();
    k.editor.setFocus(memo('inner'));
    await settle(k);
    expect(visible(handle(k)) && visible(bar(k))).toBe(true);
    k.editor.setFocus(memo('cell', 'name'));
    k.emit('editrequest', {
      type: 'cell',
      tableId: 'orders',
      columnId: 'orders.memo',
      field: 'name',
      seed: null,
      source: 'keyboard',
    });
    await settle(k);
    expect(k.root.querySelector('[data-erd-part="inlineEditor"] input')).not.toBeNull();
    expect(visible(handle(k)) && visible(bar(k))).toBe(true);
    for (const f of [
      { kind: 'table', id: 'orders', level: 'table', tableId: null },
      { kind: 'relationship', id: 'r1', level: 'inner', tableId: 'orders' },
      { kind: 'addRow', id: 'orders', level: 'inner', tableId: 'orders' },
    ] as FocusValue[]) {
      k.editor.setFocus(f);
      await settle(k);
      expect(visible(handle(k)), f.kind).toBe(false);
      expect(visible(bar(k)), f.kind).toBe(false);
    }
    // 머리만 누름(테이블 선택, 엔진 초점 없음)과 선택 없음
    const fresh = kit();
    fresh.select(['orders']);
    await settle(fresh);
    expect(visible(handle(fresh)) || visible(bar(fresh))).toBe(false);
    fresh.select([]);
    await settle(fresh);
    expect(visible(handle(fresh)) || visible(bar(fresh))).toBe(false);
  });

  it('(14) 읽기 전용·inlineEditor: false에는 도구가 없고, 배율 0.3·접힌 테이블(이름 칸이 그려지지 않음)에서는 숨는다', async () => {
    const ro = kit({ readOnly: true });
    ro.editor.setFocus(memo('cell', 'name'));
    await settle(ro);
    expect(handle(ro)).toBeNull();
    expect(bar(ro)).toBeNull();
    const off = kit({ ui: { inlineEditor: false } });
    off.editor.setFocus(memo('cell', 'name'));
    await settle(off);
    expect(handle(off)).toBeNull();
    const far = kit();
    far.cellRects.delete('orders.memo|name');
    far.editor.setFocus(memo('inner'));
    await settle(far);
    expect(visible(handle(far)) || visible(bar(far))).toBe(false);
  });

  it('(15) 손잡이·삭제 단추의 pointerdown은 캔버스로 내려가지 않고 기본 동작을 막는다(DOM 초점이 도구로 가지 않음), 삭제 단추 pointerdown만으로는 명령이 없다', async () => {
    const k = kit();
    k.editor.setFocus(memo('cell', 'name'));
    await settle(k);
    let reached = 0;
    k.host.addEventListener('pointerdown', () => reached++);
    k.host.focus();
    for (const node of [handle(k), del(k)]) {
      const event = new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 });
      node?.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
    }
    expect(reached).toBe(0);
    expect(calls(k, 'execute')).toEqual([]);
  });

  it('손잡이 주 버튼 누름은 startColumnReorder(초점 컬럼, 그 이벤트)를 한 번 부르고, 보조 버튼은 부르지 않는다', async () => {
    const k = kit();
    k.editor.setFocus(memo('cell', 'name'));
    await settle(k);
    const event = new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 });
    handle(k)?.dispatchEvent(event);
    handle(k)?.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 2 }),
    );
    const started = calls(k, 'startColumnReorder');
    expect(started).toHaveLength(1);
    expect(started[0]?.args[0]).toBe('orders.memo');
    expect(started[0]?.args[1]).toBe(event);
  });

  it('(16) 삭제 단추 누름: removeColumn { T2, T2.memo } 하나, 그 뒤 도구 숨김. undo() 한 번에 직렬화가 같다', async () => {
    const k = kit();
    const before = k.editor.serialize('json');
    k.editor.setFocus(memo('cell', 'name'));
    await settle(k);
    del(k)?.click();
    expect(calls(k, 'execute').map((c) => c.args[0])).toEqual([
      { type: 'removeColumn', tableId: 'orders', columnId: 'orders.memo' },
    ]);
    expect(modelOf(k.editor).tables[1]?.columns.map((c) => c.id)).toEqual([
      'orders.order_id',
      'orders.member_id',
    ]);
    // 엔진 요소 삭제 규칙대로 초점이 옮겨 간다(흉내: 테이블 수준)
    k.editor.setFocus({ kind: 'table', id: 'orders', level: 'table', tableId: null });
    await settle(k);
    expect(visible(handle(k)) || visible(bar(k))).toBe(false);
    k.editor.undo();
    expect(k.editor.serialize('json')).toBe(before);
  });

  it('(16) 거절되면 호출 한 번, 모델 그대로, 막대 옆 role=alert 글자가 이유이고 손잡이·막대는 보인 채다', async () => {
    const k = kit();
    const before = k.editor.serialize('json');
    const execute = k.editor.execute;
    let count = 0;
    k.editor.execute = (command) => {
      count++;
      void command;
      return { ok: false, reason: { code: 'INVALID_VALUE', message: 'rejected for test' } };
    };
    k.editor.setFocus(memo('cell', 'name'));
    await settle(k);
    del(k)?.click();
    expect(count).toBe(1);
    expect(k.editor.serialize('json')).toBe(before);
    const alert = k.root.querySelector<HTMLElement>('[data-erd-tool-reason]');
    expect(alert?.getAttribute('role')).toBe('alert');
    expect(alert?.hidden).toBe(false);
    expect(alert?.textContent).toBe('rejected for test');
    expect(visible(handle(k)) && visible(bar(k))).toBe(true);
    k.editor.execute = execute;
  });

  it('(17) 선택이 둘(memo, order_id)이고 초점이 memo면 삭제 단추는 memo만 지운다(명령 하나)', async () => {
    const k = kit();
    k.select(['orders.memo', 'orders.order_id']);
    k.editor.setFocus(memo('cell', 'name'));
    await settle(k);
    del(k)?.click();
    expect(calls(k, 'execute')).toHaveLength(1);
    const ids = modelOf(k.editor).tables[1]?.columns.map((c) => c.id);
    expect(ids).toContain('orders.order_id');
    expect(ids).not.toContain('orders.memo');
  });

  it('(20) 가상 칸 초점이면 막대 hidden, 손잡이는 보이고 떠 있는 칸과 겹치지 않는다. 줄 수준으로 돌아오면 막대가 다시 보인다', async () => {
    const k = kit();
    k.editor.setFocus(memo('cell', 'default'));
    await settle(k);
    expect(visible(bar(k))).toBe(false);
    expect(visible(handle(k))).toBe(true);
    const float = k.root.querySelector<HTMLElement>('button[data-erd-virtual-cell]');
    expect(visible(float)).toBe(true);
    const h = handle(k);
    const hr = {
      x: px(h?.style.left ?? ''),
      w: px(h?.style.width ?? ''),
    };
    const fx = px(float?.style.left ?? '');
    // 가로로 떨어져 있으면 교집합 넓이 0
    expect(hr.x + hr.w <= fx).toBe(true);
    k.editor.setFocus(memo('inner'));
    await settle(k);
    expect(visible(bar(k))).toBe(true);
  });

  it('도구가 캔버스 그리기 면 밖으로 나가면 그 도구만 숨는다(줄이 오른쪽 끝에 붙으면 막대만 숨음)', async () => {
    const k = kit();
    k.elementRects.set('orders.memo', { x: 760, y: 56, width: 220, height: 24 });
    k.editor.setFocus(memo('inner'));
    await settle(k);
    expect(visible(handle(k))).toBe(true);
    expect(visible(bar(k))).toBe(false);
  });

  it('s0 스키마 그대로(모델 불변 확인용)', () => {
    expect(s0Schema().tables[1]?.columns.map((c) => c.id)).toEqual([
      'orders.order_id',
      'orders.memo',
      'orders.member_id',
    ]);
  });
});

// SPEC-STYLE-001 M3 "꾸밈" 단추와 막대(REQ-STY-013, design.md §7.1, AC-STY-013 (1)~(6))
describe('AC-STY-013 "꾸밈" 단추와 막대 (REQ-STY-013)', () => {
  const styleButton = (k: Kit): HTMLButtonElement | null =>
    k.root.querySelector('button[data-erd-column-style]');
  const pop = (k: Kit): HTMLElement | null => k.root.querySelector('[data-erd-style-pop]');

  it('(1) 막대 자식 차례는 [꾸밈][삭제], 배율 1.0에서 막대 50×24(= 2·24 + 2), 3.0에서 58×28', async () => {
    const k = kit();
    k.editor.setFocus(memo('cell', 'name'));
    await settle(k);
    const b = bar(k);
    expect(
      [...(b?.children ?? [])].map((c) =>
        c.hasAttribute('data-erd-column-style')
          ? 'style'
          : c.hasAttribute('data-erd-column-delete')
            ? 'delete'
            : '?',
      ),
    ).toEqual(['style', 'delete']);
    expect(px(b?.style.width ?? '')).toBe(50);
    expect(px(b?.style.height ?? '')).toBe(24);
    k.editor.setViewport({ x: 0, y: 0, zoom: 3 });
    await settle(k);
    expect(px(b?.style.width ?? '')).toBe(58);
    expect(px(b?.style.height ?? '')).toBe(28);
  });

  it('(2)(3) "꾸밈" 단추: aria-label "꾸밈", aria-haspopup="dialog", aria-expanded="false", tabindex=-1(Tab 순서 밖)', async () => {
    const k = kit();
    k.editor.setFocus(memo('cell', 'name'));
    await settle(k);
    const s = styleButton(k);
    expect(LABELS.columnStyle).toBe('꾸밈');
    expect(s?.getAttribute('aria-label')).toBe('꾸밈');
    expect(s?.getAttribute('aria-haspopup')).toBe('dialog');
    expect(s?.getAttribute('aria-expanded')).toBe('false');
    expect(s?.getAttribute('tabindex')).toBe('-1');
  });

  it('"꾸밈" 단추 pointerdown은 캔버스로 내려가지 않고 기본 동작을 막는다(삭제 단추와 같은 삼킴)', async () => {
    const k = kit();
    k.editor.setFocus(memo('cell', 'name'));
    await settle(k);
    let reached = 0;
    k.host.addEventListener('pointerdown', () => reached++);
    const event = new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 });
    styleButton(k)?.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(reached).toBe(0);
    expect(calls(k, 'execute')).toEqual([]);
  });

  it('(4)(5) 누르면 팝업이 보이고 aria-expanded="true", DOM 초점은 팝업의 "굵게". 열린 채 다시 누르면 닫힌다', async () => {
    const k = kit();
    k.editor.setFocus(memo('cell', 'name'));
    await settle(k);
    const s = styleButton(k);
    s?.click();
    expect(visible(pop(k))).toBe(true);
    expect(s?.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement?.getAttribute('aria-label')).toBe(LABELS.styleBold);
    // 다시 누름: 문서 캡처 단계 pointerdown(바깥 누름 닫기)이 단추에서는 닫지 않고, click이 닫는다
    s?.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 }),
    );
    expect(visible(pop(k))).toBe(true);
    s?.click();
    expect(visible(pop(k))).toBe(false);
    expect(s?.getAttribute('aria-expanded')).toBe('false');
  });

  it('(6) 칸 초점이 가상 칸(orders.memo, default)으로 가면 막대째 숨고 열린 팝업도 닫힌다', async () => {
    const k = kit();
    k.editor.setFocus(memo('cell', 'name'));
    await settle(k);
    styleButton(k)?.click();
    expect(visible(pop(k))).toBe(true);
    k.editor.setFocus(memo('cell', 'default'));
    await settle(k);
    expect(visible(bar(k))).toBe(false);
    expect(visible(pop(k))).toBe(false);
  });

  it('s0 스키마 그대로(모델 불변 확인용)', () => {
    expect(s0Schema().tables[1]?.columns.map((c) => c.id)).toEqual([
      'orders.order_id',
      'orders.memo',
      'orders.member_id',
    ]);
  });
});
