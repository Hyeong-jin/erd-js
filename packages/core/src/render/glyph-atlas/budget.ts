// 글리프 생성 프레임 예산 (SPEC-ENGINE-001 T-028, design.md §4, REQ-ENG-006·003).
// 처음 보는 글자를 래스터화 → SDF(sdf.ts) → 아틀라스(atlas.ts)에 넣는다. 한 프레임의 생성 시간이 예산(기본 4 ms)을
// 넘을 것 같으면 나머지 글자를 다음 프레임으로 넘기고 남은 글자 수를 돌려준다. 렌더러는 남은 글자가 있으면
// glyphPending을 켜 다음 프레임을 걸고, 아직 없는 글자 자리는 비워 둔다.
// 시계(now)와 래스터라이저는 밖에서 받는다: 시험은 가짜 시계, 브라우저는 performance.now와 Canvas2D(raster.ts).
// 모듈 최상위에는 상수와 함수 정의만 둔다(REQ-ENG-024).
import type { GLRecorder } from '../instrumentation.js';
import type { GlyphAtlas, GlyphBitmap } from './atlas.js';
import { SDF_CUTOFF, computeSdf, createSdfScratch } from './sdf.js';

// @MX:NOTE: [AUTO] 글리프 생성 예산 4 ms/프레임 (design.md §4, AC-ENG-006 (a)). 넘칠 것 같으면 다음 프레임으로 넘긴다
export const GLYPH_BUDGET_MS = 4;
/**
 * 안전 여유(ms): 브라우저 performance.now의 0.1 ms 눈금과, 글자 하나가 가끔 평소(약 0.15 ms)보다 길어지는 경우
 * (M4 브라우저 시험에서 한 글자 약 0.8 ms를 관측해 프레임 4.2 ms가 나옴)를 덮는다
 */
const SAFETY_MARGIN_MS = 1;

export interface GlyphRasterizer {
  /** 래스터 글자 크기(px) */
  readonly fontPx: number;
  /** SDF 거리 반경(px). 비트맵 둘레 여백과 같게 둔다 */
  readonly radius: number;
  /** 글자를 font(CSS font-family 목록)로 그린 알파 비트맵. 둘레에 radius만큼 여백이 있다 */
  rasterize(char: string, font: string): GlyphBitmap;
  /**
   * 글자 하나의 진행 폭(래스터 fontPx 기준, rasterize의 advance와 같은 값). 비트맵을 만들지 않는다.
   * 내용 맞춤 크기(table-size.ts)가 그려질 글자 폭을 잴 때 쓴다(M6a T-050)
   */
  advance?(char: string, font: string): number;
  /**
   * 글꼴·캔버스의 첫 사용 비용(글꼴 해석·첫 픽셀 읽기)을 미리 치른다. 프레임 밖(마운트, 웹 글꼴 도착 알림)에서 부른다.
   * 이 비용은 글리프 하나가 아니라 글꼴 준비라서 프레임 예산에 넣지 않는다(design.md §4 예산 4 ms, M4 결정)
   */
  warm?(font: string): void;
}

export interface GenerateResult {
  /** 이번에 만든 글자 수 */
  readonly generated: number;
  /** 예산 때문에 다음 프레임으로 넘긴 글자 수 */
  readonly pending: number;
  /** 아틀라스가 가득 차서 빈 자리로 둔 글자 수(남은 글자로 치지 않는다) */
  readonly full: number;
  readonly elapsedMs: number;
}

export interface GlyphGenerator {
  /** chars 가운데 아틀라스에 없는 글자를 예산 안에서 만든다 */
  generate(chars: readonly string[], font: string): GenerateResult;
}

export interface GlyphGeneratorOptions {
  readonly atlas: GlyphAtlas;
  readonly rasterizer: GlyphRasterizer;
  /** ms 단위 시계 */
  readonly now: () => number;
  /** 프레임 예산(ms). 기본 4. 대리 지표 수집처럼 결정적 결과가 필요한 개발 빌드는 Infinity를 쓴다 */
  readonly budgetMs?: number;
  readonly recorder?: GLRecorder | undefined;
}

// @MX:WARN: [AUTO] 글리프 예산 루프 — 메인 스레드에서 래스터화·거리 변환을 돈다. 예산 확인을 빼면 프레임이 멈춘다
// @MX:REASON: 처음 보는 한글이 화면 가득 나오면 수천 자를 한 프레임에 만들 수 있다(design.md D-6, REQ-ENG-006 첫 문장)
export function createGlyphGenerator(options: GlyphGeneratorOptions): GlyphGenerator {
  const { atlas, rasterizer, now, recorder } = options;
  const budget = options.budgetMs ?? GLYPH_BUDGET_MS;
  // 글자당 비용 추정(ms, 지수 평균). 지난 프레임에서 잰 값이 다음 프레임 첫 글자부터 예산 판단에 쓰인다
  let average = 0;
  const scratch = createSdfScratch();

  return {
    generate(chars, font) {
      const start = now();
      let attempted = 0;
      let generated = 0;
      let pending = 0;
      let full = 0;
      let atlasFull = false;
      // 이 프레임에서 가장 오래 걸린 글자 비용. 판단 기준 = max(평균, 이 프레임 최댓값)
      let frameMax = 0;
      for (const ch of chars) {
        if (atlas.get(ch)) continue;
        if (atlasFull) {
          // 첫 실패 뒤의 글자는 래스터화하지 않는다(가득 찬 페이지에 같은 크기 글자는 들어가지 않는다)
          full++;
          recorder?.recordAtlasFull();
          continue;
        }
        // 다음 글자를 시작하려면 (지난 시간 + 글자당 비용 × 2 + 안전 여유) ≤ 예산
        const hint = 2 * Math.max(average, frameMax) + SAFETY_MARGIN_MS;
        if (attempted > 0 && now() - start + hint > budget) {
          pending++;
          continue;
        }
        attempted++;
        const t0 = now();
        const bitmap = rasterizer.rasterize(ch, font);
        const data =
          bitmap.width > 0 && bitmap.height > 0
            ? computeSdf(
                bitmap.data,
                bitmap.width,
                bitmap.height,
                rasterizer.radius,
                SDF_CUTOFF,
                scratch,
              )
            : bitmap.data;
        const entry = atlas.insert(ch, { ...bitmap, data });
        const cost = now() - t0;
        frameMax = Math.max(frameMax, cost);
        average = average === 0 ? cost : average * 0.8 + cost * 0.2;
        if (!entry) {
          atlasFull = true;
          full++;
          continue;
        }
        generated++;
        recorder?.recordGlyph(ch, font);
      }
      const elapsedMs = now() - start;
      recorder?.recordGlyphTime(elapsedMs);
      return { generated, pending, full, elapsedMs };
    },
  };
}
