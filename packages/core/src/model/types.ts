// erd-js 데이터 모델 타입 (설계 문서 §4.2, SPEC-CORE-001 design.md §3).
//
// 모든 객체는 알려진 필드 외의 키를 `extra`에 따로 보관한다(design.md §3.1).
// `extra`는 메모리 안의 보관함 이름일 뿐이며, JSON·YAML에서는 같은 객체 안에 원래 키 이름 그대로 펼쳐 쓴다.
// 따라서 `extra`의 키는 그 객체의 알려진 필드 이름과 겹치면 안 된다(직렬화기가 오류로 거부한다).
// 컬럼에는 FK 여부 필드를 두지 않는다. FK 여부는 관계에서 계산한다(REQ-CORE-002, derived-index.ts).

/** JSON으로 표현할 수 있는 값. 모르는 필드와 호스트 메타의 값 타입이다. */
export type JsonValue =
  string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

/** 모르는 필드 보관함. 키는 원래 이름 그대로다. */
export type UnknownFields = Record<string, JsonValue>;

export interface Position {
  x: number;
  y: number;
  extra?: UnknownFields;
}

export interface Viewport {
  x: number;
  y: number;
  zoom: number;
  extra?: UnknownFields;
}

export interface Column {
  id: string;
  logicalName?: string;
  physicalName: string;
  /**
   * 저장 타입. 받은 글자 그대로 보관한다(예: VARCHAR, int, `VARCHAR(40)`, TINYINT).
   * 알려진 이름·별칭은 읽을 때만 논리 타입으로 해석하고 여기에 다시 쓰지 않는다(SPEC-DB-001 REQ-DB-001·002, model/data-types.ts)
   */
  dataType: string;
  length?: number;
  precision?: number;
  scale?: number;
  /**
   * DB 키 → 그 DB의 완전한 물리 타입 글자 재정의(예: `{ oracle: 'VARCHAR2(255 CHAR)' }`, SPEC-DB-001 REQ-DB-004).
   * 스키마 대상과 관계없이 모든 DB의 재정의를 보관한다. 빈 객체는 없음과 같아 저장소에 들어갈 때 키를 지운다
   */
  physicalTypes?: Record<string, string>;
  nullable: boolean;
  primaryKey: boolean;
  unique?: boolean;
  autoIncrement?: boolean;
  defaultValue?: string;
  comment?: string;
  /**
   * 컬럼 꾸밈(SPEC-STYLE-001 REQ-STY-001). 줄 전체에 걸린다. 정규형만 보관한다: `false` 플래그·빈 문자열 색은 키가 없고,
   * 남은 값이 없으면 이 키도 없다(model/column-style.ts). FK 자식 컬럼으로 베끼지 않는다.
   * `.erd`에서는 컬럼 줄 속성이 아니라 `@ext <테이블>.<컬럼>` 줄에 쓴다(옛 빌드 호환)
   */
  style?: ColumnStyle;
  extra?: UnknownFields;
}

/**
 * 컬럼 꾸밈 값(SPEC-STYLE-001 design.md §3.1). 색은 팔레트 이름 문자열이다(`COLUMN_STYLE_COLORS`).
 * 팔레트 밖 이름도 거부·경고하지 않고 보관한다(뒤 빌드가 이름을 더해도 옛 빌드가 문서를 거부하지 않게, DS3)
 */
export interface ColumnStyle {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  /** 글자색 팔레트 이름 */
  color?: string;
  /** 줄 바탕색 팔레트 이름 */
  fill?: string;
  extra?: UnknownFields;
}

export interface Index {
  id: string;
  name: string;
  columnIds: string[];
  unique?: boolean;
  extra?: UnknownFields;
}

export interface Table {
  id: string;
  logicalName?: string;
  physicalName: string;
  comment?: string;
  /** 배열 순서 = 화면 표시 순서 */
  columns: Column[];
  indexes?: Index[];
  /** 없으면 자동 배치 */
  position?: Position;
  color?: string;
  collapsed?: boolean;
  /** 테이블은 그룹 하나에만 속한다 */
  groupId?: string;
  extra?: UnknownFields;
}

/**
 * 부모 끝. `zeroOrMany`·`oneOrMany`는 다대다 관계다(2026-12-31): FK로 나타낼 수 없으므로 컬럼 쌍이 없다
 */
