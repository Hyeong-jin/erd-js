// SPEC-REL-001 M4 작업 4 — 관계 라벨 그리기와 getNameRect 관계 동작 (REQ-REL-021, design.md §10.4·§11, AC-REL-021, 개정 A9·A13·A14).
// 보기 설정 relationshipLabels(2026-12-31부터 기본 켬)가 켜져 있으면 가까이 단계에서만 phrase.parent(없으면 name)를
// 글자가 들어가는 가장 긴 선분의 가운데에 그린다: 가로 선분은 선 위 2px, 세로 선분은 선 오른쪽 4px.
// 줄기를 함께 쓰는 관계는 그리지 않는다. 글자는 기존 SDF 글리프 경로(역할 label, 테이블 칸 -1 = 모든 테이블 아래).
import { describe, expect, it } from 'vitest';
import { nameRectWorld } from '../../src/editor/api-overlay.js';
import type { GlyphRasterizer } from '../../src/render/glyph-atlas/budget.js';
import { createFontFlow } from '../../src/render/glyph-atlas/fonts.js';
import { createGlyphLayer, createGlyphSystem } from '../../src/render/glyph-atlas/instances.js';
import { lodPlan, type LodBand } from '../../src/render/lod.js';
import { SEGMENTS_PER_EDGE } from '../../src/render/render-data/edges.js';
import { isHidden } from '../../src/render/render-data/field.js';
import { GLYPH_SLOT, GLYPH_STRIDE, labelRange } from '../../src/render/render-data/glyphs.js';
import { createRenderData, type RenderData } from '../../src/render/render-data/index.js';
import type { Rect } from '../../src/render/render-data/tables.js';
import { createSpatialIndex, viewRectOf } from '../../src/render/spatial-index/index.js';
import type { TextMeasure } from '../../src/render/table-size.js';
import type { Schema } from '../../src/model/types.js';
import { columnRows } from '../support/column-rows.js';
import { labelScene } from '../support/rel-m4.js';

const ADVANCE = 17;
/** 아틀라스 진행 폭과 같은 글자 폭(브라우저의 Canvas2D 측정과 같은 관계) */
const exact: TextMeasure = (text, size) => {
  let w = 0;
  for (let k = [...text].length; k > 0; k--) w += ADVANCE * (size / 32);
  return w;
};

function render(schema: Schema, band: LodBand = 'near') {
  const rasterizer: GlyphRasterizer = {
    fontPx: 32,
    radius: 8,
    rasterize: () => ({
      data: new Uint8Array(20 * 30).fill(255),
      width: 20,
      height: 30,
      advance: ADVANCE,
    }),
  };
  const fonts = createFontFlow({
    webFont: null,
    fallbackFont: 'f',
    now: () => 0,
    load: () => Promise.resolve(false),
  });
  const system = createGlyphSystem({ rasterizer, fonts, now: () => 0 });
  const data: RenderData = createRenderData(schema, { measure: exact });
  const index = createSpatialIndex(data);
  const layer = createGlyphLayer(data, system);
  const zoom = band === 'near' ? 1 : 0.45;
  const view = viewRectOf({ x: -50, y: -300, zoom }, 1600, 2600);
  const frame = {
    plan: lodPlan(band),
    zoom,
    viewKey: 'k',
    view,
    visible: index.visibleTables(view),
    index,
  };
  const update = () => layer.update(frame);
  update();
  update();
  /** 역할 label 글리프: 글자와 사각형 */
  const labels = () => {
    const out: { ch: string; x: number; y: number; w: number; h: number }[] = [];
    for (let k = 0; k < data.glyphs.count; k++) {
      if (data.glyphs.roleAt(k) !== 'label' || data.glyphs.blankAt(k)) continue;
      const a = data.glyphs.field.array;
      out.push({
        ch: data.glyphs.charAt(k),
        x: a[k * GLYPH_STRIDE] as number,
        y: a[k * GLYPH_STRIDE + 1] as number,
        w: a[k * GLYPH_STRIDE + 2] as number,
        h: a[k * GLYPH_STRIDE + 3] as number,
      });
    }
    return out;
  };
  return { data, labels, zoom, update };
}

