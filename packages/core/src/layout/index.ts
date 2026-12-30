// @erd-js/core/layout — 자동 배치 진입점 (design.md §2, §9). SPEC-ENGINE-001이 Web Worker 안에서 import한다.
// 모듈 최상위에는 상수와 함수 정의만 둔다. window, document, navigator를 참조하지 않는다 (REQ-CORE-024).
// model 진입점의 코드를 import하지 않는다(타입만). 그래서 /model 번들 크기에 배치 코드가 더해지지 않는다 (plan.md §D.1 M7 번들 메모).
// 예외(SPEC-LAYOUT-001 REQ-LAY-013·014): layoutDocument·patchErdPositions는 탭 자리 도우미(own-property)와 .erd 이름·숫자 쓰기
// 도우미(formats/erd shared·text)를 가져온다. 두 함수는 이 진입점에서만 내보내고 루트(index.ts)는 다시 내보내지 않는다.

export { DEFAULT_LAYOUT_BUDGETS } from './budget.js';
export type { BudgetName, LayoutBudgets, StageBudgetName } from './budget.js';
export { buildLayoutInput, estimateTableSize } from './input.js';
export type {
  LayoutInput,
  LayoutInputOptions,
  TableSize,
  TableSizeOptions,
  TableSizeProvider,
} from './input.js';
// Pretendard 폭 표(SPEC-LAYOUT-001 REQ-LAY-026): 이 진입점에서만 내보낸다. 루트(index.ts)는 다시 내보내지 않는다(R11)
export { PRETENDARD_ADVANCES, headlessTextMeasure } from './text-advance.js';
export { sizeViewOf } from '../render/table-metrics.js';
export type { SizeView, TextMeasure } from '../render/table-metrics.js';
export { baselineGridLayout } from './grid.js';
export { layoutPending, layoutSchema, layoutSelection, layoutTables } from './layout.js';
export type {
  ComponentRecord,
  LayoutOptions,
  LayoutPath,
  LayoutReason,
  LayoutResult,
  LayoutTimings,
  SchemaLayoutOptions,
} from './layout.js';
export type { StageTimes } from './layered.js';
// 겹침 풀이 엔진과 편집기 선택 배치(SPEC-LAYOUT-001 REQ-LAY-028·029): 이 진입점에서만 내보낸다. 루트(index.ts)는 다시 내보내지 않는다
export {
  OVERLAP_CANDIDATES,
  OVERLAP_GAP,
  arrangeSelection,
  overlappingTables,
  resolveOverlaps,
} from './overlap.js';
export type {
  ArrangeOptions,
  ArrangeResult,
  OverlapContext,
  OverlapInput,
  OverlapMode,
  OverlapResult,
} from './overlap.js';
// 겹침 쌍 찾기(판정 하나, D-21): erd check 겹침 진단과 빼내기 대상 표시(overlappingTables)가 같이 쓴다. 루트는 다시 내보내지 않는다
export { forEachOverlap } from './overlap-pairs.js';
export type { OverlapPairContext, OverlapPairKind, OverlapPairVisitor } from './overlap-pairs.js';
// 캔버스 물건 층 규칙(층이 없으면 도형은 뒤, 메모·글자는 앞): erd check·erd layout --fix-overlaps가 편집기와 같은 규칙으로 장애물을 고른다.
// /model이 아니라 여기서 내보낸다: /model은 루트가 다시 내보내므로 루트 번들 예산(R11, 여유 0)을 지킨다
export { canvasBoxHeight, canvasLayerOf } from '../model/canvas-layer.js';
// 탭마다 다른 접힘: erd check·erd layout --fix-overlaps가 편집기와 같은 크기·숨김을 쓴다
export { foldedAs } from '../model/fold.js';
// 그룹 상자 규칙(design.md §4.2): erd check 겹침 판정·힌트 문장이 렌더러와 같은 여백을 쓴다
export { GROUP_SIDE, GROUP_TITLE, groupBoxOf } from './group-box.js';
export type { GroupBox } from './group-box.js';
export { applyAutoLayout, relayoutCommand } from './store.js';
export type { AutoLayoutOutcome } from './store.js';
export { layoutDocument } from './document.js';
export type { LayoutDocumentOptions, LayoutDocumentResult } from './document.js';
export { patchErdPositions } from '../formats/erd/patch-positions.js';
// .erd 최상위 줄 판정(표 본문이 닫히는 줄): erd check 줄 찾기(CLI locate.ts)가 파서와 같은 규칙을 쓴다. 파서(parse.ts)는 가져오지 않는다
export { isTopLevelStart } from '../formats/erd/text.js';
