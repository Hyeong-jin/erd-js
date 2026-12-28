import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDebouncer } from '../src/components/debounce';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('createDebouncer', () => {
  it('runs only the last scheduled task, after the delay', () => {
    const debouncer = createDebouncer(300);
    const runs: string[] = [];
    debouncer.schedule(() => runs.push('a'));
    vi.advanceTimersByTime(200);
    debouncer.schedule(() => runs.push('b'));
    vi.advanceTimersByTime(299);
    expect(runs).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(runs).toEqual(['b']);
  });

  it('cancel drops the pending task (page cleanup)', () => {
    const debouncer = createDebouncer(300);
    const runs: string[] = [];
    debouncer.schedule(() => runs.push('a'));
    debouncer.cancel();
    vi.advanceTimersByTime(1000);
    expect(runs).toEqual([]);
    // 취소한 뒤에도 다시 쓸 수 있다
    debouncer.schedule(() => runs.push('b'));
    vi.advanceTimersByTime(300);
    expect(runs).toEqual(['b']);
  });
});
