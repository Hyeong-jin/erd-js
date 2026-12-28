// SPEC-UI-003 M2 칸 편집 UI의 색과 스타일 (design.md §12.2, REQ-TED-021). 새 UI 변수 셋은 엔진 토큰과 같은 값이어야 하고,
// M2가 쓰는 앞·바탕 쌍은 WCAG 2.1 대비 기준(글자 4.5, 비텍스트 3)을 넘어야 한다. 대비 계산은 test/ui/contrast.test.ts와 같은 식이다.
import { describe, expect, it } from 'vitest';
import type { Rgb } from '../../src/render/colors.js';
import { DARK_THEME, LIGHT_THEME } from '../../src/render/theme.js';
import { UI_STYLE_TEXT, UI_TOKENS } from '../../src/ui/style.js';

const channel = (c: number): number => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const luminance = ([r, g, b]: Rgb): number =>
  0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
const hex = (value: string): Rgb => {
  const n = Number.parseInt(value.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};
const ratio = (a: Rgb, b: Rgb): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100;
};
/** 보조 글자: --erd-text에 불투명도 0.8을 그 바탕에 섞은 색(design.md §12.2) */
const aux = (text: Rgb, bg: Rgb): Rgb => [
  bg[0] * 0.2 + text[0] * 0.8,
  bg[1] * 0.2 + text[1] * 0.8,
  bg[2] * 0.2 + text[2] * 0.8,
];
const same = (a: Rgb, b: Rgb): void => {
  for (let i = 0; i < 3; i++)
    expect(Math.round((a[i] as number) * 255)).toBe(Math.round((b[i] as number) * 255));
};

type Mode = 'light' | 'dark';
const ui = (m: Mode, key: string): Rgb =>
  hex((UI_TOKENS[m] as Record<string, string>)[key] as string);

describe('design.md §12.2 새 UI 변수와 엔진 토큰', () => {
  // SPEC-VIEW-001 M5(plan.md B9, design.md §7.2): 칸 고리 색이 selectionLine(주황)에서 focus(파랑)로 바뀌어 색 판정만 토큰 이름을 고쳤다
  it('--erd-ui-row-selected·row-cursor·cell-ring은 엔진 rowSelected·rowCursor·focus와 같은 값이다(밝음·어두움)', () => {
    for (const [m, theme] of [
      ['light', LIGHT_THEME],
      ['dark', DARK_THEME],
    ] as const) {
      same(ui(m, 'ui-row-selected'), theme.rowSelected);
      same(ui(m, 'ui-row-cursor'), theme.rowCursor);
      same(ui(m, 'ui-cell-ring'), theme.focus);
    }
  });

  it('대비(밝음, 어두움): design.md §12.2 표의 M2 쌍', () => {
    const pairs: [string, (m: Mode) => Rgb, (m: Mode) => Rgb, number, [number, number]][] = [
      [
        'text / ui-row-selected',
        (m) => ui(m, 'text'),
        (m) => ui(m, 'ui-row-selected'),
        4.5,
        [8.15, 7.6],
      ],
      [
        'text / ui-row-cursor',
        (m) => ui(m, 'text'),
        (m) => ui(m, 'ui-row-cursor'),
        4.5,
        [8.8, 9.29],
      ],
      ['aux / bg', (m) => aux(ui(m, 'text'), ui(m, 'bg')), (m) => ui(m, 'bg'), 4.5, [5.3, 8.11]],
      [
        'aux / ui-row-cursor',
        (m) => aux(ui(m, 'text'), ui(m, 'ui-row-cursor')),
        (m) => ui(m, 'ui-row-cursor'),
        4.5,
        [5.1, 6.57],
      ],
      // SPEC-VIEW-001 design.md §7.2 대비 표의 DOM 칸 고리 행(6.09 / 7.42)과 칸 고리 vs rowCursor 행(5.74 / 5.77)
      ['ui-cell-ring / bg', (m) => ui(m, 'ui-cell-ring'), (m) => ui(m, 'bg'), 3, [6.09, 7.42]],
      [
        'ui-cell-ring / ui-row-cursor',
        (m) => ui(m, 'ui-cell-ring'),
        (m) => ui(m, 'ui-row-cursor'),
        3,
        [5.74, 5.77],
      ],
    ];
    for (const [name, fg, bg, min, measured] of pairs) {
      const got = (['light', 'dark'] as const).map((m) => ratio(fg(m), bg(m)));
      expect(got, name).toEqual(measured);
      for (const value of got) expect(value, name).toBeGreaterThanOrEqual(min);
    }
  });
});

describe('design.md §12.2 규칙', () => {
  it('추가 줄·떠 있는 칸·타입 목록 규칙이 공유 스타일 요소에 있고 숨김(hidden)을 덮어쓰지 않는다', () => {
    for (const selector of [
      '[data-erd-add-row]',
      '[data-erd-virtual-cell]',
      '[data-erd-type-list]',
    ]) {
      expect(UI_STYLE_TEXT, selector).toContain(selector);
    }
    for (const line of UI_STYLE_TEXT.split('\n')) {
      if (/data-erd-(add-row|virtual-cell)/.test(line) && /display:(flex|block)/.test(line)) {
        expect(line).toContain(':not([hidden])');
      }
    }
    expect(UI_STYLE_TEXT).toContain('[data-erd-add-row][data-erd-active]');
    expect(UI_STYLE_TEXT).toContain('var(--erd-ui-row-selected)');
  });
});
