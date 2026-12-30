// @erd-js/core/model — headless 진입점 (design.md §2).
// 모델 타입, 파생 색인, 정규화, 관계 만들기 규칙, 형식 어댑터 등록부와 JSON·erd 어댑터, 클립보드 조각을 내보낸다. YAML 어댑터는 /yaml 서브패스다.
// 모듈 최상위에는 상수와 함수 정의만 둔다. window, document, navigator를 참조하지 않는다 (REQ-CORE-024).

export type * from './types.js';
export {
  buildDerivedIndex,
  isForeignKey,
  ownedColumnIds,
  ownedRelationshipIds,
  referencingRelationshipIds,
  relationshipIdsOfTable,
} from './derived-index.js';
export type { DerivedIndex, TableRelationshipIds } from './derived-index.js';
export { normalizeOwnedChildColumnIds, normalizeSchema } from './normalize.js';
export { canonicalColumnStyle, COLUMN_STYLE_COLORS } from './column-style.js';
export type { ColumnStyleColor } from './column-style.js';
export {
  DATABASES,
  LOGICAL_TYPES,
  interpretColumnType,
  isDatabaseId,
  sameColumnType,
} from './data-types.js';
export type { DatabaseId, InterpretedType, LogicalType, TypeArgs } from './data-types.js';
export {
  applyCreateRelationshipRule,
  FOREIGN_KEY_MARK,
  isMarkedForeignKey,
} from './relationship-columns.js';
export type { CreateRelationshipInput, CreateRelationshipResult } from './relationship-columns.js';
export { createStore } from './store.js';
export { validateSchema } from './validate.js';
export type {
  LoadFinding,
  LoadFindingCode,
  LoadFindingElement,
  LoadFindingSeverity,
} from './validate.js';
export { loadSchema } from './load.js';
export type { LoadResult } from './load.js';
export type {
  AutoPosition,
  CanvasObjectPatch,
  ChangeCause,
  ChangeEvent,
  ChangeListener,
  ColumnPatch,
  Command,
  CommandRejection,
  CommandResult,
  ElementChanges,
  GroupPatch,
  IndexPatch,
  NewRelationship,
  Patch,
  RejectionCode,
  RelationshipPair,
  RelationshipPatch,
  SchemaPatch,
  Store,
  SubjectAreaPatch,
  TableChildRef,
  TablePatch,
  Transaction,
} from './commands/types.js';
export { ErdError } from './errors.js';
export type { ErdErrorCode } from './errors.js';
export { createFormatRegistry } from '../formats/registry.js';
export type { FormatAdapter, FormatReadResult, FormatRegistry } from '../formats/registry.js';
export { jsonAdapter, parseJsonSchema, serializeJsonSchema } from '../formats/json.js';
export { erdAdapter, parseErd, serializeErd } from '../formats/erd/index.js';
export type { ErdDropScope, ErdParseResult, ErdSyntaxIssue } from '../formats/erd/index.js';
export * from '../clipboard/index.js';
