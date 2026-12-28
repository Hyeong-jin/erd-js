import { expect, test } from './support/fixtures.js';
import type { AtlasStats, GlyphFrameRecord, MountFonts } from './support/harness-types.js';
import {
  GLYPH_POSITION_COUNT,
  expectedGlyphChars,
  glyphPosition,
} from '../test/support/glyph-schema.js';

// AC-ENG-006 동적 SDF 글리프와 글꼴 대기 (REQ-ENG-006, T-031).
// Given 처음 보는 한글 10,000·한자 500·이모지 50자가 논리명에 든 데이터(test/support/glyph-schema.ts).
//       위치 P1~P6은 각각 서로 다른 글자 2,000자 이하, 여섯 곳을 합치면 10,550자. P0은 200자 이하.
//       웹 글꼴은 시험 글꼴 서버(e2e/support/site.ts)가 내주며 응답 지연·실패를 정한다. 대기 시간 상한은 기본값(3초).
//       t = 0은 마운트(createErd 호출) 시점.
// When/Then (a)~(c)는 acceptance.md AC-ENG-006 그대로다. 기록은 GL 계측 래퍼의 프레임 기록(글리프 생성 수·생성 글꼴·
// 생성 시간·glyphPending·아틀라스 비우기)이다. 프레임 시각 판정의 ±1프레임은 20 ms로 둔다.

const FRAME_TOLERANCE_MS = 20;

interface Visit {
  readonly k: number;
  readonly settledFrames: number;
  readonly timeline: GlyphFrameRecord[];
  readonly chars: string[];
  readonly bits: number;
}

interface VisitsResult {
  readonly out: Visit[];
  readonly fonts: MountFonts;
  readonly atlas: AtlasStats;
  readonly fontState: string;
}

test('AC-ENG-006 (a): P1~P6 방문 — 프레임당 생성 ≤ 4 ms, 대기가 꺼진 프레임의 글자 누락 0, 웹 글꼴 전 생성 0', async ({
  harness,
}) => {
  test.setTimeout(300_000);
  const positions = Array.from({ length: GLYPH_POSITION_COUNT }, (_, i) => glyphPosition(i + 1));
  // 화면 위치 목록은 JSON 문자열로 넘긴다(Playwright 인자 타입 전개가 TS2589로 너무 깊어지는 것을 피함)
  const visits: VisitsResult = await harness.evaluate(async (json) => {
    const views = JSON.parse(json) as { x: number; y: number; zoom: number }[];
    const h = window.erdHarness;
    await h.mount({ tables: 0, fixture: 'glyphs' });
    await h.settle();
    const fonts = h.mountFonts();
    const out: Visit[] = [];
    for (const [i, view] of views.entries()) {
      const from = h.frameCount() > 0 ? h.lastFrame().index + 1 : 1;
      h.setViewport(view);
      const settledFrames = await h.settle();
      out.push({
        k: i + 1,
        settledFrames,
        timeline: h.glyphTimeline(from),
        chars: h.glyphChars(),
        bits: h.schedulerBits(),
      });
    }
    return { out, fonts, atlas: h.atlasStats(), fontState: h.fontState() };
  }, JSON.stringify(positions));

  expect(visits.fontState).toBe('web');
  let maxGenMs = 0;
  let totalGenerated = 0;
  for (const v of visits.out) {
    const expected = expectedGlyphChars(v.k);
    const generated = v.timeline.reduce((n, f) => n + f.generated, 0);
    const genFrames = v.timeline.filter((f) => f.generated > 0).length;
    const worst = Math.max(...v.timeline.map((f) => f.genMs));
    maxGenMs = Math.max(maxGenMs, worst);
    totalGenerated += generated;
    console.log(
      `[AC-ENG-006a] P${v.k} visible=${expected.size} frames=${v.timeline.length} genFrames=${genFrames} generated=${generated} maxGenMs=${worst.toFixed(2)} drawnChars=${v.chars.length} atlasFull=${v.timeline.reduce((n, f) => n + f.atlasFull, 0)}`,
    );
    const over = v.timeline
      .map((f, i) => ({ i, t: Math.round(f.t), generated: f.generated, genMs: f.genMs }))
      .filter((f) => f.genMs > 4);
    if (over.length > 0)
      console.log(`[AC-ENG-006a] P${v.k} over-budget frames=${JSON.stringify(over)}`);
    expect(v.bits).toBe(0);
    // 프레임당 글리프 생성 시간 4 ms 이하
    for (const f of v.timeline) expect(f.genMs).toBeLessThanOrEqual(4);
    // 아직 만들지 않은 글자 자리는 비어 있다가(대기 켜짐) 생성 뒤 채워진다: 여러 프레임에 나눠 만든다
    expect(genFrames).toBeGreaterThan(1);
    expect(v.timeline.some((f) => f.pending === true)).toBe(true);
    // 대기가 꺼진 프레임의 글리프 인스턴스 글자 집합 = 그 위치에서 보여야 할 글자 집합(누락 0)
    expect(v.timeline[v.timeline.length - 1]?.pending).toBe(false);
    expect(new Set(v.chars)).toEqual(expected);
    expect(v.timeline.reduce((n, f) => n + f.atlasFull, 0)).toBe(0);
    // 웹 글꼴 로딩이 끝나기 전 생성 0: 모든 글리프가 웹 글꼴로 만들어졌다(대체 글꼴은 3초 상한 전에 쓰이지 않는다)
    for (const f of v.timeline) for (const font of f.fonts) expect(font).toBe(visits.fonts.web);
  }
  console.log(
    `[AC-ENG-006a] total generated=${totalGenerated} maxGenMs=${maxGenMs.toFixed(2)} atlas=${JSON.stringify(visits.atlas)}`,
  );
});

