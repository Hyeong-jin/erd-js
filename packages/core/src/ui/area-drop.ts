// 테이블을 주제 영역에 넣고 빼는 동작과 끌기(2027-01-01 사용자 요청). 테이블 목록의 줄 끌기, 캔버스 테이블을 탭 띠에 놓기, 탭 차례 끌기가 함께 쓴다.
import { insertIntoAreaCommand } from '../editor/area-membership.js';
import type { ErdEditor } from '../editor/types.js';
import { canvasToolChannel } from '../editor/ui-host.js';
import type { Position } from '../model/types.js';
import { busOf } from './bus.js';
import { readModel } from './model.js';

/** 끌기로 보는 움직임(CSS px) */
const DRAG = 4;

/**
 * 영역에 테이블을 넣는다(명령 하나). at을 주면 첫 테이블이 그 자리에 오고 나머지는 서로의 간격을 지킨다.
 * 보고 있는 영역이면 넣은 테이블을 고르고, 비어 있던 영역이면 화면을 맞춘다. 새로 드는 테이블이 없으면 false
 */
export function putInArea(
  editor: ErdEditor,
  areaId: string,
  ids: readonly string[],
  at?: Position,
): boolean {
  const schema = readModel(editor);
  const before = schema.subjectAreas.find((a) => a.id === areaId)?.tableIds.length;
  const command = insertIntoAreaCommand(schema, areaId, ids);
  if (command?.type !== 'updateSubjectArea') return false;
  const { positions } = command.set;
  const first = at && ids.map((id) => positions?.[id]).find((p) => p !== undefined);
  if (positions && at && first) {
    const [dx, dy] = [at.x - first.x, at.y - first.y];
    for (const id of command.set.tableIds?.slice(before) ?? []) {
      const p = positions[id];
      if (p) Object.assign(p, { x: Math.round(p.x + dx), y: Math.round(p.y + dy) });
    }
  }
  if (!editor.execute(command).ok) return false;
  if (editor.getView().subjectAreaId === areaId) {
    canvasToolChannel(busOf(editor).canvasHost)?.selectTables(ids);
    // 테이블 하나에 화면을 맞추면 너무 커지므로 100%로 왼쪽 위에 보인다
    const only = ids.length === 1 ? positions?.[ids[0] as string] : undefined;
    if (before === 0 && !at) {
      if (only) editor.setViewport({ x: only.x - 120, y: only.y - 120, zoom: 1 });
      else editor.fitAll();
    }
  }
  return true;
}

/** 영역에서 테이블을 뺀다(모델에는 남는다, 명령 하나) */
export function takeFromArea(editor: ErdEditor, areaId: string, ids: readonly string[]): void {
  const area = readModel(editor).subjectAreas.find((a) => a.id === areaId);
  const tableIds = area?.tableIds.filter((id) => !ids.includes(id));
  if (area && tableIds && tableIds.length < area.tableIds.length)
    editor.execute({ type: 'updateSubjectArea', subjectAreaId: areaId, set: { tableIds } });
}

/** 그 점에 있는 요소(섀도 DOM 안도) */
export const elementAt = (node: Node, x: number, y: number): Element | null =>
  (node.getRootNode() as Document | ShadowRoot).elementFromPoint?.(x, y) ?? null;

/** 그 점에 있는 영역 탭("전체"는 아니다) */
export function areaTabAt(node: Node, x: number, y: number): HTMLElement | null {
  const tab = elementAt(node, x, y)?.closest<HTMLElement>('[data-erd-area]');
  return tab?.dataset.erdArea ? tab : null;
}

// @MX:NOTE: [AUTO] 웹뷰(VS Code)는 마우스 놓음 대신 pointercancel, 캡처 잃음, 단추 없는 움직임, 창 초점 잃음만 보내기도 한다: 마지막 점에서 놓은
// 것으로 본다. 문서의 것은 capture로 듣는다(창 초점 잃음은 엔진이 한 박자 늦춘다, interaction/dom.ts): 엔진도 같은 알림에서 끌던 것을 내려놓으므로 먼저 받아야 그 끌기를 그만두게 할 수 있다.
// 터치 취소(스크롤이 가져감)와 Escape만 되돌린다
/**
 * 누름에서 끌기를 지켜본다. 조금 움직인 뒤부터 move를 부르고, 끌었을 때만 end를 한 번 부른다(drop이 false면 그만둔 것).
 * 돌려준 함수는 마지막 점에서 놓고(false를 주면 그만두고) 끝낸다. ownEscape가 false면 Escape를 다른 곳(엔진의 끌기 취소)에도 넘긴다
 */
export function trackDrag(
  from: PointerEvent,
  move: (x: number, y: number) => void,
  end: (x: number, y: number, drop: boolean) => void,
  ownEscape = true,
): (drop?: boolean) => void {
  const doc = (from.target as Node).ownerDocument as Document;
  const win = doc.defaultView;
  let { clientX: x, clientY: y } = from;
  let moved = false;
  let done = false;
  const finish = (drop: boolean): void => {
    if (done) return;
    done = true;
    doc.removeEventListener('pointermove', onMove, true);
    doc.removeEventListener('pointerup', onUp, true);
    doc.removeEventListener('pointercancel', onCancel, true);
    doc.removeEventListener('lostpointercapture', onCancel, true);
    doc.removeEventListener('keydown', onKey, true);
    win?.removeEventListener('blur', onBlur);
    if (moved) end(x, y, drop);
  };
  const onMove = (event: PointerEvent): void => {
    if (event.pointerType === 'mouse' && event.buttons === 0) {
      finish(true);
      return;
    }
    ({ clientX: x, clientY: y } = event);
    moved ||= Math.hypot(x - from.clientX, y - from.clientY) > DRAG;
    if (moved) move(x, y);
  };
  const onUp = (event: PointerEvent): void => {
    ({ clientX: x, clientY: y } = event);
    finish(true);
  };
  const onCancel = (event: PointerEvent): void => finish(event.pointerType !== 'touch');
  const onBlur = (): void => finish(true);
  const onKey = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || !moved) return;
    if (ownEscape) {
      event.preventDefault();
      event.stopPropagation();
    }
    finish(false);
  };
  doc.addEventListener('pointermove', onMove, true);
  doc.addEventListener('pointerup', onUp, true);
  doc.addEventListener('pointercancel', onCancel, true);
  doc.addEventListener('lostpointercapture', onCancel, true);
  doc.addEventListener('keydown', onKey, true);
  win?.addEventListener('blur', onBlur);
  return (drop = true) => finish(drop);
}
