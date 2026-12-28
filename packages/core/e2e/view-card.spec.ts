// SPEC-VIEW-001 M4 — 보기 카드 브라우저 시험 (AC-VIEW-006 카드 모양, AC-VIEW-008~014, design.md §3).
// 에디터는 support/ui-m3-harness.ts(window.erdUiParts)가 실제 WebGL2 엔진으로 만들고 기본 부품을 붙인다. 루트는 fill(1280×800 창 전체).
// 제목의 [F-48]은 입력만 쓰는 "AC-VIEW-010 [F-48] 네 변 붙기" 하나에만 단다(plan.md §F M4, design.md §9.2).
// 꼬리표 없는 시험은 시작 상태를 공개 API(setViewport 등)·DOM 사건으로 맞출 수 있다.
import type { Page } from '@playwright/test';
import { LABELS as L } from '../src/ui/labels.js';
import { expect, test } from './support/fixtures.js';

type MountOptions = Parameters<Window['erdUiParts']['mount']>[0];
type Rect = { x: number; y: number; width: number; height: number };

const W = 1280;
const H = 800;

const mount = (page: Page, options: MountOptions = {}) =>
  page.evaluate((o) => window.erdUiParts.mount(o), { fill: true, ...options });
const frames = (page: Page, n = 3) =>
  page.evaluate(async (count) => {
    for (let k = 0; k < count; k++) await new Promise((r) => requestAnimationFrame(() => r(null)));
  }, n);
const viewCard = (page: Page) => page.evaluate(() => window.erdUiParts.viewCard());
const cardRect = async (page: Page): Promise<Rect> => {
  const c = await viewCard(page);
  if (!c.card) throw new Error('no view card');
  return c.card;
};
/** 접기 토글·줄 컨트롤 고르기(접근 이름) */
const control = (page: Page, name: string) =>
  page.locator(`[data-erd-part="zoomButtons"] [aria-label="${name}"]`).first();
const slider = (page: Page) => page.locator('[data-erd-part="zoomButtons"] input[type="range"]');
const ratio = (page: Page) => page.locator('[data-erd-zoom-ratio]');
const grip = (page: Page) => page.locator('[data-erd-view-grip]');

/** 손잡이 막대 가운데(카드 왼쪽 + 100, 위 + 8)를 끌어 카드 왼쪽 위를 (left, top)에 놓는다(입력만) */
async function dragCardTo(page: Page, left: number, top: number): Promise<void> {
  const c = await cardRect(page);
  const from = { x: c.x + 100, y: c.y + 8 };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + left + 100) / 2, (from.y + top + 8) / 2, { steps: 4 });
  await page.mouse.move(left + 100, top + 8, { steps: 4 });
  await page.mouse.up();
  await frames(page);
}

/** 카드 안 차례(위 끝에서 막대 0·지도 칸 16·줄 156)와 카드 크기 */
async function expectCardInOrder(page: Page): Promise<void> {
  const v = await viewCard(page);
  const map = await page.evaluate(() => window.erdUiParts.minimap().frame);
  if (!v.card || !v.grip || !v.row || !map) throw new Error('card parts missing');
  expect([v.card.width, v.card.height]).toEqual([200, 188]);
  expect(v.grip.y - v.card.y).toBe(0);
  expect(map.y - v.card.y).toBe(16);
  expect(v.row.y - v.card.y).toBe(156);
  expect(v.card.x).toBeGreaterThanOrEqual(8);
  expect(v.card.y).toBeGreaterThanOrEqual(8);
  expect(v.card.x + v.card.width).toBeLessThanOrEqual(W - 8);
  expect(v.card.y + v.card.height).toBeLessThanOrEqual(H - 8);
}

/** 줄 안 보이는 컨트롤의 접근 이름(차례대로) */
const visibleControls = (page: Page) =>
  page.evaluate(() =>
    [
      ...window.erdUiParts
        .root()
        .querySelectorAll<HTMLElement>(
          '[data-erd-part="zoomButtons"] button, [data-erd-part="zoomButtons"] input',
        ),
    ]
      .filter((e) => e.checkVisibility())
      .map((e) => e.getAttribute('aria-label')),
  );

/** 화면의 참 가운데(월드)와 배율. 하네스 state()는 1000×700 루트 기준이라 fill 루트에서는 직접 계산한다 */
const view = (page: Page) =>
  page.evaluate(() => {
    const v = window.erdUiParts.editor().getViewport();
    const host = window.erdUiParts.host();
    return {
      zoom: v.zoom,
      cx: v.x + host.clientWidth / 2 / v.zoom,
      cy: v.y + host.clientHeight / 2 / v.zoom,
    };
  });

const activeIs = (page: Page, selector: string) =>
  page.evaluate((s) => document.activeElement?.matches(s) ?? false, selector);
const activeLabel = (page: Page) =>
  page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? null);

