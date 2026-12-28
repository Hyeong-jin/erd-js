// SPEC-EDIT-001 M4 — 그룹 키보드·검색 브라우저 시험 (AC-EDIT-009 (1), AC-EDIT-012 (7)~(9)).
// 에디터는 support/ui-m3-harness.ts(window.erdUiParts)가 실제 WebGL2 엔진으로 G0(test/support/group-schema.ts)를 불러 만든다. 루트는 fill.
// Tab 시험은 키 입력만으로 상태를 만든다(하네스로는 불러오기·DOM 초점·결과 읽기만). 다른 시험은 시작 상태를 공개 API로 맞출 수 있다.
// 화면 사진은 .local/verify/SPEC-EDIT-001-M4/에 남긴다(합성 입력으로 확인한 기록).
import type { Page } from '@playwright/test';
import { LABELS as L } from '../src/ui/labels.js';
import { expect, test } from './support/fixtures.js';

type MountOptions = Parameters<Window['erdUiParts']['mount']>[0];

const EVIDENCE = '../../.local/verify/SPEC-EDIT-001-M4';

const mount = (page: Page, options: MountOptions = {}) =>
  page.evaluate((o) => window.erdUiParts.mount(o), {
    fill: true,
    schema: 'g0',
    center: [450, 150],
    ...options,
  } as MountOptions);
const frames = (page: Page, n = 3) =>
  page.evaluate(async (count) => {
    for (let k = 0; k < count; k++) await new Promise((r) => requestAnimationFrame(() => r(null)));
  }, n);
const focusOf = (page: Page) => page.evaluate(() => window.erdUiParts.state().focus);
const selection = (page: Page) => page.evaluate(() => window.erdUiParts.editor().getSelection());
const collapsedOf = async (page: Page, id: string) =>
  (await page.evaluate(() => window.erdUiParts.model())).groups.find((g) => g.id === id)?.collapsed;
const undoDepth = (page: Page) =>
  page.evaluate(() => {
    const e = window.erdUiParts.editor();
    let n = 0;
    while (e.undo()) n++;
    for (let i = 0; i < n; i++) e.redo();
    return n;
  });
const press = async (page: Page, key: string): Promise<void> => {
  await page.keyboard.press(key);
  await frames(page);
};
const toolbar = (page: Page) => page.locator('[data-erd-part="toolbar"]');

// 기능 표면 꼬리표 [F-53]은 M6 표 게이트에서 feature-surfaces.json 행과 함께 달았다(design.md §9.2). 키 입력만으로 상태를 만든다
test('AC-EDIT-009 [F-53] Tab으로 그룹과 소속 테이블 차례', async ({ harness: page }) => {
  await mount(page);
  await page.evaluate(() => window.erdUiParts.focusHost());
  const seen: string[] = [];
  for (let k = 0; k < 7; k++) {
    await press(page, 'Tab');
    const f = (await focusOf(page)) as string;
    seen.push(f);
    expect(await selection(page)).toEqual([f.split(':')[1]]);
    if (k === 0) await page.screenshot({ path: `${EVIDENCE}/synthetic-tab-g1.png` });
  }
  expect(seen).toEqual([
    'group:g1:table',
    'table:orders:table',
    'table:order_item:table',
    'table:member:table',
    'group:g2:table',
    'table:product:table',
    'table:coupon:table',
  ]);
});

test('AC-EDIT-012 미리 보기는 펼치지 않고 고르면 펼침', async ({ harness: page }) => {
  await mount(page);
  await page.evaluate(() =>
    window.erdUiParts
      .editor()
      .execute({ type: 'updateGroup', groupId: 'g1', set: { collapsed: true } }),
  );
  await frames(page);
  const d = await undoDepth(page);
  // (7) 검색칸에 "order_i"를 치고 ↓·↓·↑로 order_item 테이블 결과까지(미리 보기)
  await toolbar(page).locator(`[aria-label="${L.searchOpen}"]`).click();
  const input = toolbar(page).locator(`[aria-label="${L.search}"]`);
  await input.fill('order_i');
  await press(page, 'ArrowDown');
  await press(page, 'ArrowDown');
  await press(page, 'ArrowUp');
  await expect(
    toolbar(page).locator('[data-erd-results] [data-id="order_item"] button'),
  ).toBeFocused();
  expect(await selection(page)).toEqual(['g1']);
  expect(await focusOf(page)).toBe('group:g1:table');
  expect(await collapsedOf(page, 'g1')).toBe(true);
  expect(await undoDepth(page)).toBe(d);
  await page.screenshot({ path: `${EVIDENCE}/synthetic-search-preview.png` });
  // (8) 이어서 Enter: 펼친 뒤 order_item을 고르고 초점
  await press(page, 'Enter');
  expect(await collapsedOf(page, 'g1')).toBeUndefined();
  expect(await selection(page)).toEqual(['order_item']);
  expect(await page.evaluate(() => window.erdUiParts.editor().getFocus())).toEqual({
    kind: 'table',
    id: 'order_item',
    level: 'table',
    tableId: null,
  });
  expect(await page.evaluate(() => window.erdUiParts.nameRect('order_item'))).not.toBeNull();
  expect(await undoDepth(page)).toBe(d + 1);
  await expect(toolbar(page).locator('[data-erd-results]')).toBeHidden();
  await expect(input).toBeFocused();
  await page.screenshot({ path: `${EVIDENCE}/synthetic-search-choose.png` });
  // (9) 실행 취소 한 번: 다시 접힘, order_item은 선택에서 빠지고 초점은 F('g1')
  await page.evaluate(() => window.erdUiParts.editor().undo());
  await frames(page);
  expect(await collapsedOf(page, 'g1')).toBe(true);
  expect(await selection(page)).not.toContain('order_item');
  expect(await focusOf(page)).toBe('group:g1:table');
  expect(await undoDepth(page)).toBe(d);
  await page.screenshot({ path: `${EVIDENCE}/synthetic-search-undo.png` });
});
