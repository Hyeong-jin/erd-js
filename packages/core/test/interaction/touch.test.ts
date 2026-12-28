import { describe, expect, it } from 'vitest';
import { createTouchTracker } from '../../src/interaction/touch.js';

// T-036 터치 (design.md §6.2, REQ-ENG-012): 한 손가락 이동, 두 손가락 거리 변화로 확대, 그 밖의 터치 무시.

describe('터치 동작', () => {
  it('한 손가락 끌기는 이동량만큼 화면 이동(pan)이다', () => {
    const t = createTouchTracker();
    t.down(1, 100, 100);
    expect(t.move(1, 130, 90)).toEqual({ type: 'pan', dx: 30, dy: -10 });
    expect(t.move(1, 140, 90)).toEqual({ type: 'pan', dx: 10, dy: 0 });
  });

  it('두 손가락을 벌리면 거리 비율만큼, 두 손가락 가운데 기준으로 확대한다', () => {
    const t = createTouchTracker();
    t.down(1, 100, 100);
    t.down(2, 200, 100);
    // 가운데(150, 100), 거리 100 → 200
    const op = t.move(2, 300, 100);
    expect(op).toEqual({ type: 'zoom', factor: 2, cx: 200, cy: 100, dx: 50, dy: 0 });
    // 다른 손가락이 움직여도 같은 규칙
    const op2 = t.move(1, 0, 100);
    expect(op2?.type).toBe('zoom');
    expect(op2 && op2.type === 'zoom' ? op2.factor : 0).toBeCloseTo(300 / 200);
  });

  it('세 손가락 이상이면 아무 동작도 하지 않는다', () => {
    const t = createTouchTracker();
    t.down(1, 0, 0);
    t.down(2, 100, 0);
    t.down(3, 50, 50);
    expect(t.move(1, 30, 30)).toBeNull();
    expect(t.move(3, 60, 60)).toBeNull();
  });

  it('손가락 하나를 떼면 남은 손가락 기준이 새로 잡혀 튀지 않는다', () => {
    const t = createTouchTracker();
    t.down(1, 0, 0);
    t.down(2, 100, 0);
    t.up(2);
    expect(t.move(1, 5, 0)).toEqual({ type: 'pan', dx: 5, dy: 0 });
    expect(t.active).toBe(1);
  });

  it('움직이지 않은 손가락의 이동, 모르는 포인터는 무시한다', () => {
    const t = createTouchTracker();
    t.down(1, 10, 10);
    expect(t.move(1, 10, 10)).toBeNull();
    expect(t.move(9, 50, 50)).toBeNull();
    t.up(9);
    t.cancel();
    expect(t.active).toBe(0);
  });

  it('두 손가락이 같은 점에 겹쳐 있으면(거리 0) 확대하지 않고 가운데 이동만 한다', () => {
    const t = createTouchTracker();
    t.down(1, 50, 50);
    t.down(2, 50, 50);
    expect(t.move(2, 50, 50)).toBeNull();
    const op = t.move(1, 60, 50);
    expect(op).toMatchObject({ type: 'zoom', factor: 1 });
  });
});
