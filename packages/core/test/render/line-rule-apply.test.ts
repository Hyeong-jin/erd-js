// SPEC-VIEW-001 M2 선 규칙 적용 시험 (design.md §5.1~§5.3, AC-VIEW-015·016·018 단위 부분).
// 셰이더에 넘기는 가로·세로 비율, 렌더러 비율 계산, 테두리·점선 CPU 쌍둥이, 끝 기호 배치(노치·‖ 막대·까마귀발 기준점·연결점 원)를 본다.
import { describe, expect, it } from 'vitest';
import { lineRatios } from '../../src/render/context.js';
import { buildSymbolAtlas } from '../../src/render/edges/symbol-atlas.js';
import { layoutSymbols } from '../../src/render/edges/symbol-layout.js';
import { useWithView, type ProgramInfo } from '../../src/render/gl-program.js';
import {
  createGLRecorder,
  instrumentGL,
  type FrameRecord,
} from '../../src/render/instrumentation.js';
import {
  deviceSpan,
  deviceWidth,
  discDiameter,
  drawnCenter,
  scaledWidth,
  snapWorld,
  type LineGrid,
} from '../../src/render/line-rule.js';
import { lodPlan } from '../../src/render/lod.js';
import { NOTATION } from '../../src/render/notation.config.js';
import { edgeDashOn } from '../../src/render/pipelines/edge.js';
import { tableBoxColorAt } from '../../src/render/pipelines/table-box.js';
import { createRenderData, type RenderData } from '../../src/render/render-data/index.js';
import { SYMBOL_STRIDE } from '../../src/render/render-data/symbols.js';
import { createRenderer, edgeWidthAt } from '../../src/render/renderer.js';
import { LIGHT_THEME } from '../../src/render/theme.js';
import { createFakeGL } from '../support/fake-gl.js';
import { createTestGlyphs } from '../support/glyph-system.js';
import { edgeSchema } from '../support/edge-schema.js';
import { layeringSchema } from '../support/layering-schema.js';

const isInt = (v: number): boolean => Math.abs(v - Math.round(v)) < 1e-3;

describe('AC-VIEW-015 축별 비율 (context.ts, gl-program.ts)', () => {
  it('rx·ry = 드로잉 버퍼 ÷ CSS 크기, 축마다 따로 반올림된 버퍼를 따른다', () => {
    expect(lineRatios(1280, 800, 1.25)).toEqual({ rx: 1.25, ry: 1.25 });
    expect(lineRatios(1001, 801, 1.5)).toEqual({ rx: 1502 / 1001, ry: 1202 / 801 });
    expect(lineRatios(1280, 800, 1)).toEqual({ rx: 1, ry: 1 });
  });

  it('useWithView: u_view.w = rx, u_css = (CSS 폭, CSS 높이, ry). 비율이 없으면 1', () => {
    const calls: { name: string; args: unknown[] }[] = [];
    const gl = new Proxy(
      {},
      {
        get:
          (_t, name: string) =>
          (...args: unknown[]) =>
            calls.push({ name, args }),
      },
    ) as unknown as WebGL2RenderingContext;
    const info = {
      program: {},
      uniforms: { u_view: 'v', u_css: 'c', u_rank: null, u_depthStep: null },
    } as unknown as ProgramInfo<never>;
    useWithView(gl, info, {
      x: 1,
      y: 2,
      zoom: 3,
      cssWidth: 1001,
      cssHeight: 801,
      rx: 1.5,
      ry: 1.25,
    });
    useWithView(gl, info, { x: 1, y: 2, zoom: 3, cssWidth: 10, cssHeight: 20 });
    const sets = calls.filter((c) => c.name === 'uniform4f' || c.name === 'uniform3f');
    expect(sets.map((c) => [c.name, ...c.args])).toEqual([
      ['uniform4f', 'v', 1, 2, 3, 1.5],
      ['uniform3f', 'c', 1001, 801, 1.25],
      ['uniform4f', 'v', 1, 2, 3, 1],
      ['uniform3f', 'c', 10, 20, 1],
    ]);
  });

  it('렌더러는 버퍼 크기에서 잰 rx·ry를 모든 그리기 유니폼에 넣는다(1001×801, DPR 1.5)', () => {
    const recorder = createGLRecorder();
    const fake = createFakeGL({ parameters: { [0x0d56]: 24 } });
    const gl = instrumentGL(fake, recorder);
    const renderer = createRenderer(gl, {
      data: createRenderData(layeringSchema()),
      glyphs: createTestGlyphs(recorder),
      recorder,
    });
    const from = fake.log.length;
    renderer.frame({
      viewport: { x: -320, y: -60, zoom: 1 },
      cssWidth: 1001,
      cssHeight: 801,
      pixelRatio: 1.5,
    }) as FrameRecord;
    const views = fake.log
      .slice(from)
      .filter((c) => c.name === 'uniform4f' && (c.args[0] as { name?: string })?.name === 'u_view');
    const css = fake.log
      .slice(from)
      .filter((c) => c.name === 'uniform3f' && (c.args[0] as { name?: string })?.name === 'u_css');
    expect(views.length).toBeGreaterThan(0);
    for (const v of views) expect(v.args[4]).toBe(1502 / 1001);
    expect(css.length).toBe(views.length);
    for (const c of css) expect(c.args.slice(1)).toEqual([1001, 801, 1202 / 801]);
  });
});

