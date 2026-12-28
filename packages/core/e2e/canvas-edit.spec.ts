// SPEC-CANVAS-001 M4 — 메모 글 편집 칸 브라우저 시험(AC-CAN-015, REQ-CAN-015, design.md §4.6).
// 에디터는 support/ui-m3-harness.ts(window.erdUiParts)가 실제 WebGL2 엔진과 내장 UI로 C0(test/support/canvas-fixture.ts)를 불러 만든다.
// 조작은 마우스·키보드 입력이고, 하네스로는 불러오기와 결과 읽기만 한다. 실행 취소 단계는 commandSteps(change 알림 중 'command')로 잰다.
import type { Page } from '@playwright/test';
import type { CanvasBoxObject } from '../src/model/types.js';
import { expect, test } from './support/fixtures.js';

type MountOptions = Parameters<Window['erdUiParts']['mount']>[0];

test.use({ viewport: { width: 1400, height: 900 } });

const mount = (page: Page) =>
  page.evaluate((o) => window.erdUiParts.mount(o), {
    fill: true,
    schema: 'c0',
    center: [400, 300],
    snap: false,
  } as MountOptions);
const frames = (page: Page, n = 3) =>
  page.evaluate(async (count) => {
    for (let k = 0; k < count; k++) await new Promise((r) => requestAnimationFrame(() => r(null)));
  }, n);
const steps = (page: Page): Promise<number> =>
  page.evaluate(() => window.erdUiParts.commandSteps());
const noteText = async (page: Page): Promise<string | undefined> =>
  (
    (await page.evaluate(() => window.erdUiParts.model())).canvasObjects?.find(
      (o) => o.id === 'note_1',
    ) as CanvasBoxObject | undefined
  )?.text;
/** note_1의 화면 사각형(페이지 CSS px). getElementRect는 캔버스 기준이라 캔버스 왼쪽 위를 더한다 */
const noteRect = (page: Page) =>
  page.evaluate(() => {
    const r = window.erdUiParts.editor().getElementRect('note_1');
    const c = window.erdUiParts.host().querySelector('canvas')?.getBoundingClientRect();
    if (!r || !c) return null;
    return {
      left: c.left + r.x,
      top: c.top + r.y,
      right: c.left + r.x + r.width,
      bottom: c.top + r.y + r.height,
    };
  });

test('AC-CAN-015 메모 두 번 누르기 = 그 자리 글 칸, 입력 뒤 Esc = 명령 하나, 바꾸지 않고 바깥 누르기 = 명령 없음', async ({
  harness: page,
}) => {
  await mount(page);
  await frames(page);
  const rect = await noteRect(page);
  if (!rect) throw new Error('note_1 is not drawn');
  const center = { x: (rect.left + rect.right) / 2, y: (rect.top + rect.bottom) / 2 };

  // (1) 두 번 누르면 textarea가 note_1 사각형 위에 열리고 초점이 있다
  await page.mouse.dblclick(center.x, center.y);
  const box = page.locator('textarea[aria-label="글 편집"]');
  await expect(box).toBeVisible();
  await expect(box).toBeFocused();
  const b = await box.boundingBox();
  if (!b) throw new Error('no textarea box');
  expect(b.x).toBeGreaterThanOrEqual(rect.left - 1);
  expect(b.y).toBeGreaterThanOrEqual(rect.top - 1);
  expect(b.x + b.width).toBeLessThanOrEqual(rect.right + 1);
  expect(b.y + b.height).toBeLessThanOrEqual(rect.bottom + 1);
  await expect(box).toHaveValue('할 일\n색인 보기');

  // (2) "x", Enter, "y", Esc → 원래 글 + "x\ny", 단계 +1
  const before = await steps(page);
  await page.keyboard.type('x');
  await page.keyboard.press('Enter');
  await page.keyboard.type('y');
  await page.keyboard.press('Escape');
  await expect(box).toHaveCount(0);
  expect(await noteText(page)).toBe('할 일\n색인 보기x\ny');
  expect(await steps(page)).toBe(before + 1);

  // (3) 다시 열고 바꾸지 않고 바깥(빈 곳)을 누르면 단계가 그대로다
  await frames(page);
  await page.mouse.dblclick(center.x, center.y);
  await expect(box).toBeVisible();
  const after = await steps(page);
  await page.mouse.click(rect.right + 400, rect.top - 40);
  await expect(box).toHaveCount(0);
  expect(await steps(page)).toBe(after);
  expect(await noteText(page)).toBe('할 일\n색인 보기x\ny');
});
