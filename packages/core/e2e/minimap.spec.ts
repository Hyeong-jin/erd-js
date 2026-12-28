// SPEC-VIEW-001 M3 — 미니맵 브라우저 시험 (AC-VIEW-001~006, design.md §2).
// 에디터는 support/ui-m3-harness.ts(window.erdUiParts)가 실제 WebGL2 엔진으로 만들고 기본 부품을 붙인다.
// 제목의 [F-47]은 처음 화면 위치로 띄워 결과만 읽는 "AC-VIEW-001 [F-47] 먼 화면의 지도 범위" 하나에만 단다(design.md §9.2).
// 꼬리표 없는 시험은 시작 상태를 공개 API(setViewport 등)로 맞출 수 있다.
import type { Page } from '@playwright/test';
import { HEADER_HEIGHT } from '../src/render/render-data/rows.js';
import { DARK_THEME, LIGHT_THEME } from '../src/render/theme.js';
import { expect, test } from './support/fixtures.js';
import { decodePng, type RgbaImage } from './support/png.js';

type MountOptions = Parameters<Window['erdUiParts']['mount']>[0];
type Rect = { x: number; y: number; width: number; height: number };
type Rgb = [number, number, number];

const mount = (page: Page, options: MountOptions = {}) =>
  page.evaluate((o) => window.erdUiParts.mount(o), options);
const frames = (page: Page, n = 3) =>
  page.evaluate(async (count) => {
    for (let k = 0; k < count; k++) await new Promise((r) => requestAnimationFrame(() => r(null)));
  }, n);

/** 미니맵 틀·렌즈 DOM 사각형과 하네스가 기록한 마지막 drawOverview(영역·돌려받은 범위·넘긴 범위), 캔버스 왼쪽 위(페이지) */
async function mapState(page: Page) {
  return page.evaluate(() => {
    const { frame, indicator } = window.erdUiParts.minimap();
    const ov = window.erdUiParts.overview();
    const canvas = window.erdUiParts.host().querySelector('canvas') as HTMLCanvasElement;
    const box = canvas.getBoundingClientRect();
    return { frame, indicator, ov, canvas: { x: box.left, y: box.top } };
  });
}

/**
 * 지도 그림 영역(틀 테두리와 안 여백 4를 뺀 것, 페이지 좌표). 테두리는 하네스가 잰 굵기(보기 카드 안 0, SPEC-VIEW-001 M4)이고
 * 재지 않은 틀은 지난 틀 테두리 1로 본다
 */
const areaOf = (frame: Rect & { border?: number }): Rect => {
  const b = frame.border ?? 1;
  return {
    x: frame.x + b + 4,
    y: frame.y + b + 4,
    width: frame.width - 2 * b - 8,
    height: frame.height - 2 * b - 8,
  };
};

/** 본 캔버스의 페이지 점 → 월드 좌표 */
async function mainWorld(
  page: Page,
): Promise<(px: number, py: number) => { x: number; y: number }> {
  const [o, s] = await page.evaluate(
    () => [window.erdUiParts.worldPoint(0, 0), window.erdUiParts.state()] as const,
  );
  return (px, py) => ({ x: (px - o.x) / s.zoom, y: (py - o.y) / s.zoom });
}

const pixel = (img: RgbaImage, x: number, y: number): Rgb => {
  const i = (Math.round(y) * img.width + Math.round(x)) * 4;
  return [img.data[i] ?? 0, img.data[i + 1] ?? 0, img.data[i + 2] ?? 0];
};
const near = (a: Rgb, b: Rgb, tol = 2): boolean =>
  a.every((v, i) => Math.abs(v - (b[i] ?? 0)) <= tol);

const CANVAS_BG: Record<'light' | 'dark', Rgb> = { light: [244, 246, 248], dark: [21, 27, 33] };
/** CANVAS_BG 위에 베일 rgba(255,255,255,.35)·rgba(26,32,39,.35)를 섞은 색 */
const MAP_BG: Record<'light' | 'dark', Rgb> = { light: [248, 249, 250], dark: [23, 29, 35] };

