// SPEC-UI-001 M4 대비 토큰 (plan.md §B B-5, research.md U4, design.md §4.6 "미측정 토큰은 M4에서 계산해 기록하고 기준에 못 미치면 조정").
// @MX:NOTE: [AUTO] 기준: WCAG 2.1 상대 휘도 대비 — 글자 4.5:1(1.4.3), 비텍스트(경계·상태 표시) 3:1(1.4.11).
// 값은 코드의 토큰 표(엔진 render/theme.ts, 내장 UI ui/style.ts)에서 읽어 다시 계산한다. 측정값 표는 progress.md §E.2 M4에도 있다.
import { describe, expect, it } from 'vitest';
import { DARK_THEME, LIGHT_THEME, type ThemeTokens } from '../../src/render/theme.js';
import type { Rgb } from '../../src/render/colors.js';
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
/** 셰이더 mix(a, b, t)와 같은 계산(sRGB 값 그대로) */
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] * (1 - t) + b[0] * t,
  a[1] * (1 - t) + b[1] * t,
  a[2] * (1 - t) + b[2] * t,
];

/** design-direction.md §3 subjectArea.accent(코드에 아직 그리는 곳이 없어 문서 값을 그대로 잰다) */
const SUBJECT_AREA_ACCENT = { light: '#6B5CA5', dark: '#A898E0' } as const;
/** design-direction.md §3 chrome.bg(툴바·패널 면) — UI_TOKENS.bg와 같아야 한다 */
const CHROME_BG = { light: '#FFFFFF', dark: '#1A2027' } as const;

type Mode = 'light' | 'dark';
const THEMES: Record<Mode, ThemeTokens> = { light: LIGHT_THEME, dark: DARK_THEME };

