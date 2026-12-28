// 공유 표 크기 모듈 (SPEC-LAYOUT-001 REQ-LAY-025, design.md §10.1; 규칙은 SPEC-ENGINE-001 T-050·T-069, design.md §3.3.1).
// 렌더러(table-size.ts layoutTable), 배치 입력(layout/input.ts estimateTableSize), erd check 겹침 사각형이 모두 이 계산을 쓴다.
// 접힌 테이블은 헤더와 PK 영역(PK 행)만 보인다. 크기는 보이는 행과 보기 설정(이름 표시, 항목별 보이기)에 맞춘다:
//  높이 = 헤더 + 보이는 행 수 × 행 높이, 너비 = 가장 긴 줄 + 오른쪽 여백(최소 폭, 상한 없음). 수는 모두 NOTATION(표기 설정 파일) 한 곳에 있다.
// 줄은 시안 A2의 칸으로 맞춘다: [아이콘] 이름 [물리명] | 타입 | UQ | NN | 기본값 | 주석. 이름·타입 칸은 그 테이블에서 가장 긴 값에 맞추므로
// 긴 타입이 UQ·NN 칸과 겹치지 않고 그만큼 테이블이 넓어진다. UQ·NN 칸은 그 항목이 보이면 표시가 없는 테이블에도 같은 자리를 둔다.
// 이 모듈은 dialects(물리 타입 대응표)를 가져오지 않는다: @erd-js/core/layout이 이 모듈을 쓰기 때문이다(REQ-LAY-025, §G).
// 물리 타입 글은 호출자가 typeText로 준다(렌더러는 view-settings.ts columnTypeText). 순수 계산만 둔다(REQ-ENG-024).
import type { Column, NameDisplay, Schema, Table } from '../model/types.js';
import { displayedColumns, pkAreaRows } from './display-order.js';
import { NOTATION, type ColumnCell } from './notation.config.js';

/** 글자 폭(월드 px): 글자 크기 sizePx로 text를 그린 진행 폭의 합 */
export type TextMeasure = (text: string, sizePx: number) => number;

/** 100% 확대 글자 크기(월드 px, design-direction.md §4): 헤더 13, 컬럼 이름 12, 타입·기본값·주석 11, UQ·NN 10 */
export const TEXT_SIZE = { header: 13, column: 12, type: 11, mark: 10 } as const;

/** 항목별 보이기·숨기기 이름(design.md §3.3 가까이 단계): 타입, 키 표시(PK 열쇠·FK 사슬 아이콘과 UQ, T-069·T-070), NULL(NN), 기본값, 주석 */
export const VISIBLE_FIELD_NAMES = ['type', 'pk', 'nn', 'default', 'comment'] as const;
export type VisibleField = (typeof VISIBLE_FIELD_NAMES)[number];

// @MX:NOTE: [AUTO] 항목 목록을 정하지 않았을 때(보기 설정이 없거나 visibleFields 키가 없을 때)는 다섯 항목 모두 보인다.
// 명시적인 빈 목록만 모두 숨긴다. 사용자 결정 2026-11-09, SPEC-ENGINE-001 progress.md §E.2 M6c(막힘 E7-1) 참고
export const DEFAULT_VISIBLE_FIELDS: readonly VisibleField[] = VISIBLE_FIELD_NAMES;
/** 보기 설정이 없을 때의 이름 표시. M5까지의 그림(논리명, 없으면 물리명)과 같다 */
export const DEFAULT_NAMES: NameDisplay = 'logical';
const NAMES: readonly NameDisplay[] = ['logical', 'physical', 'both'];

/** 크기를 정하는 보기 설정: 이름 표시와 항목별 보이기. 렌더러의 ResolvedView가 이 꼴을 품는다 */
export interface SizeView {
  readonly names: NameDisplay;
  readonly fields: Readonly<Record<VisibleField, boolean>>;
}

/** 스키마의 보기 설정에서 크기에 쓰는 부분을 푼다(view-settings.ts resolveView와 같은 규칙, 대상 DB는 보지 않음) */
export function sizeViewOf(schema: Pick<Schema, 'view'>): SizeView {
  const v = schema.view;
  const names = v?.names ?? DEFAULT_NAMES;
  const on = new Set<string>(v?.visibleFields ?? DEFAULT_VISIBLE_FIELDS);
  const fields = Object.fromEntries(VISIBLE_FIELD_NAMES.map((f) => [f, on.has(f)])) as Record<
    VisibleField,
    boolean
  >;
  return { names: NAMES.includes(names) ? names : DEFAULT_NAMES, fields };
}

/** 보기 설정이 없는 스키마의 크기 보기(논리명, 다섯 항목 모두 보임) */
// 순수 호출 표시: 이 값을 쓰지 않는 번들(배치 워커 등)에서 모듈째 빠지게 한다(SPEC-LAYOUT-001 L26)
export const DEFAULT_SIZE_VIEW: SizeView = /* @__PURE__ */ sizeViewOf({});

