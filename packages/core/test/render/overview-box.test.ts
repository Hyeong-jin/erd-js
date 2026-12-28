import { describe, expect, it } from 'vitest';
import { parseHexColor, type Rgb } from '../../src/render/colors.js';
import { createGLRecorder, instrumentGL } from '../../src/render/instrumentation.js';
import {
  OVERVIEW_ROW_LINE,
  TABLE_BOX_FS,
  tableBoxColorAt,
} from '../../src/render/pipelines/table-box.js';
import { HEADER_HEIGHT, ROW_HEIGHT } from '../../src/render/render-data/rows.js';
import { createRenderData } from '../../src/render/render-data/index.js';
import { createRenderer } from '../../src/render/renderer.js';
import { DARK_THEME, LIGHT_THEME, type ThemeTokens } from '../../src/render/theme.js';
import { edgeSchema } from '../support/edge-schema.js';
import { createFakeGL } from '../support/fake-gl.js';
import { createTestGlyphs } from '../support/glyph-system.js';

// 미니맵 축소 그림의 테이블 모양(overview 단계): 머리 띠(머리색 = Table.color, 없으면 table.header) + 옅은 몸통 + 머리색 1 CSS px 테두리.
// 화면에서 3 CSS px보다 낮은 상자는 머리색 한 덩어리, 행 높이가 화면 3 CSS px 이상이면 옅은 행 구분선.

const purple = parseHexColor('#E11D48') as Rgb;
const mixRgb = (a: Rgb, b: Rgb, t: number): Rgb =>
  [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t] as const;

/** 배율 zoom으로 본 200 × 120(월드) 테이블 한 점 */
const at = (
  zoom: number,
  x: number,
  y: number,
  opts: { theme?: ThemeTokens; color?: Rgb; selected?: boolean; height?: number } = {},
): Rgb => {
  const theme = opts.theme ?? LIGHT_THEME;
  return tableBoxColorAt({
    x,
    y,
    width: 200,
    height: opts.height ?? 120,
    cssPx: 1 / zoom,
    selected: opts.selected ?? false,
    hasPk: true,
    band: 'overview',
    headerColor: opts.color ?? theme.tableHeader,
    theme,
  });
};

