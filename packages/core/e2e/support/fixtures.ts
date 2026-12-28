// 엔진 브라우저 시험 공통 고정 장치: 시험 페이지를 열고 window.erdHarness가 준비될 때까지 기다린다.
import { test as base, expect, type Page } from '@playwright/test';
import './harness-types.js';

export const test = base.extend<{ harness: Page }>({
  harness: async ({ page }, use) => {
    const url = process.env.ERD_E2E_BASE_URL;
    if (!url) throw new Error('ERD_E2E_BASE_URL is not set (global setup did not run)');
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(url);
    await page.waitForFunction(() => 'erdHarness' in window);
    await use(page);
    await page.evaluate(() => {
      window.erdHarness.release();
      window.erdMulti.release();
      window.erdLifecycle.releaseAll();
      window.erdLayout.release();
      window.erdApi.release();
      window.erdUi.release();
      window.erdUiMap.release();
      window.erdUiParts.release();
      window.erdPlugins.release();
    });
    expect(errors, 'page errors').toEqual([]);
  },
});

export { expect };