describe('AC-VIEW-015 장치 px 구간과 굵기 배수 (line-rule.ts)', () => {
  it('deviceSpan: 정수 굵기 wDev의 구간, lineSpan과 같은 시작', () => {
    for (const r of [1, 1.25, 1.5, 2]) {
      for (const c of [0, 0.25, 10.5, 700.75]) {
        const s = deviceSpan(c, 3, r);
        expect(s.end - s.start).toBe(3);
        expect(Number.isInteger(s.start)).toBe(true);
      }
    }
  });

  it('scaledWidth: 배수 1은 그대로, 1.5는 base + max(1, round(base/2)), 2는 2 × base', () => {
    expect([1, 2, 3, 4].map((b) => scaledWidth(b, 1))).toEqual([1, 2, 3, 4]);
    expect([1, 2, 3, 4].map((b) => scaledWidth(b, 1.5))).toEqual([2, 3, 5, 6]);
    expect([1, 2, 3, 4].map((b) => scaledWidth(b, 2))).toEqual([2, 4, 6, 8]);
  });

  it('snapWorld: 옮긴 세계 좌표의 장치 위치가 그 굵기 가운데 선의 그려진 중심이다(홀수 .5, 짝수 정수)', () => {
    for (const [o, zoom, r] of [
      [-0.3, 1, 1.5],
      [12.2, 1.3, 1.25],
      [0, 0.75, 2],
    ] as const) {
      for (const w of [1, 2, 3]) {
        const c = snapWorld(100.37, o, zoom, r, w);
        const dev = (c - o) * zoom * r;
        expect(dev).toBeCloseTo(drawnCenter(deviceSpan((100.37 - o) * zoom, w, r)), 9);
        expect(isInt(dev - w / 2)).toBe(true);
      }
    }
  });
});

