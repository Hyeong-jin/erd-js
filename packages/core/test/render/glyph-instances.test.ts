import { describe, expect, it, vi } from 'vitest';
import type { GlyphRasterizer } from '../../src/render/glyph-atlas/budget.js';
import { createFontFlow } from '../../src/render/glyph-atlas/fonts.js';
import {
  createGlyphLayer,
  createGlyphSystem,
  type GlyphFrame,
} from '../../src/render/glyph-atlas/instances.js';
import { createGLRecorder, type GLRecorder } from '../../src/render/instrumentation.js';
import { lodBand, lodPlan, zoomForColumnPx } from '../../src/render/lod.js';
import { GLYPH_STRIDE } from '../../src/render/render-data/glyphs.js';
import { createRenderData, type RenderData } from '../../src/render/render-data/index.js';
import { createSpatialIndex, viewRectOf } from '../../src/render/spatial-index/index.js';
import type { Schema, Table } from '../../src/model/types.js';
import { DARK_THEME } from '../../src/render/theme.js';
import { smallSchema } from '../support/render-schema.js';

// T-030 보이는 글자만 글리프 인스턴스로 다시 만들기 (REQ-ENG-006, design.md §2·§4).
// 다시 만드는 프레임: 화면 이동·확대가 끝난 프레임(화면 상태가 앞 프레임과 같아진 프레임), LOD 단계가 바뀐 프레임,
// 글자·데이터가 바뀐 프레임, 아직 못 만든 글자가 남은 프레임. 아직 없는 글자 자리는 비워 둔다.

const FALLBACK = '"Fallback Sans", sans-serif';
const WEB = '"Web Sans", "Fallback Sans", sans-serif';
const CSS_W = 1280;
const CSS_H = 800;

interface Options {
  costMs?: number;
  web?: { load: Promise<boolean> };
  pageSize?: number;
  recorder?: GLRecorder;
  schema?: Schema;
}

function setup(options: Options = {}) {
  let t = 0;
  const drawn: { char: string; font: string }[] = [];
  const rasterizer: GlyphRasterizer = {
    fontPx: 32,
    radius: 8,
    rasterize(char, font) {
      t += options.costMs ?? 0;
      drawn.push({ char, font });
      const data = new Uint8Array(20 * 30).fill(255, 200, 400);
      // 진행 폭 10(래스터 32px) → 12px 글자 3.75px: smallSchema 글자가 테이블 너비에서 잘리지 않는다
      return { data, width: 20, height: 30, advance: 10 };
    },
  };
  const fonts = createFontFlow({
    webFont: options.web ? WEB : null,
    fallbackFont: FALLBACK,
    now: () => t,
    load: () => options.web?.load ?? Promise.resolve(false),
  });
  const system = createGlyphSystem({
    rasterizer,
    fonts,
    now: () => t,
    recorder: options.recorder,
    atlas: { pageSize: options.pageSize ?? 2048, padding: 0 },
  });
  const data: RenderData = createRenderData(options.schema ?? smallSchema);
  const index = createSpatialIndex(data);
  const layer = createGlyphLayer(data, system, options.recorder);
  const frameAt = (x: number, y: number, zoom: number, cssW = CSS_W, cssH = CSS_H): GlyphFrame => {
    const view = viewRectOf({ x, y, zoom }, cssW, cssH);
    return {
      plan: lodPlan(lodBand(zoom)),
      zoom,
      viewKey: `${x},${y},${zoom},${cssW},${cssH}`,
      view,
      visible: index.visibleTables(view),
    };
  };
  const chars = () => {
    const out = new Set<string>();
    for (let k = 0; k < data.glyphs.count; k++) out.add(data.glyphs.charAt(k));
    return out;
  };
  return { data, layer, system, frameAt, chars, drawn, at: (ms: number) => (t = ms) };
}

/** 문자열들에서 공백을 뺀 글자 집합 */
const charSet = (...texts: string[]) => new Set([...texts.join('')].filter((c) => c.trim() !== ''));