test('AC-VIEW-008 카드 배치', async ({ harness: page }) => {
  await mount(page);
  await frames(page);
  const v = await viewCard(page);
  const map = await page.evaluate(() => window.erdUiParts.minimap().frame);
  // SPEC-AREA-001 design.md §4.2·§12.1: 아래 탭 띠(32) 위로 카드·손잡이·지도·줄이 32 올라간다
  expect(v.card).toEqual({ x: W - 208, y: H - 228, width: 200, height: 188 });
  expect(v.grip).toEqual({ x: W - 208, y: H - 228, width: 200, height: 16 });
  expect(map && { x: map.x, y: map.y, width: map.width, height: map.height }).toEqual({
    x: W - 208,
    y: H - 212,
    width: 200,
    height: 140,
  });
  expect(v.row).toEqual({ x: W - 208, y: H - 72, width: 200, height: 32 });
  await expect(grip(page)).toHaveAttribute('aria-label', L.viewMove);
  const keys = (await grip(page).getAttribute('aria-keyshortcuts'))?.split(' ') ?? [];
  expect(keys).toContain('ArrowLeft');
  expect(keys).toContain('Shift+ArrowLeft');
  const row = page.locator('[data-erd-part="zoomButtons"]');
  await expect(row).toHaveAttribute('role', 'group');
  await expect(row).toHaveAttribute('aria-label', L.zoom);
  // 줄 컨트롤 여섯: 차례·이름·아이콘·크기·한 줄
  const controls = await page.evaluate(() =>
    [
      ...window.erdUiParts
        .root()
        .querySelectorAll<HTMLElement>(
          '[data-erd-part="zoomButtons"] button, [data-erd-part="zoomButtons"] input',
        ),
    ].map((e) => {
      const r = e.getBoundingClientRect();
      return {
        tag: e.tagName,
        type: e.getAttribute('type'),
        name: e.getAttribute('aria-label'),
        expanded: e.getAttribute('aria-expanded'),
        text: e.hasAttribute('data-erd-zoom-ratio') ? e.textContent : null,
        svg: e.querySelector('svg') !== null,
        visible: e.checkVisibility(),
        w: r.width,
        h: r.height,
        cy: r.top + r.height / 2,
      };
    }),
  );
  expect(controls.map((c) => c.name)).toEqual([
    L.minimapToggle,
    L.zoomOut,
    L.zoomLevel,
    L.zoomIn,
    `100% ${L.zoomReset}`,
    L.fullscreenEnter,
  ]);
  expect(controls[0]?.expanded).toBe('true');
  expect([controls[2]?.tag, controls[2]?.type]).toEqual(['INPUT', 'range']);
  expect(controls[4]?.text).toBe('100%');
  for (const c of controls) {
    expect(c.visible, String(c.name)).toBe(true);
    expect(c.w, String(c.name)).toBeGreaterThanOrEqual(24);
    expect(c.h, String(c.name)).toBeGreaterThanOrEqual(24);
    // SPEC-AREA-001 design.md §4.2·§12.1: 줄 가운데도 32 위(H − 56)
    expect(Math.abs(c.cy - (H - 56)), String(c.name)).toBeLessThanOrEqual(0.5);
    if (c.tag === 'BUTTON' && c.text === null) expect(c.svg, String(c.name)).toBe(true);
  }
  // 카드 위 끝 4 px 위 점은 손잡이 막대(누르는 영역 24 px)이고, 거기서 끌어도 옮겨진다
  // SPEC-AREA-001 design.md §4.2·§12.1: 카드 위 끝이 H − 228이라 그 4 px 위 점은 H − 232, 놓은 뒤 아래 끝은 H − 40
  const hit = await page.evaluate(
    ([x, y]) => document.elementFromPoint(x, y)?.hasAttribute('data-erd-view-grip') ?? false,
    [W - 108, H - 232] as const,
  );
  expect(hit).toBe(true);
  await page.mouse.move(W - 108, H - 232);
  await page.mouse.down();
  await page.mouse.move(W - 128, H - 232, { steps: 3 });
  await page.mouse.move(W - 148, H - 232, { steps: 3 });
  await page.mouse.up();
  await frames(page);
  const moved = await cardRect(page);
  expect(moved.x).toBe(1032);
  expect(moved.y + moved.height).toBe(H - 40);
  // Tab 여섯 번: 줄 컨트롤 여섯을 차례로, 매번 :focus-visible. Shift+Tab 여섯 번 뒤 손잡이 막대
  await grip(page).focus();
  const order: (string | null)[] = [];
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Tab');
    order.push(await activeLabel(page));
    expect(await activeIs(page, ':focus-visible'), `Tab ${i + 1}`).toBe(true);
  }
  expect(order).toEqual(controls.map((c) => c.name));
  for (let i = 0; i < 6; i++) await page.keyboard.press('Shift+Tab');
  expect(await activeIs(page, '[data-erd-view-grip]')).toBe(true);
});