describe('AC-VIEW-015 테두리 CPU 쌍둥이 (table-box.ts)', () => {
  const sample = (x: number, rx?: number, selected = false) =>
    tableBoxColorAt({
      x,
      y: 40,
      width: 100,
      height: 80,
      cssPx: 1,
      selected,
      hasPk: false,
      band: 'near',
      headerColor: [0.5, 0.2, 0.7],
      theme: LIGHT_THEME,
      ...(rx === undefined ? {} : { rx, ry: rx }),
    });
  const run = (rx: number, selected = false): number => {
    let n = 0;
    for (let k = 0; k < 8; k++) {
      const c = sample((k + 0.5) / rx, rx, selected);
      if (c !== LIGHT_THEME.tableBody) n++;
      else break;
    }
    return n;
  };

  it('비율이 없으면 예전 판정 그대로(1 CSS px)', () => {
    expect(sample(0.5)).toEqual([0.5, 0.2, 0.7]);
    expect(sample(1.5)).toBe(LIGHT_THEME.tableBody);
  });

  it('왼쪽 테두리 장치 픽셀 수 = deviceWidth(1 또는 2, rx)', () => {
    for (const r of [1, 1.25, 1.5, 2]) {
      expect(run(r), `r=${r}`).toBe(deviceWidth(1, r));
      expect(run(r, true), `r=${r} selected`).toBe(deviceWidth(2, r));
    }
  });
});

describe('AC-VIEW-017 점선 길이 (edge.ts CPU 쌍둥이)', () => {
  it('비율을 주면 그림·주기를 장치 px 정수(round(6r), round(10r))로 맞춘다. 없으면 예전 그대로', () => {
    expect(edgeDashOn(16 + 6.2, 16, 1)).toBe(false);
    // r 1.25: 그림 round(7.5) = 8 장치 px = 6.4 CSS px
    expect(edgeDashOn(16 + 6.2, 16, 1, 1.25)).toBe(true);
    expect(edgeDashOn(16 + 6.5, 16, 1, 1.25)).toBe(false);
    // 주기 round(12.5) = 13 장치 px = 10.4 CSS px: 다음 대시가 10.4에서 시작
    expect(edgeDashOn(16 + 10.3, 16, 1, 1.25)).toBe(false);
    expect(edgeDashOn(16 + 10.5, 16, 1, 1.25)).toBe(true);
  });
});

