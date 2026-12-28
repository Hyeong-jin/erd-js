// 내장 부품 (SPEC-UI-001 design.md §4). M1은 부품마다 바깥 요소만 만들었고 M3가 내용을 채운다.
// 부품마다 바깥 요소 하나(data-erd-part = 부품 이름)를 자리 안에 만든다. 화면에 넣는 문자열은 모두 속성·텍스트 노드로 넣는다
// (HTML 문자열 대입 금지, plan.md §D). 부품은 엔진 공개 API와 상태 구독 함수만 쓴다(REQ-UI-003).
import { createContextMenu } from './context-menu.js';
import { createEditTools } from './edit-tools.js';
import { createInlineEditor } from './inline-editor.js';
import { createInspector } from './inspector.js';
import { createImportExportMenu } from './menu.js';
import { createMinimap } from './minimap.js';
import { createToolbar } from './toolbar.js';
import { createTooltip } from './tooltip.js';
import type { UiPartFactory, UiPartName } from './types.js';
import { createZoomButtons } from './zoom.js';

const BUILTIN: Readonly<Record<UiPartName, UiPartFactory>> = {
  toolbar: createToolbar,
  importExportMenu: createImportExportMenu,
  inspector: createInspector,
  zoomButtons: createZoomButtons,
  minimap: createMinimap,
  editTools: createEditTools,
  tooltip: createTooltip,
  inlineEditor: createInlineEditor,
  contextMenu: createContextMenu,
};

// @MX:NOTE: [AUTO] 내장 부품도 호스트 부품과 같은 생성 계약(자리, 공개 API, 구독, 맥락)을 따른다 — mountUi는 옵션이 true인 부품에 이 함수를 쓴다
/** 내장 부품 생성 함수: 맥락의 부품 이름으로 그 부품을 만든다 */
export const builtinPart: UiPartFactory = (slot, editor, subscribe, context) =>
  BUILTIN[context.part](slot, editor, subscribe, context);