describe('보이는 글자만', () => {
  it('화면 안의 행 글자만 만든다(행 사각형이 화면과 겹치는 행만)', () => {
    const s = setup();
    // 화면 세로 −10 ~ 50: member 헤더(0~30)와 첫 행(30~54)만 보인다. 둘째 행(54~78)과 orders(100~)는 밖.
    // 표기 개정(T-069): "PK"·"FK" 글자는 그리지 않는다
    expect(s.layer.update(s.frameAt(-10, -10, 1, 1280, 60))).toBe(false);
    expect(s.chars()).toEqual(charSet('회원', 'id', 'BIGINT', 'NN'));
  });

  it('인스턴스마다 글자·역할·크기를 기록하고 GPU 값에 페이지 번호를 담는다(성분 13, M9 칸 번호 포함)', () => {
    const s = setup();
    s.layer.update(s.frameAt(-10, -10, 1));
    // M9 T-088: 테이블 칸 번호 성분 하나가 더해져 13(design.md §2 "표 층 인스턴스의 테이블 칸 번호")
    expect(GLYPH_STRIDE).toBe(13);
    expect(s.data.glyphs.roleAt(0)).toBe('header');
    expect(s.data.glyphs.charAt(0)).toBe('회');
    expect(s.data.glyphs.sizeAt(0)).toBe(13);
    expect(s.data.glyphs.field.array[11]).toBe(0);
  });

  it('멀리 단계는 테이블 이름만 낸다(역할 header)', () => {
    const s = setup();
    s.layer.update(s.frameAt(0, 0, zoomForColumnPx(4)));
    expect(s.data.glyphs.count).toBeGreaterThan(0);
    for (let k = 0; k < s.data.glyphs.count; k++) expect(s.data.glyphs.roleAt(k)).toBe('header');
  });

  it('멀리 단계 이름의 글자 수는 글자 지도에 무엇이 들었는지(지나온 화면)와 관계없이 같다(컨텍스트 복원 뒤에도 같음)', () => {
    // 긴 한글 이름: 아직 만들지 않은 글자는 추정 폭(1em), 만든 글자는 실제 폭(이 시험 래스터 0.3125em)이라
    // 판정이 글자 지도 상태를 따르면 "그림/안 그림"이 갈린다. 두 번째 테이블은 같은 글자 일부를 미리 글자 지도에 넣는다
    const [a, b] = smallSchema.tables;
    const schema: Schema = {
      ...smallSchema,
      tables: [
        {
          ...(a as Table),
          logicalName: '고객관리설정정보이력',
          physicalName: '고객관리설정정보이력',
        },
        { ...(b as Table), logicalName: '고객설정', physicalName: '고객설정' },
        ...smallSchema.tables.slice(2),
      ],
    };
    for (let px = 0.6; px < 5; px += 0.1) {
      const zoom = zoomForColumnPx(px);
      const fresh = setup({ schema });
      fresh.layer.update(fresh.frameAt(0, 0, zoom));
      const warm = setup({ schema });
      warm.layer.update(warm.frameAt(-10, -10, 1));
      warm.layer.update(warm.frameAt(0, 0, zoom));
      expect(warm.chars(), `zoom ${zoom}`).toEqual(fresh.chars());
      expect(warm.data.glyphs.count, `zoom ${zoom}`).toBe(fresh.data.glyphs.count);
    }
  });

  it('아주 멀리서 화면 4px보다 작아질 이름은 글리프를 내지 않고 대기도 없다', () => {
    const s = setup();
    expect(s.layer.update(s.frameAt(0, 0, 0.005))).toBe(false);
    expect(s.data.glyphs.count).toBe(0);
  });

  it('글리프가 여러 페이지에 있으면 인스턴스마다 자기 페이지 번호를 담는다', () => {
    // 64² 페이지에 20×30 글리프 → 페이지당 6자(3 × 2)
    const s = setup({ pageSize: 64 });
    s.layer.update(s.frameAt(-10, -10, 1));
    const pages = new Set<number>();
    for (let k = 0; k < s.data.glyphs.count; k++) {
      pages.add(s.data.glyphs.field.array[k * GLYPH_STRIDE + 11] as number);
    }
    expect([...pages].sort()).toEqual([0, 1, 2, 3]);
  });
});

