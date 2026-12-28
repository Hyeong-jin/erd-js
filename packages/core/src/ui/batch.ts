// 상태 알림을 프레임 하나에 모아 반영한다 (SPEC-UI-001 design.md §1 "알림은 엔진 프레임과 같은 requestAnimationFrame 시점에 모아
// 반영해 레이아웃 계산을 한 프레임에 한 번으로 줄인다"). 부품은 알림을 받으면 표시만 하고(mark), 다음 프레임에 한 번 갱신한다.

/** 부품이 다시 그릴 이유 */
export type BatchFlag = 'selection' | 'model' | 'viewport' | 'theme' | 'focus' | 'hover' | 'layout';

export interface FrameBatch {
  /** 이유를 표시하고 아직 없으면 다음 프레임 하나를 건다 */
  mark(flag: BatchFlag): void;
  /** 걸린 프레임을 기다리지 않고 지금 반영한다(시험·즉시 반영이 필요한 동작) */
  flush(): void;
  /** 걸린 프레임을 취소하고 더는 반영하지 않는다 */
  dispose(): void;
}

// @MX:WARN: [AUTO] 프레임마다 도는 경로 — run 안에서 다시 mark하면 다음 프레임에 한 번 더 돈다(같은 프레임에서 되풀이하지 않는다)
// @MX:REASON: 알림(viewportchange는 애니메이션 중 프레임마다)마다 DOM 레이아웃을 읽고 쓰면 프레임이 끊긴다. 갱신은 프레임당 한 번이어야 한다
/** win이 없거나 requestAnimationFrame이 없으면 setTimeout(0)으로 대신한다 */
export function createFrameBatch(
  win: (Window & typeof globalThis) | null,
  run: (flags: ReadonlySet<BatchFlag>) => void,
): FrameBatch {
  const flags = new Set<BatchFlag>();
  let handle: number | null = null;
  let disposed = false;
  const request = (cb: () => void): number =>
    win?.requestAnimationFrame
      ? win.requestAnimationFrame(cb)
      : (globalThis.setTimeout(cb, 0) as unknown as number);
  const cancel = (id: number): void => {
    if (win?.cancelAnimationFrame) win.cancelAnimationFrame(id);
    else globalThis.clearTimeout(id);
  };
  const flush = (): void => {
    if (handle !== null) cancel(handle);
    handle = null;
    if (disposed || flags.size === 0) return;
    const now = new Set(flags);
    flags.clear();
    run(now);
  };
  return {
    mark(flag) {
      if (disposed) return;
      flags.add(flag);
      if (handle === null) handle = request(flush);
    },
    flush,
    dispose() {
      disposed = true;
      flags.clear();
      if (handle !== null) cancel(handle);
      handle = null;
    },
  };
}