test('AC-ENG-006 (b)·(c): 웹 글꼴 10초 지연 — 3초까지 생성 0, 그 뒤 대체 글꼴, 5초 전 누락 0, 도착 뒤 비우고 웹 글꼴로 재생성', async ({
  harness,
}) => {
  test.setTimeout(120_000);
  const run = await harness.evaluate(async (p0) => {
    const h = window.erdHarness;
    await h.mount({ tables: 0, fixture: 'glyphs', font: { delayMs: 10_000 }, viewport: p0 });
    const mountedAt = performance.now();
    // (b) 대체 글꼴로 대기가 꺼지는 첫 프레임을 찾는다(매 rAF 확인)
    let firstSettled: { t: number; chars: string[] } | null = null;
    while (performance.now() - mountedAt < 9_000) {
      await new Promise<void>((r) => requestAnimationFrame(() => r()));
      if (!firstSettled && h.fontState() === 'fallback' && h.schedulerBits() === 0) {
        firstSettled = { t: performance.now() - mountedAt, chars: h.glyphChars() };
      }
      if (firstSettled) break;
    }
    const fallbackFrames = h.frameCount() > 0 ? h.lastFrame().index : 0;
    // (c) 웹 글꼴 도착(약 10초)과 재생성
    await h.waitForFont(5_000).catch(() => '');
    while (h.fontState() !== 'web' && performance.now() - mountedAt < 20_000) {
      await new Promise((r) => setTimeout(r, 20));
    }
    const arrivedAt = performance.now() - mountedAt;
    await h.settle();
    return {
      fonts: h.mountFonts(),
      firstSettled,
      fallbackFrames,
      arrivedAt,
      timeline: h.glyphTimeline(),
      finalChars: h.glyphChars(),
      fontState: h.fontState(),
      bits: h.schedulerBits(),
    };
  }, glyphPosition(0));

  const expected = expectedGlyphChars(0);
  const { timeline, fonts } = run;
  const before3 = timeline.filter((f) => f.t < 3_000 - FRAME_TOLERANCE_MS);
  const generatedBefore3 = before3.reduce((n, f) => n + f.generated, 0);
  const between = timeline.filter((f) => f.t >= 3_000 - FRAME_TOLERANCE_MS && f.t < 10_000);
  const clearFrame = timeline.find((f) => f.cleared > 0);
  console.log(
    `[AC-ENG-006b] frames<3s=${before3.length} generated<3s=${generatedBefore3} generated[3s,10s)=${between.reduce((n, f) => n + f.generated, 0)} fonts[3s,10s)=${JSON.stringify([...new Set(between.flatMap((f) => f.fonts))])} firstSettled.t=${run.firstSettled?.t.toFixed(0)} chars=${run.firstSettled?.chars.length}/${expected.size}`,
  );
  console.log(
    `[AC-ENG-006c] arrivedAt=${run.arrivedAt.toFixed(0)} clear.t=${clearFrame?.t.toFixed(0)} afterClearFonts=${JSON.stringify([...new Set(timeline.filter((f) => clearFrame && f.t >= clearFrame.t).flatMap((f) => f.fonts))])} finalChars=${run.finalChars.length}/${expected.size} fontState=${run.fontState}`,
  );
  // (b) t = 0 ~ 3초(±1프레임) 생성 0
  expect(before3.length).toBeGreaterThan(0);
  expect(generatedBefore3).toBe(0);
  for (const f of timeline.filter((g) => g.generated > 0)) {
    expect(f.t).toBeGreaterThanOrEqual(3_000 - FRAME_TOLERANCE_MS);
  }
  // t = 3초 ~ 도착 전: 생성 ≥ 1, 모두 대체 글꼴
  expect(between.reduce((n, f) => n + f.generated, 0)).toBeGreaterThanOrEqual(1);
  for (const f of between) for (const font of f.fonts) expect(font).toBe(fonts.fallback);
  // t = 5초 전에 대기가 꺼진 프레임이 있고, 그 프레임의 글자 집합 = P0에서 보여야 할 글자 집합
  expect(run.firstSettled).not.toBeNull();
  expect(run.firstSettled?.t ?? Infinity).toBeLessThan(5_000);
  expect(new Set(run.firstSettled?.chars)).toEqual(expected);
  // (c) 웹 글꼴 도착 뒤 아틀라스를 비우고, 다음에 대기가 꺼진 프레임의 글리프가 모두 웹 글꼴로 만들어져 있다
  expect(run.fontState).toBe('web');
  expect(run.arrivedAt).toBeGreaterThanOrEqual(10_000 - FRAME_TOLERANCE_MS);
  expect(clearFrame).toBeDefined();
  expect(clearFrame?.t ?? 0).toBeGreaterThanOrEqual(10_000 - FRAME_TOLERANCE_MS);
  const afterClear = timeline.filter((f) => clearFrame && f.t >= clearFrame.t);
  expect(afterClear.reduce((n, f) => n + f.generated, 0)).toBeGreaterThanOrEqual(expected.size - 1);
  for (const f of afterClear) for (const font of f.fonts) expect(font).toBe(fonts.web);
  expect(run.bits).toBe(0);
  expect(new Set(run.finalChars)).toEqual(expected);
});

