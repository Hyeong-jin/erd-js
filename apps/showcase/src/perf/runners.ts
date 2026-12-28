// 측정 실행기 (SPEC-SITE-002 REQ-PERF-004~008·011·015, plan.md §D.3, 결정 D2·D3·D9·D13).
// 프레임 시계(nextFrame·now)와 에디터 모양의 인터페이스를 주입받아 GPU 없이 시험한다. 공개 API, requestAnimationFrame,
// performance.now만 쓴다(REQ-PERF-009). 상수와 방법은 bench/engine-device를 따른다(그 모듈은 import하지 않는다).
// @MX:NOTE: [AUTO] 모든 값은 메인 스레드 근사다 — "다음 프레임"은 rAF 두 번 기다림이라 화면 갱신 간격 한 번(60 Hz에서 약 16.7~33 ms)
// 아래로는 잴 수 없다(plan.md R4). 배치 워커가 실패해 메인 스레드로 대체 실행돼도 공개 API로는 알 수 없다(plan.md R2).
import type { CreateErdOptions, ErdEditor } from '@erd-js/core';
import type { Column, Schema } from '@erd-js/core/model';
import { SCENARIO_FRAMES, panSteps, zoomSteps, type ViewportStep } from './scenario';
import {
  intervalStats,
  latencyStats,
  refreshInterval,
  type IntervalStats,
  type LatencyStats,
} from './stats';

/** 자동 배치 시간 제한(ms): 배치 전체 예산 10,000 ms + 워커 전송·적용 여유 (결정 D13) */
export const LAYOUT_TIMEOUT_MS = 15_000;
/** 시작 화면을 둔 뒤 기다리는 프레임(글꼴·글리프 준비) */
export const SETTLE_FRAMES = 120;
/** 패닝·확대 시퀀스 앞에서 버리는 프레임 */
export const WARMUP_FRAMES = 30;
/** 패닝·확대 시퀀스마다 재는 프레임 */
export const MEASURED_FRAMES = SCENARIO_FRAMES;
/** 전체 보기 애니메이션이 끝났다고 보는, viewportchange 없는 연속 프레임 수 */
export const QUIET_FRAMES = 5;
/** 전체 보기 애니메이션을 기다리는 최대 프레임 */
export const QUIET_LIMIT_FRAMES = 300;
/** 편집: 버리는 준비 표본, 재는 표본, 표본 사이 쉬는 프레임 (bench/engine-device/src/page.ts) */
export const EDIT_WARMUP = 4;
export const EDIT_SAMPLES = 30;
export const EDIT_GAP_FRAMES = 5;
/** 테이블 이동 편집이 원래 자리와 오가는 x 거리(월드 px) */
export const MOVE_OFFSET = 40;
/** 화면 갱신 간격을 재는 쉬는 프레임 간격 수 */
export const REFRESH_FRAMES = 120;

/** 프레임 시계. 브라우저에서는 requestAnimationFrame과 performance.now다 */
export interface FrameClock {
  /** 다음 애니메이션 프레임의 시각 */
  nextFrame(): Promise<number>;
  now(): number;
}

export const browserClock: FrameClock = {
  nextFrame: () => new Promise((resolve) => requestAnimationFrame(resolve)),
  now: () => performance.now(),
};

/** 실행기가 쓰는 에디터 공개 API의 부분 */
export type PerfEditor = Pick<
  ErdEditor,
  'execute' | 'undo' | 'setViewport' | 'getViewport' | 'fitAll' | 'relayout' | 'on' | 'release'
>;

interface Timing {
  readonly clock: FrameClock;
  /** 상태 기계 세션의 취소 신호(탭 숨김·페이지 정리) */
  readonly signal: AbortSignal;
}

async function waitFrames(clock: FrameClock, n: number, signal: AbortSignal): Promise<boolean> {
  for (let i = 0; i < n; i++) {
    await clock.nextFrame();
    if (signal.aborted) return false;
  }
  return true;
}

// ── 불러오기 ──────────────────────────────────────────────────────────────────────────────────

/** 준비된 불러오기 입력: 위치를 채운 스키마와 데이터 준비 시간 */
export interface PreparedLoad {
  readonly schema: Schema;
  readonly prepareMs: number;
}

export type LoadOutcome<P extends PreparedLoad> =
  | {
      readonly kind: 'done';
      readonly prepared: P;
      readonly prepareMs: number;
      /** createErd 호출부터 두 프레임 뒤까지 */
      readonly loadMs: number;
      readonly lowEnd: boolean;
    }
  | { readonly kind: 'cancelled'; readonly reason: 'aborted' | 'disposed' };

