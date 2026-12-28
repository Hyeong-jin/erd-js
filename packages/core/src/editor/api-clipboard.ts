// 공개 API 클립보드 (SPEC-ENGINE-001 T-055, design.md §8.1 "클립보드", REQ-ENG-021).
// copySelection()은 선택의 SPEC-CORE-001 클립보드 조각을 { text, json }으로 돌려준다(interaction/clipboard.ts copyPayload를 그대로 쓴다).
// 시스템 클립보드에는 쓰지 않는다(시스템 클립보드 연결은 DOM copy·paste 이벤트, interaction/dom.ts).
// paste(text, at)은 SPEC-CORE-001 붙이기 함수로 at(월드 좌표)에 붙인다. 거부는 결과로 돌려주고 캔버스에는 띄우지 않는다(design.md §6.5 둘째 문장).
import {
  pasteClipboard,
  type ClipboardInput,
  type PasteFailure,
  type PasteMemo,
  type PastePoint,
} from '../clipboard/index.js';
import type { Store } from '../model/commands/types.js';
import type { ClipboardHooks } from './plugin-host.js';

export type PasteApiResult =
  | { readonly ok: true; readonly tableIds: readonly string[] }
  | { readonly ok: false; readonly reason: PasteFailure };

export interface ApiPaster {
  /** text(text/plain 내용 또는 MIME 형식별 내용)를 at에 붙인다 */
  paste(input: ClipboardInput, at: PastePoint): PasteApiResult;
}

/**
 * 공개 API 붙여넣기. 직전 붙여넣기 기록을 들고 있어 같은 조각을 같은 곳에 다시 붙이면 SPEC-CORE-001 규칙대로 (+20, +20) 비켜 놓는다.
 * `hooks`는 부를 때마다 지금 플러그인 훅을 읽는다(SPEC-PLUGIN-001 design.md §5.3)
 */
export function createApiPaster(store: Store, hooks: () => ClipboardHooks | null): ApiPaster {
  let memo: PasteMemo | null = null;
  return {
    paste(input, at) {
      const extend = hooks()?.paste;
      const result = pasteClipboard(store, input, {
        at,
        previous: memo,
        ...(extend ? { extend } : {}),
      });
      if (!result.ok) return { ok: false, reason: result.reason };
      memo = result.memo;
      return { ok: true, tableIds: [...result.tableIds] };
    },
  };
}