test('AC-ENG-006 (b′): 웹 글꼴 요청 실패(HTTP 404) — 3초까지 생성 0, 5초 전 대체 글꼴로 누락 0, 15초까지 비우기 없음', async ({
  harness,
}) => {
  test.setTimeout(120_000);
  const run = await harness.evaluate(async (p0) => {
    const h = window.erdHarness;
    await h.mount({ tables: 0, fixture: 'glyphs', font: { fail: true }, viewport: p0 });
    const mountedAt = performance.now();
    let firstSettled: { t: number; chars: string[] } | null = null;
    while (performance.now() - mountedAt < 15_000) {
      await new Promise<void>((r) => requestAnimationFrame(() => r()));
      if (!firstSettled && h.fontState() === 'fallback' && h.schedulerBits() === 0) {
        firstSettled = { t: performance.now() - mountedAt, chars: h.glyphChars() };
      }
    }
    return {
      fonts: h.mountFonts(),
      firstSettled,
      timeline: h.glyphTimeline(),
      finalChars: h.glyphChars(),
      fontState: h.fontState(),
      elapsed: performance.now() - mountedAt,
    };
  }, glyphPosition(0));
  const expected = expectedGlyphChars(0);
  const { timeline, fonts } = run;
  const before3 = timeline.filter((f) => f.t < 3_000 - FRAME_TOLERANCE_MS);
  console.log(
    `[AC-ENG-006b'] elapsed=${run.elapsed.toFixed(0)} frames=${timeline.length} frames<3s=${before3.length} generated<3s=${before3.reduce((n, f) => n + f.generated, 0)} firstSettled.t=${run.firstSettled?.t.toFixed(0)} chars=${run.firstSettled?.chars.length}/${expected.size} cleared=${timeline.reduce((n, f) => n + f.cleared, 0)} fonts=${JSON.stringify([...new Set(timeline.flatMap((f) => f.fonts))])} fontState=${run.fontState}`,
  );
  expect(run.elapsed).toBeGreaterThanOrEqual(15_000);
  expect(before3.length).toBeGreaterThan(0);
  expect(before3.reduce((n, f) => n + f.generated, 0)).toBe(0);
  for (const f of timeline.filter((g) => g.generated > 0)) {
    expect(f.t).toBeGreaterThanOrEqual(3_000 - FRAME_TOLERANCE_MS);
  }
  expect(run.firstSettled?.t ?? Infinity).toBeLessThan(5_000);
  expect(new Set(run.firstSettled?.chars)).toEqual(expected);
  expect(timeline.reduce((n, f) => n + f.cleared, 0)).toBe(0);
  for (const f of timeline) for (const font of f.fonts) expect(font).toBe(fonts.fallback);
  expect(run.fontState).toBe('fallback');
  expect(new Set(run.finalChars)).toEqual(expected);
});

