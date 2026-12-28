// SPEC-EDIT-001 M2 — 그룹 놓아 넣기·놓기 강조·끌어내도 소속 유지 브라우저 시험 (AC-EDIT-006 (1)(2)(4), AC-EDIT-007, AC-EDIT-008).
// 에디터는 support/ui-m3-harness.ts(window.erdUiParts)가 실제 WebGL2 엔진으로 G0(test/support/group-schema.ts)를 불러 만든다. 루트는 fill.
// 조작은 모두 마우스 입력이고, 하네스로는 불러오기와 결과 읽기(model·tableRect·groupRect·worldPoint)만 한다.
// 기능 표면표 꼬리표 [F-52]는 M6 표 게이트에서 feature-surfaces.json 행과 함께 달았다(design.md §9.2). 픽셀은 화면 사진에서 채널마다 ±2.
import type { Page } from '@playwright/test';
import { DARK_THEME, LIGHT_THEME } from '../src/render/theme.js';
import type { Rgb as Rgb01 } from '../src/render/colors.js';
import { expect, test } from './support/fixtures.js';
import { decodePng, type RgbaImage } from './support/png.js';

type MountOptions = Parameters<Window['erdUiParts']['mount']>[0];
type Rgb = [number, number, number];
type Mode = 'light' | 'dark';
type Box = { left: number; top: number; right: number; bottom: number };

test.use({ viewport: { width: 1600, height: 1000 } });

const mount = (page: Page, options: MountOptions = {}) =>
  page.evaluate((o) => window.erdUiParts.mount(o), {
    fill: true,
    schema: 'g0',
    center: [450, 300],
    ...options,
  } as MountOptions);
const frames = (page: Page, n = 3) =>
  page.evaluate(async (count) => {
    for (let k = 0; k < count; k++) await new Promise((r) => requestAnimationFrame(() => r(null)));
  }, n);
const shot = async (page: Page): Promise<RgbaImage> => {
  await frames(page);
  return decodePng(await page.screenshot());
};
const pixel = (img: RgbaImage, x: number, y: number): Rgb => {
  const i = (Math.floor(y) * img.width + Math.floor(x)) * 4;
  return [img.data[i] ?? 0, img.data[i + 1] ?? 0, img.data[i + 2] ?? 0];
};
const near = (a: Rgb, b: Rgb, tol = 2): boolean =>
  a.every((v, i) => Math.abs(v - (b[i] ?? 0)) <= tol);
const expectNear = (a: Rgb, b: Rgb, what: string): void =>
  expect(near(a, b), `${what}: ${a.join(',')} ≠ ${b.join(',')}`).toBe(true);

const groupRect = async (page: Page, id: string): Promise<Box> => {
  const r = await page.evaluate((x) => window.erdUiParts.groupRect(x), id);
  if (!r) throw new Error(`no group ${id}`);
  return r;
};
const tableRect = async (page: Page, id: string): Promise<Box> => {
  const r = await page.evaluate((x) => window.erdUiParts.tableRect(x), id);
  if (!r) throw new Error(`no table ${id}`);
  return r;
};
const worldPoint = (page: Page, x: number, y: number) =>
  page.evaluate(([a, b]) => window.erdUiParts.worldPoint(a as number, b as number), [
    x,
    y,
  ] as const);
const middle = (r: Box) => ({ x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 });
/** 테이블 머리(헤더 높이 28 안) 가운데 */
const headPoint = async (page: Page, id: string) => {
  const r = await tableRect(page, id);
  return { x: (r.left + r.right) / 2, y: r.top + 10 };
};
const groupOf = (page: Page, id: string) =>
  page.evaluate(
    (t) => window.erdUiParts.model().tables.find((x) => x.id === t)?.groupId ?? null,
    id,
  );
/** 누른 채 to까지 옮긴다(놓지 않음) */
async function press(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
}
async function dragTo(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await press(page, from, to);
  await page.mouse.up();
  await frames(page);
}

/** 0~1 색 → 0~255 */
const to255 = (c: Rgb01): Rgb => c.map((v) => Math.round(v * 255)) as Rgb;
const THEMES = { light: LIGHT_THEME, dark: DARK_THEME } as const;
const mix = (a: Rgb01, b: Rgb01, t: number): Rgb01 =>
  [0, 1, 2].map((i) => (a[i] as number) * (1 - t) + (b[i] as number) * t) as unknown as Rgb01;
/** 기본 그룹 바탕(canvasBg 90% + rowKeyDivider 10%), 놓기 채움(그 86% + dropTarget 14%) */
const colors = (m: Mode) => {
  const t = THEMES[m];
  const fill = mix(t.canvasBg, t.rowKeyDivider, 0.1);
  return {
    drop: to255(t.dropTarget),
    fill: to255(fill),
    dropFill: to255(mix(fill, t.dropTarget, 0.14)),
  };
};