describe('AC-VIEW-018 끝 기호 배치 (symbol-layout.ts, 화면 격자를 주면)', () => {
  const grid: LineGrid = { x: -0.3, y: 0.2, zoom: 1, rx: 1.5, ry: 1.5, edge: edgeWidthAt(1) };
  const laid = (g?: LineGrid): RenderData => {
    const data = createRenderData(edgeSchema);
    const slots = edgeSchema.relationships
      .map((r) => data.edges.slotOf(r.id))
      .sort((a, b) => a - b);
    const tables = edgeSchema.tables.map((t) => data.tables.indexOf(t.id)).sort((a, b) => a - b);
    layoutSymbols(data, buildSymbolAtlas(), lodPlan('near'), 'ie', slots, tables, 'k', g);
    return data;
  };
  const devX = (x: number): number => (x - grid.x) * grid.zoom * grid.rx;
  const devY = (y: number): number => (y - grid.y) * grid.zoom * grid.ry;
  const base = deviceWidth(grid.edge, grid.rx);

  it('노치: 장치 px 정수 사각형이고 테이블 테두리 가장 바깥 픽셀에서 안쪽으로 시작한다(밖으로 번지지 않음). 아틀라스는 반 텍셀 안쪽을 읽는다', () => {
    const data = laid(grid);
    const atlas = buildSymbolAtlas();
    const sprite = atlas.sprite('notch');
    const notches = data.symbols
      .instances()
      .map((s, i) => ({ s, i }))
      .filter(({ s }) => s.kind === 'notch');
    expect(notches.length).toBeGreaterThan(4);
    for (const { s, i } of notches) {
      const rel = edgeSchema.relationships.find((r) => r.id === s.owner);
      if (!rel) throw new Error(s.owner);
      const end = data.edgeEnds(data.edges.slotOf(rel.id))?.[s.role as 'parent' | 'child'];
      if (!end) throw new Error(s.owner);
      const x0 = devX(s.x);
      const x1 = devX(s.x + s.w);
      expect(isInt(x0) && isInt(x1) && isInt(devY(s.y)) && isInt(devY(s.y + s.h)), s.owner).toBe(
        true,
      );
      expect(Math.round(x1 - x0)).toBe(deviceWidth(3, grid.rx));
      const e = devX(end.x);
      // 테두리 가장 바깥 픽셀: 오른쪽 옆면 floor(e − 0.5), 왼쪽 옆면 ceil(e − 0.5)(snapCss 격자 1/128)
      if (end.side === 1) expect(Math.round(x1)).toBe(Math.floor(e - 0.5 + 1 / 128) + 1);
      else expect(Math.round(x0)).toBe(Math.ceil(e - 0.5 - 1 / 128));
      const uv = data.symbols.field.array.slice(i * SYMBOL_STRIDE + 4, i * SYMBOL_STRIDE + 8);
      const t = 0.5 / atlas.size;
      const want = [sprite.u0 + t, sprite.v0 + t, sprite.u1 - t, sprite.v1 - t];
      expect([...uv].every((v, k) => Math.abs(v - (want[k] as number)) < 1e-6)).toBe(true);
    }
  });

  it('‖ 막대: 세로 막대의 x가 그 획 굵기 가운데 선의 그려진 중심이다', () => {
    const bars = laid(grid)
      .markers.parts()
      .filter((p) => p.part === 'bar');
    expect(bars.length).toBeGreaterThan(0);
    for (const b of bars) {
      if (b.shape.type !== 'line') throw new Error('bar');
      expect(b.shape.x0).toBe(b.shape.x1);
      expect(isInt(devX(b.shape.x0) - base / 2), `${b.relationshipId} ${devX(b.shape.x0)}`).toBe(
        true,
      );
    }
  });

  it('까마귀발: 끝 기호 기준점(끝 좌표)이 관계선 보통 굵기의 그려진 중심으로 옮겨진다', () => {
    const plain = laid();
    const snapped = laid(grid);
    const crowsOf = (d: RenderData) => d.markers.parts().filter((p) => p.part === 'crow');
    const a = crowsOf(plain);
    const b = crowsOf(snapped);
    expect(b.length).toBe(a.length);
    expect(a.length).toBeGreaterThan(0);
    a.forEach((p, k) => {
      const q = b[k];
      if (p.shape.type !== 'line' || q?.shape.type !== 'line') throw new Error('crow');
      const end = plain.edgeEnds(plain.edges.slotOf(p.relationshipId))?.[
        p.role as 'parent' | 'child'
      ];
      if (!end) throw new Error('end');
      const dx = snapWorld(end.x, grid.x, grid.zoom, grid.rx, base) - end.x;
      const dy =
        snapWorld(end.y, grid.y, grid.zoom, grid.ry, deviceWidth(grid.edge, grid.ry)) - end.y;
      expect(q.shape.x0 - p.shape.x0).toBeCloseTo(dx, 9);
      expect(q.shape.x1 - p.shape.x1).toBeCloseTo(dx, 9);
      expect(q.shape.y0 - p.shape.y0).toBeCloseTo(dy, 9);
      expect(q.shape.y1 - p.shape.y1).toBeCloseTo(dy, 9);
    });
  });

  it('연결점 원: 중심이 보통 굵기의 그려진 중심(x는 rx, y는 ry), 지름이 discDiameter 장치 px', () => {
    const discs = laid(grid)
      .markers.parts()
      .filter((p) => p.part === 'junction');
    expect(discs.length).toBeGreaterThan(0);
    const d = discDiameter(NOTATION.junctionDiameter, grid.zoom, grid.rx, grid.edge);
    for (const j of discs) {
      if (j.shape.type !== 'disc') throw new Error('disc');
      expect(isInt(devX(j.shape.cx) - base / 2)).toBe(true);
      expect(isInt(devY(j.shape.cy) - deviceWidth(grid.edge, grid.ry) / 2)).toBe(true);
      expect(2 * j.shape.r * grid.zoom * grid.rx).toBeCloseTo(d, 9);
    }
  });
});
