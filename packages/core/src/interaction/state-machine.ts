// 입력 상태 기계 (SPEC-ENGINE-001 T-034, design.md §6.1, D-5, REQ-ENG-013·014·015).
// 순수 계산이다: 상태와 입력 하나를 받아 다음 상태와 효과 목록을 돌려준다. DOM·저장소·화면 상태를 건드리지 않는다.
// 상태: idle → (빈 곳 왼쪽 드래그) marquee, (요소 드래그) dragging, (컬럼 행 가장자리) connecting, (컬럼 행 손잡이) reordering,
//       (스페이스+드래그, 가운데 버튼, emptyAreaDrag=pan의 빈 곳) panning.
// 각 상태는 끝날 때 명령 하나를 실행하게 하거나(드래그·연결·순서 변경), 모델을 바꾸지 않는다(영역 선택·이동).
// 명령 실행·선택 반영은 효과를 받는 쪽(controller.ts)이 한다.

/** 화면 좌표(캔버스 왼쪽 위 기준 CSS px) */
export interface Point {
  readonly x: number;
  readonly y: number;
}

/** 누른 위치의 요소. column.zone: 본문(body), 손잡이(handle, 순서 변경) */
export type PointerTarget =
  | { readonly kind: 'empty' }
  | { readonly kind: 'table'; readonly tableId: string }
  | {
      readonly kind: 'column';
      readonly tableId: string;
      readonly columnId: string;
      readonly zone: 'body' | 'handle';
    }
  /** 테이블 옆 연결 손잡이(SPEC-REL-001 REQ-REL-011). 끌면 그 테이블이 부모인 관계를 만든다 */
  | {
      readonly kind: 'connect';
      readonly tableId: string;
      readonly side: 1 | -1;
      /** 부채꼴에서 누른 관계 종류(connect.ts CONNECT_PRESETS). 손잡이 자체를 눌렀으면 없다 */
      readonly preset?: string;
    }
  | { readonly kind: 'relationship'; readonly relationshipId: string }
  | { readonly kind: 'group'; readonly groupId: string }
  /** 캔버스 물건(SPEC-CANVAS-001 §4.2). 끌면 옮긴다 */
  | { readonly kind: 'canvasObject'; readonly objectId: string }
  /** 고른 물건 하나의 크기 손잡이(§4.3). 끌면 크기를 바꾼다 */
  | {
      readonly kind: 'canvasHandle';
      readonly objectId: string;
      /** 상자 크기 손잡이 8개, 선 끝 손잡이 from·to(M6) */
      readonly handle: 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'from' | 'to';
    }
  /**
   * 선택된 관계 하나의 재연결 손잡이(SPEC-REL-001 REQ-REL-015). 끌면 연결 드래그와 같은 상태(connecting)다.
   * under는 손잡이 아래의 요소: 문턱 안에서 놓으면(끌지 않은 누름) under를 누르고 클릭한 것과 같다(줄기 순환·선택이 손잡이에 막히지 않게)
   */
  | {
      readonly kind: 'reconnect';
      readonly relationshipId: string;
      /** 재연결하는 끝, 또는 통로 손잡이(lane, SPEC-REL-001 REQ-REL-020: 끌면 통로 거리를 고친다) */
      readonly end: 'parent' | 'child' | 'lane';
      /** 통로 손잡이의 구간: 5선분 경로의 1 부모 쪽 세로, 2 가운데 가로, 3 자식 쪽 세로. 세로 선분이 하나인 경로면 0 */
      readonly segment?: number | undefined;
      readonly under: PointerTarget;
    };

export type InputEvent =
  | {
      readonly type: 'down';
      readonly point: Point;
      /** 0 왼쪽, 1 가운데, 2 오른쪽 */
      readonly button: number;
      readonly target: PointerTarget;
      readonly shift: boolean;
      /** 스페이스를 누르고 있는가 */
      readonly space: boolean;
    }
  | { readonly type: 'move'; readonly point: Point }
  | { readonly type: 'up'; readonly point: Point }
  /** 진행 중 동작 취소(Escape, pointercancel) */
  | { readonly type: 'cancel' };

export interface MachineOptions {
  /** 빈 곳 왼쪽 드래그의 뜻. 기본은 영역 선택(D-5), 호스트 옵션으로 화면 이동 */
  readonly emptyAreaDrag: 'marquee' | 'pan';
}

