// 테마 (SPEC-ENGINE-001 T-052, design.md §3.5, REQ-ENG-017). design-direction.md §3 토큰(밝은·어두운)을 테마 객체로 둔다.
// 호스트는 일부 토큰만 #RRGGBB로 덮어쓸 수 있다. 테마를 바꾸면 색 유니폼·인스턴스 색만 다시 만들고 글리프 아틀라스는 그대로다
// (SDF는 색과 무관). 모듈 최상위에는 상수와 함수 정의만 둔다(REQ-ENG-024).
import { LIGHT, parseHexColor, type Rgb } from './colors.js';

export type ThemeName = 'light' | 'dark';

const hex = (value: string): Rgb => parseHexColor(value) as Rgb;

/** 밝은 테마(design-direction.md §3 밝은 열). 지금까지의 LIGHT에 물리명·계보 조명 색을 더했다 */
export const LIGHT_THEME = {
  ...LIGHT,
  /** "둘 다" 보기의 물리명, 기본값·주석 글자(design-direction.md §4) */
  textPhysical: hex('#4A5868'),
  /**
   * 계보 조명(rel.active, design-direction.md §6). 2026-11-21 사용자 결정: 테이블 머리색과 같던 #2F5D8A는 회색 관계선과 잘 구분되지
   * 않아 선명한 파랑으로(캔버스 #F4F6F8 위 4.77:1)
   */
  relActive: hex('#2563EB'),
  // 표기 개정 색(T-068, design.md §3.5 표, 시안 값)
  /** UQ 글자(mark.uq) */
  markUq: hex('#2B6C9E'),
  /** 줄기 갈림점(rel.junction, rel.line과 같은 값) */
  relJunction: hex('#5B6B7C'),
  /** PK 영역 바탕(pkArea.fill, 일부러 옅음) */
  pkAreaFill: hex('#F2F5F9'),
  /** PK 영역 구분선(pkArea.divider). 그룹 기본 테두리가 쓰는 row.keyDivider와 따로 둔다 */
  pkAreaDivider: hex('#3C4A59'),
  /** 테이블 그림자(table.shadow, T-081 [제안], T-074 확인). 반투명은 표기 설정 shadow.opacity가 정한다 */
  tableShadow: hex('#1E2A36'),
  /** 고른 컬럼의 줄 바탕(SPEC-UI-003 design.md §12.1) */
  rowSelected: hex('#FFEDD5'),
  /** 칸 위치 줄의 바탕 */
  rowCursor: hex('#FFF7ED'),
  /** 연결 놓기 대상 행 막대·채움(SPEC-VIEW-001 design.md §4). 키보드 포커스 파랑과 나눈다 */
  dropTarget: hex('#15803D'),
} as const;

export type ThemeTokenName = keyof typeof LIGHT_THEME;
export type ThemeTokens = Readonly<Record<ThemeTokenName, Rgb>>;

/** 어두운 테마(design-direction.md §3 어두운 열). 그룹 기본 테두리는 밝은 테마처럼 row.keyDivider 토큰을 쓴다 */
export const DARK_THEME: ThemeTokens = {
  canvasBg: hex('#151B21'),
  tableBody: hex('#1D242C'),
  // table.border·row.keyDivider: SPEC-UI-001 M4 대비 조정(문서 값 #33404D 1.64, #4A5868 2.38 → 3:1 이상)
  tableBorder: hex('#65707A'),
  // table.header: SPEC-UI-001 M6 대비 조정(문서 값 #335F8C는 캔버스 위 2.61 — 테이블 둘레를 이 색으로 그리므로 비텍스트 3:1 미달).
  // 같은 색상·채도(HSL 210°, 47%)에서 밝기만 올려 캔버스 3.45, 본문 3.11, 머리 글자 #F2F6FA 4.64(4.5:1 이상)
  tableHeader: hex('#3D72A8'),
  tableHeaderText: hex('#F2F6FA'),
  textLogical: hex('#E3E9EF'),
  textPhysical: hex('#A9B6C3'),
  textType: hex('#8E9BA8'),
  rowDivider: hex('#2A333D'),
  rowKeyDivider: hex('#63707E'),
  keyPk: hex('#E3B54A'),
  keyFk: hex('#58C08A'),
  markNn: hex('#E0925C'),
  relLine: hex('#7F8D9B'),
  relActive: hex('#6FA3D8'),
  selectionLine: hex('#F08A4B'),
  selectionGlow: hex('#F08A4B'),
  focus: hex('#7DB2F0'),
  // 표기 개정 색(T-068, design.md §3.5 표의 [제안]값 — 2026-11-10 사용자 결정 "제안값으로 구현 후 확인", T-074에서 확인)
  markUq: hex('#6FA8D6'),
  relJunction: hex('#7F8D9B'),
  pkAreaFill: hex('#252E38'),
  pkAreaDivider: hex('#8E9BA8'),
  // 테이블 그림자(table.shadow, T-081 [제안], T-074 확인)
  tableShadow: hex('#000000'),
  // SPEC-UI-003 design.md §12.1: 시안의 주황을 본문 #1D242C에 0.22·0.12로 섞은 값
  rowSelected: hex('#4E3C30'),
  rowCursor: hex('#38312E'),
  dropTarget: hex('#4ADE80'),
};

