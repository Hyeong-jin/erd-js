// SPEC-REL-001 M4 작업 4 — 관계 라벨 그리기와 getNameRect 관계 동작 (REQ-REL-021, design.md §10.4·§11, AC-REL-021, 개정 A9·A13·A14).
// 보기 설정 relationshipLabels(기본 끔)를 켜면 가까이 단계에서만 phrase.parent(없으면 name)를 자식 쪽 끝 기호 다음 가로 선분 위 2px에 그린다.
// 줄기를 함께 쓰는 관계와 글자 폭이 모자란 선분은 그리지 않는다. 글자는 기존 SDF 글리프 경로(역할 label, 테이블 칸 -1 = 모든 테이블 아래).
import { describe, expect, it } from 'vitest';
import { nameRectWorld } from '../../src/editor/api-overlay.js';
import type { GlyphRasterizer } from '../../src/render/glyph-atlas/budget.js';
import { createFontFlow } from '../../src/render/glyph-atlas/fonts.js';
import { createGlyphLayer, createGlyphSystem } from '../../src/render/glyph-atlas/instances.js';
import { lodPlan, type LodBand } from '../../src/render/lod.js';
import { endDistance } from '../../src/render/notation.js';
import { GLYPH_STRIDE } from '../../src/render/render-data/glyphs.js';
import { createRenderData, type RenderData } from '../../src/render/render-data/index.js';
import { createSpatialIndex, viewRectOf } from '../../src/render/spatial-index/index.js';
import type { TextMeasure } from '../../src/render/table-size.js';
import type { Schema } from '../../src/model/types.js';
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
  const zoom = band === 'near' ? 1 : 0.6;
  const view = viewRectOf({ x: -50, y: -300, zoom }, 1600, 2600);
  const frame = {
    plan: lodPlan(band),
    zoom,
    viewKey: 'k',
    view,
    visible: index.visibleTables(view),
  };
  layer.update(frame);
  layer.update(frame);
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
  return { data, labels, zoom };
}

/** 라벨이 와야 할 자리: 자식 끝 기호 다음(끝 거리 + 4), 선 위 2px, 글자 크기 11 */
function expectedBox(data: RenderData, id: string, text: string) {
  const ends = data.edgeEnds(data.edges.slotOf(id));
  if (!ends) throw new Error(id);
  const { x, y, side } = ends.child;
  const d = endDistance('ie', 'child', 'zeroOrMany') + 4;
  const w = exact(text, 11);
  return { x: side === 1 ? x + d : x - d - w, y: y - 2 - 11, w, h: 11 };
}

describe('AC-REL-021 라벨 (REQ-REL-021)', () => {
  it('끈 상태(기본, 키 없음·false)는 label 글리프가 0개이고 글리프 수가 동사구·이름이 없는 같은 장면과 같다', () => {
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
    for (const s of [labelScene(), labelScene(false)]) {
      const r = render(s);
      expect(r.labels()).toEqual([]);
      expect(r.data.glyphs.count).toBe(base);
    }
  });

  it('켠 가까이 단계: ph는 phrase.parent, nm은 이름이 자식 쪽 끝 기호 다음 가로선 위에 있고, no·줄기 공유 tr1·tr2·짧은 선 sh는 라벨이 없다', () => {
    const { data, labels } = render(labelScene(true));
    const got = labels();
    expect(got.map((g) => g.ch).join('')).toBe('hasowns');
    expect(data.trunkOf('tr1')).toBe(data.trunkOf('tr2'));
    for (const [id, text] of [
      ['ph', 'has'],
      ['nm', 'owns'],
    ] as const) {
      const box = expectedBox(data, id, text);
      const mine = got.filter(
        (g) =>
          text.includes(g.ch) && g.y + g.h / 2 > box.y - 1 && g.y + g.h / 2 < box.y + box.h + 1,
      );
      expect(mine.length, id).toBe(text.length);
      for (const g of mine) {
        // 글자 사각형의 가운데가 라벨 사각형 안에 있다(SDF 여백 radius만큼 사각형이 넓다)
        const cx = g.x + g.w / 2;
        const cy = g.y + g.h / 2;
        expect(cx, id).toBeGreaterThan(box.x);
        expect(cx, id).toBeLessThan(box.x + box.w);
        expect(cy, id).toBeCloseTo(box.y + box.h / 2, 0);
      }
    }
  });

  it('켠 중간 단계에는 라벨이 없다', () => {
    expect(render(labelScene(true), 'middle').labels()).toEqual([]);
  });

  it('getNameRect(관계 ID): 라벨이 그려지면 라벨 사각형, 아니면 null(끈 상태, 라벨 없는 관계, 중간 단계)', () => {
    const { data } = render(labelScene(true));
    expect(nameRectWorld(data, exact, 1, 'ph')).toEqual(expectedBox(data, 'ph', 'has'));
    expect(nameRectWorld(data, exact, 1, 'nm')).toEqual(expectedBox(data, 'nm', 'owns'));
    for (const id of ['no', 'tr1', 'tr2', 'sh'])
      expect(nameRectWorld(data, exact, 1, id), id).toBeNull();
    expect(nameRectWorld(data, exact, 0.6, 'ph')).toBeNull();
    const off = render(labelScene(false));
    expect(nameRectWorld(off.data, exact, 1, 'ph')).toBeNull();
  });

  it('켠 상태에서 동사구를 바꾸면 다음 프레임에 라벨 글자가 바뀐다', () => {
    const s = labelScene(true);
    const { data } = render(s);
    const ph = s.relationships.find((r) => r.id === 'ph');
    data.syncRelationship({ ...(ph as NonNullable<typeof ph>), phrase: { parent: 'HAS' } });
    expect(data.glyphs.stale).toBe(true);
  });
});
