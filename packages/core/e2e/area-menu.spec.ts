// SPEC-AREA-001 M3 — 테이블 메뉴 "바깥 관계 테이블 넣기 (M)" 브라우저 시험(AC-AREA-013, design.md §7.2).
// 에디터는 support/ui-m3-harness.ts(window.erdUiParts)가 실제 WebGL2 엔진과 내장 UI로 A0·A0p(test/support/area-schema.ts)를 불러 만든다.
// 탭은 공개 setView({ subjectAreaId })로 바꾼다(탭 띠 UI는 M4). 메뉴는 머리줄 오른쪽 누름으로 연다.
// 실행 취소 단계는 change 알림 중 cause 'command'의 수(commandSteps)로만 잰다. 기능 표면표 꼬리표 [U-84]는 M6 표 게이트에서 단다.
import type { Page } from '@playwright/test';
import type { Schema, SubjectArea } from '../src/model/types.js';
import { LABELS as L } from '../src/ui/labels.js';
import { expect, test } from './support/fixtures.js';

type MountOptions = Parameters<Window['erdUiParts']['mount']>[0];
type Pt = { x: number; y: number };

test.use({ viewport: { width: 1400, height: 900 } });

const mount = (page: Page, options: MountOptions = {}) =>
  page.evaluate((o) => window.erdUiParts.mount(o), {
    fill: true,
    schema: 'a0',
    center: [300, 200],
    snap: false,
    ...options,
  } as MountOptions);
const frames = (page: Page, n = 3) =>
  page.evaluate(async (count) => {
    for (let k = 0; k < count; k++) await new Promise((r) => requestAnimationFrame(() => r(null)));
  }, n);
const setTab = async (page: Page, area: string | null) => {
  const r = await page.evaluate(
    (a) => window.erdUiParts.editor().setView({ subjectAreaId: a }),
    area,
  );
  expect(r).toEqual({ ok: true });
  await frames(page);
};
const model = (page: Page): Promise<Schema> => page.evaluate(() => window.erdUiParts.model());
const steps = (page: Page): Promise<number> =>
  page.evaluate(() => window.erdUiParts.commandSteps());
/** 테이블 머리(헤더 높이 28 안) 가운데 */
const headPoint = async (page: Page, id: string): Promise<Pt> => {
  const r = await page.evaluate((x) => window.erdUiParts.tableRect(x), id);
  if (!r) throw new Error(`no table ${id}`);
  return { x: (r.left + r.right) / 2, y: r.top + 10 };
};
const menu = (page: Page) => page.locator('[data-erd-menu]');
const outsideItem = (page: Page) => menu(page).locator('[data-action="add-outside-tables"]');
async function openMenu(page: Page, id: string): Promise<void> {
  const at = await headPoint(page, id);
  await page.mouse.click(at.x, at.y, { button: 'right' });
  await frames(page);
  await expect(menu(page)).toBeVisible();
}

test('AC-AREA-013 바깥 관계 테이블 넣기', async ({ harness: page }) => {
  // (1) orders 메뉴 "바깥 관계 테이블 넣기 (2)" → member·coupon이 a1에 들고 탭 자리 = 바탕 자리, 한 단계
  await mount(page);
  await setTab(page, 'a1');
  await openMenu(page, 'orders');
  await expect(outsideItem(page)).toHaveText(`${L.addOutsideTables} (2)`);
  expect(await outsideItem(page).textContent()).toBe('바깥 관계 테이블 넣기 (2)');
  const k = await steps(page);
  await outsideItem(page).click();
  await frames(page);
  const s = await model(page);
  const a1 = s.subjectAreas.find((a) => a.id === 'a1') as SubjectArea;
  expect([...a1.tableIds].sort()).toEqual(['coupon', 'member', 'order_item', 'orders']);
  expect(a1.positions?.['member']).toEqual({ x: 0, y: 0 });
  expect(a1.positions?.['coupon']).toEqual({ x: 300, y: 300 });
  expect(a1.positions?.['orders']).toEqual({ x: 40, y: 40 });
  expect(await steps(page)).toBe(k + 1);
  await expect(menu(page)).toBeHidden();

  // (2) 따로: order_item 메뉴 → "바깥 관계 테이블 넣기 (1)"(product)
  await mount(page);
  await setTab(page, 'a1');
  await openMenu(page, 'order_item');
  await expect(outsideItem(page)).toHaveText(`${L.addOutsideTables} (1)`);

  // (3) 따로: A0p, 탭 a1 → order_item 표시 "바깥 관계 2"(r3·r6), 항목 "(1)"(같은 product라 하나)
  await mount(page, { schema: 'a0p' });
  await setTab(page, 'a1');
  expect((await page.evaluate(() => window.erdUiParts.outsideMarker('order_item')))?.text).toBe(
    '바깥 관계 2',
  );
  await openMenu(page, 'order_item');
  await expect(outsideItem(page)).toHaveText(`${L.addOutsideTables} (1)`);

  // "전체" 탭에서는 항목이 없다
  await mount(page);
  await openMenu(page, 'orders');
  await expect(outsideItem(page)).toHaveCount(0);
});

