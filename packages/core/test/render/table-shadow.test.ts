import { describe, expect, it } from 'vitest';
import type { Schema } from '../../src/model/types.js';
import {
  createGLRecorder,
  instrumentGL,
  type FrameRecord,
} from '../../src/render/instrumentation.js';
import { NOTATION } from '../../src/render/notation.config.js';
import { shadowExtent } from '../../src/render/notation.js';
import { TABLE_BOX_FS, tableShadowAlphaAt } from '../../src/render/pipelines/table-box.js';
import { createRenderData } from '../../src/render/render-data/index.js';
import { MAX_DRAW_CALLS, createRenderer } from '../../src/render/renderer.js';
import { expandRect } from '../../src/render/spatial-index/culling.js';
import {
  DARK_THEME,
  LIGHT_THEME,
  THEME_TOKEN_NAMES,
  resolveTheme,
} from '../../src/render/theme.js';
import { fitBounds } from '../../src/render/view.js';
import { benchSchemaWithPositions } from '../support/bench-schema.js';
import { createFakeGL } from '../support/fake-gl.js';
import { createTestGlyphs } from '../support/glyph-system.js';
import { smallSchema } from '../support/render-schema.js';

// 테이블 그림자 (SPEC-ENGINE-001 T-081, design.md §3.1·§3.3.3·§3.5, D-19, AC-ENG-017 (7)·AC-ENG-001).
// 보기 설정 tableShadow가 켜지면 테이블 상자 파이프라인을 같은 프로그램·같은 인스턴스 버퍼로 그림자 단계에서 한 번 먼저 그린다.
// 중간·가까이 단계만. 키가 없으면 끈다(기본값 끔은 사용자 확인 대기, T-074).

const withShadow = (schema: Schema, on: boolean | undefined): Schema => {
  const view = { names: 'logical' as const, notation: 'ie' as const, ...schema.view };
  delete (view as { tableShadow?: boolean }).tableShadow;
  return { ...schema, view: on === undefined ? view : { ...view, tableShadow: on } };
};

function setup(schema: Schema = smallSchema, theme: 'light' | 'dark' = 'light') {
  const recorder = createGLRecorder();
  const fake = createFakeGL();
  const gl = instrumentGL(fake, recorder);
  const data = createRenderData(schema, { theme: theme === 'dark' ? DARK_THEME : LIGHT_THEME });
  const renderer = createRenderer(gl, {
    data,
    glyphs: createTestGlyphs(recorder),
    recorder,
    themeName: () => theme,
  });
  const frame = (zoom = 1, x = -50, y = -50): FrameRecord =>
    renderer.frame({
      viewport: { x, y, zoom },
      cssWidth: 1280,
      cssHeight: 800,
      pixelRatio: 1,
    }) as FrameRecord;
  /** 테이블 상자 프로그램에 준 유니폼 값 목록(호출 순서) */
  const uniformCalls = (name: string): number[][] =>
    fake.log
      .filter(
        (c) =>
          c.name.startsWith('uniform') && (c.args[0] as { name?: string } | null)?.name === name,
      )
      .map((c) => c.args.slice(1) as number[]);
  const toggle = (on: boolean | undefined): void => {
    data.setSchema(withShadow(data.schema, on));
    data.refreshView();
  };
  return { fake, data, frame, uniformCalls, toggle };
}

describe('그림자 표기 설정·테마 토큰(design.md §3.5)', () => {
  it('표기 설정 shadow: 오프셋 (0, 2), 흐림 6, 퍼짐 0, 불투명도 밝음 0.10·어둠 0.26. 그림자 크기 = 8 월드 px', () => {
    expect(NOTATION.shadow).toEqual({
      offsetX: 0,
      offsetY: 2,
      blur: 6,
      spread: 0,
      opacity: { light: 0.1, dark: 0.26 },
    });
    expect(shadowExtent()).toBe(8);
  });

  it('테마 토큰 table.shadow(tableShadow): 밝음 #1E2A36, 어둠 #000000, themeTokens로 덮어쓸 수 있다', () => {
    expect(THEME_TOKEN_NAMES).toContain('tableShadow');
    expect(LIGHT_THEME.tableShadow).toEqual([0x1e / 255, 0x2a / 255, 0x36 / 255]);
    expect(DARK_THEME.tableShadow).toEqual([0, 0, 0]);
    expect(resolveTheme('light', { tableShadow: '#102030' }).tableShadow).toEqual([
      0x10 / 255,
      0x20 / 255,
      0x30 / 255,
    ]);
  });
});

