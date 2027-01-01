import { describe, expect, it } from 'vitest';
import { cellRect } from '../../src/interaction/focus.js';
import { COLUMN_STYLE_COLORS } from '../../src/model/column-style.js';
import type { Column, ColumnStyle, Schema } from '../../src/model/types.js';
import type { Rgb } from '../../src/render/colors.js';
import { parseHexColor } from '../../src/render/colors.js';
import { buildSymbolAtlas } from '../../src/render/edges/symbol-atlas.js';
import { layoutSymbols } from '../../src/render/edges/symbol-layout.js';
import type { GlyphRasterizer } from '../../src/render/glyph-atlas/budget.js';
import { createFontFlow } from '../../src/render/glyph-atlas/fonts.js';
import {
  createGlyphLayer,
  createGlyphSystem,
  type GlyphFrame,
} from '../../src/render/glyph-atlas/instances.js';
import { lodBand, lodPlan } from '../../src/render/lod.js';
import {
  DARK_PALETTE,
  LIGHT_PALETTE,
  paletteNumber,
  paletteOf,
  styledColor,
} from '../../src/render/palette.js';
import { GLYPH_ROLE, GLYPH_STRIDE, type GlyphRole } from '../../src/render/render-data/glyphs.js';
import { createRenderData, HEADER_HEIGHT, ROW_HEIGHT } from '../../src/render/render-data/index.js';
import { ROW_KIND_FILL_SHIFT } from '../../src/render/render-data/rows.js';
import { createSpatialIndex, viewRectOf } from '../../src/render/spatial-index/index.js';
import { cellLimits } from '../../src/render/table-size.js';
import {
  contrastRatio,
  DARK_THEME,
  LIGHT_THEME,
  resolveTheme,
  rowText,
  type ThemeOverrides,
  type ThemeTokens,
} from '../../src/render/theme.js';
import { columnOf, s0, s0Styled } from '../support/style-schema.js';

// SPEC-STYLE-001 M2 엔진 그리기 (AC-STY-006~010, design.md §5·§6). 글자색·플래그·선은 글리프 인스턴스 값으로,
// 바탕은 행 종류 비트와 팔레트 값으로 읽는다(프레임 픽셀은 e2e/column-style.spec.ts).

const hex = (value: string): Rgb => parseHexColor(value) as Rgb;

/** 채널마다 ±1/255 */
const expectColor = (actual: readonly number[] | null, want: Rgb): void => {
  expect(actual).not.toBeNull();
  (want as readonly number[]).forEach((channel, c) => {
    expect(Math.abs(((actual as number[])[c] as number) - channel)).toBeLessThanOrEqual(1 / 255);
  });
};

const FONT_PX = 32;
const RADIUS = 8;
const ADVANCE = 10;

