import { describe, expect, it } from 'vitest';
import { createGLRecorder, instrumentGL } from '../../src/render/instrumentation.js';
import { lodBand, zoomForColumnPx } from '../../src/render/lod.js';
import { GLYPH_ROLE, GLYPH_STRIDE, type GlyphRole } from '../../src/render/render-data/glyphs.js';
import { createRenderData } from '../../src/render/render-data/index.js';
import { createRenderer } from '../../src/render/renderer.js';
import { benchSchemaWithPositions } from '../support/bench-schema.js';
import { createFakeGL } from '../support/fake-gl.js';
import { edgeSchema } from '../support/edge-schema.js';
import { createTestGlyphs } from '../support/glyph-system.js';

// T-023 LOD 세 단계 표현 (REQ-ENG-005, AC-ENG-005의 그리기 명령 기록 부분, design.md §3.3).
// 4px: 글리프 0, 헤더색 상자와 금색 키 띠. 5.5px: 글리프는 모두 헤더 이름이고 화면 9px 이상, 행은 막대.
// 12px: 키 표시(PK·FK), 이름, 타입, NN 글리프가 모두 있다. 단계가 바뀌는 프레임에 두 단계가 섞인 프레임이 없다.
// 스크린숏 비교는 브라우저 시험(e2e/lod.spec.ts)이다.

function setup() {
  const recorder = createGLRecorder();
  const fake = createFakeGL();
  const gl = instrumentGL(fake, recorder);
  const data = createRenderData(edgeSchema);
  const glyphs = createTestGlyphs(recorder);
  const renderer = createRenderer(gl, { data, glyphs, recorder });
  /** 화면 왼쪽 위 (0, 0)을 유지하고 배율만 바꿔 한 프레임 */
  const frameAt = (zoom: number) =>
    renderer.frame({
      viewport: { x: 0, y: 0, zoom },
      cssWidth: 1280,
      cssHeight: 800,
      pixelRatio: 1,
    });
  return { fake, data, frameAt };
}

const roles = (data: ReturnType<typeof setup>['data']): Set<GlyphRole> => {
  const out = new Set<GlyphRole>();
  for (let k = 0; k < data.glyphs.count; k++) out.add(data.glyphs.roleAt(k));
  return out;
};

