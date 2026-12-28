// @erd-js/core/image — 다이어그램을 PNG로 만드는 진입점(2026-12-24). 엔진(루트)은 이 진입점을 import하지 않고, 내장 UI의 파일 메뉴는
// 누를 때만 동적 import()로 싣는다. VS Code 확장도 같은 함수를 쓴다. 모듈 최상위에서는 DOM 전역을 쓰지 않는다
export {
  captureImage,
  ImageError,
  type CaptureRequest,
  type CapturedImage,
  type ImageErrorCode,
} from './capture.js';
export { areaTargets, type ImageTarget } from './plan.js';
