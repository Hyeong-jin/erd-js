// SPEC-PLUGIN-002 M3 장식 그리기 (AC-PLG2-012, REQ-PLG2-012, design.md §6.2, 결정 D-M3-1).
// 강조는 행 종류 비트 10~13의 팔레트 번호(꾸밈 바탕이 없을 때만), 배지는 줄 오른쪽 끝 `●` 글리프다.
// 프레임 픽셀은 e2e/plugin-decorations.spec.ts가 본다. 여기서는 렌더링 데이터(행 종류·글리프 값)를 읽는다.
import { describe, expect, it } from 'vitest';
import type { Schema } from '../../src/model/types.js';
import type { GlyphRasterizer } from '../../src/render/glyph-atlas/budget.js';
import { createFontFlow } from '../../src/render/glyph-atlas/fonts.js';
import { createGlyphLayer, createGlyphSystem } from '../../src/render/glyph-atlas/instances.js';
import { lodBand, lodPlan } from '../../src/render/lod.js';
import { paletteNumber } from '../../src/render/palette.js';
import { GLYPH_STRIDE } from '../../src/render/render-data/glyphs.js';
import { createRenderData, HEADER_HEIGHT, ROW_HEIGHT } from '../../src/render/render-data/index.js';
import { ROW_KIND_FILL_SHIFT, ROW_KIND_SELECTED } from '../../src/render/render-data/rows.js';
import { createSpatialIndex, viewRectOf } from '../../src/render/spatial-index/index.js';
import { columnOf, s0 } from '../support/style-schema.js';

function setup(schema: Schema) {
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
  const data = createRenderData(schema, {});
  const index = createSpatialIndex(data);
  const layer = createGlyphLayer(data, system);
  const draw = (zoom = 1): void => {
    const view = viewRectOf({ x: -10, y: -10, zoom }, 1280, 800);
    const frame = {
      plan: lodPlan(lodBand(zoom)),
      zoom,
      viewKey: `-10,-10,${zoom}`,
      view,
      visible: index.visibleTables(view),
    };
    for (let k = 0; k < 8 && layer.update(frame); k++);
  };
  /** 테이블의 행(표시 순서, -1 = 머리 줄)에 든 글리프 번호(빈 자리 제외) */
  const rowGlyphs = (tableId: string, row: number): number[] => {
    const g = data.glyphs;
    const box = data.tables.rect(data.tables.indexOf(tableId));
    const top = row < 0 ? box.y : box.y + HEADER_HEIGHT + row * ROW_HEIGHT;
    const height = row < 0 ? HEADER_HEIGHT : ROW_HEIGHT;
    const a = g.field.array;
    const out: number[] = [];
    for (let k = 0; k < g.count; k++) {
      if (g.blankAt(k)) continue;
      const at = k * GLYPH_STRIDE;
      const x = a[at] as number;
      const y = (a[at + 1] as number) + (a[at + 3] as number) / 2;
      if (y < top || y >= top + height || x < box.x || x >= box.x + box.w) continue;
      out.push(k);
    }
    return out;
  };
  const values = (k: number): number[] =>
    Array.from(data.glyphs.field.array.subarray(k * GLYPH_STRIDE, (k + 1) * GLYPH_STRIDE));
  const kindOf = (tableId: string, row: number): number => {
    const range = data.rows.rangeOf(data.tables.indexOf(tableId));
    return data.rows.kind.array[(range?.start ?? 0) + row] as number;
  };
  /** 행 종류 전체와 보이는 글리프 값 전체(그리기 자료의 지문) */
  const fingerprint = (): number[] => {
    const out = Array.from(data.rows.kind.array.subarray(0, data.rows.count));
    for (let k = 0; k < data.glyphs.count; k++) {
      if (data.glyphs.blankAt(k)) continue;
      out.push(...values(k));
    }
    return out;
  };
  return { data, draw, rowGlyphs, values, kindOf, fingerprint };
}

/** FNV-1a(32비트) — 지문을 짧은 수로 고정한다 */
const digest = (numbers: readonly number[]): number => {
  const bytes = new Uint8Array(new Float64Array(numbers).buffer);
  let h = 0x811c9dc5;
  for (const b of bytes) h = Math.imul(h ^ b, 0x01000193) >>> 0;
  return h;
};

const fillOf = (kind: number): number => (kind >> ROW_KIND_FILL_SHIFT) & 15;
/** 배지 글리프: 역할 'label'의 `●`(새 역할을 두지 않는다) */
const isBadge = (t: ReturnType<typeof setup>, k: number): boolean =>
  t.data.glyphs.roleAt(k) === 'label' && t.data.glyphs.charAt(k) === '●';

describe('장식 없음 = 기준과 같은 그리기 자료 (REQ-PLG2-012, 고정 시험)', () => {
  // M3 구현 전(기준 커밋 5dfa10d)에 잰 지문이다. 장식이 없는 그리기 경로가 바이트까지 그대로인지 본다
  it('S0 가까운 단계의 행 종류·글리프 값 지문이 기준 커밋과 같다', () => {
    // 관계 이름은 지문을 잰 뒤에 기본으로 켜졌다(2026-12-31): 끄고 견준다
    const t = setup({
      ...s0(),
      view: { names: 'logical', notation: 'ie', ...s0().view, relationshipLabels: false },
    });
    t.draw(1);
    expect(digest(t.fingerprint())).toBe(PIN_DIGEST);
  });
});

