// 렌더링 데이터 (SPEC-ENGINE-001 design.md §1·§2, REQ-ENG-002·007, T-009·T-010·T-012·T-015).
// 모델(Schema)을 읽어 필드별 타입 배열로 옮긴다. 모델은 읽기만 하고 바꾸지 않는다(지워도 모델은 그대로, AC-ENG-002).
// 요소 하나가 바뀌면 그 요소의 칸만 다시 쓰고 더러운 구간으로 표시한다. 실제 GPU 업로드는 프레임 시작 업로드 단계(upload.ts)다.
import { objectRect, visibleObjects } from '../../interaction/canvas-object.js';
import { GROUP_SIDE, GROUP_TITLE } from '../../layout/group-box.js';
import type {
  Column,
  Group,
  Relationship,
  RelationshipSidePins,
  Schema,
  Table,
} from '../../model/types.js';
import { foldedAs } from '../../model/fold.js';
import { isMarkedForeignKey } from '../../model/relationship-columns.js';
import { visiblePosition } from '../area-position.js';
import { parseHexColor, type Rgb } from '../colors.js';
import { displayOrder } from '../display-order.js';
import { findJunctions, routeBundle, type BundleInput, type Junction } from '../edges/bundle.js';
import {
  createPlacedLines,
  crossesRect,
  edgesOf,
  DETOUR_MAX_NEAR,
  detourWindow,
  findDetour,
  isTight,
  spreadDetour,
  type DetourInput,
  type PlacedLines,
} from '../edges/detour.js';
import { labelText } from '../edges/label.js';
import { pinnedLoopSide, pinnedRoute } from '../edges/pin.js';
import type { EdgeRoute, TableSide } from '../edges/route.js';
import { lineTargetBoxes } from '../line-targets.js';
import { pathsBetween, untangle, type KnownPaths, type TangledLine } from '../edges/untangle.js';
import { allocateSpace, classifySpace, slotKey, type SpaceEntry } from '../edges/side-space.js';
import {
  bentRoute,
  endPoints,
  findFreeDetour,
  findSideDetour,
  makeRoom,
  nearestPlace,
  pinnedEnds,
  placeEnds,
  routeSides,
  sidePinsOf,
  type SideEnd,
  type SideEndInput,
  type SidePoint,
} from '../edges/sides.js';
import type { Lineage } from '../lineage.js';
import { childMinLength, endDistance, endGap, endSolidLength, laneBase } from '../notation.js';
import {
  displayedColumns,
  estimateTextWidth,
  layoutTable,
  type TableLayout,
  type TextMeasure,
} from '../table-size.js';
import { paletteNumber } from '../palette.js';
import { buildPackedRTree } from '../spatial-index/rtree.js';
import { createStacking, type Stacking } from '../stacking.js';
import { FOLDED, groupTitleLayout, type GroupTitleLayout } from '../group-title.js';
import { LIGHT_THEME, rowTextColors, type ThemeTokens } from '../theme.js';
import { columnTypeText, resolveView, type ResolvedView } from '../view-settings.js';
import {
  EDGE_GAP_HEAD_DIAMOND,
  EDGE_GAP_HEAD_RING,
  EDGE_GAP_TAIL_RING,
  EDGE_STYLE_ACTIVE,
  EDGE_STYLE_DIM,
  EDGE_STYLE_HOVER,
  EDGE_STYLE_LINKED,
  EDGE_STYLE_SELECTED,
  createEdgeData,
  type EdgeData,
  type Segment,
} from './edges.js';
import { HIDDEN_BIT, isHidden } from './field.js';
import { createGlyphData, type GlyphData } from './glyphs.js';
import { createMarkerData, type MarkerData } from './markers.js';
import { createSymbolData, type SymbolData } from './symbols.js';
import {
  HEADER_HEIGHT,
  ROW_HEIGHT,
  ROW_KIND_ACTIVE,
  ROW_KIND_CURSOR,
  ROW_KIND_DROP_NO,
  ROW_KIND_DROP_OK,
  ROW_KIND_FILL_SHIFT,
  ROW_KIND_FK,
  ROW_KIND_HIGHLIGHT,
  ROW_KIND_PK,
  ROW_KIND_PK_AREA_END,
  ROW_KIND_SELECTED,
  ROW_KIND_TABLE_END,
  createRowData,
  type RowData,
} from './rows.js';
import {
  BOX_FLAG_FOCUSED,
  BOX_FLAG_SELECTED,
  GROUP_FLAG_COLLAPSED,
  GROUP_FLAG_DROP_TARGET,
  TABLE_FLAG_HAS_PK,
  createBoxData,
  packRgb,
  type BoxData,
  type Rect,
} from './tables.js';

export { HEADER_HEIGHT, ROW_HEIGHT } from './rows.js';
export type { Rect } from './tables.js';

/** 위치 없는 테이블의 첫 프레임 임시 격자 간격(월드 px, T-060) */
const GRID_GAP = 80;
/**
 * 그룹 상자 위쪽 여백 = 제목 띠 높이(월드 px). 제목은 이 띠 세로 가운데에 그린다(glyph-atlas/instances.ts).
 * 값과 상자 식(옆·아래 여백 GROUP_SIDE)은 그룹 상자 규칙 모듈(layout/group-box.ts) 하나가 정한다: 배치·겹침 풀기·erd check와 같은 상자다
 */
export { GROUP_TITLE as GROUP_TITLE_HEIGHT } from '../../layout/group-box.js';
/** 접힌 그룹 제목 상자의 세로 가운데(관계선이 붙는 높이). 펼친 그룹의 제목 자리는 group-title.ts가 배율로 정한다 */
export const GROUP_TITLE_CENTER = FOLDED.center;
// @MX:NOTE: [AUTO] 접힌 그룹 제목 상자 상수(SPEC-EDIT-001 design.md §2.1, DE14). 상자 너비 = max(최소, ceil(글 왼쪽 + 글 폭 + 오른쪽 여백)).
// 글 폭은 GROUP_TITLE_TEXT 크기로 잰다. 펼친 탭의 폭도 이 값에서 비율로 구한다
export const GROUP_TITLE_TEXT = FOLDED.text;
export const GROUP_TITLE_TEXT_LEFT = FOLDED.textLeft;
/** 접힌 그룹 제목 상자 높이·최소 너비·글 오른쪽 여백·모서리 반지름(월드 px) */
export const GROUP_BOX_HEIGHT = 40;
export const GROUP_BOX_MIN_WIDTH = 120;
export const GROUP_BOX_RIGHT = 12;
export const GROUP_BOX_RADIUS = 6;
/** 이보다 작게(화면 px) 보일 글자는 그리지 않는다(멀리 단계 이름·그룹 제목) */
export const TEXT_CUTOFF_PX = 4;
/** "바깥 관계 N" 표시(SPEC-AREA-001 design.md §5.1): 글자 크기(월드 px)와 상자 오른쪽 끝에서 띄우는 거리 */
export const OUTSIDE_TEXT_SIZE = 11;
export const OUTSIDE_GAP = 6;

/** 영역 탭 테이블의 "바깥 관계 N" 표시: 글과 월드 사각형(머리줄 띠 높이) */
export interface OutsideMarker {
  readonly text: string;
  readonly rect: Rect;
}
/**
 * 고른 그룹 바탕색을 캔버스색에 섞는 비율(2026-11-21 사용자 요청: 바탕색도 투명하게, 테마를 바꿔도 관계선이 보이게).
 * 어두운 캔버스(밝기 0.5 미만)에서는 덜 섞는다: 밝은 파스텔을 35% 섞으면 어두운 테마에서 탁한 회색이 된다
 */
export const GROUP_FILL_ALPHA = { light: 0.35, dark: 0.18 } as const;

/** 캔버스색 밝기로 고른 바탕색 섞는 비율 */
export const groupFillAlpha = (canvas: Rgb): number =>
  0.2126 * canvas[0] + 0.7152 * canvas[1] + 0.0722 * canvas[2] < 0.5
    ? GROUP_FILL_ALPHA.dark
    : GROUP_FILL_ALPHA.light;

export interface RenderDataOptions {
  /** 글자 폭 함수(내용 맞춤 크기). 기본은 추정값(estimateTextWidth). 브라우저는 Canvas2D 진행 폭(createErd) */
  readonly measure?: TextMeasure;
  /** 처음 테마 토큰. 기본 밝은 테마 */
  readonly theme?: ThemeTokens;
}

/** 관계선 한쪽 끝: 붙은 점(월드), 붙은 쪽(같은 행 비켜 그리기는 T-071에서 없앰 — 줄기 묶기가 대신한다) */
export interface EdgeEnd {
  readonly x: number;
  readonly y: number;
  readonly side: TableSide;
  /** 접힌 그룹 제목 상자에 붙은 끝이면 그 그룹 ID(도킹 노치 없음, SPEC-EDIT-001 design.md §3.2) */
  readonly group?: string;
  /** 합친 관계들의 방향·카디널리티가 달라 끝 기호를 그리지 않는 끝(design.md §3.3) */
  readonly bare?: boolean;
}

export type { Junction } from '../edges/bundle.js';

export interface EdgeEnds {
  readonly parent: EdgeEnd;
  readonly child: EdgeEnd;
  /** 선 하나로 합친 관계가 둘 이상이면 그 관계 ID(칸 번호 순, 첫째가 이 칸의 관계). 라벨을 그리지 않는다 */
  readonly members?: readonly string[];
}

/** 포커스 고리를 그릴 칸: 테이블 상자 또는 그룹 상자(SPEC-EDIT-001 REQ-EDIT-010) */
export interface FocusMark {
  readonly kind: string;
  readonly id: string;
}

/** 요소 하나의 장식 표시: 꾸밈 팔레트 번호(0 = 없음) */
export interface DecorationMarks {
  readonly highlight: number;
  readonly badge: number;
}