describe('그림자 덮개(조각 셰이더와 같은 식의 CPU 판정)', () => {
  const box = { width: 100, height: 60, opacity: 0.16 };
  it('아래 가장자리 3 월드 px 아래 가운데는 덮개가 있고(AC-ENG-017 (7) 표본), 그림자 크기 밖은 0이다', () => {
    const below = tableShadowAlphaAt({ ...box, x: 50, y: 63 });
    expect(below).toBeGreaterThan(0.1);
    expect(below).toBeLessThanOrEqual(0.16);
    // 오프셋 (0, 2) + 흐림 6: 아래로 8 이상, 위·옆으로 6 이상 떨어지면 0
    expect(tableShadowAlphaAt({ ...box, x: 50, y: 60 + 8 })).toBe(0);
    expect(tableShadowAlphaAt({ ...box, x: 50, y: -6 + 2 })).toBe(0);
    expect(tableShadowAlphaAt({ ...box, x: -6, y: 30 })).toBe(0);
    expect(tableShadowAlphaAt({ ...box, x: 106, y: 30 })).toBe(0);
  });

  it('옮긴 사각형 안은 불투명도 그대로, 멀어질수록 줄어든다(흐림 반경 안에서 부드럽게)', () => {
    expect(tableShadowAlphaAt({ ...box, x: 50, y: 30 })).toBeCloseTo(0.16, 6);
    const near = tableShadowAlphaAt({ ...box, x: 50, y: 63 });
    const far = tableShadowAlphaAt({ ...box, x: 50, y: 66 });
    expect(far).toBeLessThan(near);
    expect(far).toBeGreaterThan(0);
  });

  it('조각 셰이더에 그림자 단계 분기가 있고 table.shadow 색 유니폼과 불투명도 유니폼을 읽는다', () => {
    expect(TABLE_BOX_FS).toContain('u_shadow');
    expect(TABLE_BOX_FS).toContain('u_shadowColor');
    expect(TABLE_BOX_FS).toContain('smoothstep');
  });
});

describe('화면 밖 생략 질의 사각형(design.md §3.3.3 "비용")', () => {
  it('expandRect는 사각형을 네 변 모두 margin만큼 넓힌다', () => {
    expect(expandRect({ minX: 0, minY: 10, maxX: 100, maxY: 50 }, 8)).toEqual({
      minX: -8,
      minY: 2,
      maxX: 108,
      maxY: 58,
    });
  });

  it('그림자를 켜면 화면 가장자리 바로 밖(그림자 크기 안) 테이블도 그린다. 끄면 그리지 않는다', () => {
    // smallSchema 테이블 하나가 화면 아래 가장자리 바로 밖(4 월드 px)에서 시작하게 화면을 둔다
    const probe = setup(withShadow(smallSchema, false));
    probe.frame();
    const firstId = probe.data.tables.idAt(0) as string;
    const r = probe.data.tables.rect(0);
    const y = r.y - 4 - 800; // 화면 아래 끝 = r.y - 4(테이블은 화면 아래 끝에서 4 월드 px 밖)
    const off = setup(withShadow(smallSchema, false));
    expect(off.frame(1, r.x - 10, y).drawnTableIds).not.toContain(firstId);
    const on = setup(withShadow(smallSchema, true));
    expect(on.frame(1, r.x - 10, y).drawnTableIds).toContain(firstId);
  });
});

