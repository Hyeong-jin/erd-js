// 붙박이 배치(제품 기본값, 2027-01-01 사용자 결정): 오른쪽 패널의 접근성과, 캔버스의 테이블을 주제 영역 탭에 끌어 넣기.
// 다른 시험의 하네스는 띄운 배치를 기본으로 하므로 여기서 'docked'를 고른다.
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { LABELS as L } from '../src/ui/labels.js';
import { expect, test } from './support/fixtures.js';

const mount = async (page: Page): Promise<void> => {
  await page.evaluate(() =>
    window.erdUiParts.mount({ schema: 'a0', center: [400, 200], ui: { arrangement: 'docked' } }),
  );
  await frames(page);
};
const frames = (page: Page, n = 3) =>
  page.evaluate(async (count) => {
    for (let k = 0; k < count; k++) await new Promise((r) => requestAnimationFrame(() => r(null)));
  }, n);

test('오른쪽 패널의 속성·테이블 목록 탭: 밝은·어두운 테마에서 WCAG 2.1 A·AA 위반 0건, 캔버스와 겹치지 않는다', async ({
  harness: page,
}) => {
  await mount(page);
  await page.evaluate(() => window.erdUiParts.select('orders'));
  // 1000px부터는 열린 채 시작한다
  const wing = page.locator('[data-erd-wing]');
  await expect(wing).toBeVisible();
  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate((t) => window.erdUiParts.editor().setTheme(t), theme);
    for (const tab of [L.wingProps, L.wingTables]) {
      await wing.getByRole('tab', { name: tab }).click();
      await frames(page);
      const scan = await new AxeBuilder({ page })
        .include('[data-erd-wing]')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      expect(
        scan.violations.map((v) => [v.id, v.nodes.map((n) => n.target.join(' '))]),
        `${theme} ${tab}`,
      ).toEqual([]);
    }
  }
  const box = await wing.boundingBox();
  const insets = await page.evaluate(() => window.erdUiParts.editor().getViewInsets());
  expect(insets.right).toBeGreaterThanOrEqual(box?.width ?? Infinity);
});

test('캔버스의 테이블을 다른 주제 영역 탭에 놓으면 그 영역에 들고, 원래 자리는 그대로다', async ({
  harness: page,
}) => {
  await mount(page);
  const model = () => page.evaluate(() => window.erdUiParts.model());
  const before = await model();
  const area = before.subjectAreas[0];
  const table = before.tables.find((t) => !area?.tableIds.includes(t.id));
  if (!area || !table) throw new Error('fixture');
  await page.evaluate((id) => window.erdUiParts.select(id), table.id);
  await frames(page);
  const from = await page.evaluate((id) => window.erdUiParts.namePoint(id), table.id);
  const tab = await page
    .locator('[data-erd-area-strip]')
    .getByRole('tab', { name: area.name, exact: true })
    .boundingBox();
  if (!from || !tab) throw new Error('no points');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 20, from.y + 20, { steps: 4 });
  await page.mouse.move(tab.x + tab.width / 2, tab.y + tab.height / 2, { steps: 8 });
  await page.mouse.up();
  await frames(page);
  const after = await model();
  expect(after.subjectAreas.find((a) => a.id === area.id)?.tableIds).toContain(table.id);
  expect(after.tables.find((t) => t.id === table.id)?.position).toEqual(table.position);
});

test('"관계 만들기…" 목록은 그 테이블 옆에 열리고, 오른쪽이 패널로 막히면 왼쪽에 열린다', async ({
  harness: page,
}) => {
  await mount(page);
  const list = page.locator('[data-erd-connect-list]');
  const open = async () => {
    const p = await page.evaluate(() => window.erdUiParts.namePoint('orders'));
    if (!p) throw new Error('no orders');
    await page.mouse.click(p.x, p.y, { button: 'right' });
    await page.locator('[data-erd-menu]').getByText(L.createRelationshipTo).click();
    const box = await list.boundingBox();
    const table = await page.evaluate(() => window.erdUiParts.elementRect('orders'));
    if (!box || !table) throw new Error('no list');
    await page.keyboard.press('Escape');
    return { box, table };
  };
  const left = await open();
  expect(left.box.x + left.box.width).toBeCloseTo(left.table.x - 8, 0);
  expect(left.box.y).toBeCloseTo(left.table.y, 0);

  await page.locator(`[data-erd-part="toolbar"] [aria-label="${L.wing}"]`).click();
  await frames(page);
  const right = await open();
  expect(right.box.x).toBeCloseTo(right.table.x + right.table.width + 8, 0);
  expect(right.box.y).toBeCloseTo(right.table.y, 0);
});

test('컬럼 옆 꾸밈·삭제 단추는 오른쪽 패널에 가릴 자리면 테이블 왼쪽에 나온다', async ({
  harness: page,
}) => {
  await mount(page);
  await page.evaluate(() => {
    window.erdUiParts.focusHost();
    const editor = window.erdUiParts.editor();
    const id =
      window.erdUiParts.model().tables.find((t) => t.id === 'orders')?.columns[1]?.id ?? '';
    editor.focusElement(id);
    editor.setFocus({ kind: 'column', id, level: 'inner', tableId: 'orders' });
    editor.setViewport({ x: -100, y: -100, zoom: 1 });
  });
  const tools = page.locator('[data-erd-column-tools]');
  const place = async () => {
    await frames(page);
    const [bar, table] = [
      await tools.boundingBox(),
      await page.evaluate(() => window.erdUiParts.elementRect('orders')),
    ];
    if (!bar || !table) throw new Error('no tools');
    return bar.x + bar.width <= table.x
      ? 'left'
      : bar.x >= table.x + table.width
        ? 'right'
        : 'over';
  };
  const first = await place();
  await page.locator(`[data-erd-part="toolbar"] [aria-label="${L.wing}"]`).click();
  expect([first, await place()]).toEqual(['left', 'right']);
});