describe('그룹 제목', () => {
  const grouped = (fill?: string): Schema => ({
    ...smallSchema,
    groups: [{ id: 'g', name: '팔영역', ...(fill ? { fill } : {}) }],
    tables: smallSchema.tables.map((t) => ({ ...t, groupId: 'g' })),
  });
  const titleColor = (s: ReturnType<typeof setup>): number[] => {
    for (let k = 0; k < s.data.glyphs.count; k++) {
      if (s.data.glyphs.charAt(k) === '팔') {
        const a = s.data.glyphs.field.array;
        return [8, 9, 10].map((c) => Math.round((a[k * GLYPH_STRIDE + c] as number) * 100) / 100);
      }
    }
    return [];
  };

  it('가까이·중간·멀리 단계 모두 제목 띠에 그룹 이름을 낸다(테이블 칸 -1)', () => {
    for (const zoom of [1, zoomForColumnPx(5.5), zoomForColumnPx(4)]) {
      const s = setup({ schema: grouped() });
      s.layer.update(s.frameAt(-100, -100, zoom));
      expect(titleColor(s)).not.toEqual([]);
    }
  });

  it('밝은 바탕이면 어두운 제목, 어두운 바탕이면 밝은 제목(바탕 = 고른 색을 테마 캔버스색에 섞은 색)', () => {
    const light = setup({ schema: grouped('#FFF3B0') });
    light.layer.update(light.frameAt(-100, -100, 1));
    expect(titleColor(light)).toEqual([0.12, 0.15, 0.18]);
    // 같은 바탕색도 어두운 테마에서는 어두운 캔버스에 섞여 어두워지므로 제목이 밝다
    const dark = setup({ schema: grouped('#FFF3B0') });
    dark.data.setTheme(DARK_THEME);
    dark.layer.update(dark.frameAt(-100, -100, 1));
    expect(titleColor(dark)).toEqual([0.95, 0.96, 0.98]);
  });

  it('그룹 이름을 바꾸면 글리프를 다시 만든다', () => {
    const s = setup({ schema: grouped() });
    s.layer.update(s.frameAt(-100, -100, 1));
    const group = s.data.groupAt(s.data.groups.indexOf('g'));
    s.data.syncGroup({ ...(group as NonNullable<typeof group>), name: '결제' });
    expect(s.data.glyphs.stale).toBe(true);
    s.layer.update(s.frameAt(-100, -100, 1));
    expect(s.chars().has('결')).toBe(true);
    expect(s.chars().has('팔')).toBe(false);
  });
});

describe('프레임 예산과 빈 자리', () => {
  it('예산을 넘긴 글자는 자리를 비워 두고 대기를 돌려준 뒤, 다음 프레임들에서 채운다', () => {
    const recorder = createGLRecorder();
    const s = setup({ costMs: 1, recorder });
    const frame = s.frameAt(-10, -10, 1);
    recorder.beginFrame();
    expect(s.layer.update(frame)).toBe(true);
    const first = recorder.endFrame();
    expect(first.glyphsGenerated).toHaveLength(2);
    expect(first.glyphGenMs).toBeLessThanOrEqual(4);
    // 빈 자리: 만든 2자만 인스턴스가 있다(1 ms × 2자 뒤 다음 글자는 2 + 2 + 1 > 4 ms)
    for (const ch of s.chars()) expect(s.system.atlas.get(ch)).toBeDefined();
    expect(s.chars().size).toBe(2);
    let frames = 1;
    while (s.layer.update(frame)) frames++;
    const expected = charSet(
      ...['회원', 'id', 'BIGINT', 'NN', 'name', 'VARCHAR'],
      ...['orders', 'member_id', 'nopos'],
    );
    expect(s.chars()).toEqual(expected);
    expect(frames).toBeGreaterThan(1);
  });
});