for (const theme of ['light', 'dark'] as const) {
  test(`AC-VIEW-006 불투명 지도 (${theme}): 빈 지도 픽셀은 뒤가 머리 띠여도 캔버스색`, async ({
    harness: page,
  }) => {
    // 처음 자리를 한 번 띄워 틀 자리와 테이블 크기를 읽고, member 머리 띠가 지도 칸 세로 가운데 뒤에 걸리게 다시 띄운다
    await mount(page, { theme });
    await frames(page);
    const first = await mapState(page);
    if (!first.frame) throw new Error('no minimap');
    const member0 = await page.evaluate(() => window.erdUiParts.tableRect('member'));
    if (!member0) throw new Error('no member rect');
    const s0 = await page.evaluate(() => window.erdUiParts.state());
    const targetLeft = first.frame.x + 70;
    const targetTop = first.frame.y + first.frame.height / 2 - HEADER_HEIGHT / 2;
    await mount(page, {
      theme,
      center: [s0.cx + (member0.left - targetLeft), s0.cy + (member0.top - targetTop)],
    });
    await frames(page, 5);
    const st = await mapState(page);
    if (!st.frame || !st.ov?.fit || !st.ov.region) throw new Error('no overview record');
    const region = st.ov.region as Rect;
    const fit = st.ov.fit as Rect;
    const toWorld = await mainWorld(page);
    const rects = await page.evaluate(() =>
      ['member', 'orders'].map((id) => window.erdUiParts.tableRect(id)),
    );
    const member = rects[0];
    if (!member || !rects[1]) throw new Error('no table rects');
    // 지도 위 페이지 점 → 미니맵이 나타내는 월드 좌표
    const mapWorld = (px: number, py: number) => ({
      x: fit.x + ((px - st.canvas.x - region.x) / region.width) * fit.width,
      y: fit.y + ((py - st.canvas.y - region.y) / region.height) * fit.height,
    });
    const worldRects = rects.map((r) => {
      const a = toWorld(r?.left ?? 0, r?.top ?? 0);
      const b = toWorld(r?.right ?? 0, r?.bottom ?? 0);
      return { left: a.x, top: a.y, right: b.x, bottom: b.y };
    });
    const mapPerWorld = region.width / fit.width;
    const lens = st.indicator;
    const area = areaOf(st.frame);
    let header: { x: number; y: number } | null = null;
    let blank: { x: number; y: number } | null = null;
    for (let y = Math.ceil(area.y + 1); y <= area.y + area.height - 2; y++) {
      for (let x = Math.ceil(area.x + 1); x <= area.x + area.width - 2; x++) {
        // 미니맵 상자(지도에서 2px 여유)와 렌즈 테두리(안팎 3px 여유) 위는 뺀다. 렌즈 안쪽은 비어 있다
        const m = mapWorld(x, y);
        const pad = 2 / mapPerWorld;
        const onBox = worldRects.some(
          (r) =>
            m.x > r.left - pad && m.x < r.right + pad && m.y > r.top - pad && m.y < r.bottom + pad,
        );
        const inside = (e: number) =>
          lens !== null &&
          x > lens.x - e &&
          x < lens.x + lens.width + e &&
          y > lens.y - e &&
          y < lens.y + lens.height + e;
        const onLens = inside(3) && !inside(-5);
        if (onBox || onLens) continue;
        const w = toWorld(x, y);
        const r = worldRects[0] as (typeof worldRects)[number];
        if (
          !header &&
          w.x > r.left + 2 &&
          w.x < r.right - 2 &&
          w.y > r.top + 2 &&
          w.y < r.top + HEADER_HEIGHT - 2
        )
          header = { x, y };
        // 뒤가 캔버스 바탕: member 왼쪽(관계선은 두 테이블 사이 오른쪽으로 나감)이고 두 테이블(그림자 포함)에서 30 월드 넘게 떨어짐
        const far = worldRects.every(
          (q) => w.x < q.left - 30 || w.x > q.right + 30 || w.y < q.top - 30 || w.y > q.bottom + 30,
        );
        if (!blank && far && w.x < r.left - 30) blank = { x, y };
      }
    }
    if (!header || !blank) throw new Error(`no sample point header=${!!header} blank=${!!blank}`);
    const img = decodePng(await page.screenshot());
    // 지도 틀 바탕은 --erd-ui-minimap-veil(바탕색 35%)이라 빈 지도 픽셀은 캔버스색 위에 베일을 섞은 색이다
    const expected = MAP_BG[theme];
    const shown = { header: pixel(img, header.x, header.y), blank: pixel(img, blank.x, blank.y) };
    // 본 캔버스 같은 자리의 머리 띠(지도 칸 밖이라면 보일 색)가 지도에 비치지 않는다
    expect(shown, JSON.stringify({ header, blank, member })).toEqual({
      header: near(shown.header, expected) ? shown.header : expected,
      blank: near(shown.blank, expected) ? shown.blank : expected,
    });
    // 미니맵 상자 가운데는 그 테이블 머리색 또는 본문색, 렌즈 테두리는 minimapLens 색(합성 화면에서 DOM이 지도를 가리지 않음)
    const tokens = theme === 'light' ? LIGHT_THEME : DARK_THEME;
    const rgb = (c: readonly number[]): Rgb =>
      [0, 1, 2].map((i) => Math.round((c[i] ?? 0) * 255)) as Rgb;
    const toMap = (wx: number, wy: number) => ({
      x: st.canvas.x + region.x + ((wx - fit.x) / fit.width) * region.width,
      y: st.canvas.y + region.y + ((wy - fit.y) / fit.height) * region.height,
    });
    const mr = worldRects[0] as (typeof worldRects)[number];
    const boxCenter = toMap((mr.left + mr.right) / 2, (mr.top + mr.bottom) / 2);
    const boxPixel = pixel(img, boxCenter.x, boxCenter.y);
    expect(
      [rgb(tokens.tableHeader), rgb(tokens.tableBody)].some((c) => near(boxPixel, c)),
      `box pixel ${boxPixel.join(',')}`,
    ).toBe(true);
    if (!lens) throw new Error('no lens');
    let lensPoint: { x: number; y: number } | null = null;
    for (let y = Math.ceil(lens.y + 3); y < lens.y + lens.height - 3 && !lensPoint; y++) {
      const m = mapWorld(lens.x + 1, y);
      const pad = 3 / mapPerWorld;
      if (
        !worldRects.some(
          (r) =>
            m.x > r.left - pad && m.x < r.right + pad && m.y > r.top - pad && m.y < r.bottom + pad,
        )
      )
        lensPoint = { x: lens.x + 1, y };
    }
    if (!lensPoint) throw new Error('no lens border point');
    const lensPixel = pixel(img, lensPoint.x, lensPoint.y);
    expect(lensPixel).toEqual(near(lensPixel, LENS[theme]) ? lensPixel : LENS[theme]);
  });
}

