import type { Page } from '@playwright/test';
import { expect, test } from './support/fixtures.js';

// SPEC-REL-001 REQ-REL-011 개정(2026-12-22): 테이블마다 좌우 하나씩인 까마귀발 상자. 내장 UI가 그리고 엔진이 누름·끌기를 판정한다.
const frames = (page: Page) =>
  page.evaluate(async () => {
    for (let k = 0; k < 4; k++) await new Promise((r) => requestAnimationFrame(() => r(null)));
  });
const rect = async (page: Page, id: string) => {
  const r = await page.evaluate((x) => window.erdUiParts.tableRect(x), id);
  if (!r) throw new Error(`no table ${id}`);
  return r;
};

for (const theme of ['light', 'dark'] as const) {
  test(`연결 손잡이 상자: 테이블 옆 가운데, 올리면 진해지고 끌면 관계가 생긴다 (${theme})`, async ({
    harness: page,
  }) => {
    await page.evaluate((t) => window.erdUiParts.mount({ fill: true, theme: t }), theme);
    const boxes = page.locator('[data-erd-connect-handle]:not([hidden])');
    await page.mouse.move(5, 795);
    await frames(page);
    await expect(boxes).toHaveCount(0);

    // 테이블에 올리면 좌우 하나씩, 높이 가운데, 상자의 3분의 1(9px)이 테이블에 겹친다
    const t = await rect(page, 'member');
    const middle = (t.top + t.bottom) / 2;
    await page.mouse.move((t.left + t.right) / 2, t.top + 10);
    await frames(page);
    await expect(boxes).toHaveCount(2);
    const left = await boxes.nth(0).boundingBox();
    const right = await boxes.nth(1).boundingBox();
    if (!left || !right) throw new Error('no box');
    expect([right.width, right.height]).toEqual([28, 28]);
    expect(Math.abs(right.x - t.right + 9)).toBeLessThanOrEqual(1);
    expect(Math.abs(t.left + 9 - left.x - left.width)).toBeLessThanOrEqual(1);
    expect(Math.abs(right.y + 14 - middle)).toBeLessThanOrEqual(1);
    // 다른 컬럼으로 옮겨도 그 자리다
    await page.mouse.move((t.left + t.right) / 2, t.bottom - 6);
    await frames(page);
    expect(await boxes.nth(1).boundingBox()).toEqual(right);
    await page.screenshot({ path: `e2e/out/connect-handle-${theme}.png` });

    // 고르기만 한 테이블에는 없다: 누른 뒤 포인터가 떠나면 사라진다
    await page.mouse.click((t.left + t.right) / 2, t.top + 10);
    await page.mouse.move(5, 795);
    await frames(page);
    await expect(boxes).toHaveCount(0);
    await page.mouse.move((t.left + t.right) / 2, t.top + 10);
    await frames(page);

    // 상자로 옮기는 동안 사라지지 않고, 올리면 진해지며 안내가 뜬다
    await page.mouse.move(right.x + 14, right.y + 14, { steps: 12 });
    await frames(page);
    await expect(boxes.nth(1)).toHaveAttribute('data-erd-hot', '');
    await expect(boxes.nth(1).locator('span')).toHaveText('끌어서 관계 만들기');
    await expect(boxes.nth(1).locator('span')).toBeVisible();
    await page.screenshot({ path: `e2e/out/connect-handle-${theme}-hot.png` });

    // 끌어서 다른 테이블 헤더에 놓으면 이 테이블이 부모인 관계 하나
    const count = () => page.evaluate(() => window.erdUiParts.model().relationships.length);
    const before = await count();
    const o = await rect(page, 'orders');
    await page.mouse.down();
    await page.mouse.move((o.left + o.right) / 2, o.top + 10, { steps: 6 });
    await page.mouse.up();
    await frames(page);
    expect(await count()).toBe(before + 1);
    const made = await page.evaluate(() => window.erdUiParts.model().relationships.at(-1));
    expect(made).toMatchObject({ parentTableId: 'member', childTableId: 'orders' });
  });
}

