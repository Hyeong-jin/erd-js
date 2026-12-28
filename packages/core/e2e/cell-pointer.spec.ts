import type { Page } from '@playwright/test';
import { expect, test } from './support/fixtures.js';

// SPEC-UI-003 M1 포인터 칸 누름과 구역 순서 (AC-TED-006). 입력은 실제 포인터(page.mouse)다.
// 표준 스키마 S0, 배율 1. (3)의 놓는 곳은 T2 머리다(acceptance.md AC-TED-006 (3)): memo 행은 타입이 달라 지금 사전 검사가 거부한다.

async function mountS0(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const h = window.erdHarness;
    await h.mount({
      tables: 0,
      schema: h.uiS0(),
      viewport: { x: -40, y: -40, zoom: 1 },
      preloadFont: true,
    });
    await h.waitForFont();
    await h.settle();
  });
}
const focusOf = (page: Page) => page.evaluate(() => window.erdHarness.getFocus());
const selection = (page: Page) => page.evaluate(() => window.erdHarness.getSelection());
const band = async (page: Page, id: string) => {
  const r = await page.evaluate((c) => window.erdHarness.elementRect(c), id);
  if (!r) throw new Error(`no row ${id}`);
  return r;
};
const cell = (id: string, tableId: string, field: string) => ({
  kind: 'column',
  id,
  level: 'cell',
  tableId,
  field,
});

test('AC-TED-006 (1)(2)(4) 칸 누름과 구역을 문턱 전에 놓기', async ({ harness: page }) => {
  await mountS0(page);
  const json = await page.evaluate(() => window.erdHarness.modelJson());
  const type = await page.evaluate(() => window.erdHarness.cellRect('member.email', 'type'));
  if (!type) throw new Error('no type cell');
  await page.mouse.click(type.x + type.width / 2, type.y + type.height / 2);
  expect(await selection(page)).toEqual(['member.email']);
  expect(await focusOf(page)).toEqual(cell('member.email', 'member', 'type'));

  const r = await band(page, 'member.email');
  await page.mouse.click(r.x + r.width - 4, r.y + r.height / 2);
  expect(await selection(page)).toEqual(['member.email']);
  expect(await focusOf(page)).toEqual(cell('member.email', 'member', 'comment'));

  await page.mouse.click(r.x + 16, r.y + r.height / 2);
  expect(await focusOf(page)).toEqual(cell('member.email', 'member', 'key'));
  expect(await page.evaluate(() => window.erdHarness.modelJson())).toBe(json);
});

test('AC-TED-006 (3) 테이블 옆 연결 손잡이를 끌어 다른 테이블 머리에 놓으면 관계가 하나 더 생긴다', async ({
  harness: page,
}) => {
  await mountS0(page);
  const email = await band(page, 'member.email');
  const over = await page.evaluate(() => window.erdHarness.headerPoint('member'));
  const t = await page.evaluate(() => {
    const h = window.erdHarness;
    const r = h.tableRect('member');
    if (!r) throw new Error('no member');
    return h.worldToClient(r.x + r.w, r.y + r.h / 2);
  });
  const head = await page.evaluate(() => window.erdHarness.headerPoint('orders'));
  const count = () => page.evaluate(() => window.erdHarness.modelSchema().relationships.length);
  await page.mouse.move(over.x, over.y);
  await page.evaluate(() => window.erdHarness.settle());
  await page.mouse.move(t.x + 5, t.y);
  await page.mouse.down();
  await page.mouse.move(head.x, head.y, { steps: 6 });
  await page.mouse.up();
  expect(await count()).toBe(2);
  // 행 가장자리는 연결 구역이 아니다(2026-12-22 사용자 결정): 끌면 테이블이 움직인다
  await page.evaluate(() => window.erdHarness.settle());
  await page.mouse.move(email.x + email.width - 4, email.y + email.height / 2);
  await page.mouse.down();
  await page.mouse.move(head.x, head.y + 200, { steps: 6 });
  await page.mouse.up();
  expect(await count()).toBe(2);
});

test('AC-TED-006 (5) 순서 손잡이를 키 영역 위로 끌어도 순서가 그대로다', async ({
  harness: page,
}) => {
  await mountS0(page);
  const json = await page.evaluate(() => window.erdHarness.modelJson());
  const r = await band(page, 'member.email');
  await page.mouse.move(r.x + 16, r.y + r.height / 2);
  await page.mouse.down();
  await page.mouse.move(r.x + 16, r.y + r.height / 2 - 24, { steps: 4 });
  await page.mouse.up();
  expect(await page.evaluate(() => window.erdHarness.modelJson())).toBe(json);
});

test('AC-TED-006 (6)(7)(8) 머리·빈 곳 누름과 첫 Tab', async ({ harness: page }) => {
  await mountS0(page);
  const atTable = { kind: 'table', id: 'member', level: 'table', tableId: null };
  const r = await band(page, 'member.email');
  // (8) 초점이 없을 때 머리 누름은 초점을 바꾸지 않고 첫 Tab은 T1이다
  const orders = await page.evaluate(() => window.erdHarness.headerPoint('orders'));
  await page.mouse.click(orders.x, orders.y);
  expect(await focusOf(page)).toBeNull();
  await page.keyboard.press('Tab');
  expect(await focusOf(page)).toEqual(atTable);

  await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
  expect((await focusOf(page))?.level).toBe('cell');
  const head = await page.evaluate(() => window.erdHarness.headerPoint('member'));
  await page.mouse.click(head.x, head.y);
  expect(await focusOf(page)).toEqual(atTable);

  await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
  expect((await focusOf(page))?.level).toBe('cell');
  await page.mouse.click(1200, 700);
  expect(await focusOf(page)).toEqual(atTable);
  expect(await selection(page)).toEqual([]);
});
