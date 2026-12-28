// 시험용 글리프 생성 묶음 (SPEC-ENGINE-001 M4 T-030).
// 가짜 래스터라이저(20×30 비트맵, 진행 폭 18) + 웹 글꼴을 정하지 않은 글꼴 흐름(대기 없이 대체 글꼴) + 멈춘 시계.
// 시계가 멈춰 있어 예산(4 ms)에 걸리지 않으므로 한 프레임에 보이는 글자를 모두 만든다(결정적).
// M1~M5 시험이 쓰던 글리프 시험판(prototype.ts)을 대신한다.
import type { GlyphRasterizer } from '../../src/render/glyph-atlas/budget.js';
import { createFontFlow } from '../../src/render/glyph-atlas/fonts.js';
import { createGlyphSystem, type GlyphSystem } from '../../src/render/glyph-atlas/instances.js';
import type { GLRecorder } from '../../src/render/instrumentation.js';

export const TEST_GLYPH_FONT = 'fake';

export interface TestGlyphOptions {
  /** 아틀라스 페이지 한 변(px). 기본 2048 */
  readonly pageSize?: number;
  /** 래스터화 한 번에 지나는 시간(ms). 기본 0(예산에 걸리지 않음) */
  readonly costMs?: number;
}

export function createTestGlyphs(
  recorder?: GLRecorder,
  options: TestGlyphOptions = {},
): GlyphSystem {
  let t = 0;
  const now = () => t;
  const rasterizer: GlyphRasterizer = {
    fontPx: 32,
    radius: 8,
    rasterize() {
      t += options.costMs ?? 0;
      return {
        data: new Uint8Array(20 * 30).fill(255, 200, 400),
        width: 20,
        height: 30,
        advance: 18,
      };
    },
  };
  const fonts = createFontFlow({
    webFont: null,
    fallbackFont: TEST_GLYPH_FONT,
    now,
    load: () => Promise.resolve(false),
  });
  return createGlyphSystem({
    rasterizer,
    fonts,
    now,
    recorder,
    ...(options.pageSize === undefined ? {} : { atlas: { pageSize: options.pageSize } }),
  });
}
