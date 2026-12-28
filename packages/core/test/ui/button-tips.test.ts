// @vitest-environment happy-dom
// 도구 막대 단추 툴팁(2026-12-22 사용자 요청): 막대 바깥의 상자, 브라우저 title과 겹치지 않음, 이름이 보이는 단추는 없음
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LABELS } from '../../src/ui/labels.js';
import { mountKit, type Kit } from './kit.js';

let k: Kit;
beforeEach(() => {
  vi.useFakeTimers();
  k = mountKit();
});
afterEach(() => {
  k.destroy();
  vi.useRealTimers();
});
const bar = () => k.part('editTools');
const tip = () => bar().parentElement?.querySelector<HTMLElement>('[data-erd-tip]') as HTMLElement;
const note = () => bar().querySelector<HTMLButtonElement>('[data-erd-tool="note"]') as HTMLElement;
const over = (node: Element, pointerType = 'mouse') =>
  node.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType }));

describe('단추 툴팁', () => {
  it('포인터를 올리면 잠시 뒤 이름이 뜨고 그동안 title을 떼며, 떠나면 닫고 되돌린다', () => {
    expect(tip().hidden).toBe(true);
    over(note());
    expect(note().hasAttribute('title')).toBe(false);
    expect(tip().hidden).toBe(true);
    vi.advanceTimersByTime(300);
    expect(tip().hidden).toBe(false);
    expect(tip().textContent).toBe(LABELS.toolNote);
    expect(tip().getAttribute('aria-hidden')).toBe('true');
    bar().dispatchEvent(new PointerEvent('pointerleave'));
    expect(tip().hidden).toBe(true);
    expect(note().title).toBe(LABELS.toolNote);
  });

  it('누르면 닫고, 터치에는 띄우지 않는다', () => {
    over(note());
    vi.advanceTimersByTime(300);
    note().dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    expect(tip().hidden).toBe(true);
    bar().dispatchEvent(new PointerEvent('pointerleave'));
    over(note(), 'touch');
    vi.advanceTimersByTime(300);
    expect(tip().hidden).toBe(true);
  });
});
