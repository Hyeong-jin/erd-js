// 표기 설정 파일 (SPEC-ENGINE-001 T-075, design.md §3.5 "표기 설정 파일", D-13, D-20).
// 표기에 쓰는 크기, 간격, 칸 순서(월드 px)를 이 파일 하나에 모은다. 표기를 바꾸고 싶으면 이 파일만 고친다.
// 행·헤더 높이(rows.ts), 행 배치(table-size.ts), 아이콘·끝 기호 크기(기호 아틀라스), 통로 거리(관계선 경로)가 이 값을 읽는다.
// 끝 거리에서 나오는 값(laneBase, 자식 쪽 최소 길이 c, 끝 실선 구간)은 여기에 따로 적지 않고 notation.ts의 함수가 계산한다.
// 공개하지 않는다: 패키지 진입점에서 내보내지 않고 생성 옵션으로도 열지 않는다(§8.1·§8.3 그대로). 색은 테마 토큰(theme.ts)이 맡는다.
// 값을 바꾸면 AC-ENG-005·008·017 기준 이미지와 CI 대리 지표 기준선이 함께 바뀐다. 모듈 최상위에는 상수만 둔다(REQ-ENG-024).

// 부작용 없음 표시: 이 표를 쓰지 않는 번들(배치 워커 등)에서 모듈째 빠지게 한다(SPEC-LAYOUT-001 L26, 공유 크기 모듈이 이 파일을 읽음)
/* @__NO_SIDE_EFFECTS__ */
function freeze<T extends object>(value: T): Readonly<T> {
  return Object.freeze(value);
}

/** 행 하나의 칸 이름(design.md §3.3.1 "열 배치") */
export type ColumnCell =
  'icon' | 'name' | 'physical' | 'type' | 'uq' | 'nn' | 'default' | 'comment';

/** 칸 이름 전부(순서 목록이 이 여덟 이름을 한 번씩 담는지 시험이 확인한다) */
export const COLUMN_CELLS: readonly ColumnCell[] = freeze([
  'icon',
  'name',
  'physical',
  'type',
  'uq',
  'nn',
  'default',
  'comment',
]);

