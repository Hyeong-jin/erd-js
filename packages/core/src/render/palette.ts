// 컬럼 꾸밈 팔레트 (SPEC-STYLE-001 REQ-STY-007~009, design.md §5·§6.3·§6.4). 모델은 팔레트 이름을 저장하고 색 값은 테마가 정한다.
// 팔레트는 themeTokens로 덮어쓸 수 없다(DS5). 모듈 최상위에는 상수와 함수 정의만 둔다(REQ-ENG-024).
import { COLUMN_STYLE_COLORS, type ColumnStyleColor } from '../model/column-style.js';
import { parseHexColor, type Rgb } from './colors.js';
import { contrastRatio, isDarkTheme, type ThemeTokens } from './theme.js';

/** 테마 하나의 팔레트: 이름 차례(번호 − 1)대로 글자색·바탕색, 행 셰이더 u_rowBg[8]에 넣을 바탕 값 */
export interface Palette {
  readonly text: readonly Rgb[];
  readonly fill: readonly Rgb[];
  readonly fills: Float32Array;
}

/** 이름 차례로 글자색 6자리 + 바탕색 6자리 */
const palette = (hex: string): Palette => {
  const text: Rgb[] = [];
  const fill: Rgb[] = [];
  for (let i = 0; i < hex.length; i += 12) {
    text.push(parseHexColor(`#${hex.slice(i, i + 6)}`) as Rgb);
    fill.push(parseHexColor(`#${hex.slice(i + 6, i + 12)}`) as Rgb);
  }
  return { text, fill, fills: new Float32Array(fill.flat()) };
};

// @MX:NOTE: [AUTO] 바탕 값은 보임 기준(몸통과 ΔE ≥ 15, 밝은 회색 ≥ 11, design.md §5.2 DS22)과 대비 표(§5.3: 글자 4.5:1, 키 아이콘 3:1)를
// 함께 지키게 고른 값이다. 값을 바꾸면 test/render/column-style-render.test.ts의 보임·대비 시험(AC-STY-009)을 다시 맞춰야 한다
/** 밝은 테마 팔레트(red, yellow, green, teal, blue, purple, pink, gray) */
export const LIGHT_PALETTE = palette(
  'B91C1CFEDDDD854D0EFFFBDD166534DCFBE7115E59D2FBF31D4ED8D7E8FE7E22CEF2E6FFBE185DFDE1F14B5563DDE0E4',
);
/** 어두운 테마 팔레트(고대비 테마도 어두움으로 간다, design.md §5.4) */
export const DARK_PALETTE = palette(
  'FCA5A5402127FDE0473B302386EFAC1B3A2F5EEAD417434493C5FD1D2B4DD8B4FE2C2344F9A8D43E2135CBD5E1394353',
);

/** 팔레트 번호(1~8). 이름이 없거나 팔레트 밖이면 0(그리지 않음, DS3) */
export const paletteNumber = (name: string | undefined): number =>
  COLUMN_STYLE_COLORS.indexOf(name as ColumnStyleColor) + 1;

/** 테마 토큰의 팔레트(어두운 테마로 만든 토큰이면 어두운 팔레트) */
export const paletteOf = (theme: ThemeTokens): Palette =>
  isDarkTheme(theme) ? DARK_PALETTE : LIGHT_PALETTE;

/**
 * 꾸밈 글자색 대체(REQ-STY-007, DS9·DS20): 칠한 바탕과의 대비가 글자 4.5:1, 표시(NN·UQ·키 아이콘) 3:1 미만이면 그 칸의 기본색
 */
export const styledColor = (color: Rgb, bg: Rgb, fallback: Rgb, mark: boolean): Rgb =>
  contrastRatio(color, bg) < (mark ? 3 : 4.5) ? fallback : color;

/** 줄에 칠한 바탕(design.md §6.4): 커서 줄 > 고른 줄 > 꾸밈 바탕 > PK 영역 > 몸통. 놓기·계보·강조 섞임은 넣지 않는다 */
export const paintedBackground = (
  theme: ThemeTokens,
  paint: 'selected' | 'cursor' | null,
  fill: number,
  pk: boolean,
): Rgb =>
  paint === 'cursor'
    ? theme.rowCursor
    : paint === 'selected'
      ? theme.rowSelected
      : fill > 0
        ? (paletteOf(theme).fill[fill - 1] as Rgb)
        : pk
          ? theme.pkAreaFill
          : theme.tableBody;
