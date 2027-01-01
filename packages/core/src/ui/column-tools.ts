// 컬럼 옆 도구 (SPEC-UI-003 design.md §16.3, REQ-TED-025, 결정 12, 사용자 답 Q1 B·Q2 A). 인라인 편집기 부품의 겹침 층에 순서 손잡이와
// 도구 막대(꾸밈·삭제 단추, SPEC-STYLE-001 REQ-STY-013)를 두고, 초점 컬럼 줄 띠(getElementRect)의 왼쪽·오른쪽 바깥에 붙인다. 손잡이 누름은 엔진 공개 함수
// startColumnReorder로 엔진 순서 끌기를 시작할 뿐 끌기 계산은 하지 않는다. 도구는 포인터 전용이다(Tab 순서에 없고 키를 처리하지 않음 —
// 키보드 대안은 줄 수준 Delete와 Alt+위·아래). 새 부품 이름은 없다: inlineEditor가 꺼지거나 숨으면 함께 없다(DD9).
import type { ErdEditor } from '../editor/types.js';
import { CONNECT_BAND_PX, CONNECT_HANDLE_PX, connectCenterY } from '../interaction/connect.js';
import { el, iconButton } from './dom.js';
import { icon } from './icons.js';
import type { UiLabels } from './labels.js';
import type { StylePopover } from './style-popover.js';

/** 도구 크기 최솟값(CSS px, SPEC-UI-001 REQ-UI-012 24x24 조항)과 그 배율 기준(행 높이 24) */
const SIZE = 24;
/** 도구 크기 최댓값(CSS px, SPEC-UI-003 0.1.20 사용자 결정 18): 내장 아이콘·패널 단추와 같은 28. 크게 확대해도 줄보다 두드러지지 않게 */
const MAX_SIZE = 28;
/** 줄 옆면과 도구 사이(CSS px): 가상 칸과 같은 규칙(DD17). 연결 손잡이와 높이가 겹치는 줄에서는 손잡이 바깥(CONNECT_BAND_PX)에 둔다 */
const GAP = 16;

/** 캔버스 그리기 면의 겹침 층 기준 위치와 크기 */
export interface CanvasBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** 열린 오른쪽 패널이 덮은 폭. 막대가 여기 가리면 줄 왼쪽, 손잡이 바깥에 둔다 */
  readonly covered: number;
}

export interface ColumnTools {
  /** 겹침 층에 붙일 요소(손잡이, 막대, 거절 이유) */
  readonly nodes: readonly HTMLElement[];
  /** 보임·위치를 지금 엔진 초점에 맞춘다 */
  update(canvas: CanvasBox): void;
}

/** 포인터 누름이 캔버스로 내려가지 않고 DOM 초점도 옮기지 않게 한다(포인터 전용 규칙은 columnTools 위 주석) */
const swallow = (event: Event): void => {
  event.stopPropagation();
  event.preventDefault();
};

// @MX:NOTE: [AUTO] 보이는 때(design.md §16.3): 엔진 초점이 컬럼(줄·칸 수준)이고 그 이름 칸이 그려질 때만. 칸 초점이 가상 칸이면 막대만 숨긴다
// (떠 있는 칸이 같은 자리, 사용자 답 Q2 A). 도구 상자가 캔버스 그리기 면 밖으로 조금이라도 나가면 그 도구만 숨긴다(뒤집거나 화면을 옮기지 않음)
// @MX:NOTE: [AUTO] 포인터 전용(design.md §16.3): Tab 순서에 없고(tabindex -1) 키를 처리하지 않는다.
// 키보드 대안은 줄 수준 Delete와 Alt+↑/↓. 줄 옆면과 도구 사이는 GAP(가상 칸과 같은 규칙 DD17),
// 연결 손잡이와 높이가 겹치면 그 바깥이다. 가상 칸 초점 동안은 막대만 숨긴다
/**
 * 손잡이·막대를 만든다. 읽기 전용이면 만들지 않는다(호출하는 쪽이 거른다). 막대는 [꾸밈][삭제] 차례이고 삭제가 늘 끝이다
 * (SPEC-STYLE-001 design.md §7.1). 꾸밈 단추는 pop(꾸밈 팝업)을 여닫는다
 */
