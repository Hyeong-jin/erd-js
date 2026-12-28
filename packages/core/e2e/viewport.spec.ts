import type { CDPSession, Page } from '@playwright/test';
import {
  panBy,
  screenToWorld,
  wheelPanDelta,
  wheelZoomFactor,
  zoomAt,
} from '../src/interaction/viewport.js';
import type { Viewport } from '../src/model/types.js';
import { expect, test } from './support/fixtures.js';

// AC-ENG-012 확대·이동·화면 맞춤 (REQ-ENG-012, T-035·T-036).
// Given 벤치마크 데이터와 마우스·트랙패드·터치 입력을 흉내 낸 이벤트
// When 휠, 핀치(ctrl+휠), 스페이스+드래그, 가운데 버튼 드래그, 공개 API의 배율 설정과 화면 위치 설정, 화면 맞춤, 선택 영역 확대,
//      한 손가락 끌기, 두 손가락 벌리기를 차례로 하면
// Then 각 동작 뒤 화면 상태(배율, 위치)가 기대값과 같다(배율 상대 오차 0.1% 이하, 위치 오차 0.5 화면 px 이하).
//      화면 맞춤 뒤에는 모든 테이블이 화면 안에 있고, 선택 영역 확대 뒤에는 선택한 테이블이 모두 화면 안에 있다.
//      터치 길게 누르기와 한 손가락 두 번 누르기는 모델을 바꾸지 않는다.
// 마우스·휠·키는 Playwright 입력(page.mouse, page.keyboard), 핀치는 ctrl이 켜진 WheelEvent, 터치는 CDP Input.dispatchTouchEvent다.
// 촬영 설정(playwright.config.ts)이 reducedMotion: 'reduce'라 화면 맞춤은 즉시 이동한다(design.md §6.2).

test.use({ hasTouch: true });

const W = 1280;
const H = 800;

/** 기대 화면 상태와 비교: 배율 상대 오차 0.1% 이하, 위치(화면 왼쪽 위 월드 점)의 화면 오차 0.5px 이하 */
function expectViewport(actual: Viewport, expected: Viewport, label: string): void {
  const zoomError = Math.abs(actual.zoom - expected.zoom) / expected.zoom;
  const posError = Math.max(
    Math.abs(actual.x - expected.x) * actual.zoom,
    Math.abs(actual.y - expected.y) * actual.zoom,
  );
  console.log(
    `[AC-ENG-012] ${label} zoomRelErr=${zoomError.toExponential(2)} posErrPx=${posError.toFixed(4)}`,
  );
  expect(zoomError, `${label} zoom`).toBeLessThanOrEqual(0.001);
  expect(posError, `${label} position`).toBeLessThanOrEqual(0.5);
}

const viewportOf = (page: Page): Promise<Viewport> =>
  page.evaluate(() => window.erdHarness.getViewport());

async function settle(page: Page): Promise<void> {
  await page.evaluate(() => window.erdHarness.nextFrame());
}

async function touch(
  cdp: CDPSession,
  type: 'touchStart' | 'touchMove' | 'touchEnd',
  points: { x: number; y: number }[],
): Promise<void> {
  await cdp.send('Input.dispatchTouchEvent', {
    type,
    touchPoints: points.map((p, id) => ({ x: p.x, y: p.y, id })),
  });
}