function setup(schema: Schema = s0Styled(), theme: ThemeTokens = LIGHT_THEME) {
  const rasterizer: GlyphRasterizer = {
    fontPx: FONT_PX,
    radius: RADIUS,
    rasterize: () => ({
      data: new Uint8Array(20 * 30).fill(255, 200, 400),
      width: 20,
      height: 30,
      advance: ADVANCE,
    }),
  };
  const fonts = createFontFlow({
    webFont: null,
    fallbackFont: 'fake',
    now: () => 0,
    load: () => Promise.resolve(false),
  });
  const system = createGlyphSystem({ rasterizer, fonts, now: () => 0, atlas: { padding: 0 } });
  const data = createRenderData(schema, { theme });
  const index = createSpatialIndex(data);
  const layer = createGlyphLayer(data, system);
  const frame = (zoom = 1): GlyphFrame => {
    const view = viewRectOf({ x: -10, y: -10, zoom }, 1280, 800);
    return {
      plan: lodPlan(lodBand(zoom)),
      zoom,
      viewKey: `-10,-10,${zoom}`,
      view,
      visible: index.visibleTables(view),
    };
  };
  const draw = (zoom = 1) => {
    for (let k = 0; k < 8 && layer.update(frame(zoom)); k++);
  };
  /** 테이블의 행(표시 순서)에 든 글리프 번호(빈 자리 제외) */
  const rowGlyphs = (tableId: string, row: number): number[] => {
    const g = data.glyphs;
    const box = data.tables.rect(data.tables.indexOf(tableId));
    const top = box.y + HEADER_HEIGHT + row * ROW_HEIGHT;
    const a = g.field.array;
    const out: number[] = [];
    for (let k = 0; k < g.count; k++) {
      if (g.blankAt(k)) continue;
      const at = k * GLYPH_STRIDE;
      const x = a[at] as number;
      // 선은 글자 줄 아래쪽에 있어도 그 행 안이다: 세로 가운데로 행을 정한다
      const y = (a[at + 1] as number) + (a[at + 3] as number) / 2;
      if (y < top || y >= top + ROW_HEIGHT || x < box.x || x >= box.x + box.w) continue;
      out.push(k);
    }
    return out;
  };
  const value = (k: number, c: number): number =>
    data.glyphs.field.array[k * GLYPH_STRIDE + c] as number;
  /** 행의 역할별 첫 글리프 색 */
  const colorOf = (tableId: string, row: number, role: GlyphRole): number[] | null => {
    for (const k of rowGlyphs(tableId, row)) {
      if (data.glyphs.roleAt(k) !== role || data.glyphs.charAt(k) === '·') continue;
      return [value(k, 8), value(k, 9), value(k, 10)];
    }
    return null;
  };
  const placeholderColorAt = (tableId: string, row: number): number[] | null => {
    for (const k of rowGlyphs(tableId, row)) {
      if (data.glyphs.charAt(k) === '·') return [value(k, 8), value(k, 9), value(k, 10)];
    }
    return null;
  };
  /** 행 종류(표시 순서) */
  const kindOf = (tableId: string, row: number): number => {
    const range = data.rows.rangeOf(data.tables.indexOf(tableId));
    return data.rows.kind.array[(range?.start ?? 0) + row] as number;
  };
  const mark = (selected: string[], cursor: string | null, placeholders: string[] = []) =>
    data.setRowMarks(new Set(selected), cursor, new Set(placeholders), true);
  /** 키 아이콘 색(기호 인스턴스, 가까운 단계) */
  const iconColor = (columnId: string): readonly number[] | null => {
    const tables = Array.from({ length: data.tables.count }, (_, i) => i);
    layoutSymbols(
      data,
      buildSymbolAtlas(),
      lodPlan('near'),
      data.view.notation,
      [],
      tables,
      `k${Math.random()}`,
    );
    return data.symbols.instances().find((s) => s.owner === columnId)?.color ?? null;
  };
  return { data, draw, rowGlyphs, value, colorOf, placeholderColorAt, kindOf, mark, iconColor };
}

/** 컬럼 하나의 꾸밈을 바꾼 스키마 */
const withStyle = (
  schema: Schema,
  tableId: string,
  columnId: string,
  style: ColumnStyle | undefined,
  extra: Partial<Column> = {},
): Schema => {
  const column = columnOf(schema, tableId, columnId);
  if (style === undefined) delete column.style;
  else column.style = style;
  Object.assign(column, extra);
  return schema;
};

// ── CIELAB 색차(시험 도우미, design.md §5.2 계산식). 엔진에는 넣지 않는다 ──
const linear = (c: number): number => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const lab = (rgb: Rgb): [number, number, number] => {
  const [r, g, b] = rgb.map(linear) as [number, number, number];
  const x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047;
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
  const f = (t: number): number =>
    t > (6 / 29) ** 3 ? Math.cbrt(t) : t / (3 * (6 / 29) ** 2) + 4 / 29;
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
};
const deltaE = (p: Rgb, q: Rgb): number => {
  const a = lab(p);
  const b = lab(q);
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
};

// design.md §5.2 값 표
const TABLE_5_2: Record<string, [string, string, string, string]> = {
  red: ['#B91C1C', '#FEDDDD', '#FCA5A5', '#402127'],
  yellow: ['#854D0E', '#FFFBDD', '#FDE047', '#3B3023'],
  green: ['#166534', '#DCFBE7', '#86EFAC', '#1B3A2F'],
  teal: ['#115E59', '#D2FBF3', '#5EEAD4', '#174344'],
  blue: ['#1D4ED8', '#D7E8FE', '#93C5FD', '#1D2B4D'],
  purple: ['#7E22CE', '#F2E6FF', '#D8B4FE', '#2C2344'],
  pink: ['#BE185D', '#FDE1F1', '#F9A8D4', '#3E2135'],
  gray: ['#4B5563', '#DDE0E4', '#CBD5E1', '#394353'],
};