test('컬럼을 고르면 순서 손잡이와 꾸밈·삭제 단추가 연결 손잡이와 겹치지 않는다', async ({
  harness: page,
}) => {
  await page.evaluate(() => window.erdUiParts.mount({ fill: true }));
  const rows = await page.evaluate(
    () => window.erdUiParts.model().tables.find((x) => x.id === 'member')?.columns.length ?? 0,
  );
  for (let k = 0; k < rows; k++) {
    const p = await page.evaluate((r) => window.erdUiParts.rowPoint('member', r, 40), k);
    if (!p) throw new Error('no row');
    await page.mouse.click(p.x, p.y);
    await frames(page);
    const boxes = await page.locator('[data-erd-connect-handle]:not([hidden])').all();
    expect(boxes.length).toBeGreaterThan(0);
    const tools = page.locator(
      '[data-erd-column-handle]:not([hidden]),[data-erd-column-tools]:not([hidden])',
    );
    expect(await tools.count()).toBeGreaterThan(0);
    for (const tool of await tools.all()) {
      const a = await tool.boundingBox();
      for (const box of boxes) {
        const b = await box.boundingBox();
        if (!a || !b) throw new Error('no box');
        const apart =
          a.x + a.width <= b.x ||
          b.x + b.width <= a.x ||
          a.y + a.height <= b.y ||
          b.y + b.height <= a.y;
        expect(apart, `row ${k}`).toBe(true);
      }
    }
    if (k === Math.floor(rows / 2))
      await page.screenshot({ path: 'e2e/out/connect-handle-row.png' });
  }
});

test('떠 있는 빈 칸을 고르면 겹치는 쪽 손잡이만 숨는다', async ({ harness: page }) => {
  await page.evaluate(() => window.erdUiParts.mount({ fill: true }));
  const boxes = page.locator('[data-erd-connect-handle]:not([hidden])');
  // member_id 행은 테이블 가운데 높이라 오른쪽 빈 칸(기본값)이 손잡이 자리와 겹친다
  await page.evaluate(() => {
    const e = window.erdUiParts.editor();
    e.setFocus({
      kind: 'column',
      id: 'member.member_id',
      tableId: 'member',
      level: 'cell',
      field: 'default',
    });
  });
  await frames(page);
  expect(
    await page.evaluate(
      () => window.erdUiParts.editor().getCellRect('member.member_id', 'default')?.virtual,
    ),
  ).toBe(true);
  const t = await rect(page, 'member');
  await page.mouse.move((t.left + t.right) / 2, t.top + 10);
  await frames(page);
  await expect(boxes).toHaveCount(1);
  await expect(boxes).toHaveAttribute('data-erd-left', '');
});

const CHIP = '[data-erd-connect-chip]:not([hidden])';
const center = (b: { x: number; y: number; width: number; height: number } | null) => {
  if (!b) throw new Error('no box');
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};
/** member의 손잡이에 머물러 부채꼴을 펼친다. 손잡이 가운데를 돌려준다 */
const openFan = async (page: Page, side: 'left' | 'right') => {
  const t = await rect(page, 'member');
  await page.mouse.move((t.left + t.right) / 2, t.top + 10);
  await frames(page);
  const box = page.locator('[data-erd-connect-handle]:not([hidden])').nth(side === 'left' ? 0 : 1);
  const at = center(await box.boundingBox());
  await page.mouse.move(at.x, at.y, { steps: 8 });
  await expect(page.locator(CHIP)).toHaveCount(6);
  await page.waitForTimeout(250);
  return at;
};

