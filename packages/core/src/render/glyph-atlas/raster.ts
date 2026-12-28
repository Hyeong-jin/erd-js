// Canvas2D 글리프 래스터라이저 (SPEC-ENGINE-001 T-030, design.md §4).
// 메인 스레드 Canvas2D로 글자를 그리고 알파 채널만 뽑는다. SDF 변환은 budget.ts가 sdf.ts로 한다.
// 비트맵 너비는 글자 진행 폭에 맞추고(가변 너비 선반 배치), 높이는 고정이다. 둘레 여백(6px)은 SDF 값이 0으로
// 떨어지는 거리(반경 8 × (1 − 0.25) = 6)와 같다.
// 래스터 크기 32px는 M4 T-031에서 정했다(design.md §4: 한글 획 품질과 페이지 용량의 절충).
// 마운트 뒤에만 만든다(REQ-ENG-024). 모듈 최상위에는 상수와 함수 정의만 둔다.
import type { GlyphRasterizer } from './budget.js';

// @MX:NOTE: [AUTO] 래스터 32px·여백 6px·SDF 반경 8px (design.md §4, B-3 결정). 바꾸면 아틀라스 실제 용량과 스크린숏 기준 이미지가 바뀐다
export const GLYPH_RASTER_PX = 32;
export const GLYPH_SDF_BUFFER = 6;
export const GLYPH_SDF_RADIUS = 8;

/**
 * 데우기 글자: 한글·라틴·한자·이모지. 웹 글꼴에 없는 문자 체계는 브라우저가 대체 글꼴을 찾아 불러오는데, 그 첫 사용이
 * 한 글리프에 십수 ms가 걸려(M4 측정: 한자 첫 글자 약 20 ms) 프레임 예산을 넘기므로 미리 치른다.
 * 그 밖의 문자 체계(아랍·태국 문자 등)는 첫 글자에서 이 비용이 남는다(progress.md M4 잔여 위험)
 */
const WARM_CHARS = ['가', 'A', '一', '😀'] as const;

export interface CanvasRasterizerOptions {
  readonly fontPx?: number;
  readonly buffer?: number;
  readonly radius?: number;
}

/** 문서의 Canvas2D로 글자를 그리는 래스터라이저 */
export function createCanvasRasterizer(
  doc: Document,
  options: CanvasRasterizerOptions = {},
): GlyphRasterizer {
  const fontPx = options.fontPx ?? GLYPH_RASTER_PX;
  const buffer = options.buffer ?? GLYPH_SDF_BUFFER;
  const radius = options.radius ?? GLYPH_SDF_RADIUS;
  const height = Math.ceil(fontPx * 1.25) + buffer * 2;
  // 이모지 같은 넓은 글자도 담는 최대 너비
  const maxWidth = fontPx * 2 + buffer * 2;
  const canvas = doc.createElement('canvas');
  canvas.width = maxWidth;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('glyph rasterizer: 2d canvas context is unavailable');
  return {
    fontPx,
    radius,
    warm(font) {
      // 문자 체계마다 한 글자를 그리고 픽셀 하나를 읽는다: 글꼴(대체 글꼴 포함) 해석과 캔버스 읽기 준비가 이때 끝난다
      ctx.font = `${fontPx}px ${font}`;
      ctx.clearRect(0, 0, maxWidth, height);
      ctx.fillStyle = '#fff';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      for (const ch of WARM_CHARS) ctx.fillText(ch, buffer, height / 2);
      ctx.getImageData(0, 0, 1, 1);
    },
    advance(char, font) {
      ctx.font = `${fontPx}px ${font}`;
      return ctx.measureText(char).width;
    },
    rasterize(char, font) {
      ctx.font = `${fontPx}px ${font}`;
      const advance = ctx.measureText(char).width;
      if (char.trim() === '') return { data: new Uint8Array(0), width: 0, height: 0, advance };
      const width = Math.min(maxWidth, Math.ceil(advance) + buffer * 2);
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = '#fff';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.fillText(char, buffer, height / 2);
      const rgba = ctx.getImageData(0, 0, width, height).data;
      const data = new Uint8Array(width * height);
      for (let i = 0; i < data.length; i++) data[i] = rgba[i * 4 + 3] as number;
      return { data, width, height, advance };
    },
  };
}