describe('AC-STY-009 팔레트와 테마', () => {
  it('(1) 이름 여덟 × 테마 둘의 값이 design.md §5.2 표와 같고 번호는 차례 + 1(모르는 이름 0)', () => {
    COLUMN_STYLE_COLORS.forEach((name, k) => {
      const [lt, lf, dt, df] = TABLE_5_2[name] as [string, string, string, string];
      expectColor(LIGHT_PALETTE.text[k] as Rgb, hex(lt));
      expectColor(LIGHT_PALETTE.fill[k] as Rgb, hex(lf));
      expectColor(DARK_PALETTE.text[k] as Rgb, hex(dt));
      expectColor(DARK_PALETTE.fill[k] as Rgb, hex(df));
      expect(paletteNumber(name)).toBe(k + 1);
    });
    expect(paletteNumber('orange')).toBe(0);
    expect(paletteNumber(undefined)).toBe(0);
    expect(paletteOf(LIGHT_THEME)).toBe(LIGHT_PALETTE);
    expect(paletteOf(DARK_THEME)).toBe(DARK_PALETTE);
    expect(paletteOf(resolveTheme('dark', { tableBody: '#000000' }))).toBe(DARK_PALETTE);
    expect(paletteOf(resolveTheme('light'))).toBe(LIGHT_PALETTE);
  });

  const minOf = (pairs: [Rgb, Rgb][]): number =>
    Math.min(...pairs.map(([p, q]) => contrastRatio(p, q)));

  for (const [name, theme, palette, want] of [
    ['밝음', LIGHT_THEME, LIGHT_PALETTE, ['5.27', '4.56', '4.51', '3.74']],
    ['어두움', DARK_THEME, DARK_PALETTE, ['5.50', '5.26', '4.84', '4.44']],
  ] as const) {
    it(`(2) ${name}: §5.3 대비 판정 (a)~(d)와 최솟값`, () => {
      const t = theme as ThemeTokens;
      const p = palette as typeof LIGHT_PALETTE;
      const marks = [t.tableBody, t.pkAreaFill, t.rowSelected, t.rowCursor];
      const a = p.text.flatMap((c) => marks.map((m): [Rgb, Rgb] => [c as Rgb, m]));
      const b = p.text.flatMap((c) => p.fill.map((f): [Rgb, Rgb] => [c as Rgb, f as Rgb]));
      const cPairs = p.fill.flatMap((f): [Rgb, Rgb][] => {
        const r = rowText(t, f as Rgb);
        return [t.textLogical, t.textPhysical, r.nn, r.uq].map((c): [Rgb, Rgb] => [c, f as Rgb]);
      });
      const d = p.fill.flatMap((f): [Rgb, Rgb][] => [
        [t.keyPk, f as Rgb],
        [t.keyFk, f as Rgb],
      ]);
      const mins = [minOf(a), minOf(b), minOf(cPairs), minOf(d)];
      expect(mins.map((m) => m.toFixed(2))).toEqual([...want]);
      expect(mins[0]).toBeGreaterThanOrEqual(4.5);
      expect(mins[1]).toBeGreaterThanOrEqual(4.5);
      expect(mins[2]).toBeGreaterThanOrEqual(4.5);
      expect(mins[3]).toBeGreaterThanOrEqual(3);
      // (e) 대체 판정 함수: 글자로 (a)·(b), 표시로 팔레트 글자 × 팔레트 바탕 — 대체 없음
      for (const [c, bg] of [...a, ...b]) expect(styledColor(c, bg, t.textLogical, false)).toBe(c);
      for (const [c, bg] of b) expect(styledColor(c, bg, t.keyPk, true)).toBe(c);
    });
  }

  it('(e) 대체 판정: 글자 4.5:1·표시 3:1 미만이면 기본색', () => {
    const blue = hex('#1D4ED8');
    expect(styledColor(blue, blue, LIGHT_THEME.textLogical, false)).toBe(LIGHT_THEME.textLogical);
    // 대비 약 3.5: 글자는 대체, 표시는 그대로
    const mid = hex('#808080');
    const white = hex('#FFFFFF');
    expect(contrastRatio(mid, white)).toBeGreaterThan(3);
    expect(contrastRatio(mid, white)).toBeLessThan(4.5);
    expect(styledColor(mid, white, LIGHT_THEME.textPhysical, false)).toBe(LIGHT_THEME.textPhysical);
    expect(styledColor(mid, white, LIGHT_THEME.keyPk, true)).toBe(mid);
  });

  it('(f) 보임: 바탕 여덟 × 같은 테마 tableBody 색차(ΔE CIE76)', () => {
    const light = ['15.2', '15.4', '15.6', '15.3', '15.3', '15.4', '15.2', '11.2'];
    const dark = ['19.0', '18.2', '18.8', '18.1', '18.3', '19.2', '18.5', '15.0'];
    const got = (p: typeof LIGHT_PALETTE, body: Rgb) =>
      p.fill.map((f) => deltaE(f as Rgb, body).toFixed(1));
    expect(got(LIGHT_PALETTE, LIGHT_THEME.tableBody)).toEqual(light);
    expect(got(DARK_PALETTE, DARK_THEME.tableBody)).toEqual(dark);
    for (const [p, body, grayMin] of [
      [LIGHT_PALETTE, LIGHT_THEME.tableBody, 11],
      [DARK_PALETTE, DARK_THEME.tableBody, 15],
    ] as const) {
      p.fill.forEach((f, k) =>
        expect(deltaE(f as Rgb, body)).toBeGreaterThanOrEqual(k === 7 ? grayMin : 15),
      );
    }
  });

  it('(g) 꾸밈 바탕 줄 기본색 규칙: 타입 늘 textPhysical, NN·UQ는 §5.3 * 칸만', () => {
    const starred = {
      light: { nn: ['red', 'blue', 'purple', 'pink', 'gray'], uq: ['red', 'gray'] },
      dark: { nn: ['teal', 'gray'], uq: ['teal', 'gray'] },
    };
    for (const [key, theme, palette] of [
      ['light', LIGHT_THEME, LIGHT_PALETTE],
      ['dark', DARK_THEME, DARK_PALETTE],
    ] as const) {
      const t = theme as ThemeTokens;
      COLUMN_STYLE_COLORS.forEach((name, k) => {
        const r = rowText(t, palette.fill[k] as Rgb);
        expect(r.type).toBe(t.textPhysical);
        expect(r.nn).toBe(starred[key].nn.includes(name) ? t.textPhysical : t.markNn);
        expect(r.uq).toBe(starred[key].uq.includes(name) ? t.textPhysical : t.markUq);
      });
    }
    expectColor(LIGHT_THEME.textPhysical, hex('#4A5868'));
    expectColor(DARK_THEME.textPhysical, hex('#A9B6C3'));
  });

  it('(3) setTheme(dark) 뒤 orders.memo 줄 바탕 번호는 그대로, 글자색 #93C5FD, 모델 그대로', () => {
    const schema = s0Styled();
    const before = JSON.stringify(schema);
    const s = setup(schema);
    s.draw();
    s.data.setTheme(resolveTheme('dark'));
    s.draw();
    expect((s.kindOf('orders', 1) >> ROW_KIND_FILL_SHIFT) & 15).toBe(2);
    expectColor(paletteOf(s.data.theme).fill[1] as Rgb, hex('#3B3023'));
    for (const role of ['name', 'type', 'comment'] as const) {
      expectColor(s.colorOf('orders', 1, role), hex('#93C5FD'));
    }
    expect(JSON.stringify(schema)).toBe(before);
  });

  it('(4) themeTokens의 팔레트 이름 키는 무시된다(팔레트는 덮어쓸 수 없음)', () => {
    const overrides = { paletteRed: '#000000', red: '#000000' } as unknown as ThemeOverrides;
    const theme = resolveTheme('light', overrides);
    expect(theme).toEqual(resolveTheme('light'));
    expect(paletteOf(theme)).toBe(LIGHT_PALETTE);
    const s = setup(s0Styled(), theme);
    s.draw();
    expectColor(s.colorOf('orders', 1, 'name'), hex('#1D4ED8'));
    expectColor(paletteOf(s.data.theme).fill[1] as Rgb, hex('#FFFBDD'));
    expectColor(paletteOf(s.data.theme).fill[0] as Rgb, hex('#FEDDDD'));
  });
});