test('AC-ENG-012: 휠·핀치·스페이스+드래그·가운데 버튼·API·화면 맞춤·선택 확대·터치', async ({
  harness: page,
}) => {
  test.setTimeout(120_000);
  await page.evaluate(async () => {
    const h = window.erdHarness;
    await h.mount({ tables: 1_000 });
    await h.nextFrame();
    h.setViewport({ x: 0, y: 0, zoom: 0.5 });
    h.focus();
    await h.nextFrame();
  });

  // 1a. 휠(수식 키 없음): 화면 이동(2026-11-20부터, VS Code·Figma와 같은 방식). 배율은 그대로
  let v = await viewportOf(page);
  await page.mouse.move(400, 300);
  await page.mouse.wheel(0, -100);
  await settle(page);
  const pan = wheelPanDelta({ deltaY: -100, deltaMode: 0, ctrlKey: false }, H);
  let expected = panBy(v, pan.dx, pan.dy);
  let actual = await viewportOf(page);
  expectViewport(actual, expected, 'wheel pan');

  // 1b. Cmd·Ctrl+휠: 포인터 (400, 300) 기준 확대
  v = actual;
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -100);
  await page.keyboard.up('Control');
  await settle(page);
  expected = zoomAt(v, wheelZoomFactor({ deltaY: -100, deltaMode: 0, ctrlKey: true }, H), 400, 300);
  actual = await viewportOf(page);
  expectViewport(actual, expected, 'wheel');
  const anchorBefore = screenToWorld(v, 400, 300);
  const anchorAfter = screenToWorld(actual, 400, 300);
  expect(Math.abs(anchorAfter.x - anchorBefore.x) * actual.zoom).toBeLessThanOrEqual(0.5);

  // 2. 핀치(ctrl+휠): 포인터 (500, 400) 기준
  v = actual;
  await page.evaluate(() => {
    const canvas = document.querySelector('canvas');
    canvas?.dispatchEvent(
      new WheelEvent('wheel', {
        deltaY: -10,
        deltaMode: 0,
        ctrlKey: true,
        clientX: 500,
        clientY: 400,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await settle(page);
  expected = zoomAt(v, wheelZoomFactor({ deltaY: -10, deltaMode: 0, ctrlKey: true }, H), 500, 400);
  actual = await viewportOf(page);
  expectViewport(actual, expected, 'pinch');

  // 3. 스페이스+드래그: (600, 400) → (650, 420)
  v = actual;
  await page.mouse.move(600, 400);
  await page.keyboard.down('Space');
  await page.mouse.down();
  await page.mouse.move(650, 420);
  await page.mouse.up();
  await page.keyboard.up('Space');
  await settle(page);
  actual = await viewportOf(page);
  expectViewport(
    actual,
    { x: v.x - 50 / v.zoom, y: v.y - 20 / v.zoom, zoom: v.zoom },
    'space+drag',
  );

  // 4. 가운데 버튼 드래그: (700, 500) → (640, 530)
  v = actual;
  await page.mouse.move(700, 500);
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(640, 530);
  await page.mouse.up({ button: 'middle' });
  await settle(page);
  actual = await viewportOf(page);
  expectViewport(
    actual,
    { x: v.x + 60 / v.zoom, y: v.y - 30 / v.zoom, zoom: v.zoom },
    'middle-drag',
  );

  // 5. 공개 API: 화면 위치 설정, 배율 설정(zoomBy, 화면 가운데 기준)
  const set = { x: 1234.5, y: -321.25, zoom: 0.8 };
  actual = await page.evaluate((s) => {
    window.erdHarness.setViewport(s);
    return window.erdHarness.getViewport();
  }, set);
  expectViewport(actual, set, 'setViewport');
  actual = await page.evaluate(() => {
    window.erdHarness.zoomBy(1.5);
    return window.erdHarness.getViewport();
  });
  expectViewport(actual, zoomAt(set, 1.5, W / 2, H / 2), 'zoomBy');

  // 6. 화면 맞춤: 모든 테이블이 화면 안
  const fit = await page.evaluate(async () => {
    const h = window.erdHarness;
    h.fitAll();
    await h.nextFrame();
    return { v: h.getViewport(), bounds: h.dataBounds() };
  });
  if (!fit.bounds) throw new Error('no bounds');
  expect(fit.bounds.x).toBeGreaterThanOrEqual(fit.v.x);
  expect(fit.bounds.y).toBeGreaterThanOrEqual(fit.v.y);
  expect(fit.bounds.x + fit.bounds.w).toBeLessThanOrEqual(fit.v.x + W / fit.v.zoom);
  expect(fit.bounds.y + fit.bounds.h).toBeLessThanOrEqual(fit.v.y + H / fit.v.zoom);

  // 7. 선택 영역 확대: 멀리 떨어진 테이블 셋을 선택하고 fitSelection → 셋 모두 화면 안
  const sel = await page.evaluate(async () => {
    const h = window.erdHarness;
    const ids = JSON.parse(h.modelJson()).tables.map((t: { id: string }) => t.id) as string[];
    const picked = [ids[0], ids[Math.floor(ids.length / 2)], ids[ids.length - 1]] as string[];
    h.selectTables(picked);
    h.setViewport({ x: 0, y: 0, zoom: 2 });
    h.fitSelection();
    await h.nextFrame();
    return { v: h.getViewport(), rects: picked.map((id) => h.tableRect(id)) };
  });
  for (const r of sel.rects) {
    if (!r) throw new Error('missing table');
    expect(r.x).toBeGreaterThanOrEqual(sel.v.x);
    expect(r.y).toBeGreaterThanOrEqual(sel.v.y);
    expect(r.x + r.w).toBeLessThanOrEqual(sel.v.x + W / sel.v.zoom);
    expect(r.y + r.h).toBeLessThanOrEqual(sel.v.y + H / sel.v.zoom);
  }

  // 8. 터치: 한 손가락 끌기 (300, 300) → (360, 330)
  const cdp = await page.context().newCDPSession(page);
  await page.evaluate(() => window.erdHarness.setViewport({ x: 0, y: 0, zoom: 0.5 }));
  v = await viewportOf(page);
  await touch(cdp, 'touchStart', [{ x: 300, y: 300 }]);
  await touch(cdp, 'touchMove', [{ x: 330, y: 315 }]);
  await touch(cdp, 'touchMove', [{ x: 360, y: 330 }]);
  await touch(cdp, 'touchEnd', []);
  await settle(page);
  actual = await viewportOf(page);
  expectViewport(
    actual,
    { x: v.x - 60 / v.zoom, y: v.y - 30 / v.zoom, zoom: v.zoom },
    'one-finger',
  );

  // 9. 두 손가락 벌리기: (400, 400)·(500, 400) → (350, 400)·(550, 400). 가운데 (450, 400) 기준 2배
  v = actual;
  await touch(cdp, 'touchStart', [
    { x: 400, y: 400 },
    { x: 500, y: 400 },
  ]);
  await touch(cdp, 'touchMove', [
    { x: 375, y: 400 },
    { x: 525, y: 400 },
  ]);
  await touch(cdp, 'touchMove', [
    { x: 350, y: 400 },
    { x: 550, y: 400 },
  ]);
  await touch(cdp, 'touchEnd', []);
  await settle(page);
  actual = await viewportOf(page);
  expectViewport(actual, zoomAt(v, 2, 450, 400), 'two-finger');

  // 10. 터치 길게 누르기(800ms)와 한 손가락 두 번 누르기는 모델을 바꾸지 않는다(테이블 헤더 위에서)
  const before = await page.evaluate(async () => {
    const h = window.erdHarness;
    h.columnZoom();
    await h.nextFrame();
    const id = JSON.parse(h.modelJson()).tables[0].id as string;
    return { json: h.modelJson(), at: h.headerPoint(id), selection: h.getSelection() };
  });
  await touch(cdp, 'touchStart', [before.at]);
  await page.waitForTimeout(800);
  await touch(cdp, 'touchEnd', []);
  for (let k = 0; k < 2; k++) {
    await touch(cdp, 'touchStart', [before.at]);
    await touch(cdp, 'touchEnd', []);
  }
  await settle(page);
  const after = await page.evaluate(() => ({
    json: window.erdHarness.modelJson(),
    canUndo: window.erdHarness.canUndo(),
    selection: window.erdHarness.getSelection(),
    glError: window.erdHarness.glError(),
  }));
  expect(after.json).toBe(before.json);
  expect(after.canUndo).toBe(false);
  expect(after.selection).toEqual(before.selection);
  expect(after.glError).toBe(0);
});
