// 환경 탐침 (SPEC-SITE-002 REQ-PERF-010·012, plan.md §D.4, 결정 D6).
// 페이지 자신의 탐침 캔버스로 WebGL2 유무와 GPU 이름을 읽고, 읽자마자 컨텍스트를 내놓는다(C5: 브라우저 컨텍스트 한도 8~16개).
// 캔버스 공장을 받아 GPU 없이 시험한다. 선례는 bench/engine-device/src/page.ts probeGpu(그 모듈은 import하지 않는다).

/** WEBGL_debug_renderer_info.UNMASKED_RENDERER_WEBGL 상수 값 */
export const UNMASKED_RENDERER_WEBGL = 0x9246;

/** 탐침에 필요한 WebGL2 컨텍스트의 부분 */
export interface ProbeContext {
  getExtension(name: string): unknown;
  getParameter(parameter: number): unknown;
}

/** 탐침에 필요한 캔버스의 부분 */
export interface ProbeCanvas {
  getContext(contextId: 'webgl2'): ProbeContext | null;
}

export interface EnvironmentInfo {
  /** WebGL2 컨텍스트를 만들 수 있는가. false면 페이지는 모든 불러오기·측정 단추를 끈다(REQ-PERF-012) */
  readonly webgl2: boolean;
  /** 마스킹하지 않은 GPU 이름. 확장이 없거나 빈 값이면 null(화면에는 "사용할 수 없음") */
  readonly renderer: string | null;
  readonly devicePixelRatio: number;
}

interface DebugRendererInfo {
  readonly UNMASKED_RENDERER_WEBGL: number;
}
interface LoseContext {
  loseContext(): void;
}

const documentCanvas = (): ProbeCanvas => document.createElement('canvas');

/** 탐침 캔버스로 환경을 읽는다. 컨텍스트를 만들었으면 읽은 뒤 WEBGL_lose_context로 바로 내놓는다 */
export function probeEnvironment(
  createCanvas: () => ProbeCanvas = documentCanvas,
  devicePixelRatio: number = window.devicePixelRatio,
): EnvironmentInfo {
  const gl = createCanvas().getContext('webgl2');
  if (!gl) return { webgl2: false, renderer: null, devicePixelRatio };
  const info = gl.getExtension('WEBGL_debug_renderer_info') as DebugRendererInfo | null;
  const name = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
  (gl.getExtension('WEBGL_lose_context') as LoseContext | null)?.loseContext();
  return { webgl2: true, renderer: name === '' ? null : name, devicePixelRatio };
}
