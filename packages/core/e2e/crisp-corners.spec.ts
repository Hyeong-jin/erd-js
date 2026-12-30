import type { Page } from '@playwright/test';
import { deviceWidth } from '../src/render/line-rule.js';
import { GROUP_TAB_RADIUS } from '../src/render/pipelines/group-box.js';
import { DARK_THEME } from '../src/render/theme.js';
import { expect, test } from './support/fixtures.js';
import { decodePng, type RgbaImage } from './support/png.js';

// 둥근 모서리와 이음매가 깨지지 않는지 본다 (2026-12-30 사용자 보고: 그룹 제목 탭 오른쪽 아래에 세로줄이 남고 선이 끊겨 보인다).
// 원인: 직선은 굵기를 장치 픽셀 정수로 맞추는데 둥근 자리는 반올림하지 않은 굵기를 써서, 화면 배율이 1.5면 두 판정이 1픽셀 어긋났다.
// 화면 배율·확대 배율·화면 위치를 바꿔 가며 (가) 탭 오른쪽 선의 굵기가 이음매까지 고르고 (나) 안쪽에 남는 줄이 없고
// (다) 둥근 자리에 중간색(부드러운 가장자리)이 있는지 본다.

type Rgb = readonly [number, number, number];
const WINDOWS = [
  { x: -150.37, y: -250.13, zoom: 1 },
  { x: -150.58, y: -249.73, zoom: 0.83 },
  { x: -150.79, y: -249.33, zoom: 1.37 },
];
const at = (img: RgbaImage, x: number, y: number): Rgb => {
  const i = (y * img.width + x) * 4;
  return [img.data[i] ?? 0, img.data[i + 1] ?? 0, img.data[i + 2] ?? 0];
};
const apart = (a: Rgb, b: Rgb): number => Math.max(...a.map((v, k) => Math.abs(v - (b[k] ?? 0))));

async function showAny(page: Page, view: (typeof WINDOWS)[number]) {
  const rects = await page.evaluate(async (v) => {
    window.erdUiParts.editor().setViewport(v);
    for (let k = 0; k < 4; k++) await new Promise((r) => requestAnimationFrame(() => r(null)));
    return {
      group: window.erdUiParts.groupRect('g1'),
      name: window.erdUiParts.nameRect('g1'),
    };
  }, view);
  if (!rects.group) throw new Error('no group');
  return { group: rects.group, name: rects.name, img: decodePng(await page.screenshot()) };
}

async function show(page: Page, view: (typeof WINDOWS)[number]) {
  const { group, name, img } = await showAny(page, view);
  if (!name) throw new Error('no title');
  return { group, name, img };
}

for (const dpr of [1, 1.25, 1.5, 1.8, 2, 2.2]) {
  test.describe(`화면 배율 ${dpr}`, () => {
    test.use({ viewport: { width: 1200, height: 800 }, deviceScaleFactor: dpr });

    test('그룹 제목 탭의 선이 이음매까지 고르고 남는 줄이 없다', async ({ harness: page }) => {
      await page.evaluate(() =>
        window.erdUiParts.mount({ fill: true, schema: 'g0', center: [450, 100], theme: 'dark' }),
      );
      const width = deviceWidth(1, dpr);
      const R = GROUP_TAB_RADIUS * dpr;
      for (const view of WINDOWS) {
        const { group, name, img } = await show(page, view);
        const top = Math.round(group.top * dpr);
        const left = Math.round(group.left * dpr);
        const below = Math.round(top + 12 * dpr);
        const line = at(img, left, below);
        const body = at(img, left + 6, below);
        const right = Math.round((name.x + name.width + 9) * dpr);
        const where = `zoom ${view.zoom}`;
        // (가) 탭 오른쪽 선: 위 모서리 아래부터 이음매 시작까지 줄마다 선 색이 정확히 width개
        for (let y = Math.ceil(top - 26 * dpr + R + 2); y < top - R - 1; y += 1) {
          let n = 0;
          for (let x = right - 6; x < right + 6; x += 1)
            if (apart(at(img, x, y), line) <= 2) n += 1;
          expect(n, `${where} y ${y - top}`).toBe(width);
        }
        // (나) 이음매 안쪽: 탭 선에서 1픽셀 넘게 안쪽은 모두 바탕색
        for (let y = Math.floor(top - R); y < top + width + 4; y += 1) {
          for (let x = right - width - 8; x < right - width - 1; x += 1) {
            expect(
              apart(at(img, x, y), body),
              `${where} 안쪽 (${x - right}, ${y - top})`,
            ).toBeLessThan(3);
          }
        }
        for (let y = top + 1; y < top + width + 4; y += 1) {
          for (let x = right - width - 1; x <= right + 1; x += 1) {
            expect(
              apart(at(img, x, y), body),
              `${where} 이음매 아래 (${x - right}, ${y - top})`,
            ).toBeLessThan(3);
          }
        }
        // (다) 이음매에 선 색도 바탕색도 배경색도 아닌 중간색이 있다
        const bg = DARK_THEME.canvasBg.map((v) => Math.round(v * 255)) as unknown as Rgb;
        let soft = 0;
        for (let y = Math.floor(top - R); y < top + width; y += 1) {
          for (let x = right - width; x < right + R; x += 1) {
            const c = at(img, x, y);
            if ([line, body, bg].every((k) => apart(c, k) > 6)) soft += 1;
          }
        }
        expect(soft, `${where} 부드러운 가장자리`).toBeGreaterThan(3);
      }
    });
  });
}