// 렌즈 파란색 --erd-ui-minimap-lens(#2F74D9·#5C9DED, 2026-12-08)
const LENS: Record<'light' | 'dark', Rgb> = { light: [47, 116, 217], dark: [92, 157, 237] };

/** 페이지 점 → 미니맵이 나타내는 월드 좌표(하네스가 기록한 영역·돌려받은 범위, D1) */
async function mapPoint(page: Page) {
  const st = await mapState(page);
  if (!st.ov?.fit || !st.ov.region) throw new Error('no overview record');
  const region = st.ov.region as Rect;
  const fit = st.ov.fit as Rect;
  return {
    st,
    region,
    fit,
    world: (px: number, py: number) => ({
      x: fit.x + ((px - st.canvas.x - region.x) / region.width) * fit.width,
      y: fit.y + ((py - st.canvas.y - region.y) / region.height) * fit.height,
    }),
    /** 지도 1 CSS px에 해당하는 월드 길이 */
    perPx: fit.width / region.width,
  };
}

/** 브라우저 배치 단위(1/64 CSS px): getBoundingClientRect 값은 이 격자로 맞춰진다 */
const LAYOUT_UNIT = 1 / 64 + 1e-6;

/** 렌즈가 지도 그림 영역 안이고 가로·세로 3 이상인지(배치 단위 1/64 여유) */
function expectLensInArea(lens: Rect | null, frame: Rect | null): void {
  if (!lens || !frame) throw new Error('no lens or frame');
  const a = areaOf(frame);
  expect(lens.x).toBeGreaterThanOrEqual(a.x - LAYOUT_UNIT);
  expect(lens.y).toBeGreaterThanOrEqual(a.y - LAYOUT_UNIT);
  expect(lens.x + lens.width).toBeLessThanOrEqual(a.x + a.width + LAYOUT_UNIT);
  expect(lens.y + lens.height).toBeLessThanOrEqual(a.y + a.height + LAYOUT_UNIT);
  expect(lens.width).toBeGreaterThanOrEqual(3 - LAYOUT_UNIT);
  expect(lens.height).toBeGreaterThanOrEqual(3 - LAYOUT_UNIT);
}

