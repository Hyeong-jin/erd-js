// @erd-js/core — 루트 진입점 (design.md §2).
// headless 기능(model, layout)을 다시 내보낸다. YAML 어댑터는 호스트가 등록하는 서브패스라 내보내지 않는다 (plan.md P5, NC-08).
// SPEC-ENGINE-001이 엔진 진입점 createErd를 더한다(브라우저 API는 createErd 호출 뒤에만 쓴다, REQ-ENG-024).
export * from './model/index.js';
// @MX:NOTE: [AUTO] 루트 공개 API 고정 — /layout은 기준 커밋(9582454)과 같은 이름만 명시해 다시 내보낸다.
// 새 /layout 함수(layoutDocument, patchErdPositions 등)는 여기에 넣지 않는다(루트 번들 예산, REQ-LAY-013, plan.md R1).
// @MX:SPEC: SPEC-LAYOUT-001
// 값은 /layout 진입 파일(layout/index.ts)이 아니라 각 모듈에서 가져온다: 진입 파일을 거치면 /layout 전용 모듈(Pretendard 폭 표
// text-advance.ts, headless 함수)이 루트와 함께 쓰는 청크에 들어간다(SPEC-LAYOUT-001 R11, design.md §14.2 원본 목록 확인)
export { DEFAULT_LAYOUT_BUDGETS } from './layout/budget.js';
export { buildLayoutInput, estimateTableSize } from './layout/input.js';
export { baselineGridLayout } from './layout/grid.js';
export { layoutPending, layoutSchema, layoutSelection, layoutTables } from './layout/layout.js';
export { applyAutoLayout, relayoutCommand } from './layout/store.js';
export type {
  BudgetName,
  LayoutBudgets,
  StageBudgetName,
  LayoutInput,
  LayoutInputOptions,
  TableSize,
  TableSizeProvider,
  ComponentRecord,
  LayoutOptions,
  LayoutPath,
  LayoutReason,
  LayoutResult,
  LayoutTimings,
  SchemaLayoutOptions,
  StageTimes,
  AutoLayoutOutcome,
} from './layout/index.js';
export { createErd } from './editor/create-erd.js';
export type {
  CreateErdOptions,
  ErdEditor,
  ErdUiAttach,
  FocusChangeListener,
  FocusLevel,
  FocusValue,
} from './editor/create-erd.js';
// SPEC-UI-003 개정 E9: 칸 편집 타입 셋(getCellRect 반환값, 칸 이름, editrequest 값)도 루트에서 가져올 수 있다
export type { CellField, CellRect, EditRequest } from './editor/types.js';
// SPEC-UI-005: getContentBounds 반환값과 보기 여백 타입도 루트에서 가져올 수 있다
export type { ViewInsets, WorldRect } from './editor/types.js';
// SPEC-EDIT-001: beginTransaction이 돌려주는 편집 묶음 손잡이 타입
export type { EditTransaction } from './editor/types.js';
// SPEC-CANVAS-001 K17: 편집 도구 이름(getTool·setTool·toolchange 값)
export type { Tool } from './interaction/canvas-object.js';
export type { LowEndOption } from './render/context.js';
export { DEFAULT_KEYMAP } from './interaction/shortcuts.js';
export type { KeyAction, Keymap, KeymapOverrides } from './interaction/shortcuts.js';