test('AC-VIEW-009 접기', async ({ harness: page }) => {
  await mount(page);
  await frames(page);
  const toggle = control(page, L.minimapToggle);
  const mapShown = () =>
    page.evaluate(
      () =>
        getComputedStyle(
          window.erdUiParts.root().querySelector('[data-erd-slot="minimap"]') as Element,
        ).display,
    );
  const lastRegion = () => page.evaluate(() => window.erdUiParts.overview()?.region ?? null);
  // (1) 접기
  await toggle.click();
  await frames(page);
  expect(await mapShown()).toBe('none');
  expect(await lastRegion()).toBeNull();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  const flipped = await toggle
    .locator('[data-erd-icon]')
    .evaluate((e) => getComputedStyle(e).transform);
  expect(flipped).not.toBe('none');
  let v = await viewCard(page);
  expect(v.folded).toBe(true);
  // SPEC-AREA-001 design.md §4.2·§12.1: 접힌 카드 y H − 56 → H − 88, 줄 아래 끝 H − 8 → H − 40
  expect(v.card).toEqual({ x: W - 208, y: H - 88, width: 200, height: 48 });
  expect(v.row && v.row.y + v.row.height).toBe(H - 40);
  const calls = (await page.evaluate(() => window.erdUiParts.overviewCalls())).length;
  await page.mouse.move(400, 300);
  await page.mouse.wheel(0, 200);
  await frames(page, 5);
  expect((await page.evaluate(() => window.erdUiParts.overviewCalls())).length).toBe(calls);
  // (2) 펴기
  await toggle.click();
  await frames(page);
  expect(await mapShown()).not.toBe('none');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  v = await viewCard(page);
  // SPEC-AREA-001 design.md §4.2·§12.1: 펼친 카드 y H − 228, 줄 아래 끝 H − 40
  expect(v.card?.y).toBe(H - 228);
  expect(v.row && v.row.y + v.row.height).toBe(H - 40);
  expect(await lastRegion()).not.toBeNull();
  // (3) 접은 카드를 (1060, 50)에 놓으면 오른쪽 변. 펴면 줄 제자리면 위 끝 −90이라 자르기로 위 끝 8
  await toggle.click();
  await frames(page);
  await dragCardTo(page, 1060, 50);
  v = await viewCard(page);
  expect(v.card).toEqual({ x: W - 208, y: 50, width: 200, height: 48 });
  expect(v.row && v.row.y + v.row.height).toBe(98);
  await toggle.click();
  await frames(page);
  v = await viewCard(page);
  expect(v.card).toEqual({ x: W - 208, y: 8, width: 200, height: 188 });
  // (4) 펼친 카드를 (640, 30)에 놓아 위 변, 접어도 위 끝 그대로. 오른쪽 위 카드 손잡이는 속성 패널(카드보다 위, 2026-12-08 층 차례)
  // 아래라 끌기 전에 속성 패널을 숨긴다. x 640은 툴바 줄(8~956)과 가로로 겹쳐 위 끝은 툴바 아래 끝 46 + 8 = 54
  await page.evaluate(() => window.erdUiParts.root().setAttribute('data-erd-ui-hide', 'inspector'));
  await frames(page);
  await dragCardTo(page, 640, 30);
  expect((await cardRect(page)).y).toBe(54);
  await toggle.click();
  await frames(page);
  v = await viewCard(page);
  expect(v.card).toEqual({ x: 640, y: 54, width: 200, height: 48 });
  expect(v.row && [v.row.y, v.row.y + v.row.height]).toEqual([70, 102]);
});

test('AC-VIEW-010 [F-48] 네 변 붙기', async ({ harness: page }) => {
  await mount(page);
  await frames(page);
  // SPEC-AREA-001 design.md §4.2·§12.1: 아래 변 붙기는 띠를 뺀 R이라 top 604 → 572.
  // 위 변 붙기(640, 30)는 툴바 줄(자리 8~956 × 8~46)과 가로로 겹쳐 툴바 아래 끝 + 8 = 54(2026-12-08 툴바 피하기)
  const cases: [number, number, number, number][] = [
    [40, 300, 8, 300],
    [640, 30, 640, 54],
    [1068, 600, 1068, 572],
    [-10, 300, 8, 300],
    [1100, 650, 1072, 572],
  ];
  for (const [dropX, dropY, left, top] of cases) {
    await dragCardTo(page, dropX, dropY);
    const c = await cardRect(page);
    expect([c.x, c.y], `drop (${dropX}, ${dropY})`).toEqual([left, top]);
    await expectCardInOrder(page);
  }
  // (6) 지도 칸 안 점과 축소 단추를 눌러 끌어도 카드는 그대로
  const before = await cardRect(page);
  const map = await page.evaluate(() => window.erdUiParts.minimap().frame);
  if (!map) throw new Error('no minimap');
  for (const from of [
    { x: map.x + 30, y: map.y + 30 },
    await control(page, L.zoomOut)
      .boundingBox()
      .then((b) => (b ? { x: b.x + b.width / 2, y: b.y + b.height / 2 } : null)),
  ]) {
    if (!from) throw new Error('no press point');
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x - 20, from.y, { steps: 3 });
    await page.mouse.move(from.x - 40, from.y, { steps: 3 });
    await page.mouse.up();
    await frames(page);
    expect(await cardRect(page)).toEqual(before);
  }
});

