// 측정 상태 기계 (SPEC-SITE-002 REQ-PERF-008·013·014·015, plan.md §D.1).
// 상태: idle → preparing → loading → ready → running(측정) → ready, 그리고 invalidated(탭 숨김)·disposed(페이지 정리).
// 순수 전이 함수(transition)와, 그 위에서 활동마다 세대 토큰·취소 신호를 주는 세션(createRunSession)을 둔다.
// 늦게 끝난 활동은 토큰이 맞지 않아 버려진다(apps/showcase/src/page-host.ts의 세대 토큰과 같은 방식).

export const METRICS = ['panzoom', 'edits', 'layout'] as const;
export type Metric = (typeof METRICS)[number];

export type RunPhase =
  'idle' | 'preparing' | 'loading' | 'ready' | 'running' | 'invalidated' | 'disposed';

/** 측정이 끝난 방식. timedout(자동 배치 시간 제한)은 불러온 모델을 낡은 것으로 본다(REQ-PERF-008) */
export type RunOutcome = 'done' | 'failed' | 'timedout';

export interface RunState {
  readonly phase: RunPhase;
  /** 지금(또는 마지막) 활동의 세대 토큰. 새 활동·숨김·정리마다 하나씩 오른다 */
  readonly token: number;
  /** 진행 중이거나 무효가 된 측정. 불러오기는 null */
  readonly metric: Metric | null;
  /** 측정을 시작할 수 있는 불러오기가 있는가(무효·시간 제한으로 낡은 불러오기는 false) */
  readonly runnable: boolean;
}

export type RunEvent =
  | { readonly type: 'load' }
  | { readonly type: 'prepared'; readonly token: number }
  | { readonly type: 'loaded'; readonly token: number }
  | { readonly type: 'loadFailed'; readonly token: number }
  | { readonly type: 'run'; readonly metric: Metric }
  | { readonly type: 'finish'; readonly token: number; readonly outcome: RunOutcome }
  | { readonly type: 'hidden' }
  | { readonly type: 'dispose' };

export const INITIAL_RUN_STATE: RunState = Object.freeze({
  phase: 'idle',
  token: 0,
  metric: null,
  runnable: false,
});

/** 불러오기·측정이 진행 중인 상태(숨김이 무효로 만드는 상태) */
const isActive = (phase: RunPhase): boolean =>
  phase === 'preparing' || phase === 'loading' || phase === 'running';

const canLoad = (phase: RunPhase): boolean =>
  phase === 'idle' || phase === 'ready' || phase === 'invalidated';

// @MX:ANCHOR: [AUTO] 성능 페이지의 모든 상태 변경이 이 전이를 지난다 — 단추 켜고 끄기, 탭 숨김, 늦은 결과 버리기, 정리.
// @MX:REASON: 페이지·실행기·visibilitychange 처리가 함께 쓴다(plan.md §D.1). 규칙을 바꾸면 동시 실행 막기(REQ-PERF-013)와 무효 처리(REQ-PERF-014·008)가 함께 바뀐다.
/**
 * 사건 하나를 적용한 다음 상태. 받아들이지 않거나 무시한 사건은 같은 상태 객체를 그대로 돌려준다.
 * - 불러오기 시작은 idle·ready·invalidated에서만, 측정 시작은 측정 가능한 ready에서만 받는다.
 * - 진행 중(준비·불러오기·측정)에 숨겨지면 invalidated: 결과를 버리고 새 불러오기가 끝날 때까지 측정을 받지 않는다.
 * - 자동 배치가 시간 제한으로 끝나도 새 불러오기 전까지 측정을 받지 않는다.
 * - disposed 뒤에는 아무 사건도 받지 않는다.
 */
export function transition(state: RunState, event: RunEvent): RunState {
  if (state.phase === 'disposed') return state;
  switch (event.type) {
    case 'dispose':
      return { phase: 'disposed', token: state.token + 1, metric: null, runnable: false };
    case 'load':
      return canLoad(state.phase)
        ? { phase: 'preparing', token: state.token + 1, metric: null, runnable: false }
        : state;
    case 'prepared':
      return state.phase === 'preparing' && event.token === state.token
        ? { ...state, phase: 'loading' }
        : state;
    case 'loaded':
      return state.phase === 'loading' && event.token === state.token
        ? { ...state, phase: 'ready', runnable: true }
        : state;
    case 'loadFailed':
      return (state.phase === 'preparing' || state.phase === 'loading') &&
        event.token === state.token
        ? { ...state, phase: 'idle', runnable: false }
        : state;
    case 'run':
      return state.phase === 'ready' && state.runnable
        ? { ...state, phase: 'running', token: state.token + 1, metric: event.metric }
        : state;
    case 'finish':
      return state.phase === 'running' && event.token === state.token
        ? { ...state, phase: 'ready', metric: null, runnable: event.outcome !== 'timedout' }
        : state;
    case 'hidden':
      return isActive(state.phase)
        ? { ...state, phase: 'invalidated', token: state.token + 1, runnable: false }
        : state;
  }
}

export interface RunControls {
  /** 불러오기 단추 */
  readonly load: boolean;
  /** 측정 단추(패닝·확대, 편집, 자동 배치) */
  readonly run: boolean;
}

/** 상태에 따른 단추 켜짐. 진행 중에는 모두 꺼진다(REQ-PERF-013) */
export const controlsFor = (state: RunState): RunControls => ({
  load: canLoad(state.phase),
  run: state.phase === 'ready' && state.runnable,
});

export interface RunSession {
  readonly state: RunState;
  /**
   * 지금 활동의 취소 신호. 불러오기·측정 시작마다 새로 만들고, 진행 중 숨김이나 정리 때 abort한다.
   * 실행기는 이 신호를 보고 멈춘다(편집 측정은 적용한 편집을 되돌린 뒤 멈춘다)
   */
  readonly signal: AbortSignal;
  /** 사건을 적용한다. 받아들였으면 true이고 onChange를 부른다. 결과 전달은 'loaded'·'finish'가 true일 때만 한다 */
  dispatch(event: RunEvent): boolean;
  controls(): RunControls;
  /** 'dispose' 사건과 같다 */
  dispose(): void;
}

/** 상태 기계 세션. onChange는 받아들인 사건마다 새 상태로 불린다(정리 뒤에는 불리지 않는다) */
export function createRunSession(onChange?: (state: RunState) => void): RunSession {
  let state = INITIAL_RUN_STATE;
  let controller = new AbortController();

  const dispatch = (event: RunEvent): boolean => {
    const next = transition(state, event);
    if (next === state) return false;
    state = next;
    // 받아들인 숨김은 진행 중 활동을 무효로 만든 것이고, 정리는 무엇이든 끝낸다: 실행기에 멈추라고 알린다
    if (event.type === 'hidden' || event.type === 'dispose') controller.abort();
    else if (event.type === 'load' || event.type === 'run') controller = new AbortController();
    onChange?.(next);
    return true;
  };

  return {
    get state() {
      return state;
    },
    get signal() {
      return controller.signal;
    },
    dispatch,
    controls: () => controlsFor(state),
    dispose() {
      dispatch({ type: 'dispose' });
    },
  };
}