/** 이름 표시 방식의 앞 이름(논리 쪽)과 뒤 이름(둘 다 보기의 물리명). design-direction.md §4 "둘 다" 보기 */
export function displayNames(
  item: { readonly logicalName?: string | undefined; readonly physicalName: string },
  names: NameDisplay,
): { readonly primary: string; readonly secondary: string | null } {
  if (names === 'physical') return { primary: item.physicalName, secondary: null };
  const logical = item.logicalName;
  if (names === 'both' && logical !== undefined) {
    return { primary: logical, secondary: item.physicalName };
  }
  return { primary: logical ?? item.physicalName, secondary: null };
}

// @MX:NOTE: [AUTO] 글꼴 없는 글자 폭 규칙 하나(design.md §10.3): 넓은 글자(U+2E80 이상, 한글·한자 등) 1 em, 그 밖 0.6 em.
// 렌더링 데이터 기본 측정(브라우저 밖), 글리프 배치의 아틀라스에 없는 글자, 측정 함수 없이 부르는 estimateTableSize·buildLayoutInput이
// 같이 쓴다(전에는 배치 기본만 7/12 em이었다). CLI·검사·headless 배치는 Pretendard 폭 표를 넘긴다(REQ-LAY-026)
/** 글꼴 없는 글자 하나의 진행 폭(글자 크기 배) */
export const estimatedAdvance = (ch: string): number =>
  (ch.codePointAt(0) as number) > 0x2e7f ? 1 : 0.6;

/** 글꼴 없는 글자 폭 추정(estimatedAdvance 합). 브라우저 밖(시험)의 기본 TextMeasure */
export const estimateTextWidth: TextMeasure = (text, size) => {
  let w = 0;
  for (const ch of text) w += size * estimatedAdvance(ch);
  return w;
};

/** 테이블 하나의 크기와 칸 위치(테이블 왼쪽 끝 기준 월드 px). 칸이 없으면 null */
export interface TableLayout {
  readonly width: number;
  readonly height: number;
  /** 보이는 행의 컬럼(표시 순서). 접힌 테이블은 PK 컬럼만 */
  readonly columns: readonly Column[];
  /** 표시 순서 앞쪽 PK 영역의 행 수(없으면 0) */
  readonly pkRows: number;
  /** 아이콘 칸 시작(키 표시 항목을 숨기면 null) */
  readonly iconX: number | null;
  /** 이름 시작: 아이콘 칸이 있으면(키 표시 항목) 아이콘 뒤, 없으면 헤더 글자와 같은 자리 */
  readonly nameX: number;
  /** 이름 칸(논리 이름·물리명)의 끝 */
  readonly namesEnd: number;
  /** "둘 다" 보기의 물리명 칸 시작 */
  readonly physicalX: number | null;
  readonly typeX: number | null;
  /** UQ 칸 가운데(키 표시 항목을 따른다) */
  readonly uqCenter: number | null;
  /** NN 칸 가운데 */
  readonly nnCenter: number | null;
  readonly defaultX: number | null;
  readonly commentX: number | null;
  /** 놓은 칸(칸 순서 목록 차례, design.md §3.5 columnOrder). 칸 경계는 글자 오른쪽 한계(cellLimits)에 쓴다 */
  readonly cells: readonly PlacedCell[];
}

/** 행에 놓은 칸 하나(테이블 왼쪽 끝 기준 월드 px) */
export interface PlacedCell {
  readonly kind: ColumnCell;
  /** 칸 시작(UQ·NN은 가운데 − 표시 반폭) */
  readonly start: number;
  /** 칸 끝 */
  readonly end: number;
  /** 앞 칸 글자가 넘지 않을 경계 */
  readonly boundary: number;
}

