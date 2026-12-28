import { describe, expect, it } from 'vitest';
import { createGLRecorder, instrumentGL } from '../../src/render/instrumentation.js';
import { LINEAGE_DIM_ALPHA } from '../../src/render/lineage.js';
import { createRenderData } from '../../src/render/render-data/index.js';
import { createRenderer } from '../../src/render/renderer.js';
import { DARK_THEME, LIGHT_THEME, type ThemeTokens } from '../../src/render/theme.js';
import { createFakeGL } from '../support/fake-gl.js';
import { createTestGlyphs } from '../support/glyph-system.js';
import { smallSchema } from '../support/render-schema.js';

// 렌더러의 테마 색과 계보 조명 유니폼 (SPEC-ENGINE-001 T-052·T-053, design.md §3.5, REQ-ENG-017·018).
// 색은 렌더링 데이터의 지금 테마(data.theme)에서 프레임마다 읽는다. 글리프 아틀라스는 테마와 무관하다.

function setup() {
  const recorder = createGLRecorder();
  const fake = createFakeGL();
  const gl = instrumentGL(fake, recorder);
  const data = createRenderData(smallSchema);
  const renderer = createRenderer(gl, { data, glyphs: createTestGlyphs(recorder), recorder });
  const frame = () =>
    renderer.frame({
      viewport: { x: -50, y: -50, zoom: 1 },
      cssWidth: 1280,
      cssHeight: 800,
      pixelRatio: 1,
    });
  /** 마지막으로 그 이름의 유니폼에 준 값 */
  const uniform = (name: string): number[] | undefined => {
    const calls = fake.log.filter(
      (c) => c.name.startsWith('uniform') && (c.args[0] as { name?: string } | null)?.name === name,
    );
    return calls.at(-1)?.args.slice(1) as number[] | undefined;
  };
  return { fake, data, frame, uniform };
}

const rgb = (t: ThemeTokens, key: keyof ThemeTokens) => [...t[key]];

describe('테마 색', () => {
  it('배경·상자·행·관계선 색은 지금 테마 토큰이다(밝은 → 어두운)', () => {
    const m = setup();
    m.frame();
    expect(m.fake.calls('clearColor').at(-1)?.args.slice(0, 3)).toEqual(
      rgb(LIGHT_THEME, 'canvasBg'),
    );
    expect(m.uniform('u_body')).toEqual(rgb(LIGHT_THEME, 'tableBody'));
    m.data.setTheme(DARK_THEME);
    m.frame();
    expect(m.fake.calls('clearColor').at(-1)?.args.slice(0, 3)).toEqual(
      rgb(DARK_THEME, 'canvasBg'),
    );
    expect(m.uniform('u_body')).toEqual(rgb(DARK_THEME, 'tableBody'));
    // T-079(design.md §3.3.3, D-18): 테이블 테두리는 인스턴스 머리색으로 그려 테마 table.border를 유니폼으로 올리지 않는다
    expect(m.uniform('u_border')).toBeUndefined();
    expect(m.uniform('u_divider')).toEqual(rgb(DARK_THEME, 'rowDivider'));
    expect(m.uniform('u_color')).toEqual(rgb(DARK_THEME, 'relLine'));
  });

  it('테마를 바꿔도 글리프 아틀라스 텍스처를 다시 만들지 않는다(새 텍스처 0)', () => {
    const m = setup();
    m.frame();
    const textures = m.fake.calls('createTexture').length;
    m.data.setTheme(DARK_THEME);
    m.frame();
    expect(m.fake.calls('createTexture').length).toBe(textures);
  });
});

describe('PK 영역 색(T-069, design.md §3.3.1·§3.5)', () => {
  it('행 셰이더는 PK 영역 바탕(pkArea.fill)과 구분선(pkArea.divider) 색을 지금 테마에서 받는다(밝은 → 어두운)', () => {
    const m = setup();
    m.frame();
    expect(m.uniform('u_pkFill')).toEqual(rgb(LIGHT_THEME, 'pkAreaFill'));
    expect(m.uniform('u_pkDivider')).toEqual(rgb(LIGHT_THEME, 'pkAreaDivider'));
    m.data.setTheme(DARK_THEME);
    m.frame();
    expect(m.uniform('u_pkFill')).toEqual(rgb(DARK_THEME, 'pkAreaFill'));
    expect(m.uniform('u_pkDivider')).toEqual(rgb(DARK_THEME, 'pkAreaDivider'));
  });

  it("키 표시('pk')를 숨겨도 PK 영역 바탕·구분선은 그대로 그린다(예전 키 표시 사각형 유니폼 u_keys는 없다)", () => {
    const recorder = createGLRecorder();
    const fake = createFakeGL();
    const data = createRenderData({
      ...smallSchema,
      view: { names: 'logical', notation: 'ie', visibleFields: ['type'] },
    });
    createRenderer(instrumentGL(fake, recorder), {
      data,
      glyphs: createTestGlyphs(recorder),
      recorder,
    }).frame({
      viewport: { x: -50, y: -50, zoom: 1 },
      cssWidth: 1280,
      cssHeight: 800,
      pixelRatio: 1,
    });
    const named = (name: string) =>
      fake.log.filter(
        (c) =>
          c.name.startsWith('uniform') && (c.args[0] as { name?: string } | null)?.name === name,
      );
    expect(named('u_keys')).toEqual([]);
    expect(named('u_pkFill').at(-1)?.args.slice(1)).toEqual(rgb(LIGHT_THEME, 'pkAreaFill'));
    expect(data.pkArea(data.tables.indexOf('member'))).not.toBeNull();
  });
});

describe('계보 조명 유니폼', () => {
  it('관계선 셰이더는 강조색(rel.active)과 흐림 비율 40%를 받는다. 행 셰이더도 강조색을 받는다', () => {
    const m = setup();
    m.frame();
    expect(m.uniform('u_active')).toEqual(rgb(LIGHT_THEME, 'relActive'));
    expect(m.uniform('u_dim')).toEqual([LINEAGE_DIM_ALPHA]);
    expect(m.uniform('u_rowActive')).toEqual(rgb(LIGHT_THEME, 'relActive'));
  });
});