describe('AC-ENG-005 세 단계의 그리기 명령 기록', () => {
  it('4px(멀리): 글리프는 테이블 이름뿐, 상자·관계선·이름만, 상자 셰이더는 멀리 표현(헤더색 상자 + 금색 키 띠)', () => {
    const { data, frameAt, fake } = setup();
    const before = fake.log.length;
    const frame = frameAt(zoomForColumnPx(4));
    expect(frame?.lod).toBe('far');
    expect([...roles(data)]).toEqual(['header']);
    expect(frame?.drawCallsByPipeline).toEqual({ 'table-box': 1, edge: 1, glyph: 1 });
    const bands = fake.log
      .slice(before)
      .filter((c) => c.name === 'uniform1i' && (c.args[0] as { name: string }).name === 'u_band')
      .map((c) => c.args[1]);
    expect(bands).toEqual([0]);
  });

  it('5.5px(중간): 글리프는 모두 테이블 헤더 이름이고 화면 글자 크기가 모두 9px 이상, 행은 막대로 그린다', () => {
    const { data, frameAt } = setup();
    const zoom = zoomForColumnPx(5.5);
    const frame = frameAt(zoom);
    expect(frame?.lod).toBe('middle');
    expect(data.glyphs.count).toBeGreaterThan(0);
    expect([...roles(data)]).toEqual(['header']);
    for (let k = 0; k < data.glyphs.count; k++) {
      expect(data.glyphs.sizeAt(k) * zoom).toBeGreaterThanOrEqual(9);
    }
    expect(frame?.drawCallsByPipeline.row).toBe(1);
  });

  it('12px(가까이): 이름, 타입, NN 글리프가 모두 있고 "PK"·"FK" 글자 글리프는 없다(T-069)', () => {
    const { data, frameAt } = setup();
    const frame = frameAt(zoomForColumnPx(12));
    expect(frame?.lod).toBe('near');
    expect([...roles(data)].sort()).toEqual(['header', 'name', 'nn', 'type']);
    const text = [...Array(data.glyphs.count).keys()].map((k) => data.glyphs.charAt(k)).join('');
    expect(text).not.toMatch(/PK|FK/);
    // M6a: 보기 설정 항목(둘 다 보기의 물리명·기본값·주석) 역할을 더했다. 이 데이터(보기 설정 없음, 기본값·주석 없음)에는 나오지 않는다
    expect(GLYPH_ROLE).toEqual([
      'header',
      'uq',
      'name',
      'type',
      'nn',
      'physical',
      'default',
      'comment',
      // SPEC-REL-001 M4: 관계 라벨 역할(보기 설정 relationshipLabels를 켰을 때만 나온다)
      'label',
      // SPEC-STYLE-001 M2(REQ-STY-006, plan.md §D.2): 꾸밈 밑줄·취소선 선(꾸밈 있는 컬럼에서만 나온다)
      'decoration',
      // SPEC-CANVAS-001 M2: 캔버스 물건 글(물건이 있을 때만 나온다)
      'canvas',
    ]);
  });

  it('단계가 바뀌는 프레임에 두 단계가 섞이지 않는다: 3px→13px 0.25px 간격으로 프레임마다 모든 파이프라인이 같은 단계', () => {
    const { data, frameAt, fake } = setup();
    const bandIndex = { far: 0, middle: 1, near: 2 } as const;
    let changes = 0;
    let previous = '';
    for (let px = 3; px <= 13; px += 0.25) {
      const zoom = zoomForColumnPx(px);
      const expected = lodBand(zoom);
      const before = fake.log.length;
      const frame = frameAt(zoom);
      if (previous && previous !== expected) changes++;
      previous = expected;
      expect(frame?.lod).toBe(expected);
      const bands = new Set(
        fake.log
          .slice(before)
          .filter(
            (c) => c.name === 'uniform1i' && (c.args[0] as { name: string }).name === 'u_band',
          )
          .map((c) => c.args[1]),
      );
      expect([...bands]).toEqual([bandIndex[expected]]);
      const r = roles(data);
      if (expected === 'far') {
        expect([...r].every((x) => x === 'header')).toBe(true);
        expect(frame?.drawCallsByPipeline.row).toBeUndefined();
        expect(frame?.drawCallsByPipeline.symbol).toBeUndefined();
      } else if (expected === 'middle') {
        expect([...r]).toEqual(['header']);
      } else {
        expect(r.has('name')).toBe(true);
      }
    }
    expect(changes).toBe(2);
  });

  it('멀리 단계에서 화면을 옮기거나 배율을 바꾸면 멈춘 프레임에 새 화면의 테이블 이름을 다시 만든다', () => {
    const recorder = createGLRecorder();
    const gl = instrumentGL(createFakeGL(), recorder);
    const data = createRenderData(benchSchemaWithPositions(1_000));
    const glyphs = createTestGlyphs(recorder);
    const renderer = createRenderer(gl, { data, glyphs, recorder });
    const zoom = zoomForColumnPx(4.5);
    const first = data.tables.rect(0);
    const at = (x: number, y: number, z = zoom) =>
      renderer.frame({
        viewport: { x, y, zoom: z },
        cssWidth: 1280,
        cssHeight: 800,
        pixelRatio: 1,
      });
    /** 글리프 왼쪽 위가 화면(월드) 안인 개수 */
    const inView = (x: number, y: number, z = zoom): number => {
      const a = data.glyphs.field.array;
      let n = 0;
      for (let k = 0; k < data.glyphs.count; k++) {
        if (data.glyphs.blankAt(k)) continue;
        const gx = a[k * GLYPH_STRIDE] as number;
        const gy = a[k * GLYPH_STRIDE + 1] as number;
        if (gx >= x && gx < x + 1280 / z && gy >= y && gy < y + 800 / z) n++;
      }
      return n;
    };
    at(first.x - 40, first.y - 40);
    at(first.x - 40, first.y - 40);
    expect(inView(first.x - 40, first.y - 40), 'start view').toBeGreaterThan(0);
    // 처음 화면 밖의 테이블로 옮긴 뒤 두 프레임(옮긴 프레임 + 멈춤 확인 프레임)
    let target = -1;
    for (let i = 0; i < data.tables.count; i++) {
      const r = data.tables.rect(i);
      if (r.x > first.x + 1280 / zoom || r.y > first.y + 800 / zoom) {
        target = i;
        break;
      }
    }
    expect(target, 'a table outside the first view').toBeGreaterThanOrEqual(0);
    const far = data.tables.rect(target);
    const px = far.x - 40;
    const py = far.y - 40;
    at(px, py);
    at(px, py);
    expect(inView(px, py), 'panned view').toBeGreaterThan(0);
    // 배율을 바꾼 뒤 두 프레임: 이름은 새 배율의 화면 11px(월드 11 ÷ 배율) 이하다
    const z2 = zoomForColumnPx(3);
    at(px, py, z2);
    at(px, py, z2);
    for (let k = 0; k < data.glyphs.count; k++) {
      if (!data.glyphs.blankAt(k)) expect(data.glyphs.sizeAt(k) * z2).toBeLessThanOrEqual(11.001);
    }
  });

  it('벤치마크 데이터 1,000개에서도 5.5px 글리프는 헤더 이름뿐이다', () => {
    const recorder = createGLRecorder();
    const gl = instrumentGL(createFakeGL(), recorder);
    const data = createRenderData(benchSchemaWithPositions(1_000));
    const glyphs = createTestGlyphs(recorder);
    const renderer = createRenderer(gl, { data, glyphs, recorder });
    const first = data.tables.rect(0);
    renderer.frame({
      viewport: { x: first.x - 40, y: first.y - 40, zoom: zoomForColumnPx(5.5) },
      cssWidth: 1280,
      cssHeight: 800,
      pixelRatio: 1,
    });
    expect(data.glyphs.count).toBeGreaterThan(0);
    expect([...roles(data)]).toEqual(['header']);
  });
});