test('AC-VIEW-001 [F-47] 먼 화면의 지도 범위', async ({ harness: page }) => {
  await mount(page, { center: [30000, 30000], fill: true });
  await frames(page, 5);
  const read = await page.evaluate(() => ({
    map: window.erdUiParts.minimap(),
    ov: window.erdUiParts.overview(),
    content: window.erdUiParts.editor().getContentBounds(),
    state: window.erdUiParts.state(),
  }));
  const b = read.ov?.bounds as Rect | null;
  if (!b || !read.content) throw new Error('no bounds recorded');
  const c = read.content;
  expect(b.x).toBeLessThanOrEqual(Math.min(c.x, 29360));
  expect(b.y).toBeLessThanOrEqual(Math.min(c.y, 29600));
  expect(b.x + b.width).toBeGreaterThanOrEqual(Math.max(c.x + c.width, 30640));
  expect(b.y + b.height).toBeGreaterThanOrEqual(Math.max(c.y + c.height, 30400));
  expect(read.state.cx).toBe(30000);
  expectLensInArea(read.map.indicator, read.map.frame);
});

test('AC-VIEW-002 최소 크기: 배율 4의 렌즈와 아주 작은 테이블 상자', async ({ harness: page }) => {
  await mount(page);
  await page.evaluate(() =>
    window.erdUiParts.editor().setViewport({ x: 0 - 500 / 4, y: 0 - 350 / 4, zoom: 4 }),
  );
  await frames(page, 4);
  const map = await page.evaluate(() => window.erdUiParts.minimap());
  expectLensInArea(map.indicator, map.frame);
});

for (const dpr of [1, 2]) {
  test.describe(`DPR ${dpr}`, () => {
    test.use({ deviceScaleFactor: dpr });
    test(`AC-VIEW-002 최소 크기: 지도에서 3 CSS px보다 낮은 테이블 상자도 3 × DPR 장치 px 이상 (DPR ${dpr})`, async ({
      harness: page,
    }) => {
      await mount(page);
      // 가로 10,000 월드에 걸친 테이블들(양 끝 둘)과 그 가운데 작은 테이블 하나: 지도 배율이 아주 작아 상자 높이가 3 CSS px보다 낮아진다.
      // 작은 테이블을 가운데 두어 지도 틀 테두리·렌즈와 떨어뜨린다(화면은 그 아래 먼 곳)
      const table = (id: string, x: number) => ({
        id,
        physicalName: id,
        position: { x, y: 0 },
        columns: [
          {
            id: `${id}.id`,
            physicalName: 'id',
            dataType: 'INT',
            nullable: false,
            primaryKey: true,
          },
        ],
      });
      const tables = [table('left', 0), table('tiny', 5000), table('right', 10000)];
      const schema = { version: 1, tables, relationships: [], groups: [], subjectAreas: [] };
      await page.evaluate((text) => {
        const e = window.erdUiParts.editor();
        e.load({ format: 'json', text });
        e.setViewport({ x: 4500, y: 2650, zoom: 1 });
      }, JSON.stringify(schema));
      await frames(page, 5);
      const { st, region, fit } = await mapPoint(page);
      const tiny = await page.evaluate(() => {
        const r = window.erdUiParts.tableRect('tiny');
        const o = window.erdUiParts.worldPoint(0, 0);
        const s = window.erdUiParts.state();
        return (
          r && {
            x: (r.left - o.x) / s.zoom,
            y: (r.top - o.y) / s.zoom,
            w: (r.right - r.left) / s.zoom,
            h: (r.bottom - r.top) / s.zoom,
          }
        );
      });
      if (!tiny) throw new Error('no tiny table');
      const cx =
        st.canvas.x + region.x + ((tiny.x + tiny.w / 2 - fit.x) / fit.width) * region.width;
      const cy =
        st.canvas.y + region.y + ((tiny.y + tiny.h / 2 - fit.y) / fit.height) * region.height;
      expect((tiny.h / fit.height) * region.height).toBeLessThan(3);
      const img = decodePng(await page.screenshot());
      const bg = CANVAS_BG.light;
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (let y = Math.floor((cy - 8) * dpr); y <= Math.ceil((cy + 8) * dpr); y++) {
        for (let x = Math.floor((cx - 8) * dpr); x <= Math.ceil((cx + 8) * dpr); x++) {
          if (near(pixel(img, x, y), bg, 6)) continue;
          minX = Math.min(minX, x);
          maxX = Math.max(maxX, x);
          minY = Math.min(minY, y);
          maxY = Math.max(maxY, y);
        }
      }
      const blob = `${maxX - minX + 1}x${maxY - minY + 1}`;
      expect(maxX - minX + 1, blob).toBeGreaterThanOrEqual(3 * dpr);
      expect(maxY - minY + 1, blob).toBeGreaterThanOrEqual(3 * dpr);
    });
  });
}