export type InputState =
  | { readonly mode: 'idle' }
  | {
      readonly mode: 'marquee';
      readonly origin: Point;
      readonly current: Point;
      readonly additive: boolean;
      /** 문턱을 넘었는가(넘기 전에 놓으면 빈 곳 클릭) */
      readonly started: boolean;
    }
  | {
      readonly mode: 'dragging';
      readonly origin: Point;
      readonly current: Point;
      readonly target: PointerTarget;
      readonly shift: boolean;
      readonly started: boolean;
    }
  | {
      readonly mode: 'reordering';
      readonly origin: Point;
      readonly current: Point;
      readonly target: PointerTarget;
    }
  | {
      readonly mode: 'connecting';
      readonly origin: Point;
      readonly current: Point;
      readonly target: PointerTarget;
      /** 연결 문턱(3 CSS px)을 넘었는가. 넘기 전에 놓으면 아무 효과도 없다(SPEC-REL-001 REQ-REL-011, U-B1) */
      readonly started: boolean;
      /** 누를 때 Shift였는가(재연결 손잡이를 끌지 않고 놓으면 아래 요소의 클릭으로 쓴다) */
      readonly shift?: boolean;
    }
  | {
      readonly mode: 'panning';
      readonly origin: Point;
      readonly current: Point;
      /** 빈 곳에서 시작한 이동이면 움직이지 않고 놓을 때 빈 곳 클릭으로 본다 */
      readonly clickTarget: PointerTarget | null;
      readonly moved: boolean;
    };

export type InputEffect =
  /** 요소를 눌렀다(누를 때 선택을 바꾼다) */
  | { readonly type: 'press'; readonly target: PointerTarget; readonly shift: boolean }
  /** 문턱 안에서 놓았다 */
  | { readonly type: 'click'; readonly target: PointerTarget; readonly shift: boolean }
  | {
      readonly type: 'marquee' | 'marqueeEnd';
      readonly origin: Point;
      readonly current: Point;
      readonly additive: boolean;
    }
  | { readonly type: 'marqueeCancel' }
  | {
      readonly type: 'dragStart' | 'dragMove' | 'dragEnd';
      readonly target: PointerTarget;
      readonly origin: Point;
      readonly current: Point;
    }
  | { readonly type: 'dragCancel'; readonly target: PointerTarget }
  /** 화면 이동량(CSS px, 앞 위치 기준) */
  | { readonly type: 'pan'; readonly dx: number; readonly dy: number }
  | {
      readonly type: 'connectEnd' | 'reorderEnd';
      readonly target: PointerTarget;
      readonly origin: Point;
      readonly current: Point;
    };

export interface Transition {
  readonly state: InputState;
  readonly effects: readonly InputEffect[];
}

// @MX:NOTE: [AUTO] 클릭과 드래그를 가르는 문턱 3 CSS px. 문턱 안에서 놓으면 클릭(선택), 넘으면 드래그·영역 선택
export const DRAG_THRESHOLD_PX = 3;

export const IDLE: InputState = { mode: 'idle' };

const NONE: readonly InputEffect[] = [];

const beyond = (a: Point, b: Point): boolean =>
  Math.hypot(b.x - a.x, b.y - a.y) > DRAG_THRESHOLD_PX;

/** 누른 곳에서 시작할 상태와 효과 */
function begin(event: Extract<InputEvent, { type: 'down' }>, options: MachineOptions): Transition {
  const { point, target, shift } = event;
  if (event.button === 1 || (event.button === 0 && event.space)) {
    return {
      state: { mode: 'panning', origin: point, current: point, clickTarget: null, moved: false },
      effects: NONE,
    };
  }
  if (event.button !== 0) return { state: IDLE, effects: NONE };
  if (target.kind === 'empty') {
    if (options.emptyAreaDrag === 'pan') {
      return {
        state: {
          mode: 'panning',
          origin: point,
          current: point,
          clickTarget: target,
          moved: false,
        },
        effects: NONE,
      };
    }
    return {
      state: { mode: 'marquee', origin: point, current: point, additive: shift, started: false },
      effects: NONE,
    };
  }
  if (target.kind === 'reconnect' || target.kind === 'connect') {
    return {
      state: { mode: 'connecting', started: false, origin: point, current: point, target, shift },
      effects: NONE,
    };
  }
  if (target.kind === 'column' && target.zone !== 'body') {
    return {
      state: {
        mode: 'reordering',
        origin: point,
        current: point,
        target,
      },
      effects: NONE,
    };
  }
  return {
    state: { mode: 'dragging', origin: point, current: point, target, shift, started: false },
    effects: [{ type: 'press', target, shift }],
  };
}

/** 관계선은 끌어도 옮길 것이 없다(누르기·클릭만) */
const draggable = (target: PointerTarget): boolean => target.kind !== 'relationship';

