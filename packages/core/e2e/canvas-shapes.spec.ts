// SPEC-CANVAS-001 M2 — 캔버스 도형 모양·테두리와 두 층 픽셀 브라우저 시험(AC-CAN-008, AC-CAN-007 (2)(3), design.md §3·§6.1).
// 에디터는 support/harness-entry.ts(window.erdHarness)가 실제 WebGL2 엔진으로 띄운다(내장 UI 없음, 겹침 부품이 픽셀을 가리지 않게).
// 장치 픽셀 비율은 Chromium CDP Emulation.setDeviceMetricsOverride로 정하고 에디터를 그 뒤에 새로 만든다(만들 때 읽는 비율).
// 화면은 CDP Page.captureScreenshot으로 지금 장치 픽셀 그대로 찍는다(e2e/line-stability.spec.ts와 같은 방법).
// 렌더 데이터 쪽(모양 번호·굵기 값·대시 맞춤 식)은 test/render/canvas-shapes.test.ts·canvas-layers.test.ts가 본다.
import type { CDPSession, Page } from '@playwright/test';
import type { CanvasBoxObject, CanvasObject, Schema } from '../src/model/types.js';
import { deviceWidth } from '../src/render/line-rule.js';
import { canvasFixture } from '../test/support/canvas-fixture.js';
import { expect, test } from './support/fixtures.js';
import { decodePng, type RgbaImage } from './support/png.js';

type Rgb = readonly [number, number, number];
type Rect = { x: number; y: number; width: number; height: number };

const WIDTH = 1000;
const HEIGHT = 600;

/** 장치 픽셀 비율을 바꾼다(페이지는 다시 읽지 않는다). 에디터는 그 뒤 mount로 새로 만든다 */
async function setDpr(page: Page, cdp: CDPSession, dpr: number): Promise<void> {
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: WIDTH,
    height: HEIGHT,
    deviceScaleFactor: dpr,
    mobile: false,
  });
  await page.waitForFunction((d) => window.devicePixelRatio === d, dpr);
}

/** 이 문서를 화면 왼쪽 위 (0, 0), 배율 1로 띄우고 그려질 때까지 기다린다 */
async function mount(page: Page, schema: Schema): Promise<void> {
  await page.evaluate(async (text) => {
    const h = window.erdHarness;
    await h.mount({
      tables: 0,
      schema: JSON.parse(text) as Schema,
      viewport: { x: 0, y: 0, zoom: 1 },
      glyphBudgetMs: Number.POSITIVE_INFINITY,
      preloadFont: true,
    });
    await h.waitForFont();
    await h.waitForWebFont();
    await h.nextFrame();
    await h.settle();
  }, JSON.stringify(schema));
}

async function capture(cdp: CDPSession, dpr: number): Promise<RgbaImage> {
  const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
  const img = decodePng(Buffer.from(shot.data, 'base64'));
  expect(img.width, 'captured width = WIDTH × dpr').toBe(Math.round(WIDTH * dpr));
  return img;
}

const px = (img: RgbaImage, x: number, y: number): Rgb => {
  const i = (y * img.width + x) * 4;
  return [img.data[i] ?? 0, img.data[i + 1] ?? 0, img.data[i + 2] ?? 0];
};
const near = (a: Rgb, b: Rgb, tolerance: number): boolean =>
  a.every((v, k) => Math.abs(v - (b[k] as number)) <= tolerance);

/** 요소 사각형(페이지 CSS px). elementRect는 캔버스 기준이라 캔버스 왼쪽 위를 더한다 */
const rectOf = (page: Page, id: string): Promise<Rect> =>
  page.evaluate((target) => {
    const r = window.erdHarness.elementRect(target);
    const c = document.querySelector('canvas')?.getBoundingClientRect();
    if (!r || !c) throw new Error(`no rect ${target}`);
    return { x: c.left + r.x, y: c.top + r.y, width: r.width, height: r.height };
  }, id);

const box = (id: string, x: number, extra: Partial<CanvasBoxObject>): CanvasBoxObject => ({
  id,
  kind: 'shape',
  shape: 'rect',
  x,
  y: 40,
  w: 120,
  h: 80,
  color: 'red',
  ...extra,
});
const schemaOf = (objects: CanvasObject[]): Schema => ({
  version: 1,
  tables: [],
  relationships: [],
  groups: [],
  subjectAreas: [],
  canvasObjects: objects,
});
// 꼭짓점 x·y가 4의 배수(1.25·1.5·2배에서도 정수 장치 px)
const BORDERS = schemaOf([
  box('w1', 40, { borderWidth: 1 }),
  box('w2', 200, { borderWidth: 2 }),
  box('w4', 360, { borderWidth: 4 }),
  box('d2', 520, { borderWidth: 2, dashed: true }),
]);