describe('화면 이동·확대와 LOD 단계', () => {
  it('화면이 움직이는 프레임은 다시 만들지 않고(대기), 화면이 멈춘 프레임에 다시 만든다', () => {
    const s = setup();
    s.layer.update(s.frameAt(-10, -10, 1));
    const builtKey = s.data.glyphs.key;
    expect(s.layer.update(s.frameAt(-30, -10, 1))).toBe(true);
    expect(s.data.glyphs.key).toBe(builtKey);
    expect(s.layer.update(s.frameAt(-60, -10, 1))).toBe(true);
    expect(s.data.glyphs.key).toBe(builtKey);
    expect(s.layer.update(s.frameAt(-60, -10, 1))).toBe(false);
    expect(s.data.glyphs.key).not.toBe(builtKey);
  });

  it('멀리 단계에서 배율이 바뀌는 프레임은 다시 만들지 않고, 배율이 멈춘 프레임에 다시 만든다(테이블이 많을 때 확대·축소 비용)', () => {
    const s = setup();
    const far = zoomForColumnPx(4);
    s.layer.update(s.frameAt(0, 0, far));
    const builtKey = s.data.glyphs.key;
    expect(s.layer.update(s.frameAt(0, 0, far * 0.95))).toBe(true);
    expect(s.data.glyphs.key).toBe(builtKey);
    expect(s.layer.update(s.frameAt(0, 0, far * 0.9))).toBe(true);
    expect(s.data.glyphs.key).toBe(builtKey);
    expect(s.layer.update(s.frameAt(0, 0, far * 0.9))).toBe(false);
    expect(s.data.glyphs.key).not.toBe(builtKey);
  });

  it('멀리 단계에서 배율·보이는 테이블이 같은 화면 이동은 다시 만들지 않고 열쇠만 바꾼다(업로드 없음)', () => {
    const s = setup();
    const far = zoomForColumnPx(4);
    s.layer.update(s.frameAt(-100, -100, far));
    const count = s.data.glyphs.count;
    expect(count).toBeGreaterThan(0);
    const rebuilds = vi.spyOn(s.data.glyphs, 'finish');
    // 테이블이 모두 화면 안에 남는 작은 이동: 옮긴 프레임 + 멈춤 확인 프레임
    expect(s.layer.update(s.frameAt(-90, -100, far))).toBe(true);
    expect(s.layer.update(s.frameAt(-90, -100, far))).toBe(false);
    expect(s.data.glyphs.key).toBe(s.frameAt(-90, -100, far).viewKey);
    expect(s.data.glyphs.count).toBe(count);
    expect(rebuilds).not.toHaveBeenCalled();
  });

  it('LOD 단계가 바뀐 프레임은 바로 다시 만든다(가까이 → 중간: 헤더 이름만)', () => {
    const s = setup();
    s.layer.update(s.frameAt(-10, -10, 1));
    expect(s.layer.update(s.frameAt(-10, -10, zoomForColumnPx(5.5)))).toBe(false);
    const roles = new Set<string>();
    for (let k = 0; k < s.data.glyphs.count; k++) roles.add(s.data.glyphs.roleAt(k));
    expect([...roles]).toEqual(['header']);
  });

  it('중간 단계에서 배율이 바뀌면 헤더 글자 크기(화면 9px 이상)를 위해 바로 다시 만든다', () => {
    const s = setup();
    s.layer.update(s.frameAt(-10, -10, zoomForColumnPx(5.8)));
    const zoom = zoomForColumnPx(5);
    expect(s.layer.update(s.frameAt(-10, -10, zoom))).toBe(false);
    for (let k = 0; k < s.data.glyphs.count; k++) {
      expect(s.data.glyphs.sizeAt(k) * zoom).toBeGreaterThanOrEqual(9 - 1e-9);
    }
  });

  it('데이터가 바뀌면(글자 stale) 화면이 같아도 다시 만든다', () => {
    const s = setup();
    const frame = s.frameAt(-10, -10, 1);
    s.layer.update(frame);
    s.data.glyphs.markStale();
    s.layer.update(frame);
    expect(s.data.glyphs.stale).toBe(false);
  });
});

describe('글꼴 흐름 연결', () => {
  it('글꼴 대기 중에는 글리프를 만들지 않고 대기를 돌려준다. 상한이 지나면 대체 글꼴로 만든다', () => {
    const recorder = createGLRecorder();
    const s = setup({ web: { load: new Promise<boolean>(() => {}) }, recorder });
    const frame = s.frameAt(-10, -10, 1);
    expect(s.layer.update(frame)).toBe(true);
    expect(s.data.glyphs.count).toBe(0);
    s.at(2_999);
    expect(s.layer.update(frame)).toBe(true);
    expect(s.drawn).toHaveLength(0);
    s.at(3_000);
    recorder.beginFrame();
    expect(s.layer.update(frame)).toBe(false);
    const record = recorder.endFrame();
    expect(record.glyphsGenerated.length).toBeGreaterThan(0);
    expect(record.glyphsGenerated.every((g) => g.font === FALLBACK)).toBe(true);
  });

  it('대체 글꼴로 만든 뒤 웹 글꼴이 오면 아틀라스를 비우고 보이는 글자를 모두 웹 글꼴로 다시 만든다', async () => {
    let resolve!: (ok: boolean) => void;
    const load = new Promise<boolean>((r) => (resolve = r));
    const recorder = createGLRecorder();
    const s = setup({ web: { load }, recorder });
    const frame = s.frameAt(-10, -10, 1);
    s.at(3_000);
    s.layer.update(frame);
    const fallbackChars = s.chars();
    resolve(true);
    await new Promise<void>((r) => setTimeout(r, 0));
    recorder.beginFrame();
    expect(s.layer.update(frame)).toBe(false);
    const record = recorder.endFrame();
    expect(record.atlasCleared).toBe(1);
    expect(new Set(record.glyphsGenerated.map((g) => g.font))).toEqual(new Set([WEB]));
    expect(s.chars()).toEqual(fallbackChars);
  });
});
