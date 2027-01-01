// SPEC-REL-001 M4 배치·라벨 브라우저 시험 (REQ-REL-016 (7)·018 (5)·019·020, design.md §9.2·§9.7·§10.3, AC-REL-016 (7), AC-REL-018 (5), AC-REL-019 통로 부분, AC-REL-020 손잡이).
// 기본 부품을 붙인 에디터(support/ui-m3-harness.ts, window.erdUiParts)에서 캔버스(실제 포인터)와 내장 메뉴·속성 패널·툴바만으로 조작한다.
// 하네스로는 초기 데이터 넣기(mount)와 결과 읽기(모델·화면 상태·좌표·손잡이 자리·변경 기록)만 한다(scripts/check-e2e-features.mjs).
// 장면은 단위 시험과 같은 test/support/rel-m3.ts·rel-m4.ts(rel020: 줄기 R1~R3, R2 통로 거리 120. rel016r: rel015의 r에 route. rel018: mssql cp → cc).
import type { Page } from '@playwright/test';
import { LABELS as L } from '../src/ui/labels.js';
import { expect, test } from './support/fixtures.js';
import { revealing } from './support/toolbar-overflow.js';

type Pt = { x: number; y: number };
type SceneName = 'rel016r' | 'rel018' | 'rel020';

const mount = (page: Page, schema: SceneName, readOnly = false) =>
  page.evaluate((o) => window.erdUiParts.mount(o), {
    schema,
    readOnly,
    center: [450, 260] as [number, number],
  });
const frames = (page: Page, n = 3) =>
  page.evaluate(async (count) => {
    for (let k = 0; k < count; k++) await new Promise((r) => requestAnimationFrame(() => r(null)));
  }, n);
const model = (page: Page) => page.evaluate(() => window.erdUiParts.model());
const viewState = (page: Page) => page.evaluate(() => window.erdUiParts.state());
const changes = (page: Page) => page.evaluate(() => window.erdUiParts.changes());
const part = (page: Page, name: string) => page.locator(`[data-erd-part="${name}"]`);
const tool = (page: Page, label: string) =>
  revealing(part(page, 'toolbar').locator(`[aria-label="${label}"]`));
const menu = (page: Page) => page.locator('[data-erd-menu]');
const routeOf = async (page: Page, id: string) =>
  (await model(page)).relationships.find((r) => r.id === id)?.route;

async function linePoint(page: Page, id: string): Promise<Pt> {
  const p = await page.evaluate((x) => window.erdUiParts.relationshipPoint(x, 'middle'), id);
  if (!p) throw new Error(`no line point ${id}`);
  return p;
}
async function click(page: Page, at: Pt, button: 'left' | 'right' = 'left'): Promise<void> {
  await page.mouse.click(at.x, at.y, { button });
  await frames(page);
}
/** 관계선을 눌러 그 관계 하나를 고른다 */
async function selectLine(page: Page, id: string): Promise<void> {
  await click(page, await linePoint(page, id));
  expect((await viewState(page)).selection).toEqual([id]);
}
const laneHandles = (page: Page) => page.evaluate(() => window.erdUiParts.laneHandles());

