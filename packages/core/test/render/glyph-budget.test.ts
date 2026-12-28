import { describe, expect, it } from 'vitest';
import { createGlyphAtlas } from '../../src/render/glyph-atlas/atlas.js';
import {
  GLYPH_BUDGET_MS,
  createGlyphGenerator,
  type GlyphRasterizer,
} from '../../src/render/glyph-atlas/budget.js';
import { createGLRecorder } from '../../src/render/instrumentation.js';

// T-028 프레임 예산 4 ms (REQ-ENG-006·003, design.md §4).
// 처음 보는 글자를 래스터화 → SDF → 아틀라스에 넣는다. 한 프레임의 생성 시간이 예산을 넘지 않게
// 넘칠 것 같으면 나머지 글자를 다음 프레임으로 넘기고 "남은 글자 수"를 돌려준다(렌더러가 glyphPending을 켠다).
// 시계는 가짜(now)를 넣는다: 래스터화 한 번에 1 ms가 지난다.

function fakeClock() {
  let t = 0;
  return { now: () => t, advance: (ms: number) => (t += ms) };
}

function fakeRasterizer(clock: ReturnType<typeof fakeClock>, costMs = 1) {
  const drawn: { char: string; font: string }[] = [];
  const rasterizer: GlyphRasterizer = {
    fontPx: 32,
    radius: 8,
    rasterize(char, font) {
      clock.advance(costMs);
      drawn.push({ char, font });
      if (char === ' ') return { data: new Uint8Array(0), width: 0, height: 0, advance: 9 };
      const data = new Uint8Array(12 * 12);
      data.fill(255, 4 * 12, 8 * 12); // 가운데 가로 띠
      return { data, width: 12, height: 12, advance: 10 };
    },
  };
  return { rasterizer, drawn };
}

