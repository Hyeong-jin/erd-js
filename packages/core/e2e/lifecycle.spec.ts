import { expect, test } from './support/fixtures.js';
import { decodePng } from './support/png.js';
import { captureEngine, compareImages } from './support/screenshot-compare.js';

// M7a T-059 AC-ENG-025 프레임 읽기, 손실·복원 알림, 명시적 해제 (REQ-ENG-025, design.md §8).
// 에디터 a(드로잉 버퍼 1280×800, 벤치마크 데이터)와 같은 페이지의 다른 에디터 b(화면 밖 아래쪽).
//  (1) readFrame 결과가 1280×800이고 직전에 그린 프레임의 스크린숏과 §0.1 같음 판정으로 같다
//  (2) 손실·복원 알림이 각각 정확히 한 번, 손실이 먼저
//  (3) 구독을 유지한 채 a를 해제: isContextLost() 참, 해제 뒤 3초 동안 a의 rAF 0·알림 0, b는 계속 그린다
//  (3′) b를 구독하고 loseContext()로 잃게 한 뒤 복원 전에 해제: 예외 없음, restoreContext()를 시도해도 3초 동안 알림 0·rAF 0

const WAIT_MS = 3_000;

test('AC-ENG-025: readFrame, contextlost·contextrestored, release(손실 중 해제 포함)', async ({
  harness: page,
}) => {
  test.setTimeout(180_000);
  await page.evaluate(async () => {
    const L = window.erdLifecycle;
    await L.mount('a', 1_000);
    await L.mount('b', 1_000);
  });

  // (1) 프레임 읽기
  const shot = decodePng(await captureEngine(page));
  const frame = await page.evaluate(() => window.erdLifecycle.readFrame('a'));
  if (!frame) throw new Error('readFrame returned null');
  const image = {
    width: frame.width,
    height: frame.height,
    data: new Uint8Array(Buffer.from(frame.rgbaBase64, 'base64')),
  };
  const cmp = compareImages(image, shot);
  console.log(
    `[AC-ENG-025 (1)] readFrame=${frame.width}x${frame.height} diff=${cmp.differentPixels}/${cmp.width * cmp.height} same=${cmp.same}`,
  );
  expect([frame.width, frame.height]).toEqual([1280, 800]);
  expect(cmp.sizeMismatch).toBe(false);
  expect(cmp.same).toBe(true);

  // (2) 손실·복원 알림
  const events2 = await page.evaluate(async () => {
    const L = window.erdLifecycle;
    L.subscribe('a');
    L.loseContext('a');
    await L.waitForEvents('a', 1);
    L.restoreContext('a');
    await L.waitForEvents('a', 2);
    await L.settle('a');
    await new Promise((resolve) => setTimeout(resolve, 500));
    return L.events('a');
  });
  console.log(`[AC-ENG-025 (2)] events=${JSON.stringify(events2)}`);
  expect(events2).toEqual(['contextlost', 'contextrestored']);

  // (3) 구독 유지한 채 해제
  const r3 = await page.evaluate(async (waitMs) => {
    const L = window.erdLifecycle;
    const error = L.release('a');
    const requestsAtRelease = L.frameRequests('a');
    const framesA = L.frameCount('a');
    const framesB = L.frameCount('b');
    const lost = L.isContextLost('a');
    // 3초 동안 b를 움직여 계속 그리게 한다
    const start = performance.now();
    let step = 0;
    while (performance.now() - start < waitMs) {
      step++;
      L.setViewport('b', { x: step * 3, y: step * 2, zoom: 0.2 });
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return {
      error,
      lost,
      rafA: L.frameRequests('a') - requestsAtRelease,
      framesA: L.frameCount('a') - framesA,
      framesB: L.frameCount('b') - framesB,
      eventsA: L.events('a'),
    };
  }, WAIT_MS);
  console.log(`[AC-ENG-025 (3)] ${JSON.stringify(r3)}`);
  expect(r3.error).toBeNull();
  expect(r3.lost).toBe(true);
  expect(r3.rafA).toBe(0);
  expect(r3.framesA).toBe(0);
  expect(r3.eventsA).toEqual(['contextlost', 'contextrestored']);
  expect(r3.framesB).toBeGreaterThan(0);

  // (3′) 손실 중 해제
  const r3b = await page.evaluate(async (waitMs) => {
    const L = window.erdLifecycle;
    L.subscribe('b');
    L.loseContext('b');
    await L.waitForEvents('b', 1);
    const error = L.release('b');
    const requestsAtRelease = L.frameRequests('b');
    let restoreError: string | null = null;
    try {
      L.restoreContext('b');
    } catch (e) {
      restoreError = String(e);
    }
    await new Promise((resolve) => setTimeout(resolve, waitMs));
    return {
      error,
      restoreError,
      events: L.events('b'),
      raf: L.frameRequests('b') - requestsAtRelease,
    };
  }, WAIT_MS);
  console.log(`[AC-ENG-025 (3')] ${JSON.stringify(r3b)}`);
  expect(r3b.error).toBeNull();
  expect(r3b.restoreError).toBeNull();
  // 해제 전 손실 알림 1회만 있고, 해제 뒤 손실·복원 알림은 0회
  expect(r3b.events).toEqual(['contextlost']);
  expect(r3b.raf).toBe(0);
});