// SPEC-AREA-001 M4 — "주제 영역에 추가 ▸"(AC-AREA-019, design.md §7.2). 대상은 색 칠하기와 같은 규칙(누른 테이블이 선택 안이면 선택 모두)
const addItem = (page: Page) => menu(page).locator('[data-action="add-to-area"]');
/** 테이블 머리를 누른다(shift면 더하기) */
async function pick(page: Page, id: string, shift = false): Promise<void> {
  const at = await headPoint(page, id);
  if (shift) await page.keyboard.down('Shift');
  await page.mouse.click(at.x, at.y);
  if (shift) await page.keyboard.up('Shift');
  await frames(page);
}

test('AC-AREA-019 [F-58] 주제 영역에 추가', async ({ harness: page }) => {
  // (1) product·coupon을 고르고 product 메뉴 "주제 영역에 추가 ▸" → "회원": 둘이 a2에 들고 자리 = 바탕 자리, 한 단계
  await mount(page, { center: [500, 200] });
  await pick(page, 'product');
  await pick(page, 'coupon', true);
  await openMenu(page, 'product');
  await expect(addItem(page)).toHaveText(L.addToArea);
  await expect(addItem(page)).toHaveAttribute('aria-haspopup', 'menu');
  let k = await steps(page);
  await addItem(page).click();
  await frames(page);
  await expect(menu(page).getByRole('menuitem')).toHaveText(['주문', '회원']);
  await expect(menu(page).getByRole('menuitem').first()).toBeFocused();
  await menu(page).getByRole('menuitem', { name: '회원', exact: true }).click();
  await frames(page);
  let a2 = (await model(page)).subjectAreas.find((a) => a.id === 'a2') as SubjectArea;
  expect(a2.tableIds).toEqual(['member', 'product', 'coupon']);
  expect(a2.positions).toEqual({ product: { x: 900, y: 0 }, coupon: { x: 300, y: 300 } });
  expect(await steps(page)).toBe(k + 1);
  await expect(menu(page)).toBeHidden();
  // 대상이 모두 이미 소속인 영역 줄은 흐림(aria-disabled), 누르면 아무것도 하지 않음
  await openMenu(page, 'product');
  await addItem(page).click();
  await frames(page);
  const full = menu(page).getByRole('menuitem', { name: '회원', exact: true });
  await expect(full).toHaveAttribute('aria-disabled', 'true');
  await full.click({ force: true });
  expect(await steps(page)).toBe(k + 1);

  // (2) 따로: coupon만 고르고 "관계 테이블도 함께 넣기"를 체크한 뒤 "회원": coupon과 orders(r4)가 든다, 한 단계
  await mount(page, { center: [500, 200] });
  await pick(page, 'coupon');
  await openMenu(page, 'coupon');
  await addItem(page).click();
  await frames(page);
  const related = menu(page).getByRole('menuitemcheckbox', { name: L.areaWithRelated });
  await expect(related).toHaveAttribute('aria-checked', 'false');
  await related.click();
  await expect(related).toHaveAttribute('aria-checked', 'true');
  k = await steps(page);
  await menu(page).getByRole('menuitem', { name: '회원', exact: true }).click();
  await frames(page);
  a2 = (await model(page)).subjectAreas.find((a) => a.id === 'a2') as SubjectArea;
  expect([...a2.tableIds].sort()).toEqual(['coupon', 'member', 'orders']);
  expect(a2.positions).toEqual({ coupon: { x: 300, y: 300 }, orders: { x: 300, y: 0 } });
  expect(await steps(page)).toBe(k + 1);
  // 체크는 마운트 동안 기억한다
  await openMenu(page, 'member');
  await addItem(page).click();
  await expect(
    menu(page).getByRole('menuitemcheckbox', { name: L.areaWithRelated }),
  ).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');

  // (3) 따로: 영역이 없는 문서에서는 항목이 없다. SPEC-AREA-001 design.md:392: 시작 상태는 불러오기(A0에서 영역을 뺀 a0none)로 만든다
  await mount(page, { schema: 'a0none', center: [500, 200] });
  await frames(page);
  await openMenu(page, 'orders');
  await expect(addItem(page)).toHaveCount(0);
});
