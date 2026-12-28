// 측정 상태 기계 (SPEC-SITE-002 REQ-PERF-008·013·014·015, AC-PERF-007).
// 순수 전이 함수(transition)와 그 위의 세션(createRunSession: 토큰·취소 신호·변경 알림)을 함께 확인한다.
import { describe, expect, it, vi } from 'vitest';
import {
  INITIAL_RUN_STATE,
  METRICS,
  controlsFor,
  createRunSession,
  transition,
  type RunSession,
  type RunState,
} from '../src/perf/run-state';

/** 불러오기를 끝까지 마친 세션(ready, 측정 가능) */
function readySession(onChange = vi.fn()): { session: RunSession; onChange: typeof onChange } {
  const session = createRunSession(onChange);
  session.dispatch({ type: 'load' });
  const { token } = session.state;
  session.dispatch({ type: 'prepared', token });
  session.dispatch({ type: 'loaded', token });
  return { session, onChange };
}

const runStartsRejected = (session: RunSession): void => {
  for (const metric of METRICS) expect(session.dispatch({ type: 'run', metric })).toBe(false);
  expect(session.controls().run).toBe(false);
};

describe('pure transitions', () => {
  it('starts idle with Load enabled and runs disabled', () => {
    expect(INITIAL_RUN_STATE).toEqual({ phase: 'idle', token: 0, metric: null, runnable: false });
    expect(controlsFor(INITIAL_RUN_STATE)).toEqual({ load: true, run: false });
  });

  it('a full load goes idle → preparing → loading → ready and enables runs', () => {
    const preparing = transition(INITIAL_RUN_STATE, { type: 'load' });
    expect(preparing).toMatchObject({ phase: 'preparing', token: 1, runnable: false });
    const loading = transition(preparing, { type: 'prepared', token: 1 });
    expect(loading.phase).toBe('loading');
    const ready = transition(loading, { type: 'loaded', token: 1 });
    expect(ready).toEqual({ phase: 'ready', token: 1, metric: null, runnable: true });
    expect(controlsFor(ready)).toEqual({ load: true, run: true });
  });

  it('a run goes ready → running(metric) → ready and keeps runs enabled when it ends normally', () => {
    const ready: RunState = { phase: 'ready', token: 1, metric: null, runnable: true };
    const running = transition(ready, { type: 'run', metric: 'edits' });
    expect(running).toEqual({ phase: 'running', token: 2, metric: 'edits', runnable: true });
    for (const outcome of ['done', 'failed'] as const) {
      const after = transition(running, { type: 'finish', token: 2, outcome });
      expect(after).toEqual({ phase: 'ready', token: 2, metric: null, runnable: true });
    }
  });

  it('ignored and rejected events return the same state object', () => {
    const ready: RunState = { phase: 'ready', token: 1, metric: null, runnable: true };
    expect(transition(ready, { type: 'loaded', token: 1 })).toBe(ready);
    expect(transition(ready, { type: 'hidden' })).toBe(ready);
    const preparing = transition(ready, { type: 'load' });
    expect(transition(preparing, { type: 'prepared', token: 99 })).toBe(preparing);
  });

  it('a failed load returns to idle with runs disabled', () => {
    const preparing = transition(INITIAL_RUN_STATE, { type: 'load' });
    const failed = transition(preparing, { type: 'loadFailed', token: preparing.token });
    expect(failed).toMatchObject({ phase: 'idle', runnable: false });
    const loading = transition(transition(failed, { type: 'load' }), {
      type: 'prepared',
      token: 2,
    });
    expect(transition(loading, { type: 'loadFailed', token: 2 }).phase).toBe('idle');
  });

  it('a load failure from a stale token or outside a load is ignored', () => {
    const preparing = transition(INITIAL_RUN_STATE, { type: 'load' });
    expect(transition(preparing, { type: 'loadFailed', token: 0 })).toBe(preparing);
    const ready: RunState = { phase: 'ready', token: 1, metric: null, runnable: true };
    expect(transition(ready, { type: 'loadFailed', token: 1 })).toBe(ready);
  });
});