test('AC-VIEW-003 누르기와 끌기', async ({ harness: page }) => {
  await mount(page, { center: [0, 0] });
  await frames(page, 4);
  const view = () => page.evaluate(() => window.erdUiParts.state());
  // (1) 렌즈 밖 지도 점 P
  let m = await mapPoint(page);
  const frame = m.st.frame as Rect;
  const lens = m.st.indicator as Rect;
  const area = areaOf(frame);
  const outside = (x: number, y: number) =>
    x < lens.x - 4 || x > lens.x + lens.width + 4 || y < lens.y - 4 || y > lens.y + lens.height + 4;
  let p: { x: number; y: number } | null = null;
  for (let x = Math.ceil(area.x + 2); x < area.x + area.width - 2 && !p; x++)
    for (let y = Math.ceil(area.y + 2); y < area.y + area.height - 2 && !p; y++)
      if (outside(x, y)) p = { x, y };
  if (!p) throw new Error('no point outside the lens');
  const wp = m.world(p.x, p.y);
  await page.mouse.click(p.x, p.y);
  await frames(page);
  let s = await view();
  expect(Math.abs(s.cx - wp.x)).toBeLessThanOrEqual(0.5 * m.perPx);
  expect(Math.abs(s.cy - wp.y)).toBeLessThanOrEqual(0.5 * m.perPx);
  expect(s.zoom).toBe(1);
  // (2) 렌즈 안 점 Q(가운데에서 조금 비킴)도 그 점이 가운데로
  m = await mapPoint(page);
  const l2 = m.st.indicator as Rect;
  const q = { x: Math.round(l2.x + l2.width * 0.3), y: Math.round(l2.y + l2.height * 0.6) };
  const wq = m.world(q.x, q.y);
  await page.mouse.click(q.x, q.y);
  await frames(page);
  s = await view();
  expect(Math.abs(s.cx - wq.x)).toBeLessThanOrEqual(0.5 * m.perPx);
  expect(Math.abs(s.cy - wq.y)).toBeLessThanOrEqual(0.5 * m.perPx);
  // (3) P를 누른 채 40px 오른쪽으로 끌고 놓음: 옮긴 만큼 그때그때의 지도 배율로 화면이 따라간다(끄는 동안 지도도 다시 그림)
  const start = {
    x: Math.round(area.x + area.width / 2 - 30),
    y: Math.round(area.y + area.height / 2),
  };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  for (let k = 1; k <= 4; k++) {
    // 지도가 멈출 때까지 기다린 뒤 배율을 읽는다
    await frames(page, 40);
    m = await mapPoint(page);
    const before = await view();
    await page.mouse.move(start.x + 10 * k, start.y);
    s = await view();
    expect(Math.abs(s.cx - before.cx - 10 * m.perPx)).toBeLessThanOrEqual(0.5 * m.perPx);
    expect(Math.abs(s.cy - before.cy)).toBeLessThanOrEqual(0.5 * m.perPx);
  }
  expect(s.zoom).toBe(1);
  await page.mouse.up();
});