// @MX:ANCHOR: [AUTO] 표기 설정 — 행·헤더 높이, 칸 순서·행 배치, 아이콘·끝 기호 크기, 통로 거리가 모두 이 객체에서 나온다
// @MX:REASON: 값을 바꾸면 AC-ENG-005·008·017 기준 이미지와 CI 대리 지표 기준선(결정적 지표)이 함께 바뀐다(design.md §3.5)
export const NOTATION = freeze({
  /**
   * 칸 순서(design.md §3.3.1 "열 배치", §3.5). 행 배치(table-size.ts)와 글리프 칸 배치는 이 목록을 차례로 읽어 칸을 놓는다.
   * 기본값·주석 칸이 NN 뒤에 오는 지금 순서는 2026-11-10 사용자 승인
   */
  columnOrder: freeze([
    'icon',
    'name',
    'physical',
    'type',
    'uq',
    'nn',
    'default',
    'comment',
  ] as const) satisfies readonly ColumnCell[],
  /** 컬럼 행 높이(전에는 22) */
  rowHeight: 24,
  /** 테이블 헤더 높이(전에는 28, 2026-11-10 사용자 확인) */
  headerHeight: 30,
  /** PK 열쇠·FK 사슬 아이콘 한 변 */
  iconSize: 16,
  /** 끝 기호 크기: 막대 길이, 까마귀발 길이·벌어짐 */
  endSymbolSize: 14,
  /** IE 원, IDEF1X 점 지름 */
  circleDiameter: 9,
  /** IE 막대 자리(옆면에서의 거리) */
  barOffsets: freeze([7, 12] as const),
  /** 관계선 굵기 */
  lineWidth: 1,
  /**
   * 꺾임 여유: 끝 기호가 끝나는 곳에서 첫 꺾임까지(2026-11-10 사용자 결정 "기호 끝 + 12").
   * 부모 쪽 통로 기본 거리 laneBase와 자식 쪽 최소 길이 c는 끝 거리와 이 값으로 계산한다(notation.ts)
   */
  bendClearance: 12,
  /** 통로 간격: 같은 옆면 공간의 이웃한 통로 사이 최소(design.md §3.4 "통로 거리") */
  laneSpacing: 8,
  /** 점선 관계의 끝 실선 구간 = 끝 기호 끝 + 4 */
  solidExtension: 4,
  /** 줄기 갈림점 지름(시안 반지름 2.6) */
  junctionDiameter: 5,
  /** 도킹 노치 */
  notch: freeze({ width: 3, height: 6 }),
  /**
   * IE 끝 기호가 옆면에서 끝나는 거리(카디널리티별). zeroOrMany 23 = 까마귀발 길이 14 + 원 지름 9: 원이 가지가 모이는 점에 붙는다
   * (2026-11-21 사용자 결정, 전에는 25 — 확대하면 원과 가지 사이 2px 틈이 벌어져 보였다)
   */
  ieEndDistance: freeze({ one: 12, zeroOrOne: 21, oneOrMany: 17, zeroOrMany: 23 }),
  /**
   * IDEF1X 끝 기호가 옆면에서 끝나는 거리(T-072·T-078, design.md §3.4 "끝 기호(IDEF1X)"). 부모 zeroOrOne 빈 마름모 14(길이 = 끝 기호 크기),
   * 부모 one은 기호 없음(0). 자식 점(지름 9)만이면 9, 점 + P·Z·1 글자면 글자 상자 바깥 끝 17(= 11 + 6, 전에는 16). 모두 23 이하
   */
  idef1xEndDistance: freeze({ diamond: 14, none: 0, dot: 9, letter: 17 }),
  /**
   * IDEF1X 카디널리티 글자 P·Z·1(T-078, design.md §3.4 "글자 자리", D-21, 2026-11-10 1차 검토 "글자가 작아요"):
   * 글자 상자 너비 6 × 높이 8. 점보다 테이블에서 먼 쪽(옆면에서 offset 11 ~ 11 + 6 = 17), 선 위쪽(선에서 lift 2 ~ 2 + 8 = 10).
   * 획은 M9부터 관계선과 같은 화면 굵기(lineWidth, D-25)라 따로 값을 두지 않는다(M8b-3까지 월드 1.2).
   * 글자는 늘 바로 선 모양이다(왼쪽 옆면 끝은 가로로만 옮김). 전에는 너비 5, 높이 5.5, 굵기 1
   */
  idef1xLetter: freeze({ width: 6, height: 8, offset: 11, lift: 2 }),
  /**
   * 행 배치(시안 A2, design.md §3.3.1). 칸 사이 간격은 칸 종류가 정하고 칸 순서는 columnOrder가 정한다.
   * UQ·NN은 칸 가운데 위치로 정한다(첫 표시 칸 가운데 = 앞 칸 끝 + 26, 다음 표시 칸 가운데 = + 24, 마지막 표시 칸 가운데 → 오른쪽 끝 18).
   */
  row: freeze({
    /** 아이콘 왼쪽 */
    iconLeft: 6,
    /** 이름 시작(아이콘 칸이 있을 때) */
    nameLeft: 30,
    /** 이름 칸 끝 → 타입 칸 시작 */
    typeGap: 16,
    /** 앞 칸 끝(타입, 타입을 숨기면 이름) → 첫 표시 칸(UQ, UQ를 숨기면 NN) 가운데 */
    firstMarkCenter: 26,
    /** UQ 칸 가운데 → NN 칸 가운데 */
    markCenterGap: 24,
    /** 마지막 표시 칸 가운데 → 오른쪽 끝 */
    lastMarkRight: 18,
    /** 표시 칸(UQ·NN)의 반폭: 칸 경계 = 가운데 ± 10 */
    markHalf: 10,
    /** 헤더 글자 왼쪽. 아이콘 칸이 없을 때(키 표시 항목을 숨김)의 이름 시작도 이 값이다 */
    headerLeft: 10,
    /** 헤더 앞 이름 → 뒤 이름 간격("둘 다" 보기) */
    headerGap: 6,
    /** 기본값·주석 칸 간격 */
    gap: 12,
    /** "둘 다" 보기의 물리명 간격 */
    physicalGap: 8,
    /** 오른쪽 여백(마지막 칸 끝 → 오른쪽 끝) */
    rightPadding: 8,
    /** 최소 너비 */
    minWidth: 120,
  }),
  /**
   * 테이블 그림자(T-081, design.md §3.3.3·§3.5, D-19). 보기 설정 tableShadow가 켜졌을 때만 중간·가까이 단계에 그린다.
   * 오프셋 (0, 2), 흐림 반경 6, 퍼짐 0, 불투명도 밝은 테마 0.10 / 어두운 테마 0.26(2026-11-21 사용자 요청 "더 연하게", 전에는 0.16 / 0.40).
   * 색은 테마 토큰 table.shadow
   */
  shadow: freeze({
    offsetX: 0,
    offsetY: 2,
    blur: 6,
    spread: 0,
    opacity: freeze({ light: 0.1, dark: 0.26 }),
  }),
});
