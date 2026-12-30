// SPEC-EDIT-001 M3 — 그룹 접기 브라우저 시험 (AC-EDIT-001 (1)(4), AC-EDIT-003 (3)(6), AC-EDIT-004 (1)(2)(5)(6)).
// 에디터는 support/ui-m3-harness.ts(window.erdUiParts)가 실제 WebGL2 엔진으로 G0(test/support/group-schema.ts)를 불러 만든다. 루트는 fill.
// 조작은 모두 마우스·키 입력이고, 하네스로는 불러오기와 결과 읽기(model·groupRect·worldPoint·editor 선택 읽기)만 한다.
// 기능 표면표 꼬리표 [F-51]은 M6 표 게이트에서 feature-surfaces.json 행과 함께 달았다(design.md §9.2). 픽셀은 화면 사진에서 채널마다 ±2.
// 화면 사진은 .local/verify/SPEC-EDIT-001-M3/에 남긴다(합성 입력으로 확인한 기록).
import type { Page } from '@playwright/test';
import { expect, test } from './support/fixtures.js';
import { decodePng, type RgbaImage } from './support/png.js';

type MountOptions = Parameters<Window['erdUiParts']['mount']>[0];
type Rgb = [number, number, number];
type Box = { left: number; top: number; right: number; bottom: number };

test.use({ viewport: { width: 1600, height: 1000 } });

const EVIDENCE = '../../.local/verify/SPEC-EDIT-001-M3';
/** 밝은 바탕 위 제목·삼각형 색(glyph-atlas/instances.ts TITLE_DARK) */
const TITLE_DARK: Rgb = [31, 38, 46];

const mount = (page: Page, options: MountOptions = {}) =>
  page.evaluate((o) => window.erdUiParts.mount(o), {
    fill: true,
    schema: 'g0',
    // g1 제목 탭(월드 y −40)이 툴바 아래 캔버스에 오게
    center: [450, 100],
    ...options,
  } as MountOptions);
const frames = (page: Page, n = 3) =>
  page.evaluate(async (count) => {
    for (let k = 0; k < count; k++) await new Promise((r) => requestAnimationFrame(() => r(null)));
  }, n);
const shot = async (page: Page, name?: string): Promise<RgbaImage> => {
  await frames(page);
  return decodePng(
    await page.screenshot(name ? { path: `${EVIDENCE}/synthetic-${name}.png` } : {}),
  );
};
const pixel = (img: RgbaImage, x: number, y: number): Rgb => {
  const i = (Math.floor(y) * img.width + Math.floor(x)) * 4;
  return [img.data[i] ?? 0, img.data[i + 1] ?? 0, img.data[i + 2] ?? 0];
};
const near = (a: Rgb, b: Rgb, tol = 2): boolean =>
  a.every((v, i) => Math.abs(v - (b[i] ?? 0)) <= tol);
const groupRect = async (page: Page, id: string): Promise<Box> => {
  const r = await page.evaluate((x) => window.erdUiParts.groupRect(x), id);
  if (!r) throw new Error(`no group ${id}`);
  return r;
};
const model = (page: Page) => page.evaluate(() => window.erdUiParts.model());
const collapsedOf = async (page: Page, id: string) =>
  (await model(page)).groups.find((g) => g.id === id)?.collapsed;
const selection = (page: Page) => page.evaluate(() => window.erdUiParts.editor().getSelection());
/** 접기 표시 가운데(화면 px): 글자 왼쪽에서 12 왼쪽, 글자 세로 가운데 */
const triangle = async (page: Page): Promise<{ x: number; y: number }> => {
  const name = await page.evaluate(() => window.erdUiParts.nameRect('g1'));
  const host = await page.evaluate(() => window.erdUiParts.groupRect('g1'));
  if (!name || !host) throw new Error('no title');
  return { x: name.x - 12, y: name.y + name.height / 2 };
};

async function click(page: Page, p: { x: number; y: number }): Promise<void> {
  await page.mouse.click(p.x, p.y);
  await frames(page);
}