test('AC-VIEW-010 키보드 옮기기', async ({ harness: page }) => {
  // (7)(8)(9) 각자 기본 자리에서: ←, Shift+←, ↑
  // SPEC-AREA-001 design.md §4.2·§12.1: 기본 자리 위 끝 H − 196 → H − 228
  for (const [key, left, top] of [
    ['ArrowLeft', 1056, H - 228],
    ['Shift+ArrowLeft', 1008, H - 228],
    ['ArrowUp', 1072, 8],
  ] as const) {
    await mount(page);
    await frames(page);
    await grip(page).focus();
    const before = await view(page);
    await page.keyboard.press(key);
    await frames(page);
    const c = await cardRect(page);
    expect([c.x, c.y], key).toEqual([left, top]);
    expect(await view(page), key).toEqual(before);
    expect(await activeIs(page, '[data-erd-view-grip]'), key).toBe(true);
  }
  // (10) 끄는 중 Escape: 시작 전 자리로
  await mount(page);
  await frames(page);
  const start = await cardRect(page);
  const before = await view(page);
  await page.mouse.move(start.x + 100, start.y + 8);
  await page.mouse.down();
  await page.mouse.move(600, 300, { steps: 5 });
  expect((await cardRect(page)).x).not.toBe(start.x);
  await page.keyboard.press('Escape');
  await frames(page);
  expect(await cardRect(page)).toEqual(start);
  await page.mouse.move(300, 300, { steps: 3 });
  await page.mouse.up();
  await frames(page);
  expect(await cardRect(page)).toEqual(start);
  expect(await view(page)).toEqual(before);
  expect(await activeIs(page, '[data-erd-view-grip]')).toBe(true);
  // (11) 끄는 중 마우스 pointercancel: 캡처 없음, 끈 자리에 놓는다. 이어진 끌기는 (1)과 같음
  // K35(SPEC-CANVAS-001 run, SPEC-VIEW-001 design.md §3.6 개정): 마우스·펜 pointercancel·lostpointercapture는 놓음이다(VS Code 웹뷰).
  // 끈 자리 왼쪽 위 (100, 312)는 왼쪽 변이 가장 가까워 x 8, y 312에 붙는다. 터치 pointercancel·Escape·fullscreenchange만 되돌린다
  const idPromise = page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const g = document.querySelector('[data-erd-view-grip]') as HTMLElement;
        g.addEventListener('pointerdown', (e) => resolve(e.pointerId), { once: true });
      }),
  );
  await page.mouse.move(start.x + 100, start.y + 8);
  await page.mouse.down();
  const id = await idPromise;
  await page.mouse.move(200, 320, { steps: 5 });
  const captured = await page.evaluate((pid) => {
    const g = document.querySelector('[data-erd-view-grip]') as HTMLElement;
    g.dispatchEvent(
      new PointerEvent('pointercancel', { pointerId: pid, pointerType: 'mouse', bubbles: true }),
    );
    return g.hasPointerCapture(pid);
  }, id);
  expect(captured).toBe(false);
  await frames(page);
  const dropped = { x: 8, y: 312, width: start.width, height: start.height };
  expect(await cardRect(page)).toEqual(dropped);
  await page.mouse.up();
  await frames(page);
  expect(await cardRect(page)).toEqual(dropped);
  await dragCardTo(page, 40, 300);
  const c = await cardRect(page);
  expect([c.x, c.y]).toEqual([8, 300]);
});

test('AC-VIEW-011 확대 막대', async ({ harness: page }) => {
  await mount(page);
  // 하네스 center는 1000×700 루트 기준이라 fill(1280×800) 루트에서는 화면 가운데를 직접 (5000, 5000)·배율 1로 맞춘다
  await page.evaluate(() => {
    const host = window.erdUiParts.host();
    window.erdUiParts.editor().setViewport({
      x: 5000 - host.clientWidth / 2,
      y: 5000 - host.clientHeight / 2,
      zoom: 1,
    });
  });
  await frames(page);
  const read = async () => ({
    ...(await view(page)),
    value: Number(await slider(page).inputValue()),
    valuetext: await slider(page).getAttribute('aria-valuetext'),
    text: await ratio(page).textContent(),
  });
  const expectCenter = async () => {
    const v = await view(page);
    expect(Math.abs(v.cx - 5000)).toBeLessThanOrEqual(1e-6);
    expect(Math.abs(v.cy - 5000)).toBeLessThanOrEqual(1e-6);
  };
  // (1)
  expect(Number(await slider(page).getAttribute('min'))).toBeCloseTo(Math.log2(0.005), 4);
  expect(Number(await slider(page).getAttribute('max'))).toBe(2);
  expect(Number(await slider(page).inputValue())).toBe(0);
  // (2) → ← ↑ ↓
  await slider(page).focus();
  for (const [key, zoom, text] of [
    ['ArrowRight', 1.25, '125%'],
    ['ArrowLeft', 1, '100%'],
    ['ArrowUp', 1.25, '125%'],
    ['ArrowDown', 1, '100%'],
  ] as const) {
    await page.keyboard.press(key);
    await frames(page);
    const r = await read();
    expect(r.zoom, key).toBeCloseTo(zoom, 12);
    expect([r.text, r.valuetext], key).toEqual([text, text]);
    expect(await activeIs(page, 'input[data-erd-zoom-level]'), key).toBe(true);
    await expectCenter();
  }
  // (3) Home, →
  await page.keyboard.press('Home');
  await frames(page);
  expect((await read()).zoom).toBe(0.005);
  expect((await read()).text).toBe('1%');
  await expect(control(page, L.zoomOut)).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('ArrowRight');
  await frames(page);
  expect((await read()).zoom).toBeCloseTo(0.00625, 12);
  expect(await control(page, L.zoomOut).getAttribute('aria-disabled')).not.toBe('true');
  await expectCenter();
  // (4) End, 확대 단추, ←
  await page.keyboard.press('End');
  await frames(page);
  expect((await read()).zoom).toBe(4);
  expect((await read()).text).toBe('400%');
  await expect(control(page, L.zoomIn)).toHaveAttribute('aria-disabled', 'true');
  // aria-disabled 단추는 Playwright click이 기다리므로 실제 마우스로 그 가운데를 누른다
  const zin = await control(page, L.zoomIn).boundingBox();
  if (!zin) throw new Error('no zoomIn');
  await page.mouse.click(zin.x + zin.width / 2, zin.y + zin.height / 2);
  await frames(page);
  expect((await read()).zoom).toBe(4);
  expect(await activeLabel(page)).toBe(L.zoomIn);
  await slider(page).focus();
  await page.keyboard.press('ArrowLeft');
  await frames(page);
  expect((await read()).zoom).toBeCloseTo(3.2, 12);
  expect(await control(page, L.zoomIn).getAttribute('aria-disabled')).not.toBe('true');
  await expectCenter();
  // (5) Home 뒤 축소 단추 Enter: 0.005 그대로
  await page.keyboard.press('Home');
  await frames(page);
  await control(page, L.zoomOut).focus();
  await page.keyboard.press('Enter');
  await frames(page);
  expect((await read()).zoom).toBeCloseTo(0.005, 12);
  await expectCenter();
  // (6) 100%로 돌린 뒤 손잡이(79.3% 자리)를 눌러 20 px 왼쪽으로
  await ratio(page).click();
  await frames(page);
  expect((await read()).zoom).toBeCloseTo(1, 12);
  const box = await slider(page).boundingBox();
  if (!box) throw new Error('no slider');
  expect(box.width).toBe(52);
  const thumbX = box.x + 6 + 0.793 * (box.width - 12);
  const y = box.y + box.height / 2;
  await page.mouse.move(thumbX, y);
  await page.mouse.down();
  await frames(page);
  expect((await read()).zoom).toBe(1);
  await page.mouse.move(thumbX - 10, y, { steps: 3 });
  await page.mouse.move(thumbX - 20, y, { steps: 3 });
  await page.mouse.up();
  await frames(page);
  const after = await read();
  expect(Math.abs(Math.log2(after.zoom) - -4.822)).toBeLessThanOrEqual(0.25);
  expect(Math.abs(after.value - Math.log2(after.zoom))).toBeLessThanOrEqual(1e-6);
  expect(after.text).toBe(`${Math.floor(after.zoom * 100 + 0.5)}%`);
  await expectCenter();
  // (7) Ctrl+휠, 그리고 캔버스에서 Shift+1: 막대와 글자가 따른다
  await page.mouse.move(500, 400);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -120);
  await page.keyboard.up('Control');
  await frames(page, 4);
  let r = await read();
  expect(r.zoom).not.toBeCloseTo(after.zoom, 6);
  expect(Math.abs(r.value - Math.log2(r.zoom))).toBeLessThanOrEqual(1e-6);
  expect(r.text).toBe(`${Math.floor(r.zoom * 100 + 0.5)}%`);
  await page.mouse.click(500, 400);
  await page.keyboard.press('Shift+1');
  await frames(page, 4);
  r = await read();
  expect(Math.abs(r.value - Math.log2(r.zoom))).toBeLessThanOrEqual(1e-6);
  expect(r.text).toBe(`${Math.floor(r.zoom * 100 + 0.5)}%`);
});