export interface RenderData {
  readonly tables: BoxData;
  readonly groups: BoxData;
  readonly rows: RowData;
  readonly edges: EdgeData;
  readonly glyphs: GlyphData;
  readonly symbols: SymbolData;
  /** 끝 기호 선 부품(M9 T-092, design.md §3.4 "끝 기호 그리기") */
  readonly markers: MarkerData;
  /**
   * 테이블 쌓기 순위(M9 design.md §3.7, D-24). 엔진 상태이며 모델·직렬화에 넣지 않는다. 처음은 모델 순서, 새로 들어온 테이블은 맨 위,
   * 지운 테이블 순위는 버린다(남은 테이블은 외부 교체 뒤에도 그대로)
   */
  readonly stacking: Stacking;
  /**
   * 테이블들을 상대 순서를 지켜 쌓기 순서 맨 위로 올린다(선택·드래그 시작, design.md §6.1). 모델 명령이 아니다.
   * 순위가 바뀌었으면 true(이미 맨 위 자리를 같은 순서로 차지하면 false). 판(version)은 올리지 않는다(그리기 목록은 그대로)
   */
  raiseTables(tableIds: readonly string[]): boolean;
  /** 렌더링 데이터를 바꿀 때마다 는다(기호처럼 데이터에 기대는 화면 요소를 다시 만들지 판단) */
  readonly version: number;
  /** 렌더링 데이터가 반영한 모델(읽기 전용) */
  readonly schema: Schema;
  /** 지금 그리기에 쓰는 보기 설정(모델 Schema.view에서 계산, T-049) */
  readonly view: ResolvedView;
  /** 지금 테마 토큰(T-052) */
  readonly theme: ThemeTokens;
  setSchema(schema: Schema): void;
  /** 테이블 칸의 크기·열 위치(내용 맞춤, T-050) */
  layoutAt(index: number): TableLayout | undefined;
  /** 테이블 칸의 보이는 행 컬럼(표시 순서 — PK 영역 먼저, 접힌 테이블은 PK 컬럼만). 행 j = rowColumns(i)[j] */
  rowColumns(index: number): readonly Column[];
  /**
   * 컬럼 타입 칸의 표시 글자(SPEC-DB-001 design.md §6.1): 지금 보기의 이름 표시와 실효 대상으로 정한다. 컬럼 단위로 캐시한다.
   * 글리프 수집·그리기와 타입 칸 너비가 같은 값을 쓴다(REQ-DB-015)
   */
  typeText(column: Column): string;
  /**
   * 테이블 칸의 PK 영역(design.md §3.3.1): 바탕 사각형(첫 행 ~ 마지막 PK 행)과 구분선 y(마지막 PK 행 아래 경계). PK 컬럼이 없으면 null.
   * 행 파이프라인은 PK 행에 pkArea.fill을 깔고 PK 영역 끝 행(ROW_KIND_PK_AREA_END)의 아래 1px에 pkArea.divider를 긋는다
   */
  pkArea(index: number): (Rect & { readonly dividerY: number }) | null;
  /**
   * 모델의 보기 설정·주제 영역이 바뀐 뒤 부른다. 그리기용 보기 설정이 바뀌었으면 모든 테이블 크기·숨김(주제 영역 필터)과
   * 관계선을 다시 맞추고 true. 저장소 동기화(store-sync)가 보기·주제 영역 변경 이벤트에서 부른다
   */
  refreshView(): boolean;
  /** 글자 폭 함수를 바꾸고 모든 테이블 크기를 다시 맞춘다(글꼴이 바뀐 뒤, createErd) */
  setMeasure(measure: TextMeasure): void;
  /** 지금 글자 폭 함수로 잰 폭(월드 px). 캔버스 글자 물건의 높이(줄 수)를 그리기 밖에서 잴 때 쓴다(SPEC-CANVAS-001 §4.3) */
  textWidth(text: string, size: number): number;
  /** 테마 토큰을 바꾼다: 기본 헤더색·그룹 기본색을 다시 쓰고 글자(색)를 다시 만들게 한다. 글리프 아틀라스는 그대로(design.md §3.5) */
  setTheme(theme: ThemeTokens): void;
  /**
   * 계보 조명(T-053): null이면 조명·흐림 없음. 아니면 계보 관계선에 강조 비트, 나머지 관계선에 흐림 비트, 도킹 행에 강조 행 비트.
   * 바뀐 칸의 모양·종류 필드만 더러워지고 판이 오른다. 바뀌었으면 true
   */
  setLineage(lineage: Lineage | null): boolean;
  /**
   * 연결 드래그 놓기 표시(SPEC-REL-001 REQ-REL-013): `테이블 ID#컬럼 ID` → 'ok'(놓을 수 있음)·'no'(놓을 수 없음). null이면 표시 없음.
   * 바뀐 테이블의 행 종류 필드만 더러워지고 판이 오른다. 바뀌었으면 true
   */
  setDropMarks(marks: ReadonlyMap<string, 'ok' | 'no'> | null): boolean;
  /**
   * 관계 강조(SPEC-REL-001 REQ-REL-014, design.md §10.1): 선택한 관계와 마우스 아래 관계에 선택·호버 비트를 켜고, 그 관계들의
   * 부모 키 행·자식 FK 행에 강조 행 종류 값을 둔다(없는 ID는 무시). 바뀐 칸의 모양·종류 필드만 더러워지고 판이 오른다. 바뀌었으면 true
   */
  setEmphasis(selected: Iterable<string>, hovered: string | null): boolean;
  /**
   * 고른 줄·칸 위치 줄과 자리표시 테이블(SPEC-UI-003 design.md §4). 키는 `테이블 ID#컬럼 ID`. near는 지금 가까운 단계인가:
   * 글자색이 실제로 바뀌는 테이블만, 가까운 단계에서만 글리프를 다시 만들게 한다(plan.md R20). 바뀌었으면 true
   */
  setRowMarks(
    selected: ReadonlySet<string>,
    cursor: string | null,
    placeholders: ReadonlySet<string>,
    near: boolean,
  ): boolean;
  /** 그 행을 칠한 강조(놓기 표시가 앞서면 null). 글자색을 고를 때 쓴다 */
  rowPaint(tableId: string, columnId: string): 'selected' | 'cursor' | null;
  /**
   * 플러그인 장식 지도(SPEC-PLUGIN-002 design.md §6.2): 대상 ID(테이블·컬럼) → 강조·배지 팔레트 번호. 바뀐 대상의 테이블만 행 종류를
   * 다시 쓰고 글리프를 다시 만들게 한다. 바뀐 것이 있으면 참
   */
  setDecorations(map: ReadonlyMap<string, DecorationMarks>): boolean;
  /** 그 요소의 장식(없으면 undefined) */
  decorationOf(id: string): DecorationMarks | undefined;
  /** 그 테이블 칸에 자리표시를 그리는가 */
  hasPlaceholders(index: number): boolean;
  /** 테이블 칸의 모델 객체(글자 배치용) */
  tableAt(index: number): Table | undefined;
  /** 그룹 칸의 모델 객체(제목 글자용) */
  groupAt(index: number): Group | undefined;
  /** 제목 크기의 배수(기본 1). PNG 내보내기가 그림 배율만큼 키운다 */
  titleScale: number;
  /** 접힌 그룹 칸인가 */
  isFolded(index: number): boolean;
  /** 이 배율에서 그룹 칸의 제목 자리(group-title.ts). 그리지 않으면 null */
  titleLayout(index: number, zoom: number): GroupTitleLayout | null;
  /** 그룹 칸의 제목 글자: 펼치면 이름, 접으면 "이름 · N"(N = 필터를 지난 소속 수, SPEC-EDIT-001 design.md §2.1) */
  groupTitle(index: number): string;
  /** 테이블이 접힌 그룹의 숨은 소속이면 그 그룹 ID, 아니면 null(주제 영역 필터로 숨은 테이블도 null) */
  collapsedGroupOf(tableId: string): string | null;
  /**
   * 영역 탭에서 그려지는 소속 테이블의 "바깥 관계 N" 표시(SPEC-AREA-001 REQ-AREA-012). N = 한 끝만 영역 밖인 관계 수.
   * "전체" 탭, 숨은 테이블(영역 밖·접힌 그룹 안), N = 0이면 null. 누르기 판정에 쓰지 않는다
   */
  outsideMarker(tableId: string): OutsideMarker | null;
  relationshipsOfTable(tableId: string): string[];
  /** 관계 칸의 모델 객체(끝 표시용) */
  relationshipAt(slot: number): Relationship | undefined;
  /** 관계 칸의 두 끝(끝 표시·도킹 노치용). 그릴 수 없는 관계면 undefined */
  edgeEnds(slot: number): EdgeEnds | undefined;
  /** 관계가 속한 줄기 열쇠(design.md §3.4 "줄기 묶기"). 그리지 않는 관계면 undefined */
  trunkOf(relationshipId: string): string | undefined;
  /** 줄기 열쇠의 구성원 수(관계 라벨은 구성원이 하나인 줄기에만, SPEC-REL-001 design.md §10.4) */
  trunkSize(key: string): number;
  /**
   * 관계 칸이 주인인 갈림점(2개 이하): 그 점을 지나는 같은 줄기 관계 가운데 칸 번호가 가장 작은 관계가 주인이다.
   * 바뀐 줄기만 다시 계산한다(관계가 움직이기 전·뒤에 속한 줄기, REQ-ENG-007)
   */
  junctionsOf(slot: number): readonly Junction[];
  /**
   * 관계의 옆면 공간 배정 기록(design.md §3.4 "옆면 공간과 통로 배정", AC-ENG-008 (4)): 공간 키(`테이블|옆면`), 순번, 통로 거리 o.
   * 좁은 틈 줄기도 부모 옆면 공간의 자리를 가진다. 그리지 않는 관계면 undefined
   */
  laneRecord(relationshipId: string): LaneRecord | undefined;
  /**
   * 이웃 범위(design.md §3.4 "부분 갱신", AC-ENG-007): 테이블 T, 또는 T와 관계로 이어진 테이블(이웃 테이블)에 한 끝이 붙은 관계 ID.
   * T를 움직일 때 다시 계산하는 관계는 모두 이 안이다
   */
  neighbourRange(tableId: string): string[];
  /** 마지막 호출 뒤 렌더링 데이터(관계 칸)를 다시 쓴 관계 ID를 돌려주고 비운다(AC-ENG-007 (1) 시험용 기록) */
  drainRewritten(): string[];
  /** 테이블 칸을 모델과 맞춘다. 위치만 바뀌었으면 이동 경로(moveTable)로 처리한다 */
  syncTable(table: Table, force?: boolean): void;
  removeTable(tableId: string): void;
  syncRelationship(relationship: Relationship): void;
  removeRelationship(relationshipId: string): void;
  syncGroup(group: Group): void;
  removeGroup(groupId: string): void;
  /**
   * 선택 표시: 주어진 테이블·그룹 칸의 선택 비트만 켜고 나머지는 끈다(없는 ID는 무시).
   * 바뀐 칸의 상태 비트 필드만 더러워지고 판(version)이 오른다. 바뀌었으면 true
   */
  setSelected(tableIds: Iterable<string>, groupIds: Iterable<string>): boolean;
  /** 키보드 포커스 표시: 이 테이블·그룹 칸의 포커스 비트만 켠다(null이면 모두 끔). 바뀌었으면 판이 오르고 true */
  setFocused(mark: FocusMark | null): boolean;
  /** 놓기 강조: 이 그룹 칸의 놓기 대상 비트만 켠다(null이면 모두 끔). 바뀌었으면 판이 오르고 true */
  setDropTarget(groupId: string | null): boolean;
  /** 테이블 위치만 바꾼다: 상자 x·y, 그 테이블 행, 글리프 구간, 연결된 관계선, 그룹 상자. 바뀌었으면 true */
  moveTable(index: number, x: number, y: number): boolean;
  /**
   * 다른 테이블에 가려진 관계선을 우회시킨다(SPEC-REL-001 design.md §10.6). 테이블을 끄는 동안에는 부르지 않는다: 그동안 움직이는 선은
   * 자동 경로다. 지난번 뒤 바뀐 자리의 영향을 받는 관계만 다시 찾고, 결과는 지금 배치만으로 정해진다. 바뀌었으면 판이 오르고 true.
   * budget은 이번에 할 계산량이다(시간이 아니라 양이라 어느 기기에서나 같은 번에 끝난다). 모자라면 그림을 바꾸지 않고
   * routesPending을 켜 두며, 다시 부르면 이어서 한다.
   * untangled가 false면 네 변에 나눠 붙인 선의 교차 줄이기를 뒤로 미룬다. 다음에 그냥 부르면 한다
   */
  settleRoutes(budget?: number, untangled?: boolean): boolean;
  /**
   * 네 변에 나눠 붙인 선의 구간 k나 한쪽 끝을 (x, y)로 옮겼을 때의 자리와 선분. 그림은 바꾸지 않는다. 옮길 수 없는 자리면 null.
   * 끝은 그 테이블의 가장 가까운 변에 붙고 나머지 길은 새로 찾는다
   */
  moveSideLine(
    relationshipId: string,
    move: { readonly part: number | 'parent' | 'child'; readonly x: number; readonly y: number },
  ): { readonly pins: RelationshipSidePins; readonly segments: readonly Segment[] } | null;
  /** 우회 계산이 남아 settleRoutes를 더 불러야 하는가 */
  readonly routesPending: boolean;
  /** 행 빈 구간이 많으면 압축한다 */
  compact(): void;
  /** 살아 있는 테이블·그룹 상자와 지금 탭 캔버스 물건의 경계 상자. 없으면 null */
  bounds(): Rect | null;
  /** 렌더링 데이터를 모두 지운다(모델은 그대로) */
  clear(): void;
}

/** 관계 하나의 옆면 공간 배정 기록 */
export interface LaneRecord {
  /** 옆면 공간 키: `테이블 ID|옆면(1 오른쪽, -1 왼쪽)` */
  readonly space: string;
  /** 그 공간 안 순번 */
  readonly rank: number;
  /** 기준 옆면에서 통로까지 거리 o */
  readonly offset: number;
}

/** 끝 요소 열쇠에서 제목 상자를 표시하는 머리 글자(테이블 ID와 겹치지 않게 제어 문자) */
const BOX_KEY = '\u0001';

/** 그릴 관계 모양: 끝 요소 열쇠로 바꾼 관계(경로 계산용), 합친 구성원, 제목 상자 끝, 끝 기호를 뺄 끝 */
interface Drawn {
  readonly rel: Relationship;
  readonly members: readonly string[];
  readonly parentGroup?: string;
  readonly childGroup?: string;
  readonly parentBare: boolean;
  readonly childBare: boolean;
}

/** position 밖의 필드가 모두 같은가(드래그 확정처럼 위치만 바뀐 갱신 판별) */
function onlyPositionDiffers(a: Table, b: Table): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) {
    if (key === 'position') continue;
    if (!Object.is(a[key as keyof Table], b[key as keyof Table])) return false;
  }
  return true;
}

function headerColor(table: Table, theme: ThemeTokens): number {
  return packRgb((table.color && parseHexColor(table.color)) || theme.tableHeader);
}

/** 행 키(`테이블 ID#컬럼 ID`)의 테이블 ID */
const tableOfRow = (key: string): string => key.slice(0, key.lastIndexOf('#'));

const sameSet = (a: ReadonlySet<string> | null, b: ReadonlySet<string> | null): boolean => {
  if (a === b) return true;
  if (a === null || b === null || a.size !== b.size) return false;
  for (const v of a) if (!b.has(v)) return false;
  return true;
};

// @MX:WARN: [AUTO] 실효 대상(target) 비교 — 이 비교에서 대상을 빼면 대상만 바뀐 변경에 refreshView()가 false를 돌려 다시 재지 않는다
// @MX:REASON: 대상을 바꿔도 낡은 타입 글자와 칸 너비가 남는다(SPEC-DB-001 plan.md B-12, AC-DB-010). 이름 표시도 표시 글자를 정하므로 둘 다 본다
const sameView = (a: ResolvedView, b: ResolvedView): boolean =>
  a.target === b.target &&
  a.names === b.names &&
  a.notation === b.notation &&
  a.subjectAreaId === b.subjectAreaId &&
  a.relationshipLabels === b.relationshipLabels &&
  a.relationshipSides === b.relationshipSides &&
  (Object.keys(a.fields) as (keyof ResolvedView['fields'])[]).every(
    (k) => a.fields[k] === b.fields[k],
  ) &&
  sameSet(a.areaTables, b.areaTables);

// @MX:ANCHOR: [AUTO] 렌더링 데이터 생성·갱신 — createErd, 저장소 동기화(store-sync), 이동 경로(move), 렌더러, 시험이 모두 거친다
// @MX:REASON: 필드 배치와 칸 번호 규칙이 셰이더 속성(pipelines/*.ts)·업로드(upload.ts)와 맞아야 한다. 칸 번호를 바꾸면 부분 업로드(REQ-ENG-007)가 깨진다
const sameSegments = (a?: readonly Segment[], b?: readonly Segment[]): boolean =>
  a?.length === b?.length && (a ?? []).every((s, k) => s.every((v, n) => v === b?.[k]?.[n]));

/** 네 변의 다른 빈자리를 찾거나 겹친 선을 벌릴 때 둘레 테이블 수의 상한. 넓은 도면을 가로지르는 긴 선은 오래 걸려 뺀다 */
const SIDE_NEAR = 40;
/** 교차를 줄여 볼 선 수의 상한. 선마다 다른 모든 선과 견주므로 많으면 하지 않는다 */
const UNTANGLE_MAX = 150;

/** 자동 경로로 그리는 관계 하나: 우회를 찾을 입력과 바뀌었는지 볼 지문 */
interface AutoRoute {
  readonly d: Drawn;
  readonly p: Rect;
  readonly c: Rect;
  readonly parentY: number;
  readonly childY: number;
  readonly childStub: number;
  readonly route: EdgeRoute<TableSide> & { readonly trunk: string };
  readonly print: string;
}

