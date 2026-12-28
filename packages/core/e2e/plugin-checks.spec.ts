// SPEC-PLUGIN-002 M4 — 점검 패널의 브라우저 확인 (AC-PLG2-016 [F-75]; REQ-PLG2-016, design.md §7.1·§7.2).
// 에디터는 support/plugin-harness.ts의 mount가 실제 WebGL2 엔진과 내장 UI로 만들고, web 단계 런타임으로 시험 플러그인 test.checks(결과 넷)를 붙인다.
// 결과를 누르거나 Enter를 누르면 패널이 공개 focusElement를 부른다. 시험은 포인터·키로만 움직이고 선택·알림 영역은 읽기만 한다.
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

const selection = (page: Page) => page.evaluate(() => window.erdPlugins.editor().getSelection());

test('AC-PLG2-016 [F-75] 점검 결과 Enter로 그 컬럼 선택', async ({ harness: page }) => {
  await page.evaluate(() => window.erdPlugins.mount({ plugin: 'checks' }));
  await frames(page, 3);
  const panel = page.locator('[data-erd-plugin-panel="/erd:checks"]');
  await expect(panel).toBeVisible();
  const item = (message: string) =>
    panel.locator('[data-erd-checks-list] button', { hasText: message });
  await expect(panel.locator('[data-erd-checks-list] button')).toHaveText([
    '오류 · 이메일 형식 확인 · test.checks',
    '경고 · 지운 컬럼 · test.checks',
    '정보 · 접힌 그룹 안 · test.checks',
    '정보 · 대상 없음 · test.checks',
  ]);
  const announcer = page.locator('[data-erd-announcer]');
  await expect(announcer).toHaveText('점검 결과 4개');
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, 'm4-checks-panel.png') });

  // 포인터로 먼저: 있는 컬럼 → 그 컬럼 하나만 선택, 속성 패널이 그 컬럼을 보인다
  await item('이메일 형식 확인').click();
  await frames(page);
  expect(await selection(page)).toEqual(['member.email']);
  await expect(page.locator('[data-erd-part="inspector"]')).toBeVisible();
  expect(
    await page.evaluate(() =>
      [...document.querySelectorAll<HTMLInputElement>('[data-erd-part="inspector"] input')].some(
        (input) => input.value === 'email',
      ),
    ),
  ).toBe(true);

  // 키보드 Enter: 같은 결과
  await item('이메일 형식 확인').focus();
  await page.keyboard.press('Enter');
  await frames(page);
  expect(await selection(page)).toEqual(['member.email']);

  // 접힌 그룹 안의 컬럼: focusElement가 정한 대로(선택이 바뀌고 "찾을 수 없음" 알림 없음)
  await item('접힌 그룹 안').focus();
  await page.keyboard.press('Enter');
  await frames(page);
  const folded = await selection(page);
  expect(folded).not.toEqual(['member.email']);
  expect(folded.length).toBeGreaterThan(0);
  await expect(announcer).not.toHaveText('요소를 찾을 수 없습니다');

  // 대상 없는 결과: 아무것도 하지 않는다
  await item('대상 없음').focus();
  await page.keyboard.press('Enter');
  await frames(page);
  expect(await selection(page)).toEqual(folded);

  // 지운 컬럼: 선택 그대로, 알림 영역에 "요소를 찾을 수 없습니다"
  await item('지운 컬럼').focus();
  await page.keyboard.press('Enter');
  await frames(page);
  expect(await selection(page)).toEqual(folded);
  await expect(announcer).toHaveText('요소를 찾을 수 없습니다');
  await expect(item('지운 컬럼')).toBeFocused();
});