describe('AC-STY-006 글자 꾸밈 그리기', () => {
  it('글리프 역할 목록에 decoration이 있다', () => {
    expect(GLYPH_ROLE).toContain('decoration');
  });

  it('(1) orders.memo 줄의 글자 인스턴스 모두 굵게·기울임 비트, 다른 줄은 꺼짐(쪽 번호는 그대로)', () => {
    const s = setup();
    s.draw();
    const memo = s.rowGlyphs('orders', 1).filter((k) => s.data.glyphs.roleAt(k) !== 'decoration');
    expect(memo.length).toBeGreaterThan(0);
    for (const k of memo) {
      const v = s.value(k, 11);
      expect(Number.isInteger(v)).toBe(true);
      expect(v % 4).toBe(0);
      expect(Math.floor(v / 4)).toBe(3);
    }
    for (const [table, row] of [
      ['orders', 0],
      ['orders', 2],
      ['member', 0],
      ['member', 1],
    ] as const) {
      const ks = s.rowGlyphs(table, row);
      expect(ks.length).toBeGreaterThan(0);
      for (const k of ks) {
        expect(s.data.glyphs.roleAt(k)).not.toBe('decoration');
        expect(s.value(k, 11)).toBeLessThan(4);
      }
    }
  });

  it('(2) 글자 줄마다 밑줄·취소선 하나씩, x 범위 = 글자 줄 시작~펜 끝, 자리표시에는 선 없음', () => {
    const s = setup();
    // 자리표시가 보이게(빈 NN 칸 "·") 테이블 orders에 자리표시를 켠다
    s.mark([], null, ['orders']);
    s.draw();
    const ks = s.rowGlyphs('orders', 1);
    const lines = ks.filter((k) => s.data.glyphs.roleAt(k) === 'decoration');
    const runs = new Map<GlyphRole, { left: number; right: number; size: number }>();
    for (const k of ks) {
      const role = s.data.glyphs.roleAt(k);
      if (role === 'decoration' || s.data.glyphs.charAt(k) === '·') continue;
      const size = s.data.glyphs.sizeAt(k);
      const scale = size / FONT_PX;
      const pen = s.value(k, 0) + RADIUS * scale;
      const run = runs.get(role);
      if (run) run.right = pen + ADVANCE * scale;
      else runs.set(role, { left: pen, right: pen + ADVANCE * scale, size });
    }
    // memo 줄: 이름·타입·설명 세 글자 줄(NN 칸은 자리표시만, 기본값 없음)
    expect([...runs.keys()].sort()).toEqual(['comment', 'name', 'type']);
    expect(lines).toHaveLength(runs.size * 2);
    const box = s.data.tables.rect(s.data.tables.indexOf('orders'));
    const cy = box.y + HEADER_HEIGHT + ROW_HEIGHT * 1.5;
    for (const run of runs.values()) {
      const mine = lines.filter((k) => Math.abs(s.value(k, 0) - run.left) < 1e-3);
      expect(mine).toHaveLength(2);
      const ys = mine.map((k) => s.value(k, 1) + s.value(k, 3) / 2).sort((p, q) => p - q);
      expect(ys[0]).toBeCloseTo(cy + 0.05 * run.size, 3);
      expect(ys[1]).toBeCloseTo(cy + 0.42 * run.size, 3);
      for (const k of mine) {
        expect(s.value(k, 0) + s.value(k, 2)).toBeCloseTo(run.right, 3);
        expect(s.value(k, 3)).toBeCloseTo(0.07 * run.size, 4);
        // 선 플래그(4) 하나, 쪽 0
        expect(s.value(k, 11)).toBe(16);
        expect(s.data.glyphs.sizeAt(k)).toBe(run.size);
      }
    }
    // 자리표시 "·" 자리에는 선이 없다(x가 다른 글자 줄 시작과 다름)
    const dots = ks.filter((k) => s.data.glyphs.charAt(k) === '·');
    expect(dots.length).toBeGreaterThan(0);
    for (const k of dots) expect(s.value(k, 11)).toBe(0);
  });

  it('기울임 마지막 글자 넘침은 다음 칸 시작 안이다(기울기 0.2 × 사각형 높이의 절반)', () => {
    const s = setup();
    s.draw();
    const i = s.data.tables.indexOf('orders');
    const layout = s.data.layoutAt(i);
    if (!layout) throw new Error('no layout');
    const box = s.data.tables.rect(i);
    const limits = cellLimits(layout);
    const bound: Partial<Record<GlyphRole, number>> = {
      name: box.x + limits.primary,
      type: box.x + limits.type,
      comment: box.x + limits.comment,
    };
    for (const k of s.rowGlyphs('orders', 1)) {
      const role = s.data.glyphs.roleAt(k);
      const limit = bound[role];
      if (limit === undefined) continue;
      const scale = s.data.glyphs.sizeAt(k) / FONT_PX;
      const ink = s.value(k, 0) + s.value(k, 2) - RADIUS * scale;
      const next = layout.cells.find((c) => c.start + box.x >= limit - 1e-6);
      const room = next ? box.x + next.start : box.x + box.w;
      expect(ink + 0.1 * s.value(k, 3)).toBeLessThanOrEqual(room);
    }
  });

  it('(3) 꾸밈 있는 스키마와 없는 스키마의 테이블 크기·칸 사각형·도킹 점이 같다', () => {
    const plain = setup(s0());
    const styled = setup(s0Styled());
    plain.draw();
    styled.draw();
    for (const id of ['member', 'orders']) {
      const p = plain.data.tables.indexOf(id);
      const q = styled.data.tables.indexOf(id);
      expect(styled.data.tables.rect(q)).toEqual(plain.data.tables.rect(p));
    }
    for (const field of ['name', 'type', 'nn', 'comment'] as const) {
      expect(cellRect(styled.data, 1, 'orders', 'orders.memo', field, false)).toEqual(
        cellRect(plain.data, 1, 'orders', 'orders.memo', field, false),
      );
    }
    const ends = (d: typeof plain.data) => d.edgeEnds(d.edges.slotOf('r1'));
    expect(ends(styled.data)).toEqual(ends(plain.data));
  });
});