describe('(a) concurrent starts are rejected (AC-PERF-007)', () => {
  it('rejects a second Load or a run while preparing, and reports every control disabled', () => {
    const session = createRunSession();
    expect(session.dispatch({ type: 'load' })).toBe(true);
    expect(session.dispatch({ type: 'load' })).toBe(false);
    runStartsRejected(session);
    expect(session.controls()).toEqual({ load: false, run: false });
  });

  it('rejects a second Load or a run while loading', () => {
    const session = createRunSession();
    session.dispatch({ type: 'load' });
    session.dispatch({ type: 'prepared', token: session.state.token });
    expect(session.state.phase).toBe('loading');
    expect(session.dispatch({ type: 'load' })).toBe(false);
    runStartsRejected(session);
    expect(session.controls()).toEqual({ load: false, run: false });
  });

  it('rejects a Load or another run while running', () => {
    const { session } = readySession();
    expect(session.dispatch({ type: 'run', metric: 'panzoom' })).toBe(true);
    expect(session.dispatch({ type: 'load' })).toBe(false);
    runStartsRejected(session);
    expect(session.controls()).toEqual({ load: false, run: false });
  });

  it('rejects a run before any load', () => {
    runStartsRejected(createRunSession());
  });
});

describe('(b) hidden while running (AC-PERF-007, REQ-PERF-014)', () => {
  for (const metric of METRICS) {
    it(`${metric}: becomes invalidated, aborts the run signal, and does not deliver the result`, () => {
      const { session, onChange } = readySession();
      session.dispatch({ type: 'run', metric });
      const { token } = session.state;
      const { signal } = session;
      expect(signal.aborted).toBe(false);

      expect(session.dispatch({ type: 'hidden' })).toBe(true);
      expect(session.state).toMatchObject({ phase: 'invalidated', metric, runnable: false });
      expect(signal.aborted).toBe(true);

      onChange.mockClear();
      expect(session.dispatch({ type: 'finish', token, outcome: 'done' })).toBe(false);
      expect(onChange).not.toHaveBeenCalled();
    });
  }

  it('after an invalidated pan/zoom or edit run, runs need a new load (plan audit N1)', () => {
    for (const metric of ['panzoom', 'edits'] as const) {
      const { session } = readySession();
      session.dispatch({ type: 'run', metric });
      session.dispatch({ type: 'hidden' });
      runStartsRejected(session);
      expect(session.controls().load).toBe(true);
      expect(session.dispatch({ type: 'load' })).toBe(true);
      const { token } = session.state;
      session.dispatch({ type: 'prepared', token });
      session.dispatch({ type: 'loaded', token });
      expect(session.dispatch({ type: 'run', metric })).toBe(true);
    }
  });
});