/** 미측정 토큰 다섯(design.md §4.6) + 그 토큰이 실제로 놓이는 바탕. min = 기준, measured = 기록한 측정값(밝음, 어두움) */
const PAIRS: {
  token: string;
  against: string;
  min: number;
  fg: (m: Mode) => Rgb;
  bg: (m: Mode) => Rgb;
  measured: [number, number];
}[] = [
  {
    token: 'table.border',
    against: 'canvas.bg',
    min: 3,
    fg: (m) => THEMES[m].tableBorder,
    bg: (m) => THEMES[m].canvasBg,
    measured: [3.17, 3.43],
  },
  {
    token: 'table.border',
    against: 'table.body',
    min: 3,
    fg: (m) => THEMES[m].tableBorder,
    bg: (m) => THEMES[m].tableBody,
    measured: [3.44, 3.1],
  },
  {
    // 그룹 기본 테두리(render-data group 색 기본값)와 일반 컬럼 키 표시(row u_plain)
    token: 'row.keyDivider',
    against: 'canvas.bg',
    min: 3,
    fg: (m) => THEMES[m].rowKeyDivider,
    bg: (m) => THEMES[m].canvasBg,
    measured: [3.39, 3.43],
  },
  {
    token: 'row.keyDivider',
    against: 'table.body',
    min: 3,
    fg: (m) => THEMES[m].rowKeyDivider,
    bg: (m) => THEMES[m].tableBody,
    measured: [3.67, 3.09],
  },
  {
    // 그룹 바탕 = mix(canvas.bg, 그룹 색, 0.1)(group-box 셰이더). 테두리는 바깥(캔버스)과 안쪽(그룹 바탕) 모두와 갈려야 한다
    token: 'row.keyDivider',
    against: 'group fill (mix 0.1)',
    min: 3,
    fg: (m) => THEMES[m].rowKeyDivider,
    bg: (m) => mix(THEMES[m].canvasBg, THEMES[m].rowKeyDivider, 0.1),
    measured: [3.06, 3.12],
  },
  {
    token: 'rel.active',
    against: 'canvas.bg',
    min: 3,
    fg: (m) => THEMES[m].relActive,
    bg: (m) => THEMES[m].canvasBg,
    measured: [4.77, 6.53],
  },
  {
    token: 'rel.active',
    against: 'table.body',
    min: 3,
    fg: (m) => THEMES[m].relActive,
    bg: (m) => THEMES[m].tableBody,
    measured: [5.17, 5.9],
  },
  {
    token: 'subjectArea.accent',
    against: 'canvas.bg',
    min: 3,
    fg: (m) => hex(SUBJECT_AREA_ACCENT[m]),
    bg: (m) => THEMES[m].canvasBg,
    measured: [5.24, 6.8],
  },
  {
    token: 'subjectArea.accent',
    against: 'chrome.bg (text)',
    min: 4.5,
    fg: (m) => hex(SUBJECT_AREA_ACCENT[m]),
    bg: (m) => hex(CHROME_BG[m]),
    measured: [5.68, 6.43],
  },
  {
    // chrome.active는 눌림 바탕이다. 그 위 글자는 4.5:1, 눌림을 알리는 테두리(focus 색)는 3:1
    token: 'chrome.text',
    against: 'chrome.active',
    min: 4.5,
    fg: (m) => hex(UI_TOKENS[m].text),
    bg: (m) => hex(UI_TOKENS[m].active),
    measured: [7.82, 9.63],
  },
  {
    token: 'focus (pressed border)',
    against: 'chrome.active',
    min: 3,
    fg: (m) => hex(UI_TOKENS[m].focus),
    bg: (m) => hex(UI_TOKENS[m].active),
    measured: [5.1, 5.98],
  },
  {
    token: 'focus (pressed border)',
    against: 'chrome.bg',
    min: 3,
    fg: (m) => hex(UI_TOKENS[m].focus),
    bg: (m) => hex(UI_TOKENS[m].bg),
    measured: [6.09, 7.42],
  },
  {
    token: 'chrome.text',
    against: 'chrome.bg',
    min: 4.5,
    fg: (m) => hex(UI_TOKENS[m].text),
    bg: (m) => hex(UI_TOKENS[m].bg),
    measured: [9.34, 11.96],
  },
  {
    token: 'warn (error text)',
    against: 'chrome.bg',
    min: 4.5,
    fg: (m) => hex(UI_TOKENS[m].warn),
    bg: (m) => hex(UI_TOKENS[m].bg),
    measured: [5.18, 6.59],
  },
  // SPEC-UI-001 M6: 테이블 둘레는 table.border가 아니라 머리색(table.header)으로 그린다(M4 발견). 둘레는 바깥 캔버스·안쪽 본문과
  // 비텍스트 3:1로 갈려야 하고, 머리 위 글자(table.headerText)는 4.5:1이어야 한다. 어두운 테마 값만 조정했다(#335F8C 2.61 → #3D72A8)
  {
    token: 'table.header (table outline)',
    against: 'canvas.bg',
    min: 3,
    fg: (m) => THEMES[m].tableHeader,
    bg: (m) => THEMES[m].canvasBg,
    measured: [6.35, 3.45],
  },
  {
    token: 'table.header (table outline)',
    against: 'table.body',
    min: 3,
    fg: (m) => THEMES[m].tableHeader,
    bg: (m) => THEMES[m].tableBody,
    measured: [6.88, 3.11],
  },
  {
    token: 'table.headerText',
    against: 'table.header',
    min: 4.5,
    fg: (m) => THEMES[m].tableHeaderText,
    bg: (m) => THEMES[m].tableHeader,
    measured: [6.88, 4.64],
  },
  // SPEC-UI-003 M5(design.md §12.2): 컬럼 옆 도구의 아이콘(비텍스트 3:1). 손잡이 점 여섯은 --erd-text, 삭제 휴지통은 --erd-warn, 바탕은 --erd-bg
  {
    token: 'text (column handle icon)',
    against: 'chrome.bg',
    min: 3,
    fg: (m) => hex(UI_TOKENS[m].text),
    bg: (m) => hex(UI_TOKENS[m].bg),
    measured: [9.34, 11.96],
  },
  {
    token: 'warn (column delete icon)',
    against: 'chrome.bg',
    min: 3,
    fg: (m) => hex(UI_TOKENS[m].warn),
    bg: (m) => hex(UI_TOKENS[m].bg),
    measured: [5.18, 6.59],
  },
  {
    // 미니맵 표시 사각형(UI)과 엔진 놓기 표시가 쓰는 focus 색(엔진 키보드 초점 링은 SPEC-UI-003 M5부터 그리지 않음)
    token: 'focus',
    against: 'canvas.bg',
    min: 3,
    fg: (m) => THEMES[m].focus,
    bg: (m) => THEMES[m].canvasBg,
    measured: [5.62, 7.85],
  },
];

