// SPEC-PLUGIN-002 M3 — 장식의 브라우저 확인 (AC-PLG2-012·013 [F-76]; REQ-PLG2-012·013, design.md §6).
// 에디터는 support/plugin-harness.ts의 mount가 실제 WebGL2 엔진과 내장 UI로 만들고, 시험 플러그인 test.deco가 컬럼 email에
// 강조(warning)·배지(error), 테이블 member에 배지(info)를 단다. 시험은 포인터로만 움직인다.
// 화면은 .local/verify/SPEC-PLUGIN-002/에 남긴다(E10: 강조, 배지와 주석 글이 겹치지 않음, 툴팁 장식 글).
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

test('AC-PLG2-013 [F-76] 장식한 컬럼 위에 머물면 툴팁에 장식 글', async ({ harness: page }) => {
  await page.evaluate(() => window.erdPlugins.mount({ plugin: 'deco' }));
  await frames(page, 4);
  expect(await page.evaluate(() => window.erdPlugins.failures())).toEqual([]);
  const header = await page.evaluate(() => window.erdPlugins.namePoint('member'));
  const email = await page.evaluate(() => window.erdPlugins.namePoint('member.email'));
  if (!header || !email) throw new Error('no name point');
  mkdirSync(SHOTS, { recursive: true });
  // 테이블 member 전체(머리 줄 배지, email 줄 강조·배지, 주석 글 끝)를 남긴다
  await page.screenshot({
    path: join(SHOTS, 'm3-highlight-badge.png'),
    clip: { x: Math.max(0, header.x - 120), y: header.y - 20, width: 420, height: 120 },
  });
  await page.mouse.move(email.x, email.y);
  const tip = page.locator('[data-erd-part="tooltip"]');
  await expect(tip).toBeVisible();
  await expect(tip.locator('div')).toHaveText([
    '로그인 이메일',
    /VARCHAR/,
    /NULL/,
    '개인정보 확인',
    '암호화 필요',
  ]);
  await page.screenshot({ path: join(SHOTS, 'm3-tooltip-notes.png') });
});
