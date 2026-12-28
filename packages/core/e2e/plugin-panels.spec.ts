// SPEC-PLUGIN-002 M1 — 플러그인 화면 자리의 브라우저 확인 (AC-PLG2-003 [F-67], AC-PLG2-004 [F-68]; REQ-PLG2-003·004, design.md §5.1·§5.2).
// 에디터는 support/plugin-harness.ts의 mount가 실제 WebGL2 엔진과 내장 UI로 만들고, web 단계 런타임으로 시험 플러그인(컬럼 섹션 하나,
// 패널 하나)을 붙인다. 시험은 포인터·키로만 움직인다. 화면은 .local/verify/SPEC-PLUGIN-002/에 남긴다(E10 실제 화면 확인).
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

async function mount(page: Page, inspectorWhenEmpty: 'show' | 'hide'): Promise<void> {
  await page.evaluate(
    (mode) => window.erdPlugins.mount({ ui: { inspectorWhenEmpty: mode } }),
    inspectorWhenEmpty,
  );
  await frames(page, 3);
}

async function shot(page: Page, name: string): Promise<void> {
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, name) });
}

test('AC-PLG2-003 [F-67] 컬럼을 고르면 플러그인 섹션이 속성 패널 끝에 생김', async ({
  harness: page,
}) => {
  await mount(page, 'show');
  const sections = page.locator('[data-erd-part="inspector"] [data-erd-plugin-section]');
  await expect(sections).toHaveCount(0);
  // 컬럼 email 이름 칸을 캔버스에서 누른다
  const point = await page.evaluate(() => window.erdPlugins.namePoint('member.email'));
  if (!point) throw new Error('no name point for member.email');
  await page.mouse.click(point.x, point.y);
  await frames(page);
  await expect(sections).toHaveCount(1);
  const section = sections.first();
  await expect(section).toHaveAttribute('data-erd-plugin-section', 'probe.web/note');
  await expect(section.locator('h3')).toHaveText('시험 섹션');
  await expect(section.locator('input[data-probe-section="member.email"]')).toBeVisible();
  // 섹션은 본문의 마지막 자식이다
  const last = await page.evaluate(() => {
    const body = document.querySelector('[data-erd-part="inspector"] [data-erd-body]');
    return body?.lastElementChild?.getAttribute('data-erd-plugin-section') ?? null;
  });
  expect(last).toBe('probe.web/note');
  expect(await page.evaluate(() => window.erdPlugins.failures())).toEqual([]);
  await shot(page, 'm1-f67-section.png');
});

test('AC-PLG2-004 [F-68] 비었을 때 숨김에서 F6이 패널 단추로 감', async ({ harness: page }) => {
  await mount(page, 'hide');
  const panels = page.locator('[data-erd-slot="inspector"] > [data-erd-plugin-panels]');
  await expect(panels).toBeVisible();
  await expect(page.locator('[data-erd-part="inspector"]')).toBeHidden();
  const region = panels.locator('section[role="region"]');
  await expect(region).toHaveCount(1);
  await expect(region).toHaveAccessibleName('시험 패널');
  // 빈 캔버스를 눌러 캔버스에 초점을 둔다(선택 없음)
  const box = await page.evaluate(() => {
    const r = window.erdPlugins.host().getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height - 200 };
  });
  await page.mouse.click(box.x, box.y);
  await frames(page);
  await page.keyboard.press('F6');
  const focused = await page.evaluate(() => {
    const a = document.activeElement as HTMLElement | null;
    return {
      panel: a?.dataset.probePanel ?? null,
      selection: window.erdPlugins.editor().getSelection(),
    };
  });
  expect(focused).toEqual({ panel: 'button', selection: [] });
  await shot(page, 'm1-f68-panel-focus.png');
  // Esc는 선택을 바꾸지 않고 캔버스로 돌아간다
  await page.keyboard.press('Escape');
  const back = await page.evaluate(() => ({
    canvas: window.erdPlugins.host().contains(document.activeElement),
    selection: window.erdPlugins.editor().getSelection(),
  }));
  expect(back).toEqual({ canvas: true, selection: [] });
  expect(await page.evaluate(() => window.erdPlugins.failures())).toEqual([]);
});
