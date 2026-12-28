// 클립보드 조각 (REQ-CORE-021). headless 진입점(@erd-js/core/model)이 다시 내보낸다(design.md §2).
export { CLIPBOARD_JSON_MIME, createClipboardFragment, readClipboardFragment } from './fragment.js';
export type {
  ClipboardFragment,
  ClipboardInput,
  FragmentContent,
  FragmentReadResult,
  PasteFailure,
  PasteFailureCode,
  PastePoint,
} from './fragment.js';
export { pasteClipboard, planPaste } from './paste.js';
export type { PasteMemo, PasteOptions, PastePlan, PasteResult } from './paste.js';