test.describe('DPR 1.5', () => {
  test.use({ deviceScaleFactor: 1.5 });
  test('AC-VIEW-003 누르기와 끌기: 160×100 틀의 그림 영역 모서리 안쪽 점', async ({
    harness: page,
  }) => {
    await mount(page, { center: [0, 0] });
    await page.evaluate(() => {
      const root = window.erdUiParts.root();
      root.style.setProperty('--erd-ui-minimap-width', '160px');
      root.style.setProperty('--erd-ui-minimap-height', '100px');
    });
    await frames(page, 5);
    // SPEC-VIEW-001 M4 carry-in: 보기 카드를 손잡이 막대로 (40, 300)에 놓아 왼쪽 변에 붙인 뒤 같은 판정
    const card = (await page.evaluate(() => window.erdUiParts.viewCard())).card;
    if (!card) throw new Error('no view card');
    const rootBox = await page.evaluate(() => {
      const r = window.erdUiParts.root().getBoundingClientRect();
      return { x: r.x, y: r.y };
    });
    const from = { x: card.x + card.width / 2, y: card.y + 8 };
    const to = { x: rootBox.x + 40 + card.width / 2, y: rootBox.y + 300 + 8 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
    await page.mouse.move(to.x, to.y, { steps: 4 });
    await page.mouse.up();
    await frames(page, 5);
    const docked = (await page.evaluate(() => window.erdUiParts.viewCard())).card;
    expect(docked && [docked.x - rootBox.x, docked.y - rootBox.y]).toEqual([8, 300]);
    expect((await page.evaluate(() => window.erdUiParts.minimap().frame))?.width).toBe(160);
    for (const corner of ['topLeft', 'bottomRight'] as const) {
      const m = await mapPoint(page);
      const area = areaOf(m.st.frame as Rect);
      const pt =
        corner === 'topLeft'
          ? { x: area.x + 2, y: area.y + 2 }
          : { x: area.x + area.width - 2, y: area.y + area.height - 2 };
      const w = m.world(pt.x, pt.y);
      await page.mouse.click(pt.x, pt.y);
      await frames(page);
      const s = await page.evaluate(() => window.erdUiParts.state());
      expect(Math.abs(s.cx - w.x), corner).toBeLessThanOrEqual(0.5 * m.perPx);
      expect(Math.abs(s.cy - w.y), corner).toBeLessThanOrEqual(0.5 * m.perPx);
      await frames(page, 3);
      const map = await page.evaluate(() => window.erdUiParts.minimap());
      expectLensInArea(map.indicator, map.frame);
    }
  });
});

test('AC-VIEW-004 끄는 동안 지도를 다시 그림', async ({ harness: page }) => {
  await mount(page, { center: [300, 100] });
  await frames(page, 4);
  const calls = () => page.evaluate(() => window.erdUiParts.overviewCalls());
  const state = () => page.evaluate(() => window.erdUiParts.state());
  // (1) 지도 오른쪽 가장자리를 눌러 오른쪽 밖으로 끌기: 놓기 전에 지도가 넓어져 화면을 담는다
  let m = await mapPoint(page);
  let area = areaOf(m.st.frame as Rect);
  const start = { x: Math.floor(area.x + area.width - 1), y: Math.round(area.y + area.height / 2) };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  let width = (m.st.ov?.bounds as Rect).width;
  let cx = (await state()).cx;
  for (let k = 1; k <= 5; k++) {
    await page.mouse.move(start.x + 30 * k, start.y);
    await frames(page, 40);
    const map = await page.evaluate(() => window.erdUiParts.minimap());
    expectLensInArea(map.indicator, map.frame);
    const s = await state();
    const b = (await calls()).at(-1) as Rect;
    expect(s.cx).toBeGreaterThan(cx);
    expect(b.width).toBeGreaterThan(width);
    expect(b.x + b.width).toBeGreaterThanOrEqual(s.cx + 500 / s.zoom);
    cx = s.cx;
    width = b.width;
  }
  // 누른 채 멈춰 있으면 화면도 지도도 그대로다. 놓아도 지도가 튀지 않는다
  const still = (await calls()).length;
  await frames(page, 10);
  await page.mouse.up();
  await frames(page, 3);
  expect((await state()).cx).toBe(cx);
  expect((await calls()).length).toBe(still);
  // (2) 같은 끌기를 pointercancel로 끝냄 → 뒤따른 움직임은 화면을 옮기지 않음
  m = await mapPoint(page);
  area = areaOf(m.st.frame as Rect);
  const s2 = { x: Math.floor(area.x + area.width - 1), y: Math.round(area.y + area.height / 2) };
  await page.mouse.move(s2.x, s2.y);
  await page.mouse.down();
  await page.mouse.move(s2.x + 60, s2.y);
  await page.evaluate(() => {
    const frame = window.erdUiParts
      .root()
      .querySelector('[data-erd-part="minimap"]') as HTMLElement;
    frame.dispatchEvent(
      new PointerEvent('pointercancel', { bubbles: true, pointerId: 1, pointerType: 'mouse' }),
    );
  });
  const cancelled = (await state()).cx;
  await page.mouse.move(s2.x + 90, s2.y);
  await page.mouse.up();
  await frames(page, 40);
  expect((await state()).cx).toBe(cancelled);
  // 다음 누름은 그 점을 가운데로
  m = await mapPoint(page);
  const lens = m.st.indicator as Rect;
  area = areaOf(m.st.frame as Rect);
  const pt = { x: Math.round(area.x + 6), y: Math.round(area.y + area.height / 2) };
  expect(pt.x < lens.x - 2 || pt.x > lens.x + lens.width + 2).toBe(true);
  const w = m.world(pt.x, pt.y);
  await page.mouse.click(pt.x, pt.y);
  await frames(page);
  const s3 = await page.evaluate(() => window.erdUiParts.state());
  expect(Math.abs(s3.cx - w.x)).toBeLessThanOrEqual(0.5 * m.perPx);
  expect(Math.abs(s3.cy - w.y)).toBeLessThanOrEqual(0.5 * m.perPx);
});

test('AC-VIEW-005 내용으로 돌아가기', async ({ harness: page }) => {
  const button = page.locator('[data-erd-back-to-content]');
  // (2) 화면이 내용과 겹치면 숨김
  await mount(page);
  await frames(page, 3);
  await expect(button).toHaveCSS('display', 'none');
  // (3) 빈 스키마면 숨김
  await page.evaluate(() =>
    window.erdUiParts.editor().load({
      format: 'json',
      text: JSON.stringify({
        version: 1,
        tables: [],
        relationships: [],
        groups: [],
        subjectAreas: [],
      }),
    }),
  );
  await frames(page, 3);
  await expect(button).toHaveCSS('display', 'none');
  // (1) 먼 화면: 보이고, 누르면 fitAll과 같은 화면, 초점 그대로
  await mount(page, { center: [50000, 50000] });
  await frames(page, 3);
  await expect(button).toBeVisible();
  await expect(button).toHaveAttribute('tabindex', '-1');
  expect(await button.evaluate((b) => b.closest('[aria-hidden="true"]') !== null)).toBe(true);
  const focusBefore = await page.evaluate(
    () => document.activeElement?.outerHTML.slice(0, 80) ?? null,
  );
  await button.click();
  await frames(page, 3);
  const after = await page.evaluate(() => window.erdUiParts.state());
  const focusAfter = await page.evaluate(
    () => document.activeElement?.outerHTML.slice(0, 80) ?? null,
  );
  expect(focusAfter).toBe(focusBefore);
  await expect(button).toHaveCSS('display', 'none');
  expect(
    await page.evaluate(() => document.activeElement?.closest('[aria-hidden="true"]') ?? null),
  ).toBeNull();
  // 같은 크기·같은 스키마의 별도 에디터에서 fitAll()
  await mount(page, { center: [50000, 50000] });
  await frames(page, 2);
  await page.evaluate(() => window.erdUiParts.editor().fitAll());
  await frames(page, 3);
  const expected = await page.evaluate(() => window.erdUiParts.state());
  expect(Math.abs(after.cx - expected.cx)).toBeLessThanOrEqual(1e-6);
  expect(Math.abs(after.cy - expected.cy)).toBeLessThanOrEqual(1e-6);
  expect(Math.abs(after.zoom - expected.zoom)).toBeLessThanOrEqual(1e-6);
});
