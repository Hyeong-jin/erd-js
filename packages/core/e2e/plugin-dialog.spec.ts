// SPEC-PLUGIN-002 M2 — 플러그인 대화상자·토스트의 브라우저 확인 (AC-PLG2-007 [F-69], AC-PLG2-008 [F-70]; REQ-PLG2-007·008, design.md §5.3·§5.4).
// 에디터는 support/plugin-harness.ts의 mount가 실제 WebGL2 엔진과 내장 UI로 만들고, web 단계 런타임으로 시험 플러그인 test.cmd
// (test/plugins/fixtures/web-cmd)를 붙인다. 시험은 포인터·키로만 움직인다. 화면은 .local/verify/SPEC-PLUGIN-002/에 남긴다(E10).
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { expect, test } from './support/fixtures.js';

const SHOTS = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../../.local/verify/SPEC-PLUGIN-002',
);

const frames = (page: Page, n = 2) =>
  page.evaluate(async (count) => {
    for (let k = 0; k < count; k++) await new Promise((r) => requestAnimationFrame(() => r(null)));
  }, n);

async function mount(page: Page): Promise<void> {
  await page.evaluate(() => window.erdPlugins.mount({ plugin: 'cmd' }));
  await frames(page, 3);
}

async function pick(page: Page, label: string): Promise<void> {
  await page.locator('[data-erd-part="toolbar"] [data-erd-plugin-commands]').click();
  await page.getByRole('menuitem', { name: label }).click();
  await frames(page);
}

async function shot(page: Page, name: string): Promise<void> {
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, name) });
}

test('AC-PLG2-007 [F-69] 모달 대화상자 안에서 Tab이 돌고 Esc가 초점을 돌려줌', async ({
  harness: page,
}) => {
  await mount(page);
  await pick(page, '이름 묻기');
  const dialog = page.locator('[data-erd-dialog-layer] [role="dialog"]');
  await expect(dialog).toHaveCount(1);
  await expect(dialog).toHaveAttribute('aria-modal', 'true');
  await expect(dialog).toHaveAccessibleName('이름 묻기');
  await expect(dialog.getByLabel('새 이름')).toBeFocused();
  await shot(page, 'm2-dialog.png');
  const inside = () =>
    page.evaluate(
      () => !!document.activeElement?.closest('[data-erd-dialog-layer] [role="dialog"]'),
    );
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('Tab');
    expect(await inside()).toBe(true);
  }
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('Shift+Tab');
    expect(await inside()).toBe(true);
  }
  // F6도 층 밖 구역으로 나가지 않는다
  await page.keyboard.press('F6');
  expect(await inside()).toBe(true);
  await page.keyboard.press('Escape');
  await frames(page);
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('[data-erd-part="toolbar"] [data-erd-plugin-commands]')).toBeFocused();
  expect(await page.evaluate(() => window.erdPlugins.cmd().results)).toEqual(['cancel']);
  expect(await page.evaluate(() => window.erdPlugins.failures())).toEqual([]);
});

test('AC-PLG2-008 [F-70] 토스트 글이 알림 영역에 한 번 쓰임', async ({ harness: page }) => {
  await mount(page);
  const announcer = page.locator('[data-erd-announcer]');
  await expect(announcer).toHaveAttribute('aria-live', 'polite');
  await pick(page, '알림 보내기');
  await frames(page, 2);
  await expect(announcer).toHaveText('적용함');
  const toast = page.locator('[data-erd-dialog-layer] [data-erd-toast]');
  await expect(toast).toHaveCount(1);
  await expect(toast).toHaveText('적용함');
  await shot(page, 'm2-toast.png');
  // 같은 글을 다시 보내도 알림 영역에는 한 번만 있고 토스트도 하나다
  await pick(page, '알림 보내기');
  await frames(page, 2);
  await expect(announcer).toHaveText('적용함');
  await expect(toast).toHaveCount(1);
  // 토스트에는 누를 것이 없다
  await expect(toast.locator('button,a,input')).toHaveCount(0);
});