export interface LoadRequest<P extends PreparedLoad> {
  readonly host: HTMLElement;
  /** 데이터 준비. 끝난 뒤에야 불러오기 시간을 재기 시작한다 */
  readonly prepare: () => P | Promise<P>;
  readonly lowEnd: boolean;
  readonly signal: AbortSignal;
}

export interface LoadRunner<E> {
  load<P extends PreparedLoad>(request: LoadRequest<P>): Promise<LoadOutcome<P>>;
  /** 지금 살아 있는 에디터 */
  readonly editor: E | null;
  /** 살아 있는 에디터를 한 번 해제하고, 뒤에 끝나는 준비는 에디터를 만들지 않게 한다. 여러 번 불러도 된다 */
  dispose(): void;
}

export interface LoadRunnerDeps<E> {
  readonly createErd: (host: HTMLElement, options: CreateErdOptions) => E;
  readonly clock: FrameClock;
}

// @MX:WARN: [AUTO] 에디터 수명 — 새 에디터를 만들기 전에 앞 에디터를 해제하고, 정리 뒤 끝난 준비로는 에디터를 만들지 않는다.
// @MX:REASON: 해제를 빠뜨리거나 정리 뒤 createErd를 부르면 WebGL 컨텍스트가 새어 브라우저 한도(8~16개)를 넘는다(plan.md R7, C5).
/** 불러오기 실행기: 준비 → 앞 에디터 해제 → createErd → 두 프레임. 에디터는 한 번에 하나만 산다 */
export function createLoadRunner<E extends { release(): void }>(
  deps: LoadRunnerDeps<E>,
): LoadRunner<E> {
  let editor: E | null = null;
  let disposed = false;

  return {
    get editor() {
      return editor;
    },
    async load(request) {
      if (disposed) return { kind: 'cancelled', reason: 'disposed' };
      const prepared = await request.prepare();
      if (disposed) return { kind: 'cancelled', reason: 'disposed' };
      // 숨김으로 무효가 된 불러오기: 지금 에디터는 남기고 결과만 버린다(plan.md 감사 N2)
      if (request.signal.aborted) return { kind: 'cancelled', reason: 'aborted' };
      editor?.release();
      editor = null;
      const t0 = deps.clock.now();
      editor = deps.createErd(request.host, {
        schema: prepared.schema,
        fonts: { webFonts: [] },
        ...(request.lowEnd ? { lowEnd: { maxPixelRatio: 1 } } : {}),
      });
      await deps.clock.nextFrame();
      await deps.clock.nextFrame();
      const loadMs = deps.clock.now() - t0;
      if (disposed) return { kind: 'cancelled', reason: 'disposed' };
      if (request.signal.aborted) return { kind: 'cancelled', reason: 'aborted' };
      return {
        kind: 'done',
        prepared,
        prepareMs: prepared.prepareMs,
        loadMs,
        lowEnd: request.lowEnd,
      };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      editor?.release();
      editor = null;
    },
  };
}

// ── 패닝·확대 ────────────────────────────────────────────────────────────────────────────────

export type PanZoomOutcome =
  | { readonly kind: 'done'; readonly pan: IntervalStats; readonly zoom: IntervalStats }
  | { readonly kind: 'cancelled' };

export interface PanZoomOptions extends Timing {
  /** 캔버스 CSS 크기 */
  readonly width: number;
  readonly height: number;
  /** prefers-reduced-motion: fitAll이 바로 옮기므로 애니메이션을 기다리지 않는다 */
  readonly reducedMotion: boolean;
}

/** 전체 보기를 시작하고 viewportchange가 QUIET_FRAMES 프레임 동안 없을 때까지(최대 QUIET_LIMIT_FRAMES) 기다린다 */
async function fitAndWaitQuiet(editor: PerfEditor, { clock, signal }: Timing): Promise<boolean> {
  let moved = false;
  // 구독을 먼저 해야 fitAll이 바로 낸 알림도 잡는다
  const off = editor.on('viewportchange', () => {
    moved = true;
  });
  editor.fitAll();
  try {
    let quiet = 0;
    for (let waited = 0; quiet < QUIET_FRAMES && waited < QUIET_LIMIT_FRAMES; waited++) {
      await clock.nextFrame();
      if (signal.aborted) return false;
      quiet = moved ? 0 : quiet + 1;
      moved = false;
    }
    return true;
  } finally {
    off();
  }
}

