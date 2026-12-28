// 플러그인 명령 자리 셋의 공통 몫 (SPEC-PLUGIN-002 REQ-PLG2-009, design.md §5.5). 툴바 "플러그인" 목록, 캔버스 메뉴 끝, 가져오기·내보내기 메뉴
// 형식 뒤가 같은 거름·대상·항목 만들기를 쓴다. 명령은 화면 등록부 곁길(editor/plugin-ui-host.ts)에서만 읽고 런타임을 import하지 않는다.
import { pluginUi, type RegisteredCommand } from '../editor/plugin-ui-host.js';
import type { ErdEditor } from '../editor/types.js';
import { button, el } from './dom.js';
import { findElement, readModel } from './model.js';

/** 명령 대상(요소 종류와 ID) */
export type CommandTarget = { readonly kind: string; readonly id: string };

/** 그 자리에 보일 명령: 읽기 전용이면 edits 명령을 빼고, 대상 종류가 있으면 targets로 거른다(targets가 없으면 모든 종류) */
export function pluginCommands(
  editor: ErdEditor,
  placement: string,
  readOnly: boolean,
  kind?: string,
): RegisteredCommand[] {
  return pluginUi(editor).commands.filter(
    (c) =>
      c.placements.includes(placement) &&
      !(readOnly && c.edits) &&
      (kind === undefined || !c.targets || c.targets.includes(kind)),
  );
}

/** 요소 ID → 명령 대상. null이면 빈 캔버스 */
export function targetOf(editor: ErdEditor, id: string | null): CommandTarget | undefined {
  if (id === null) return { kind: 'canvas', id: '' };
  const found = findElement(readModel(editor), id);
  return found ? { kind: found.kind, id } : undefined;
}

/** 단독 선택의 대상(선택이 하나가 아니면 없음). 툴바·파일 메뉴의 명령이 넘긴다 */
export function selectionTarget(editor: ErdEditor): CommandTarget | undefined {
  const ids = editor.getSelection();
  return ids.length === 1 ? targetOf(editor, ids[0] as string) : undefined;
}

/** 구분선 하나와 명령 단추들(data-command = 명령 id). 명령이 없으면 빈 배열 */
export function commandItems(
  doc: Document,
  commands: readonly RegisteredCommand[],
  pick: (command: RegisteredCommand) => void,
  role?: string,
): HTMLElement[] {
  if (commands.length === 0) return [];
  return [
    el(doc, 'div', { role: 'separator' }),
    ...commands.map((c) =>
      button(doc, c.label, () => pick(c), {
        'data-command': c.id,
        role,
        tabindex: role ? -1 : undefined,
      }),
    ),
  ];
}
