// 시스템 클립보드 내용 (SPEC-ENGINE-001 T-045, design.md §6.4, REQ-ENG-015).
// 복사: 선택한 테이블(선택한 그룹의 소속 테이블 포함)의 SPEC-CORE-001 클립보드 조각 — text/plain(erd 텍스트)과
// application/x-erd-js+json(봉투). 이벤트 연결(copy·paste, clipboardData)은 dom.ts, 붙여넣기 실행은 controller.ts가 한다.
import { createClipboardFragment, type ClipboardFragment } from '../clipboard/index.js';
import type { LineTargetBoxes } from '../model/commands/context.js';
import type { Schema } from '../model/types.js';
import type { SelectedElement } from './selection.js';
import type { ClipboardHooks } from '../editor/plugin-host.js';

/** 복사할 테이블 ID: 선택한 테이블과 선택한 그룹의 소속 테이블(중복 없이 선택 순서). 컬럼·관계만으로는 없다 */
export function selectionTableIds(schema: Schema, selection: readonly SelectedElement[]): string[] {
  const out = new Set<string>();
  for (const e of selection) {
    if (e.kind === 'table') out.add(e.id);
    else if (e.kind === 'group') {
      for (const t of schema.tables) if (t.groupId === e.id) out.add(t.id);
    }
  }
  return [...out];
}

/**
 * 선택의 클립보드 조각. 복사할 테이블도 캔버스 물건(SPEC-CANVAS-001 REQ-CAN-022)도 없으면 null.
 * 플러그인 복사 훅이 던져도 null이다(빈 선택과 같은 결과, SPEC-PLUGIN-001 design.md §5.3·§6.1). 공개 API와 DOM 복사가 모두 여기를 거친다
 */
export function copyPayload(
  schema: Schema,
  selection: readonly SelectedElement[],
  lineBoxes?: LineTargetBoxes,
  hooks?: ClipboardHooks | null,
): ClipboardFragment | null {
  const ids = selectionTableIds(schema, selection);
  const objectIds = selection.filter((e) => e.kind === 'canvasObject').map((e) => e.id);
  if (ids.length === 0 && objectIds.length === 0) return null;
  let meta;
  try {
    meta = hooks?.copy?.(schema, ids);
  } catch {
    return null;
  }
  const extra = meta ? { meta } : {};
  if (objectIds.length === 0) return createClipboardFragment(schema, ids, extra);
  // 조각 밖 대상에 붙은 선 끝은 지금 그린 자리의 자유 끝으로 담는다(M6)
  return createClipboardFragment(
    schema,
    ids,
    lineBoxes ? { objectIds, lineBoxes, ...extra } : { objectIds, ...extra },
  );
}