/** 시작 화면에서 SETTLE_FRAMES 기다린 뒤, 준비 + 측정 + 1 프레임 동안 프레임마다 단계 하나를 놓고 rAF 시각 간격 통계를 낸다 */
async function runSequence(
  editor: PerfEditor,
  start: ViewportStep,
  steps: readonly ViewportStep[],
  { clock, signal }: Timing,
): Promise<IntervalStats | null> {
  editor.setViewport(start);
  if (!(await waitFrames(clock, SETTLE_FRAMES, signal))) return null;
  const times: number[] = [];
  for (let i = 0; i < WARMUP_FRAMES + MEASURED_FRAMES + 1; i++) {
    times.push(await clock.nextFrame());
    if (signal.aborted) return null;
    editor.setViewport(steps[i % steps.length] as ViewportStep);
  }
  return intervalStats(times, WARMUP_FRAMES);
}

/** 패닝·확대: 전체 보기 → 애니메이션 끝 → 패닝 시퀀스 → 확대 시퀀스. 화면 상태는 모델이 아니므로 되돌릴 것이 없다 */
export async function runPanZoom(
  editor: PerfEditor,
  options: PanZoomOptions,
): Promise<PanZoomOutcome> {
  const cancelled = { kind: 'cancelled' } as const;
  if (options.reducedMotion) editor.fitAll();
  else if (!(await fitAndWaitQuiet(editor, options))) return cancelled;
  const fit = editor.getViewport();
  const pan = await runSequence(
    editor,
    fit,
    panSteps(fit, options.width, MEASURED_FRAMES),
    options,
  );
  if (!pan) return cancelled;
  const zoom = await runSequence(
    editor,
    fit,
    zoomSteps(fit, options.width, options.height, MEASURED_FRAMES),
    options,
  );
  if (!zoom) return cancelled;
  return { kind: 'done', pan, zoom };
}

// ── 편집 ──────────────────────────────────────────────────────────────────────────────────────

/** 편집 대상: 부분 집합의 첫 테이블과 그 원래 위치 */
export interface EditTarget {
  readonly tableId: string;
  readonly position: { readonly x: number; readonly y: number };
}

export type EditOutcome =
  | {
      readonly kind: 'done';
      readonly move: LatencyStats;
      readonly addColumn: LatencyStats;
      readonly undo: LatencyStats;
    }
  /** 명령이 거부됐다. 적용한 편집은 모두 되돌렸다 */
  | { readonly kind: 'failed'; readonly code: string }
  /** 탭 숨김·정리로 멈췄다. 적용한 편집은 모두 되돌렸다 */
  | { readonly kind: 'cancelled' };

/** 편집 명령이 거부됐다는 표시(이유 코드). 측정 반복을 빠져나와 되돌리기로 간다 */
class Rejected {
  constructor(readonly code: string) {}
}

const probeColumn = (tableId: string, i: number): Column => ({
  id: `${tableId}.perf_probe_${i}`,
  physicalName: `perf_probe_${i}`,
  dataType: 'INT',
  nullable: true,
  primaryKey: false,
});

/**
 * 편집 반영: 대상 테이블을 배율 1로 보고 테이블 이동·컬럼 추가·실행 취소를 잰다. 표본마다 호출 → 두 프레임 → 시간,
 * 그 뒤 EDIT_GAP_FRAMES 쉰다. 실행 취소는 컬럼 추가를 하나씩 같은 방식으로 재고, 남은 이동은 재지 않고 되돌린다.
 * 거부·탭 숨김·정리 때도 적용한 편집을 모두 되돌려 모델을 불러온 상태로 돌린다(REQ-PERF-007, plan.md 감사 N1).
 */