/** 한 줄(가로 또는 세로)의 장치 픽셀 [from, to]에서 color와 가까운 픽셀이 이어진 토막들의 길이 */
function runs(
  img: RgbaImage,
  axis: 'x' | 'y',
  fixed: number,
  from: number,
  to: number,
  color: Rgb,
): number[] {
  const out: number[] = [];
  let run = 0;
  for (let k = from; k <= to; k += 1) {
    const c = axis === 'x' ? px(img, k, fixed) : px(img, fixed, k);
    if (near(c, color, 48)) run += 1;
    else if (run > 0) {
      out.push(run);
      run = 0;
    }
  }
  if (run > 0) out.push(run);
  return out;
}

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] ?? 0;
};

test.fixme('AC-CAN-008 (1) 모양 다섯이 기준 그림 e2e/__screenshots__/canvas-shapes.png와 같다', () => {
  // 기준 그림은 사용자가 그림을 보고 확인한 뒤에 만든다(acceptance.md AC-CAN-008 (1) "새 기준 그림, 사용자 확인 후").
  // 확인 전에는 비교할 그림이 없어 이 시험을 보류한다
});

test('AC-CAN-008 (2)(3) DPR 1·1.25·1.5·2: 가로·세로 테두리 굵기 = deviceWidth(w, r) 장치 px, 점선 가로·세로 대시 길이가 같다', async ({
  harness: page,
}) => {
  await page.setViewportSize({ width: WIDTH, height: HEIGHT });
  const cdp = await page.context().newCDPSession(page);
  const report: string[] = [];
  for (const dpr of [1, 1.25, 1.5, 2]) {
    await setDpr(page, cdp, dpr);
    await mount(page, BORDERS);
    const img = await capture(cdp, dpr);
    const d = (css: number) => Math.floor(css * dpr);
    // 테두리 색: 가장 굵은 w4 왼쪽 변의 가운데 장치 픽셀(4 CSS px 안이라 섞인 색이 아니다)
    const w4 = await rectOf(page, 'w4');
    const color = px(img, d(w4.x + 2), d(w4.y + w4.height / 2));
    for (const [id, w] of [
      ['w1', 1],
      ['w2', 2],
      ['w4', 4],
    ] as const) {
      const r = await rectOf(page, id);
      // 왼쪽 변(세로 선)의 가로 굵기: 변 가운데 높이에서 변 둘레 ±6 CSS px를 가로로 훑는다
      const across = runs(img, 'x', d(r.y + r.height / 2), d(r.x - 6), d(r.x + 6), color);
      // 위 변(가로 선)의 세로 굵기: 변 가운데 폭에서 세로로 훑는다
      const down = runs(img, 'y', d(r.x + r.width / 2), d(r.y - 6), d(r.y + 6), color);
      report.push(`dpr ${dpr} ${id}: left ${JSON.stringify(across)} top ${JSON.stringify(down)}`);
      expect(across, `dpr ${dpr} ${id} left`).toEqual([deviceWidth(w, dpr)]);
      expect(down, `dpr ${dpr} ${id} top`).toEqual([deviceWidth(w, dpr)]);
    }
    // (3) 점선 d2: 위 변과 왼쪽 변을 따라(선 안 0.5 CSS px) 대시 토막 길이를 잰다. 양 끝 토막은 꼭짓점의 꺾인 대시라 뺀다
    const r = await rectOf(page, 'd2');
    const top = runs(img, 'x', d(r.y + 0.5), d(r.x - 2), d(r.x + r.width + 2), color).slice(1, -1);
    const left = runs(img, 'y', d(r.x + 0.5), d(r.y - 2), d(r.y + r.height + 2), color).slice(
      1,
      -1,
    );
    report.push(`dpr ${dpr} d2: top ${JSON.stringify(top)} left ${JSON.stringify(left)}`);
    expect(top.length, `dpr ${dpr} top dashes`).toBeGreaterThan(2);
    expect(left.length, `dpr ${dpr} left dashes`).toBeGreaterThan(2);
    // 대시 길이 = 6 월드 px(nominalDash(2)) × dpr. 가장자리 섞인 픽셀 때문에 ±1 장치 px
    for (const run of [...top, ...left])
      expect(Math.abs(run - 6 * dpr), `dpr ${dpr} dash ${run}`).toBeLessThanOrEqual(1);
    expect(Math.abs(median(top) - median(left)), `dpr ${dpr} dash top vs left`).toBeLessThanOrEqual(
      1,
    );
  }
  console.log(`[AC-CAN-008]\n${report.join('\n')}`);
});

