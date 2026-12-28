// 엔진 풀과 동시 엔진 상한 (SPEC-UI-001 design.md §6.2 전이표, D-10, REQ-UI-015·016, 결정 O8).
// DOM을 모르는 상태 기계다. 부착·분리·덮개는 드라이버(render-blocks.ts)가 하고, 이 모듈은 언제 무엇을 할지만 정한다.
// 모듈 최상위에는 상수와 함수 정의만 둔다(Node import 안전).

/** 블록 상태(design.md §6.2). unsupported는 결정 O8(WebGL2 미지원: 원문을 보이고 상한 계산에서 뺀다) */
export type BlockState = 'pending' | 'attached' | 'restoring' | 'detached' | 'unsupported';

// @MX:NOTE: [AUTO] 동시 엔진 상한 기본 6(SPEC-CORE-001 plan.md P4, NC-07)과 복원 대기 시간 상한 기본 5초(D-10). 둘 다 호스트가 바꿀 수 있다
export const DEFAULT_MAX_ENGINES = 6;
export const DEFAULT_RESTORE_TIMEOUT_MS = 5000;

/** 풀이 부르는 DOM 쪽 동작 */
export interface PoolDriver<B> {
  /** 새 엔진을 붙인다. WebGL2 미지원(엔진이 안내 문구만 둠)이면 false */
  attach(block: B): boolean;
  /** 엔진을 뗀다: 정지 이미지·스키마·화면 위치를 보관하고 release()를 부른 뒤 분리 표시를 한다 */
  detach(block: B): void;
  /** 복원 대기 덮개를 건다(정지 이미지, 없으면 원문) */
  cover(block: B): void;
  /** 덮개를 걷는다 */
  uncover(block: B): void;
}