test('AC-ENG-006 보조: 한글 래스터 32px의 아틀라스 실제 용량(페이지당 글자 수) 측정', async ({
  harness,
}) => {
  test.setTimeout(120_000);
  // P1·P2(한글만)를 차례로 보면 첫 페이지가 한글로 가득 찬다. 그 페이지의 글자 수가 한글 기준 실제 용량이다
  const stats = await harness.evaluate(async () => {
    const h = window.erdHarness;
    await h.mount({ tables: 0, fixture: 'glyphs', glyphBudgetMs: Number.POSITIVE_INFINITY });
    await h.waitForFont();
    const out = [];
    for (const x of [-20, 3_980]) {
      h.setViewport({ x, y: -20, zoom: 0.76 });
      await h.settle();
      out.push(h.atlasStats());
    }
    return out;
  });
  const [afterP1, afterP2] = stats;
  if (!afterP1 || !afterP2) throw new Error('missing stats');
  console.log(
    `[AC-ENG-006 capacity] afterP1=${JSON.stringify(afterP1.pages)} afterP2=${JSON.stringify(afterP2.pages)} pageSize=${afterP2.pageSize}`,
  );
  expect(afterP2.pages.length).toBeGreaterThanOrEqual(2);
  // 첫 페이지는 가득 찼다(쓴 높이가 페이지 높이에 가깝다)
  const first = afterP2.pages[0];
  expect(first?.usedHeight ?? 0).toBeGreaterThan(afterP2.pageSize - 60);
  // 화면 하나(2,000자 이하)는 페이지 상한 4장 안에 들어간다
  expect((first?.glyphs ?? 0) * 4).toBeGreaterThan(2_000);
});