// @MX:ANCHOR: [AUTO] 공유 표 크기 — 렌더러(layoutTable), 배치 입력(estimateTableSize·buildLayoutInput), erd check 겹침 사각형이 모두 부른다
// @MX:REASON: 바꾸면 그림 기준 이미지와 배치 결과, erd check 겹침 판정이 함께 바뀐다. 셋이 다른 규칙을 쓰면 배치 결과가 그림에서 겹친다(SPEC-LAYOUT-001 L11)
// @MX:SPEC: SPEC-LAYOUT-001
/** 테이블 크기와 칸 위치. typeText는 타입 칸 글자(호출자가 줌: 렌더러는 물리 타입 글, 배치·검사는 저장 dataType) */
export function measureTable(
  table: Table,
  view: SizeView,
  measure: TextMeasure,
  typeText: (column: Column) => string = (c) => c.dataType,
  order: readonly ColumnCell[] = NOTATION.columnOrder,
): TableLayout {
  const { fields, names } = view;
  // 행 배치 값은 함수 안에서 읽는다: 모듈 최상위의 속성 읽기는 번들러가 지우지 못해 배치 워커에 표기 표가 들어간다(L26)
  const L = NOTATION.row;
  const columns = displayedColumns(table);
  const widest = (values: readonly string[], size: number): number => {
    let w = 0;
    for (const v of values) w = Math.max(w, measure(v, size));
    return w;
  };
  const primaryWidth = widest(
    columns.map((c) => displayNames(c, names).primary),
    TEXT_SIZE.column,
  );
  const secondaries: string[] = [];
  for (const c of columns) {
    const n = displayNames(c, names);
    if (n.secondary !== null) secondaries.push(n.secondary);
  }
  const defaults: string[] = [];
  const comments: string[] = [];
  for (const c of columns) {
    if (c.defaultValue !== undefined) defaults.push(c.defaultValue);
    if (c.comment !== undefined) comments.push(c.comment);
  }
  const hasRows = columns.length > 0;
  /** 칸마다 놓을지(보기 설정·값): UQ·NN은 보이는 설정이면 표시가 없는 테이블에도 자리를 둔다(시안 A2). UQ는 키 표시 항목을 따른다 */
  const shown: Record<ColumnCell, boolean> = {
    icon: fields.pk,
    name: true,
    physical: secondaries.length > 0,
    type: fields.type && hasRows,
    uq: fields.pk && hasRows,
    nn: fields.nn && hasRows,
    default: fields.default && defaults.length > 0,
    comment: fields.comment && comments.length > 0,
  };
  /** 칸 너비(UQ·NN은 가운데 ± 표시 반폭) */
  const width: Record<ColumnCell, number> = {
    icon: NOTATION.iconSize,
    name: primaryWidth,
    physical: widest(secondaries, TEXT_SIZE.column),
    type: widest(columns.map(typeText), TEXT_SIZE.type),
    uq: 2 * L.markHalf,
    nn: 2 * L.markHalf,
    default: widest(defaults, TEXT_SIZE.type),
    comment: widest(comments, TEXT_SIZE.type),
  };
  const isMark = (kind: ColumnCell | undefined): boolean => kind === 'uq' || kind === 'nn';
  /**
   * 앞 칸 끝 → 이 칸 시작 간격(칸 종류가 정함, 시안 A2): 행 첫 칸은 아이콘·헤더 글자 자리, 아이콘 뒤 이름, 물리명, 타입,
   * 첫 표시 칸(가운데 = 앞 칸 끝 + 첫 표시 가운데 거리), 표시 칸 뒤 표시 칸(가운데끼리 거리), 기본값·주석
   */
  const lead = (kind: ColumnCell, prev: ColumnCell | undefined): number => {
    if (prev === undefined) return kind === 'icon' ? L.iconLeft : L.headerLeft;
    switch (kind) {
      case 'icon':
        return L.iconLeft;
      case 'name':
        return prev === 'icon' ? L.nameLeft - L.iconLeft - NOTATION.iconSize : L.physicalGap;
      case 'physical':
        return L.physicalGap;
      case 'type':
        return L.typeGap;
      case 'uq':
      case 'nn':
        return isMark(prev) ? L.markCenterGap - 2 * L.markHalf : L.firstMarkCenter - L.markHalf;
      default:
        return L.gap;
    }
  };
  const cells: PlacedCell[] = [];
  /** 지금까지 놓은 칸의 끝 */
  let x = 0;
  for (const kind of order) {
    if (!shown[kind]) continue;
    const prev = cells[cells.length - 1]?.kind;
    const gap = lead(kind, prev);
    const start = x + gap;
    x = start + width[kind];
    // 경계: 표시 칸은 칸 시작(가운데 − 반폭), 글자 칸은 간격의 가운데
    cells.push({ kind, start, end: x, boundary: isMark(kind) ? start : start - gap / 2 });
  }
  const at = (kind: ColumnCell): number | null => cells.find((c) => c.kind === kind)?.start ?? null;
  const center = (kind: ColumnCell): number | null => {
    const s = at(kind);
    return s === null ? null : s + L.markHalf;
  };
  const nameCell = cells.find((c) => c.kind === 'name') as PlacedCell;
  const physicalCell = cells.find((c) => c.kind === 'physical');
  // 마지막 칸 끝 + 오른쪽 여백
  const rowsEnd = hasRows ? x + L.rightPadding : 0;
  const header = displayNames(table, names);
  const headerWidth =
    measure(header.primary, TEXT_SIZE.header) +
    (header.secondary === null ? 0 : L.headerGap + measure(header.secondary, TEXT_SIZE.header));
  const headerEnd = L.headerLeft + headerWidth + L.rightPadding;
  return {
    // 정수로 올린다: 테두리가 픽셀 사이에 걸리지 않고, 끝점 좌표(Float32 필드)가 상자 끝과 정확히 같다
    width: Math.ceil(Math.max(L.minWidth, headerEnd, rowsEnd)),
    height: NOTATION.headerHeight + NOTATION.rowHeight * columns.length,
    columns,
    pkRows: pkAreaRows(columns),
    iconX: at('icon'),
    nameX: nameCell.start,
    namesEnd: physicalCell ? physicalCell.end : nameCell.end,
    physicalX: physicalCell ? physicalCell.start : null,
    typeX: at('type'),
    uqCenter: center('uq'),
    nnCenter: center('nn'),
    defaultX: at('default'),
    commentX: at('comment'),
    cells,
  };
}
