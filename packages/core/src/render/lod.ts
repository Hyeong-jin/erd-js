// LOD 단계 판정 (SPEC-ENGINE-001 design.md §3.3, REQ-ENG-005, T-021). 기준은 화면상 컬럼 글자 크기(CSS px)다.
// 순수 계산만 둔다. 렌더러는 프레임마다 단계를 한 번 정하고(lodBand) 그 단계의 표현 표(lodPlan)를 모든 파이프라인에 넘긴다.
// 그래서 한 프레임 안에서 두 단계가 섞일 수 없다(AC-ENG-005). 단계 전환은 크로스페이드 없이 즉시다.

/** 100% 확대에서 컬럼 글자 크기 (design-direction.md §4: 컬럼 이름 12px) */
export const COLUMN_TEXT_PX = 12;

/** 100% 확대에서 헤더 이름 글자 크기 (design-direction.md §4: 13px/600) */
export const HEADER_TEXT_PX = 13;

/** 중간 단계 헤더 이름의 최소 화면 크기(CSS px, REQ-ENG-005) */
export const MIDDLE_HEADER_MIN_PX = 9;

// @MX:NOTE: [AUTO] LOD 구간 값(사용자 결정 2026-12-31) — 멀리 < 4.8px(배율 40%) ≤ 중간 < 6px(50%) ≤ 가까이. 50% 이상이면 컬럼 글자를 그대로 보이고 막대는 40~50%에서만 쓴다(이전 값 5·9px).
export const LOD_BANDS = { middleFromPx: 4.8, nearFromPx: 6 } as const;

export type LodBand = 'far' | 'middle' | 'near';

// @MX:NOTE: [AUTO] 멀리 단계 관계선 수 상한 5,000(design.md §3.3·D-15 "보이는 선 수가 상한을 넘으면 숨김"). 상한을 두는 것은 사용자 결정 2026-11-09(시작값 2,000),
// 값은 M8 기준 기기(T580) 측정을 본 사용자 결정 2026-11-11 "5,000 (권장)"(T-084). 상한을 넘은 프레임은 관계선을 그리지도 잡지도 않는다(spatial-index updateFarEdges)
export const FAR_EDGE_CAP = 5_000;

/** 단계 하나에서 그리는 것 (design.md §3.3 표, design-direction.md §5·§6) */
export interface LodPlan {
  readonly band: LodBand;
  /** 행: 없음 / 막대(PK 금색, FK 초록) / 구분선과 키 표시 */
  readonly rows: 'none' | 'bars' | 'full';
  /** 글자: 없음 / 헤더 이름만(중간: 헤더 띠에 화면 9px 이상, 멀리: 상자 가운데 화면 11px) / 키 표시·이름·타입·NN 전부 */
  readonly text: 'none' | 'headers' | 'all';
  /** 관계선: 중심끼리(1px, 35%) / 도킹 행에 붙은 직교 꺾은선 */
  readonly edges: 'centers' | 'docked';
  /** 관계 끝 표시(IE·IDEF1X 카디널리티) */
  readonly endMarkers: boolean;
  /** 도킹 노치(부모 금색·자식 초록). 중간 단계는 노치 대신 행 막대 끝 표시 */
  readonly notches: boolean;
  /** PK 열쇠·FK 사슬 아이콘 */
  readonly keyIcons: boolean;
  /** 줄기 갈림점(가까이 단계 표현, design.md §3.4 "단계", T-071) */
  readonly junctions: boolean;
}

const PLANS: Readonly<Record<LodBand, LodPlan>> = {
  far: {
    band: 'far',
    rows: 'none',
    text: 'headers',
    edges: 'centers',
    endMarkers: false,
    notches: false,
    keyIcons: false,
    junctions: false,
  },
  middle: {
    band: 'middle',
    rows: 'bars',
    text: 'headers',
    edges: 'docked',
    endMarkers: true,
    notches: false,
    keyIcons: false,
    junctions: false,
  },
  near: {
    band: 'near',
    rows: 'full',
    text: 'all',
    edges: 'docked',
    endMarkers: true,
    notches: true,
    keyIcons: true,
    junctions: true,
  },
};

/** 배율에서 화면상 컬럼 글자 크기(CSS px) */
export function columnTextPx(zoom: number): number {
  return COLUMN_TEXT_PX * zoom;
}

/** 화면상 컬럼 글자 크기(CSS px)가 px가 되는 배율 */
export function zoomForColumnPx(px: number): number {
  return px / COLUMN_TEXT_PX;
}

/** 화면상 컬럼 글자 크기(CSS px)의 LOD 단계 */
export function lodBandForColumnPx(px: number): LodBand {
  // 부동소수 반올림 오차로 경계값(예: 9/12 × 12)이 아래 단계로 떨어지지 않게 작은 여유를 둔다
  const v = px + 1e-9;
  if (v < LOD_BANDS.middleFromPx) return 'far';
  if (v < LOD_BANDS.nearFromPx) return 'middle';
  return 'near';
}

/** 배율의 LOD 단계 */
export function lodBand(zoom: number): LodBand {
  return lodBandForColumnPx(columnTextPx(zoom));
}

/** 단계의 표현 표(변하지 않는 객체) */
export function lodPlan(band: LodBand): LodPlan {
  return PLANS[band];
}

/** 헤더 이름 글자 크기(월드 px). 가까이 13, 중간은 화면에서 9px 이상이 되게 키운다, 멀리는 그리지 않음(0) */
export function headerTextSize(zoom: number): number {
  const band = lodBand(zoom);
  if (band === 'far') return 0;
  if (band === 'near') return HEADER_TEXT_PX;
  return Math.max(HEADER_TEXT_PX, MIDDLE_HEADER_MIN_PX / zoom);
}