/** 관계의 보이는 선분 */
function segmentsOf(data: RenderData, id: string) {
  const { x0, y0, x1, y1, style } = data.edges;
  const base = data.edges.slotOf(id) * SEGMENTS_PER_EDGE;
  return Array.from({ length: SEGMENTS_PER_EDGE }, (_, k) => base + k)
    .filter((k) => !isHidden(style.array[k] as number))
    .map((k) => ({
      x0: x0.array[k] as number,
      y0: y0.array[k] as number,
      x1: x1.array[k] as number,
      y1: y1.array[k] as number,
    }));
}

/** 라벨 사각형이 가로 선분 하나의 바로 위(2px)에, 그 선분의 두 끝 안에 있는가 */
const aboveLine = (data: RenderData, id: string, r: Rect): boolean =>
  segmentsOf(data, id).some(
    (s) =>
      s.y0 === s.y1 &&
      Math.abs(r.y + r.h + 2 - s.y0) < 0.01 &&
      r.x > Math.min(s.x0, s.x1) &&
      r.x + r.w < Math.max(s.x0, s.x1),
  );

/** 라벨 사각형이 세로 선분 하나의 바로 오른쪽(4px)에, 그 선분의 두 끝 안에 있는가 */
const besideLine = (data: RenderData, id: string, r: Rect): boolean =>
  segmentsOf(data, id).some(
    (s) =>
      s.x0 === s.x1 &&
      Math.abs(r.x - 4 - s.x0) < 0.01 &&
      r.y > Math.min(s.y0, s.y1) &&
      r.y + r.h < Math.max(s.y0, s.y1),
  );

const rectOf = (data: RenderData, id: string): Rect => {
  const r = nameRectWorld(data, exact, 1, id, createSpatialIndex(data));
  if (!r) throw new Error(id);
  return r;
};

