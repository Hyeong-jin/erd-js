// WebGL2 미지원 안내 (SPEC-ENGINE-001 T-057, design.md §8, REQ-ENG-010, AC-ENG-010).
// WebGL2 컨텍스트를 만들 수 없으면(getContext가 null을 돌려주든 예외를 던지든) 호스트로 예외를 내지 않고
// 컨테이너에 안내 문구 요소 하나를 둔다. 엔진은 상호작용 없이 대기하고 headless 기능은 그대로 쓸 수 있다(create-erd.ts).
// 모듈 최상위에는 상수와 함수 정의만 둔다. 브라우저 객체는 함수 인자로만 받는다(REQ-ENG-024).
import { createWebGL2Context } from './context.js';
import { effectiveDepthBits } from './stacking.js';

/** 안내 문구 (REQ-ENG-010) */
export const UNSUPPORTED_TEXT = '이 브라우저에서는 표시할 수 없습니다';

/** WebGL2 컨텍스트를 만든다. 지원하지 않거나 만들다 예외가 나면 null(예외를 밖으로 내지 않는다) */
export function createWebGL2ContextSafe(canvas: HTMLCanvasElement): WebGL2RenderingContext | null {
  try {
    return createWebGL2Context(canvas);
  } catch {
    return null;
  }
}

// @MX:NOTE: [AUTO] 깊이 버퍼 비트 수 판정 — 16 미만이면 층(D-24)을 지킬 수 없어 WebGL2 미지원과 같은 안내 경로(createErd가 부른다)
/**
 * 테이블별 층을 지킬 수 있는 깊이 버퍼인가(M9 design.md §3.7 "깊이 비트가 모자랄 때"). DEPTH_BITS가 16 미만(0 포함)이면 false라
 * WebGL2를 만들 수 없는 환경과 같은 미지원 안내 경로로 간다(REQ-ENG-010). 숫자를 돌려주지 않는 컨텍스트(시험용 가짜)는 true
 */
export function supportsTableLayers(gl: WebGL2RenderingContext): boolean {
  try {
    const bits = gl.getParameter(gl.DEPTH_BITS) as unknown;
    return typeof bits !== 'number' || effectiveDepthBits(bits) !== null;
  } catch {
    return false;
  }
}

export interface UnsupportedNotice {
  readonly element: HTMLElement;
  /** 문구 요소를 뗀다. 여러 번 불러도, 호스트가 먼저 떼어 냈어도 예외가 없다 */
  remove(): void;
}

/** 컨테이너에 안내 문구 요소를 붙인다 */
export function mountUnsupportedNotice(container: HTMLElement): UnsupportedNotice {
  const element = container.ownerDocument.createElement('div');
  element.textContent = UNSUPPORTED_TEXT;
  container.appendChild(element);
  let attached = true;
  return {
    element,
    remove() {
      if (!attached) return;
      attached = false;
      try {
        container.removeChild(element);
      } catch {
        // 호스트가 이미 떼어 냈다. 해제는 예외를 내지 않는다(REQ-ENG-025)
      }
    },
  };
}
