import { readFileSync } from 'node:fs';
import { parseErd } from '../src/formats/erd/index.js';
import type { Schema } from '../src/model/types.js';
import { expect, test } from './support/fixtures.js';

// 자동 배치 되풀이 정리(2026-12-23 사용자 결정): Shift+L로 배치한 그대로 다시 누르면 조금씩 정리하고, 더 없으면 알린다.
test('Shift+L을 되풀이하면 몇 개만 옮겨 정리하고, 한 번 누름은 실행 취소 한 번이며, 더 없으면 문구가 뜬다', async ({
  harness: page,
}) => {
  const parsed = parseErd(
    readFileSync(new URL('../../../examples/erd/05-hr.erd', import.meta.url), 'utf8'),
  ) as unknown as { schema?: Schema; value?: Schema };
  const json = JSON.stringify(parsed.schema ?? parsed.value);
  await page.evaluate(async (text) => {
    const h = window.erdHarness;
    await h.mount({ tables: 0, schema: JSON.parse(text) as Schema });
    await h.waitForWebFont();
    await h.settle();
  }, json);
  const ids = (JSON.parse(json) as Schema).tables.map((t) => t.id);
  const places = () =>
    page.evaluate(
      (list) =>
        list.map((id) => {
          const r = window.erdHarness.tableRect(id);
          return `${r?.x},${r?.y}`;
        }),
      ids,
    );
  const message = page.getByText('더 정리할 곳이 없습니다');
  await page
    .locator('canvas')
    .first()
    .click({ position: { x: 5, y: 5 } });
  const press = async (): Promise<string[]> => {
    const before = await places();
    await page.keyboard.press('Shift+L');
    await expect
      .poll(async () => (await message.isVisible()) || `${await places()}` !== `${before}`)
      .toBe(true);
    await page.evaluate(() => window.erdHarness.settle());
    return places();
  };
  const arranged = await press();
  await page.screenshot({ path: 'e2e/out/refine-0.png' });
  const once = await press();
  const moved = once.filter((p, i) => p !== arranged[i]).length;
  expect(moved).toBeGreaterThan(0);
  expect(moved).toBeLessThanOrEqual(6);
  await page.screenshot({ path: 'e2e/out/refine-1.png' });
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(places).toEqual(arranged);
  // 실행 취소로 돌아온 자리에서는 처음부터 배치하고(바뀔 것이 없음) 바로 정리한다
  expect(await press()).toEqual(once);
  for (let k = 0; k < 8 && !(await message.isVisible()); k++) await press();
  await expect(message).toBeVisible();
  await page.screenshot({ path: 'e2e/out/refine-end.png' });
});