export function columnTools(
  doc: Document,
  editor: ErdEditor,
  labels: UiLabels,
  pop: StylePopover | null = null,
): ColumnTools {
  const handle = el(doc, 'button', {
    type: 'button',
    'data-erd-column-handle': true,
    'aria-label': labels.columnHandle,
    title: labels.columnHandle,
    tabindex: -1,
    hidden: true,
  });
  handle.appendChild(icon(doc, 'grip'));
  const bar = el(doc, 'div', {
    role: 'group',
    'data-erd-column-tools': true,
    'aria-label': labels.columnTools,
    hidden: true,
  });
  /** 지금 도구가 붙은 컬럼(테이블 ID, 컬럼 ID). 숨었으면 null */
  let target: { tableId: string; columnId: string } | null = null;
  const reason = el(doc, 'div', { role: 'alert', 'data-erd-tool-reason': true, hidden: true });
  const remove = iconButton(
    doc,
    labels.deleteColumn,
    'trash',
    () => {
      if (!target) return;
      const result = editor.execute({ type: 'removeColumn', ...target });
      reason.hidden = result.ok;
      if (!result.ok) reason.textContent = result.reason.message;
    },
    { 'data-erd-column-delete': true, tabindex: -1 },
  );
  const px = (value: string): number => Number.parseFloat(value);
  // 꾸밈 단추(SPEC-STYLE-001 design.md §7.1·§7.3): 팝업을 단추 아래 4 px, 단추 왼쪽 끝(= 막대 왼쪽 끝)에 연다. 열린 채 누르면 닫는다
  const style = iconButton(
    doc,
    labels.columnStyle,
    'text-style',
    () => {
      if (pop?.isOpen()) pop.close(false);
      else pop?.open(px(bar.style.left), px(bar.style.top) + px(bar.style.height) + 4);
    },
    {
      'data-erd-column-style': true,
      tabindex: -1,
      'aria-haspopup': 'dialog',
      'aria-expanded': 'false',
    },
  );
  if (pop) pop.expander = style;
  bar.append(style, remove);
  for (const tool of [style, remove]) tool.addEventListener('pointerdown', swallow);
  handle.addEventListener('pointerdown', (event) => {
    swallow(event);
    // 주 버튼만. 끌기·표시선·놓기·취소는 엔진이 한다(캔버스 안 순서 구역 끌기와 같은 상태)
    if (target && event.button === 0) editor.startColumnReorder(target.columnId, event);
  });
  /** 손잡이를 누르고 놓았을 때 생기는 click이 다른 곳으로 가지 않게 막는다 */
  handle.addEventListener('click', swallow);

  const place = (node: HTMLElement, left: number, top: number, size: number, width: number) => {
    node.style.left = `${left}px`;
    node.style.top = `${top}px`;
    node.style.width = `${width}px`;
    node.style.height = `${size}px`;
  };

  return {
    nodes: [handle, bar, reason],
    update(canvas) {
      const f = editor.getFocus();
      const column =
        f?.kind === 'column' && (f.level === 'inner' || f.level === 'cell') && f.tableId
          ? { tableId: f.tableId, columnId: f.id }
          : null;
      const row =
        column && editor.getCellRect(column.columnId, 'name')
          ? editor.getElementRect(column.columnId)
          : null;
      // 다른 컬럼으로 옮기거나 숨으면 거절 이유도 숨긴다
      if (!row || target?.columnId !== column?.columnId) reason.hidden = true;
      target = row ? column : null;
      if (!row || !f) {
        handle.hidden = true;
        bar.hidden = true;
        return;
      }
      // s = min(28, max(24, round(24 × 배율))) — 줄 높이를 따르되 24~28로 묶는다(design.md §16.3 크기 상한)
      const size = Math.min(MAX_SIZE, Math.max(SIZE, Math.round(SIZE * editor.getViewport().zoom)));
      const top = row.y + row.height / 2 - size / 2;
      const inside = (left: number, width: number): boolean =>
        left >= 0 && top >= 0 && left + width <= canvas.width && top + size <= canvas.height;
      const table = column && editor.getElementRect(column.tableId);
      const center = table && connectCenterY(table.y, table.y + table.height, 0, canvas.height);
      const near =
        center !== null && Math.abs(top + size / 2 - center) < (size + CONNECT_HANDLE_PX) / 2;
      const gap = near ? CONNECT_BAND_PX : GAP;
      const handleLeft = row.x - gap - SIZE;
      const virtual = f.level === 'cell' && f.field ? editor.getCellRect(f.id, f.field) : null;
      // 막대 폭 = 단추 둘(s × s) + 사이 2(design.md §7.1). 넘침 판정도 이 폭으로 한다
      const barWidth = size * 2 + 2;
      const right = row.x + row.width + gap;
      const hit = canvas.covered > 0 && right + barWidth > canvas.width - canvas.covered;
      const barLeft = hit ? handleLeft - 2 - barWidth : right;
      handle.hidden = !inside(handleLeft, SIZE);
      bar.hidden = virtual?.virtual === true || !inside(barLeft, barWidth);
      place(handle, handleLeft + canvas.x, top + canvas.y, size, SIZE);
      place(bar, barLeft + canvas.x, top + canvas.y, size, barWidth);
      reason.style.left = `${barLeft + canvas.x}px`;
      reason.style.top = `${top + size + canvas.y}px`;
      if (bar.hidden) reason.hidden = true;
    },
  };
}