test('펼친 그룹 상자는 오른쪽 위와 아래 두 모서리도 둥글다(제목 탭이 없을 만큼 좁아도)', async ({
  harness: page,
}) => {
  await page.evaluate(() =>
    window.erdUiParts.mount({ fill: true, schema: 'g0', center: [450, 100], theme: 'dark' }),
  );
  const bg = DARK_THEME.canvasBg.map((v) => Math.round(v * 255)) as unknown as Rgb;
  for (const [zoom, tab] of [
    [1, true],
    [0.15, false],
  ] as const) {
    const view = { x: 300 - 400 / zoom, y: 100 - 300 / zoom, zoom };
    const { group, name, img } = await showAny(page, view);
    expect(name !== null, `zoom ${zoom} 제목`).toBe(tab);
    const box = [group.left, group.top, group.right, group.bottom].map(Math.round);
    const [left, top, right, bottom] = box as [number, number, number, number];
    const line = at(img, left, Math.round((top + bottom) / 2));
    const corners = [
      [right - 1, top, -1, 1],
      [right - 1, bottom - 1, -1, -1],
      [left, bottom - 1, 1, -1],
      ...(tab ? [] : [[left, top, 1, 1]]),
    ] as [number, number, number, number][];
    for (const [x, y, dx, dy] of corners) {
      const where = `zoom ${zoom} (${x}, ${y})`;
      // 꼭짓점은 비어 배경이고, 반지름을 지난 자리는 두 변 모두 선이다(멀리 단계의 옅은 관계선이 얹힐 수 있어 12까지)
      expect(apart(at(img, x, y), bg), `${where} 꼭짓점`).toBeLessThan(3);
      const on = GROUP_TAB_RADIUS + 1;
      expect(apart(at(img, x + dx * on, y), line), `${where} 가로 변`).toBeLessThan(12);
      expect(apart(at(img, x, y + dy * on), line), `${where} 세로 변`).toBeLessThan(12);
    }
  }
});

test('테이블 모서리도 부드럽고, 곧은 변은 한 픽셀도 번지지 않는다', async ({ harness: page }) => {
  await page.evaluate(() =>
    window.erdUiParts.mount({ fill: true, schema: 'g0', center: [450, 100], theme: 'dark' }),
  );
  const view = { x: -150.37, y: -250.13, zoom: 1 };
  const { img } = await show(page, view);
  const table = await page.evaluate(
    () => window.erdUiParts.model().tables.find((t) => t.id === 'orders')?.position,
  );
  if (!table) throw new Error('no table');
  const left = Math.round(table.x - view.x);
  const top = Math.round(table.y - view.y);
  const head = at(img, left + 40, top + 3);
  // 곧은 윗변: 첫 줄부터 머리색
  for (let x = left + 10; x < left + 60; x += 1) expect(at(img, x, top)).toEqual(head);
  for (let y = top + 8; y < top + 20; y += 1) expect(at(img, left, y)).toEqual(head);
  let soft = 0;
  for (let y = top; y < top + 6; y += 1) {
    for (let x = left; x < left + 6; x += 1) {
      const c = at(img, x, y);
      if (apart(c, head) > 6 && c[2] > 60) soft += 1;
    }
  }
  expect(soft, '모서리 중간색').toBeGreaterThan(1);
});