describe('글리프 생성 예산', () => {
  it('기본 예산은 프레임당 4 ms다', () => {
    expect(GLYPH_BUDGET_MS).toBe(4);
  });

  it('예산 안에서만 만들고 나머지는 남은 글자로 돌려준다(한 프레임 생성 시간 ≤ 4 ms)', () => {
    const clock = fakeClock();
    const { rasterizer, drawn } = fakeRasterizer(clock);
    const atlas = createGlyphAtlas({ pageSize: 256 });
    const generator = createGlyphGenerator({ atlas, rasterizer, now: clock.now });
    const result = generator.generate([...'가나다라마바사'], 'web-font');
    // 다음 글자를 시작하려면 (지난 시간 + 글자당 비용 × 2 + 안전 여유 1 ms) ≤ 4 ms여야 한다: 1 ms × 2자
    expect(result.generated).toBe(2);
    expect(result.pending).toBe(5);
    expect(result.elapsedMs).toBeLessThanOrEqual(GLYPH_BUDGET_MS);
    expect(drawn.map((d) => d.char).join('')).toBe('가나');
    expect(atlas.count).toBe(2);
  });

  it('다음 프레임에는 이미 만든 글자를 건너뛰고 남은 글자를 이어서 만든다', () => {
    const clock = fakeClock();
    const { rasterizer, drawn } = fakeRasterizer(clock);
    const atlas = createGlyphAtlas({ pageSize: 256 });
    const generator = createGlyphGenerator({ atlas, rasterizer, now: clock.now });
    const chars = [...'가나다라마바사'];
    generator.generate(chars, 'web-font');
    expect(generator.generate(chars, 'web-font')).toMatchObject({ generated: 2, pending: 3 });
    expect(generator.generate(chars, 'web-font')).toMatchObject({ generated: 2, pending: 1 });
    expect(generator.generate(chars, 'web-font')).toMatchObject({ generated: 1, pending: 0 });
    expect(drawn.map((d) => d.char).join('')).toBe('가나다라마바사');
  });

  it('이 프레임에서 가장 오래 걸린 글자를 기준으로 남은 예산을 판단한다(한 번 느린 글자 뒤에는 일찍 멈춘다)', () => {
    let t = 0;
    const costs = [0.2, 1.5, 0.2, 0.2, 0.2, 0.2];
    let n = 0;
    const rasterizer: GlyphRasterizer = {
      fontPx: 32,
      radius: 8,
      rasterize() {
        t += costs[n++] ?? 0.2;
        return { data: new Uint8Array(4), width: 2, height: 2, advance: 2 };
      },
    };
    const atlas = createGlyphAtlas({ pageSize: 64 });
    const generator = createGlyphGenerator({ atlas, rasterizer, now: () => t });
    const result = generator.generate([...'abcdef'], 'f');
    // 0.2 + 1.5 = 1.7 지난 뒤 다음 글자: 1.7 + 1.5 × 2 > 4 → 멈춤
    expect(result.generated).toBe(2);
    expect(result.elapsedMs).toBeLessThanOrEqual(4);
  });

  it('글자 하나가 예산보다 오래 걸려도 프레임마다 최소 한 글자는 만든다(진행 보장)', () => {
    const clock = fakeClock();
    const { rasterizer } = fakeRasterizer(clock, 10);
    const atlas = createGlyphAtlas({ pageSize: 256 });
    const generator = createGlyphGenerator({ atlas, rasterizer, now: clock.now });
    expect(generator.generate(['가', '나'], 'f')).toMatchObject({ generated: 1, pending: 1 });
    expect(generator.generate(['가', '나'], 'f')).toMatchObject({ generated: 1, pending: 0 });
  });

  it('지난 프레임에서 잰 글자당 비용으로 다음 프레임의 첫 글자부터 예산을 지킨다', () => {
    const clock = fakeClock();
    const { rasterizer } = fakeRasterizer(clock, 3);
    const atlas = createGlyphAtlas({ pageSize: 256 });
    const generator = createGlyphGenerator({ atlas, rasterizer, now: clock.now });
    // 첫 글자 3 ms → 두 번째는 3 + 3 > 4라 다음 프레임
    expect(generator.generate([...'가나다'], 'f')).toMatchObject({ generated: 1, pending: 2 });
    expect(generator.generate([...'가나다'], 'f').elapsedMs).toBeLessThanOrEqual(4);
  });

  it('만든 글리프는 SDF로 바꿔 넣는다(띠 안은 경계값보다 크고, 띠에서 4픽셀 떨어진 곳은 거리만큼 작다)', () => {
    const clock = fakeClock();
    const { rasterizer } = fakeRasterizer(clock, 0);
    const atlas = createGlyphAtlas({ pageSize: 256, padding: 0 });
    createGlyphGenerator({ atlas, rasterizer, now: clock.now }).generate(['가'], 'f');
    const [upload] = atlas.takeUploads();
    if (!upload) throw new Error('no upload');
    expect(upload.data[0]).toBe(64); // 맨 위 왼쪽: 띠(4행)까지 거리 4 → 255 − 255 × (4/8 + 0.25)
    expect(upload.data[6 * 12 + 6]).toBeGreaterThan(191); // 띠 안 → 경계값보다 큼
    expect(atlas.get('가')).toMatchObject({ advance: 10, width: 12, height: 12 });
  });

  it('만든 글리프마다 생성 글꼴 이름과 프레임 생성 시간을 계측한다', () => {
    const clock = fakeClock();
    const { rasterizer } = fakeRasterizer(clock);
    const recorder = createGLRecorder();
    const atlas = createGlyphAtlas({ pageSize: 256 });
    const generator = createGlyphGenerator({ atlas, rasterizer, now: clock.now, recorder });
    recorder.beginFrame();
    generator.generate(['가', '나'], 'fallback-font');
    const frame = recorder.endFrame();
    expect(frame.glyphsGenerated).toEqual([
      { char: '가', font: 'fallback-font' },
      { char: '나', font: 'fallback-font' },
    ]);
    expect(frame.glyphGenMs).toBe(2);
  });

  it('픽셀 없는 글자(공백)는 자리 없이 진행 폭만 기억한다', () => {
    const clock = fakeClock();
    const { rasterizer } = fakeRasterizer(clock, 0);
    const atlas = createGlyphAtlas({ pageSize: 256 });
    createGlyphGenerator({ atlas, rasterizer, now: clock.now }).generate([' '], 'f');
    expect(atlas.get(' ')).toMatchObject({ empty: true, advance: 9 });
  });

  it('아틀라스가 가득 차면 남은 글자는 래스터화하지 않고 빈 자리(가득 참)로 둔다 — 남은 글자로 치지 않는다', () => {
    const clock = fakeClock();
    const { rasterizer, drawn } = fakeRasterizer(clock, 0);
    const recorder = createGLRecorder();
    // 24×24 페이지 1장 → 12×12 글리프 4자(여백 0)
    const atlas = createGlyphAtlas({ pageSize: 24, padding: 0, maxPages: 1, recorder });
    const generator = createGlyphGenerator({ atlas, rasterizer, now: clock.now, recorder });
    recorder.beginFrame();
    atlas.markVisible([]);
    const result = generator.generate([...'가나다라마바'], 'f');
    expect(result).toMatchObject({ generated: 4, pending: 0, full: 2 });
    expect(drawn).toHaveLength(5); // '마'에서 가득 참을 알고 '바'는 래스터화하지 않음
    expect(recorder.endFrame().atlasFull).toBe(2);
  });
});
