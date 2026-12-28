// 그리기 일정 (SPEC-ENGINE-001 T-013, design.md §3.2, REQ-ENG-003).
// 상태 비트 다섯 개 중 하나라도 켜지면 requestAnimationFrame을 한 번만 건다. 모두 꺼지면 걸지 않는다.
// 프레임 함수가 남긴 비트(아직 못 만든 글리프, 진행 중 애니메이션)가 있으면 다음 프레임을 다시 건다.
// 모듈 최상위에는 상수와 함수 정의만 둔다. requestAnimationFrame은 호출자가 넘긴다(REQ-ENG-024).

// @MX:NOTE: [AUTO] 상태 비트 다섯 개(design.md §3.2). 모두 꺼지면 프레임을 걸지 않는다(AC-ENG-003: 가만히 있을 때 rAF 0)
export const FRAME_BITS = {
  viewDirty: 1,
  dataDirty: 2,
  glyphPending: 4,
  animating: 8,
  /** 우회 계산이 남음. 이 비트만 켜진 프레임은 계산만 하고 그리지 않는다(SPEC-REL-001 design.md §10.6) */
  routes: 16,
} as const;

export type FrameBit = keyof typeof FRAME_BITS;

export interface FrameSchedulerHost {
  /** requestAnimationFrame. 돌려준 번호는 cancel에 넘긴다 */
  request(callback: () => void): number;
  cancel(id: number): void;
  /** 프레임 하나를 그린다. 받은 값은 이 프레임이 시작될 때 켜져 있던 비트. 계속 켜 둘 비트를 돌려준다 */
  frame(bits: number): readonly FrameBit[];
}

export interface FrameScheduler {
  readonly bits: number;
  /** 프레임이 걸려 있는가 */
  readonly scheduled: boolean;
  invalidate(bit: FrameBit): void;
  /** 그리기를 멈춘다: 걸어 둔 프레임을 취소하고, 다시 시작할 때까지 비트를 모으기만 한다(컨텍스트 손실, T-058) */
  suspend(): void;
  /** 다시 시작한다: 모아 둔 비트가 있으면 프레임을 건다 */
  resume(): void;
  /**
   * 걸어 둔 프레임을 취소하고 지금 한 프레임을 그린다(비트가 없어도). 남길 비트가 있으면 다시 건다.
   * 그렸으면 true, 멈춘 동안·해제 뒤에는 그리지 않고 false (readFrame, REQ-ENG-025)
   */
  drawNow(): boolean;
  /** 걸어 둔 프레임을 취소하고 이후 요청을 무시한다(release) */
  dispose(): void;
}

export function createFrameScheduler(host: FrameSchedulerHost): FrameScheduler {
  let bits = 0;
  let pending: number | null = null;
  let disposed = false;
  let suspended = false;

  const ensure = (): void => {
    if (disposed || suspended || pending !== null || bits === 0) return;
    pending = host.request(run);
  };

  const cancelPending = (): void => {
    if (pending !== null) host.cancel(pending);
    pending = null;
  };

  const draw = (): void => {
    const current = bits;
    bits = 0;
    for (const keep of host.frame(current)) bits |= FRAME_BITS[keep];
    ensure();
  };

  function run(): void {
    pending = null;
    // 취소가 늦어 이미 불린 콜백이어도 멈춘 동안은 그리지 않는다(비트는 그대로 둔다)
    if (disposed || suspended) return;
    draw();
  }

  return {
    get bits() {
      return bits;
    },
    get scheduled() {
      return pending !== null;
    },
    invalidate(bit) {
      if (disposed) return;
      bits |= FRAME_BITS[bit];
      ensure();
    },
    suspend() {
      suspended = true;
      cancelPending();
    },
    resume() {
      suspended = false;
      ensure();
    },
    drawNow() {
      if (disposed || suspended) return false;
      cancelPending();
      draw();
      return true;
    },
    dispose() {
      disposed = true;
      cancelPending();
      bits = 0;
    },
  };
}