test('AC-EDIT-004 [F-51] 삼각형 누름으로 접고 펴기 (1)(2)(5), 실행 취소 한 번에 펼친 상태', async ({
  harness: page,
}) => {
  await mount(page);
  await frames(page);
  const before = JSON.stringify(await model(page));
  const b = await groupRect(page, 'g1');
  // 펼친 탭: 셰브론 ˅ 꼭짓점(15, −12.5)를 덮는 점(15, −13)이 제목색(group-box.ts 두 선분, 굵기 1.6, 가장자리가 부드러워 채널 16까지 허용)
  let img = await shot(page, 'expanded');
  expect(near(pixel(img, b.left + 15, b.top - 13), TITLE_DARK, 16), '▾ 제목색').toBe(true);
  // (1) 접기
  await click(page, await triangle(page));
  expect(await collapsedOf(page, 'g1')).toBe(true);
  const box = await groupRect(page, 'g1');
  expect(box.bottom - box.top).toBeCloseTo(40, 0);
  expect([box.left, box.top]).toEqual([b.left, b.top - 32]);
  img = await shot(page, 'collapsed');
  // 셰브론 › 꼭짓점(가운데에서 오른쪽 2.5, 위 1.5)이 제목색, 그 오른쪽 위는 바탕
  const c = await triangle(page);
  expect(near(pixel(img, c.x + 2, c.y - 1.5), TITLE_DARK, 16), '▸ 제목색').toBe(true);
  expect(near(pixel(img, c.x + 4, c.y - 4), TITLE_DARK, 16), '▸ 밖').toBe(false);
  const name = await page.evaluate(() => window.erdUiParts.nameRect('g1'));
  expect(name?.x).toBeGreaterThan(0);
  expect(await selection(page)).toEqual([]);
  // (2) 펴기 — 직렬화가 처음과 같음
  await click(page, await triangle(page));
  expect(JSON.stringify(await model(page))).toBe(before);
  // (5) 다시 접고 Mod+Z 한 번
  await click(page, await triangle(page));
  expect(await collapsedOf(page, 'g1')).toBe(true);
  await page.keyboard.press('ControlOrMeta+z');
  await frames(page);
  expect(await collapsedOf(page, 'g1')).toBeUndefined();
  await shot(page, 'undo-expanded');
});

test('AC-EDIT-003 제목 상자 누르기·끌기 (3)(6): 접힌 상자 끌기는 소속을 함께 옮기고, Mod+A는 그려진 테이블과 접힌 그룹', async ({
  harness: page,
}) => {
  await mount(page);
  await frames(page);
  await click(page, await triangle(page));
  const start = await model(page);
  const pos = (s: typeof start, id: string) => s.tables.find((t) => t.id === id)?.position;
  // (3) 상자 가운데쯤(삼각형 밖)을 눌러 (100, 40) 끈다 — 보조선이 붙지 않게 천천히 한 번에
  const box = await groupRect(page, 'g1');
  const from = { x: box.left + 60, y: box.top + 20 };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 50, from.y + 20, { steps: 4 });
  await page.mouse.move(from.x + 100, from.y + 40, { steps: 4 });
  await page.mouse.up();
  await frames(page);
  const after = await model(page);
  const o0 = pos(start, 'orders');
  const o1 = pos(after, 'orders');
  const i0 = pos(start, 'order_item');
  const i1 = pos(after, 'order_item');
  // 두 소속이 같은 만큼 옮겨짐(보조선이 붙어도 같은 이동)
  expect((o1?.x ?? 0) - (o0?.x ?? 0)).toBe((i1?.x ?? 0) - (i0?.x ?? 0));
  expect((o1?.y ?? 0) - (o0?.y ?? 0)).toBe((i1?.y ?? 0) - (i0?.y ?? 0));
  expect((o1?.x ?? 0) - (o0?.x ?? 0)).not.toBe(0);
  expect(await selection(page)).toEqual(['g1']);
  await shot(page, 'dragged');
  // (6) Mod+A
  await page.keyboard.press('ControlOrMeta+a');
  await frames(page);
  const ids = await selection(page);
  expect(ids).toEqual(expect.arrayContaining(['member', 'product', 'coupon', 'g1']));
  expect(ids).not.toContain('orders');
  expect(ids).not.toContain('order_item');
  await shot(page, 'select-all');
});

test('AC-EDIT-004 (6) 읽기 전용이면 삼각형을 눌러도 모델이 그대로', async ({ harness: page }) => {
  await mount(page, { readOnly: true });
  await frames(page);
  const before = JSON.stringify(await model(page));
  await click(page, await triangle(page));
  expect(JSON.stringify(await model(page))).toBe(before);
  expect(await collapsedOf(page, 'g1')).toBeUndefined();
  await shot(page, 'read-only');
});
