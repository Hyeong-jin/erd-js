import { describe, expect, it } from 'vitest';
import type { GlyphRasterizer } from '../../src/render/glyph-atlas/budget.js';
import { createFontFlow } from '../../src/render/glyph-atlas/fonts.js';
import {
  createGlyphLayer,
  createGlyphSystem,
  type GlyphFrame,
} from '../../src/render/glyph-atlas/instances.js';
import { lodBand, lodPlan } from '../../src/render/lod.js';
import { GLYPH_STRIDE } from '../../src/render/render-data/glyphs.js';
import { createRenderData } from '../../src/render/render-data/index.js';
import { createSpatialIndex, viewRectOf } from '../../src/render/spatial-index/index.js';
import { syncStore } from '../../src/render/store-sync.js';
import { createStore } from '../../src/model/store.js';
import type { Schema } from '../../src/model/types.js';
import { smallSchema } from '../support/render-schema.js';

// M6b T-054 바뀐 요소만 갱신(REQ-ENG-019, AC-ENG-019): 데이터만 바뀐 프레임(화면·단계·글꼴 그대로)은 바뀐 테이블의 글리프 구간만
// 다시 쓴다. 지운 테이블 구간은 빈 인스턴스(넓이 0)로 비우고, 글자 수가 늘어 자리가 모자라면 끝에 새 구간을 둔다.
// 화면 이동·확대가 끝난 프레임 같은 전체 다시 만들기가 빈 자리를 없앤다. 아틀라스 보호(markVisible)는 화면의 모든 글자로 한다.

/** member(0, 0), orders(400, 100), 셋째 테이블 extra(0, 300). 세 테이블이 모두 화면 안 */
function schema(): Schema {
  return {
    ...smallSchema,
    tables: [
      ...smallSchema.tables.filter((t) => t.id !== 'nopos'),
      {
        id: 'extra',
        physicalName: 'extra',
        position: { x: 0, y: 300 },
        columns: [
          {
            id: 'extra.id',
            physicalName: 'id',
            dataType: 'INT',
            nullable: false,
            primaryKey: true,
          },
        ],
      },
    ],
  };
}

function setup() {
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
  const store = createStore(schema());
  const data = createRenderData(store.getSchema());
  syncStore(store, data, () => undefined);
  const index = createSpatialIndex(data);
  const layer = createGlyphLayer(data, system);
  const frame = (x = -10, y = -10, zoom = 1): GlyphFrame => {
    const view = viewRectOf({ x, y, zoom }, 1280, 800);
    return {
      plan: lodPlan(lodBand(zoom)),
      zoom,
      viewKey: `${x},${y},${zoom}`,
      view,
      visible: index.visibleTables(view),
    };
  };
  const glyphs = data.glyphs;
  /** 테이블 칸의 글자(빈 자리 제외) */
  const textOf = (tableId: string): string => {
    const r = glyphs.rangeOf(data.tables.indexOf(tableId));
    if (!r) return '';
    let out = '';
    for (let k = r[0]; k < r[0] + r[1]; k++) if (!glyphs.blankAt(k)) out += glyphs.charAt(k);
    return out;
  };
  /** 바뀐(더러운) 인스턴스 구간 */
  const dirty = (): [number, number][] => {
    const out: [number, number][] = [];
    glyphs.field.dirty.spans(1000, (a, b) => out.push([a, b]));
    return out;
  };
  const values = (k: number) => [
    ...glyphs.field.array.subarray(k * GLYPH_STRIDE, (k + 1) * GLYPH_STRIDE),
  ];
  return { store, data, glyphs, layer, frame, textOf, dirty, values, system };
}