export type ParentCardinality = 'one' | 'zeroOrOne' | 'zeroOrMany' | 'oneOrMany';

/**
 * 관계 동사구(SPEC-REL-001 REQ-REL-006). `parent`는 부모 → 자식(예: '가진다'), `child`는 자식 → 부모(예: '속한다').
 * 빈 문자열 칸은 저장소에 들어갈 때 지우고, 남은 칸이 없으면 `phrase` 키를 지운다(design.md §1.1)
 */
export interface RelationshipPhrase {
  parent?: string;
  child?: string;
  extra?: UnknownFields;
}

/**
 * 관계선 경로 고정값(SPEC-REL-001 REQ-REL-006·020). 모두 선택이다.
 * 옆면은 열거형이 아니라 문자열로 읽는다: 모르는 값이 든 문서 전체를 거부하지 않게 하고, 뜻은 검증(`REL_ROUTE_INVALID`)과
 * 렌더(무시)가 판정한다(design.md §1.1)
 */
export interface RelationshipRoute {
  /** 'left' | 'right' */
  parentSide?: string;
  /** 'left' | 'right' */
  childSide?: string;
  /** 부모 도킹 옆면에서 세로 통로까지의 거리(월드 px, 바깥쪽이 양수) */
  laneOffset?: number;
  /**
   * 꺾임이 넷인 선(가로-세로-가로-세로-가로)의 나머지 두 자리. 둘과 옆면·laneOffset이 모두 있어야 뜻이 있다(2026-12-23 사용자 결정).
   * 가운데 가로 줄 = 부모 도킹 행에서 세로 거리(아래가 양수), 자식 쪽 세로 통로 = 자식 도킹 옆면에서 거리(바깥쪽이 양수)
   */
  crossOffset?: number;
  childLaneOffset?: number;
  /** 네 변에 나눠 붙이는 방식(ViewSettings.relationshipSides)에서 옮겨 둔 자리. 위의 값들과 서로 영향이 없다 */
  sides?: RelationshipSidePins;
  extra?: UnknownFields;
}

/**
 * 네 변에 나눠 붙인 선을 사용자가 옮긴 자리(2026-12-28 사용자 결정). 변은 'left' | 'right' | 'top' | 'bottom', 자리는 그 변의 처음(위·왼쪽)에서
 * 거리(월드 px)다. 테이블을 옮기면 함께 따라간다
 */
export interface RelationshipSidePins {
  parentSide?: string;
  parentAt?: number;
  childSide?: string;
  childAt?: number;
  /**
   * 두 끝 구간 사이의 구간들(부모 쪽부터)의 자리: 세로 구간은 x, 가로 구간은 y를 부모 끝에서 잰 값.
   * 구간이 둘 이상이면 마지막 것은 자식 끝에서 잰다. 지금 배치에 맞지 않으면 두 끝만 쓰고 가운데는 자동이다
   */
  bends?: number[];
  extra?: UnknownFields;
}
export type ChildCardinality = 'zeroOrMany' | 'oneOrMany' | 'one' | 'zeroOrOne';

export interface Relationship {
  id: string;
  name?: string;
  /** 참조되는 쪽(보통 PK). 두 컬럼 목록이 모두 비면 테이블끼리만 이은 관계다(다대다, FK를 적지 않은 논리 관계) */
  parentTableId: string;
  parentColumnIds: string[];
  /** FK를 가진 쪽 */
  childTableId: string;
  childColumnIds: string[];
  /**
   * 이 관계가 소유한(만든) 자식 컬럼. `childColumnIds`의 부분집합.
   * 없으면 "자식 컬럼 전부 소유"로 해석한다. 정규화 규칙은 normalize.ts(design.md §3.3).
   */
  ownedChildColumnIds?: string[];
  /** 식별 관계 여부 (IDEF1X 실선/점선) */
  identifying: boolean;
  parentCardinality: ParentCardinality;
  childCardinality: ChildCardinality;
  onDelete?: string;
  onUpdate?: string;
  /** FK 제약 이름(SPEC-REL-001 REQ-REL-006). 빈 문자열은 키 없음으로 바뀐다 */
  constraintName?: string;
  /** 동사구(SPEC-REL-001 REQ-REL-006) */
  phrase?: RelationshipPhrase;
  /** 경로 고정값(SPEC-REL-001 REQ-REL-006) */
  route?: RelationshipRoute;
  extra?: UnknownFields;
}

