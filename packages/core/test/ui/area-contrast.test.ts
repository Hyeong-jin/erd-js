// SPEC-AREA-001 M6 AC-AREA-025 대비 (REQ-AREA-025, design.md §6.3). 판정은 섞지 않은 토큰 값으로 한다(SPEC-EDIT-001 AC-EDIT-025와 같은 방법).
// @MX:NOTE: [AUTO] 세 짝: 활성 탭 아래 3 px 선 --erd-ui-minimap-lens(미니맵 렌즈와 같은 색) / 활성 탭 바탕 --erd-bg, 탭 초점 고리 --erd-focus / --erd-bg,
// 바깥 관계 표시 글자 / 캔버스색. 표시 글자는 glyph-atlas/instances.ts가 관계 라벨과 같은 theme.textPhysical로 그린다(M3).
// 3:1 미만이면 새 토큰을 만들지 않고 더 진한 기존 토큰을 쓴다(§6.3). 측정값은 progress.md §E.2 M6에도 있다
import { describe, expect, it } from 'vitest';
import type { Rgb } from '../../src/render/colors.js';
import { DARK_THEME, LIGHT_THEME, type ThemeTokens } from '../../src/render/theme.js';
import { UI_STYLE_TEXT, UI_TOKENS } from '../../src/ui/style.js';

const channel = (c: number): number => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const luminance = ([r, g, b]: Rgb): number =>
  0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
const hex = (value: string): Rgb => {
  const n = Number.parseInt(value.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};
/** WCAG 대비(소수 둘째 자리) */
const ratio = (a: Rgb, b: Rgb): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100;
};

type Mode = 'light' | 'dark';
const THEMES: Record<Mode, ThemeTokens> = { light: LIGHT_THEME, dark: DARK_THEME };
const ui = (key: 'text' | 'bg' | 'focus' | 'ui-minimap-lens') => (m: Mode) =>
  hex(UI_TOKENS[m][key]);

describe('AC-AREA-025 주제 영역 띠·표시 대비 (design.md §6.3 세 짝)', () => {
  // [짝, 바탕, 글자·선 색, 바탕색, 기록한 측정값(밝음, 어두움)]
  const pairs: [string, string, (m: Mode) => Rgb, (m: Mode) => Rgb, [number, number]][] = [
    [
      '활성 탭 아래 3 px 선 --erd-ui-minimap-lens',
      '--erd-bg',
      ui('ui-minimap-lens'),
      ui('bg'),
      [4.54, 5.86],
    ],
    ['탭 초점 고리 --erd-focus', '--erd-bg', ui('focus'), ui('bg'), [6.09, 7.42]],
    [
      '바깥 관계 표시 글자 textPhysical',
      'canvasBg',
      (m) => THEMES[m].textPhysical,
      (m) => THEMES[m].canvasBg,
      [6.71, 8.4],
    ],
  ];
  for (const [token, against, fg, bg, measured] of pairs) {
    it(`AC-AREA-025 ${token} / ${against}: 3:1 이상이고 표 값과 ±0.01`, () => {
      const got = (['light', 'dark'] as const).map((m) => ratio(fg(m), bg(m)));
      for (const [i, r] of got.entries()) {
        expect(r).toBeGreaterThanOrEqual(3);
        expect(Math.abs(r - (measured[i] as number))).toBeLessThanOrEqual(0.01);
      }
    });
  }

  it('AC-AREA-025 띠 스타일이 잰 토큰을 쓴다(활성 탭 바탕 --erd-bg 위 아래쪽 3 px --erd-ui-minimap-lens 선, 초점 고리 --erd-focus)', () => {
    expect(UI_STYLE_TEXT).toContain(
      '[data-erd-area-strip] [role="tab"][aria-selected="true"]{background:var(--erd-bg);font-weight:700;box-shadow:inset 0 -3px 0 var(--erd-ui-minimap-lens)}',
    );
    expect(UI_STYLE_TEXT).toContain(
      '[data-erd-area-strip] :focus-visible{outline:2px solid var(--erd-focus);outline-offset:-2px}',
    );
  });
});