describe('데이터만 바뀐 프레임의 글리프', () => {
  it('바뀐 테이블 구간만 다시 쓰고, 다른 테이블의 인스턴스 값과 자리는 그대로다', () => {
    const s = setup();
    s.layer.update(s.frame());
    s.glyphs.field.markClean();
    const member = s.glyphs.rangeOf(s.data.tables.indexOf('member'));
    const orders = s.glyphs.rangeOf(s.data.tables.indexOf('orders'));
    const extra = s.glyphs.rangeOf(s.data.tables.indexOf('extra'));
    const before = [orders, extra].map((r) => (r ? s.values(r[0]) : []));
    // orders.member_id 타입만 바꾼다(글자 수 같음): orders 구간 안만 더러워진다
    s.store.execute({
      type: 'updateColumn',
      tableId: 'orders',
      columnId: 'orders.member_id',
      set: { dataType: 'BIGINX' },
    });
    s.layer.update(s.frame());
    expect(s.textOf('orders')).toContain('BIGINX');
    expect(s.glyphs.rangeOf(s.data.tables.indexOf('member'))).toEqual(member);
    expect(s.glyphs.rangeOf(s.data.tables.indexOf('extra'))).toEqual(extra);
    const o = s.glyphs.rangeOf(s.data.tables.indexOf('orders'));
    if (!o || !orders || !extra) throw new Error('no range');
    expect(o).toEqual(orders);
    for (const [a, b] of s.dirty()) {
      expect(a).toBeGreaterThanOrEqual(o[0]);
      expect(b).toBeLessThanOrEqual(o[0] + o[1]);
    }
    expect(s.values(extra[0])).toEqual(before[1]);
  });

  it('지운 테이블 구간은 빈 인스턴스(넓이 0)로 비우고 그 구간만 더러워진다', () => {
    const s = setup();
    s.layer.update(s.frame());
    s.glyphs.field.markClean();
    const i = s.data.tables.indexOf('orders');
    const r = s.glyphs.rangeOf(i);
    if (!r) throw new Error('no range');
    const count = s.glyphs.count;
    s.store.execute({ type: 'removeTable', tableId: 'orders' });
    s.layer.update(s.frame());
    expect(s.glyphs.count).toBe(count);
    for (let k = r[0]; k < r[0] + r[1]; k++) {
      expect(s.glyphs.blankAt(k)).toBe(true);
      expect(s.values(k)[2]).toBe(0);
      expect(s.values(k)[3]).toBe(0);
    }
    expect(s.dirty()).toEqual([[r[0], r[0] + r[1]]]);
    expect(s.textOf('member')).toContain('회원');
  });

  it('글자가 늘어 자리가 모자라면 끝에 새 구간을 두고 옛 구간을 비운다', () => {
    const s = setup();
    s.layer.update(s.frame());
    s.glyphs.field.markClean();
    const i = s.data.tables.indexOf('member');
    const old = s.glyphs.rangeOf(i);
    if (!old) throw new Error('no range');
    const count = s.glyphs.count;
    s.store.execute({ type: 'updateTable', tableId: 'member', set: { logicalName: '회원정보' } });
    s.layer.update(s.frame());
    const next = s.glyphs.rangeOf(i);
    if (!next) throw new Error('no range');
    expect(next[0]).toBe(count);
    expect(s.glyphs.count).toBe(count + next[1]);
    expect(s.textOf('member')).toContain('회원정보');
    for (let k = old[0]; k < old[0] + old[1]; k++) expect(s.glyphs.blankAt(k)).toBe(true);
    expect(s.dirty()).toEqual([
      [old[0], old[0] + old[1]],
      [next[0], next[0] + next[1]],
    ]);
  });

  it('화면이 바뀐 뒤 다시 만들면 빈 자리가 없어진다', () => {
    const s = setup();
    s.layer.update(s.frame());
    s.store.execute({ type: 'removeTable', tableId: 'orders' });
    s.layer.update(s.frame());
    s.layer.update(s.frame(-11, -10, 1));
    s.layer.update(s.frame(-11, -10, 1));
    for (let k = 0; k < s.glyphs.count; k++) expect(s.glyphs.blankAt(k)).toBe(false);
  });

  it('아틀라스 보호(markVisible)는 바뀌지 않은 테이블 글자까지 화면의 모든 글자로 한다', () => {
    const s = setup();
    s.layer.update(s.frame());
    const marked: string[][] = [];
    const original = s.system.atlas.markVisible.bind(s.system.atlas);
    s.system.atlas.markVisible = (chars) => {
      marked.push([...chars]);
      original(chars);
    };
    s.store.execute({ type: 'updateTable', tableId: 'orders', set: { physicalName: 'orderz' } });
    s.layer.update(s.frame());
    expect(marked).toHaveLength(1);
    expect(marked[0]).toEqual(expect.arrayContaining(['회', '원', 'I', 'N', 'T', 'z']));
  });
});

describe('그룹 제목 글리프(화면 크기 고정)', () => {
  /** 칸 -1(그룹 제목)의 글자와 화면 글자 크기들 */
  const titles = (s: ReturnType<typeof setup>, zoom: number) => {
    const [start, count] = s.glyphs.rangeOf(-1) ?? [0, 0];
    const at = Array.from({ length: count }, (_, k) => start + k).filter(
      (k) => !s.glyphs.blankAt(k),
    );
    return {
      text: at.map((k) => s.glyphs.charAt(k)).join(''),
      px: [...new Set(at.map((k) => Math.round(s.glyphs.sizeAt(k) * zoom * 100) / 100))],
    };
  };
  const addGroup = (
    s: ReturnType<typeof setup>,
    id: string,
    name: string,
    tableId: string,
    collapsed?: boolean,
  ) => {
    s.store.execute({
      type: 'addGroup',
      group: { id, name, ...(collapsed && { collapsed }) },
    });
    s.store.execute({ type: 'updateTable', tableId, set: { groupId: id } });
  };

  it('확대하는 도중의 프레임에서도 제목은 화면 13px이고, 테이블 글자는 다시 만들지 않는다', () => {
    const s = setup();
    addGroup(s, 'g', 'Group', 'member');
    s.layer.update(s.frame(-10, -100, 1));
    const member = s.glyphs.rangeOf(s.data.tables.indexOf('member'));
    for (const zoom of [1.1, 1.2, 1.3]) {
      s.layer.update(s.frame(-10, -100, zoom));
      expect(titles(s, zoom)).toEqual({ text: 'Group', px: [13] });
      expect(s.glyphs.rangeOf(s.data.tables.indexOf('member'))).toEqual(member);
    }
  });

  it('축소해서 접힌 상자끼리 겹치면 아래 상자의 글은 위 상자 앞에서 줄인다', () => {
    const s = setup();
    addGroup(s, 'a', 'Alpha', 'member', true);
    addGroup(s, 'b', 'Bravo', 'orders', true);
    s.store.execute({
      type: 'updateTable',
      tableId: 'orders',
      set: { position: { x: 300, y: 0 } },
    });
    s.layer.update(s.frame(-10, -100, 1));
    expect(titles(s, 1).text).toBe('Alpha · 1Bravo · 1');
    const zoom = 0.2;
    for (let k = 0; k < 2; k++) s.layer.update(s.frame(-1000, -1000, zoom));
    const { text, px } = titles(s, zoom);
    expect(px).toEqual([13]);
    expect(text).toMatch(/^A.*…Bravo · 1$/);
    expect(text).not.toContain('Alpha · 1');
  });
});
