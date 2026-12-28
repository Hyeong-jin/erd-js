import { describe, expect, it } from 'vitest';
import type { Rgb } from '../../src/render/colors.js';
import { parseHexColor } from '../../src/render/colors.js';
import type { GlyphRasterizer } from '../../src/render/glyph-atlas/budget.js';
import { createFontFlow } from '../../src/render/glyph-atlas/fonts.js';
import {
  createGlyphLayer,
  createGlyphSystem,
  type GlyphFrame,
} from '../../src/render/glyph-atlas/instances.js';
import { lodBand, lodPlan } from '../../src/render/lod.js';
import { GLYPH_STRIDE, type GlyphRole } from '../../src/render/render-data/glyphs.js';
import { createRenderData, HEADER_HEIGHT, ROW_HEIGHT } from '../../src/render/render-data/index.js';
import { ROW_KIND_CURSOR, ROW_KIND_SELECTED } from '../../src/render/render-data/rows.js';
import { createSpatialIndex, viewRectOf } from '../../src/render/spatial-index/index.js';
import {
  contrastRatio,
  DARK_THEME,
  LIGHT_THEME,
  resolveTheme,
  rowTextColors,
  type ThemeName,
  type ThemeOverrides,
  type ThemeTokens,
} from '../../src/render/theme.js';
import type { Column, Schema } from '../../src/model/types.js';

// SPEC-UI-003 AC-TED-007 글자색 (7)~(10), AC-TED-008 자리표시, design.md §4.4·§4.6·§12.1.
// 글자색은 글리프 인스턴스 색을 행·역할별로 읽는다(픽셀은 글자 가장자리가 섞여 쓰지 않는다).

const col = (
  table: string,
  name: string,
  dataType: string,
  extra: Partial<Column> = {},
): Column => ({
  id: `${table}.${name}`,
  physicalName: name,
  dataType,
  nullable: false,
  primaryKey: false,
  ...extra,
});

/** S0에서 T1.email에 unique를 더한 변형(UQ·NN 글자가 모두 보임). 기본값·설명 글자도 보이게 값을 둔다 */
const schema = (): Schema => ({
  version: 1,
  tables: [
    {
      id: 'member',
      physicalName: 'member',
      logicalName: '회원',
      position: { x: 0, y: 0 },
      columns: [
        col('member', 'member_id', 'INT', { primaryKey: true, comment: '번호' }),
        col('member', 'email', 'VARCHAR', { length: 255, comment: '메일', unique: true }),
      ],
    },
    {
      id: 'orders',
      physicalName: 'orders',
      logicalName: '주문',
      position: { x: 400, y: 0 },
      columns: [
        col('orders', 'order_id', 'INT', { primaryKey: true }),
        col('orders', 'memo', 'VARCHAR', { length: 100, nullable: true, comment: '메모' }),
        col('orders', 'member_id', 'INT'),
      ],
    },
  ],
  relationships: [],
  groups: [],
  subjectAreas: [],
});

const EMAIL = 'member#member.email';
const MEMBER_ID = 'member#member.member_id';
const hex = (value: string): Rgb => parseHexColor(value) as Rgb;

function setup(theme: ThemeTokens = LIGHT_THEME) {
  const rasterizer: GlyphRasterizer = {
    fontPx: 32,
    radius: 8,
    rasterize: () => ({
      data: new Uint8Array(20 * 30).fill(255, 200, 400),
      width: 20,
      height: 30,
      advance: 10,
    }),
  };
  const fonts = createFontFlow({
    webFont: null,
    fallbackFont: 'fake',
    now: () => 0,
    load: () => Promise.resolve(false),
  });
  const system = createGlyphSystem({ rasterizer, fonts, now: () => 0, atlas: { padding: 0 } });
  const data = createRenderData(schema(), { theme });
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
  /** 행(표시 순서)의 역할별 첫 글리프 색 */
  const colorOf = (tableId: string, row: number, role: GlyphRole): number[] | null => {
    const g = data.glyphs;
    const box = data.tables.rect(data.tables.indexOf(tableId));
    const top = box.y + HEADER_HEIGHT + row * ROW_HEIGHT;
    const a = g.field.array;
    for (let k = 0; k < g.count; k++) {
      if (g.blankAt(k) || g.roleAt(k) !== role) continue;
      const at = k * GLYPH_STRIDE;
      const y = (a[at + 1] as number) + (a[at + 3] as number) / 2;
      const x = a[at] as number;
      if (y < top || y >= top + ROW_HEIGHT || x < box.x || x >= box.x + box.w) continue;
      return [a[at + 8] as number, a[at + 9] as number, a[at + 10] as number];
    }
    return null;
  };
  /** 자리표시 "·" 글리프의 행 번호 목록(테이블 안, 오름차순) */
  const placeholderRows = (tableId: string): number[] => {
    const g = data.glyphs;
    const box = data.tables.rect(data.tables.indexOf(tableId));
    const a = g.field.array;
    const rows: number[] = [];
    for (let k = 0; k < g.count; k++) {
      if (g.blankAt(k) || g.charAt(k) !== '·') continue;
      const at = k * GLYPH_STRIDE;
      const x = a[at] as number;
      if (x < box.x || x >= box.x + box.w) continue;
      const y = (a[at + 1] as number) + (a[at + 3] as number) / 2;
      rows.push(Math.floor((y - box.y - HEADER_HEIGHT) / ROW_HEIGHT));
    }
    return rows.sort((p, q) => p - q);
  };
  const mark = (selected: string[], cursor: string | null, placeholders: string[] = []) =>
    data.setRowMarks(new Set(selected), cursor, new Set(placeholders), true);
  return { data, draw, colorOf, placeholderRows, mark };
}

