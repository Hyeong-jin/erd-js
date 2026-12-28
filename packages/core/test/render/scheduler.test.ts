import { describe, expect, it } from 'vitest';
import { FRAME_BITS, createFrameScheduler, type FrameBit } from '../../src/render/scheduler.js';

// T-013 그리기 일정 (design.md §3.2, REQ-ENG-003).
// 상태 비트 viewDirty·dataDirty·glyphPending·animating 중 하나라도 켜지면 requestAnimationFrame을 한 번 건다. 모두 꺼지면 걸지 않는다.

function host(keep: FrameBit[][] = []) {
  const requests: (() => void)[] = [];
  const cancelled: number[] = [];
  const seen: number[] = [];
  const scheduler = createFrameScheduler({
    request: (cb) => requests.push(cb),
    cancel: (id) => cancelled.push(id),
    frame: (bits) => {
      seen.push(bits);
      return keep.shift() ?? [];
    },
  });
  const runNext = (): void => {
    const cb = requests.shift();
    if (!cb) throw new Error('no frame requested');
    cb();
  };
  return { scheduler, requests, cancelled, seen, runNext };
}

describe('그리기 일정', () => {
  it('상태 비트가 모두 꺼져 있으면 프레임을 걸지 않는다', () => {
    const { scheduler, requests } = host();
    expect(scheduler.bits).toBe(0);
    expect(scheduler.scheduled).toBe(false);
    expect(requests).toHaveLength(0);
  });

  it('비트 하나가 켜지면 한 번만 건다(프레임 전 여러 번 켜도 하나)', () => {
    const { scheduler, requests } = host();
    scheduler.invalidate('viewDirty');
    scheduler.invalidate('dataDirty');
    scheduler.invalidate('viewDirty');
    expect(requests).toHaveLength(1);
    expect(scheduler.bits).toBe(FRAME_BITS.viewDirty | FRAME_BITS.dataDirty);
  });

  it('프레임은 켜진 비트를 받고, 끝나면 비트를 정리해 더 걸지 않는다', () => {
    const { scheduler, requests, seen, runNext } = host();
    scheduler.invalidate('dataDirty');
    runNext();
    expect(seen).toEqual([FRAME_BITS.dataDirty]);
    expect(scheduler.bits).toBe(0);
    expect(requests).toHaveLength(0);
    expect(scheduler.scheduled).toBe(false);
  });

  it('프레임이 남긴 비트(글리프 대기·애니메이션)가 있으면 다음 프레임을 다시 걸고, 다 꺼지면 멈춘다', () => {
    const { scheduler, requests, seen, runNext } = host([['glyphPending'], ['animating'], []]);
    scheduler.invalidate('viewDirty');
    runNext();
    expect(requests).toHaveLength(1);
    runNext();
    runNext();
    expect(seen).toEqual([FRAME_BITS.viewDirty, FRAME_BITS.glyphPending, FRAME_BITS.animating]);
    expect(requests).toHaveLength(0);
  });

  it('프레임 도중 켜진 비트는 다음 프레임에 넘긴다', () => {
    const requests: (() => void)[] = [];
    let first = true;
    const scheduler = createFrameScheduler({
      request: (cb) => requests.push(cb),
      cancel: () => {},
      frame: () => {
        if (first) scheduler.invalidate('dataDirty');
        first = false;
        return [];
      },
    });
    scheduler.invalidate('viewDirty');
    requests.shift()?.();
    expect(requests).toHaveLength(1);
    expect(scheduler.bits).toBe(FRAME_BITS.dataDirty);
  });

  it('dispose 뒤에는 걸어 둔 프레임을 취소하고 다시 걸지 않는다', () => {
    const { scheduler, requests, cancelled } = host();
    scheduler.invalidate('viewDirty');
    scheduler.dispose();
    expect(cancelled).toEqual([1]);
    scheduler.invalidate('viewDirty');
    expect(requests).toHaveLength(1);
    expect(scheduler.scheduled).toBe(false);
  });
});