test('AC-EDIT-006 [F-52] 다른 그룹 상자에 놓아 넣기 (입력만: (1)(2)(4))', async ({
  harness: page,
}) => {
  await mount(page);
  await frames(page);
  // (1) coupon 머리를 눌러 g2 상자 가운데(P)로 끌어 놓음
  await dragTo(page, await headPoint(page, 'coupon'), middle(await groupRect(page, 'g2')));
  expect(await groupOf(page, 'coupon')).toBe('g2');
  // (2) g1의 orders를 P로(A → B)
  await dragTo(page, await headPoint(page, 'orders'), middle(await groupRect(page, 'g2')));
  expect(await groupOf(page, 'orders')).toBe('g2');
  expect(await groupOf(page, 'order_item')).toBe('g1');
  // (4) 따로: 어느 상자에도 들지 않는 월드 (−300, 600)에 놓으면 소속 변화 없음
  await mount(page);
  await frames(page);
  await dragTo(page, await headPoint(page, 'coupon'), await worldPoint(page, -300, 600));
  expect(await groupOf(page, 'coupon')).toBeNull();
  expect((await page.evaluate(() => window.erdUiParts.changes())).length).toBe(1);
});

for (const theme of ['light', 'dark'] as const) {
  test(`AC-EDIT-007 놓기 강조 프레임 (${theme})`, async ({ harness: page }) => {
    await mount(page, { theme });
    await frames(page);
    const C = colors(theme);
    const g2 = await groupRect(page, 'g2');
    const g1 = await groupRect(page, 'g1');
    const P = middle(g2);
    /** 상자 왼쪽 테두리(2 px 안 첫 줄)와 상자 안 빈 곳(왼쪽 여백 16 px 가운데) */
    const border = (img: RgbaImage, r: Box) => pixel(img, r.left + 1, (r.top + r.bottom) / 2);
    const inside = (img: RgbaImage, r: Box) => pixel(img, r.left + 8, (r.top + r.bottom) / 2);
    // (1) coupon을 P까지 옮긴 뒤 한 프레임
    await press(page, await headPoint(page, 'coupon'), P);
    let img = await shot(page);
    expectNear(border(img, g2), C.drop, '(1) g2 테두리 dropTarget');
    expectNear(pixel(img, g2.left, (g2.top + g2.bottom) / 2), C.drop, '(1) g2 테두리 첫 줄(2 px)');
    expectNear(inside(img, g2), C.dropFill, '(1) g2 놓기 채움');
    expect(near(border(img, g1), C.drop), '(1) g1 강조 없음').toBe(false);
    expectNear(inside(img, g1), C.fill, '(1) g1 바탕 그대로');
    // (2) 상자 밖으로
    const out = await worldPoint(page, -300, 600);
    await page.mouse.move(out.x, out.y, { steps: 4 });
    img = await shot(page);
    expect(near(border(img, g2), C.drop), '(2) g2 강조 없음').toBe(false);
    expectNear(inside(img, g2), C.fill, '(2) g2 바탕 그대로');
    // (3) 다시 P로 옮기고 놓음
    await page.mouse.move(P.x, P.y, { steps: 4 });
    await page.mouse.up();
    img = await shot(page);
    const after = await groupRect(page, 'g2');
    expect(near(border(img, after), C.drop), '(3) 놓은 뒤 강조 없음').toBe(false);
    expect(await groupOf(page, 'coupon')).toBe('g2');
    // (4) 따로: order_item을 자기 g1 상자 안에서 끄는 중
    await mount(page, { theme });
    await frames(page);
    const from = await headPoint(page, 'order_item');
    await press(page, from, { x: from.x - 20, y: from.y - 40 });
    img = await shot(page);
    const g1now = await groupRect(page, 'g1');
    const g2now = await groupRect(page, 'g2');
    expect(near(border(img, g1now), C.drop), '(4) g1 강조 없음').toBe(false);
    expect(near(border(img, g2now), C.drop), '(4) g2 강조 없음').toBe(false);
    await page.mouse.up();
  });
}

test('AC-EDIT-008 끌어내도 소속 유지', async ({ harness: page }) => {
  await mount(page, { center: [450, 500] });
  await frames(page);
  const r = await tableRect(page, 'order_item');
  const from = await headPoint(page, 'order_item');
  // 테이블 왼쪽 위가 월드 (400, 900)이 되게(누른 자리와 왼쪽 위의 거리 유지)
  const target = await worldPoint(page, 400, 900);
  await dragTo(page, from, { x: target.x + (from.x - r.left), y: target.y + (from.y - r.top) });
  expect(await groupOf(page, 'order_item')).toBe('g1');
  const pos = await page.evaluate(
    () => window.erdUiParts.model().tables.find((t) => t.id === 'order_item')?.position,
  );
  expect(pos?.y).toBeGreaterThanOrEqual(880);
  const moved = await tableRect(page, 'order_item');
  const g1 = await groupRect(page, 'g1');
  // 상자가 늘어나 아래 끝이 테이블 아래 끝 + 16 이상(배율 1, 페이지 px = 월드 px)
  expect(g1.bottom).toBeGreaterThanOrEqual(moved.bottom + 16 - 0.5);
  expect(g1.top).toBeLessThan(moved.top);
});