describe('AC-STY-007 글자색과 대비 대체', () => {
  const BLUE = hex('#1D4ED8');

  it('(1) orders.memo 줄의 이름·타입·설명 글리프는 밝음 blue #1D4ED8', () => {
    const s = setup();
    s.draw();
    for (const role of ['name', 'type', 'comment'] as const) {
      expectColor(s.colorOf('orders', 1, role), BLUE);
    }
  });

  it('(2) 몸통을 #1D4ED8로 덮어쓰고 fill을 지우면(대비 1.0) 칸 종류별 기본색', () => {
    const schema = withStyle(s0Styled(), 'orders', 'orders.memo', {
      bold: true,
      italic: true,
      underline: true,
      strike: true,
      color: 'blue',
    });
    const s = setup(schema, resolveTheme('light', { tableBody: '#1D4ED8' }));
    s.draw();
    expectColor(s.colorOf('orders', 1, 'name'), hex('#1E2A36'));
    expectColor(s.colorOf('orders', 1, 'type'), hex('#667380'));
    expectColor(s.colorOf('orders', 1, 'comment'), hex('#4A5868'));
  });

  it('(3) orders.memo를 고르면(고른 줄) 글자는 #1D4ED8 그대로(대체 없음)', () => {
    const s = setup();
    s.draw();
    s.mark(['orders#orders.memo'], null);
    s.draw();
    for (const role of ['name', 'type', 'comment'] as const) {
      expectColor(s.colorOf('orders', 1, role), BLUE);
    }
  });

  it('(4) 꾸밈 없는 orders.order_id를 고르면 타입 글자는 textPhysical(SPEC-UI-003 그대로)', () => {
    const s = setup();
    s.draw();
    s.mark(['orders#orders.order_id'], null);
    s.draw();
    expectColor(s.colorOf('orders', 0, 'type'), hex('#4A5868'));
  });

  it('(5) orders.member_id(NOT NULL·FK)에 unique·blue: NN·UQ 글리프와 FK 사슬 아이콘 모두 #1D4ED8', () => {
    const schema = withStyle(
      s0Styled(),
      'orders',
      'orders.member_id',
      { color: 'blue' },
      {
        unique: true,
      },
    );
    const s = setup(schema);
    s.draw();
    expectColor(s.colorOf('orders', 2, 'nn'), BLUE);
    expectColor(s.colorOf('orders', 2, 'uq'), BLUE);
    expectColor(s.iconColor('orders.member_id'), BLUE);
    expect(contrastRatio(BLUE, LIGHT_THEME.tableBody)).toBeGreaterThanOrEqual(3);
  });
});

