import { expect, test } from './support/fixtures.js';

// AC-ENG-003 가만히 있을 때 그리지 않음 (REQ-ENG-003, T-013, M2 T-036).
// Given 벤치마크 데이터를 띄우고 입력을 멈춘 상태(글리프 생성 대기 없음)
// When 3초 동안 requestAnimationFrame 호출 수와 그리기 호출 수를 세면
// Then 둘 다 0이다. 그 뒤 휠 이벤트 하나를 보내면 프레임이 그려지고, 다시 멈추면 호출 수가 0으로 돌아간다.
// M3에서는 휠 입력이 없어 setViewport로 대신했다. M2(T-035·T-036)에서 실제 휠 이벤트(page.mouse.wheel)로 바꿨다.

test('AC-ENG-003: 입력이 없으면 3초 동안 rAF 0·그리기 호출 0, 휠 하나 뒤 한 프레임, 다시 0', async ({
  harness: page,
}) => {
  test.setTimeout(60_000);
  const rest = await page.evaluate(async () => {
    const h = window.erdHarness;
    await h.mount({ tables: 10_000 });
    await h.nextFrame();
    // M4: 글리프 생성 대기 없음(Given) — 시험용 웹 글꼴 도착을 기다린다(도착 알림이 프레임 하나를 깨운다)
    await h.waitForFont();
    // SPEC-LAYOUT-001 L20: 시작 배율을 그 SPEC 앞 화면 맞춤 값으로 고정한다. 새 배치는 더 촘촘해 화면 맞춤 배율이
    // 약 2.2배(0.0114 → 0.0246)라 휠 한 칸이 이름 글자 4 px 경계를 넘고, 그 글리프 생성이 프레임을 하나 더한다.
    // 이 시험이 보는 것은 가만히 있을 때 0과 휠 뒤 프레임 수이므로 글리프 생성이 끼지 않는 배율에서 잰다
    h.setViewport({ ...h.getViewport(), zoom: 0.011354028264283125 });
    await h.settle();
    await h.wait(200);
    const framesAtRest = h.frameCount();
    const bitsAtRest = h.schedulerBits();
    h.resetRafCount();
    await h.wait(3_000);
    return {
      framesAtRest,
      bitsAtRest,
      idle1: { raf: h.rafCount(), frames: h.frameCount() - framesAtRest },
      zoomBefore: h.getViewport().zoom,
    };
  });

  // 포인터를 캔버스 위에 두는 이동(입력 상태 기계 idle에서는 프레임을 깨우지 않는다)과 휠 하나
  await page.mouse.move(640, 400);
  await page.evaluate(() => window.erdHarness.resetRafCount());
  // 2026-11-20부터 수식 키 없는 휠은 화면 이동이다: 확대는 Ctrl+휠로 보낸다
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -100);
  await page.keyboard.up('Control');
  const after = await page.evaluate(async (framesAtRest) => {
    const h = window.erdHarness;
    const rafAfterInput = h.rafCount();
    await h.wait(300);
    const framesAfterInput = h.frameCount() - framesAtRest;
    const drawCallsAfterInput = h.lastFrame().drawCalls;
    const zoomAfter = h.getViewport().zoom;
    const before2 = h.frameCount();
    h.resetRafCount();
    await h.wait(3_000);
    return {
      rafAfterInput,
      framesAfterInput,
      drawCallsAfterInput,
      zoomAfter,
      idle2: { raf: h.rafCount(), frames: h.frameCount() - before2 },
    };
  }, rest.framesAtRest);
  const result = { ...rest, ...after };
  console.log(`[AC-ENG-003] ${JSON.stringify(result)}`);
  expect(result.bitsAtRest).toBe(0);
  expect(result.idle1).toEqual({ raf: 0, frames: 0 });
  expect(result.zoomAfter).toBeGreaterThan(result.zoomBefore);
  expect(result.rafAfterInput).toBeGreaterThanOrEqual(1);
  expect(result.rafAfterInput).toBeLessThanOrEqual(2);
  // 멀리 단계 이름은 화면이 멈춘 프레임에 다시 만든다(확대·축소 중 매 프레임 다시 만들지 않음): 휠 프레임 + 멈춤 확인 프레임
  expect(result.framesAfterInput).toBeGreaterThanOrEqual(1);
  expect(result.framesAfterInput).toBeLessThanOrEqual(2);
  expect(result.drawCallsAfterInput).toBeGreaterThan(0);
  expect(result.idle2).toEqual({ raf: 0, frames: 0 });
});