/** 화면에 그리는 묶음 상자. 소속은 `Table.groupId`가 정한다. */
export interface Group {
  id: string;
  name: string;
  /** 테두리·제목 띠 색 */
  color?: string;
  /** 상자 바탕색. 없으면 테두리색을 캔버스색에 10% 섞어 칠한다 */
  fill?: string;
  collapsed?: boolean;
  extra?: UnknownFields;
}

/** ERwin 주제 영역. 한 테이블이 여러 영역에 들어갈 수 있는 필터 보기다. */
export interface SubjectArea {
  id: string;
  name: string;
  tableIds: string[];
  /**
   * 탭 자리(SPEC-AREA-001 REQ-AREA-001): 이 영역 탭에서 그리는 테이블 자리. 키는 tableIds 안의 테이블 ID만,
   * 없으면 탭 자리 없음(바탕 자리 Table.position을 쓴다). 빈 맵은 키 없음으로 정규화한다
   */
  positions?: Record<string, Position>;
  /**
   * 이 영역 탭에서 접힘이 기본값(Table.collapsed)과 다른 테이블: ID → 접힘. 키는 tableIds 안의 테이블 ID만이고, 없는 테이블은
   * 기본값을 따른다. 빈 맵은 키 없음으로 정규화한다
   */
  collapsedTables?: Record<string, boolean>;
  /** 이 영역 탭에서 접힘이 기본값(Group.collapsed)과 다른 그룹: ID → 접힘 */
  collapsedGroups?: Record<string, boolean>;
  extra?: UnknownFields;
}

export type NameDisplay = 'logical' | 'physical' | 'both';
export type Notation = 'ie' | 'idef1x';

export interface ViewSettings {
  names: NameDisplay;
  notation: Notation;
  /**
   * 화면에 보일 컬럼 항목 이름 목록(예: 'type', 'pk').
   * 키가 없으면 "정하지 않음"(엔진은 모든 항목을 보인다), 빈 배열은 "모두 숨김"을 명시한 값이다.
   * .erd에서는 없음 = `fields=` 없음, 빈 배열 = `fields=()`로 구분한다.
   */
  visibleFields?: string[];
  viewport?: Viewport;
  subjectAreaId?: string;
  /**
   * 테이블 그림자 켜기·끄기(SPEC-ENGINE-001 T-080, 2026-11-10 사용자 결정 ".erd 파일(@view)에 저장").
   * 참·거짓·키 없음의 세 상태를 그대로 보존한다(왕복에서 false와 키 없음을 구분). .erd에서는 `shadow=on|off`, 키 없음 = `shadow=` 없음.
   * 키 없음을 엔진이 끔으로 그리는 기본값은 사용자 확인 대기다(SPEC-ENGINE-001 design.md §3.3.3)
   */
  tableShadow?: boolean;
  /**
   * 관계 라벨 켜기·끄기(SPEC-REL-001 REQ-REL-021). 키 없음 = 켬(2026-12-31). 참·거짓·키 없음 세 상태를 그대로 보존한다.
   * .erd에서는 `@view` 줄이 아니라 `@ext view` 줄에 쓴다(결정 D1, 옛 빌드 호환)
   */
  relationshipLabels?: boolean;
  /**
   * 관계선을 컬럼 행 대신 테이블 네 변에 나눠 붙이기(2026-12-28 사용자 결정). 키 없음 = 켬(2026-12-31), false = 컬럼 행에 붙임.
   * .erd에서는 `@ext view` 줄에 쓴다(옛 빌드 호환)
   */
  relationshipSides?: boolean;
  extra?: UnknownFields;
}