test('AC-VIEW-011 확대 비율 100%', async ({ harness: page }) => {
  await mount(page, { center: [5000, 5000] });
  await frames(page);
  const zoomTo2 = async () => {
    await page.evaluate(() => {
      const host = window.erdUiParts.host();
      window.erdUiParts.editor().setViewport({
        x: 5000 - host.clientWidth / 4,
        y: 5000 - host.clientHeight / 4,
        zoom: 2,
      });
    });
    await frames(page);
  };
  await zoomTo2();
  expect(Number(await slider(page).inputValue())).toBeCloseTo(1, 6);
  await expect(ratio(page)).toHaveText('200%');
  await expect(ratio(page)).toHaveAttribute('aria-label', `200% ${L.zoomReset}`);
  await ratio(page).click();
  await frames(page);
  expect((await view(page)).zoom).toBe(1);
  for (const key of ['Enter', 'Space']) {
    await zoomTo2();
    await ratio(page).focus();
    await page.keyboard.press(key);
    await frames(page);
    const v = await view(page);
    expect(v.zoom, key).toBe(1);
    expect(Math.abs(v.cx - 5000), key).toBeLessThanOrEqual(1e-6);
    expect(Math.abs(v.cy - 5000), key).toBeLessThanOrEqual(1e-6);
  }
});