/** 복원 대기 타이머(시험에서 손으로 돌린다) */
export interface PoolTimers {
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

export interface EnginePoolOptions<B> {
  readonly driver: PoolDriver<B>;
  /** 동시 엔진 상한(기본 6) */
  readonly maxEngines?: number;
  /** 복원 대기 시간 상한 ms(기본 5000) */
  readonly restoreTimeoutMs?: number;
  /** 기본은 globalThis.setTimeout·clearTimeout */
  readonly timers?: PoolTimers;
}

export interface EnginePool<B> {
  /** 블록을 pending으로 더한다(같은 블록은 한 번만) */
  add(block: B): void;
  /** 블록을 뺀다. 대기 타이머를 지운다. 엔진 해제는 부른 쪽이 한다 */
  delete(block: B): void;
  /** 보이는지(IntersectionObserver 판정)를 바꾼다. 보이지 않게 되면 시간 초과 표시를 지운다 */
  setVisible(block: B, visible: boolean): void;
  /**
   * 상한 순위를 다시 세워 떼고 붙인다. 떼기를 모두 마친 뒤 붙이고, 붙이기는 maxAttach번까지만 한다.
   * 남은 붙이기가 있으면 true(다음 프레임에 다시 부른다)
   */
  rank(distance: (block: B) => number, maxAttach?: number): boolean;
  /** 엔진의 컨텍스트 손실 알림 */
  contextLost(block: B): void;
  /** 엔진의 컨텍스트 복원 알림 */
  contextRestored(block: B): void;
  state(block: B): BlockState | undefined;
  /** 복원 대기 시간 상한을 넘어 떼어 둔 블록인가(화면에 계속 있는 동안 다시 붙이지 않는다) */
  timedOut(block: B): boolean;
  /** 엔진을 가진 블록 수(attached + restoring) */
  engineCount(): number;
  /** 모든 타이머를 지우고 이후 호출을 무시한다 */
  dispose(): void;
}

interface Entry {
  state: BlockState;
  visible: boolean;
  timedOut: boolean;
  timer: unknown;
  order: number;
}

const hasEngine = (s: BlockState): boolean => s === 'attached' || s === 'restoring';

// @MX:ANCHOR: [AUTO] 엔진 풀 — 부착·분리 결정의 유일한 자리(renderErdBlocks의 IntersectionObserver·스크롤·손실 알림·updateBlock이 모두 여기로 온다)
// @MX:REASON: 동시 엔진 상한(P4)과 복원 대기 시간 상한(D-10)을 지키는 곳이 여기 하나여야 어느 순간에도 엔진 수가 상한을 넘지 않는다. 떼기 → 붙이기 순서를 바꾸면 상한을 잠깐 넘는다
export function createEnginePool<B>(options: EnginePoolOptions<B>): EnginePool<B> {
  const { driver } = options;
  const maxEngines = options.maxEngines ?? DEFAULT_MAX_ENGINES;
  const restoreTimeoutMs = options.restoreTimeoutMs ?? DEFAULT_RESTORE_TIMEOUT_MS;
  const timers: PoolTimers = options.timers ?? {
    set: (fn, ms) => globalThis.setTimeout(fn, ms),
    clear: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
  };
  const entries = new Map<B, Entry>();
  let nextOrder = 0;
  let disposed = false;

  const clearTimer = (entry: Entry): void => {
    if (entry.timer !== undefined) timers.clear(entry.timer);
    entry.timer = undefined;
  };

  const detach = (block: B, entry: Entry): void => {
    clearTimer(entry);
    entry.state = 'detached';
    driver.detach(block);
  };

  return {
    add(block) {
      if (disposed || entries.has(block)) return;
      entries.set(block, {
        state: 'pending',
        visible: false,
        timedOut: false,
        timer: undefined,
        order: nextOrder++,
      });
    },
    delete(block) {
      const entry = entries.get(block);
      if (!entry) return;
      clearTimer(entry);
      entries.delete(block);
    },
    setVisible(block, visible) {
      const entry = entries.get(block);
      if (!entry) return;
      entry.visible = visible;
      // design.md §6.2: detached(시간 초과 표시) + 화면 밖으로 나감 → 표시를 지운다
      if (!visible) entry.timedOut = false;
    },
    rank(distance, maxAttach = Infinity) {
      if (disposed) return false;
      // 보이는 블록(미지원 제외)을 화면 가운데에 가까운 순으로 세운다. 같은 거리면 문서 순서
      const ranked = [...entries]
        .filter(([, e]) => e.visible && e.state !== 'unsupported')
        .map(([block, e]) => ({ block, e, d: distance(block) }))
        .sort((a, b) => a.d - b.d || a.e.order - b.e.order);
      const keep = new Set(ranked.slice(0, maxEngines).map((r) => r.block));
      // 1. 떼기: 화면 밖이거나 상한 순위 밖인 엔진(restoring 포함)
      for (const [block, e] of entries) {
        if (hasEngine(e.state) && !keep.has(block)) detach(block, e);
      }
      // 2. 붙이기: 순위 안의 엔진 없는 블록. 시간 초과 블록은 자리만 차지한다. 미지원으로 끝나면 자리를 다음 블록에 넘긴다
      let slots = 0;
      let attaches = 0;
      let more = false;
      for (const { block, e } of ranked) {
        if (slots >= maxEngines) break;
        if (e.state === 'unsupported') continue;
        if (hasEngine(e.state) || e.timedOut) {
          slots++;
          continue;
        }
        if (attaches >= maxAttach) {
          more = true;
          slots++;
          continue;
        }
        attaches++;
        if (driver.attach(block)) {
          e.state = 'attached';
          slots++;
        } else {
          e.state = 'unsupported';
        }
      }
      return more;
    },
    contextLost(block) {
      const entry = entries.get(block);
      if (!entry || entry.state !== 'attached') return;
      entry.state = 'restoring';
      driver.cover(block);
      entry.timer = timers.set(() => {
        entry.timer = undefined;
        if (entry.state !== 'restoring') return;
        entry.timedOut = true;
        detach(block, entry);
      }, restoreTimeoutMs);
    },
    contextRestored(block) {
      const entry = entries.get(block);
      if (!entry || entry.state !== 'restoring') return;
      clearTimer(entry);
      entry.state = 'attached';
      driver.uncover(block);
    },
    state: (block) => entries.get(block)?.state,
    timedOut: (block) => entries.get(block)?.timedOut ?? false,
    engineCount() {
      let n = 0;
      for (const e of entries.values()) if (hasEngine(e.state)) n++;
      return n;
    },
    dispose() {
      disposed = true;
      for (const e of entries.values()) clearTimer(e);
      entries.clear();
    },
  };
}