describe('AC-REL-021 라벨 (REQ-REL-021)', () => {
  it('끈 상태는 label 글리프가 0개이고 글리프 수가 동사구·이름이 없는 같은 장면과 같다', () => {
    const plain = labelScene();
    const stripped: Schema = {
      ...plain,
      relationships: plain.relationships.map((r) => {
        const out = { ...r };
        delete out.phrase;
        delete out.name;
        return out;
      }),
    };
    const base = render(stripped).data.glyphs.count;
    const r = render(labelScene(false));
    expect(r.labels()).toEqual([]);
    expect(r.data.glyphs.count).toBe(base);
  });

  it('키가 없으면 켠 것과 같다', () => {
    const { view, ...scene } = labelScene(true);
    expect(view?.relationshipLabels).toBe(true);
    const bare = columnRows({ ...scene, view: { names: 'logical', notation: 'ie' } });
    const got = render(bare).labels();
    expect(got).toEqual(render(labelScene(true)).labels());
    expect(got.length).toBeGreaterThan(0);
  });

  it('켠 가까이 단계: 동사구나 이름이 선 가운데에 있고, 글자가 없는 no와 줄기를 함께 쓰는 tr1·tr2는 라벨이 없다', () => {
    const { data, labels } = render(labelScene(true));
    const got = labels();
    expect(got.map((g) => g.ch).join('')).toBe('hasownsz');
    expect(data.trunkOf('tr1')).toBe(data.trunkOf('tr2'));
    for (const [id, text] of [
      ['ph', 'has'],
      ['nm', 'owns'],
    ] as const) {
      const box = rectOf(data, id);
      expect(aboveLine(data, id, box), id).toBe(true);
      const inside = got.filter((g) => {
        // 글자 사각형의 가운데가 라벨 사각형 안에 있다(SDF 여백 radius만큼 사각형이 넓다)
        const cx = g.x + g.w / 2;
        const cy = g.y + g.h / 2;
        return cx > box.x && cx < box.x + box.w && cy > box.y && cy < box.y + box.h;
      });
      expect(inside.map((g) => g.ch).join(''), id).toBe(text);
    }
  });

  it('위아래로 놓인 두 테이블: 세로선의 오른쪽 가운데에 둔다(네 변에 나눠 붙이기)', () => {
    const scene = labelScene(true);
    const data = createRenderData(
      {
        ...scene,
        tables: scene.tables.map((t) => (t.id === 'A' ? { ...t, position: { x: 0, y: 250 } } : t)),
        relationships: scene.relationships.filter((r) => r.id === 'ph'),
        view: { names: 'logical', notation: 'ie' },
      },
      { measure: exact },
    );
    expect(besideLine(data, 'ph', rectOf(data, 'ph'))).toBe(true);
  });

  it('테이블에 가리는 자리는 고르지 않고, 다른 선이 지나가는 자리는 피한다', () => {
    const scene = labelScene(true);
    const free = rectOf(createRenderData(scene, { measure: exact }), 'ph');
    /** 라벨이 있던 자리를 덮는 테이블 */
    const cover = { x: free.x, y: free.y - 60 };
    const data = createRenderData(
      {
        ...scene,
        tables: scene.tables.map((t) => (t.id === 'P3' ? { ...t, position: cover } : t)),
      },
      { measure: exact },
    );
    const table = data.tables.rect(data.tables.indexOf('P3'));
    const box = rectOf(data, 'ph');
    expect(box).not.toEqual(free);
    const apart = (a: Rect, b: Rect): boolean =>
      a.x >= b.x + b.w || b.x >= a.x + a.w || a.y >= b.y + b.h || b.y >= a.y + a.h;
    expect(apart(free, table)).toBe(false);
    expect(apart(box, table)).toBe(true);
  });

  it('선이 움직이면 그 라벨 구간만 다시 쓴다(테이블 끌기, REQ-ENG-007)', () => {
    const { data, update } = render(labelScene(true));
    const before = rectOf(data, 'ph');
    const count = data.glyphs.count;
    data.glyphs.field.markClean();
    data.moveTable(data.tables.indexOf('A'), 520, 160);
    expect(data.glyphs.stale).toBe(false);
    update();
    const after = rectOf(data, 'ph');
    expect(after).not.toEqual(before);
    expect(aboveLine(data, 'ph', after) || besideLine(data, 'ph', after)).toBe(true);
    // 끌린 테이블의 글자와 라벨 하나만 올린다. 새 자리는 늘지 않는다
    expect(data.glyphs.count).toBe(count);
    const uploaded = data.glyphs.field.dirty.ranges().reduce((n, [from, to]) => n + to - from, 0);
    const own = data.glyphs.rangeOf(data.tables.indexOf('A'))?.[1] ?? 0;
    expect(uploaded).toBe(own + 'has'.length);
    const slot = data.edges.slotOf('ph');
    const [start] = data.glyphs.rangeOf(labelRange(slot)) as readonly [number, number];
    // 모든 테이블 아래 깊이
    expect(data.glyphs.field.array[start * GLYPH_STRIDE + GLYPH_SLOT]).toBe(-1);
    expect(data.glyphs.charAt(start)).toBe('h');
  });

  it('켠 중간 단계에는 라벨이 없다', () => {
    expect(render(labelScene(true), 'middle').labels()).toEqual([]);
  });

  it('getNameRect(관계 ID): 라벨이 그려지면 라벨 사각형, 아니면 null(끈 상태, 라벨 없는 관계, 중간 단계)', () => {
    const { data } = render(labelScene(true));
    const index = createSpatialIndex(data);
    expect(rectOf(data, 'ph').w).toBeCloseTo(exact('has', 11));
    expect(rectOf(data, 'nm').w).toBeCloseTo(exact('owns', 11));
    for (const id of ['no', 'tr1', 'tr2'])
      expect(nameRectWorld(data, exact, 1, id, index), id).toBeNull();
    expect(nameRectWorld(data, exact, 0.45, 'ph', index)).toBeNull();
    const off = render(labelScene(false));
    expect(nameRectWorld(off.data, exact, 1, 'ph', createSpatialIndex(off.data))).toBeNull();
  });

  it('켠 상태에서 동사구를 바꾸면 다음 프레임에 라벨 글자가 바뀐다', () => {
    const s = labelScene(true);
    const { data } = render(s);
    const ph = s.relationships.find((r) => r.id === 'ph');
    data.syncRelationship({ ...(ph as NonNullable<typeof ph>), phrase: { parent: 'HAS' } });
    expect(data.glyphs.stale).toBe(true);
  });
});
