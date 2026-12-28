// 측정 실행기 (SPEC-SITE-002 REQ-PERF-004~008·011·015, AC-PERF-008·012·013·014).
// GPU 없이 돈다: 가짜 프레임 시계(nextFrame마다 시각을 일정하게 올림), 호출을 기록하는 가짜 에디터, 가짜 createErd를 쓴다.
import { DEFAULT_LAYOUT_BUDGETS } from '@erd-js/core/layout';
import type { Command, CommandResult, Schema } from '@erd-js/core/model';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EDIT_GAP_FRAMES,
  EDIT_SAMPLES,
  EDIT_WARMUP,
  LAYOUT_TIMEOUT_MS,
  MEASURED_FRAMES,
  MOVE_OFFSET,
  QUIET_FRAMES,
  QUIET_LIMIT_FRAMES,
  REFRESH_FRAMES,
  SETTLE_FRAMES,
  WARMUP_FRAMES,
  browserClock,
  createLoadRunner,
  measureRefreshInterval,
  runAutoLayout,
  runEdits,
  runPanZoom,
  type FrameClock,
  type PerfEditor,
  type PreparedLoad,
} from '../src/perf/runners';
import { panSteps, zoomSteps } from '../src/perf/scenario';

type Listener = (value: unknown) => void;

interface FakeClock {
  readonly clock: FrameClock;
  readonly state: { t: number; frames: number };
}

/** nextFrame마다 step ms씩 시각을 올리는 가짜 프레임 시계. onFrame은 프레임 시각을 돌려주기 직전에 부른다 */
function fakeClock(step = 16, onFrame?: (frame: number) => void): FakeClock {
  const state = { t: 0, frames: 0 };
  const clock: FrameClock = {
    now: () => state.t,
    nextFrame: async () => {
      state.t += step;
      state.frames += 1;
      onFrame?.(state.frames);
      return state.t;
    },
  };
  return { clock, state };
}

interface FakeEditorOptions {
  /** 이 번째(1부터) execute를 거부한다 */
  readonly rejectAt?: number | undefined;
  /** execute·undo가 시계를 얼마나 올리는가 */
  readonly onExecute?: (call: number) => void;
  readonly onUndo?: () => void;
  readonly fit?: { x: number; y: number; zoom: number };
}

function fakeEditor(options: FakeEditorOptions = {}) {
  const listeners = new Map<string, Set<Listener>>();
  const commands: Command[] = [];
  const viewports: { x: number; y: number; zoom: number }[] = [];
  const fit = options.fit ?? { x: -400, y: -200, zoom: 0.25 };
  let viewport = { x: 0, y: 0, zoom: 1 };
  let depth = 0;
  const calls = { undo: 0, fitAll: 0, relayout: [] as string[], release: 0 };

  const editor = {
    execute(command: Command): CommandResult {
      commands.push(command);
      options.onExecute?.(commands.length);
      if (options.rejectAt === commands.length)
        return { ok: false, reason: { code: 'INVALID_VALUE', message: 'rejected by the fake' } };
      depth += 1;
      return { ok: true, event: null };
    },
    undo(): boolean {
      calls.undo += 1;
      options.onUndo?.();
      if (depth === 0) return false;
      depth -= 1;
      return true;
    },
    setViewport(next: { x: number; y: number; zoom: number }) {
      viewport = { x: next.x, y: next.y, zoom: next.zoom };
      viewports.push(viewport);
    },
    getViewport: () => ({ ...viewport }),
    fitAll() {
      calls.fitAll += 1;
      viewport = { ...fit };
    },
    relayout(target: 'all' | 'selection') {
      calls.relayout.push(target);
    },
    on(type: string, listener: Listener) {
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(listener);
      return () => {
        set.delete(listener);
      };
    },
    release() {
      calls.release += 1;
    },
  };

  const emit = (type: string, value: unknown = undefined): void => {
    for (const listener of [...(listeners.get(type) ?? [])]) listener(value);
  };
  const listenerCount = (type: string): number => listeners.get(type)?.size ?? 0;

  return {
    editor: editor as unknown as PerfEditor,
    commands,
    viewports,
    calls,
    fit,
    emit,
    listenerCount,
    depth: () => depth,
  };
}