for (const side of ['right', 'left'] as const) {
  test(`손잡이에 머물면 관계 종류 여섯이 같은 거리로 펼쳐지고, 하나를 끌면 그 종류로 생긴다 (${side})`, async ({
    harness: page,
  }) => {
    await page.evaluate(
      (s) =>
        window.erdUiParts.mount({
          fill: true,
          theme: s === 'left' ? 'dark' : 'light',
          center: [320, 100],
        }),
      side,
    );
    const hub = await openFan(page, side);
    const chips = page.locator(CHIP);
    const at = [];
    for (const chip of await chips.all()) at.push(center(await chip.boundingBox()));
    const sign = side === 'right' ? 1 : -1;
    for (const c of at) {
      expect(Math.abs(Math.hypot(c.x - hub.x, c.y - hub.y) - 74)).toBeLessThanOrEqual(1);
      expect((c.x - hub.x) * sign).toBeGreaterThan(0);
    }
    // 위에서 아래로 같은 간격이라 서로 겹치지 않는다
    for (let k = 1; k < 6; k++) expect((at[k]?.y ?? 0) - (at[k - 1]?.y ?? 0)).toBeCloseTo(28, 0);
    // 셋째(1 : 1)에 올리면 진해지고 이름이 뜬다. 가는 동안 접히지 않는다
    const third = at[2];
    if (!third) throw new Error('no chip');
    await page.mouse.move(third.x, third.y, { steps: 10 });
    await frames(page);
    await expect(chips).toHaveCount(6);
    await expect(chips.nth(2)).toHaveAttribute('data-erd-hot', '');
    await expect(chips.nth(2).locator('span')).toHaveText('1 : 1');
    await page.screenshot({ path: `e2e/out/connect-fan-${side}.png` });

    // 누르고 끌지 않고 놓으면 종류만 바뀐다: 모델 그대로, 막대 단추 이름이 바뀐다
    const count = () => page.evaluate(() => window.erdUiParts.model().relationships.length);
    const before = await count();
    await page.mouse.down();
    await page.mouse.up();
    await frames(page);
    expect(await count()).toBe(before);
    await expect(chips.nth(2)).toHaveAttribute('data-erd-picked', '');
    await expect(
      page.locator('[data-erd-part="editTools"] button[aria-label*="하나 대 하나"]').first(),
    ).toBeVisible();

    // 넷째(1 : 0..1)를 자식 테이블로 끌면 그 종류로 관계가 생긴다. 끄는 동안 부채꼴은 없다
    const fourth = at[3];
    const o = await rect(page, 'orders');
    if (!fourth) throw new Error('no chip');
    await page.mouse.move(fourth.x, fourth.y);
    await page.mouse.down();
    await page.mouse.move((o.left + o.right) / 2, o.top + 10, { steps: 6 });
    await frames(page);
    await expect(chips).toHaveCount(0);
    await page.mouse.up();
    await frames(page);
    expect(await count()).toBe(before + 1);
    expect(await page.evaluate(() => window.erdUiParts.model().relationships.at(-1))).toMatchObject(
      {
        parentTableId: 'member',
        childTableId: 'orders',
        parentCardinality: 'one',
        childCardinality: 'zeroOrOne',
        identifying: false,
      },
    );
  });
}

test('부채꼴은 스쳐 지나가면 펼쳐지지 않고, 밖으로 나가면 접힌다', async ({ harness: page }) => {
  await page.evaluate(() => window.erdUiParts.mount({ fill: true }));
  const t = await rect(page, 'member');
  await page.mouse.move((t.left + t.right) / 2, (t.top + t.bottom) / 2);
  await frames(page);
  await page.mouse.move(t.right + 5, (t.top + t.bottom) / 2);
  await page.mouse.move(t.right + 200, t.top - 120);
  await page.waitForTimeout(300);
  await expect(page.locator(CHIP)).toHaveCount(0);
  await openFan(page, 'right');
  await page.mouse.move(t.right + 60, t.top - 160, { steps: 4 });
  await frames(page);
  await expect(page.locator(CHIP)).toHaveCount(0);
  await expect(page.locator('[data-erd-connect-handle]:not([hidden])')).toHaveCount(0);
});