describe('대비 토큰 (WCAG 2.1 AA, design.md §4.6)', () => {
  for (const pair of PAIRS) {
    it(`${pair.token} / ${pair.against}: 기준 ${pair.min}:1 이상이고 기록한 측정값과 같다`, () => {
      const got: [number, number] = [
        ratio(pair.fg('light'), pair.bg('light')),
        ratio(pair.fg('dark'), pair.bg('dark')),
      ];
      expect(got[0]).toBeGreaterThanOrEqual(pair.min);
      expect(got[1]).toBeGreaterThanOrEqual(pair.min);
      expect(got).toEqual(pair.measured);
    });
  }

  it('내장 UI 면 색은 design-direction.md §3 chrome.bg와 같다(표의 바탕 가정)', () => {
    expect(UI_TOKENS.light.bg).toBe(CHROME_BG.light);
    expect(UI_TOKENS.dark.bg).toBe(CHROME_BG.dark);
  });

  it('초점 링 색과 선택 색은 늘 다르다(design-direction.md §8)', () => {
    for (const m of ['light', 'dark'] as const) {
      expect(THEMES[m].focus).not.toEqual(THEMES[m].selectionLine);
      expect(hex(UI_TOKENS[m].focus)).toEqual(THEMES[m].focus);
    }
  });

  // SPEC-UI-004 REQ-SKB-012: 검색 결과의 흐린 소속 테이블 이름. 결과 단추 바탕은 --erd-bg 하나(누름·초점 바탕 없음)라
  // 그 바탕 B 위에 UI 글자색을 스타일 시트의 불투명도로 섞은 색 F를 B에 대고 잰다
  it('AC-SKB-012 소속 테이블 이름(UI 글자색, 불투명도 0.8) / 결과 단추 바탕: 기준 4.5:1 이상이고 기록한 측정값과 같다', () => {
    const rule = UI_STYLE_TEXT.split('\n').find((r) => r.startsWith('[data-erd-owner]{'));
    const opacity = Number(/opacity:([\d.]+)/.exec(rule ?? '')?.[1]);
    expect(opacity).toBe(0.8);
    const got = (['light', 'dark'] as const).map((m) => {
      const bg = hex(UI_TOKENS[m].bg);
      return ratio(mix(bg, hex(UI_TOKENS[m].text), opacity), bg);
    });
    for (const r of got) expect(r).toBeGreaterThanOrEqual(4.5);
    expect(got).toEqual([5.3, 8.11]);
  });
});

// SPEC-VIEW-001 REQ-VIEW-006: 보기 카드 판정 5쌍(design.md §7.2 대비 표 아래 표). 값은 코드의 토큰 표에서 다시 잰다
describe('AC-VIEW-006 보기 카드 대비 (design.md §7.2)', () => {
  const ui = (key: 'text' | 'bg' | 'active' | 'focus') => (m: Mode) => hex(UI_TOKENS[m][key]);
  const CARD_PAIRS: typeof PAIRS = [
    {
      token: 'minimap box header (tableHeader)',
      against: 'canvasBg',
      min: 3,
      fg: (m) => THEMES[m].tableHeader,
      bg: (m) => THEMES[m].canvasBg,
      measured: [6.35, 3.45],
    },
    {
      token: '--erd-text (icons, ratio text, slider track)',
      against: '--erd-bg',
      min: 4.5,
      fg: ui('text'),
      bg: ui('bg'),
      measured: [9.34, 11.96],
    },
    {
      token: '--erd-text',
      against: '--erd-active (hover)',
      min: 4.5,
      fg: ui('text'),
      bg: ui('active'),
      measured: [7.82, 9.63],
    },
    {
      token: '--erd-focus (slider thumb)',
      against: '--erd-bg',
      min: 3,
      fg: ui('focus'),
      bg: ui('bg'),
      measured: [6.09, 7.42],
    },
    {
      token: '--erd-focus (focus ring)',
      against: '--erd-active (hover)',
      min: 3,
      fg: ui('focus'),
      bg: ui('active'),
      measured: [5.1, 5.98],
    },
  ];
  for (const pair of CARD_PAIRS) {
    it(`AC-VIEW-006 ${pair.token} / ${pair.against}: 기준 ${pair.min}:1 이상이고 표 값과 같다`, () => {
      const got = (['light', 'dark'] as const).map((m) => ratio(pair.fg(m), pair.bg(m)));
      for (const r of got) expect(r).toBeGreaterThanOrEqual(pair.min);
      expect(got).toEqual(pair.measured);
    });
  }

  // 2026-12-08 사용자 결정: 손잡이 무늬를 옅은 회색(--erd-ui-minimap-grip)으로. 비텍스트 기준 3:1을 바탕·마우스 올림 바탕 둘 다 지킨다
  it('손잡이 무늬 --erd-ui-minimap-grip / --erd-bg·--erd-active: 3:1 이상이고 --erd-text보다 옅다', () => {
    const grip = (m: Mode) => hex(UI_TOKENS[m]['ui-minimap-grip']);
    const got = (['light', 'dark'] as const).map((m) => [
      ratio(grip(m), ui('bg')(m)),
      ratio(grip(m), ui('active')(m)),
    ]);
    for (const r of got.flat()) expect(r).toBeGreaterThanOrEqual(3);
    expect(got).toEqual([
      [3.71, 3.11],
      [3.91, 3.15],
    ]);
    for (const m of ['light', 'dark'] as const) {
      expect(ratio(grip(m), ui('bg')(m))).toBeLessThan(ratio(ui('text')(m), ui('bg')(m)));
    }
  });
});