const live = (): AbortSignal => new AbortController().signal;

describe('frame clock', () => {
  it('the browser clock resolves the next animation frame with a timestamp', async () => {
    expect(typeof browserClock.now()).toBe('number');
    await expect(browserClock.nextFrame()).resolves.toEqual(expect.any(Number));
  });
});

describe('layout timeout (AC-PERF-008)', () => {
  it('is 15,000 ms and at least the core layout budget total + 1,000 ms', () => {
    expect(LAYOUT_TIMEOUT_MS).toBe(15_000);
    expect(LAYOUT_TIMEOUT_MS).toBeGreaterThanOrEqual(DEFAULT_LAYOUT_BUDGETS.total + 1_000);
  });
});

describe('auto-layout runner (AC-PERF-013)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const timerClock: FrameClock = { now: () => Date.now(), nextFrame: async () => Date.now() };

  it('(a) a change event 120 ms after relayout("all") gives 120 ms, one undo, and removes the listener', async () => {
    const fake = fakeEditor();
    fake.editor.relayout = (target) => {
      fake.calls.relayout.push(target);
      setTimeout(() => fake.emit('change', {}), 120);
    };
    const outcome = runAutoLayout(fake.editor, { clock: timerClock, signal: live() });
    expect(fake.listenerCount('change')).toBe(1);
    await vi.advanceTimersByTimeAsync(120);
    await expect(outcome).resolves.toEqual({ kind: 'done', ms: 120 });
    expect(fake.calls.relayout).toEqual(['all']);
    expect(fake.calls.undo).toBe(1);
    expect(fake.listenerCount('change')).toBe(0);
    // 시간 제한 타이머도 지웠다
    expect(vi.getTimerCount()).toBe(0);
  });

  it('(b) no change within the timeout is "timed out" with no time, no undo, and no listener left', async () => {
    const fake = fakeEditor();
    let settled = false;
    const outcome = runAutoLayout(fake.editor, { clock: timerClock, signal: live() }).then(
      (value) => {
        settled = true;
        return value;
      },
    );
    await vi.advanceTimersByTimeAsync(LAYOUT_TIMEOUT_MS - 1);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await expect(outcome).resolves.toEqual({ kind: 'timedout' });
    expect(fake.calls.relayout).toEqual(['all']);
    expect(fake.calls.undo).toBe(0);
    expect(fake.listenerCount('change')).toBe(0);
    // 시간 제한 뒤에 온 변경은 아무것도 하지 않는다
    fake.emit('change', {});
    expect(fake.calls.undo).toBe(0);
  });

  it('an abort (hidden tab) cancels the wait: no undo, listener and timer removed', async () => {
    const fake = fakeEditor();
    const controller = new AbortController();
    const outcome = runAutoLayout(fake.editor, { clock: timerClock, signal: controller.signal });
    await vi.advanceTimersByTimeAsync(500);
    controller.abort();
    await expect(outcome).resolves.toEqual({ kind: 'cancelled' });
    expect(fake.calls.undo).toBe(0);
    expect(fake.listenerCount('change')).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('an already-aborted signal does not call relayout', async () => {
    const fake = fakeEditor();
    const controller = new AbortController();
    controller.abort();
    await expect(
      runAutoLayout(fake.editor, { clock: timerClock, signal: controller.signal }),
    ).resolves.toEqual({ kind: 'cancelled' });
    expect(fake.calls.relayout).toEqual([]);
    expect(fake.listenerCount('change')).toBe(0);
  });
});

describe('edit runner (AC-PERF-012)', () => {
  const target = { tableId: 'orders', position: { x: 300, y: 500 } };
  const ops = EDIT_WARMUP + EDIT_SAMPLES;

  /** execute는 호출 순번(ms)만큼, undo는 2 ms만큼 시계를 올린다. 프레임 간격은 10 ms */
  function timedFake(options: { rejectAt?: number; onFrame?: (frame: number) => void } = {}) {
    const time = fakeClock(10, options.onFrame);
    const fake = fakeEditor({
      rejectAt: options.rejectAt,
      onExecute: (call) => {
        time.state.t += call;
      },
      onUndo: () => {
        time.state.t += 2;
      },
    });
    return { ...time, ...fake };
  }

  it('constants match bench/engine-device: 4 warm-up, 30 samples, 5 gap frames, +40 px move', () => {
    expect([EDIT_WARMUP, EDIT_SAMPLES, EDIT_GAP_FRAMES, MOVE_OFFSET]).toEqual([4, 30, 5, 40]);
  });

  it('views the target at zoom 1, then runs 34 moves (updateTable position) and 34 addColumn commands', async () => {
    const fake = timedFake();
    const outcome = await runEdits(fake.editor, target, { clock: fake.clock, signal: live() });
    expect(outcome.kind).toBe('done');

    expect(fake.viewports[0]).toEqual({ x: 260, y: 460, zoom: 1 });
    expect(fake.commands).toHaveLength(ops * 2);
    const moves = fake.commands.slice(0, ops);
    moves.forEach((command, i) => {
      expect(command).toEqual({
        type: 'updateTable',
        tableId: 'orders',
        set: { position: { x: i % 2 === 0 ? 340 : 300, y: 500 } },
      });
    });
    const adds = fake.commands.slice(ops);
    const columnIds = new Set<string>();
    for (const command of adds) {
      expect(command.type).toBe('addColumn');
      if (command.type !== 'addColumn') continue;
      expect(command.tableId).toBe('orders');
      expect(command.column).toMatchObject({ nullable: true, primaryKey: false });
      columnIds.add(command.column.id);
    }
    expect(columnIds.size).toBe(ops);
  });

  it('each operation reports 30 samples from the fake clock with warm-up samples dropped', async () => {
    const fake = timedFake();
    const outcome = await runEdits(fake.editor, target, { clock: fake.clock, signal: live() });
    if (outcome.kind !== 'done') throw new Error(`unexpected ${outcome.kind}`);
    // 이동 i번째(0부터) 표본 = execute가 올린 (i+1) ms + 두 프레임 20 ms. 준비 4개를 버리면 25..54 ms
    expect(outcome.move).toEqual({ samples: 30, mean: 39.5, p95: 53 });
    // 컬럼 추가는 호출 순번 35..68 → 준비 4개를 버리면 59..88 ms
    expect(outcome.addColumn).toEqual({ samples: 30, mean: 73.5, p95: 87 });
    // 실행 취소 30번: 2 ms + 두 프레임 20 ms
    expect(outcome.undo).toEqual({ samples: 30, mean: 22, p95: 22 });
  });

  it('undoes every edit so the undo depth returns to its starting value', async () => {
    const fake = timedFake();
    await runEdits(fake.editor, target, { clock: fake.clock, signal: live() });
    expect(fake.depth()).toBe(0);
    // 시간을 잰 34번(준비 4 + 표본 30)이 컬럼 추가를 되돌리고, 나머지 이동 34번은 재지 않고 되돌린다
    expect(fake.calls.undo).toBe(ops * 2);
  });

  it('a rejected move ends the run as failed with the rejection code after undoing what was applied', async () => {
    const fake = timedFake({ rejectAt: 10 });
    const outcome = await runEdits(fake.editor, target, { clock: fake.clock, signal: live() });
    expect(outcome).toEqual({ kind: 'failed', code: 'INVALID_VALUE' });
    expect(fake.commands).toHaveLength(10);
    expect(fake.calls.undo).toBe(9);
    expect(fake.depth()).toBe(0);
  });

  it('a rejected addColumn also undoes the moves and the columns already added', async () => {
    const fake = timedFake({ rejectAt: ops + 6 });
    const outcome = await runEdits(fake.editor, target, { clock: fake.clock, signal: live() });
    expect(outcome).toEqual({ kind: 'failed', code: 'INVALID_VALUE' });
    expect(fake.calls.undo).toBe(ops + 5);
    expect(fake.depth()).toBe(0);
  });

  it('an abort (hidden tab) stops the edit run and undoes the edits it applied (plan audit N1)', async () => {
    const controller = new AbortController();
    const fake = timedFake({
      onFrame: (frame) => {
        if (frame === SETTLE_FRAMES + 50) controller.abort();
      },
    });
    const outcome = await runEdits(fake.editor, target, {
      clock: fake.clock,
      signal: controller.signal,
    });
    expect(outcome).toEqual({ kind: 'cancelled' });
    expect(fake.commands.length).toBeGreaterThan(0);
    expect(fake.commands.length).toBeLessThan(ops);
    expect(fake.depth()).toBe(0);
  });

  it('an abort during the timed undos still restores the loaded model', async () => {
    const controller = new AbortController();
    // 설정 프레임 + 이동·추가 68번 × (2 + 5) 프레임 뒤가 실행 취소 단계다
    const undoPhase = SETTLE_FRAMES + ops * 2 * (2 + EDIT_GAP_FRAMES);
    const fake = timedFake({
      onFrame: (frame) => {
        if (frame === undoPhase + 10) controller.abort();
      },
    });
    const outcome = await runEdits(fake.editor, target, {
      clock: fake.clock,
      signal: controller.signal,
    });
    expect(outcome).toEqual({ kind: 'cancelled' });
    expect(fake.commands).toHaveLength(ops * 2);
    expect(fake.depth()).toBe(0);
  });

  it('an abort while adding columns undoes the moves and the columns added so far', async () => {
    const controller = new AbortController();
    const addPhase = SETTLE_FRAMES + ops * (2 + EDIT_GAP_FRAMES);
    const fake = timedFake({
      onFrame: (frame) => {
        if (frame === addPhase + 10) controller.abort();
      },
    });
    const outcome = await runEdits(fake.editor, target, {
      clock: fake.clock,
      signal: controller.signal,
    });
    expect(outcome).toEqual({ kind: 'cancelled' });
    expect(fake.commands).toHaveLength(ops + 2);
    expect(fake.depth()).toBe(0);
  });

  it('an abort while settling at zoom 1 applies no edit', async () => {
    const controller = new AbortController();
    const fake = timedFake({
      onFrame: (frame) => {
        if (frame === 10) controller.abort();
      },
    });
    await expect(
      runEdits(fake.editor, target, { clock: fake.clock, signal: controller.signal }),
    ).resolves.toEqual({ kind: 'cancelled' });
    expect(fake.commands).toHaveLength(0);
    expect(fake.calls.undo).toBe(0);
  });

  it('an unexpected editor error still undoes the applied edits and is rethrown', async () => {
    const fake = timedFake();
    const execute = fake.editor.execute.bind(fake.editor);
    fake.editor.execute = (command) => {
      if (fake.commands.length === 3) throw new Error('editor exploded');
      return execute(command);
    };
    await expect(
      runEdits(fake.editor, target, { clock: fake.clock, signal: live() }),
    ).rejects.toThrow('editor exploded');
    expect(fake.depth()).toBe(0);
    expect(fake.calls.undo).toBe(3);
  });
});

describe('pan/zoom runner (REQ-PERF-006)', () => {
  const width = 1200;
  const height = 800;
  /** fitAll 뒤 3프레임 동안 viewportchange를 내는(애니메이션) 가짜 */
  function animatedFake(frames = 3, abortAt?: { frame: number; controller: AbortController }) {
    let animating = 0;
    const fake = fakeEditor();
    const fitAll = fake.editor.fitAll.bind(fake.editor);
    fake.editor.fitAll = () => {
      fitAll();
      animating = frames;
    };
    const time = fakeClock(16, (frame) => {
      if (animating > 0) {
        animating -= 1;
        fake.emit('viewportchange', fake.fit);
      }
      if (abortAt && frame === abortAt.frame) abortAt.controller.abort();
    });
    return { ...fake, ...time };
  }

  it('constants match bench/engine-device: settle 120, warm-up 30, measured 240', () => {
    expect([SETTLE_FRAMES, WARMUP_FRAMES, MEASURED_FRAMES, QUIET_FRAMES]).toEqual([
      120, 30, 240, 5,
    ]);
  });

  it('fits, waits for a quiet viewport, settles, and drives one setViewport per frame', async () => {
    const fake = animatedFake();
    const outcome = await runPanZoom(fake.editor, {
      width,
      height,
      reducedMotion: false,
      clock: fake.clock,
      signal: live(),
    });
    expect(fake.calls.fitAll).toBe(1);
    expect(fake.listenerCount('viewportchange')).toBe(0);
    const run = WARMUP_FRAMES + MEASURED_FRAMES + 1;
    // 조용해질 때까지 3 + 5프레임, 설정 120, 패닝 271, 설정 120, 확대 271
    expect(fake.state.frames).toBe(3 + QUIET_FRAMES + SETTLE_FRAMES * 2 + run * 2);

    const pan = panSteps(fake.fit, width, MEASURED_FRAMES);
    const zoom = zoomSteps(fake.fit, width, height, MEASURED_FRAMES);
    expect(fake.viewports).toHaveLength(2 + run * 2);
    expect(fake.viewports[0]).toEqual(fake.fit);
    expect(fake.viewports[1]).toEqual(pan[0]);
    expect(fake.viewports[1 + MEASURED_FRAMES]).toEqual(pan[0]);
    expect(fake.viewports[run]).toEqual(pan[(run - 1) % MEASURED_FRAMES]);
    expect(fake.viewports[run + 1]).toEqual(fake.fit);
    expect(fake.viewports[run + 2]).toEqual(zoom[0]);
    expect(fake.viewports.at(-1)).toEqual(zoom[(run - 1) % MEASURED_FRAMES]);

    expect(outcome).toEqual({
      kind: 'done',
      pan: { frames: 240, mean: 16, p95: 16, fps: 62.5 },
      zoom: { frames: 240, mean: 16, p95: 16, fps: 62.5 },
    });
  });

  it('with reduced motion the quiet-viewport wait ends at once', async () => {
    const fake = animatedFake(0);
    await runPanZoom(fake.editor, {
      width,
      height,
      reducedMotion: true,
      clock: fake.clock,
      signal: live(),
    });
    expect(fake.state.frames).toBe(SETTLE_FRAMES * 2 + (WARMUP_FRAMES + MEASURED_FRAMES + 1) * 2);
    expect(fake.listenerCount('viewportchange')).toBe(0);
  });

  it('a viewport that never settles stops waiting after the frame limit', async () => {
    const fake = animatedFake(Number.POSITIVE_INFINITY);
    const outcome = await runPanZoom(fake.editor, {
      width,
      height,
      reducedMotion: false,
      clock: fake.clock,
      signal: live(),
    });
    expect(outcome.kind).toBe('done');
    expect(fake.state.frames).toBe(
      QUIET_LIMIT_FRAMES + SETTLE_FRAMES * 2 + (WARMUP_FRAMES + MEASURED_FRAMES + 1) * 2,
    );
  });

  for (const [phase, frame] of [
    ['quiet wait', 2],
    ['settle', 50],
    ['pan', 300],
    ['zoom', 700],
  ] as const) {
    it(`an abort during the ${phase} cancels the run and removes the listener`, async () => {
      const controller = new AbortController();
      const fake = animatedFake(3, { frame, controller });
      const outcome = await runPanZoom(fake.editor, {
        width,
        height,
        reducedMotion: false,
        clock: fake.clock,
        signal: controller.signal,
      });
      expect(outcome).toEqual({ kind: 'cancelled' });
      expect(fake.state.frames).toBe(frame);
      expect(fake.listenerCount('viewportchange')).toBe(0);
    });
  }
});

describe('refresh interval sampling (REQ-PERF-010)', () => {
  it('is the median of 120 idle frame intervals', async () => {
    let n = 0;
    // 간격이 16·17·18을 돌고 가끔 100: 중앙값은 17
    const intervals = [16, 17, 18, 17];
    const state = { t: 0 };
    const clock: FrameClock = {
      now: () => state.t,
      nextFrame: async () => {
        state.t += n % 40 === 39 ? 100 : (intervals[n % 4] as number);
        n += 1;
        return state.t;
      },
    };
    expect(REFRESH_FRAMES).toBe(120);
    await expect(measureRefreshInterval({ clock, signal: live() })).resolves.toBe(17);
    expect(n).toBe(REFRESH_FRAMES + 1);
  });

  it('returns null when aborted (re-sampled after the page is visible again)', async () => {
    const controller = new AbortController();
    const time = fakeClock(16, (frame) => {
      if (frame === 10) controller.abort();
    });
    await expect(
      measureRefreshInterval({ clock: time.clock, signal: controller.signal }),
    ).resolves.toBeNull();
    expect(time.state.frames).toBe(10);
  });
});

describe('load runner (AC-PERF-014)', () => {
  const schema: Schema = {
    version: 1,
    tables: [],
    relationships: [],
    groups: [],
    subjectAreas: [],
  };
  const host = document.createElement('div');

  function loadKit() {
    const log: string[] = [];
    const time = fakeClock(10);
    const clock: FrameClock = {
      now: () => {
        log.push('now');
        return time.clock.now();
      },
      nextFrame: async () => {
        log.push('frame');
        return time.clock.nextFrame();
      },
    };
    const editors: { id: number; release: ReturnType<typeof vi.fn> }[] = [];
    const createErd = vi.fn(() => {
      const id = editors.length + 1;
      log.push(`createErd:${id}`);
      const editor = { id, release: vi.fn(() => log.push(`release:${id}`)) };
      editors.push(editor);
      return editor;
    });
    const prepare = (prepareMs: number) => async (): Promise<PreparedLoad> => {
      time.state.t += 50;
      log.push('prepared');
      return { schema, prepareMs };
    };
    return { log, time, clock, editors, createErd, prepare };
  }

  it('(a) prepares first, releases the previous editor before createErd, and times createErd through two frames', async () => {
    const kit = loadKit();
    const runner = createLoadRunner({ createErd: kit.createErd, clock: kit.clock });

    const first = await runner.load({
      host,
      prepare: kit.prepare(42),
      lowEnd: false,
      signal: live(),
    });
    expect(first).toEqual({
      kind: 'done',
      prepared: { schema, prepareMs: 42 },
      prepareMs: 42,
      loadMs: 20,
      lowEnd: false,
    });
    expect(kit.log).toEqual(['prepared', 'now', 'createErd:1', 'frame', 'frame', 'now']);
    expect(kit.createErd).toHaveBeenLastCalledWith(host, { schema, fonts: { webFonts: [] } });

    kit.log.length = 0;
    const second = await runner.load({
      host,
      prepare: kit.prepare(7),
      lowEnd: true,
      signal: live(),
    });
    expect(second).toMatchObject({ kind: 'done', prepareMs: 7, loadMs: 20, lowEnd: true });
    expect(kit.log).toEqual([
      'prepared',
      'release:1',
      'now',
      'createErd:2',
      'frame',
      'frame',
      'now',
    ]);
    expect(kit.createErd).toHaveBeenLastCalledWith(host, {
      schema,
      fonts: { webFonts: [] },
      lowEnd: { maxPixelRatio: 1 },
    });
    expect(runner.editor).toBe(kit.editors[1]);
  });

  it('(b) dispose during a pending preparation: the live editor is released once, no createErd, no result', async () => {
    const kit = loadKit();
    const runner = createLoadRunner({ createErd: kit.createErd, clock: kit.clock });
    await runner.load({ host, prepare: kit.prepare(1), lowEnd: false, signal: live() });

    let finish: (value: PreparedLoad) => void = () => {};
    const pending = runner.load({
      host,
      prepare: () =>
        new Promise<PreparedLoad>((resolve) => {
          finish = resolve;
        }),
      lowEnd: false,
      signal: live(),
    });
    runner.dispose();
    finish({ schema, prepareMs: 3 });
    await expect(pending).resolves.toEqual({ kind: 'cancelled', reason: 'disposed' });
    runner.dispose();

    expect(kit.editors[0]?.release).toHaveBeenCalledTimes(1);
    expect(kit.createErd).toHaveBeenCalledTimes(1);
    expect(runner.editor).toBeNull();
  });

  it('a load started after dispose prepares nothing and creates nothing', async () => {
    const kit = loadKit();
    const runner = createLoadRunner({ createErd: kit.createErd, clock: kit.clock });
    runner.dispose();
    const prepare = vi.fn(kit.prepare(1));
    await expect(runner.load({ host, prepare, lowEnd: false, signal: live() })).resolves.toEqual({
      kind: 'cancelled',
      reason: 'disposed',
    });
    expect(prepare).not.toHaveBeenCalled();
    expect(kit.createErd).not.toHaveBeenCalled();
  });

  it('dispose while waiting for the first frames releases the new editor once and delivers nothing', async () => {
    const kit = loadKit();
    let runner: ReturnType<typeof createLoadRunner> | null = null;
    const clock: FrameClock = {
      now: kit.clock.now,
      nextFrame: async () => {
        runner?.dispose();
        return kit.clock.nextFrame();
      },
    };
    runner = createLoadRunner({ createErd: kit.createErd, clock });
    await expect(
      runner.load({ host, prepare: kit.prepare(1), lowEnd: false, signal: live() }),
    ).resolves.toEqual({ kind: 'cancelled', reason: 'disposed' });
    expect(kit.editors[0]?.release).toHaveBeenCalledTimes(1);
    expect(runner.editor).toBeNull();
  });

  it('a load invalidated (hidden) after preparation keeps the current editor and creates none', async () => {
    const kit = loadKit();
    const runner = createLoadRunner({ createErd: kit.createErd, clock: kit.clock });
    await runner.load({ host, prepare: kit.prepare(1), lowEnd: false, signal: live() });
    const controller = new AbortController();
    const outcome = await runner.load({
      host,
      prepare: async () => {
        controller.abort();
        return { schema, prepareMs: 2 };
      },
      lowEnd: false,
      signal: controller.signal,
    });
    expect(outcome).toEqual({ kind: 'cancelled', reason: 'aborted' });
    expect(kit.createErd).toHaveBeenCalledTimes(1);
    expect(kit.editors[0]?.release).not.toHaveBeenCalled();
    expect(runner.editor).toBe(kit.editors[0]);
  });

  it('a load invalidated (hidden) while waiting for frames keeps the new editor but discards the result', async () => {
    const kit = loadKit();
    const controller = new AbortController();
    const clock: FrameClock = {
      now: kit.clock.now,
      nextFrame: async () => {
        controller.abort();
        return kit.clock.nextFrame();
      },
    };
    const runner = createLoadRunner({ createErd: kit.createErd, clock });
    const outcome = await runner.load({
      host,
      prepare: kit.prepare(1),
      lowEnd: false,
      signal: controller.signal,
    });
    expect(outcome).toEqual({ kind: 'cancelled', reason: 'aborted' });
    expect(runner.editor).toBe(kit.editors[0]);
    expect(kit.editors[0]?.release).not.toHaveBeenCalled();
  });

  it('dispose with no editor does nothing', () => {
    const kit = loadKit();
    const runner = createLoadRunner({ createErd: kit.createErd, clock: kit.clock });
    expect(() => runner.dispose()).not.toThrow();
    expect(runner.editor).toBeNull();
  });
});