test('AC-CAN-007 (2)(3) 겹친 곳: 뒤 층 도형 위에 테이블 상자 색, 앞 층 메모 채움이 테이블 글리프를 덮는다', async ({
  harness: page,
}) => {
  await page.setViewportSize({ width: WIDTH, height: HEIGHT });
  const cdp = await page.context().newCDPSession(page);
  await setDpr(page, cdp, 1);
  const base = canvasFixture(false);
  // C0의 shape_1(뒤)·note_1(앞)을 테이블과 겹치게 옮긴 장면과 겹치지 않게 둔 장면. 도형에는 눈에 띄는 채움을 준다
  const scene = (overlap: boolean): Schema => ({
    ...base,
    canvasObjects: (base.canvasObjects ?? []).map((o) => {
      if (o.id === 'shape_1')
        return { ...o, fill: 'blue', x: 20, y: overlap ? 380 : 200 } as CanvasObject;
      // 메모 글(위쪽 두 줄)은 orders 위 빈 곳에 두고, 메모 몸통이 orders 행을 덮게 한다
      if (o.id === 'note_1')
        return { ...o, x: overlap ? 300 : 700, y: overlap ? 350 : 80 } as CanvasObject;
      return o;
    }),
  });
  const shot = async (overlap: boolean) => {
    await mount(page, scene(overlap));
    return {
      img: await capture(cdp, 1),
      customer: await rectOf(page, 'customer'),
      orders: await rectOf(page, 'orders'),
      shape: await rectOf(page, 'shape_1'),
      note: await rectOf(page, 'note_1'),
    };
  };
  const apart = await shot(false);
  const over = await shot(true);

  // (2) customer 몸통 안이면서 shape_1 안인 점(머리 아래 첫 행 오른쪽 끝 근처, 글자 밖): 겹친 장면에서도 테이블 몸통 색 그대로다
  const c = over.customer;
  const p = {
    x: Math.round(Math.max(c.x, over.shape.x) + 6),
    y: Math.round(c.y + c.height - 4),
  };
  expect(
    p.x < over.shape.x + over.shape.width && p.y > over.shape.y,
    JSON.stringify([p, over.shape]),
  ).toBe(true);
  const tableColor = px(apart.img, p.x, p.y);
  const shapeFill = px(
    apart.img,
    Math.round(apart.shape.x + apart.shape.width / 2),
    Math.round(apart.shape.y + apart.shape.height - 12),
  );
  expect(near(tableColor, shapeFill, 24), `table ${tableColor} vs shape fill ${shapeFill}`).toBe(
    false,
  );
  expect(px(over.img, p.x, p.y), 'customer box over shape_1').toEqual(tableColor);

  // (3) orders의 행 글자 줄(머리 아래)을 note_1이 덮는 사각형: 떨어진 장면에서는 글리프(어두운 픽셀)가 있고, 겹친 장면에서는 모두 메모 채움이다.
  // 메모 오른쪽 아래 접힌 모서리(다른 색, 실측 약 16 CSS px)는 빼려고 오른쪽 끝에서 24 CSS px를 남긴다
  const o = over.orders;
  const n = over.note;
  const region = {
    x0: Math.round(Math.max(o.x, n.x) + 2),
    x1: Math.round(Math.min(o.x + o.width - 2, n.x + n.width - 24)),
    y0: Math.round(Math.max(o.y + 30, n.y + 60)),
    y1: Math.round(Math.min(o.y + o.height, n.y + n.height) - 4),
  };
  expect(region.x1 - region.x0, JSON.stringify(region)).toBeGreaterThan(20);
  expect(region.y1 - region.y0, JSON.stringify(region)).toBeGreaterThan(8);
  const noteFill = px(over.img, region.x0 + 2, region.y1 - 1);
  let glyphsApart = 0;
  let offFill = 0;
  for (let y = region.y0; y <= region.y1; y += 1) {
    for (let x = region.x0; x <= region.x1; x += 1) {
      if (!near(px(apart.img, x, y), px(apart.img, region.x1, y), 40)) glyphsApart += 1;
      if (!near(px(over.img, x, y), noteFill, 6)) offFill += 1;
    }
  }
  console.log(
    `[AC-CAN-007] ${JSON.stringify({ p, tableColor, shapeFill, region, noteFill, glyphsApart, offFill })}`,
  );
  expect(glyphsApart, 'orders glyphs exist in the region without the note').toBeGreaterThan(0);
  expect(offFill, 'note_1 fill covers the orders glyphs').toBe(0);
});