// @MX:ANCHOR: [AUTO] 입력 상태 기계 진입점 — 포인터 입력(controller), 선택·드래그·영역 선택·화면 이동, M2b 연결·순서 변경, 시험이 모두 이 함수를 거친다
// @MX:REASON: plan.md §H가 지정한 상호작용 진입점. 상태 전이 규칙(D-5 빈 곳 드래그 = 영역 선택, 문턱, 취소)이 여기서만 정해진다
/** 상태와 입력 하나 → 다음 상태와 효과 */
export function transition(
  state: InputState,
  event: InputEvent,
  options: MachineOptions,
): Transition {
  if (event.type === 'down') {
    return state.mode === 'idle' ? begin(event, options) : { state, effects: NONE };
  }
  if (state.mode === 'idle') return { state, effects: NONE };

  if (event.type === 'cancel') {
    if (state.mode === 'dragging' && state.started) {
      return { state: IDLE, effects: [{ type: 'dragCancel', target: state.target }] };
    }
    if (state.mode === 'marquee' && state.started) {
      return { state: IDLE, effects: [{ type: 'marqueeCancel' }] };
    }
    return { state: IDLE, effects: NONE };
  }

  const point = event.point;
  switch (state.mode) {
    case 'panning': {
      const dx = point.x - state.current.x;
      const dy = point.y - state.current.y;
      if (event.type === 'up') {
        const click =
          state.clickTarget !== null && !state.moved && !beyond(state.origin, point)
            ? [{ type: 'click', target: state.clickTarget, shift: false } as const]
            : NONE;
        return { state: IDLE, effects: click };
      }
      if (dx === 0 && dy === 0) return { state, effects: NONE };
      return {
        state: { ...state, current: point, moved: state.moved || beyond(state.origin, point) },
        effects: [{ type: 'pan', dx, dy }],
      };
    }
    case 'marquee': {
      const started = state.started || beyond(state.origin, point);
      if (event.type === 'up') {
        if (!started) {
          return {
            state: IDLE,
            effects: [{ type: 'click', target: { kind: 'empty' }, shift: state.additive }],
          };
        }
        return {
          state: IDLE,
          effects: [
            { type: 'marqueeEnd', origin: state.origin, current: point, additive: state.additive },
          ],
        };
      }
      const next = { ...state, current: point, started };
      if (!started) return { state: next, effects: NONE };
      return {
        state: next,
        effects: [
          { type: 'marquee', origin: state.origin, current: point, additive: state.additive },
        ],
      };
    }
    case 'dragging': {
      const { target, origin } = state;
      const canDrag = draggable(target);
      const started = canDrag && (state.started || beyond(origin, point));
      if (event.type === 'up') {
        if (!started)
          return { state: IDLE, effects: [{ type: 'click', target, shift: state.shift }] };
        return { state: IDLE, effects: [{ type: 'dragEnd', target, origin, current: point }] };
      }
      const next = { ...state, current: point, started };
      if (!started) return { state: next, effects: NONE };
      const effects: InputEffect[] = [];
      if (!state.started) effects.push({ type: 'dragStart', target, origin, current: origin });
      effects.push({ type: 'dragMove', target, origin, current: point });
      return { state: next, effects };
    }
    case 'connecting': {
      // 연결 문턱: 넘기 전에 놓으면 효과 없음(누르기만 해도 관계가 생기지 않게, SPEC-REL-001 REQ-REL-011 U-B1)
      const started = state.started || beyond(state.origin, point);
      if (event.type === 'up') {
        if (!started) {
          // 재연결 손잡이를 끌지 않고 놓으면 손잡이 아래 요소를 클릭한 것과 같다(연결 손잡이는 지금처럼 효과 없음)
          if (state.target.kind !== 'reconnect') return { state: IDLE, effects: NONE };
          const { under } = state.target;
          const shift = state.shift ?? false;
          return {
            state: IDLE,
            effects: [
              { type: 'press', target: under, shift },
              { type: 'click', target: under, shift },
            ],
          };
        }
        return {
          state: IDLE,
          effects: [
            { type: 'connectEnd', target: state.target, origin: state.origin, current: point },
          ],
        };
      }
      return { state: { ...state, current: point, started }, effects: NONE };
    }
    case 'reordering': {
      if (event.type === 'up') {
        return {
          state: IDLE,
          effects: [
            {
              type: 'reorderEnd',
              target: state.target,
              origin: state.origin,
              current: point,
            },
          ],
        };
      }
      return { state: { ...state, current: point }, effects: NONE };
    }
  }
}