describe('미니맵 테이블 모양(overview 단계)', () => {
  it('머리 띠는 실제 머리 높이 비율 그대로 머리색, 그 아래 몸통은 table.body, 둘레 1 CSS px는 머리색', () => {
    const zoom = 0.1; // CSS 1px = 월드 10, 상자 화면 20 × 12 px
    for (const theme of [LIGHT_THEME, DARK_THEME]) {
      expect(at(zoom, 100, HEADER_HEIGHT - 1, { theme })).toEqual(theme.tableHeader);
      expect(at(zoom, 100, HEADER_HEIGHT + 1, { theme })).toEqual(theme.tableBody);
      expect(at(zoom, 5, 80, { theme })).toEqual(theme.tableHeader);
      expect(at(zoom, 195, 80, { theme })).toEqual(theme.tableHeader);
      expect(at(zoom, 100, 115, { theme })).toEqual(theme.tableHeader);
      expect(at(zoom, 100, 80, { theme })).toEqual(theme.tableBody);
    }
  });

  it('Table.color가 있으면(인스턴스 헤더색) 머리 띠·테두리를 그 색으로 그린다 — 본 캔버스 머리와 같은 색', () => {
    const zoom = 0.1;
    expect(at(zoom, 100, 10, { color: purple })).toEqual(purple);
    expect(at(zoom, 5, 80, { color: purple })).toEqual(purple);
    expect(at(zoom, 100, 80, { color: purple })).toEqual(LIGHT_THEME.tableBody);
  });

  it('멀리 단계와 달리 금색 키 띠를 그리지 않는다', () => {
    expect(at(0.1, 100, 15)).toEqual(LIGHT_THEME.tableHeader);
  });

  it('머리 띠는 아무리 작아도 1 CSS px(= 1 장치 px 이상)', () => {
    const zoom = 0.02; // CSS 1px = 월드 50 > 머리 높이
    expect(HEADER_HEIGHT).toBeLessThan(50);
    expect(at(zoom, 100, 45, { height: 400 })).toEqual(LIGHT_THEME.tableHeader);
    expect(at(zoom, 100, 200, { height: 400 })).toEqual(LIGHT_THEME.tableBody);
  });

  it('화면에서 3 CSS px보다 낮은 상자는 머리색 한 덩어리로 칠한다(잡티 방지)', () => {
    const zoom = 0.02; // 높이 120 → 화면 2.4 px
    expect(at(zoom, 100, 70, { color: purple })).toEqual(purple);
    expect(at(zoom, 100, 100, { color: purple })).toEqual(purple);
  });

  it('행 높이가 화면 3 CSS px 이상이면 행 경계에 옅은 구분선(몸통과 머리색 사이), 아니면 없다', () => {
    const big = 0.5; // 행 높이 화면 12 px, CSS 1px = 월드 2
    const line = at(big, 100, HEADER_HEIGHT + ROW_HEIGHT + 0.5, { height: 200 });
    expect(line).toEqual(mixRgb(LIGHT_THEME.tableBody, LIGHT_THEME.tableHeader, OVERVIEW_ROW_LINE));
    expect(line).not.toEqual(LIGHT_THEME.tableBody);
    expect(at(big, 100, HEADER_HEIGHT + ROW_HEIGHT + 3, { height: 200 })).toEqual(
      LIGHT_THEME.tableBody,
    );
    // 머리 바로 아래(첫 행 위쪽)에는 따로 긋지 않는다
    expect(at(big, 100, HEADER_HEIGHT + 0.5, { height: 200 })).toEqual(LIGHT_THEME.tableBody);
    const small = 0.1; // 행 높이 화면 2.4 px
    expect(at(small, 100, HEADER_HEIGHT + ROW_HEIGHT + 1, { height: 200 })).toEqual(
      LIGHT_THEME.tableBody,
    );
  });

  it('선택한 테이블은 둘레 2 CSS px가 selection 선 색', () => {
    const zoom = 0.1;
    expect(at(zoom, 15, 80, { selected: true })).toEqual(LIGHT_THEME.selectionLine);
    expect(at(zoom, 100, 80, { selected: true })).toEqual(LIGHT_THEME.tableBody);
  });

  it('조각 셰이더에 overview 단계(u_band 3)와 같은 규칙이 있다', () => {
    expect(TABLE_BOX_FS).toContain('u_band == 3');
    expect(TABLE_BOX_FS).toContain(`mix(u_body, v_color, ${OVERVIEW_ROW_LINE.toFixed(2)})`);
  });

  it('미니맵 파이프라인은 상자 셰이더를 overview 단계(u_band 3)로 한 번 그린다', () => {
    const recorder = createGLRecorder();
    const fake = createFakeGL();
    const gl = instrumentGL(fake, recorder);
    const data = createRenderData(edgeSchema);
    const renderer = createRenderer(gl, {
      data,
      glyphs: createTestGlyphs(recorder),
      recorder,
      overview: () => ({ x: 1000, y: 600, width: 200, height: 120 }),
    });
    const before = fake.log.length;
    const frame = renderer.frame({
      viewport: { x: 0, y: 0, zoom: 1 },
      cssWidth: 1280,
      cssHeight: 800,
      pixelRatio: 2,
    });
    expect(frame?.drawCallsByPipeline.overview).toBe(1);
    const bands = fake.log
      .slice(before)
      .filter((c) => c.name === 'uniform1i' && (c.args[0] as { name: string }).name === 'u_band')
      .map((c) => c.args[1]);
    expect(bands[bands.length - 1]).toBe(3);
  });

  it('그룹이 있으면 그룹 상자를 테이블보다 먼저 한 번 더 그리고(미니맵 2회), 데이터 범위에 그룹 상자가 들어간다', () => {
    const recorder = createGLRecorder();
    const gl = instrumentGL(createFakeGL(), recorder);
    const schema = {
      ...edgeSchema,
      groups: [{ id: 'g', name: '영역', fill: '#FFF3B0' }],
      tables: edgeSchema.tables.map((t, i) => (i === 0 ? { ...t, groupId: 'g' } : t)),
    };
    const data = createRenderData(schema);
    const renderer = createRenderer(gl, {
      data,
      glyphs: createTestGlyphs(recorder),
      recorder,
      overview: () => ({ x: 1000, y: 600, width: 200, height: 120 }),
    });
    const frame = renderer.frame({
      viewport: { x: 0, y: 0, zoom: 1 },
      cssWidth: 1280,
      cssHeight: 800,
      pixelRatio: 2,
    });
    expect(frame?.drawCallsByPipeline.overview).toBe(2);
    // 범위는 그룹 상자(제목 띠 포함)를 담는다
    const box = data.groups.rect(data.groups.indexOf('g'));
    const b = data.bounds();
    expect(b && b.y <= box.y && b.x <= box.x).toBe(true);
    expect(b && b.x + b.w >= box.x + box.w && b.y + b.h >= box.y + box.h).toBe(true);
  });
  it('미니맵은 그룹 상자 버퍼를 따로 만들지 않고 본 캔버스 버퍼를 같이 쓴다(따로 두면 바뀐 바탕색이 올라가지 않음)', () => {
    const schema = {
      ...edgeSchema,
      groups: [{ id: 'g', name: '영역', fill: '#FFF3B0' }],
      tables: edgeSchema.tables.map((t, i) => (i === 0 ? { ...t, groupId: 'g' } : t)),
    };
    const buffersMade = (withOverview: boolean): number => {
      const recorder = createGLRecorder();
      const fake = createFakeGL();
      const gl = instrumentGL(fake, recorder);
      const data = createRenderData(schema);
      const renderer = createRenderer(gl, {
        data,
        glyphs: createTestGlyphs(recorder),
        recorder,
        overview: withOverview ? () => ({ x: 1000, y: 600, width: 200, height: 120 }) : undefined,
      });
      renderer.frame({
        viewport: { x: 0, y: 0, zoom: 1 },
        cssWidth: 1280,
        cssHeight: 800,
        pixelRatio: 1,
      });
      return fake.log.filter((c) => c.name === 'createBuffer').length;
    };
    const tableFields = createRenderData(schema).tables.fields.length;
    expect(buffersMade(true) - buffersMade(false)).toBe(tableFields);
  });
});
