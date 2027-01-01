// SPEC-PLUGIN-002 M2·M4 — 플러그인 명령의 브라우저 확인 (AC-PLG2-009 [F-71]·[F-72], AC-PLG2-010 [F-74], AC-PLG2-018 [F-73]; REQ-PLG2-009·010·018, design.md §5.5·§5.6·§7.3).
// 에디터는 support/plugin-harness.ts의 mount가 실제 WebGL2 엔진과 내장 UI로 만들고, web 단계 런타임으로 시험 플러그인 test.cmd
// (test/plugins/fixtures/web-cmd)를 붙인다. 명령 rename은 대상 테이블 물리 이름 끝에 _x를 붙인다. 시험은 포인터·키로만 움직인다.
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { expect, test } from './support/fixtures.js';

const SHOTS = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../../.local/verify/SPEC-PLUGIN-002',
);
const RENAME = '이름 끝에 _x';

const frames = (page: Page, n = 2) =>
  page.evaluate(async (count) => {
    for (let k = 0; k < count; k++) await new Promise((r) => requestAnimationFrame(() => r(null)));
  }, n);

async function mount(page: Page): Promise<void> {
  await page.evaluate(() => window.erdPlugins.mount({ plugin: 'cmd' }));
  await frames(page, 3);
}

async function point(page: Page, id: string): Promise<{ x: number; y: number }> {
  const p = await page.evaluate((target) => window.erdPlugins.namePoint(target), id);
  if (!p) throw new Error(`no name point for ${id}`);
  return p;
}

const memberName = (page: Page) => page.evaluate(() => window.erdPlugins.tableName('member'));

async function shot(page: Page, name: string): Promise<void> {
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, name) });
}

test('AC-PLG2-009 [F-71] 툴바 플러그인 목록에서 명령 실행', async ({ harness: page }) => {
  await mount(page);
  const p = await point(page, 'member');
  await page.mouse.click(p.x, p.y);
  await frames(page);
  const opener = page.locator('[data-erd-part="toolbar"] [data-erd-plugin-commands]');
  await expect(opener).toHaveCount(1);
  await opener.click();
  const items = page.locator('[data-erd-plugin-command-list] [role="menuitem"]');
  await expect(items).toHaveText([RENAME, '이름 묻기', '알림 보내기']);
  await shot(page, 'm2-toolbar-commands.png');
  await page.getByRole('menuitem', { name: RENAME }).click();
  await frames(page);
  expect(await memberName(page)).toBe('member_x');
  await expect(page.locator('[data-erd-plugin-command-list]')).toBeHidden();
  await expect(opener).toBeFocused();
  expect(await page.evaluate(() => window.erdPlugins.failures())).toEqual([]);
});

