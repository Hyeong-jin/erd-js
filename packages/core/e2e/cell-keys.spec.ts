import type { Page } from '@playwright/test';
import { expect, test } from './support/fixtures.js';

// SPEC-UI-003 M1 칸 키 (AC-TED-002·004·005). 입력은 실제 키보드·포인터(page.keyboard, page.mouse)다.
// 표준 스키마 S0(e2e/support/ui-m3-harness.ts s0), 배율 1.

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
    h.focus();
  });
}
const focusOf = (page: Page) => page.evaluate(() => window.erdHarness.getFocus());
const cell = (id: string, tableId: string, field: string) => ({
  kind: 'column',
  id,
  level: 'cell',
  tableId,
  field,
});

test('AC-TED-002 방향키: 테이블 수준은 1px, 안에서는 칸 이동, 관계 초점은 처리하지 않는다', async ({
  harness: page,
}) => {
  await mountS0(page);
  await page.keyboard.press('Tab');
  const before = await page.evaluate(() => window.erdHarness.modelPosition('member'));
  await page.keyboard.press('ArrowRight');
  expect(await page.evaluate(() => window.erdHarness.modelPosition('member'))).toEqual({
    x: (before?.x ?? 0) + 1,
    y: before?.y,
  });
  const json = await page.evaluate(() => window.erdHarness.modelJson());
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowRight');
  expect(await focusOf(page)).toEqual(cell('member.member_id', 'member', 'name'));
  await page.keyboard.press('ArrowDown');
  expect(await focusOf(page)).toEqual(cell('member.email', 'member', 'name'));
  await page.keyboard.press('ArrowRight');
  expect(await focusOf(page)).toEqual(cell('member.email', 'member', 'type'));
  // 오른쪽 끝은 가상 칸 default에서 멈춘다
  for (let k = 0; k < 5; k++) await page.keyboard.press('ArrowRight');
  expect(await focusOf(page)).toEqual(cell('member.email', 'member', 'default'));
  await page.keyboard.press('ArrowDown');
  expect(await focusOf(page)).toEqual({
    kind: 'addRow',
    id: 'member',
    level: 'inner',
    tableId: 'member',
  });
  await page.keyboard.press('ArrowUp');
  expect(await focusOf(page)).toEqual(cell('member.email', 'member', 'default'));
  expect(await page.evaluate(() => window.erdHarness.modelJson())).toBe(json);

  // (5) 관계 초점: 기본 동작을 막지 않고 아무것도 바꾸지 않는다
  await page.evaluate(() => {
    window.erdHarness.setFocusTo({
      kind: 'relationship',
      id: 'r1',
      level: 'inner',
      tableId: 'orders',
    });
  });
  const prevented = await page.evaluate(() => {
    const target = document.activeElement as HTMLElement;
    const event = new KeyboardEvent('keydown', {
      key: 'ArrowRight',
      bubbles: true,
      cancelable: true,
    });
    target.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(prevented).toBe(false);
  expect((await focusOf(page))?.kind).toBe('relationship');
  expect(await page.evaluate(() => window.erdHarness.modelJson())).toBe(json);
});

test('AC-TED-004 두 번 누름: 설명 칸은 pointer 요청 하나', async ({ harness: page }) => {
  await mountS0(page);
  const at = await page.evaluate(() => {
    const r = window.erdHarness.cellRect('orders.memo', 'comment');
    return r && { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  if (!at) throw new Error('no comment cell');
  await page.mouse.dblclick(at.x, at.y);
  expect(await page.evaluate(() => window.erdHarness.editRequests())).toEqual([
    {
      type: 'cell',
      tableId: 'orders',
      columnId: 'orders.memo',
      field: 'comment',
      seed: null,
      source: 'pointer',
    },
  ]);
});

test('AC-TED-005 Space 화면 이동: 누른 채 끌면 화면만 옮기고 NN은 그대로', async ({
  harness: page,
}) => {
  await mountS0(page);
  await page.evaluate(() => {
    window.erdHarness.setFocusTo({
      kind: 'column',
      id: 'orders.memo',
      level: 'cell',
      tableId: 'orders',
      field: 'nn',
    });
  });
  const json = await page.evaluate(() => window.erdHarness.modelJson());
  const before = await page.evaluate(() => window.erdHarness.getViewport());
  await page.keyboard.down('Space');
  await page.mouse.move(800, 600);
  await page.mouse.down();
  await page.mouse.move(850, 600, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up('Space');
  const after = await page.evaluate(() => window.erdHarness.getViewport());
  expect(after.x).toBeCloseTo(before.x - 50, 5);
  expect(await page.evaluate(() => window.erdHarness.modelJson())).toBe(json);
  // 끌기 없이 누르고 떼면 켜고 끈다
  await page.keyboard.press('Space');
  const memo = await page.evaluate(
    () =>
      window.erdHarness
        .modelSchema()
        .tables.find((t) => t.id === 'orders')
        ?.columns.find((c) => c.id === 'orders.memo')?.nullable,
  );
  expect(memo).toBe(false);
});

// SPEC-UI-003 M4 기능 표면표 F-41(design.md §9.2, acceptance.md AC-TED-005 Given "F 행 e2e는 그 값이 든 S0 변형을 load로"): 위 시험은
// 엔진 하네스의 setFocusTo로 칸 초점을 만들어 F 행 규칙(scripts/check-e2e-features.mjs)을 지키지 못한다. 그래서 캔버스 키 표면만 쓰는
// 시험을 따로 둔다: 시작 상태는 S0 불러오기(window.erdUiParts.mount)와 `orders.memo`에 `defaultValue: 'x'`가 든 변형의 load뿐이고,
// 칸 초점은 포인터로 만들며, 결과는 읽기 함수(serialize·getFocus·getCellRect)로 읽는다.
const partsOrders = (page: Page) =>
  page.evaluate(
    () => window.erdUiParts.model().tables.find((t) => t.id === 'orders')?.columns ?? [],
  );
const partsFocus = (page: Page) => page.evaluate(() => window.erdUiParts.editor().getFocus());
/** 칸 가운데를 포인터로 한 번 누른다(칸 초점). 그 점이 내장 UI에 가리지 않았는지도 본다 */
async function clickPartsCell(page: Page, id: string, field: 'key' | 'name' | 'nn'): Promise<void> {
  const at = await page.evaluate(
    ([i, f]) => {
      const host = window.erdUiParts.host();
      const canvas = host.querySelector('canvas') ?? host;
      const c = canvas.getBoundingClientRect();
      const r = window.erdUiParts.editor().getCellRect(i, f);
      if (!r) return null;
      const x = c.left + r.x + r.width / 2;
      const y = c.top + r.y + r.height / 2;
      return { x, y, onCanvas: document.elementFromPoint(x, y) === canvas };
    },
    [id, field] as const,
  );
  if (!at) throw new Error(`no cell ${id} ${field}`);
  expect(at.onCanvas, `${id} ${field} point is on the canvas (not under a part)`).toBe(true);
  await page.mouse.click(at.x, at.y);
}

test('AC-TED-005 [F-41] 표면만: 기본값이 든 S0 변형을 불러와 NN 칸 Space, 기본값 칸 Delete, 줄 수준 Alt+↑, 키 칸 Enter', async ({
  harness: page,
}) => {
  await page.evaluate(() => window.erdUiParts.mount({ schema: 's0', center: [450, 120] }));
  const text = await page.evaluate(() => {
    const schema = window.erdUiParts.model();
    const orders = schema.tables.find((t) => t.id === 'orders');
    const memo = orders?.columns.find((c) => c.id === 'orders.memo');
    if (memo) memo.defaultValue = 'x';
    return JSON.stringify(schema);
  });
  expect(
    await page.evaluate(
      (t) => window.erdUiParts.editor().load({ format: 'json', text: t }).ok,
      text,
    ),
  ).toBe(true);
  const memo = async () => (await partsOrders(page)).find((c) => c.id === 'orders.memo');
  expect(await memo()).toMatchObject({ nullable: true, primaryKey: false, defaultValue: 'x' });

  // (1) NN 칸에서 Space 누르고 뗌 → NOT NULL
  await clickPartsCell(page, 'orders.memo', 'nn');
  expect(await partsFocus(page)).toMatchObject({ id: 'orders.memo', level: 'cell', field: 'nn' });
  await page.keyboard.press('Space');
  expect((await memo())?.nullable).toBe(false);

  // (4) 오른쪽 기본값 칸에서 Delete → 기본값 지움
  await page.keyboard.press('ArrowRight');
  expect(await partsFocus(page)).toMatchObject({ id: 'orders.memo', field: 'default' });
  await page.keyboard.press('Delete');
  expect((await memo())?.defaultValue).toBeUndefined();

  // (6) 줄 수준 member_id에서 Alt+ArrowUp → memo 위로
  await clickPartsCell(page, 'orders.member_id', 'name');
  await page.keyboard.press('Escape');
  expect(await partsFocus(page)).toMatchObject({ id: 'orders.member_id', level: 'inner' });
  await page.keyboard.press('Alt+ArrowUp');
  expect((await partsOrders(page)).map((c) => c.id)).toEqual([
    'orders.order_id',
    'orders.member_id',
    'orders.memo',
  ]);
  expect(await partsFocus(page)).toMatchObject({ id: 'orders.member_id', level: 'inner' });

  // (3) 키 칸에서 Enter → 기본 키
  await clickPartsCell(page, 'orders.memo', 'key');
  await page.keyboard.press('Enter');
  expect(await memo()).toMatchObject({ primaryKey: true, nullable: false });
});
