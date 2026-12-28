// 컬럼 추가 공유 함수 (SPEC-UI-003 design.md §6.5, DD10). 속성 패널 "컬럼 추가" 단추, "컬럼 추가" 줄, 엔진 컬럼 추가 요청이 같은 규칙을 쓴다.
// 새 컬럼: 이름 column_N(N은 비어 있는 가장 작은 번호), VARCHAR, 길이 255, NULL 허용, 키 아님. 성공하면 새 컬럼을 선택하고(focusElement),
// 선택과 함께 시작한 화면 이동은 새 컬럼 이름이 지금 화면 안에 보이면 되돌린다(2026-11-21 사용자 요청: 컬럼 추가로 화면이 움직이지 않게).
import { canvasToolChannel } from '../editor/ui-host.js';
import type { EditTransaction, ErdEditor } from '../editor/types.js';
import type { CommandResult } from '../model/commands/types.js';
import { freeId, freeNumber, readModel, type Column } from './model.js';

/** 이름 사각형이 캔버스 안에, 위아래 막대에 가리지 않고 다 들어오는가(이름을 그리지 않으면 false) */
function nameVisible(editor: ErdEditor, host: HTMLElement | null, id: string): boolean {
  const r = editor.getNameRect(id);
  if (!r || !host) return false;
  const band = canvasToolChannel(host)?.visibleBand() ?? { top: 0, bottom: host.clientHeight };
  return (
    r.x >= 0 &&
    r.y >= band.top &&
    r.x + r.width <= host.clientWidth &&
    r.y + r.height <= band.bottom
  );
}

// @MX:ANCHOR: [AUTO] 컬럼 추가의 한 곳 — 기본값(column_N, VARCHAR(255), NULL 허용)과 선택·화면 되돌림 규칙을 세 진입점이 함께 쓴다
// @MX:REASON: 속성 패널 단추(U-24), "컬럼 추가" 줄(U-57), 엔진 컬럼 추가 요청(Enter·Mod+Enter)이 부른다. 기본값이나 순서를 바꾸면 AC-TED-013 (4)와 U-24가 함께 바뀐다
/**
 * 테이블에 새 컬럼을 더한다(index는 addColumn 명령의 모델 위치, 없으면 맨 끝). 명령 결과를 돌려주고, 성공이면 새 컬럼 ID를 함께 준다.
 * SPEC-EDIT-001: 편집 묶음을 열어 그 안에서 더하고 열린 묶음(tx)을 돌려준다. 확정·취소는 부른 쪽이 한다(거절이면 이미 닫혀 있다).
 * 테이블이 없으면 null
 */
export function addColumn(
  editor: ErdEditor,
  host: HTMLElement | null,
  tableId: string,
  index?: number,
): {
  readonly result: CommandResult;
  readonly column: Column;
  readonly tx: EditTransaction;
} | null {
  const schema = readModel(editor);
  const table = schema.tables.find((x) => x.id === tableId);
  if (!table) return null;
  const n = freeNumber(
    table.columns.map((c) => c.physicalName),
    'column_',
  );
  const column: Column = {
    id: freeId(schema, `${table.id}.column_${n}`),
    physicalName: `column_${n}`,
    dataType: 'VARCHAR',
    length: 255,
    nullable: true,
    primaryKey: false,
  };
  const tx = editor.beginTransaction();
  const result = tx.execute({
    type: 'addColumn',
    tableId,
    column,
    ...(index === undefined ? {} : { index }),
  });
  if (result.ok) focusKeepingView(editor, host, column.id);
  else tx.commit();
  return { result, column, tx };
}

// @MX:ANCHOR: [AUTO] 고르기와 화면 되돌림의 한 곳 — 요소를 고르고(focusElement), 고르기 전에 그 이름이 화면 안이었으면 화면을 되돌린다
// @MX:REASON: 컬럼 추가(addColumn), 속성 패널 테이블 경로 단추·이전·다음 컬럼 단추, 컬럼 목록 항목(SPEC-UI-003 design.md §7.1·§7.3, U-60)이 부른다.
// 순서(이름 판정 → focusElement → setViewport)를 바꾸면 고르기와 함께 시작한 화면 이동이 남아 AC-TED-016 (5)·AC-TED-017 (2)가 깨진다
/** 요소를 고르고, 고르기 전에 그 이름 사각형이 화면 안에 다 보였으면 고르기와 함께 시작한 화면 이동을 되돌린다 */
export function focusKeepingView(editor: ErdEditor, host: HTMLElement | null, id: string): void {
  const before = editor.getViewport();
  const keep = nameVisible(editor, host, id);
  editor.focusElement(id);
  if (keep) editor.setViewport(before);
}
