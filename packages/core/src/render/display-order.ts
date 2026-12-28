// 표시 순서 (SPEC-ENGINE-001 T-069, design.md §3.3.1 "표시 순서", §6.1, §11 "표시 순서와 모델 순서의 어긋남").
// PK 컬럼(primaryKey)을 모델 순서와 관계없이 위쪽 PK 영역에 모으고(그 안에서는 모델 순서), 나머지 컬럼을 모델 순서로 그 아래에 둔다.
// 표시 순서일 뿐이며 모델의 컬럼 순서는 바꾸지 않는다. 행 배경·막대, 글리프 배치, 마우스 아래 컬럼, 요소 사각형·초점 링, 테이블 안 Tab,
// 컬럼 순서 드래그, 도킹 행, 계보 조명 도킹 행, getNameRect가 모두 이 목록 하나를 쓴다(렌더링 데이터의 rowColumns가 이 목록이다).
// 순수 계산만 둔다(REQ-ENG-024).
import type { Column, Table } from '../model/types.js';

// @MX:ANCHOR: [AUTO] 표시 순서 목록 — 렌더링 데이터(행·도킹·글리프·기호), 마우스 아래 요소, 초점 Tab 순서, 컬럼 순서 드래그가 이 목록 하나를 쓴다
// @MX:REASON: 한 곳이라도 모델 순서 번호로 행을 읽으면 행과 컬럼이 어긋난다(다른 컬럼을 고르거나 선이 엉뚱한 행에 붙음, design.md §11)
/** 표시 순서: PK 컬럼(모델 순서) 다음 나머지 컬럼(모델 순서). 접힌 테이블도 모든 컬럼을 이 순서로 돌려준다 */
export function displayOrder(table: Table): readonly Column[] {
  const keys: Column[] = [];
  const rest: Column[] = [];
  for (const c of table.columns) (c.primaryKey ? keys : rest).push(c);
  return rest.length === 0 || keys.length === 0 ? table.columns : [...keys, ...rest];
}

/** 보이는 행의 컬럼(표시 순서): 접으면 PK 컬럼만(헤더와 PK 영역, REQ-ENG-017) */
export function displayedColumns(table: Table): readonly Column[] {
  return table.collapsed === true ? table.columns.filter((c) => c.primaryKey) : displayOrder(table);
}

/** 표시 순서 목록 앞쪽 PK 영역의 행 수 */
export function pkAreaRows(columns: readonly Column[]): number {
  let n = 0;
  while (n < columns.length && (columns[n] as Column).primaryKey) n++;
  return n;
}

/** 컬럼 순서 드래그의 놓을 자리(design.md §6.1) */
export interface ReorderTarget {
  /** 끄는 컬럼의 표시 행 */
  readonly from: number;
  /** 놓을 표시 행(끄는 컬럼이 속한 영역 안으로 제한) */
  readonly to: number;
  /** SPEC-CORE-001 moveColumn의 모델 순서 번호(옮긴 뒤 자리) */
  readonly modelIndex: number;
}

/**
 * 표시 행 row에 놓을 때의 자리. 놓을 자리는 끄는 컬럼이 속한 영역(PK 영역 또는 나머지) 안으로 제한한다.
 * 표시 순서로 옮긴 뒤 바로 다음 표시 행의 컬럼 앞에 넣고, 다음 행이 없으면 그 영역의 마지막 컬럼 뒤에 넣는다(모델 순서).
 * 없는 컬럼이거나 같은 자리면 null.
 */
export function reorderTarget(table: Table, columnId: string, row: number): ReorderTarget | null {
  const order = displayOrder(table);
  const from = order.findIndex((c) => c.id === columnId);
  if (from < 0) return null;
  const keys = pkAreaRows(order);
  const column = order[from] as Column;
  const [start, end] = column.primaryKey ? [0, keys - 1] : [keys, order.length - 1];
  const to = Math.min(end, Math.max(start, Math.floor(row)));
  if (to === from) return null;
  const area = order.slice(start, end + 1).filter((c) => c.id !== columnId);
  area.splice(to - start, 0, column);
  const at = to - start;
  const rest = table.columns.filter((c) => c.id !== columnId);
  const next = area[at + 1];
  const modelIndex = next ? rest.indexOf(next) : rest.indexOf(area[at - 1] as Column) + 1;
  return { from, to, modelIndex };
}