/** 상자 물건 종류(사각 칸을 차지하는 물건) */
export type CanvasBoxKind = 'note' | 'shape' | 'text';
/** 캔버스 물건 종류(SPEC-CANVAS-001 design.md §2.1) */
export type CanvasObjectKind = CanvasBoxKind | 'line';
/** 선 화살촉: 없음·시작·끝·양쪽. 없으면 'end' */
export type CanvasArrow = 'none' | 'start' | 'end' | 'both';
/** 선 모양(K30): 직선·꺾은선·곡선. 없으면 'straight'. 길은 두 끝에서만 나온다(꺾는 점을 두지 않는다) */
export type CanvasLineRoute = 'straight' | 'elbow' | 'curve';
/** 선 끝: 자유 점(월드) 또는 붙은 대상(테이블·메모·도형 ID, design.md D5) */
export type CanvasLineEnd = { x: number; y: number } | { ref: string };
export type ShapeKind = 'rect' | 'rounded' | 'ellipse' | 'diamond' | 'cylinder';
export type CanvasLayer = 'back' | 'front';
export type CanvasFontSize = 12 | 14 | 16 | 20 | 24 | 32;
export type CanvasBorderWidth = 1 | 2 | 4;
export type CanvasAlign = 'left' | 'center' | 'right';

/**
 * 캔버스 물건: 메모(note)·도형(shape)·글자(text) (SPEC-CANVAS-001 design.md §2.1).
 * 종류마다 받는 필드가 정해져 있다(§2.3.2 "종류별 필드", model/canvas-objects.ts KIND_FIELDS).
 * 바른 꼴: 빈 글·거짓 깃발은 키가 없고, shape는 `shape`가 늘 있다
 */
export interface CanvasBoxObject {
  id: string;
  kind: CanvasBoxKind;
  /** 도형 모양. shape만, 늘 있다 */
  shape?: ShapeKind;
  /** 주제 영역 ID. 없으면 "전체" 탭 */
  area?: string;
  /** 층. 없으면 종류 기본값(shape는 back, note·text는 front) */
  layer?: CanvasLayer;
  locked?: boolean;
  x: number;
  y: number;
  w: number;
  /** note·shape만. text는 글에 맞춘다 */
  h?: number;
  /** 없으면 빈 글 */
  text?: string;
  /** 팔레트 이름이나 #RRGGBB. note·shape만(note는 없으면 'yellow'로 그림) */
  fill?: string;
  /** 테두리 색. note·shape만 */
  color?: string;
  /** note·shape만. shape 없으면 1, note 없으면 테두리 없음 */
  borderWidth?: CanvasBorderWidth;
  dashed?: boolean;
  /** 없으면 14 */
  fontSize?: CanvasFontSize;
  textColor?: string;
  bold?: boolean;
  italic?: boolean;
  align?: CanvasAlign;
  extra?: UnknownFields;
}

/**
 * 선 물건(SPEC-CANVAS-001 M6): 곧은 선분 하나. 끝은 자유 점이나 같은 탭에서 보이는 테이블·메모·도형에 붙는다.
 * 붙은 끝은 대상 경계 위 점(render/canvas-geometry.ts)에 그린다
 */
export interface CanvasLineObject {
  id: string;
  kind: 'line';
  area?: string;
  /** 없으면 앞(front) */
  layer?: CanvasLayer;
  locked?: boolean;
  from: CanvasLineEnd;
  to: CanvasLineEnd;
  /** 선 색. 없으면 테마 테두리 색 */
  color?: string;
  /** 없으면 1 */
  borderWidth?: CanvasBorderWidth;
  dashed?: boolean;
  /** 없으면 'end' */
  arrow?: CanvasArrow;
  /** 없으면 'straight' */
  route?: CanvasLineRoute;
  extra?: UnknownFields;
}

/** 캔버스 물건: 상자 물건(메모·도형·글자) 또는 선 */
export type CanvasObject = CanvasBoxObject | CanvasLineObject;

export interface Schema {
  version: 1;
  /**
   * 대상 DB ID(`oracle`·`mssql`·`postgresql`·`mysql`·`sqlite`, SPEC-DB-001 REQ-DB-003). 없으면 지정 안 함.
   * 파일에서 읽은 다섯 밖의 값도 보존하며 지정 안 함으로 본다(REQ-DB-009)
   */
  target?: string;
  tables: Table[];
  relationships: Relationship[];
  groups: Group[];
  subjectAreas: SubjectArea[];
  /** 캔버스 물건(SPEC-CANVAS-001). 그리는 차례 = 배열 차례(층 안에서). 0개이면 키가 없다(빈 배열을 두지 않는다) */
  canvasObjects?: CanvasObject[];
  view?: ViewSettings;
  /** 호스트가 붙이는 임의 데이터. 그대로 보존한다 */
  meta?: Record<string, JsonValue>;
  extra?: UnknownFields;
}
