// @vitest-environment happy-dom
// SPEC-UI-003 M2 칸 알림과 칸 수준 툴팁 (REQ-TED-021, design.md §6.6·§6.7, AC-TED-021 (4), AC-TED-014 일부, AC-TED-025 (1) 알림).
// 엔진 칸 초점은 시험 도구(kit)의 setFocus 흉내로 낸다. 실제 키 이동은 e2e가 본다.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CellField, FocusValue } from '../../src/editor/types.js';
import { mountKit, type Kit } from './kit.js';

let kits: Kit[] = [];
afterEach(() => {
  for (const k of kits) k.destroy();
  kits = [];
  vi.useRealTimers();
});
const kit = (options: Parameters<typeof mountKit>[0] = {}): Kit => {
  const k = mountKit(options);
  kits.push(k);
  return k;
};
const cell = (id: string, field: CellField): FocusValue => ({
  kind: 'column',
  id,
  level: 'cell',
  tableId: id.split('.')[0] as string,
  field,
});
const live = (k: Kit): string => k.root.querySelector('[aria-live="polite"]')?.textContent ?? '';
const settle = async (k: Kit): Promise<void> => {
  await k.frame();
  await k.frame();
};

describe('AC-TED-021 (4) 칸 알림', () => {
  it('(memo, name) → ArrowRight → ArrowRight: "memo, 타입: VARCHAR" → "memo, NOT NULL: 끔"', async () => {
    const k = kit();
    k.editor.setFocus(cell('orders.memo', 'name'));
    await settle(k);
    expect(live(k)).toBe('memo, 이름: memo');
    k.editor.setFocus(cell('orders.memo', 'type'));
    await settle(k);
    expect(live(k)).toBe('memo, 타입: VARCHAR');
    k.editor.setFocus(cell('orders.memo', 'nn'));
    await settle(k);
    expect(live(k)).toBe('memo, NOT NULL: 끔');
  });

  it('키 칸은 켬·끔, 설명·기본값은 값 또는 "비어 있음", 표시 이름은 그 보기의 앞 이름', async () => {
    const k = kit();
    k.editor.setFocus(cell('member.member_id', 'key'));
    await settle(k);
    expect(live(k)).toBe('member_id, 키: 켬');
    k.editor.setFocus(cell('member.email', 'comment'));
    await settle(k);
    expect(live(k)).toBe('email, 설명: 로그인 이메일');
    // AC-TED-025 (1): 가상 칸은 늘 비어 있음
    k.editor.setFocus(cell('member.email', 'default'));
    await settle(k);
    expect(live(k)).toBe('email, 기본값: 비어 있음');
  });

  it('줄 수준 이동은 지금처럼 선택 알림만 쓴다', async () => {
    const k = kit();
    k.select(['orders.memo']);
    k.editor.setFocus({ kind: 'column', id: 'orders.memo', level: 'inner', tableId: 'orders' });
    await settle(k);
    expect(live(k)).toBe('selected orders.memo');
  });

  it('AC-TED-014 읽기 전용에서도 칸 알림이 나온다', async () => {
    const k = kit({ readOnly: true });
    k.editor.setFocus(cell('orders.memo', 'type'));
    await settle(k);
    expect(live(k)).toBe('memo, 타입: VARCHAR');
  });
});

describe('design.md §6.7 칸 편집 중 초점 툴팁 없음', () => {
  it('칸 수준 초점에서 칸 편집기를 연 채 300 ms가 지나도 초점 툴팁이 뜨지 않는다', async () => {
    vi.useFakeTimers();
    const k = kit();
    k.cellRects.set('orders.memo|comment', {
      x: 580,
      y: 94,
      width: 80,
      height: 24,
      virtual: false,
    });
    k.editor.setFocus(cell('orders.memo', 'comment'));
    k.emit('editrequest', {
      type: 'cell',
      tableId: 'orders',
      columnId: 'orders.memo',
      field: 'comment',
      seed: null,
      source: 'keyboard',
    });
    expect(k.root.querySelector('[data-erd-part="inlineEditor"] input')).not.toBeNull();
    vi.advanceTimersByTime(1000);
    expect(k.part('tooltip').hidden).toBe(true);
  });
});