// SPEC-VIEW-001 M5 REQ-VIEW-024: 포커스·놓기 대상·렌즈 표시와 그 이웃 색 18쌍(design.md §7.2 대비 표). 기준은 모두 비텍스트 3:1
describe('AC-VIEW-024 포커스·놓기 대상·렌즈 대비 (design.md §7.2)', () => {
  const t = (key: keyof ThemeTokens) => (m: Mode) => THEMES[m][key];
  const ui = (key: keyof (typeof UI_TOKENS)['light']) => (m: Mode) => hex(UI_TOKENS[m][key]);
  /** 기본 그룹 바탕: canvasBg 90% + rowKeyDivider 10% */
  const groupBg = (m: Mode) => mix(THEMES[m].canvasBg, THEMES[m].rowKeyDivider, 0.1);
  /** 놓기 채움: 바탕 86% + dropTarget 14% */
  const dropFill = (base: keyof ThemeTokens) => (m: Mode) =>
    mix(THEMES[m][base], THEMES[m].dropTarget, 0.14);
  const rows: [string, string, (m: Mode) => Rgb, (m: Mode) => Rgb, [number, number]][] = [
    ['테이블 바깥 고리 focus', 'canvasBg', t('focus'), t('canvasBg'), [5.62, 7.85]],
    ['테이블 바깥 고리 focus', '그룹 바탕', t('focus'), groupBg, [5.09, 7.13]],
    ['행 고리 focus', 'tableBody', t('focus'), t('tableBody'), [6.09, 7.08]],
    ['행 고리 focus', 'rowSelected', t('focus'), t('rowSelected'), [5.32, 4.72]],
    ['행 고리 focus', 'pkAreaFill', t('focus'), t('pkAreaFill'), [5.57, 6.22]],
    ['캔버스 칸 고리 focus', 'rowCursor', t('focus'), t('rowCursor'), [5.74, 5.77]],
    ['캔버스 칸 고리 focus', 'rowSelected', t('focus'), t('rowSelected'), [5.32, 4.72]],
    ['캔버스 칸 고리 focus', 'pkAreaFill', t('focus'), t('pkAreaFill'), [5.57, 6.22]],
    ['관계 빈 네모 focus', 'canvasBg', t('focus'), t('canvasBg'), [5.62, 7.85]],
    ['관계 빈 네모 focus', '그룹 바탕', t('focus'), groupBg, [5.09, 7.13]],
    ['관계 빈 네모 focus', 'tableBody', t('focus'), t('tableBody'), [6.09, 7.08]],
    ['DOM 칸 고리 --erd-ui-cell-ring', '--erd-bg', ui('ui-cell-ring'), ui('bg'), [6.09, 7.42]],
    [
      'DOM 칸 고리 --erd-ui-cell-ring',
      '--erd-ui-row-cursor',
      ui('ui-cell-ring'),
      ui('ui-row-cursor'),
      [5.74, 5.77],
    ],
    ['놓기 막대 dropTarget', 'tableBody', t('dropTarget'), t('tableBody'), [5.02, 8.99]],
    [
      '놓기 막대 dropTarget',
      '놓기 채움(본문)',
      t('dropTarget'),
      dropFill('tableBody'),
      [4.15, 6.63],
    ],
    [
      '놓기 막대 dropTarget',
      '놓기 채움(pkAreaFill)',
      t('dropTarget'),
      dropFill('pkAreaFill'),
      [3.82, 5.82],
    ],
    [
      '놓기 막대 dropTarget',
      '놓기 채움(rowSelected)',
      t('dropTarget'),
      dropFill('rowSelected'),
      [3.65, 4.62],
    ],
    [
      '렌즈 테두리 --erd-ui-minimap-lens',
      'canvasBg',
      ui('ui-minimap-lens'),
      t('canvasBg'),
      // 2026-12-08 사용자 결정: 렌즈를 파란색(포커스 색과 다른 값)으로
      [4.19, 6.2],
    ],
  ];
  it('표는 18쌍이다', () => expect(rows).toHaveLength(18));
  for (const [token, against, fg, bg, measured] of rows) {
    it(`AC-VIEW-024 ${token} / ${against}: 기준 3:1 이상이고 표 값과 같다`, () => {
      const got = (['light', 'dark'] as const).map((m) => ratio(fg(m), bg(m)));
      for (const r of got) expect(r).toBeGreaterThanOrEqual(3);
      expect(got).toEqual(measured);
    });
  }

  // SPEC-EDIT-001 M2 REQ-EDIT-025(M2 몫): 그룹 놓기 강조와 그 위 제목 글자 쌍(SPEC-EDIT-001 design.md §4.2). 포커스 고리 두 쌍은 M4 몫이다.
  // 섞은 색은 반올림하지 않은 실수 채널(render-data/index.ts refreshGroup과 같은 섞기). 제목 글자색은 glyph-atlas/instances.ts
  // TITLE_DARK·TITLE_LIGHT이고 바탕 밝기 > 140이면 어두운 글자다
  describe('AC-EDIT-025 그룹 표시 대비 (design.md §4.2 일곱 쌍: 놓기 강조 M2, 제목 상자 M3, 포커스 고리 M4)', () => {
    const TITLE_DARK: Rgb = [0.12, 0.15, 0.18];
    const TITLE_LIGHT: Rgb = [0.95, 0.96, 0.98];
    const groupDrop = (m: Mode) => mix(groupBg(m), THEMES[m].dropTarget, 0.14);
    const title = (bg: (m: Mode) => Rgb) => (m: Mode) => {
      const c = bg(m);
      const light = (c[0] * 299 + c[1] * 587 + c[2] * 114) / 1000;
      return light * 255 > 140 ? TITLE_DARK : TITLE_LIGHT;
    };
    const pairs: [string, string, (m: Mode) => Rgb, (m: Mode) => Rgb, [number, number]][] = [
      // M4: 그룹 포커스 고리(REQ-EDIT-010)
      ['그룹 포커스 고리 focus', 'canvasBg', t('focus'), t('canvasBg'), [5.62, 7.85]],
      ['그룹 포커스 고리 focus', '기본 그룹 바탕', t('focus'), groupBg, [5.09, 7.13]],
      ['놓기 테두리 dropTarget', 'canvasBg', t('dropTarget'), t('canvasBg'), [4.63, 9.95]],
      ['놓기 테두리 dropTarget', '기본 그룹 바탕', t('dropTarget'), groupBg, [4.19, 9.05]],
      ['놓기 테두리 dropTarget', '놓기 채움', t('dropTarget'), groupDrop, [3.51, 6.67]],
      ['제목 글자 TITLE_*', '기본 그룹 바탕', title(groupBg), groupBg, [12.73, 14.42]],
      // 글자색은 상자의 원래 바탕으로 고른다(놓기 채움은 셰이더가 섞는다)
      ['제목 글자 TITLE_*', '놓기 채움', title(groupBg), groupDrop, [10.69, 10.63]],
    ];
    for (const [token, against, fg, bg, measured] of pairs) {
      it(`AC-EDIT-025 ${token} / ${against}: 3:1 이상이고 표 값과 ±0.01`, () => {
        const got = (['light', 'dark'] as const).map((m) => ratio(fg(m), bg(m)));
        for (const [i, r] of got.entries()) {
          expect(r).toBeGreaterThanOrEqual(3);
          expect(Math.abs(r - (measured[i] as number))).toBeLessThanOrEqual(0.01);
        }
      });
    }
  });

  it('AC-VIEW-024 칸 고리 DOM 토큰은 focus 값이고, dropTarget·렌즈는 focus와 다르다(design.md §7.3)', () => {
    for (const m of ['light', 'dark'] as const) {
      expect(UI_TOKENS[m]['ui-cell-ring']).toBe(UI_TOKENS[m].focus);
      expect(THEMES[m].dropTarget).not.toEqual(THEMES[m].focus);
      expect(hex(UI_TOKENS[m]['ui-minimap-lens'])).not.toEqual(THEMES[m].focus);
    }
    expect(THEMES.light.dropTarget).toEqual(hex('#15803D'));
    expect(THEMES.dark.dropTarget).toEqual(hex('#4ADE80'));
  });
});
