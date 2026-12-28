// 패닝·확대 시나리오의 화면 단계 (SPEC-SITE-002 REQ-PERF-006, plan.md §D.3).
// bench/engine-device/src/page.ts의 전체 보기 패닝·확대 시나리오와 같은 식이다(그 모듈은 import하지 않는다). 순수 함수다.

/** 화면 상태(월드 좌표의 왼쪽 위와 배율) */
export interface ViewportStep {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
}

/** 한 시퀀스의 측정 프레임 수이자 한 주기의 길이(60 Hz에서 4초) */
export const SCENARIO_FRAMES = 240;

/** 패닝: 전체 보기 배율·y를 지키고 x를 화면 너비의 1/4(월드 단위)만큼 사인 한 주기로 흔든다 */
export function panSteps(
  fit: ViewportStep,
  width: number,
  frames = SCENARIO_FRAMES,
): ViewportStep[] {
  const reach = (0.25 * width) / fit.zoom;
  return Array.from({ length: frames }, (_, i) => ({
    x: fit.x + reach * Math.sin((2 * Math.PI * i) / frames),
    y: fit.y,
    zoom: fit.zoom,
  }));
}

/**
 * 확대·축소: 전체 보기 가운데를 고정하고 배율을 전체 보기 ↔ 1 사이에서 로그 비율로 오간다.
 * s = (1 − cos(2πi/frames)) / 2, 배율 = fit^(1−s) (= exp(ln fit × (1−s))). 첫 단계는 전체 보기 배율 그대로다.
 */
export function zoomSteps(
  fit: ViewportStep,
  width: number,
  height: number,
  frames = SCENARIO_FRAMES,
): ViewportStep[] {
  const cx = fit.x + width / 2 / fit.zoom;
  const cy = fit.y + height / 2 / fit.zoom;
  return Array.from({ length: frames }, (_, i) => {
    const s = (1 - Math.cos((2 * Math.PI * i) / frames)) / 2;
    const zoom = fit.zoom ** (1 - s);
    return { x: cx - width / 2 / zoom, y: cy - height / 2 / zoom, zoom };
  });
}