describe('(c) disposed (AC-PERF-007, REQ-PERF-015)', () => {
  it('ignores a run that completes after dispose and fires no callback', () => {
    const { session, onChange } = readySession();
    session.dispatch({ type: 'run', metric: 'layout' });
    const { token } = session.state;
    const { signal } = session;
    session.dispose();
    expect(session.state.phase).toBe('disposed');
    expect(signal.aborted).toBe(true);

    onChange.mockClear();
    expect(session.dispatch({ type: 'finish', token, outcome: 'done' })).toBe(false);
    expect(session.dispatch({ type: 'load' })).toBe(false);
    expect(session.dispatch({ type: 'hidden' })).toBe(false);
    expect(onChange).not.toHaveBeenCalled();
    expect(session.controls()).toEqual({ load: false, run: false });
  });

  it('ignores a load that completes after dispose; dispose twice changes nothing', () => {
    const onChange = vi.fn();
    const session = createRunSession(onChange);
    session.dispatch({ type: 'load' });
    const { token } = session.state;
    session.dispose();
    onChange.mockClear();
    session.dispose();
    expect(session.dispatch({ type: 'prepared', token })).toBe(false);
    expect(session.dispatch({ type: 'loaded', token })).toBe(false);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('disposing an idle session also aborts its signal', () => {
    const session = createRunSession();
    session.dispose();
    expect(session.signal.aborted).toBe(true);
  });
});

describe('(d) hidden while idle (AC-PERF-007)', () => {
  it('changes nothing and fires no callback', () => {
    const onChange = vi.fn();
    const session = createRunSession(onChange);
    const before = session.state;
    expect(session.dispatch({ type: 'hidden' })).toBe(false);
    expect(session.state).toBe(before);
    expect(session.signal.aborted).toBe(false);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('hidden while ready also changes nothing', () => {
    const { session } = readySession();
    const before = session.state;
    expect(session.dispatch({ type: 'hidden' })).toBe(false);
    expect(session.state).toBe(before);
  });
});

describe('(e) hidden during a load (AC-PERF-007, REQ-PERF-014, plan audit N2)', () => {
  it('while preparing: invalidated, the load result is not delivered, runs rejected, Load accepted', () => {
    const session = createRunSession();
    session.dispatch({ type: 'load' });
    const { token } = session.state;
    const { signal } = session;
    expect(session.dispatch({ type: 'hidden' })).toBe(true);
    expect(session.state).toMatchObject({ phase: 'invalidated', metric: null, runnable: false });
    expect(signal.aborted).toBe(true);

    // 준비가 끝나 돌아와도 상태는 그대로다
    expect(session.dispatch({ type: 'prepared', token })).toBe(false);
    expect(session.dispatch({ type: 'loaded', token })).toBe(false);
    runStartsRejected(session);
    expect(session.controls().load).toBe(true);
    expect(session.dispatch({ type: 'load' })).toBe(true);
  });

  it('while loading: invalidated, the load result is not delivered, runs rejected, Load accepted', () => {
    const session = createRunSession();
    session.dispatch({ type: 'load' });
    const { token } = session.state;
    session.dispatch({ type: 'prepared', token });
    expect(session.dispatch({ type: 'hidden' })).toBe(true);
    expect(session.state.phase).toBe('invalidated');

    expect(session.dispatch({ type: 'loaded', token })).toBe(false);
    runStartsRejected(session);
    expect(session.dispatch({ type: 'load' })).toBe(true);
    // 새 불러오기가 끝나면 측정을 다시 받는다
    const next = session.state.token;
    session.dispatch({ type: 'prepared', token: next });
    session.dispatch({ type: 'loaded', token: next });
    expect(session.dispatch({ type: 'run', metric: 'panzoom' })).toBe(true);
  });

  it('each new activity gets a fresh, unaborted signal', () => {
    const session = createRunSession();
    session.dispatch({ type: 'load' });
    session.dispatch({ type: 'hidden' });
    const old = session.signal;
    session.dispatch({ type: 'load' });
    expect(old.aborted).toBe(true);
    expect(session.signal).not.toBe(old);
    expect(session.signal.aborted).toBe(false);
  });
});

describe('(f) auto-layout timed out or invalidated (AC-PERF-007, REQ-PERF-008)', () => {
  const expectRunsOnlyAfterNewLoad = (session: RunSession): void => {
    runStartsRejected(session);
    expect(session.controls().load).toBe(true);
    expect(session.dispatch({ type: 'load' })).toBe(true);
    const { token } = session.state;
    runStartsRejected(session);
    session.dispatch({ type: 'prepared', token });
    runStartsRejected(session);
    session.dispatch({ type: 'loaded', token });
    expect(session.dispatch({ type: 'run', metric: 'layout' })).toBe(true);
  };

  it('timed out: the result is delivered, then only Load is accepted until a new load completes', () => {
    const { session } = readySession();
    session.dispatch({ type: 'run', metric: 'layout' });
    const { token } = session.state;
    expect(session.dispatch({ type: 'finish', token, outcome: 'timedout' })).toBe(true);
    expect(session.state).toMatchObject({ phase: 'ready', runnable: false });
    expectRunsOnlyAfterNewLoad(session);
  });

  it('invalidated: only Load is accepted until a new load completes', () => {
    const { session } = readySession();
    session.dispatch({ type: 'run', metric: 'layout' });
    session.dispatch({ type: 'hidden' });
    expect(session.state.phase).toBe('invalidated');
    expectRunsOnlyAfterNewLoad(session);
  });
});

describe('change notifications', () => {
  it('calls onChange with the new state for every accepted event', () => {
    const onChange = vi.fn();
    const session = createRunSession(onChange);
    session.dispatch({ type: 'load' });
    expect(onChange).toHaveBeenLastCalledWith(session.state);
    expect(session.dispatch({ type: 'load' })).toBe(false);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('works without an onChange listener', () => {
    const session = createRunSession();
    expect(session.dispatch({ type: 'load' })).toBe(true);
  });
});