describe('AC-STY-008 줄 바탕과 우선순위', () => {
  it('(1) orders.memo 줄 행 종류 비트 10~13 = 2(yellow), member.email = 1(red), 꾸밈 없는 줄 0', () => {
    const s = setup();
    s.draw();
    expect(ROW_KIND_FILL_SHIFT).toBe(10);
    const fill = (t: string, r: number) => (s.kindOf(t, r) >> ROW_KIND_FILL_SHIFT) & 15;
    expect(fill('orders', 1)).toBe(2);
    expect(fill('member', 1)).toBe(1);
    expect(fill('orders', 0)).toBe(0);
    expect(fill('orders', 2)).toBe(0);
    expect(fill('member', 0)).toBe(0);
  });

  it('모르는 fill 이름은 번호 0(바탕 없음)이고 꾸밈 없는 행 종류는 M1과 같다', () => {
    const plain = setup(s0());
    const odd = setup(withStyle(s0(), 'orders', 'orders.memo', { fill: 'orange', bold: true }));
    plain.draw();
    odd.draw();
    for (const [t, n] of [
      ['orders', 3],
      ['member', 2],
    ] as const) {
      for (let r = 0; r < n; r++) expect(odd.kindOf(t, r)).toBe(plain.kindOf(t, r));
    }
  });

  it('(6) 자리표시 "·" 색은 꾸밈 바탕 #FFFBDD와 textType을 0.45로 섞은 값', () => {
    const s = setup();
    s.mark([], null, ['orders']);
    s.draw();
    const bg = hex('#FFFBDD');
    const want = bg.map((v, k) => v + ((hex('#667380')[k] as number) - v) * 0.45) as unknown as Rgb;
    expectColor(s.placeholderColorAt('orders', 1), want);
    expectColor(want, hex('#BABEB3'));
  });

  it('(8) member.email(red 바탕, 글자색 없음) 밝음·어두움 글자색과 PK 열쇠 아이콘', () => {
    const schema = withStyle(s0Styled(), 'member', 'member.member_id', { fill: 'red' });
    const s = setup(schema);
    s.draw();
    expectColor(s.colorOf('member', 1, 'name'), hex('#1E2A36'));
    expectColor(s.colorOf('member', 1, 'type'), hex('#4A5868'));
    expectColor(s.colorOf('member', 1, 'nn'), hex('#4A5868'));
    expectColor(s.colorOf('member', 1, 'comment'), hex('#4A5868'));
    expectColor(s.iconColor('member.member_id'), hex('#946800'));
    s.data.setTheme(resolveTheme('dark'));
    s.draw();
    expectColor(s.colorOf('member', 1, 'name'), hex('#E3E9EF'));
    expectColor(s.colorOf('member', 1, 'type'), hex('#A9B6C3'));
    expectColor(s.colorOf('member', 1, 'nn'), hex('#E0925C'));
    expectColor(s.colorOf('member', 1, 'comment'), hex('#A9B6C3'));
    expectColor(s.iconColor('member.member_id'), hex('#E3B54A'));
  });

  it('(9) 꾸밈 바탕이 없는 줄은 바뀌지 않는다: 보통 줄 타입 textType, 고른 줄 타입 textPhysical', () => {
    const s = setup();
    s.draw();
    expectColor(s.colorOf('orders', 0, 'type'), hex('#667380'));
    s.mark(['member#member.email'], null);
    s.draw();
    expectColor(s.colorOf('member', 1, 'type'), hex('#4A5868'));
  });
});

describe('AC-STY-010 꾸밈 없는 그림 불변(인스턴스 값)', () => {
  it('꾸밈 없는 스키마의 글리프 인스턴스는 쪽 번호만 싣고 선 인스턴스가 없다', () => {
    const s = setup(s0());
    s.mark([], null, ['orders']);
    s.draw();
    expect(GLYPH_STRIDE).toBe(13);
    for (let k = 0; k < s.data.glyphs.count; k++) {
      expect(s.data.glyphs.roleAt(k)).not.toBe('decoration');
      expect(s.value(k, 11)).toBeLessThan(4);
    }
  });

  it('중간 단계(0.45)에서는 글자·선 인스턴스가 행에 없다(꾸밈을 그리지 않음)', () => {
    const s = setup();
    s.draw(0.45);
    for (let k = 0; k < s.data.glyphs.count; k++) {
      expect(s.data.glyphs.roleAt(k)).toBe('header');
      expect(s.value(k, 11)).toBeLessThan(4);
    }
  });
});
