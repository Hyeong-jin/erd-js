// 탭마다 따로 접기(머리 단추), 마우스로 고른 테이블의 R 키 — 실제 브라우저에서 단추와 키로 확인한다.
// 하네스는 support/ui-m3-harness.ts(window.erdUiParts), 도면은 A0(영역 a1 "주문" = orders, order_item).
import type { Page } from '@playwright/test';
import { expect, test } from './support/fixtures.js';

const frames = (page: Page, n = 4) =>
  page.evaluate(async (count) => {
    for (let k = 0; k < count; k++) await new Promise((r) => requestAnimationFrame(() => r(null)));
  }, n);
const boxOf = async (page: Page, id: string) => {
  const box = await page.evaluate((key) => window.erdUiParts.editor().getElementRect(key), id);
  const canvas = await page.locator('canvas').first().boundingBox();
  if (!box || !canvas) throw new Error(`no box for ${id}`);
  return { x: canvas.x + box.x, y: canvas.y + box.y, width: box.width, height: box.height };
};
const heightOf = async (page: Page, id: string) => Math.round((await boxOf(page, id)).height);
/** 머리에 포인터를 올려 나온 접기 단추를 누른다 */
const clickFold = async (page: Page, id: string) => {
  const table = await boxOf(page, id);
  await page.mouse.move(table.x + table.width / 2, table.y + 10);
  await frames(page);
  const button = await page.locator('[data-erd-fold]').boundingBox();
  if (!button) throw new Error('no fold button');
  await page.mouse.click(button.x + button.width / 2, button.y + button.height / 2);
  await frames(page);
};
const goTo = async (page: Page, name: string) => {
  await page.locator('[data-erd-area-strip]').getByRole('tab', { name, exact: true }).click();
  await page.evaluate(() => window.erdUiParts.editor().setViewport({ x: -60, y: -80, zoom: 1 }));
  await frames(page);
};

test.beforeEach(async ({ harness: page }) => {
  await page.evaluate(() => window.erdUiParts.mount({ schema: 'a0', center: [400, 200] }));
  await frames(page);
});

test('머리 단추로 접으면 지금 탭만 접히고 다른 탭은 그대로다', async ({ harness: page }) => {
  await goTo(page, '전체');
  const full = await heightOf(page, 'orders');
  await clickFold(page, 'orders');
  const small = await heightOf(page, 'orders');
  expect(small).toBeLessThan(full);

  await goTo(page, '주문');
  expect(await heightOf(page, 'orders')).toBe(full);
  await clickFold(page, 'order_item');
  expect(await heightOf(page, 'order_item')).toBeLessThan(full);

  await goTo(page, '전체');
  expect(await heightOf(page, 'orders')).toBe(small);
  expect(await heightOf(page, 'order_item')).toBe(full);
});

test('마우스로 테이블을 고르고 R을 누르면 관계 테이블 목록이 열린다', async ({ harness: page }) => {
  await goTo(page, '전체');
  const table = await boxOf(page, 'member');
  await page.mouse.click(table.x + 40, table.y + 12);
  await frames(page);
  await page.keyboard.press('r');
  await expect(page.locator('[data-erd-connect-list]')).toBeVisible();
});
