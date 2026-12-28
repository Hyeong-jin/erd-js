// 측정 페이지(page.ts, 배포 빌드 묶음)와 진단 묶음(diag.ts, 개발 빌드 묶음)이 함께 쓰는 프레임 재생 도우미 (SPEC-ENGINE-001 T-067).
// 브라우저에서만 돈다. 두 묶음이 각자 한 벌씩 가진다.
import { frameStats, type FrameStats } from './metrics.js';

export interface Viewport {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
}

export const nextFrame = (): Promise<number> => new Promise((r) => requestAnimationFrame(r));

/** n프레임 기다린다(글꼴·글리프 준비, 화면 바꾼 뒤 안정) */
export async function waitFrames(n: number): Promise<void> {
  for (let i = 0; i < n; i++) await nextFrame();
}

/** frames + warmup 프레임 동안 매 프레임 onFrame을 부르고 rAF 시각 간격 통계를 낸다(앞쪽 warmup 프레임은 버림) */
export async function runFrames(
  frames: number,
  warmup: number,
  onFrame: (i: number) => void,
): Promise<FrameStats> {
  const times: number[] = [];
  for (let i = 0; i < frames + warmup + 1; i++) {
    times.push(await nextFrame());
    onFrame(i);
  }
  return frameStats(times, warmup);
}