test('AC-PLG2-009 [F-72] 테이블 캔버스 메뉴 끝의 플러그인 항목', async ({ harness: page }) => {
  await mount(page);
  // 컬럼 메뉴에는 테이블 전용 명령이 없다
  const c = await point(page, 'member.email');
  await page.mouse.click(c.x, c.y, { button: 'right' });
  await frames(page);
  const menu = page.locator('[data-erd-menu]');
  await expect(menu).toBeVisible();
  await expect(menu.locator('[data-command]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await frames(page);
  const p = await point(page, 'member');
  await page.mouse.click(p.x, p.y, { button: 'right' });
  await frames(page);
  await expect(menu).toBeVisible();
  const command = menu.locator('[data-command="test.cmd:rename"]');
  await expect(command).toHaveText(RENAME);
  // 내장 항목 뒤 구분선, 그다음 플러그인 항목(메뉴의 마지막 단추)
  const order = await page.evaluate(() => {
    const m = document.querySelector('[data-erd-menu]');
    const buttons = [...(m?.querySelectorAll('button') ?? [])];
    const sep = [...(m?.querySelectorAll('[role="separator"]') ?? [])].at(-1);
    return {
      last: buttons.at(-1)?.getAttribute('data-command') ?? null,
      sepBefore: !!sep && sep.nextElementSibling === buttons.at(-1),
    };
  });
  expect(order).toEqual({ last: 'test.cmd:rename', sepBefore: true });
  await shot(page, 'm2-context-menu.png');
  await command.click();
  await frames(page);
  expect(await memberName(page)).toBe('member_x');
  await expect(menu).toBeHidden();
});

test('AC-PLG2-010 [F-74] 캔버스에서 플러그인 단축키, 입력칸에서는 안 됨', async ({
  harness: page,
}) => {
  await mount(page);
  const p = await point(page, 'member');
  await page.mouse.click(p.x, p.y);
  await frames(page);
  // 입력기 조합 중인 키는 넘긴다
  await page.evaluate(() => {
    const mac = /Mac|iPhone|iPad|iPod/.test(navigator.platform);
    window.erdPlugins.host().dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'D',
        ctrlKey: !mac,
        metaKey: mac,
        shiftKey: true,
        isComposing: true,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  expect(await memberName(page)).toBe('member');
  await page.keyboard.press('ControlOrMeta+Shift+D');
  await frames(page);
  expect(await memberName(page)).toBe('member_x');
  expect(await page.evaluate(() => window.erdPlugins.cmd().rename)).toBe(1);
  // 속성 패널 입력칸에서는 부르지 않는다
  const input = page.locator('[data-erd-part="inspector"] input').first();
  await input.focus();
  await page.keyboard.press('ControlOrMeta+Shift+D');
  await frames(page);
  expect(await page.evaluate(() => window.erdPlugins.cmd().rename)).toBe(1);
  // 엔진 키는 그대로다: 캔버스에서 Mod+Z가 이름 바꾸기를 되돌린다
  await page.mouse.click(p.x, p.y);
  await frames(page);
  await page.keyboard.press('ControlOrMeta+Z');
  await frames(page);
  expect(await memberName(page)).toBe('member');
  expect(await page.evaluate(() => window.erdPlugins.warnings())).toEqual([]);
});

test('AC-PLG2-018 [F-73] 내보내기 메뉴의 플러그인 항목과 빠진 플러그인 안내', async ({
  harness: page,
}) => {
  // 문서 meta.plugins에 test.cmd(실림)와 x.missing(안 실림)이 있다
  await page.evaluate(() => window.erdPlugins.mount({ plugin: 'cmd', missing: true }));
  await frames(page, 3);
  const p = await point(page, 'member');
  await page.mouse.click(p.x, p.y);
  await frames(page);
  await page.locator('[data-erd-part="toolbar"] [aria-label="파일"]').click();
  const menu = page.locator('[data-erd-part="importExportMenu"]');
  await expect(menu).toBeVisible();
  const notes = menu.locator('[role="note"]');
  await expect(notes).toHaveText([
    'This document uses plugin x.missing, which is not loaded; output does not include its content.',
  ]);
  // 안내는 형식 목록 앞, 플러그인 항목은 형식 뒤
  const order = await page.evaluate(() => {
    const m = document.querySelector('[data-erd-part="importExportMenu"]');
    const note = m?.querySelector('[role="note"]');
    const list = m?.querySelector('ul');
    const command = m?.querySelector('[data-command="test.cmd:rename"]');
    const following = Node.DOCUMENT_POSITION_FOLLOWING;
    return {
      noteBeforeList: !!note && !!list && (note.compareDocumentPosition(list) & following) !== 0,
      listBeforeCommand:
        !!list && !!command && (list.compareDocumentPosition(command) & following) !== 0,
    };
  });
  expect(order).toEqual({ noteBeforeList: true, listBeforeCommand: true });
  await shot(page, 'm4-missing-plugin-note.png');
  await menu.locator('[data-command="test.cmd:rename"]').click();
  await frames(page);
  expect(await memberName(page)).toBe('member_x');
  await expect(menu).toBeHidden();
});
