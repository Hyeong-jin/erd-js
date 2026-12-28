import { expect, test } from './support/fixtures.js';
import { decodePng } from './support/png.js';
import { captureEngine } from './support/screenshot-compare.js';

// M6b T-056 오버레이 지원 API의 브라우저 확인 (design.md §8.1, AC-ENG-021의 해당 행 — 최종 판정은 M7):
//  - drawOverview(rect): 축소 그림은 지정 영역 안에만 그려진다(영역 밖 픽셀 변화 0, 영역 안은 바뀜). null이면 멈춘다.
//  - getNameRect: 이름 사각형이 그려진 글자(글리프 펜 범위)와 1px 이내로 일치한다.
// 가짜 GL 단위 시험은 셰이더를 컴파일하지도 픽셀을 그리지도 않으므로 실제 WebGL2로 한 번 확인한다.

const REGION = { x: 900, y: 560, width: 300, height: 180 };

test('drawOverview: 지정 영역 안에만 그리고 영역 밖 픽셀은 그대로, null이면 멈춘다', async ({
  harness: page,
}) => {
  test.setTimeout(120_000);
  await page.evaluate(async () => {
    const h = window.erdHarness;
    await h.mount({ tables: 1_000 });
    await h.waitForFont();
    h.columnZoom();
    await h.settle();
  });
  const before = decodePng(await captureEngine(page));
  const frame = await page.evaluate(async (r) => {
    const h = window.erdHarness;
    h.drawOverview(r);
    await h.settle();
    return h.lastFrame();
  }, REGION);
  const after = decodePng(await captureEngine(page));
  let outside = 0;
  let inside = 0;
  for (let y = 0; y < after.height; y++) {
    for (let x = 0; x < after.width; x++) {
      const k = (y * after.width + x) * 4;
      const changed =
        after.data[k] !== before.data[k] ||
        after.data[k + 1] !== before.data[k + 1] ||
        after.data[k + 2] !== before.data[k + 2];
      const within =
        x >= REGION.x &&
        x < REGION.x + REGION.width &&
        y >= REGION.y &&
        y < REGION.y + REGION.height;
      if (changed && within) inside++;
      if (changed && !within) outside++;
    }
  }
  console.log(
    `[T-056 overview] outsideChanged=${outside} insideChanged=${inside} drawCalls=${frame.drawCalls} overview=${frame.drawCallsByPipeline.overview}`,
  );
  expect(outside).toBe(0);
  expect(inside).toBeGreaterThan(0);
  expect(frame.drawCallsByPipeline.overview).toBe(1);
  expect(frame.drawCalls).toBeLessThanOrEqual(12);
  expect(frame.uploadsAfterFirstDraw).toBe(0);
  const glError = await page.evaluate(async () => {
    const h = window.erdHarness;
    h.drawOverview(null);
    await h.settle();
    return h.glError();
  });
  expect(glError).toBe(0);
  const stopped = decodePng(await captureEngine(page));
  let restored = 0;
  for (let k = 0; k < stopped.data.length; k++) if (stopped.data[k] !== before.data[k]) restored++;
  expect(restored).toBe(0);
});

test('getNameRect: 헤더·컬럼 이름 사각형이 그려진 글자와 1px 이내로 일치한다', async ({
  harness: page,
}) => {
  test.setTimeout(120_000);
  const result = await page.evaluate(async () => {
    const h = window.erdHarness;
    await h.mount({ tables: 0, fixture: 'view' });
    await h.waitForFont();
    h.setViewport({ x: -40, y: -40, zoom: 1 });
    await h.settle();
    const header = { rect: h.nameRect('orders'), pen: h.penSpan('orders', 'header') };
    const model = JSON.parse(h.modelJson()) as {
      tables: { id: string; columns: { id: string }[] }[];
    };
    const firstColumn = model.tables.find((t) => t.id === 'orders')?.columns[0]?.id ?? '';
    const column = { rect: h.nameRect(firstColumn), pen: h.penSpan('orders', 'name') };
    return { header, column };
  });
  console.log(`[T-056 nameRect] ${JSON.stringify(result)}`);
  for (const { rect, pen } of [result.header, result.column]) {
    if (!rect || !pen) throw new Error('missing rect or glyphs');
    expect(Math.abs(rect.x - pen.left)).toBeLessThanOrEqual(1);
    expect(Math.abs(rect.x + rect.width - pen.right)).toBeLessThanOrEqual(1);
  }
});