describe('렌더러 그림자 단계(AC-ENG-017 (7), AC-ENG-001)', () => {
  it('끄면(shadow=off) 테이블 상자 호출 1회. 켜면 다음 프레임에 2회(같은 파이프라인), 업로드 0, 호출 ≤ 12', () => {
    const m = setup(withShadow(smallSchema, false));
    m.frame();
    expect(m.data.view.tableShadow).toBe(false);
    const off = m.frame();
    expect(off.drawCallsByPipeline['table-box']).toBe(1);
    m.toggle(true);
    expect(m.data.view.tableShadow).toBe(true);
    const on = m.frame();
    expect(on.drawCallsByPipeline['table-box']).toBe(2);
    expect(on.drawCalls).toBe(off.drawCalls + 1);
    expect(on.drawCalls).toBeLessThanOrEqual(MAX_DRAW_CALLS);
    expect(on.uploadBytes).toBe(0);
    m.toggle(false);
    const back = m.frame();
    expect(back.drawCallsByPipeline['table-box']).toBe(1);
    expect(back.uploadBytes).toBe(0);
  });

  it('켜고 끄기는 렌더링 데이터를 다시 쓰지 않는다(refreshView가 판 번호를 올리지 않고 더러운 칸이 없다)', () => {
    const m = setup(withShadow(smallSchema, undefined));
    m.frame();
    // 켬(키 없음, 기본) → 거짓(끔) → 키 없음(켬) → 참(켬): 그리기 값이 바뀐 앞의 둘만 true
    const steps = [
      [false, true],
      [undefined, true],
      [true, false],
    ] as const;
    for (const [on, changed] of steps) {
      // setSchema는 모델을 바꿀 때마다 판을 올린다(저장소 동기화의 모든 변경과 같음). 보기 설정 반영만 따로 본다
      m.data.setSchema(withShadow(m.data.schema, on));
      const version = m.data.version;
      expect(m.data.refreshView()).toBe(changed);
      expect(m.data.version).toBe(version);
      expect(m.data.view.tableShadow).toBe(on !== false);
      expect(m.frame().uploadBytes).toBe(0);
    }
  });

  it('그림자 단계는 표 층 맨 끝(글리프 뒤)에 반투명 혼합으로 그리고, 상자는 불투명하게 먼저 그린다(M9 design.md §3.3.3)', () => {
    const m = setup(withShadow(smallSchema, true));
    const frame = m.frame();
    const draws = frame.calls.filter((c) => c.kind === 'draw').map((c) => c.pipeline);
    // 마지막 그리기가 그림자 단계(같은 상자 파이프라인), 첫 상자 단계는 관계선 다음
    expect(draws.at(-1)).toBe('table-box');
    expect(draws.indexOf('table-box')).toBeLessThan(draws.indexOf('glyph'));
    const names = m.fake.log.map((c) => c.name);
    const drawAt = m.fake.log
      .map((c, i) => ({ c, i }))
      .filter(({ c }) => c.name === 'drawArraysInstanced')
      .map(({ i }) => i);
    const shadowAt = drawAt.at(-1) as number;
    // 그림자 단계 앞에서 혼합을 켜 둔 채다(마지막 enable(BLEND)가 마지막 disable(BLEND) 뒤)
    const blendCalls = m.fake.log
      .map((c, i) => ({ c, i }))
      .filter(
        ({ c, i }) =>
          i < shadowAt &&
          (c.name === 'enable' || c.name === 'disable') &&
          c.args[0] === m.fake.BLEND,
      );
    expect(blendCalls.at(-1)?.c.name).toBe('enable');
    expect(names.length).toBeGreaterThan(shadowAt);
    expect(m.uniformCalls('u_shadow').map((v) => v[0])).toEqual([0, NOTATION.shadow.opacity.light]);
    expect(m.uniformCalls('u_shadowColor').at(-1)).toEqual([...LIGHT_THEME.tableShadow]);
  });

  it('어두운 테마는 불투명도 0.26과 #000000', () => {
    const m = setup(withShadow(smallSchema, true), 'dark');
    m.frame();
    expect(m.uniformCalls('u_shadow').at(-1)?.[0]).toBeCloseTo(0.26, 6);
    expect(m.uniformCalls('u_shadowColor').at(-1)).toEqual([0, 0, 0]);
  });

  it('멀리 단계는 그림자를 그리지 않는다(켜져 있어도 상자 호출 1회)', () => {
    const m = setup(withShadow(smallSchema, true));
    expect(m.frame(0.2).drawCallsByPipeline['table-box']).toBe(1);
    expect(m.frame(0.2).lod).toBe('far');
  });

  it('AC-ENG-001: 켬에서도 같은 확대 상태의 파이프라인별 호출 수가 1,000·5,000·10,000에서 같고 ≤ 12', () => {
    const counts = [1_000, 5_000, 10_000].map((n) => {
      const data = createRenderData(withShadow(benchSchemaWithPositions(n), true));
      const recorder = createGLRecorder();
      const gl = instrumentGL(createFakeGL(), recorder);
      const renderer = createRenderer(gl, { data, glyphs: createTestGlyphs(recorder), recorder });
      const fit = fitBounds(data.bounds(), 1280, 800);
      const size = { cssWidth: 1280, cssHeight: 800, pixelRatio: 1 };
      const column = renderer.frame({
        viewport: { x: fit.x, y: fit.y, zoom: 1 },
        ...size,
      }) as FrameRecord;
      expect(column.drawCalls).toBeLessThanOrEqual(MAX_DRAW_CALLS);
      const { glyph: _glyph, ...rest } = column.drawCallsByPipeline;
      void _glyph;
      return rest;
    });
    expect(counts[0]?.['table-box']).toBe(2);
    expect(counts[1]).toEqual(counts[0]);
    expect(counts[2]).toEqual(counts[0]);
  });

  it('컨텍스트를 잃고 새 렌더러를 만들면(같은 렌더링 데이터) 그림자 단계도 그대로 그린다', () => {
    const m = setup(withShadow(smallSchema, true));
    expect(m.frame().drawCallsByPipeline['table-box']).toBe(2);
    const recorder = createGLRecorder();
    const gl = instrumentGL(createFakeGL(), recorder);
    const rebuilt = createRenderer(gl, {
      data: m.data,
      glyphs: createTestGlyphs(recorder),
      recorder,
      themeName: () => 'light',
    });
    const frame = rebuilt.frame({
      viewport: { x: -50, y: -50, zoom: 1 },
      cssWidth: 1280,
      cssHeight: 800,
      pixelRatio: 1,
    }) as FrameRecord;
    expect(frame.drawCallsByPipeline['table-box']).toBe(2);
  });
});
