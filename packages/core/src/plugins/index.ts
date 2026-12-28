// `@erd-js/core/plugins` 진입점(SPEC-PLUGIN-001 design.md §3.5, S-12). 플러그인을 쓰지 않는 앱 번들에는 0바이트다:
// 루트(`@erd-js/core`)·`/model`·`/ui`는 이 폴더를 import하지 않는다(scripts/bundle-size.mjs plugins-separation 검사).
// M1: API 버전과 선언 파일 검사. M2: 데이터 쓰기 명령(pluginDataCommands)과 빠진 플러그인 목록(missingPlugins).
// M3: 스냅숏·조회 결과·복사 훅 타입. M4: 런타임(createPluginRuntime) — context·복사 훅·점검은 런타임이 감싸 쓴다.
export { createPluginRuntime } from './runtime.js';
export type {
  LoadedPlugin,
  PluginDdlExtensionEntry,
  PluginEntry,
  PluginFailure,
  PluginRuntime,
  PluginRuntimeOptions,
  PluginWarning,
  RejectedPlugin,
} from './runtime.js';
export type { EditorPluginContext, PluginState } from './attach.js';
export type {
  CommandDef,
  PanelController,
  PanelDef,
  PluginUi,
  SectionDef,
  SlotHandle,
  WebPluginContext,
} from './web.js';
export type { PluginFolderHost } from './loader.js';
export type { PluginCheckRun } from './checks.js';
export type { DeepReadonly, FoundElement, SchemaSnapshot } from './snapshot.js';
export type { PluginClipboardHooks, PluginClipboardWrite } from './data.js';
export { PLUGIN_API_VERSION } from './range.js';
export { validateManifest } from './manifest.js';
export { pluginDataCommands } from './data.js';
export type {
  DataScope,
  PluginDataCommandsResult,
  PluginDataEntry,
  PluginFailureReason,
} from './data.js';
export { missingPlugins } from './dependencies.js';
export type { MissingPlugin } from './dependencies.js';
export { createBlobFolderHost } from './folder-host.js';
export type { BlobFolderHost } from './folder-host.js';
export type {
  ManifestCheck,
  PluginContribution,
  PluginManifest,
  PluginPartName,
  PluginReasonCode,
  PluginRequirement,
  PluginScope,
  PluginSlot,
  PluginViolation,
} from './manifest.js';