export function createRenderData(initial: Schema, options: RenderDataOptions = {}): RenderData {
  let schema = initial;
  let view = resolveView(initial);
  let theme = options.theme ?? LIGHT_THEME;
  let measure = options.measure ?? estimateTextWidth;
  let layouts: (TableLayout | undefined)[] = [];
  // @MX:WARN: [AUTO] 표시 글자 캐시(컬럼 객체 → 글자) — 보기의 실효 대상·이름 표시가 바뀌면 통째로 새로 두고(refreshView),
  // 테이블을 다시 맞출 때 옛 테이블 컬럼의 항목을 지운다(syncTable). 지운 테이블의 항목은 WeakMap이라 따로 지우지 않는다
  // @MX:REASON: 지우기를 빠뜨리면 대상·재정의를 바꿔도 낡은 타입 글자가 남는다(SPEC-DB-001 plan.md B-12, design.md §6.2 캐시)
  let typeCache = new WeakMap<Column, string>();
  const typeTextOf = (column: Column): string => {
    let text = typeCache.get(column);
    if (text === undefined) {
      text = columnTypeText(column, view.names, view.target);
      typeCache.set(column, text);
    }
    return text;
  };
  /** 계보 조명: null이면 없음 */
  let lineageRels: ReadonlySet<string> | null = null;
  let linkedRels: ReadonlySet<string> = new Set();
  let lineageRows: ReadonlySet<string> = new Set();
  /** 연결 드래그 놓기 표시(`테이블#컬럼` → ok·no). 없으면 null */
  let dropMarks: ReadonlyMap<string, 'ok' | 'no'> | null = null;
  /** 플러그인 장식(대상 ID → 팔레트 번호). 모델에서 사라진 대상은 그릴 때 건너뛴다(design.md §6.1) */
  let decor: ReadonlyMap<string, DecorationMarks> = new Map();
  /** 선택한 관계와 마우스 아래 관계(SPEC-REL-001 REQ-REL-014), 그 양 끝 행(`테이블#컬럼`) */
  let selectedRels: ReadonlySet<string> = new Set();
  let hoveredRel: string | null = null;
  let highlightRows: ReadonlySet<string> = new Set();
  /** 고른 컬럼의 줄(`테이블#컬럼`), 칸 위치 줄, 자리표시를 그리는 테이블(SPEC-UI-003 design.md §4) */
  let selectedRows: ReadonlySet<string> = new Set();
  let cursorRow: string | null = null;
  let placeholderTables: ReadonlySet<string> = new Set();
  const tables = createBoxData(initial.tables.length, true);
  const groups = createBoxData(initial.groups.length);
  let columnCount = 0;
  for (const t of initial.tables) columnCount += t.columns.length;
  const rows = createRowData(columnCount);
  const edges = createEdgeData(initial.relationships.length);
  const glyphs = createGlyphData();
  const symbols = createSymbolData();
  const markers = createMarkerData();
  const stacking = createStacking();
  let version = 0;

  let refs: (Table | undefined)[] = [];
  const relRefs = new Map<string, Relationship>();
  const relsByTable = new Map<string, Set<string>>();
  const groupRefs = new Map<string, Group>();
  /** 그룹 → 제목 글리프에 쓰인 값(자리·이름·바탕). 바뀌면 글리프를 다시 만든다 */
  const groupTitles = new Map<string, string>();
  /** 옆면 공간(T-077): 관계 → 공간 키·배정 입력·배정 결과, 공간 키 → 관계 */
  const spaceOfRel = new Map<string, string>();
  const spaceRels = new Map<string, Set<string>>();
  const entryOf = new Map<string, SpaceEntry>();
  const laneOf = new Map<string, LaneRecord>();
  /** 관계 칸에 마지막으로 쓴 경로의 지문(같으면 다시 쓰지 않음, design.md §3.4 "부분 갱신")과 다시 쓴 관계 기록 */
  const written = new Map<string, string>();
  const rewritten = new Set<string>();
  const ends = new Map<number, EdgeEnds>();
  /** 줄기(T-071): 관계 → 줄기 열쇠, 줄기 열쇠 → 관계, 관계의 그린 선분 */
  /** 네 변에 나눠 붙이기: 끝 요소마다 끝의 자리, 관계마다 마지막으로 붙은 두 끝 요소, 미뤄 둔 관계 */
  const sideEnds = new Map<string, Map<string, SideEnd>>();
  const sideTables = new Map<string, string[]>();
  let heldRels: Set<string> | null = null;
  const trunkOfRel = new Map<string, string>();
  const trunkMembers = new Map<string, Set<string>>();
  const routed = new Map<string, Segment[]>();
  /** 우회(settleRoutes): 관계 → 자동 경로, 찾은 우회 경로, 겹침을 벌린 뒤 그리는 우회 경로, 다시 찾을 관계, 지난번에 본 테이블·제목 상자 자리, 지난번 판 */
  const autoOf = new Map<string, AutoRoute>();
  /** 네 변에 나눠 붙인 선 가운데 사용자가 자리를 정한 것. 우회·교차 줄이기로 움직이지 않는다 */
  const pinnedOf = new Map<string, AutoRoute>();
  const detourOf = new Map<string, EdgeRoute<TableSide>>();
  const spreadOf = new Map<string, EdgeRoute<TableSide>>();
  const undecided = new Set<string>();
  let obstacles: [string, Rect][] = [];
  /** obstacles의 공간 색인(항목 번호 = obstacles 차례) */
  let obstacleTree = buildPackedRTree([]);
  /** 여러 프레임에 나눠 하는 우회 계산이 남았는가, 벌리던 자리(놓은 선, 우회 ID 차례, 정한 경로) */
  let routesPending = false;
  let spreading: {
    readonly lines: PlacedLines;
    readonly ids: readonly string[];
    readonly done: Map<string, EdgeRoute<TableSide>>;
    /** 교차 줄이기(네 변에 나눠 붙이기) */
    untangling?: { readonly lines: TangledLine[]; readonly steps: Generator<number, void> };
  } | null = null;
  /** 네 변에 나눠 붙인 선 가운데 붙은 변 앞이 막혀 돌아갈 수 없는 것과, 그때의 다른 끝 자리로 찾은 답 */
  const stuck = new Map<string, { taken: string; route: EdgeRoute<TableSide> | null } | null>();
  /** 교차를 줄일 때 찾아 둔 길: 두 끝과 둘레 테이블이 그대로인 선은 다시 찾지 않는다 */
  const pathsOf = new Map<string, { print: string; paths: KnownPaths }>();
  /** 펼친 그룹 상자의 테두리 */
  let borders: Segment[] = [];
  let settledVersion = -1;
  /** 마지막으로 교차를 줄인 결과와 그때의 자동 경로 지문 */
  const cleared = new Map<string, { print: string | undefined; route: EdgeRoute<TableSide> }>();
  /** 교차를 줄이지 않고 끝냈는가 */
  let tangled = false;
  /** 우회하지 않는 선이 사라지거나 고정돼 겹침을 다시 봐야 하는가 */
  let vacated = false;
  /** 갈림점을 다시 정할 줄기와 관계별로 주인인 갈림점 */
  const dirtyTrunks = new Set<string>();
  const ownedJunctions = new Map<string, Junction[]>();
  const groupMembers = new Map<string, Set<string>>();
  /** 접힌 그룹: 그린 제목 상자(관계선 끝 요소), 마지막으로 경로를 맞춘 상자 열쇠, 제목 글자(SPEC-EDIT-001 design.md §2·§3) */
  const boxRects = new Map<string, Rect>();
  const boxKeys = new Map<string, string>();
  const titleTexts = new Map<string, string>();
  /** 선 하나로 합친 관계가 둘 이상인 대표 관계 → 구성원 ID(칸 번호 순) */
  const mergedOf = new Map<string, readonly string[]>();
  /** 선택 표시 중인 테이블·그룹 ID(칸을 다시 써도 선택 비트를 지킨다) */
  let selectedTables = new Set<string>();
  let selectedGroups = new Set<string>();
  /** 포커스 표시 중인 테이블·그룹(칸을 다시 써도 포커스 비트를 지킨다) */
  let focused: FocusMark | null = null;
  const isFocused = (kind: FocusMark['kind'], id: string): boolean =>
    focused?.kind === kind && focused.id === id;
  /** 놓기 강조 중인 그룹 ID(칸을 다시 써도 강조 비트를 지킨다, SPEC-EDIT-001 REQ-EDIT-007) */
  let dropGroup: string | null = null;
  /** 위치 없는 테이블에 준 임시 자리(h = 놓을 때의 높이) */
  const placed = new Map<string, { x: number; y: number; h: number }>();
  /** 임시 격자 커서: 이 모델에서 다음에 놓을 자리 */
  let cursor: {
    schema: Schema;
    left: number;
    x: number;
    y: number;
    col: number;
    cols: number;
    rowHeight: number;
  } | null = null;
  /** 처음 만드는 중에는 그룹 상자를 테이블마다 다시 계산하지 않고 마지막에 한 번 계산한다 */
  let building = true;

  const link = (map: Map<string, Set<string>>, key: string | undefined, value: string): void => {
    if (key === undefined) return;
    let set = map.get(key);
    if (!set) map.set(key, (set = new Set()));
    set.add(value);
  };
  const unlink = (map: Map<string, Set<string>>, key: string | undefined, value: string): void => {
    if (key === undefined) return;
    const set = map.get(key);
    set?.delete(value);
    if (set?.size === 0) map.delete(key);
  };

  // 첫 프레임 임시 격자(T-060, design.md §7): 위치 없는 테이블 k개를 ⌈√k⌉열 격자로, 위치 있는 테이블(과 앞서 임시로 놓은 테이블)
  // 아래에 왼쪽 끝을 맞춰 둔다. 줄 높이는 그 줄에서 가장 높은 테이블. 자동 배치 결과가 오면 Store 자동 위치로 바뀐다.
  // 같은 모델(스키마 객체)에서 새로 놓는 테이블들이 한 격자를 이룬다. 모델이 바뀐 뒤(외부 교체·붙여넣기) 새로 놓는 테이블은 새 격자다
  const unplacedSlot = (id: string, width: number, height: number): { x: number; y: number } => {
    const known = placed.get(id);
    if (known) return known;
    if (!cursor || cursor.schema !== schema) {
      let left = Infinity;
      let bottom = -Infinity;
      let fresh = 0;
      for (const t of schema.tables) {
        if (t.position) {
          left = Math.min(left, t.position.x);
          bottom = Math.max(
            bottom,
            t.position.y +
              HEADER_HEIGHT +
              ROW_HEIGHT * displayedColumns(foldedAs('table', t, view.area)).length,
          );
          continue;
        }
        const slot = placed.get(t.id);
        if (slot) {
          left = Math.min(left, slot.x);
          bottom = Math.max(bottom, slot.y + slot.h);
        } else fresh++;
      }
      const x = Number.isFinite(left) ? left : 0;
      cursor = {
        schema,
        left: x,
        x,
        y: Number.isFinite(bottom) ? bottom + GRID_GAP : 0,
        col: 0,
        cols: Math.max(1, Math.ceil(Math.sqrt(fresh))),
        rowHeight: 0,
      };
    }
    if (cursor.col === cursor.cols) {
      cursor.y += cursor.rowHeight + GRID_GAP;
      cursor.x = cursor.left;
      cursor.col = 0;
      cursor.rowHeight = 0;
    }
    const slot = { x: cursor.x, y: cursor.y, h: height };
    cursor.x += width + GRID_GAP;
    cursor.col++;
    cursor.rowHeight = Math.max(cursor.rowHeight, height);
    placed.set(id, slot);
    return slot;
  };

  const fkColumns = (table: Table): Set<string> => {
    const fk = new Set(table.columns.filter(isMarkedForeignKey).map((c) => c.id));
    for (const relId of relsByTable.get(table.id) ?? []) {
      const rel = relRefs.get(relId);
      if (rel?.childTableId === table.id) for (const c of rel.childColumnIds) fk.add(c);
    }
    return fk;
  };
  /** 주제 영역 필터로 숨긴 테이블인가(T-051) */
  const filtered = (tableId: string): boolean =>
    view.areaTables !== null && !view.areaTables.has(tableId);
  // @MX:ANCHOR: [AUTO] 숨은 소속 → 접힌 그룹 사상(collapsedGroupOf) — 끝 요소 그리기(endKey), 누름·끌기(drag), Tab 안쪽 순환(controller),
  // 초점 옮기기(concealedFocus), 공개 focusElement(SPEC-EDIT-001 REQ-EDIT-011)가 같은 답을 쓴다
  // @MX:REASON: 그리기와 키보드·API가 다른 판정을 쓰면 Tab·focusElement가 보이지 않는 요소로 간다
  /** 테이블이 접힌 그룹의 숨은 소속이면 그 그룹 ID(필터로 숨은 테이블은 null, design.md §3.1) */
  const boxOf = (tableId: string): string | null => {
    if (filtered(tableId)) return null;
    const gid = refs[tables.indexOf(tableId)]?.groupId;
    return gid !== undefined && groupRefs.get(gid)?.collapsed === true ? gid : null;
  };
  // @MX:NOTE: [AUTO] 바깥 관계 수(SPEC-AREA-001 design.md §5.1·§5.4): 영역 탭에서 그려지는 소속 테이블만 센다(영역 밖·접힌 그룹 안은 0).
  // 한 끝만 영역 밖인 관계 하나가 1이다(같은 바깥 테이블로 가는 관계 둘이면 2). 자기 참조는 두 끝이 같아 세지 않는다.
  // 표시 글자(glyph-atlas/instances.ts)와 내용 범위(bounds)가 이 값 하나를 쓴다
  const outsideMarkerAt = (i: number): OutsideMarker | null => {
    const table = refs[i];
    if (!table || view.areaTables === null || filtered(table.id) || boxOf(table.id) !== null)
      return null;
    let n = 0;
    for (const id of relsByTable.get(table.id) ?? []) {
      const r = relRefs.get(id);
      if (r && filtered(r.parentTableId === table.id ? r.childTableId : r.parentTableId)) n++;
    }
    if (n === 0) return null;
    const text = `바깥 관계 ${n}`;
    const box = tables.rect(i);
    const x = box.x + box.w + OUTSIDE_GAP;
    return { text, rect: { x, y: box.y, w: measure(text, OUTSIDE_TEXT_SIZE), h: HEADER_HEIGHT } };
  };
  /** 관계선 끝 요소 열쇠: 테이블 ID, 접힌 그룹의 숨은 소속이면 BOX_KEY + 그룹 ID */
  const endKey = (tableId: string): string => {
    const g = boxOf(tableId);
    return g === null ? tableId : BOX_KEY + g;
  };
  /** 끝 요소 열쇠 뒤의 테이블들(제목 상자면 그 그룹 소속 전부) */
  const behind = (key: string): Iterable<string> =>
    key.startsWith(BOX_KEY) ? (groupMembers.get(key.slice(1)) ?? []) : [key];
  /** 끝 요소 쌍 {a, b}(순서 없음)를 잇는 관계 ID(두 끝 모두 테이블이면 지금 옆면 쌍과 같다) */
  const pairIds = (a: string, b: string): string[] => {
    const out = new Set<string>();
    for (const t of behind(a)) {
      for (const id of relsByTable.get(t) ?? []) {
        const r = relRefs.get(id);
        if (!r) continue;
        const p = endKey(r.parentTableId);
        const c = endKey(r.childTableId);
        if ((p === a && c === b) || (p === b && c === a)) out.add(id);
      }
    }
    return [...out];
  };

  // @MX:ANCHOR: [AUTO] 끝 요소 사상(SPEC-EDIT-001 design.md §3.1~§3.3) — 옆면 공간 배정(classify)·경로(routePair·routeAll)·쓰기(writeEdge)가 모두 이 결과로 그린다
  // @MX:REASON: 두 끝이 모두 테이블이면 관계를 그대로 돌려줘야 지금 경로·기준 그림이 바뀌지 않는다(AC-EDIT-002 (1)(7)). 제목 상자 끝의 열쇠·대표 규칙을 바꾸면 합친 선 수와 부분 갱신이 어긋난다
  /** 그릴 관계 모양. 두 끝이 같은 제목 상자거나 대표(칸 번호가 가장 작은 구성원)가 아니면 null(숨김) */
  const drawnOf = (r: Relationship): Drawn | null => {
    const pk = endKey(r.parentTableId);
    const ck = endKey(r.childTableId);
    const pBox = pk.startsWith(BOX_KEY);
    const cBox = ck.startsWith(BOX_KEY);
    if (!pBox && !cBox) return { rel: r, members: [r.id], parentBare: false, childBare: false };
    if (pk === ck) return null;
    const members = pairIds(pk, ck)
      .map((id) => relRefs.get(id) as Relationship)
      .sort((a, b) => edges.slotOf(a.id) - edges.slotOf(b.id));
    if (members[0]?.id !== r.id) return null;
    const flipped = members.some((m) => endKey(m.parentTableId) !== pk);
    const rel: Relationship = {
      ...r,
      parentTableId: pk,
      childTableId: ck,
      parentColumnIds: pBox ? [] : r.parentColumnIds,
      childColumnIds: cBox ? [] : r.childColumnIds,
      identifying: members.every((m) => m.identifying),
    };
    // 제목 상자 끝은 경로 고정값(통로 거리)을 쓰지 않는다
    delete rel.route;
    return {
      rel,
      members: members.map((m) => m.id),
      ...(pBox ? { parentGroup: pk.slice(1) } : {}),
      ...(cBox ? { childGroup: ck.slice(1) } : {}),
      parentBare: flipped || members.some((m) => m.parentCardinality !== r.parentCardinality),
      childBare: flipped || members.some((m) => m.childCardinality !== r.childCardinality),
    };
  };
  /** 접힌 그룹 소속에 붙은 관계 ID 전부 */
  const memberRels = (groupId: string): string[] => {
    const out = new Set<string>();
    for (const t of groupMembers.get(groupId) ?? [])
      for (const id of relsByTable.get(t) ?? []) out.add(id);
    return [...out];
  };
  /** 연결 드래그 놓기 표시의 행 종류 비트(SPEC-REL-001 REQ-REL-013) */
  const dropBits = (tableId: string, columnId: string): number => {
    const mark = dropMarks?.get(`${tableId}#${columnId}`);
    return mark === 'ok' ? ROW_KIND_DROP_OK : mark === 'no' ? ROW_KIND_DROP_NO : 0;
  };
  /** 보이는 행(표시 순서)의 종류 비트(PK·FK·계보 강조·연결 놓기 표시·PK 영역 끝·테이블 끝·꾸밈 바탕 팔레트 번호) */
  const rowKinds = (table: Table, columns: readonly Column[]): number[] => {
    const fk = fkColumns(table);
    return columns.map((c, j) => {
      const key = `${table.id}#${c.id}`;
      return (
        (c.primaryKey ? ROW_KIND_PK : 0) |
        (fk.has(c.id) ? ROW_KIND_FK : 0) |
        (lineageRows.has(key) ? ROW_KIND_ACTIVE : 0) |
        dropBits(table.id, c.id) |
        (highlightRows.has(key) ? ROW_KIND_HIGHLIGHT : 0) |
        (selectedRows.has(key) ? ROW_KIND_SELECTED : 0) |
        (cursorRow === key ? ROW_KIND_CURSOR : 0) |
        (c.primaryKey && columns[j + 1]?.primaryKey !== true ? ROW_KIND_PK_AREA_END : 0) |
        (j === columns.length - 1 ? ROW_KIND_TABLE_END : 0) |
        // @MX:NOTE: [AUTO] 플러그인 강조는 꾸밈 바탕이 없을 때만 같은 팔레트 번호 자리에 들어간다 — 강조 순서(AC-TED-007,
        // SPEC-UI-003 0.1.28): 놓기 > 칸 위치 > 고른 줄 > 계보·관계 > 꾸밈 바탕 > 플러그인 강조 > PK 영역·몸통
        ((paletteNumber(c.style?.fill) || (decor.get(c.id)?.highlight ?? 0)) << ROW_KIND_FILL_SHIFT)
      );
    });
  };
  /** 행을 칠한 강조. 놓기 표시가 앞서면 null(design.md §4.1) */
  const paintOf = (key: string): 'selected' | 'cursor' | null =>
    dropMarks?.has(key) === true
      ? null
      : key === cursorRow
        ? 'cursor'
        : selectedRows.has(key)
          ? 'selected'
          : null;
  /** 두 강조의 글자색이 같은가(같으면 글리프를 다시 만들지 않는다, plan.md R20) */
  const sameRowText = (a: 'selected' | 'cursor' | null, b: typeof a): boolean => {
    if (a === b) return true;
    if (a === null || b === null) return false;
    const colors = rowTextColors(theme);
    return colors[a].nn === colors[b].nn && colors[a].uq === colors[b].uq;
  };
  /** 테이블 ID의 행 종류를 다시 쓴다 */
  const rewriteKinds = (id: string): void => {
    const i = tables.indexOf(id);
    const table = refs[i];
    const layout = layouts[i];
    if (table && layout) rows.setKinds(i, rowKinds(table, layout.columns));
  };
  /** 테이블 ID의 글리프를 다시 만들게 한다(지운 테이블은 건너뛴다) */
  const markGlyphs = (id: string): void => {
    const i = tables.indexOf(id);
    if (i >= 0) glyphs.markTableStale(i);
  };
  const layoutOf = (table: Table): TableLayout =>
    layoutTable(table, view, measure, undefined, typeTextOf);
  /** 관계의 선택·호버 비트(합친 선은 구성원 누구든, design.md §3.3) */
  const emphasisBits = (relId: string): number => {
    const ids = mergedOf.get(relId) ?? [relId];
    return (
      (ids.some((id) => selectedRels.has(id)) ? EDGE_STYLE_SELECTED : 0) |
      (hoveredRel !== null && ids.includes(hoveredRel) ? EDGE_STYLE_HOVER : 0)
    );
  };
  /** 관계의 계보 비트(합친 선은 구성원 하나라도 계보에 들면 강조) */
  const lineageBits = (relId: string): number => {
    const active = lineageRels;
    if (active === null) return 0;
    const ids = mergedOf.get(relId) ?? [relId];
    if (ids.some((id) => active.has(id))) return EDGE_STYLE_ACTIVE;
    return ids.some((id) => linkedRels.has(id)) ? EDGE_STYLE_LINKED : EDGE_STYLE_DIM;
  };

  const parentDockKey = (rel: Relationship): string =>
    `${rel.parentTableId}#${rel.parentColumnIds[0] ?? ''}`;

  /** 우회 대상에서 뺀다(그리지 않거나 사용자가 자리를 고정한 관계) */
  const forgetAuto = (relId: string): void => {
    pinnedOf.delete(relId);
    autoOf.delete(relId);
    detourOf.delete(relId);
    spreadOf.delete(relId);
    undecided.delete(relId);
    stuck.delete(relId);
    pathsOf.delete(relId);
    vacated = true;
  };

  /** 관계의 줄기를 바꾼다. 떠난 줄기와 새 줄기(같아도 경로가 바뀌었으므로)의 갈림점을 다시 정한다 */
  const setTrunk = (relId: string, key: string | undefined): void => {
    const old = trunkOfRel.get(relId);
    if (old !== undefined) {
      dirtyTrunks.add(old);
      if (old !== key) {
        unlink(trunkMembers, old, relId);
        trunkOfRel.delete(relId);
      }
    }
    if (key === undefined) {
      forgetAuto(relId);
      ownedJunctions.delete(relId);
      routed.delete(relId);
      return;
    }
    trunkOfRel.set(relId, key);
    link(trunkMembers, key, relId);
    dirtyTrunks.add(key);
  };

  // @MX:NOTE: [AUTO] 갈림점은 미루어 계산한다: 경로를 쓸 때는 줄기만 더럽히고, 기호 배치가 물을 때 더러운 줄기만 다시 정한다.
  // 그 줄기의 다른 관계 경로는 바뀌지 않고 갈림점 주인만 바뀔 수 있다(AC-ENG-007 상한의 갈림점 몫)
  const flushJunctions = (): void => {
    if (dirtyTrunks.size === 0) return;
    const keys = [...dirtyTrunks];
    dirtyTrunks.clear();
    for (const key of keys) for (const id of trunkMembers.get(key) ?? []) ownedJunctions.delete(id);
    for (const key of keys) {
      const ids = [...(trunkMembers.get(key) ?? [])].sort(
        (a, b) => edges.slotOf(a) - edges.slotOf(b),
      );
      const members = ids.map((id) => ({ id, segments: routed.get(id) ?? [] }));
      for (const j of findJunctions(members)) {
        const owner = j.relationships[0] as string;
        const list = ownedJunctions.get(owner) ?? [];
        // 관계 하나가 지나는 통로 위 점은 부모 도킹 높이와 자식 도킹 높이 둘뿐이다(그래서 관계마다 갈림점 자리 2칸)
        if (list.length < 2) list.push(j);
        ownedJunctions.set(owner, list);
      }
    }
  };

  /** 도킹 행의 세로 중심. 접혀서 보이지 않는 컬럼이면 헤더 가운데 */
  const dockY = (rect: Rect, i: number, columnId: string | undefined): number => {
    const row = (layouts[i]?.columns ?? []).findIndex((c) => c.id === columnId);
    if (row < 0) return rect.y + HEADER_HEIGHT / 2;
    return rect.y + HEADER_HEIGHT + row * ROW_HEIGHT + ROW_HEIGHT / 2;
  };

  /** 그리지 않는 관계 칸: 선분을 숨기고 줄기에서 뺀다 */
  const hideEdge = (relId: string, slot: number): void => {
    if (written.get(relId) === '') return;
    written.set(relId, '');
    rewritten.add(relId);
    edges.write(slot, [], [0, 0, 0, 0], false);
    edges.farStyle.array[slot] = HIDDEN_BIT;
    ends.delete(slot);
    mergedOf.delete(relId);
    setTrunk(relId, undefined);
  };

  /** 옛 관계와 같은 끝 요소 쌍의 관계 ID(한 옆면 쌍, 자기 참조면 그 테이블의 자기 참조들) */
  const pairOf = (rel: Relationship): string[] =>
    pairIds(endKey(rel.parentTableId), endKey(rel.childTableId));

  const pairKey = (rel: Relationship): string =>
    rel.parentTableId < rel.childTableId
      ? `${rel.parentTableId}|${rel.childTableId}`
      : `${rel.childTableId}|${rel.parentTableId}`;

  /** 끝 요소 하나의 사각형·도킹 행 번호·세로 중심. 제목 상자면 행 0, 상자 위 + GROUP_TITLE_CENTER(design.md §3.2) */
  const endOf = (key: string, columnId: string | undefined) => {
    if (key.startsWith(BOX_KEY)) {
      const rect = boxRects.get(key.slice(1));
      return rect ? { rect, row: 0, y: rect.y + GROUP_TITLE_CENTER } : null;
    }
    const i = tables.indexOf(key);
    const t = refs[i];
    if (i < 0 || !t || filtered(key)) return null;
    const rect = tables.rect(i);
    // 순번과 줄기 묶기에 쓰는 도킹 행 번호는 그 컬럼의 표시 순서 번호다(접혀 헤더에 붙어도, design.md §3.4 "붙는 자리")
    const row = Math.max(
      0,
      displayOrder(t).findIndex((col) => col.id === columnId),
    );
    return { rect, row, y: dockY(rect, i, columnId) };
  };

  /** 그릴 관계(drawnOf의 rel)의 두 끝 사각형과 도킹 행(표시 순서 번호·세로 중심). 칸이 없거나 숨긴 끝이면 null */
  const geometryOf = (r: Relationship) => {
    if (edges.slotOf(r.id) < 0) return null;
    const p = endOf(r.parentTableId, r.parentColumnIds[0]);
    const c = endOf(r.childTableId, r.childColumnIds[0]);
    if (!p || !c) return null;
    return {
      p: p.rect,
      c: c.rect,
      parentRow: p.row,
      childRow: c.row,
      parentY: p.y,
      childY: c.y,
    };
  };

  /** 통로 거리가 적용된 경로(SPEC-REL-001 design.md §10.3). 적용되지 않으면 null */
  const pinOf = (r: Relationship, g: NonNullable<ReturnType<typeof geometryOf>>) =>
    r.route
      ? pinnedRoute({ ...g, self: r.parentTableId === r.childTableId, route: r.route })
      : null;

  /** 관계가 드는 옆면 공간을 다시 정한다. 떠난 공간과 든 공간을 touched에 더한다 */
  const classify = (id: string, touched: Set<string>): void => {
    const old = spaceOfRel.get(id);
    if (old !== undefined) {
      unlink(spaceRels, old, id);
      spaceOfRel.delete(id);
      entryOf.delete(id);
      laneOf.delete(id);
      touched.add(old);
    }
    const real = relRefs.get(id);
    const rel = real ? drawnOf(real)?.rel : undefined;
    const g = rel ? geometryOf(rel) : null;
    // 통로 거리가 적용된 관계는 자기 줄기라 옆면 공간 배정에 들지 않는다(같은 공간의 자동 통로는 그 관계를 빼고 다시 배정)
    if (!rel || !g || pinOf(rel, g)) return;
    const entry = classifySpace({
      id,
      parentTableId: rel.parentTableId,
      childTableId: rel.childTableId,
      parentDock: parentDockKey(rel),
      p: g.p,
      c: g.c,
      parentRow: g.parentRow,
      childRow: g.childRow,
      childMin: childMinLength(endDistance(view.notation, 'child', rel.childCardinality)),
      dashed: !rel.identifying,
      laneBase: laneBase(view.notation),
      loop: pinnedLoopSide(g.p, g.c, rel.route) ?? undefined,
    });
    entryOf.set(id, entry);
    spaceOfRel.set(id, entry.space);
    link(spaceRels, entry.space, id);
    touched.add(entry.space);
  };

  /** 옆면 공간 하나의 자리마다 순번과 통로 거리를 다시 준다 */
  const allocate = (space: string): void => {
    const ids = [...(spaceRels.get(space) ?? [])];
    const lanes = allocateSpace(ids.map((id) => entryOf.get(id) as SpaceEntry));
    for (const id of ids) {
      const lane = lanes.get((entryOf.get(id) as SpaceEntry).slot);
      if (lane) laneOf.set(id, { space, rank: lane.rank, offset: lane.offset });
    }
  };

  /**
   * 옆면 쌍 하나의 관계를 모두 다시 정한다(T-071). 넓은 틈·좁은 틈 판정과 좁은 틈 통로 배치는 두 테이블 사각형, 그 사이 관계,
   * 옆면 공간 배정(통로 거리·순번)으로 정한다. 다시 정한 경로가 그대로인 관계는 렌더링 데이터를 다시 쓰지 않는다(design.md §3.4 "부분 갱신")
   */
  const routePair = (rel: Relationship): void => {
    const inputs: BundleInput[] = [];
    const rels: Drawn[] = [];
    const pinned: [Drawn, Rect, Rect, EdgeRoute][] = [];
    for (const id of pairIds(rel.parentTableId, rel.childTableId)) {
      const slot = edges.slotOf(id);
      const real = relRefs.get(id);
      if (slot < 0 || !real) continue;
      const d = drawnOf(real);
      if (!d) {
        hideEdge(id, slot);
        continue;
      }
      const r = d.rel;
      const g = geometryOf(r);
      const pin = g && pinOf(r, g);
      if (g && pin) {
        pinned.push([d, g.p, g.c, pin]);
        continue;
      }
      const lane = laneOf.get(r.id);
      if (!g || !lane) {
        hideEdge(r.id, slot);
        continue;
      }
      inputs.push({
        id: r.id,
        parentTableId: r.parentTableId,
        childTableId: r.childTableId,
        parentDock: parentDockKey(r),
        p: g.p,
        c: g.c,
        parentY: g.parentY,
        childY: g.childY,
        offset: lane.offset,
        rank: lane.rank,
        childMin: childMinLength(endDistance(view.notation, 'child', r.childCardinality)),
        dashed: !r.identifying,
        loop: pinnedLoopSide(g.p, g.c, r.route) ?? undefined,
      });
      rels.push(d);
    }
    routeBundle(inputs).forEach((route, k) => {
      const input = inputs[k] as BundleInput;
      writeAuto(rels[k] as Drawn, input, route);
    });
    // 통로 거리가 적용된 관계: 자기 줄기(줄기 열쇠의 통로 기준 칸 = pin:<관계 ID>), 다른 줄기의 갈림점에 들지 않는다
    for (const [d, p, c, pin] of pinned) {
      const r = d.rel;
      forgetAuto(r.id);
      writeEdge(d, p, c, {
        ...pin,
        trunk: slotKey(parentDockKey(r), pin.parentSide, !r.identifying, `pin:${r.id}`),
      });
    }
  };

  /** 끝 기호 안 비우기 비트(부모 끝 고리·빈 마름모, 자식 끝 고리) */
  const gapBits = (r: Relationship): number => {
    const head = endGap(view.notation, 'parent', r.parentCardinality);
    const tail = endGap(view.notation, 'child', r.childCardinality);
    return (
      (head === 'ring' ? EDGE_GAP_HEAD_RING : head === 'diamond' ? EDGE_GAP_HEAD_DIAMOND : 0) |
      (tail === 'ring' ? EDGE_GAP_TAIL_RING : 0)
    );
  };

  /** 자동 경로를 쓴다. 자동 경로와 두 끝이 그대로면 앞서 찾은 우회를 유지하고, 바뀌었으면 settleRoutes까지 자동 경로로 그린다 */
  const writeAuto = (
    d: Drawn,
    input: Pick<BundleInput, 'p' | 'c' | 'parentY' | 'childY' | 'childMin' | 'loop'>,
    route: AutoRoute['route'],
  ): void => {
    const id = d.rel.id;
    const { p, c, parentY, childY } = input;
    // 옆면을 고정한 ㄷ자는 사용자가 정한 자리라 우회하지 않는다
    if (input.loop !== undefined) {
      forgetAuto(id);
      writeEdge(d, p, c, route);
      return;
    }
    const print = JSON.stringify([p, c, route.segments]);
    if (autoOf.get(id)?.print !== print) {
      detourOf.delete(id);
      spreadOf.delete(id);
    }
    const auto = { d, p, c, parentY, childY, route, print, childStub: input.childMin };
    pinnedOf.delete(id);
    autoOf.set(id, auto);
    undecided.add(id);
    writeRoute(auto);
  };
  const startUntangling = (done: ReadonlyMap<string, EdgeRoute<TableSide>>) => {
    const lines = [...autoOf.keys(), ...pinnedOf.keys()].sort().map((id): TangledLine => {
      const fixed = pinnedOf.get(id);
      const auto = fixed ?? (autoOf.get(id) as AutoRoute);
      const { parentTableId, childTableId } = auto.d.rel;
      const input = detourInput(auto);
      const print = JSON.stringify([auto.p, auto.c, input.others, input.borders]);
      let known = pathsOf.get(id);
      if (known?.print !== print) pathsOf.set(id, (known = { print, paths: new Map() }));
      return {
        id,
        tables: [parentTableId, childTableId],
        input,
        known: known.paths,
        fixed: fixed !== undefined,
        route: done.get(id) ?? auto.route,
      };
    });
    return { lines, steps: untangle(lines) };
  };
  /** 테이블 하나에 붙은 다른 선들의 끝(네 변에 나눠 붙이기). 이번에 이미 옮긴 선은 옮긴 자리로 본다 */
  const endsOn = (
    key: string,
    except: string,
    moved: ReadonlyMap<string, EdgeRoute<TableSide>>,
  ): SidePoint[] =>
    [...(sideEnds.get(key)?.keys() ?? [])].flatMap((end) => {
      const [id, role] = end.split('\u0000') as [string, string];
      const route = moved.get(id) ?? (autoOf.get(id) ?? pinnedOf.get(id))?.route;
      return id === except || !route ? [] : [endPoints(route)[role === 'p' ? 0 : 1]];
    });
  /** 우회가 있으면 우회, 없으면 자동 경로를 쓴다. 나가는 쪽이 바뀐 우회는 그 쪽의 우회끼리 줄기를 이룬다 */
  const writeRoute = (auto: AutoRoute): void => {
    const detour = spreadOf.get(auto.d.rel.id) ?? auto.route;
    writeEdge(auto.d, auto.p, auto.c, { ...detour, trunk: trunkFor(auto, detour) });
  };
  const trunkFor = ({ d, route }: AutoRoute, detour: EdgeRoute<TableSide>): string =>
    view.relationshipSides || detour.parentSide === route.parentSide
      ? route.trunk
      : slotKey(parentDockKey(d.rel), detour.parentSide === 1 ? 1 : -1, !d.rel.identifying, 'd');
  const sidesOf = (r: Rect): [number, number, number, number] => [r.x, r.y, r.x + r.w, r.y + r.h];
  /**
   * 관계선이 피할 사각형(보이는 테이블과 접힌 그룹의 제목 상자)을 다시 보고, 바뀐 자리가 보는 범위에 걸린 관계를 undecided에
   * 더한다. 바뀐 자리가 있으면 true
   */
  const refreshObstacles = (): boolean => {
    const before = borders;
    borders = [];
    // 접힌 그룹은 제목 상자가 피할 사각형이다
    for (let g = 0; view.relationshipSides && g < groups.count; g++) {
      const flags = groups.flags.array[g] as number;
      if (!isHidden(flags) && !(flags & GROUP_FLAG_COLLAPSED))
        borders.push(...edgesOf(groups.rect(g)));
    }
    const framed = !sameSegments(before, borders);
    const next: [string, Rect][] = [...boxRects].map(([g, r]) => [BOX_KEY + g, r]);
    for (let i = 0; i < tables.count; i++) {
      const id = tables.idAt(i);
      if (id === undefined || isHidden(tables.flags.array[i] as number)) continue;
      next.push([id, tables.rect(i)]);
    }
    const same = (a: Rect, b: Rect | undefined): boolean =>
      a.x === b?.x && a.y === b.y && a.w === b.w && a.h === b.h;
    // 선택·포커스만 바뀐 판이 대부분이다: 차례대로 같으면 바로 끝낸다
    if (
      next.length === obstacles.length &&
      next.every(([key, a], k) => key === obstacles[k]?.[0] && same(a, obstacles[k]?.[1]))
    ) {
      return framed;
    }
    const moved: number[] = [];
    const compare = (from: [string, Rect][], to: Map<string, Rect>): void => {
      for (const [key, a] of from) if (!same(a, to.get(key))) moved.push(...sidesOf(a));
    };
    compare(obstacles, new Map(next));
    compare(next, new Map(obstacles));
    obstacles = next;
    obstacleTree = buildPackedRTree(next.flatMap(([, r]) => sidesOf(r)));
    const movedTree = buildPackedRTree(moved);
    for (const [id, { p, c }] of autoOf) {
      if (movedTree.count(...sidesOf(detourWindow(p, c)), 0) > 0) undecided.add(id);
    }
    return true;
  };
  /** 우회를 찾을 입력. 다른 테이블은 보는 범위와 자동 경로에 걸친 것만 넣는다 */
  const detourInput = (auto: AutoRoute): DetourInput => {
    let [x0, y0, x1, y1] = sidesOf(detourWindow(auto.p, auto.c));
    for (const s of auto.route.segments) {
      x0 = Math.min(x0, s[0], s[2]);
      y0 = Math.min(y0, s[1], s[3]);
      x1 = Math.max(x1, s[0], s[2]);
      y1 = Math.max(y1, s[1], s[3]);
    }
    const others: Rect[] = [];
    // 벌린 선은 범위 끝에서 조금 나갈 수 있다
    for (const k of obstacleTree.search(x0 - 64, y0 - 64, x1 + 64, y1 + 64)) {
      const [key, r] = obstacles[k] as [string, Rect];
      if (key !== auto.d.rel.parentTableId && key !== auto.d.rel.childTableId) others.push(r);
    }
    return {
      ...auto,
      parentStub: laneBase(view.notation),
      laneX: auto.route.segments.find((s) => s[0] === s[2])?.[0],
      others,
      borders: borders.filter((s) => crossesRect(s, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, 64)),
    };
  };

  /** 관계 칸 하나에 경로를 쓴다. 지문이 같으면 다시 쓰지 않는다(design.md §3.4 "부분 갱신") */
  const writeEdge = (
    d: Drawn,
    p: Rect,
    c: Rect,
    route: EdgeRoute<TableSide> & { trunk: string },
  ) => {
    const r = d.rel;
    const slot = edges.slotOf(r.id);
    const far: Segment = [p.x + p.w / 2, p.y + p.h / 2, c.x + c.w / 2, c.y + c.h / 2];
    // 끝 기호를 그리지 않는 끝(design.md §3.3)은 실선 구간·기호 안 비우기도 없다
    const solid = {
      head: d.parentBare
        ? 0
        : endSolidLength(endDistance(view.notation, 'parent', r.parentCardinality)),
      tail: d.childBare
        ? 0
        : endSolidLength(endDistance(view.notation, 'child', r.childCardinality)),
    };
    const gaps =
      gapBits(r) &
      ~(d.parentBare ? EDGE_GAP_HEAD_RING | EDGE_GAP_HEAD_DIAMOND : 0) &
      ~(d.childBare ? EDGE_GAP_TAIL_RING : 0);
    const merged = d.members.length > 1;
    const print = JSON.stringify([
      route.segments,
      far,
      r.identifying,
      solid,
      route.trunk,
      gaps,
      d.parentGroup ?? null,
      d.childGroup ?? null,
      d.parentBare,
      d.childBare,
      d.members,
    ]);
    if (written.get(r.id) === print) return;
    written.set(r.id, print);
    rewritten.add(r.id);
    if (merged) mergedOf.set(r.id, d.members);
    else mergedOf.delete(r.id);
    const first = route.segments[0] as Segment;
    const last = route.segments[route.segments.length - 1] as Segment;
    const end = (
      x: number,
      y: number,
      side: TableSide,
      group?: string,
      bare?: boolean,
    ): EdgeEnd => ({
      x,
      y,
      side,
      ...(group === undefined ? {} : { group }),
      ...(bare ? { bare } : {}),
    });
    ends.set(slot, {
      parent: end(first[0], first[1], route.parentSide, d.parentGroup, d.parentBare),
      child: end(last[2], last[3], route.childSide, d.childGroup, d.childBare),
      ...(merged ? { members: d.members } : {}),
    });
    edges.write(
      slot,
      route.segments,
      far,
      !r.identifying,
      lineageBits(r.id) | emphasisBits(r.id) | gaps,
      solid,
    );
    routed.set(r.id, route.segments);
    setTrunk(r.id, route.trunk);
    // 라벨 자리는 선분을 따라간다: 그 라벨 구간만 다시 쓴다(테이블을 끄는 동안 다른 글자는 그대로, REQ-ENG-007)
    if (view.relationshipLabels && labelText(r)) glyphs.markLabelStale(slot);
  };

  /** 관계들을 옆면 쌍마다 한 번씩 다시 정한다 */
  const routeAll = (relIds: Iterable<string>): void => {
    const seen = new Set<string>();
    for (const id of relIds) {
      const real = relRefs.get(id);
      if (!real) continue;
      const rel = drawnOf(real)?.rel;
      if (!rel) {
        const slot = edges.slotOf(id);
        if (slot >= 0) hideEdge(id, slot);
        continue;
      }
      const key = pairKey(rel);
      if (seen.has(key)) continue;
      seen.add(key);
      routePair(rel);
    }
  };

  // @MX:NOTE: [AUTO] 부분 갱신 범위(design.md §3.4 "부분 갱신", D-17): (가) 바뀐 관계, (나) 그 관계들이 전후에 든 옆면 공간의 다른 관계,
  // (다) (가)·(나)와 같은 옆면 쌍의 관계. 옆면 공간의 관계는 모두 그 공간 테이블에 붙어 있으므로 테이블 T가 움직이면 모두 이웃 범위 안이다
  /** 관계들의 옆면 공간을 다시 정하고, 전후에 든 공간을 다시 배정한 뒤, 그 공간들의 관계와 같은 옆면 쌍의 관계 경로를 다시 정한다 */
  const reroute = (relIds: Iterable<string>): void => {
    if (heldRels) {
      for (const id of relIds) heldRels.add(id);
      return;
    }
    if (view.relationshipSides) {
      rerouteSides(relIds);
      return;
    }
    const todo = new Set(relIds);
    // 제목 상자 끝 관계는 같은 끝 요소 쌍의 구성원 모두(대표가 바뀔 수 있음, design.md §3.3)
    for (const id of [...todo]) {
      const r = relRefs.get(id);
      if (!r) continue;
      const a = endKey(r.parentTableId);
      const b = endKey(r.childTableId);
      if (a !== r.parentTableId || b !== r.childTableId) for (const m of pairIds(a, b)) todo.add(m);
    }
    const touched = new Set<string>();
    for (const id of todo) classify(id, touched);
    for (const space of touched) {
      allocate(space);
      for (const id of spaceRels.get(space) ?? []) todo.add(id);
    }
    routeAll(todo);
  };

  // 네 변에 나눠 붙이기(edges/sides.ts): 테이블 하나에 붙은 끝의 자리는 그 테이블과 상대들의 사각형만으로 정해진다.
  // 그래서 바뀐 관계의 두 테이블만 자리를 다시 주고, 그 테이블들에 붙은 관계만 다시 그리면 된다
  const rerouteSides = (relIds: Iterable<string>): void => {
    const touched = new Set<string>();
    for (const id of relIds) {
      const r = relRefs.get(id);
      const now = r ? [endKey(r.parentTableId), endKey(r.childTableId)] : [];
      for (const key of [...(sideTables.get(id) ?? []), ...now]) touched.add(key);
      if (r) sideTables.set(id, now);
      else sideTables.delete(id);
    }
    const found = new Map<string, readonly [Drawn, NonNullable<ReturnType<typeof geometryOf>>]>();
    for (const key of touched) {
      const inputs: SideEndInput[] = [];
      const fixed = new Map<string, SidePoint>();
      let rect: Rect | undefined;
      for (const t of behind(key)) {
        for (const id of relsByTable.get(t) ?? []) {
          const d = drawnOf(relRefs.get(id) as Relationship);
          const g = d && geometryOf(d.rel);
          if (!g) {
            const slot = edges.slotOf(id);
            if (slot >= 0) hideEdge(id, slot);
            continue;
          }
          found.set(id, [d, g]);
          const { parentTableId, childTableId } = d.rel;
          const self = parentTableId === childTableId;
          const pinned = pinnedEnds(g.p, g.c, d.rel.route?.sides);
          if (parentTableId === key) {
            if (pinned) fixed.set(`${id}\u0000p`, pinned[0]);
            inputs.push({ key: `${id}\u0000p`, other: g.c, self });
            rect = g.p;
          }
          if (childTableId === key) {
            if (pinned) fixed.set(`${id}\u0000c`, pinned[1]);
            inputs.push({ key: `${id}\u0000c`, other: g.p, self });
            rect = g.c;
          }
        }
      }
      if (rect) {
        const placed = placeEnds(rect, inputs);
        makeRoom(rect, placed, fixed);
        sideEnds.set(key, placed);
      } else sideEnds.delete(key);
    }
    for (const [id, [d, g]] of found) {
      const r = d.rel;
      const p = g.p;
      // 자기 참조는 같은 사각형 하나로 넘긴다(edges/의 p === c 판정)
      const c = r.parentTableId === r.childTableId ? p : g.c;
      const a = sideEnds.get(r.parentTableId)?.get(`${id}\u0000p`);
      const b = sideEnds.get(r.childTableId)?.get(`${id}\u0000c`);
      if (!a || !b) continue;
      const childMin = childMinLength(endDistance(view.notation, 'child', r.childCardinality));
      const input = { p, c, parentY: a.y, childY: b.y, childMin };
      const pins = r.route?.sides;
      const ends = pinnedEnds(p, c, pins);
      const bent = ends && bentRoute(p, c, ends, pins?.bends ?? []);
      const route = {
        // 가운데 자리가 지금 배치에 맞지 않으면 두 끝만 지킨다
        ...(bent ?? {
          segments: routeSides(p, c, a, b, laneBase(view.notation), childMin),
          parentSide: a.side,
          childSide: b.side,
        }),
        trunk: `side:${id}`,
      };
      if (!ends) {
        writeAuto(d, input, route);
        continue;
      }
      forgetAuto(id);
      pinnedOf.set(id, { ...input, d, route, print: '', childStub: childMin });
      writeEdge(d, p, c, route);
    }
  };
  /** 관계선 다시 그리기를 모았다가 한 번에 한다(테이블마다 하면 관계가 많은 테이블을 되풀이해 푼다) */
  const holdRoutes = (work: () => void): void => {
    if (!view.relationshipSides) {
      work();
      return;
    }
    const held = (heldRels = new Set<string>());
    work();
    heldRels = null;
    reroute(held);
  };

  const refreshGroup = (groupId: string | undefined): void => {
    if (groupId === undefined || building) return;
    const group = groupRefs.get(groupId);
    const g = groups.indexOf(groupId);
    if (!group || g < 0) return;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let count = 0;
    for (const id of groupMembers.get(groupId) ?? []) {
      const i = tables.indexOf(id);
      if (i < 0 || filtered(id)) continue;
      count++;
      const r = tables.rect(i);
      minX = Math.min(minX, r.x);
      minY = Math.min(minY, r.y);
      maxX = Math.max(maxX, r.x + r.w);
      maxY = Math.max(maxY, r.y + r.h);
    }
    const rgb = (group.color && parseHexColor(group.color)) || theme.rowKeyDivider;
    const color = packRgb(rgb);
    // 바탕: 고른 바탕색을 캔버스색에 groupFillAlpha만큼(밝은 테마 35%, 어두운 테마 18%), 없으면 테두리색을 10% 섞는다(반투명처럼 보이게 하는 불투명 색).
    // 테마를 바꾸면 다시 섞으므로(setTheme → refreshGroup) 밝은·어두운 테마 모두 관계선이 잘 보인다
    const bg = theme.canvasBg;
    const chosen = group.fill ? parseHexColor(group.fill) : null;
    const tint = chosen ?? rgb;
    const a = chosen ? groupFillAlpha(bg) : 0.1;
    const fill = packRgb([
      bg[0] * (1 - a) + tint[0] * a,
      bg[1] * (1 - a) + tint[1] * a,
      bg[2] * (1 - a) + tint[2] * a,
    ]);
    const visible = Number.isFinite(minX);
    const collapsed = group.collapsed === true;
    // 접힌 그룹 제목 글자 "이름 · N"(N = 필터를 지난 소속 수, design.md §2.1)
    const text = collapsed ? `${group.name} · ${count}` : group.name;
    titleTexts.set(groupId, text);
    const labelWidth = measure(text, GROUP_TITLE_TEXT);
    // 제목 상자: 왼쪽 위는 펼친 상자 B의 왼쪽 위, 높이 GROUP_BOX_HEIGHT, 너비는 글 폭에 맞춘다(자르지 않음)
    const rect = !visible
      ? { x: 0, y: 0, w: 0, h: 0 }
      : collapsed
        ? {
            x: minX - GROUP_SIDE,
            y: minY - GROUP_TITLE,
            w: Math.max(
              GROUP_BOX_MIN_WIDTH,
              Math.ceil(GROUP_TITLE_TEXT_LEFT + labelWidth + GROUP_BOX_RIGHT),
            ),
            h: GROUP_BOX_HEIGHT,
          }
        : {
            x: minX - GROUP_SIDE,
            // 그리는 상자는 네 변 여백이 같다. 배치가 비워 둔 제목 띠의 나머지(GROUP_TITLE − GROUP_SIDE)에는 폴더 탭이 얹힌다
            y: minY - GROUP_SIDE,
            w: maxX - minX + 2 * GROUP_SIDE,
            h: maxY - minY + 2 * GROUP_SIDE,
          };
    const title = visible ? `${rect.x},${rect.y},${rect.w},${fill},${text},${collapsed}` : '';
    if (groupTitles.get(groupId) !== title) {
      groupTitles.set(groupId, title);
      glyphs.markStale();
    }
    const bits =
      (selectedGroups.has(groupId) ? BOX_FLAG_SELECTED : 0) |
      (isFocused('group', groupId) ? BOX_FLAG_FOCUSED : 0) |
      (dropGroup === groupId ? GROUP_FLAG_DROP_TARGET : 0) |
      (collapsed ? GROUP_FLAG_COLLAPSED : 0);
    // 제목 탭 선(group-box.ts)의 폭: 제목을 월드 GROUP_TITLE_TEXT px로 잰 너비. 셰이더가 지금 배율의 제목 크기 비율로 늘린다
    groups.write(g, rect, color, visible ? bits : HIDDEN_BIT, fill, labelWidth);
    // 제목 상자가 생기거나 옮겨지거나 사라지면 소속에 붙은 관계선을 다시 정한다(끝 요소가 바뀜, design.md §3.2)
    const boxKey = collapsed && visible ? `${rect.x},${rect.y},${rect.w}` : '';
    if ((boxKeys.get(groupId) ?? '') !== boxKey) {
      if (boxKey === '') boxRects.delete(groupId);
      else boxRects.set(groupId, rect);
      boxKeys.set(groupId, boxKey);
      reroute(memberRels(groupId));
    }
  };

  const writeRows = (i: number, table: Table): void => {
    rows.setRows(
      i,
      tables.rect(i),
      rowKinds(table, layouts[i]?.columns ?? displayedColumns(table)),
    );
    // 행 순서·종류가 바뀌면 그 테이블 글자 배치도 바뀐다: 이 테이블 글리프 구간만 다시 만든다(M6b T-054)
    glyphs.markTableStale(i);
  };

  /** 모든 테이블 크기·숨김과 관계선·그룹 상자를 다시 맞춘다(보기 설정·글자 폭이 바뀐 뒤) */
  const refreshAll = (): void => {
    version++;
    building = true;
    // 탭이 바뀌면 그 탭의 접힘으로 바꾼 뒤 테이블을 다시 맞춘다(접힌 그룹의 소속은 숨는다)
    for (const group of schema.groups) {
      if (groupRefs.has(group.id)) groupRefs.set(group.id, foldedAs('group', group, view.area));
    }
    holdRoutes(() => {
      for (const table of schema.tables) data.syncTable(table, true);
    });
    building = false;
    for (const id of groupRefs.keys()) refreshGroup(id);
    glyphs.markStale();
  };

  const isFolded = (g: number): boolean =>
    ((groups.flags.array[g] as number) & GROUP_FLAG_COLLAPSED) !== 0;
  const data: RenderData = {
    titleScale: 1,
    isFolded,
    titleLayout(g, zoom) {
      if (isHidden(groups.flags.array[g] as number)) return null;
      return groupTitleLayout(
        data.titleScale / zoom,
        groups.w.array[g] as number,
        groups.label?.array[g] ?? 0,
        isFolded(g),
      );
    },
    tables,
    groups,
    rows,
    edges,
    glyphs,
    symbols,
    markers,
    stacking,
    raiseTables(ids) {
      const slots: number[] = [];
      for (const id of ids) {
        const i = tables.indexOf(id);
        if (i >= 0) slots.push(i);
      }
      return stacking.raise(slots);
    },
    get version() {
      return version;
    },
    get schema() {
      return schema;
    },
    get view() {
      return view;
    },
    get theme() {
      return theme;
    },
    setSchema(next) {
      schema = next;
      version++;
    },
    layoutAt: (i) => layouts[i],
    rowColumns: (i) => layouts[i]?.columns ?? [],
    typeText: typeTextOf,
    pkArea(i) {
      const layout = layouts[i];
      if (!layout || layout.pkRows === 0) return null;
      const r = tables.rect(i);
      const y = r.y + HEADER_HEIGHT;
      const h = layout.pkRows * ROW_HEIGHT;
      return { x: r.x, y, w: r.w, h, dividerY: y + h };
    },
    refreshView() {
      const next = resolveView(schema);
      if (sameView(view, next)) {
        const moved = view.area?.positions !== next.area?.positions;
        const folded =
          view.area?.collapsedTables !== next.area?.collapsedTables ||
          view.area?.collapsedGroups !== next.area?.collapsedGroups;
        if (view.tableShadow === next.tableShadow && !moved && !folded) return false;
        // 그림자만 바뀌었으면 테이블 크기·관계선 경로가 그대로라 렌더링 데이터를 다시 쓰지 않는다(판 번호 그대로, 다음 프레임만 그림, T-081)
        view = next;
        // 이 탭에서 접거나 편 것만 다시 맞춘다(그대로인 요소는 같은 객체라 바로 돌아온다)
        if (folded) {
          for (const group of schema.groups) {
            if (groupRefs.get(group.id) !== foldedAs('group', group, view.area))
              data.syncGroup(group);
          }
          for (const table of schema.tables) data.syncTable(table);
        }
        // 탭 자리만 바뀌었으면(updateSubjectArea positions, SPEC-AREA-001 design.md §3.3) 보이는 자리가 바뀐 테이블만 옮긴다
        if (moved) {
          for (const table of schema.tables) {
            const i = tables.indexOf(table.id);
            const known = i < 0 ? undefined : layouts[i];
            if (!known) continue;
            const pos =
              visiblePosition(table, view.area) ??
              unplacedSlot(table.id, known.width, known.height);
            data.moveTable(i, pos.x, pos.y);
          }
        }
        return true;
      }
      // 실효 대상·이름 표시가 바뀌면 표시 글자가 모두 바뀐다: 캐시를 비우고 모든 테이블을 다시 잰다(이름 표시 전환과 같은 경로)
      if (view.target !== next.target || view.names !== next.names) typeCache = new WeakMap();
      if (view.relationshipSides !== next.relationshipSides) {
        // 떠나는 방식의 자리는 그동안 바뀐 관계를 모르므로 비운다. 아래에서 모든 관계를 새로 정한다
        for (const map of [
          spaceOfRel,
          spaceRels,
          entryOf,
          laneOf,
          sideEnds,
          sideTables,
          detourOf,
          spreadOf,
          pinnedOf,
        ])
          map.clear();
      }
      view = next;
      refreshAll();
      return true;
    },
    setMeasure(next) {
      measure = next;
      refreshAll();
    },
    textWidth: (text, size) => measure(text, size),
    setTheme(next) {
      if (next === theme) return;
      theme = next;
      version++;
      for (let i = 0; i < tables.count; i++) {
        const table = refs[i];
        if (!table || table.color) continue;
        tables.color.array[i] = headerColor(table, theme);
        tables.color.markDirty(i, i + 1);
      }
      for (const id of groupRefs.keys()) refreshGroup(id);
      // 글자 색은 글리프 인스턴스에 실린다: 다시 만든다(아틀라스는 그대로)
      glyphs.markStale();
    },
    setLineage(lineage) {
      const nextRels = lineage === null ? null : new Set(lineage.relationships);
      const nextRows: ReadonlySet<string> = lineage === null ? new Set() : new Set(lineage.rows);
      const nextLinked: ReadonlySet<string> = new Set(lineage?.linked);
      if (
        sameSet(lineageRels, nextRels) &&
        sameSet(lineageRows, nextRows) &&
        sameSet(linkedRels, nextLinked)
      )
        return false;
      const touchedTables = new Set<string>();
      for (const key of [...lineageRows, ...nextRows]) {
        touchedTables.add(key.slice(0, key.indexOf('#')));
      }
      lineageRels = nextRels;
      linkedRels = nextLinked;
      lineageRows = nextRows;
      for (const relId of relRefs.keys()) {
        const slot = edges.slotOf(relId);
        if (slot >= 0) edges.setLineageBits(slot, lineageBits(relId));
      }
      touchedTables.forEach(rewriteKinds);
      version++;
      return true;
    },
    setEmphasis(selected, hovered) {
      const nextSelected = new Set(selected);
      if (sameSet(selectedRels, nextSelected) && hoveredRel === hovered) return false;
      const touchedRels = new Set([...selectedRels, ...nextSelected]);
      if (hoveredRel !== null) touchedRels.add(hoveredRel);
      if (hovered !== null) touchedRels.add(hovered);
      selectedRels = nextSelected;
      hoveredRel = hovered;
      const nextRows = new Set<string>();
      for (const id of [...selectedRels, ...(hovered === null ? [] : [hovered])]) {
        const rel = relRefs.get(id);
        if (!rel) continue;
        for (const c of rel.parentColumnIds) nextRows.add(`${rel.parentTableId}#${c}`);
        for (const c of rel.childColumnIds) nextRows.add(`${rel.childTableId}#${c}`);
      }
      const touchedTables = new Set<string>();
      for (const key of [...highlightRows, ...nextRows]) {
        if (highlightRows.has(key) !== nextRows.has(key))
          touchedTables.add(key.slice(0, key.lastIndexOf('#')));
      }
      highlightRows = nextRows;
      let changed = false;
      for (const id of touchedRels) {
        const slot = edges.slotOf(id);
        if (slot >= 0 && edges.setEmphasisBits(slot, emphasisBits(id))) changed = true;
      }
      for (const id of touchedTables) {
        const i = tables.indexOf(id);
        const table = refs[i];
        const layout = layouts[i];
        if (i >= 0 && table && layout && rows.setKinds(i, rowKinds(table, layout.columns)))
          changed = true;
      }
      if (changed) version++;
      return changed;
    },
    setDecorations(map) {
      const before = decor;
      decor = map;
      const same = (a?: DecorationMarks, b?: DecorationMarks): boolean =>
        a?.highlight === b?.highlight && a?.badge === b?.badge;
      const changed = new Set<string>();
      for (const id of new Set([...before.keys(), ...map.keys()]))
        if (!same(before.get(id), map.get(id))) changed.add(id);
      if (changed.size === 0) return false;
      refs.forEach((table) => {
        if (table && (changed.has(table.id) || table.columns.some((c) => changed.has(c.id)))) {
          rewriteKinds(table.id);
          markGlyphs(table.id);
        }
      });
      version++;
      return true;
    },
    decorationOf: (id) => decor.get(id),
    setDropMarks(marks) {
      const touched = new Set<string>();
      for (const [key, mark] of dropMarks ?? [])
        if (marks?.get(key) !== mark) touched.add(tableOfRow(key));
      for (const [key, mark] of marks ?? [])
        if (dropMarks?.get(key) !== mark) touched.add(tableOfRow(key));
      dropMarks = marks;
      if (touched.size === 0) return false;
      // 강조 줄이 있는 테이블은 놓기 표시에 따라 글자색이 기본색과 강조색 사이를 오간다(design.md §4.6)
      const painted = new Set([...selectedRows].map(tableOfRow));
      for (const id of touched) {
        rewriteKinds(id);
        if (painted.has(id)) markGlyphs(id);
      }
      version++;
      return true;
    },
    setRowMarks(selected, cursor, placeholders, near) {
      // 칸 위치 줄은 늘 고른 줄 안에 있다(controller.ts syncRowMarks)
      const keys = [...new Set([...selectedRows, ...selected])];
      const before = keys.map(paintOf);
      const touched = new Set(
        keys
          .filter(
            (k) => selectedRows.has(k) !== selected.has(k) || (k === cursorRow) !== (k === cursor),
          )
          .map(tableOfRow),
      );
      const repaint = new Set(
        [...placeholderTables, ...placeholders].filter(
          (id) => placeholderTables.has(id) !== placeholders.has(id),
        ),
      );
      selectedRows = selected;
      cursorRow = cursor;
      placeholderTables = placeholders;
      keys.forEach((k, n) => {
        if (!sameRowText(before[n] as ReturnType<typeof paintOf>, paintOf(k))) {
          repaint.add(tableOfRow(k));
        }
      });
      if (touched.size + repaint.size === 0) return false;
      touched.forEach(rewriteKinds);
      // 가까운 단계가 아니면 행 글자가 없다. 단계가 바뀌면 글리프를 통째로 다시 만든다
      if (near) repaint.forEach(markGlyphs);
      version++;
      return true;
    },
    rowPaint: (tableId, columnId) => paintOf(`${tableId}#${columnId}`),
    hasPlaceholders(i) {
      const id = tables.idAt(i);
      return id !== undefined && placeholderTables.has(id);
    },
    tableAt: (i) => refs[i],
    groupAt: (g) => {
      const id = groups.idAt(g);
      return id === undefined ? undefined : groupRefs.get(id);
    },
    groupTitle(g) {
      const id = groups.idAt(g);
      if (id === undefined) return '';
      return titleTexts.get(id) ?? groupRefs.get(id)?.name ?? '';
    },
    collapsedGroupOf: boxOf,
    outsideMarker: (id) => {
      const i = tables.indexOf(id);
      return i < 0 ? null : outsideMarkerAt(i);
    },
    relationshipsOfTable: (id) => [...(relsByTable.get(id) ?? [])],
    relationshipAt(slot) {
      const id = edges.idAt(slot);
      return id === undefined ? undefined : relRefs.get(id);
    },
    edgeEnds: (slot) => ends.get(slot),
    trunkOf: (id) => trunkOfRel.get(id),
    trunkSize: (key) => trunkMembers.get(key)?.size ?? 0,
    junctionsOf(slot) {
      flushJunctions();
      const id = edges.idAt(slot);
      return (id === undefined ? undefined : ownedJunctions.get(id)) ?? [];
    },
    laneRecord: (id) => laneOf.get(id),
    neighbourRange(tableId) {
      const near = new Set([tableId]);
      for (const id of relsByTable.get(tableId) ?? []) {
        const rel = relRefs.get(id);
        if (rel) near.add(rel.parentTableId).add(rel.childTableId);
      }
      const out = new Set<string>();
      for (const t of near) for (const id of relsByTable.get(t) ?? []) out.add(id);
      return [...out];
    },
    drainRewritten() {
      const out = [...rewritten];
      rewritten.clear();
      return out;
    },

    syncTable(model, force = false) {
      const table = foldedAs('table', model, view.area);
      let i = tables.indexOf(table.id);
      const old = i >= 0 ? refs[i] : undefined;
      if (old === table && !force) return;
      version++;
      if (i < 0) {
        i = tables.add(table.id);
        // 새로 들어온 테이블은 맨 위(삭제의 실행 취소로 되살아난 테이블도 옛 순위를 되살리지 않음, design.md §3.7)
        stacking.place(i);
      }
      refs[i] = table;
      // 바뀐 컬럼(새 객체)의 표시 글자는 다시 만든다. 옛 컬럼 객체 항목을 지운다(그대로인 컬럼은 같은 객체라 캐시를 다시 쓴다)
      if (old && old !== table) for (const c of old.columns) typeCache.delete(c);
      const known = layouts[i];
      if (old && !force && known && onlyPositionDiffers(old, table)) {
        const pos =
          visiblePosition(table, view.area) ?? unplacedSlot(table.id, known.width, known.height);
        data.moveTable(i, pos.x, pos.y);
        return;
      }
      const layout = layoutOf(table);
      layouts[i] = layout;
      // 영역 탭이면 탭 자리, 없으면 바탕 자리, 둘 다 없으면 자동 자리(SPEC-AREA-001 design.md §3.2)
      const pos =
        visiblePosition(table, view.area) ?? unplacedSlot(table.id, layout.width, layout.height);
      const rect = { x: pos.x, y: pos.y, w: layout.width, h: layout.height };
      const flags =
        (table.columns.some((c) => c.primaryKey) ? TABLE_FLAG_HAS_PK : 0) |
        (selectedTables.has(table.id) ? BOX_FLAG_SELECTED : 0) |
        (isFocused('table', table.id) ? BOX_FLAG_FOCUSED : 0) |
        // 주제 영역 필터로 숨은 테이블과 접힌 그룹의 숨은 소속(SPEC-EDIT-001 REQ-EDIT-001): 그리지도, 누르지도 않는다
        (filtered(table.id) || boxOf(table.id) !== null ? HIDDEN_BIT : 0);
      tables.write(i, rect, headerColor(table, theme), flags);
      writeRows(i, table);
      reroute(relsByTable.get(table.id) ?? []);
      if (old?.groupId !== table.groupId) {
        unlink(groupMembers, old?.groupId, table.id);
        refreshGroup(old?.groupId);
      }
      link(groupMembers, table.groupId, table.id);
      refreshGroup(table.groupId);
    },

    removeTable(id) {
      const i = tables.indexOf(id);
      if (i < 0) return;
      version++;
      const table = refs[i];
      for (const relId of relsByTable.get(id) ?? []) data.removeRelationship(relId);
      rows.remove(i);
      tables.remove(id);
      stacking.drop(i);
      refs[i] = undefined;
      layouts[i] = undefined;
      placed.delete(id);
      // 지운 테이블의 글리프 구간만 비운다(M6b T-054, 칸을 다시 쓰는 테이블이 있으면 그 테이블 글자로 바뀐다)
      glyphs.markTableStale(i);
      unlink(groupMembers, table?.groupId, id);
      refreshGroup(table?.groupId);
    },

    syncRelationship(rel) {
      const old = relRefs.get(rel.id);
      if (old === rel) return;
      version++;
      if (view.relationshipLabels && labelText(old) !== labelText(rel)) glyphs.markStale();
      edges.add(rel.id);
      if (old) {
        unlink(relsByTable, old.parentTableId, rel.id);
        unlink(relsByTable, old.childTableId, rel.id);
      }
      relRefs.set(rel.id, rel);
      link(relsByTable, rel.parentTableId, rel.id);
      link(relsByTable, rel.childTableId, rel.id);
      // 예전 옆면 쌍의 남은 관계도 다시 판정한다(문턱·좁은 틈 통로 배치가 바뀜)
      reroute([rel.id, ...(old ? pairOf(old) : [])]);
      // 자식 컬럼의 FK 표시(행 종류·아이콘)가 바뀐다: 자식 테이블 칸을 다시 맞춘다
      for (const tableId of new Set([old?.childTableId, rel.childTableId])) {
        const i = tableId === undefined ? -1 : tables.indexOf(tableId);
        const table = refs[i];
        if (i >= 0 && table) data.syncTable(table, true);
      }
      // 영역 탭이면 부모 쪽 바깥 관계 표시 글자도 바뀐다(SPEC-AREA-001 design.md §5.1)
      if (view.areaTables !== null) {
        for (const t of new Set([old?.parentTableId, rel.parentTableId])) if (t) markGlyphs(t);
      }
    },

    removeRelationship(id) {
      const rel = relRefs.get(id);
      if (!rel) return;
      version++;
      if (view.relationshipLabels && labelText(rel)) glyphs.markStale();
      ends.delete(edges.slotOf(id));
      edges.remove(id);
      relRefs.delete(id);
      unlink(relsByTable, rel.parentTableId, id);
      unlink(relsByTable, rel.childTableId, id);
      setTrunk(id, undefined);
      written.delete(id);
      rewritten.delete(id);
      // 떠난 옆면 공간을 다시 배정하고 같은 옆면 쌍의 남은 관계를 다시 판정한다(문턱·좁은 틈 통로 배치가 바뀜)
      mergedOf.delete(id);
      reroute([id, ...pairOf(rel)]);
      const i = tables.indexOf(rel.childTableId);
      const child = refs[i];
      if (i >= 0 && child) data.syncTable(child, true);
      if (view.areaTables !== null) markGlyphs(rel.parentTableId);
    },

    syncGroup(model) {
      const group = foldedAs('group', model, view.area);
      version++;
      const old = groupRefs.get(group.id);
      groupRefs.set(group.id, group);
      groups.add(group.id);
      // 접기·펴기: 소속 테이블의 숨김 비트를 다시 쓴다(상자 계산은 끝에 한 번, 관계선은 refreshGroup이 상자와 함께 다시 정한다)
      if ((old?.collapsed === true) !== (group.collapsed === true)) {
        building = true;
        for (const id of groupMembers.get(group.id) ?? []) {
          const table = refs[tables.indexOf(id)];
          if (table) data.syncTable(table, true);
        }
        building = false;
      }
      refreshGroup(group.id);
    },

    removeGroup(id) {
      version++;
      const members = memberRels(id);
      groups.remove(id);
      groupRefs.delete(id);
      groupTitles.delete(id);
      titleTexts.delete(id);
      const boxed = boxRects.delete(id);
      boxKeys.delete(id);
      // 접힌 그룹을 지우면 끝 요소가 테이블로 돌아온다(소속 테이블 갱신이 뒤따르지만 그 전에도 맞게)
      if (boxed) reroute(members);
      glyphs.markStale();
    },

    setSelected(tableIds, groupIds) {
      const nextTables = new Set(tableIds);
      const nextGroups = new Set(groupIds);
      let changed = false;
      const apply = (box: BoxData, prev: Set<string>, next: Set<string>): void => {
        for (const id of prev) {
          const i = next.has(id) ? -1 : box.indexOf(id);
          if (i >= 0 && box.setFlag(i, BOX_FLAG_SELECTED, false)) changed = true;
        }
        for (const id of next) {
          const i = prev.has(id) ? -1 : box.indexOf(id);
          if (i >= 0 && box.setFlag(i, BOX_FLAG_SELECTED, true)) changed = true;
        }
      };
      apply(tables, selectedTables, nextTables);
      apply(groups, selectedGroups, nextGroups);
      selectedTables = nextTables;
      selectedGroups = nextGroups;
      // 상태 비트도 그리기 목록에 실린다: 판을 올려야 렌더러가 목록을 다시 맞춘다(renderer.ts @MX:WARN)
      if (changed) version++;
      return changed;
    },

    setFocused(next) {
      if (next?.kind === focused?.kind && next?.id === focused?.id) return false;
      const set = (f: FocusMark | null, on: boolean): boolean => {
        const box = f?.kind === 'group' ? groups : tables;
        const i = f ? box.indexOf(f.id) : -1;
        return i >= 0 && box.setFlag(i, BOX_FLAG_FOCUSED, on);
      };
      const off = set(focused, false);
      const changed = set(next, true) || off;
      focused = next && { kind: next.kind, id: next.id };
      if (changed) version++;
      return changed;
    },

    setDropTarget(groupId) {
      if (groupId === dropGroup) return false;
      const set = (id: string | null, on: boolean): boolean => {
        const g = id === null ? -1 : groups.indexOf(id);
        return g >= 0 && groups.setFlag(g, GROUP_FLAG_DROP_TARGET, on);
      };
      const off = set(dropGroup, false);
      const changed = set(groupId, true) || off;
      dropGroup = groupId;
      if (changed) version++;
      return changed;
    },

    moveTable(i, x, y) {
      const id = tables.idAt(i);
      if (id === undefined) return false;
      const dx = x - (tables.x.array[i] as number);
      const dy = y - (tables.y.array[i] as number);
      if (dx === 0 && dy === 0) return false;
      version++;
      tables.setPosition(i, x, y);
      rows.translate(i, dx, dy);
      glyphs.translateTable(i, dx, dy);
      // 자동 자리는 바탕 자리만 따르고 모든 탭에서 같다(SPEC-AREA-001 design.md §3.2): 영역 탭에서 옮긴 자리는 적지 않는다
      const slot = placed.get(id);
      if (slot && view.area === undefined) placed.set(id, { x, y, h: slot.h });
      reroute(relsByTable.get(id) ?? []);
      refreshGroup(refs[i]?.groupId);
      return true;
    },

    moveSideLine(id, { part, x, y }) {
      const line = autoOf.get(id) ?? pinnedOf.get(id);
      if (!line) return null;
      const { p, c } = line;
      let route = spreadOf.get(id) ?? line.route;
      if (typeof part === 'string') {
        const [a, b] = endPoints(route);
        const input = detourInput(line);
        const known = new Map();
        const ends =
          part === 'parent'
            ? ([nearestPlace(p, x, y), b] as const)
            : ([a, nearestPlace(c, x, y)] as const);
        const [path] = pathsBetween({ input, known }, ends);
        if (!path) return null;
        route = path.route;
      }
      const pins = sidePinsOf(
        p,
        c,
        route,
        typeof part === 'number' ? { k: part, x, y } : undefined,
      );
      const ends = pinnedEnds(p, c, pins);
      // 놓았을 때 그릴 것과 같은 계산으로 보인다
      const bent = ends && bentRoute(p, c, ends, pins.bends ?? []);
      return bent && { pins, segments: bent.segments };
    },

    get routesPending() {
      return routesPending;
    },

    settleRoutes(budget = Infinity, untangled = true) {
      if (settledVersion === version && !routesPending && !(untangled && tangled)) return false;
      let left = budget;
      if (settledVersion !== version || (untangled && tangled)) {
        left -= tables.count / 8;
        settledVersion = version;
        if (refreshObstacles() || undecided.size > 0 || vacated || (untangled && tangled)) {
          vacated = tangled = false;
          spreading = null;
          routesPending = true;
        }
        if (!routesPending) return false;
      }
      // 1) 가려진 선의 우회를 찾는다. 다 찾아 벌릴 때까지 그림은 바꾸지 않는다
      for (const id of undecided) {
        if (left <= 0) return false;
        undecided.delete(id);
        const auto = autoOf.get(id);
        if (!auto) continue;
        let detour: EdgeRoute<TableSide> | null = null;
        stuck.delete(id);
        let nearby = false;
        // 양 끝 테이블은 빼고 센다. 계산량 1은 약 5 µs(M1 Max)이고, 식은 잰 값에 맞췄다
        const most = DETOUR_MAX_NEAR + 2;
        left--;
        if (obstacleTree.count(...sidesOf(detourWindow(auto.p, auto.c)), most) <= most) {
          const input = detourInput(auto);
          const near = input.others.length;
          nearby = view.relationshipSides && near <= SIDE_NEAR;
          if (nearby && auto.p === auto.c) {
            // 자기 참조는 자리를 지킬 까닭이 없다: 좁은 틈에 끼면 여유 있는 모서리를 찾는다
            if (isTight(auto.route.segments, input.others)) stuck.set(id, null);
          } else if (auto.route.segments.some((s) => input.others.some((r) => crossesRect(s, r)))) {
            detour = view.relationshipSides ? findSideDetour(input, auto.route) : findDetour(input);
            left -= near / 4 + near ** 2 / 64;
            if (!detour && nearby) stuck.set(id, null);
          }
        }
        // 네 변에 나눠 붙인 선은 줄기로 묶이지 않는다: 돌아가지 않는 선도 다른 선과 겹친 가운데 구간을 벌린다
        if (nearby && (stuck.has(id) || auto.route.segments.length > 2)) {
          detour ??= auto.route;
        }
        if (detour) detourOf.set(id, detour);
        else detourOf.delete(id);
      }
      // 2) 겹친 우회 벌리기: 우회하지 않은 선을 먼저 놓고, 우회는 관계 ID 순으로 하나씩 놓는다(지금 배치만으로 정해지게)
      if (!spreading) {
        if (left <= 0) return false;
        const placedLines = createPlacedLines();
        for (const [id, segments] of routed) {
          if (detourOf.has(id)) continue;
          const auto = autoOf.get(id)?.route;
          placedLines.add(auto?.segments ?? segments, auto?.trunk ?? trunkOfRel.get(id) ?? id);
        }
        spreading = { lines: placedLines, ids: [...detourOf.keys()].sort(), done: new Map() };
        left -= routed.size / 8;
      }
      const { lines, ids, done } = spreading;
      while (done.size < ids.length) {
        if (left <= 0) return false;
        left -= 4;
        const id = ids[done.size] as string;
        const auto = autoOf.get(id) as AutoRoute;
        let found = detourOf.get(id) as EdgeRoute<TableSide>;
        if (stuck.has(id)) {
          const { parentTableId, childTableId } = auto.d.rel;
          const taken = [endsOn(parentTableId, id, done), endsOn(childTableId, id, done)] as const;
          const key = JSON.stringify(taken);
          let known = stuck.get(id);
          // 둘레 테이블이나 경로가 바뀌면 위의 1)이 답을 지운다. 여기서는 두 테이블에 붙은 다른 끝만 본다
          if (known?.taken !== key) {
            const input = detourInput(auto);
            known = { taken: key, route: findFreeDetour(input, auto.route, taken) };
            stuck.set(id, known);
            left -= 4 * input.others.length;
          }
          found = known?.route ?? found;
        }
        const trunk = trunkFor(auto, found);
        const spread = spreadDetour(found, trunk, lines, () => detourInput(auto));
        lines.add(spread.segments, trunk);
        done.set(id, spread);
      }
      const wanted = view.relationshipSides && autoOf.size + pinnedOf.size <= UNTANGLE_MAX;
      tangled = wanted && !untangled;
      if (wanted && untangled) {
        const work = (spreading.untangling ??= startUntangling(done));
        for (;;) {
          if (left <= 0) return false;
          const step = work.steps.next();
          if (step.done) break;
          left -= step.value;
        }
        cleared.clear();
        for (const { id, route, fixed } of work.lines) {
          if (fixed) continue;
          done.set(id, route);
          cleared.set(id, { print: autoOf.get(id)?.print, route });
        }
      } else if (wanted) {
        // 미루는 동안에는 그대로인 선의 정리된 길을 지킨다: 테이블을 끄는 동안 다른 선이 움직이지 않는다
        for (const [id, auto] of autoOf) {
          const last = cleared.get(id);
          if (last?.print !== auto.print) continue;
          const { others } = detourInput(auto);
          if (last.route.segments.some((s) => others.some((r) => crossesRect(s, r)))) continue;
          done.set(id, last.route);
        }
      }
      // 3) 바뀐 선을 한 번에 그린다
      spreading = null;
      routesPending = false;
      let changed = false;
      for (const id of new Set([...spreadOf.keys(), ...done.keys()])) {
        const next = done.get(id);
        const auto = autoOf.get(id) as AutoRoute;
        const before = spreadOf.get(id) ?? auto.route;
        if (next) spreadOf.set(id, next);
        else spreadOf.delete(id);
        if (sameSegments(before.segments, (next ?? auto.route).segments)) continue;
        writeRoute(auto);
        changed = true;
      }
      if (changed) version++;
      settledVersion = version;
      return changed;
    },

    compact() {
      rows.compactIfSparse();
    },

    bounds() {
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (let i = 0; i < tables.count; i++) {
        if (isHidden(tables.flags.array[i] as number)) continue;
        const r = tables.rect(i);
        minX = Math.min(minX, r.x);
        minY = Math.min(minY, r.y);
        maxX = Math.max(maxX, r.x + r.w);
        maxY = Math.max(maxY, r.y + r.h);
        // 영역 탭의 바깥 관계 표시 사각형도 넣는다(SPEC-AREA-001 design.md §5.1 R11): 맞춤·미니맵에서 표시가 잘리지 않게
        const m = view.areaTables === null ? null : outsideMarkerAt(i);
        if (m) maxX = Math.max(maxX, m.rect.x + m.rect.w);
      }
      // 그룹 상자(제목 띠·여백 포함)도 넣는다: 전체 보기·미니맵에서 그룹 테두리와 제목이 잘리지 않게
      for (let g = 0; g < groups.count; g++) {
        if (isHidden(groups.flags.array[g] as number)) continue;
        const r = groups.rect(g);
        minX = Math.min(minX, r.x);
        minY = Math.min(minY, r.y - (isFolded(g) ? 0 : GROUP_TITLE - GROUP_SIDE));
        maxX = Math.max(maxX, r.x + r.w);
        maxY = Math.max(maxY, r.y + r.h);
      }
      // 지금 탭에 보이는 캔버스 물건도 넣는다(SPEC-CANVAS-001): 처음 열기·화면 맞춤·미니맵에서 물건이 잘리지 않게.
      // 글자 물건 높이는 그리기와 같은 줄 나눔으로 잰다. 물건이 없으면 위 결과 그대로다
      // 선은 그린 길의 경계(K30: 꺾은선·곡선은 대상 밖으로 휠 수 있다)
      if (schema.canvasObjects && schema.canvasObjects.length > 0) {
        const boxOf = lineTargetBoxes(data);
        for (const o of visibleObjects(schema, view.subjectAreaId)) {
          const r = objectRect(o, measure, undefined, boxOf);
          minX = Math.min(minX, r.x);
          minY = Math.min(minY, r.y);
          maxX = Math.max(maxX, r.x + r.w);
          maxY = Math.max(maxY, r.y + r.h);
        }
      }
      if (!Number.isFinite(minX)) return null;
      return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
    },

    clear() {
      version++;
      tables.clear();
      groups.clear();
      rows.clear();
      edges.clear();
      glyphs.clear();
      symbols.clear();
      markers.clear();
      stacking.clear();
      refs = [];
      layouts = [];
      relRefs.clear();
      relsByTable.clear();
      groupRefs.clear();
      groupTitles.clear();
      groupMembers.clear();
      boxRects.clear();
      boxKeys.clear();
      titleTexts.clear();
      mergedOf.clear();
      placed.clear();
      spaceOfRel.clear();
      spaceRels.clear();
      entryOf.clear();
      laneOf.clear();
      sideEnds.clear();
      sideTables.clear();
      written.clear();
      rewritten.clear();
      ends.clear();
      trunkOfRel.clear();
      trunkMembers.clear();
      routed.clear();
      autoOf.clear();
      detourOf.clear();
      spreadOf.clear();
      undecided.clear();
      stuck.clear();
      pinnedOf.clear();
      pathsOf.clear();
      cleared.clear();
      obstacles = [];
      spreading = null;
      routesPending = false;
      dirtyTrunks.clear();
      ownedJunctions.clear();
      cursor = null;
    },
  };

  // 처음 만들기: 관계를 먼저 연결해 둬야 행의 FK 표시와 관계선 경로를 한 번에 쓸 수 있다
  for (const rel of initial.relationships) {
    relRefs.set(rel.id, rel);
    link(relsByTable, rel.parentTableId, rel.id);
    link(relsByTable, rel.childTableId, rel.id);
  }
  for (const group of initial.groups) {
    groupRefs.set(group.id, foldedAs('group', group, view.area));
    groups.add(group.id);
  }
  holdRoutes(() => {
    for (const table of initial.tables) data.syncTable(table);
  });
  for (const rel of initial.relationships) edges.add(rel.id);
  reroute(initial.relationships.map((r) => r.id));
  building = false;
  for (const group of initial.groups) refreshGroup(group.id);
  return data;
}
