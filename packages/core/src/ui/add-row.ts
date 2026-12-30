// "컬럼 추가" 줄 (SPEC-UI-003 design.md §6.5, REQ-TED-013, DD2). 인라인 편집기 부품의 겹침 층에 단추 하나를 두고, 대상 테이블 상자
// (getElementRect)의 아래 끝 바로 밑에 같은 왼쪽 끝·폭으로 놓는다. 엔진은 이 줄을 그리지 않고 키보드 위치(추가 자리)만 둔다.
// 대상 테이블(M5, design.md §16.2): 엔진 초점이 컬럼·추가 자리인 테이블, 없으면 칸 편집 세션의 테이블(선택만으로는 보이지 않음). 읽기 전용, 접힌 테이블,
// 테이블 이름이 그려지지 않음, 마지막 컬럼 이름 칸이 그려지지 않음이면 숨긴다. 추가 자리면 data-erd-active로 강조한다(DOM 초점은 옮기지 않음).
import type { ErdEditor } from '../editor/types.js';
import { isFoldedNow } from '../model/fold.js';
import { el } from './dom.js';
import type { UiLabels } from './labels.js';
import { displayColumns, readModel } from './model.js';

/** 줄 높이 최솟값(CSS px, SPEC-UI-001 REQ-UI-012 24×24 조항). 행 높이 24 × 배율이 이보다 작으면 이 값 */
const MIN_HEIGHT = 24;
const ROW_HEIGHT = 24;

export interface AddRow {
  readonly node: HTMLButtonElement;
  /** 보임·위치·강조를 지금 상태로 맞춘다. offset은 캔버스 왼쪽 위의 겹침 층 기준 위치 */
  update(offset: { x: number; y: number }): void;
}

// @MX:NOTE: [AUTO] "컬럼 추가" 줄은 엔진 행이 아니라 DOM 단추다(DD2) — 엔진 행으로 그리면 테이블 크기·관계선 도킹·engine-ci 지표·기준 이미지가
// 바뀐다(REQ-TED-009). 보이는 때: 엔진 초점이 컬럼(줄·칸 수준)이나 추가 자리인 테이블, 없으면 칸 편집기가 열린 테이블만(테이블 선택만으로는 아님, DD19).
// 그리고 읽기 전용 아님, 대상 테이블이 접히지 않음, 그 이름과 마지막 컬럼 이름 칸이 그려짐(design.md §6.5·§16.2)
/** 줄을 만든다. onAdd는 누름(대상 테이블 ID)을 받는다. editing은 칸 편집 세션이 열린 컬럼의 테이블 ID(없으면 null)를 알려 준다 */
export function addRow(
  doc: Document,
  editor: ErdEditor,
  labels: UiLabels,
  onAdd: (tableId: string) => void,
  editing: () => string | null = () => null,
): AddRow {
  const node = el(doc, 'button', {
    type: 'button',
    'data-erd-add-row': true,
    'aria-label': labels.addColumn,
    hidden: true,
  });
  // 접근 이름과 DOM 글자는 문구 그대로("컬럼 추가"). 앞의 "+"와 오른쪽 "Enter" 힌트는 style.ts의 ::before·::after가 그린다
  // (DOM 글자로 두면 보이는 글자와 접근 이름이 달라 axe label-content-name-mismatch 위반)
  node.textContent = labels.addColumn;
  let tableId: string | null = null;
  // 누름이 캔버스 포인터 처리로 내려가지 않게 한다(DOM 초점은 단추가 받았다가 편집기로 간다)
  node.addEventListener('pointerdown', (event) => event.stopPropagation());
  node.addEventListener('click', () => {
    if (tableId) onAdd(tableId);
  });

  /**
   * 대상 테이블 ID(design.md §16.2, SPEC-UI-003 M5 결정 11): 엔진 초점이 컬럼(줄·칸 수준)이나 추가 자리인 테이블, 없으면 칸 편집 세션이
   * 열린 컬럼의 테이블. 관계 초점·테이블 수준 초점·선택만 있는 경우(테이블 선택, 속성 패널 목록으로 고른 컬럼)는 대상이 아니다
   */
  const targetOf = (): string | null => {
    const focus = editor.getFocus();
    if (focus?.tableId && (focus.kind === 'column' || focus.kind === 'addRow')) {
      return focus.tableId;
    }
    return editing();
  };

  return {
    node,
    update(offset) {
      const id = targetOf();
      const table = id ? readModel(editor).tables.find((t) => t.id === id) : undefined;
      const last = table ? displayColumns(table).at(-1) : undefined;
      const box = id ? editor.getElementRect(id) : null;
      const shown =
        table !== undefined &&
        box !== null &&
        !isFoldedNow(readModel(editor), 'table', table) &&
        editor.getNameRect(table.id) !== null &&
        (!last || editor.getCellRect(last.id, 'name') !== null);
      tableId = shown ? table.id : null;
      node.hidden = !shown;
      if (!shown || !box) return;
      const focus = editor.getFocus();
      node.toggleAttribute('data-erd-active', focus?.kind === 'addRow' && focus.id === table.id);
      node.style.left = `${box.x + offset.x}px`;
      node.style.top = `${box.y + box.height + offset.y}px`;
      node.style.width = `${box.width}px`;
      node.style.height = `${Math.max(MIN_HEIGHT, ROW_HEIGHT * editor.getViewport().zoom)}px`;
    },
  };
}