/** 기준 커밋에서 잰 지문(고정) */
const PIN_DIGEST = 189179420;

describe('AC-PLG2-012 강조 순서와 배지 (design.md §6.2)', () => {
  const decorated = (): ReturnType<typeof setup> => {
    const schema = s0();
    // 둘째 줄: 사용자 꾸밈 바탕(green)이 플러그인 강조보다 앞선다
    columnOf(schema, 'orders', 'orders.memo').style = { fill: 'green' };
    const t = setup(schema);
    t.data.setDecorations(
      new Map([
        // 첫째 줄: 플러그인 강조만(warning → yellow) + 배지(error → red)
        ['member.email', { highlight: paletteNumber('yellow'), badge: paletteNumber('red') }],
        ['orders.memo', { highlight: paletteNumber('blue'), badge: 0 }],
        ['orders.order_id', { highlight: paletteNumber('purple'), badge: 0 }],
        ['member', { highlight: 0, badge: paletteNumber('blue') }],
      ]),
    );
    // 셋째 줄: 고른 줄
    t.data.setRowMarks(new Set(['orders#orders.order_id']), null, new Set(), true);
    return t;
  };

  it('강조만 = 토큰 팔레트 번호, 꾸밈 바탕 줄 = 꾸밈 번호, 고른 줄 = 고른 비트가 앞선다, 없는 줄 = 0', () => {
    const t = decorated();
    expect(fillOf(t.kindOf('member', 1))).toBe(paletteNumber('yellow'));
    expect(fillOf(t.kindOf('orders', 1))).toBe(paletteNumber('green'));
    expect(t.kindOf('orders', 0) & ROW_KIND_SELECTED).toBe(ROW_KIND_SELECTED);
    expect(fillOf(t.kindOf('orders', 2))).toBe(0);
    expect(fillOf(t.kindOf('member', 0))).toBe(0);
  });

  it('배지는 장식한 줄(머리 줄 포함)에만 있고, 그 줄의 글자는 배지 왼쪽에서 끝난다(D-M3-1)', () => {
    const t = decorated();
    t.draw(1);
    const badges = (table: string, row: number): number[] =>
      t.rowGlyphs(table, row).filter((k) => isBadge(t, k));
    expect(badges('member', -1)).toHaveLength(1);
    expect(badges('member', 1)).toHaveLength(1);
    for (const [table, row] of [
      ['member', 0],
      ['orders', -1],
      ['orders', 0],
      ['orders', 1],
      ['orders', 2],
    ] as const)
      expect(badges(table, row)).toHaveLength(0);
    // 가짜 래스터라이저: 글꼴 32 px에 진행 폭 10, SDF 여백 8 → 펜 = 사각형 x + 크기×8/32, 글자 끝 = 펜 + 크기×10/32
    const pen = (k: number): number =>
      (t.values(k)[0] as number) + (t.data.glyphs.sizeAt(k) * 8) / 32;
    for (const row of [-1, 1]) {
      const [badge] = badges('member', row);
      const start = pen(badge as number);
      const texts = t.rowGlyphs('member', row).filter((k) => k !== badge);
      expect(texts.length).toBeGreaterThan(0);
      for (const k of texts)
        expect(pen(k) + (t.data.glyphs.sizeAt(k) * 10) / 32).toBeLessThanOrEqual(start - 4 + 1e-6);
    }
  });

  // 아틀라스에 `●`가 더해져 글자 UV 자리는 달라질 수 있으므로 위치·크기·색만 비교한다(장식 없는 스키마의 바이트 동일은 위 고정 시험)
  it('장식이 없는 줄의 글리프 위치·크기·색은 장식 없는 스키마와 같다', () => {
    const t = decorated();
    t.draw(1);
    const plain = setup(s0());
    plain.data.setRowMarks(new Set(['orders#orders.order_id']), null, new Set(), true);
    plain.draw(1);
    const rowValues = (s: ReturnType<typeof setup>, table: string, row: number): number[][] =>
      s.rowGlyphs(table, row).map((k) => [...s.values(k).slice(0, 4), ...s.values(k).slice(8, 11)]);
    expect(rowValues(t, 'member', 0)).toEqual(rowValues(plain, 'member', 0));
    expect(rowValues(t, 'orders', 2)).toEqual(rowValues(plain, 'orders', 2));
  });

  it('가까운 단계가 아니면 배지를 그리지 않는다', () => {
    const t = decorated();
    t.draw(0.3);
    const all = Array.from({ length: t.data.glyphs.count }, (_, k) => k);
    expect(all.filter((k) => isBadge(t, k))).toHaveLength(0);
  });

  it('빈 지도로 바꾸면 행 종류가 장식 없는 스키마와 같아진다', () => {
    const t = decorated();
    t.data.setDecorations(new Map());
    expect(fillOf(t.kindOf('member', 1))).toBe(0);
    expect(fillOf(t.kindOf('orders', 0))).toBe(0);
  });
});