test('AC-VIEW-012 창 크기', async ({ harness: page }) => {
  const resize = async (w: number, h: number) => {
    await page.evaluate(
      ([width, height]) => {
        const root = window.erdUiParts.root();
        root.style.width = `${width}px`;
        root.style.height = `${height}px`;
      },
      [w, h] as const,
    );
    await frames(page, 4);
  };
  await mount(page);
  await frames(page);
  await dragCardTo(page, 1060, 500);
  expect(await cardRect(page)).toMatchObject({ x: 1072, y: 500 });
  // (1)
  await resize(1000, 800);
  let c = await cardRect(page);
  expect([c.x + c.width, c.y]).toEqual([992, 500]);
  // (2)
  await resize(1280, 400);
  c = await cardRect(page);
  // SPEC-AREA-001 design.md §4.2·§12.1: R 아래 끝이 400 − 32라 위 204 → 172, 아래 392 → 360
  expect([c.x + c.width, c.y, c.y + c.height]).toEqual([1272, 172, 360]);
  // (3) 앞쪽: 200×150이면 두 축 모두 작은 캔버스. 줄이 y 110~142에 보이고 접기 토글이 눌린다
  // SPEC-AREA-001 design.md §4.2·§12.1: 띠(32) 위라 카드 −46 → −78·142 → 110, 줄 78~110
  await resize(200, 150);
  c = await cardRect(page);
  expect([c.x, c.y, c.y + c.height]).toEqual([8, -78, 110]);
  let v = await viewCard(page);
  expect(v.row && [v.row.y, v.row.y + v.row.height]).toEqual([78, 110]);
  // (4) 접지 않고 1280×800으로 되돌리면 기억한 오른쪽 변·위 500
  await resize(1280, 800);
  c = await cardRect(page);
  expect([c.x + c.width, c.y]).toEqual([1272, 500]);
  // (3) 뒤쪽: 다시 200×150에서 elementFromPoint로 접기 토글을 눌러 접음
  await resize(200, 150);
  const box = await control(page, L.minimapToggle).boundingBox();
  if (!box) throw new Error('no toggle');
  const px = box.x + box.width / 2;
  const py = box.y + box.height / 2;
  const hit = await page.evaluate(
    ([x, y]) => document.elementFromPoint(x, y)?.closest('button')?.getAttribute('aria-label'),
    [px, py] as const,
  );
  // K36(SPEC-CANVAS-001): 200×150에서는 카드 줄과 편집 도구 막대가 겹쳐 카드를 막대 위로 그린다
  expect(
    await page.evaluate(() => window.erdUiParts.root().hasAttribute('data-erd-card-over-bar')),
  ).toBe(true);
  expect(hit).toBe(L.minimapToggle);
  await page.mouse.click(px, py);
  await frames(page);
  v = await viewCard(page);
  expect(v.folded).toBe(true);
  // SPEC-AREA-001 design.md §4.2·§12.1: 접힌 카드 y 94 → 62(띠 32 위).
  // SPEC-CANVAS-001 DC16: 막대(y 72~110)와 가로로 겹쳐 막대 위 끝 − 8로 올리려 하지만(16) 툴바 줄 피하기가 툴바 아래 + 8(54)까지만
  // 올린다. 그래도 막대와 겹쳐 K36으로 카드를 막대 위에 그린다
  expect(v.card).toEqual({ x: 8, y: 54, width: 200, height: 48 });
  expect(
    await page.evaluate(() => window.erdUiParts.root().hasAttribute('data-erd-card-over-bar')),
  ).toBe(true);
  // (5) 새로 띄워 (1060, 300)에 놓고 접기 → 1000×800 → 펴기
  await mount(page);
  await frames(page);
  await dragCardTo(page, 1060, 300);
  await control(page, L.minimapToggle).click();
  await frames(page);
  expect((await cardRect(page)).y).toBe(440);
  await resize(1000, 800);
  c = await cardRect(page);
  expect([c.x + c.width, c.y]).toEqual([992, 440]);
  await control(page, L.minimapToggle).click();
  await frames(page);
  expect((await cardRect(page)).y).toBe(300);
});

test('AC-VIEW-013 시작 자리와 저장 없음', async ({ harness: page }) => {
  const storage = () =>
    page.evaluate(() => ({
      local: Object.keys(localStorage).sort(),
      session: Object.keys(sessionStorage).sort(),
      cookie: document.cookie,
    }));
  const expectDefault = async () => {
    await frames(page);
    // SPEC-AREA-001 design.md §4.2·§12.1: 시작 자리 y H − 196 → H − 228
    expect(await cardRect(page)).toEqual({ x: W - 208, y: H - 228, width: 200, height: 188 });
    await expect(control(page, L.minimapToggle)).toHaveAttribute('aria-expanded', 'true');
    expect((await viewCard(page)).folded).toBe(false);
    await expect(page.locator('[data-erd-part="minimap"]')).toBeVisible();
  };
  await mount(page);
  // (1)
  await expectDefault();
  const before = await storage();
  // (2)(가) 왼쪽 변에 붙여 접고, UI만 떼었다 다시 붙임
  await dragCardTo(page, 40, 300);
  await control(page, L.minimapToggle).click();
  await frames(page);
  expect((await viewCard(page)).folded).toBe(true);
  expect(await storage()).toEqual(before);
  await page.evaluate(() => window.erdUiParts.remountUi());
  await expectDefault();
  // (2)(나) 다시 옮기고 접은 뒤 페이지를 다시 불러 붙임
  await dragCardTo(page, 40, 300);
  await control(page, L.minimapToggle).click();
  await frames(page);
  expect(await storage()).toEqual(before);
  await page.reload();
  await page.waitForFunction(() => 'erdHarness' in window);
  await mount(page);
  await expectDefault();
  // (3)
  expect(await storage()).toEqual(before);
});

