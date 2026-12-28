import { expect, test } from './support/fixtures.js';

// AC-ENG-009 저사양 옵션의 DPR 상한 (REQ-ENG-009).
// Given 장치 픽셀 비율 2인 브라우저 환경 / When 저사양 옵션을 끄고 켠 상태에서 캔버스 드로잉 버퍼 크기를 읽으면
// Then 끈 상태는 CSS 크기의 2배, 상한 1로 켠 상태는 CSS 크기와 같다.

test.use({ deviceScaleFactor: 2 });

test('AC-ENG-009: 저사양 옵션 끔 = CSS 크기 × 2, 상한 1로 켬 = CSS 크기', async ({ harness }) => {
  const result = await harness.evaluate(async () => {
    const h = window.erdHarness;
    await h.mount({ tables: 1_000 });
    const off = h.canvasSize();
    h.release();
    await h.mount({ tables: 1_000, lowEnd: { maxPixelRatio: 1 } });
    const on = h.canvasSize();
    return { dpr: window.devicePixelRatio, off, on };
  });
  console.log(`[AC-ENG-009] ${JSON.stringify(result)}`);
  expect(result.dpr).toBe(2);
  expect([result.off.width, result.off.height]).toEqual([
    result.off.cssWidth * 2,
    result.off.cssHeight * 2,
  ]);
  expect([result.on.width, result.on.height]).toEqual([result.on.cssWidth, result.on.cssHeight]);
});
