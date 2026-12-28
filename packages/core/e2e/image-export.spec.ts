// PNG 내보내기(@erd-js/core/image, 파일 메뉴의 png 줄): 실제 WebGL2 엔진으로 만든 그림을 내려받아 본다.
// 시작 문서(ui-m3-harness)의 주제 영역은 sa1(member 하나)과 sa2(빈 영역)다
import { readFileSync } from 'node:fs';
import type { Download, Page } from '@playwright/test';
import { LABELS as L } from '../src/ui/labels.js';
import { expect, test } from './support/fixtures.js';
import { revealing } from './support/toolbar-overflow.js';

const menu = (page: Page) => page.locator('[data-erd-part="importExportMenu"]');
const row = (page: Page) => menu(page).locator('[data-image]');
const openMenu = async (page: Page): Promise<void> => {
  const file = page.locator(`[data-erd-part="toolbar"] [aria-label="${L.filePanel}"]`);
  await revealing(file).click();
  await expect(menu(page)).toBeVisible();
};
const save = async (page: Page, range: string): Promise<Download> => {
  await openMenu(page);
  await row(page).locator('select').selectOption({ label: range });
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    row(page).locator('[data-action="export"]').click(),
  ]);
  return download;
};

/** PNG 서명을 확인하고 그림의 크기와 바탕색이 아닌 점의 비율을 잰다 */
async function inspect(page: Page, download: Download) {
  const bytes = readFileSync(await download.path());
  expect([...bytes.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  return page.evaluate(async (base64) => {
    const data = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([data], { type: 'image/png' }));
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const pen = canvas.getContext('2d');
    if (!pen) throw new Error('no 2d context');
    pen.drawImage(bitmap, 0, 0);
    const px = pen.getImageData(0, 0, bitmap.width, bitmap.height).data;
    let drawn = 0;
    for (let i = 0; i < px.length; i += 4)
      if (px[i] !== px[0] || px[i + 1] !== px[1] || px[i + 2] !== px[2]) drawn++;
    return {
      width: bitmap.width,
      height: bitmap.height,
      drawn: drawn / (bitmap.width * bitmap.height),
      background: [px[0], px[1], px[2]],
    };
  }, bytes.toString('base64'));
}

test('전체와 주제 영역을 PNG로 저장하고, 보고 있는 화면은 바뀌지 않는다', async ({
  harness: page,
}) => {
  await page.evaluate(() => window.erdUiParts.mount({}));
  const before = await page.evaluate(() => window.erdUiParts.state());
  const all = await save(page, L.allTables);
  expect(all.suggestedFilename()).toBe('diagram.png');
  await expect(menu(page)).toBeHidden();
  const one = await save(page, 'sa1');
  expect(one.suggestedFilename()).toBe('diagram.sa1.png');
  const whole = await inspect(page, all);
  const area = await inspect(page, one);
  // 전체에는 테이블 둘과 관계선이, sa1에는 테이블 하나가 있다
  expect(whole.width).toBeGreaterThan(area.width * 1.5);
  for (const image of [whole, area]) expect(image.drawn).toBeGreaterThan(0.05);
  expect(await page.evaluate(() => window.erdUiParts.state())).toEqual(before);
  // 화면 밖 엔진과 그 자리는 남지 않는다
  expect(await page.locator('body > div[inert]').count()).toBe(0);
});

test('어두운 테마로 보고 있으면 그림도 어둡다', async ({ harness: page }) => {
  await page.evaluate(() => window.erdUiParts.mount({}));
  const light = await inspect(page, await save(page, 'sa1'));
  await revealing(page.locator(`[data-erd-part="toolbar"] [aria-label="${L.darkTheme}"]`)).click();
  const dark = await inspect(page, await save(page, 'sa1'));
  const sum = (c: (number | undefined)[]) => c.reduce<number>((s, v) => s + (v ?? 0), 0);
  expect(sum(dark.background)).toBeLessThan(sum(light.background) / 2);
});

test('모든 주제 영역은 영역마다 파일 하나, 그릴 것이 없는 영역은 이름을 알린다', async ({
  harness: page,
}) => {
  await page.evaluate(() => window.erdUiParts.mount({}));
  const saved = await save(page, L.imageAllAreas);
  expect(saved.suggestedFilename()).toBe('diagram.sa1.png');
  await expect(row(page).getByRole('status')).toHaveText(`${L.imageFailed} diagram.sa2.png`);
  await row(page).locator('select').selectOption({ label: 'sa2' });
  await row(page).locator('[data-action="export"]').click();
  await expect(row(page).getByRole('status')).toHaveText(L.imageEmpty);
});
