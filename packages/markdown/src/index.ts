// @erd-js/markdown — 마크다운 연동 진입점 (SPEC-UI-001 design.md §6·§7, REQ-UI-014~016·024).
// 모듈 최상위에는 상수와 함수 정의만 둔다. window·document는 renderErdBlocks를 부른 뒤에만 쓴다(Node import 안전, REQ-UI-025).
// 어댑터는 서브패스(./markdown-it, ./remark)이고 여기서 다시 내보내지 않는다(어댑터만 쓰는 서버 번들에 엔진이 들어오지 않게).
export { renderErdBlocks } from './render-blocks.js';
export type {
  BlockChangeHandler,
  BlockChangeInfo,
  ErdBlocks,
  ErdBlocksActivateOptions,
  ErdBlocksActiveOptions,
  ErdBlocksCache,
  ErdBlocksLabels,
  ErdImageStore,
  RenderErdBlocksOptions,
} from './render-blocks.js';
export { findErdBlocks, RENDERED_ATTR } from './find-blocks.js';
export type { FoundBlock } from './find-blocks.js';
export { DEFAULT_MAX_ENGINES, DEFAULT_RESTORE_TIMEOUT_MS } from './pool.js';
export type { BlockState } from './pool.js';
