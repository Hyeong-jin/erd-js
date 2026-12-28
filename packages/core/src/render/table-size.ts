// 테이블 접기와 내용 맞춤 크기 (SPEC-ENGINE-001 T-050·T-069, design.md §3.3.1, REQ-ENG-017, AC-ENG-017).
// 크기·칸 계산은 공유 표 크기 모듈(table-metrics.ts, SPEC-LAYOUT-001 REQ-LAY-025)에 있다. 이 파일은 렌더러 쪽 입구다:
// 타입 칸 글자를 보기 설정의 물리 타입 글(columnTypeText, dialects 사용)로 넘기고, 칸 경계·칸 분할 도우미를 둔다.
// 행 순서는 표시 순서(display-order.ts, PK 먼저)다. 글자 폭은 엔진이 잰다(TextMeasure). 브라우저는 글리프 아틀라스와 같은
// Canvas2D 진행 폭을 쓰므로 그린 글자가 잘리지 않는다. 순수 계산만 둔다(REQ-ENG-024).
import type { Column, Table } from '../model/types.js';
import { NOTATION, type ColumnCell } from './notation.config.js';
import {
  measureTable,
  type PlacedCell,
  type TableLayout,
  type TextMeasure,
} from './table-metrics.js';
import { columnTypeText, type ResolvedView } from './view-settings.js';

export { displayedColumns } from './display-order.js';
export type { ColumnCell } from './notation.config.js';
// 글꼴 없는 글자 폭 추정은 공유 표 크기 모듈의 규칙 하나다(렌더러 기본 측정, 배치 기본 측정이 같다)
export { estimateTextWidth, TEXT_SIZE } from './table-metrics.js';

// @MX:NOTE: [AUTO] 행 배치 값(월드 px)은 표기 토큰(notation.ts NOTATION.row, 시안 A2)이다. 글리프 배치(glyph-atlas/instances.ts)·
// 이름 사각형(api-overlay.ts)·아이콘(edges/symbol-layout.ts)이 같은 값으로 그린다. 바꾸면 AC-ENG-005·008·017 기준 이미지가 바뀐다.
// 크기 계산(table-metrics.ts measureTable)도 같은 NOTATION.row를 읽는다
export const ROW_LAYOUT = NOTATION.row;
export type { PlacedCell, TableLayout, TextMeasure } from './table-metrics.js';

/** 칸 글자의 오른쪽 한계(테이블 왼쪽 끝 기준 월드 px) */
export interface CellLimits {
  /** 앞 이름(논리명 등). "둘 다" 보기면 물리명 칸 앞 */
  readonly primary: number;
  /** 이름 칸 전체(물리명 포함) */
  readonly names: number;
  readonly type: number;
  readonly default: number;
  readonly comment: number;
}

/**
 * 칸마다 글자를 놓을 수 있는 오른쪽 한계: 칸 순서에서 바로 뒤 칸의 경계까지(타입 칸은 간격 16의 절반 앞, UQ·NN 칸은 가운데 − 10,
 * 기본값·주석은 간격 12의 절반 앞), 뒤 칸이 없으면 오른쪽 여백 절반 앞. 칸 너비는 가장 긴 값에 맞췄으므로 한계는 측정 오차를 막는 안전판이다.
 * 글리프 배치와 이름 사각형(getNameRect)이 같은 값을 쓴다
 */
export function cellLimits(layout: TableLayout): CellLimits {
  const { cells } = layout;
  const last = layout.width - ROW_LAYOUT.rightPadding / 2;
  /** kind 칸 바로 뒤 칸의 경계(그 칸이 없으면 이름 칸 기준 — 숨긴 칸) */
  const after = (...kinds: ColumnCell[]): number => {
    let k = -1;
    for (let j = 0; j < cells.length; j++) if (kinds.includes((cells[j] as PlacedCell).kind)) k = j;
    return k >= 0 && k + 1 < cells.length ? (cells[k + 1] as PlacedCell).boundary : last;
  };
  const names = after('name', 'physical');
  return {
    primary: layout.physicalX === null ? names : layout.physicalX - ROW_LAYOUT.physicalGap / 2,
    names,
    type: after('type'),
    default: after('default'),
    comment: after('comment'),
  };
}

/** 이동할 수 있는 칸 종류(SPEC-UI-003 design.md §2.2). UQ 표시는 칸이 아니다 */
export type CellField = 'key' | 'name' | 'physical' | 'type' | 'nn' | 'default' | 'comment';

/** 진짜 칸 하나의 가로 범위(테이블 왼쪽 끝 기준 월드 px) */
export interface CellSpan {
  readonly field: CellField;
  readonly start: number;
  readonly end: number;
}

// @MX:ANCHOR: [AUTO] 칸 분할 — 이동 칸 목록(focus.ts), 칸 사각형(getCellRect), 포인터 칸 판정이 같은 분할을 쓴다
// @MX:REASON: 셋이 다른 경계를 쓰면 눌린 칸과 테두리·편집기 자리가 어긋난다(SPEC-UI-003 design.md §3.1·§5)
/**
 * 행 띠를 진짜 칸으로 빈틈없이 나눈다: 첫 칸은 행 왼쪽 끝부터, 다음 칸은 자기 시작부터, 각 칸은 다음 칸 시작까지, 마지막 칸은 행 오른쪽 끝까지.
 * 이동 대상이 아닌 UQ 표시와 칸 사이 간격은 앞 칸에 붙는다
 */
export function cellSpans(layout: TableLayout): CellSpan[] {
  const placed = layout.cells.filter((c) => c.kind !== 'uq');
  return placed.map((c, k) => ({
    // 칸 종류 이름이 곧 칸 값이다(아이콘 칸만 key)
    field: (c.kind === 'icon' ? 'key' : c.kind) as CellField,
    start: k === 0 ? 0 : c.start,
    end: placed[k + 1]?.start ?? layout.width,
  }));
}

/** 행 왼쪽 끝에서 dx(월드)인 점의 칸. 행 밖의 점은 가까운 끝 칸이다 */
export function cellFieldAt(layout: TableLayout, dx: number): CellField | null {
  const spans = cellSpans(layout);
  return (spans.find((s) => dx < s.end) ?? spans[spans.length - 1])?.field ?? null;
}

// @MX:ANCHOR: [AUTO] 테이블 크기·칸 위치 — 렌더링 데이터(상자 크기·행·도킹), 글리프 배치, 이름 사각형, AC-ENG-017 시험이 같은 결과를 쓴다
// @MX:REASON: 크기 계산과 글자 배치가 같은 칸 위치를 써야 글자가 잘리거나 칸이 겹치지 않는다(M5·M4 글자 잘림의 원인이 둘의 불일치였다).
// 계산은 공유 표 크기 모듈(measureTable) 하나이므로 배치·erd check 크기와도 같다(SPEC-LAYOUT-001 REQ-LAY-025)
export function layoutTable(
  table: Table,
  view: ResolvedView,
  measure: TextMeasure,
  order: readonly ColumnCell[] = NOTATION.columnOrder,
  // 타입 칸 표시 글자(SPEC-DB-001 design.md §6.2). 렌더링 데이터는 컬럼 단위 캐시(RenderData.typeText)를 넘긴다
  typeText: (column: Column) => string = (c) => columnTypeText(c, view.names, view.target),
): TableLayout {
  return measureTable(table, view, measure, typeText, order);
}