test('AC-VIEW-014 숨김', async ({ harness: page }) => {
  const hide = (value: string | null) =>
    page.evaluate((v) => {
      const root = window.erdUiParts.root();
      if (v === null) root.removeAttribute('data-erd-ui-hide');
      else root.setAttribute('data-erd-ui-hide', v);
    }, value);
  const gripVisible = () =>
    page.evaluate(
      () =>
        (
          window.erdUiParts.root().querySelector('[data-erd-view-grip]') as HTMLElement | null
        )?.checkVisibility() ?? false,
    );
  const sliderWidth = async () => (await slider(page).boundingBox())?.width ?? null;
  const fiveRow = [L.zoomOut, L.zoomLevel, L.zoomIn, `100% ${L.zoomReset}`, L.fullscreenEnter];
  await mount(page);
  await frames(page);
  // (1) 미니맵 숨김: 컨트롤 다섯, 막대·접기 없음, 줄 200×32(확대 막대 76) 오른쪽 아래
  await hide('minimap');
  await frames(page);
  expect(await visibleControls(page)).toEqual(fiveRow);
  expect(await gripVisible()).toBe(false);
  let v = await viewCard(page);
  // SPEC-AREA-001 design.md §4.2·§12.1: 미니맵 숨김 줄 아래 끝 H − 8 → H − 40
  expect(v.row).toEqual({ x: W - 208, y: H - 72, width: 200, height: 32 });
  expect(await sliderWidth()).toBe(76);
  // (2) 확대 버튼 숨김: 줄 자리 display none, 막대 없음, 지도 칸 오른쪽 아래 200×140
  await hide('zoomButtons');
  await frames(page);
  expect(
    await page.evaluate(
      () =>
        getComputedStyle(
          window.erdUiParts.root().querySelector('[data-erd-slot="zoomButtons"]') as Element,
        ).display,
    ),
  ).toBe('none');
  expect(await gripVisible()).toBe(false);
  const map = await page.evaluate(() => window.erdUiParts.minimap().frame);
  expect(map && { x: map.x, y: map.y, width: map.width, height: map.height }).toEqual({
    x: W - 208,
    // SPEC-AREA-001 design.md §4.2·§12.1: 확대 버튼 숨김 지도 y H − 148 → H − 180
    y: H - 180,
    width: 200,
    height: 140,
  });
  // (6) 둘 다 숨김: 카드 display none, 그 점은 캔버스, Tab 차례에 카드 안 요소 없음, 마지막 drawOverview 인자 null
  await hide('minimap zoomButtons');
  await frames(page, 4);
  v = await viewCard(page);
  expect(v.display).toBe('none');
  const at = await page.evaluate(
    ([x, y]) => {
      const e = document.elementFromPoint(x, y);
      return e !== null && window.erdUiParts.host().contains(e);
    },
    [W - 108, H - 102] as const,
  );
  expect(at).toBe(true);
  expect(await page.evaluate(() => window.erdUiParts.overview()?.region ?? null)).toBeNull();
  await page.locator('[data-erd-part="toolbar"] button:enabled').first().focus();
  let inCard = false;
  for (let i = 0; i < 80; i++) {
    await page.keyboard.press('Tab');
    const where = await page.evaluate(() => {
      const a = document.activeElement;
      return {
        inRoot: a !== null && window.erdUiParts.root().contains(a),
        inCard: a?.closest('[data-erd-view-card]') !== null && a !== null,
      };
    });
    inCard ||= where.inCard;
    if (!where.inRoot) break;
  }
  expect(inCard).toBe(false);
  // (7) 왼쪽 변에 붙여 접은 카드: 미니맵 숨김 동안 줄만 (1)의 자리, 뗀 뒤 같은 자리·접힌 채
  await hide(null);
  await frames(page, 4);
  await dragCardTo(page, 40, 300);
  await control(page, L.minimapToggle).click();
  await frames(page);
  const folded = await cardRect(page);
  expect(folded.x).toBe(8);
  const calls = (await page.evaluate(() => window.erdUiParts.overviewCalls())).length;
  await hide('minimap');
  await frames(page, 4);
  v = await viewCard(page);
  // SPEC-AREA-001 design.md §4.2·§12.1: 줄 아래 끝 H − 40(띠 32 위)
  expect(v.row).toEqual({ x: W - 208, y: H - 72, width: 200, height: 32 });
  expect(await gripVisible()).toBe(false);
  expect(await visibleControls(page)).toEqual(fiveRow);
  await hide(null);
  await frames(page, 4);
  expect(await cardRect(page)).toEqual(folded);
  await expect(control(page, L.minimapToggle)).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('[data-erd-slot="minimap"]')).toBeHidden();
  expect((await page.evaluate(() => window.erdUiParts.overviewCalls())).length).toBe(calls);
  // (8) 미니맵 너비 179 / 180 / 100
  for (const [width, sliderShown, cardWidth, count] of [
    [179, false, 179, 5],
    [180, true, 180, 6],
    [100, false, 140, 5],
  ] as const) {
    await mount(page);
    await page.evaluate(
      (w) => window.erdUiParts.root().style.setProperty('--erd-ui-minimap-width', `${w}px`),
      width,
    );
    await frames(page, 4);
    const c = await cardRect(page);
    expect(c.width, `width ${width}`).toBe(cardWidth);
    const mapFrame = await page.evaluate(() => window.erdUiParts.minimap().frame);
    expect(mapFrame?.width, `width ${width}`).toBe(cardWidth);
    expect(await slider(page).isVisible(), `width ${width}`).toBe(sliderShown);
    if (sliderShown) expect(await sliderWidth()).toBe(32);
    const names: (string | null)[] = [];
    await grip(page).focus();
    for (let i = 0; i < count; i++) {
      await page.keyboard.press('Tab');
      names.push(await activeLabel(page));
      const inside = await page.evaluate(() => {
        const a = document.activeElement as HTMLElement;
        const card = a.closest('[data-erd-view-card]')?.getBoundingClientRect();
        const r = a.getBoundingClientRect();
        return (
          card !== undefined &&
          r.left >= card.left - 0.01 &&
          r.right <= card.right + 0.01 &&
          r.top >= card.top - 0.01 &&
          r.bottom <= card.bottom + 0.01
        );
      });
      expect(inside, `width ${width} Tab ${i + 1}`).toBe(true);
    }
    expect(names, `width ${width}`).toEqual(
      sliderShown
        ? [L.minimapToggle, ...fiveRow]
        : [L.minimapToggle, L.zoomOut, L.zoomIn, `100% ${L.zoomReset}`, L.fullscreenEnter],
    );
  }
  // (5) fullscreenEnabled 거짓: 전체 화면 단추 숨김·접근 트리에 없음
  await page.addInitScript(() => {
    Object.defineProperty(Document.prototype, 'fullscreenEnabled', {
      configurable: true,
      get: () => false,
    });
  });
  await page.reload();
  await page.waitForFunction(() => 'erdHarness' in window);
  await mount(page);
  await frames(page);
  await expect(control(page, L.fullscreenEnter)).toBeHidden();
  await expect(page.getByRole('button', { name: L.fullscreenEnter, exact: true })).toHaveCount(0);
  expect(await visibleControls(page)).toEqual([
    L.minimapToggle,
    L.zoomOut,
    L.zoomLevel,
    L.zoomIn,
    `100% ${L.zoomReset}`,
  ]);
  await hide('minimap');
  await frames(page);
  expect(await visibleControls(page)).toEqual(fiveRow.slice(0, 4));
  expect(await sliderWidth()).toBe(100);
});