export const THEME_TOKEN_NAMES = Object.keys(LIGHT_THEME) as readonly ThemeTokenName[];

/** 어두운 테마로 만든 토큰 객체(컬럼 꾸밈 팔레트를 테마 이름으로 고른다 — 토큰 값에는 테마 이름이 없다, SPEC-STYLE-001 DS5) */
const DARK_TOKENS = new WeakSet<object>([DARK_THEME]);

/** 호스트 토큰 덮어쓰기: 토큰 이름 → '#RRGGBB' */
export type ThemeOverrides = Partial<Record<ThemeTokenName, string>>;

/**
 * 기본 테마에 호스트 덮어쓰기를 얹은 새 토큰 객체. 모르는 이름과 #RRGGBB가 아닌 값은 무시한다(호스트 입력 검사, 예외 없음).
 */
export function resolveTheme(name: ThemeName, overrides?: ThemeOverrides): ThemeTokens {
  const base: ThemeTokens = name === 'dark' ? DARK_THEME : LIGHT_THEME;
  const out: Record<string, Rgb> = { ...base };
  for (const [key, value] of Object.entries(overrides ?? {})) {
    if (!(key in base) || typeof value !== 'string') continue;
    const rgb = parseHexColor(value);
    if (rgb) out[key] = rgb;
  }
  if (name === 'dark') DARK_TOKENS.add(out);
  return out as ThemeTokens;
}

/** 어두운 테마 토큰인가(DARK_THEME이거나 resolveTheme('dark', …)가 만든 객체) */
export const isDarkTheme = (theme: ThemeTokens): boolean => DARK_TOKENS.has(theme);

const channel = (c: number): number => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const luminance = (c: Rgb): number =>
  0.2126 * channel(c[0]) + 0.7152 * channel(c[1]) + 0.0722 * channel(c[2]);

/** WCAG 2.1 대비(반올림하지 않은 값) */
export function contrastRatio(a: Rgb, b: Rgb): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** 강조 줄에서 바꿔 쓰는 글자색 */
export interface RowTextColors {
  readonly type: Rgb;
  readonly nn: Rgb;
  readonly uq: Rgb;
}

/**
 * 바탕 bg로 칠한 줄의 글자색. 고른·커서 줄(rowTextColors)과 꾸밈 바탕 줄(SPEC-STYLE-001 DS19, design.md §6.4 "꾸밈 바탕 줄" 열)이 같은 규칙을 쓴다
 */
export const rowText = (theme: ThemeTokens, bg: Rgb): RowTextColors => {
  // 자기 색이 4.5:1 미만이고 textPhysical이 더 높을 때만 바꾼다. 새 색은 만들지 않는다
  const pick = (own: Rgb): Rgb => {
    const c = contrastRatio(own, bg);
    return c < 4.5 && contrastRatio(theme.textPhysical, bg) > c ? theme.textPhysical : own;
  };
  return { type: theme.textPhysical, nn: pick(theme.markNn), uq: pick(theme.markUq) };
};

// @MX:NOTE: [AUTO] 강조 줄 글자색 규칙(SPEC-UI-003 design.md §4.6·§12.1): 타입은 늘 textPhysical, NN·UQ는 대비 미달일 때만. 호스트 덮어쓰기를 적용한 토큰으로 판정한다
/** rowSelected·rowCursor로 칠한 줄의 글자색. 강조 줄에서만 부르므로 캐시하지 않는다 */
export const rowTextColors = (
  theme: ThemeTokens,
): { readonly selected: RowTextColors; readonly cursor: RowTextColors } => ({
  selected: rowText(theme, theme.rowSelected),
  cursor: rowText(theme, theme.rowCursor),
});
