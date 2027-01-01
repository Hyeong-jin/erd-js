// @erd-js/core/ui — 내장 UI 진입점 (SPEC-UI-001 design.md §1·§2, REQ-UI-001·002).
// 엔진(@erd-js/core)은 이 진입점을 import하지 않는다. 호스트가 import해 createErd 옵션 ui(erdUi)로 넘기거나 mountUi로 붙인다.
// 그래서 이 진입점을 import하지 않는 호스트 번들에는 UI 코드가 없다(D-3, scripts/bundle-size.mjs가 검사한다).
// 모듈 최상위에서는 DOM 전역을 쓰지 않는다(Node import, REQ-UI-025). 문서는 캔버스 호스트의 ownerDocument에서 얻는다.
export { erdUi, mountUi } from './mount.js';
export { addWingTab, showWingTab } from './wing.js';
// 날개 탭에 내용을 넣는 호스트가 같은 아이콘을 쓰게 한다
export { icon as uiIcon, type IconName as UiIconName } from './icons.js';
export { UI_PART_NAMES } from './types.js';
// 기본 문구 표(한국어). 호스트는 키 이름을 보고 erdUi({ labels: { ... } })로 일부만 바꾼다
export { LABELS as UI_LABELS, type UiLabels } from './labels.js';
export type {
  UiHandle,
  UiHistory,
  UiLayout,
  UiOptions,
  UiPartContext,
  UiPartFactory,
  UiPartName,
  UiPartOption,
  UiSubscribe,
  UiToolbarGroup,
  UiToolPlacement,
  UiWingTab,
} from './types.js';