/** 채널마다 ±1/255 */
const expectColor = (actual: number[] | null, want: Rgb): void => {
  expect(actual).not.toBeNull();
  (want as readonly number[]).forEach((channel, c) => {
    expect(Math.abs(((actual as number[])[c] as number) - channel)).toBeLessThanOrEqual(1 / 255);
  });
};

const ROLES: readonly GlyphRole[] = ['name', 'type', 'uq', 'nn', 'comment'];
const baseColor = (theme: ThemeTokens, role: GlyphRole): Rgb =>
  role === 'name'
    ? theme.textLogical
    : role === 'type'
      ? theme.textType
      : role === 'uq'
        ? theme.markUq
        : role === 'nn'
          ? theme.markNn
          : theme.textPhysical;

describe('AC-TED-007 글자색', () => {
  const cases: {
    readonly name: ThemeName;
    readonly theme: ThemeTokens;
    readonly cursor: { readonly type: string; readonly nn: string; readonly uq: string };
    readonly selected: { readonly type: string; readonly nn: string; readonly uq: string };
  }[] = [
    {
      name: 'light',
      theme: LIGHT_THEME,
      cursor: { type: '#4A5868', nn: '#A6582A', uq: '#2B6C9E' },
      selected: { type: '#4A5868', nn: '#A6582A', uq: '#2B6C9E' },
    },
    {
      name: 'dark',
      theme: DARK_THEME,
      cursor: { type: '#A9B6C3', nn: '#E0925C', uq: '#6FA8D6' },
      selected: { type: '#A9B6C3', nn: '#A9B6C3', uq: '#A9B6C3' },
    },
  ];

  for (const c of cases) {
    it(`(7) ${c.name}: rowCursor·rowSelected 행의 타입·NN·UQ, 다른 역할과 고르지 않은 행은 기본 토큰`, () => {
      const m = setup(c.theme);
      m.mark([EMAIL], EMAIL);
      m.draw();
      expectColor(m.colorOf('member', 1, 'type'), hex(c.cursor.type));
      expectColor(m.colorOf('member', 1, 'nn'), hex(c.cursor.nn));
      expectColor(m.colorOf('member', 1, 'uq'), hex(c.cursor.uq));
      expectColor(m.colorOf('member', 1, 'name'), c.theme.textLogical);
      expectColor(m.colorOf('member', 1, 'comment'), c.theme.textPhysical);
      for (const role of ['name', 'type', 'nn', 'comment'] as const) {
        expectColor(m.colorOf('member', 0, role), baseColor(c.theme, role));
      }
      m.mark([EMAIL], null);
      m.draw();
      expectColor(m.colorOf('member', 1, 'type'), hex(c.selected.type));
      expectColor(m.colorOf('member', 1, 'nn'), hex(c.selected.nn));
      expectColor(m.colorOf('member', 1, 'uq'), hex(c.selected.uq));
      expectColor(m.colorOf('member', 1, 'name'), c.theme.textLogical);
      m.mark([], null);
      m.draw();
      for (const role of ROLES) {
        expectColor(m.colorOf('member', 1, role), baseColor(c.theme, role));
      }
    });
  }

  it('(8) 기본 토큰: 쓰는 글자색 대비가 모두 4.5 이상이고 최솟값은 밝은 rowSelected의 markNn 4.5243', () => {
    const values: number[] = [];
    for (const theme of [LIGHT_THEME, DARK_THEME]) {
      const colors = rowTextColors(theme);
      for (const [bg, text] of [
        [theme.rowSelected, colors.selected],
        [theme.rowCursor, colors.cursor],
      ] as const) {
        for (const fg of [theme.textLogical, theme.textPhysical, text.type, text.nn, text.uq]) {
          values.push(contrastRatio(fg, bg));
        }
      }
    }
    expect(Math.min(...values)).toBeGreaterThanOrEqual(4.5);
    expect(Math.min(...values)).toBeCloseTo(4.5243, 3);
  });

  it('(9) 호스트 덮어쓰기: (a) 대비 미달 NN은 textPhysical, (b) 4.5 이상이면 자기 색, (c) 나아지지 않으면 자기 색', () => {
    const over = (name: ThemeName, tokens: ThemeOverrides) => {
      const theme = resolveTheme(name, tokens);
      const m = setup(theme);
      m.mark([EMAIL], null);
      m.draw();
      return m;
    };
    const a = over('light', { markNn: '#C97B4A' });
    expectColor(a.colorOf('member', 1, 'nn'), hex('#4A5868'));
    const b = over('dark', { rowSelected: '#2A2320' });
    expectColor(b.colorOf('member', 1, 'type'), hex('#A9B6C3'));
    expectColor(b.colorOf('member', 1, 'nn'), hex('#E0925C'));
    expectColor(b.colorOf('member', 1, 'uq'), hex('#6FA8D6'));
    const c = over('light', { markNn: '#C97B4A', textPhysical: '#B0B7BF' });
    expectColor(c.colorOf('member', 1, 'type'), hex('#B0B7BF'));
    expectColor(c.colorOf('member', 1, 'nn'), hex('#C97B4A'));
  });

  it('(10) 놓기 표시가 앞서는 행은 기본 글자색이고, 지우면 rowSelected 글자색으로 돌아온다', () => {
    const m = setup(DARK_THEME);
    m.mark([EMAIL], null);
    m.draw();
    expectColor(m.colorOf('member', 1, 'nn'), hex('#A9B6C3'));
    m.data.setDropMarks(new Map([[EMAIL, 'no']]));
    m.draw();
    for (const role of ROLES) {
      expectColor(m.colorOf('member', 1, role), baseColor(DARK_THEME, role));
    }
    m.data.setDropMarks(null);
    m.draw();
    expectColor(m.colorOf('member', 1, 'nn'), hex('#A9B6C3'));
    expectColor(m.colorOf('member', 1, 'type'), hex('#A9B6C3'));
  });

  it('행 종류 비트: 고른 줄과 칸 위치 줄', () => {
    const m = setup();
    expect(m.mark([EMAIL, MEMBER_ID], EMAIL)).toBe(true);
    const i = m.data.tables.indexOf('member');
    const r = m.data.rows.rangeOf(i);
    const kinds = m.data.rows.kind.array;
    expect((kinds[(r?.start ?? 0) + 0] as number) & ROW_KIND_SELECTED).toBe(ROW_KIND_SELECTED);
    expect((kinds[(r?.start ?? 0) + 0] as number) & ROW_KIND_CURSOR).toBe(0);
    expect((kinds[(r?.start ?? 0) + 1] as number) & ROW_KIND_CURSOR).toBe(ROW_KIND_CURSOR);
    expect(m.mark([EMAIL, MEMBER_ID], EMAIL)).toBe(false);
  });

  it('R20: 글자색이 같은 강조 변화(밝은 테마 rowSelected → rowCursor)는 글리프를 다시 만들지 않는다', () => {
    const m = setup();
    m.mark([EMAIL], null);
    m.draw();
    m.data.glyphs.takeStaleTables();
    m.mark([EMAIL], EMAIL);
    expect(m.data.glyphs.hasStaleTables).toBe(false);
    m.mark([], null);
    expect(m.data.glyphs.hasStaleTables).toBe(true);
  });

  it('R20: 가까운 단계가 아니면 글리프를 다시 만들게 하지 않는다', () => {
    const m = setup();
    m.draw();
    m.data.glyphs.takeStaleTables();
    m.data.setRowMarks(new Set([EMAIL]), EMAIL, new Set(['member']), false);
    expect(m.data.glyphs.hasStaleTables).toBe(false);
  });
});

describe('AC-TED-008 자리표시', () => {
  it('(3) 자리표시 테이블: NULL 허용 NN 칸과 빈 설명 칸에만, 다른 테이블에는 없다', () => {
    const m = setup();
    m.mark(['orders#orders.memo'], null, ['orders']);
    m.draw();
    // memo의 NN(NULL 허용, 행 1) + order_id(행 0)·member_id(행 2)의 빈 설명 칸. 기본값 칸은 자리가 없다
    expect(m.placeholderRows('orders')).toEqual([0, 1, 2]);
    expect(m.placeholderRows('member')).toEqual([]);
  });

  it('(1) 표시가 없으면 자리표시 글리프가 0개다', () => {
    const m = setup();
    m.draw();
    expect(m.placeholderRows('orders')).toEqual([]);
    expect(m.placeholderRows('member')).toEqual([]);
  });

  it('크기가 바뀌지 않는다', () => {
    const m = setup();
    const before = m.data.tables.rect(m.data.tables.indexOf('orders'));
    m.mark(['orders#orders.memo'], 'orders#orders.memo', ['orders']);
    m.draw();
    expect(m.data.tables.rect(m.data.tables.indexOf('orders'))).toEqual(before);
  });
});