export async function runEdits(
  editor: PerfEditor,
  target: EditTarget,
  { clock, signal }: Timing,
): Promise<EditOutcome> {
  const { tableId, position } = target;
  const total = EDIT_WARMUP + EDIT_SAMPLES;
  let applied = 0;

  /** 한 표본: 호출부터 두 프레임 뒤까지 잰 뒤 쉰다. 멈춰야 하면 null */
  const sample = async (act: () => void): Promise<number | null> => {
    const t0 = clock.now();
    act();
    await clock.nextFrame();
    await clock.nextFrame();
    const ms = clock.now() - t0;
    if (signal.aborted || !(await waitFrames(clock, EDIT_GAP_FRAMES, signal))) return null;
    return ms;
  };
  const run = async (command: (i: number) => Parameters<PerfEditor['execute']>[0]) => {
    const samples: number[] = [];
    for (let i = 0; i < total; i++) {
      const ms = await sample(() => {
        const result = editor.execute(command(i));
        if (!result.ok) throw new Rejected(result.reason.code);
        applied += 1;
      });
      if (ms === null) return null;
      if (i >= EDIT_WARMUP) samples.push(ms);
    }
    return latencyStats(samples);
  };

  try {
    // 테이블 왼쪽 위에서 40 px 여백을 두고 배율 1로 본다(bench/engine-device 편집 시나리오와 같은 화면)
    editor.setViewport({ x: position.x - 40, y: position.y - 40, zoom: 1 });
    if (!(await waitFrames(clock, SETTLE_FRAMES, signal))) return { kind: 'cancelled' };
    // @MX:NOTE: [AUTO] 테이블 드래그는 위치 명령으로 잰다(결정 D9) — 합성 포인터 이벤트 재생은 캔버스 픽셀 맞히기에 기대야 한다.
    const move = await run((i) => ({
      type: 'updateTable',
      tableId,
      set: { position: { x: position.x + (i % 2 === 0 ? MOVE_OFFSET : 0), y: position.y } },
    }));
    if (!move) return { kind: 'cancelled' };
    const addColumn = await run((i) => ({
      type: 'addColumn',
      tableId,
      column: probeColumn(tableId, i),
    }));
    if (!addColumn) return { kind: 'cancelled' };
    const undoSamples: number[] = [];
    for (let i = 0; i < total; i++) {
      const ms = await sample(() => {
        editor.undo();
        applied -= 1;
      });
      if (ms === null) return { kind: 'cancelled' };
      if (i >= EDIT_WARMUP) undoSamples.push(ms);
    }
    return { kind: 'done', move, addColumn, undo: latencyStats(undoSamples) };
  } catch (error) {
    if (error instanceof Rejected) return { kind: 'failed', code: error.code };
    throw error;
  } finally {
    for (; applied > 0; applied--) editor.undo();
  }
}

// ── 자동 배치 ────────────────────────────────────────────────────────────────────────────────

export type LayoutOutcome =
  | { readonly kind: 'done'; readonly ms: number }
  | { readonly kind: 'timedout' }
  | { readonly kind: 'cancelled' };

// @MX:WARN: [AUTO] 시간 제한 경로 — relayout은 아무것도 돌려주지 않고, 버려진 결과·적용할 테이블 없음 등은 change를 내지 않는다.
// @MX:REASON: plan.md R3. 시간 제한이 없으면 측정이 끝나지 않는다. 시간 제한·무효 뒤 늦게 오는 배치는 되돌릴 수 없으므로 상태 기계가 새 불러오기까지 측정을 막는다.
/** 자동 배치: change 구독 → relayout('all') → 첫 change까지의 시간, 성공하면 실행 취소. 시간 제한이면 'timedout' */
export function runAutoLayout(
  editor: PerfEditor,
  { clock, signal }: Timing,
): Promise<LayoutOutcome> {
  if (signal.aborted) return Promise.resolve({ kind: 'cancelled' });
  return new Promise((resolve) => {
    const finish = (outcome: LayoutOutcome): void => {
      off();
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      resolve(outcome);
    };
    const onAbort = (): void => finish({ kind: 'cancelled' });
    const t0 = clock.now();
    const off = editor.on('change', () => {
      finish({ kind: 'done', ms: clock.now() - t0 });
      // 구독을 끊은 뒤 되돌린다: 실행 취소가 내는 change는 이 측정에 들어오지 않는다
      editor.undo();
    });
    const timer = setTimeout(() => finish({ kind: 'timedout' }), LAYOUT_TIMEOUT_MS);
    signal.addEventListener('abort', onAbort);
    editor.relayout('all');
  });
}

// ── 화면 갱신 간격 ────────────────────────────────────────────────────────────────────────────

/** 쉬는 REFRESH_FRAMES개 프레임 간격의 중앙값. 멈추면 null(페이지가 다시 보일 때 다시 잰다) */
export async function measureRefreshInterval({ clock, signal }: Timing): Promise<number | null> {
  const times: number[] = [];
  for (let i = 0; i <= REFRESH_FRAMES; i++) {
    times.push(await clock.nextFrame());
    if (signal.aborted) return null;
  }
  return refreshInterval(times);
}