test('AC-REL-020 [F-23] 통로 손잡이: 끌어 놓으면 통로 거리 고정 하나(드래그 중 변경 0, 실행 취소 한 번), 두 번 누르면 경로 지우기', async ({
  harness: page,
}) => {
  await mount(page, 'rel020');
  await frames(page);
  const initial = await model(page);
  // R2 선 가운데(통로 위)를 눌러 고르면 통로 손잡이 하나(24×24 이상)
  await selectLine(page, 'R2');
  const [h] = await laneHandles(page);
  if (!h) throw new Error('no lane handle');
  expect(h.width).toBeGreaterThanOrEqual(24);
  expect(h.height).toBeGreaterThanOrEqual(24);
  const { zoom } = await viewState(page);
  // 끌기: 왼쪽으로 40 CSS px. 놓기 전에는 변경 알림이 없다
  await page.mouse.move(h.x, h.y);
  await page.mouse.down();
  await page.mouse.move(h.x - 20, h.y + 30, { steps: 3 });
  await page.mouse.move(h.x - 40, h.y + 60, { steps: 3 });
  await frames(page);
  expect(await changes(page)).toEqual([]);
  await page.mouse.up();
  await frames(page);
  expect(await changes(page)).toEqual(['command']);
  expect(await routeOf(page, 'R2')).toEqual({ laneOffset: Math.round(120 - 40 / zoom) });
  await tool(page, L.undo).click();
  await frames(page);
  expect(await model(page)).toEqual(initial);
  // 두 번 누르기: route 지우기
  await selectLine(page, 'R2');
  const [again] = await laneHandles(page);
  if (!again) throw new Error('no lane handle');
  await page.mouse.dblclick(again.x, again.y);
  await frames(page);
  expect(await routeOf(page, 'R2')).toBeUndefined();
  expect((await viewState(page)).selection).toEqual(['R2']);
});

test('AC-REL-016 (7) [F-23] 메뉴의 경로 초기화: route가 있는 관계 r의 메뉴에서 고르면 route가 없고 실행 취소 한 번으로 돌아온다', async ({
  harness: page,
}) => {
  await mount(page, 'rel016r');
  await frames(page);
  const initial = await model(page);
  expect(await routeOf(page, 'r')).toEqual({ parentSide: 'left', laneOffset: 40 });
  await click(page, await linePoint(page, 'r'), 'right');
  await expect(menu(page)).toBeVisible();
  await menu(page).locator('[role="menuitem"]', { hasText: L.resetRoute }).click();
  await frames(page);
  expect(await routeOf(page, 'r')).toBeUndefined();
  expect(await changes(page)).toEqual(['command']);
  await tool(page, L.undo).click();
  await frames(page);
  expect(await model(page)).toEqual(initial);
});

test('AC-REL-018 (5) [F-23] 속성 패널 경로 옆면과 초기화: 키보드로 고를 때마다 명령 하나, 24×24 이상', async ({
  harness: page,
}) => {
  await mount(page, 'rel018');
  await frames(page);
  await click(page, await linePoint(page, 'cpcc'));
  const inspector = part(page, 'inspector');
  // 펼친 고르기: 탭 자리는 지금 값(자동), →로 왼쪽을 고른다
  const side = inspector
    .locator('[data-erd-field="routeSide"]')
    .locator('[role="radio"][tabindex="0"]');
  const reset = inspector.locator('[data-action="reset-route"]');
  for (const box of [await side.boundingBox(), await reset.boundingBox()]) {
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(24);
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(24);
  }
  await side.focus();
  await page.keyboard.press('ArrowRight');
  await frames(page);
  expect(await routeOf(page, 'cpcc')).toEqual({ parentSide: 'left', childSide: 'left' });
  expect(await changes(page)).toEqual(['command']);
  await reset.focus();
  await page.keyboard.press('Enter');
  await frames(page);
  expect(await routeOf(page, 'cpcc')).toBeUndefined();
  expect(await changes(page)).toEqual(['command', 'command']);
});

test('AC-REL-019 [F-23] 읽기 전용: 통로 손잡이가 없고, 통로 자리를 끌고 두 번 눌러도 모델 그대로·변경 알림 0', async ({
  harness: page,
}) => {
  await mount(page, 'rel020');
  await frames(page);
  await selectLine(page, 'R2');
  const [h] = await laneHandles(page);
  if (!h) throw new Error('no lane handle');
  await mount(page, 'rel020', true);
  await frames(page);
  const initial = await model(page);
  await selectLine(page, 'R2');
  expect(await laneHandles(page)).toEqual([]);
  await page.mouse.move(h.x, h.y);
  await page.mouse.down();
  await page.mouse.move(h.x - 40, h.y + 40, { steps: 4 });
  await page.mouse.up();
  await page.mouse.dblclick(h.x, h.y);
  await frames(page);
  expect(await model(page)).toEqual(initial);
  expect(await changes(page)).toEqual([]);
});