test('AC-VIEW-014 전체 화면', async ({ harness: page }) => {
  await mount(page);
  await frames(page);
  const fsButton = page.locator(
    '[data-erd-part="zoomButtons"] button[data-erd-icon-button]:last-of-type',
  );
  const state = () =>
    page.evaluate(() => {
      const b = window.erdUiParts
        .root()
        .querySelector<HTMLElement>('[data-erd-part="zoomButtons"] button:last-of-type');
      return {
        isRoot: document.fullscreenElement === window.erdUiParts.root(),
        element: document.fullscreenElement === null ? null : 'set',
        name: b?.getAttribute('aria-label') ?? null,
        icon: b?.querySelector('[data-erd-icon]')?.getAttribute('data-erd-icon') ?? null,
        focused: document.activeElement === b,
      };
    });
  const waitFullscreen = (on: boolean) =>
    page.waitForFunction((v) => (document.fullscreenElement !== null) === v, on);
  // (가) 켜고 끄기
  await fsButton.click();
  await waitFullscreen(true);
  await frames(page);
  expect(await state()).toEqual({
    isRoot: true,
    element: 'set',
    name: L.fullscreenExit,
    icon: 'fullscreen-exit',
    focused: true,
  });
  await fsButton.click();
  await waitFullscreen(false);
  await frames(page);
  expect(await state()).toEqual({
    isRoot: false,
    element: null,
    name: L.fullscreenEnter,
    icon: 'fullscreen',
    focused: true,
  });
  // (나) 켠 뒤 스크립트 exitFullscreen: 단추가 fullscreenchange를 따르고 카드는 같은 변·거리
  const card = await cardRect(page);
  await fsButton.click();
  await waitFullscreen(true);
  await page.evaluate(() => document.exitFullscreen());
  await waitFullscreen(false);
  await frames(page, 4);
  expect(await state()).toMatchObject({ name: L.fullscreenEnter, icon: 'fullscreen' });
  expect(await cardRect(page)).toEqual(card);
  // (다) 요청 거부: 상태 그대로, unhandledrejection·콘솔 오류 없음
  const consoleErrors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(m.text());
  });
  await page.evaluate(() => {
    (window as unknown as { rejections: number }).rejections = 0;
    window.addEventListener('unhandledrejection', () => {
      (window as unknown as { rejections: number }).rejections++;
    });
    window.erdUiParts.root().requestFullscreen = () => Promise.reject(new Error('denied'));
  });
  await fsButton.click();
  await frames(page, 4);
  expect(await state()).toMatchObject({
    element: null,
    name: L.fullscreenEnter,
    icon: 'fullscreen',
  });
  expect(await page.evaluate(() => (window as unknown as { rejections: number }).rejections)).toBe(
    0,
  );
  expect(consoleErrors).toEqual([]);
  // (라) 같은 페이지 둘째 에디터의 전체 화면: 첫 에디터 단추는 켜기 상태 그대로
  await page.evaluate(() => window.erdUiParts.mountSecond());
  await frames(page);
  await page
    .locator(`[data-second] [data-erd-part="zoomButtons"] [aria-label="${L.fullscreenEnter}"]`)
    .click();
  await waitFullscreen(true);
  await frames(page);
  expect(
    await page.evaluate(
      () => document.fullscreenElement === document.querySelector('[data-second]'),
    ),
  ).toBe(true);
  expect(await state()).toMatchObject({
    isRoot: false,
    name: L.fullscreenEnter,
    icon: 'fullscreen',
  });
  await page.evaluate(() => document.exitFullscreen());
  await waitFullscreen(false);
});

for (const theme of ['light', 'dark'] as const) {
  test(`AC-VIEW-006 카드 모양 (${theme})`, async ({ harness: page }) => {
    await mount(page, { theme });
    await frames(page);
    const s = await page.evaluate(() => {
      const root = window.erdUiParts.root();
      const style = (sel: string) => getComputedStyle(root.querySelector(sel) as Element);
      const card = style('[data-erd-view-card]');
      return {
        grip: style('[data-erd-view-grip]').backgroundColor,
        row: style('[data-erd-part="zoomButtons"]').backgroundColor,
        cardBg: card.backgroundColor,
        overflow: card.overflow,
        radius: card.borderTopLeftRadius,
        shadow: card.boxShadow,
        lens: style('[data-erd-indicator]').boxShadow,
      };
    });
    const bg = theme === 'light' ? 'rgb(255, 255, 255)' : 'rgb(26, 32, 39)';
    expect(s.grip).toBe(bg);
    expect(s.row).toBe(bg);
    expect(s.cardBg).toBe('rgba(0, 0, 0, 0)');
    expect(s.overflow).toBe('visible');
    expect(s.radius).toBe('8px');
    expect(s.shadow).not.toBe('none');
    // 렌즈는 테두리가 아니라 안쪽 box-shadow로 그린다(M3 결정). 그 색이 minimapLens다
    expect(s.lens).toContain(theme === 'light' ? 'rgb(47, 116, 217)' : 'rgb(92, 157, 237)');
  });
}
