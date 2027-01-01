// SPEC-UI-002 M1 — 내장 UI 자리 기하 계약의 브라우저 확인 (AC-UIH-001, 003, 005, 006, 007 e2e; REQ-UIH-001~006).
// 에디터는 support/ui-harness.ts의 mountLayout이 실제 WebGL2 엔진으로 만들고 mountUi로 부품을 붙인다(루트의 부모 #wrap).
// 자리 사각형은 에디터 루트 경계 상자 기준 정수 CSS px다(acceptance.md 공통 조건).
// AC-UIH-001은 M1 코드 변경 전 run 브랜치 HEAD에서 먼저 통과시킨 특성 시험이다. 기대값을 고치지 않는다(plan.md §B R3).
import type { Page } from '@playwright/test';
import { LABELS as L } from '../src/ui/labels.js';
import { expect, test } from './support/fixtures.js';
import type { UiLayoutMountConfig, UiLayoutRects } from './support/harness-types.js';

const frames = (page: Page, n = 2) =>
  page.evaluate(async (count) => {
    for (let k = 0; k < count; k++) await new Promise((r) => requestAnimationFrame(() => r(null)));
  }, n);

async function mountLayout(page: Page, config: UiLayoutMountConfig): Promise<void> {
  // 빈 속성 패널의 자리 기하를 재려고 'show'로 붙인다(기본은 선택이 없으면 숨김, 2026-12-09)
  const shown = { ...config, ui: { inspectorWhenEmpty: 'show' as const, ...config.ui } };
  await page.evaluate((c) => window.erdUi.mountLayout(c), shown);
  await frames(page, 3);
}

const rects = (page: Page): Promise<UiLayoutRects> => page.evaluate(() => window.erdUi.rects());

/**
 * design.md §3.1 표: 루트 W×H에서 기본 자리 기하를 단정한다.
 * lift: SPEC-CANVAS-001 DC16 — 보기 카드가 가운데 편집 도구 막대와 가로로 겹치면 카드 아래 끝을 막대 위 끝 − 8로 올린 만큼
 */
function expectDefaultGeometry(r: UiLayoutRects, W: number, H: number, lift = 0): void {
  const { slots, parts } = r;
  // 툴바 자리: x 8, y 8, 폭 W−332
  expect(slots.toolbar).toMatchObject({ x: 8, y: 8, width: W - 332 });
  // 메뉴 자리: x 8, y 48(처음 열기 전)
  expect(slots.importExportMenu).toMatchObject({ x: 8, y: 48 });
  // 속성 패널 자리: 오른쪽 끝 W−8, y 8, 아래 끝 H−256, 패널 폭 300
  expect(slots.inspector).toMatchObject({ right: W - 8, y: 8, bottom: H - 256 });
  expect(parts.inspector?.width).toBe(300);
  // 확대 버튼 자리: 오른쪽 끝 W−8, 아래 끝 H−8 (보기 카드 아래 끝, SPEC-VIEW-001 design.md §3.10)
  // SPEC-AREA-001 design.md §4.2·§12.1: 아래 탭 띠(32) 위로 올라가 아래 끝 H−40
  expect(slots.zoomButtons).toMatchObject({ right: W - 8, bottom: H - 40 - lift });
  // 미니맵 자리: x W−208, y H−180, 200×140 (줄 32 위, 내장 미니맵 부품도 200×140)
  // SPEC-AREA-001 design.md §4.2·§12.1: 띠 32만큼 올라가 y H−212
  expect(slots.minimap).toMatchObject({ x: W - 208, y: H - 212 - lift, width: 200, height: 140 });
  expect(parts.minimap).toMatchObject({ width: 200, height: 140 });
  // 겹침 층: 루트와 같은 사각형
  expect(r.layer).toEqual({ x: 0, y: 0, width: W, height: H, right: W, bottom: H });
}

test('AC-UIH-001 기본 자리 기하: 루트 1280×800과 600×400에서 자리 사각형이 design.md §3.1 표와 같다', async ({
  harness: page,
}) => {
  // SPEC-CANVAS-001 §13.2·DC16: 편집 도구 막대는 가운데, 아래 끝 = 띠 위 끝 − 8 = H − 40, 높이 38(단추 28 + 안쪽 4×2 + 테두리 2).
  // 1280에서는 막대(472~808)와 카드(1072~1272)가 가로로 안 겹쳐 그대로. 600에서는 막대(132~468)와 카드(392~592)가 겹쳐
  // 카드 아래 끝이 막대 위 끝(H − 40 − 38) − 8로 올라간다: 360 → 314, 46만큼
  for (const [W, H, lift] of [
    [1280, 800, 0],
    [600, 400, 46],
  ] as const) {
    await mountLayout(page, { width: W, height: H });
    const r = await rects(page);
    expectDefaultGeometry(r, W, H, lift);
  }
});

/** 루트(root) 또는 루트의 부모 요소(parent)에 CSS 변수를 CSSOM으로 적는다. 값이 null이면 지운다 */
const setVars = (
  page: Page,
  target: 'root' | 'parent',
  vars: Readonly<Record<string, string | null>>,
): Promise<void> =>
  page.evaluate(
    ([t, v]) => {
      const root = window.erdUi.root();
      const el = t === 'root' ? root : (root.parentElement as HTMLElement);
      for (const [name, value] of Object.entries(v)) {
        if (value === null) el.style.removeProperty(name);
        else el.style.setProperty(name, value);
      }
    },
    [target, vars] as const,
  );

/** 지금 자리 요소들을 페이지에 기억했다가, 같은 요소가 그대로 있는지(다시 붙이지 않았는지) 본다 */
const rememberSlots = (page: Page): Promise<void> =>
  page.evaluate(() => {
    (window as unknown as { __slots: Element[] }).__slots = [
      ...document.querySelectorAll('[data-erd-slot]'),
    ];
  });
const sameSlots = (page: Page): Promise<boolean> =>
  page.evaluate(() => {
    const before = (window as unknown as { __slots: Element[] }).__slots;
    const now = [...document.querySelectorAll('[data-erd-slot]')];
    return before.length === now.length && before.every((el, i) => el === now[i]);
  });

const MOVE = {
  '--erd-ui-toolbar-right': '8px',
  '--erd-ui-inspector-width': '200px',
  '--erd-ui-zoom-bottom': '8px',
} as const;

test('AC-UIH-003 [F-34] 변수·조상·실행 중 변경: 루트·부모에 적은 변수로 자리가 옮겨지고, 미니맵이 다시 그리며, 지우면 돌아온다', async ({
  harness: page,
}) => {
  // (1) 루트에 적으면 다시 붙이지 않고 옮겨진다
  await mountLayout(page, { width: 1280, height: 800 });
  await rememberSlots(page);
  await setVars(page, 'root', MOVE);
  await frames(page, 2);
  let r = await rects(page);
  expect(r.slots.toolbar?.width).toBe(1264);
  expect(r.parts.inspector?.width).toBe(200);
  // SPEC-AREA-001 design.md §4.2·§12.1: 아래 변수는 띠 위 끝에서 잰다(792 − 32)
  expect(r.slots.zoomButtons?.bottom).toBe(760);
  expect(await sameSlots(page)).toBe(true);
  // (4) 같은 값을 지우면 AC-UIH-001 (가)의 값으로 돌아온다
  await setVars(page, 'root', {
    ...MOVE,
    '--erd-ui-toolbar-right': null,
    '--erd-ui-inspector-width': null,
    '--erd-ui-zoom-bottom': null,
  });
  await frames(page, 2);
  expectDefaultGeometry(await rects(page), 1280, 800);
  expect(await sameSlots(page)).toBe(true);

  // (2) 루트의 부모 요소에 적어도 (1)과 같다(변수 상속)
  await mountLayout(page, { width: 1280, height: 800 });
  await setVars(page, 'parent', MOVE);
  await frames(page, 2);
  r = await rects(page);
  expect(r.slots.toolbar?.width).toBe(1264);
  expect(r.parts.inspector?.width).toBe(200);
  // SPEC-AREA-001 design.md §4.2·§12.1: 아래 변수는 띠 위 끝에서 잰다(792 − 32)
  expect(r.slots.zoomButtons?.bottom).toBe(760);

  // (3) 미니맵 크기를 실행 중에 바꾸면 다시 붙이지 않고 그 크기로 다시 등록한다(drawOverview 관찰).
  // 표시 사각형은 화면(뷰포트)을 미니맵 범위에 옮긴 것이라 화면이 다이어그램보다 넓으면 틀 밖으로 나가 잘린다(overflow:hidden, 지금 동작).
  // 표시 사각형이 틀 안에 들어오도록 화면을 다이어그램 안쪽으로 확대해 둔다(월드 320×200)
  await mountLayout(page, { width: 1280, height: 800, viewport: { x: 100, y: -40, zoom: 4 } });
  await rememberSlots(page);
  await setVars(page, 'root', {
    '--erd-ui-minimap-width': '160px',
    '--erd-ui-minimap-height': '100px',
  });
  await frames(page, 2);
  r = await rects(page);
  expect(r.parts.minimap).toMatchObject({ width: 160, height: 100 });
  expect(await sameSlots(page)).toBe(true);
  const frame = await page.evaluate(() => {
    const el = document.querySelector<HTMLElement>('[data-erd-part="minimap"]');
    if (!el) throw new Error('no minimap part');
    const box = el.getBoundingClientRect();
    const indicator = el.querySelector<HTMLElement>('[data-erd-indicator]');
    const ib = indicator && !indicator.hidden ? indicator.getBoundingClientRect() : null;
    return {
      clientWidth: el.clientWidth,
      clientHeight: el.clientHeight,
      box: { left: box.left, top: box.top, right: box.right, bottom: box.bottom },
      indicator: ib ? { left: ib.left, top: ib.top, right: ib.right, bottom: ib.bottom } : null,
    };
  });
  // 보기 카드 안의 틀은 1px 테두리가 없어 안쪽 = 틀 160×100(SPEC-VIEW-001 design.md §2.1·§3.10 AC-UIH-003 (3))
  expect(frame).toMatchObject({ clientWidth: 160, clientHeight: 100 });
  const overview = await page.evaluate(() => window.erdUi.overview());
  expect(overview).toMatchObject({ width: frame.clientWidth, height: frame.clientHeight });
  // 이 화면에서는 표시 사각형이 보여야 한다(검사가 빈 값을 보는 것이 아님)
  expect(frame.indicator).not.toBeNull();
  if (frame.indicator) {
    expect(frame.indicator.left).toBeGreaterThanOrEqual(frame.box.left);
    expect(frame.indicator.top).toBeGreaterThanOrEqual(frame.box.top);
    expect(frame.indicator.right).toBeLessThanOrEqual(frame.box.right);
    expect(frame.indicator.bottom).toBeLessThanOrEqual(frame.box.bottom);
  }
});

/** 두 사각형의 교집합 넓이 */
const overlapArea = (
  a: { x: number; y: number; right: number; bottom: number },
  b: { x: number; y: number; right: number; bottom: number },
): number =>
  Math.max(0, Math.min(a.right, b.right) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y));

test('AC-UIH-005 [F-34] 작은 높이·좁은 폭: 루트 480×240에서 design.md §3.4 처방이면 자리가 루트 안에 겹치지 않고 놓인다', async ({
  harness: page,
}) => {
  await mountLayout(page, {
    width: 480,
    height: 240,
    ui: { minimap: false },
    rootVars: {
      '--erd-ui-inspector-width': '180px',
      '--erd-ui-toolbar-right': '200px',
      '--erd-ui-zoom-bottom': '8px',
      '--erd-ui-inspector-bottom': '104px',
    },
    // 테이블 member(T1)를 툴바 아래, 속성 패널 왼쪽에 둔다
    viewport: { x: -20, y: -64, zoom: 1 },
  });
  const point = await page.evaluate(() => window.erdUi.namePoint('member'));
  if (!point) throw new Error('no name rect for member');
  await page.mouse.click(point.x, point.y);
  await frames(page, 3);
  expect(
    await page.evaluate(
      () => document.querySelector('[data-erd-part="inspector"]')?.textContent ?? '',
    ),
  ).toContain('member');

  const { slots } = await rects(page);
  const { toolbar: bar, inspector, zoomButtons: zoom } = slots;
  if (!bar || !inspector || !zoom) throw new Error('missing slot');
  for (const s of [bar, inspector, zoom]) {
    expect(s.x).toBeGreaterThanOrEqual(0);
    expect(s.y).toBeGreaterThanOrEqual(0);
    expect(s.right).toBeLessThanOrEqual(480);
    expect(s.bottom).toBeLessThanOrEqual(240);
  }
  expect(overlapArea(bar, inspector)).toBe(0);
  expect(overlapArea(bar, zoom)).toBe(0);
  expect(overlapArea(inspector, zoom)).toBe(0);
  expect(inspector.height).toBe(128);

  // 툴바는 한 줄(높이가 아이콘 버튼 한 줄)이고 "더 보기"가 보인다
  const toolbar = await page.evaluate(() => {
    const part = document.querySelector<HTMLElement>('[data-erd-part="toolbar"]');
    if (!part) throw new Error('no toolbar part');
    const more = part.querySelector<HTMLElement>('button[aria-label="더 보기"]');
    const buttons = [...part.querySelectorAll<HTMLElement>(':scope button')].filter(
      (b) => b.checkVisibility() && !b.closest('[data-erd-overflow]'),
    );
    return {
      height: part.getBoundingClientRect().height,
      maxButton: Math.max(...buttons.map((b) => b.getBoundingClientRect().height)),
      moreVisible: more !== null && more.checkVisibility(),
    };
  });
  expect(toolbar.moreVisible).toBe(true);
  expect(toolbar.height).toBeLessThan(toolbar.maxButton * 2);
});

test('AC-UIH-006 [F-34] 쌓임 변수: 툴바는 위치 지정 캔버스 호스트보다 위이고 --erd-ui-z: 1이어도 위다. 기본 z-index는 auto', async ({
  harness: page,
}) => {
  await mountLayout(page, { width: 1280, height: 800, hostPosition: 'relative' });
  const hit = () =>
    page.evaluate(() => {
      const button = [
        ...document.querySelectorAll<HTMLElement>('[data-erd-part="toolbar"] button'),
      ].find((b) => b.checkVisibility());
      if (!button) throw new Error('no visible toolbar button');
      const box = button.getBoundingClientRect();
      const el = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      return {
        inHost: el !== null && window.erdUi.host().contains(el),
        isButton: el !== null && el.closest('button') === button,
      };
    });
  // (1) 변수 없이도 툴바가 위다: 툴바 부품은 position:relative·z-index 4라 위치 지정 캔버스 호스트(auto)를 덮는다(2026-12-08 층 차례)
  expect(await hit()).toEqual({ inHost: false, isButton: true });
  // (2) 루트에 --erd-ui-z: 1 → 툴바 첫 버튼이 맞는다
  await setVars(page, 'root', { '--erd-ui-z': '1' });
  await frames(page, 2);
  expect(await hit()).toEqual({ inHost: false, isButton: true });

  // (3) 기본 마운트(호스트 위치 없음): 루트 안 자리와 겹침 층의 계산된 z-index가 모두 auto
  await mountLayout(page, { width: 1280, height: 800 });
  const z = await page.evaluate(() =>
    [
      ...window.erdUi
        .root()
        .querySelectorAll<HTMLElement>(
          ':scope > [data-erd-slot], :scope > [data-erd-view-card], :scope > [data-erd-layer]',
        ),
    ].map((el) => [
      el.dataset.erdSlot ??
        (el.hasAttribute('data-erd-view-card') ? 'viewCard' : el.dataset.erdLayer),
      getComputedStyle(el).zIndex,
    ]),
  );
  // SPEC-VIEW-001 design.md §3.10: 확대 버튼·미니맵 자리는 보기 카드 안이라 카드가 대신 든다.
  // SPEC-CANVAS-001 DC14·§13.2: 편집 도구 막대 자리만 탭 띠와 같은 층 calc(var(--erd-ui-z, 0) + 3) = 3이고 DOM 차례는 보기 카드 다음이다
  expect(z).toEqual([
    ['toolbar', 'auto'],
    ['importExportMenu', 'auto'],
    ['inspector', 'auto'],
    ['viewCard', 'auto'],
    ['editTools', '3'],
    ['overlay', 'auto'],
  ]);
});

const WARNING =
  'erd-js: the canvas host is a positioned element, so it paints over the built-in UI slots placed before it. ' +
  'Keep the canvas host non-positioned, or set --erd-ui-z (for example 1) on the editor root.';

test('AC-UIH-007 호스트 계약 경고: 위치 지정 캔버스 호스트면 한 번 경고하고, --erd-ui-z: 1이나 위치 없는 호스트면 경고하지 않는다', async ({
  harness: page,
}) => {
  // (1) position:absolute 호스트 → 경고 정확히 한 번, 호스트·루트 스타일 그대로
  await mountLayout(page, { width: 1280, height: 800, hostPosition: 'absolute' });
  expect(await page.evaluate(() => window.erdUi.warnings())).toEqual([WARNING]);
  expect(
    await page.evaluate(() => ({
      host: window.erdUi.host().style.position,
      z: window.erdUi.root().style.getPropertyValue('--erd-ui-z'),
    })),
  ).toEqual({ host: 'absolute', z: '' });
  // (2) 루트에 --erd-ui-z: 1 → 경고 없음
  await mountLayout(page, {
    width: 1280,
    height: 800,
    hostPosition: 'absolute',
    rootVars: { '--erd-ui-z': '1' },
  });
  expect(await page.evaluate(() => window.erdUi.warnings())).toEqual([]);
  // (3) 위치 없는 호스트(기본) → 경고 없음
  await mountLayout(page, { width: 1280, height: 800 });
  expect(await page.evaluate(() => window.erdUi.warnings())).toEqual([]);
});

// SPEC-UI-005 — 툴바 여백(AC-FIT-007 (5), AC-FIT-009 (4)). 루트 안 내장 툴바가 덮는 높이를 실제 Chromium 배치로 재어 알리고,
// ui 옵션으로 만든 에디터는 createErd가 돌아올 때 이미 그 여백을 피해 다시 맞춰져 있다. 바깥 툴바는 알리지 않는다.
interface FitState {
  insets: { top: number; right: number; bottom: number; left: number };
  bounds: { x: number; y: number; width: number; height: number } | null;
  viewport: { x: number; y: number; zoom: number };
  canvas: { top: number; width: number; height: number };
  toolbarBottom: number | null;
}

/** page.evaluate 안에서 도는 읽기(공개 API 읽기와 DOM 사각형) */
const readFitState = (): FitState => {
  const editor = window.erdUi.editor();
  const c = window.erdUi.host().getBoundingClientRect();
  const bar = document.querySelector('[data-erd-part="toolbar"]')?.getBoundingClientRect();
  return {
    insets: editor.getViewInsets(),
    bounds: editor.getContentBounds(),
    viewport: editor.getViewport(),
    canvas: { top: c.top, width: c.width, height: c.height },
    toolbarBottom: bar ? bar.bottom : null,
  };
};

/** acceptance.md 맞춤 판정 F(위쪽 여백 top, ±0.5 px): 대상 화면 상자가 남은 칸을 24 줄인 사각형 안·한 방향 두 변에 닿음·가운데 */
function expectFitTop(s: FitState, top: number): void {
  const b = s.bounds;
  if (!b) throw new Error('no content bounds');
  const { x, y, zoom } = s.viewport;
  const left = (b.x - x) * zoom;
  const right = (b.x + b.width - x) * zoom;
  const upper = (b.y - y) * zoom;
  const lower = (b.y + b.height - y) * zoom;
  // 아래 여백(SPEC-CANVAS-001 DC15: 탭 띠·아래 편집 도구 막대)도 붙이기 끝의 한 번 알림에 함께 들어가 처음 맞춤이 피한다.
  // K26 (SPEC-CANVAS-001 run, SPEC-UI-005 결정 2 개정): 보기 카드(오른쪽 또는 아래)와 보이는 속성 패널(오른쪽) 여백도 뺀 남은 칸에 맞춘다
  const L0 = s.insets.left;
  const W = s.canvas.width - s.insets.right;
  const H = s.canvas.height - s.insets.bottom;
  expect(left).toBeGreaterThanOrEqual(L0 + 24 - 0.5);
  expect(right).toBeLessThanOrEqual(W - 24 + 0.5);
  expect(upper).toBeGreaterThanOrEqual(top + 24 - 0.5);
  expect(lower).toBeLessThanOrEqual(H - 24 + 0.5);
  const touchX = Math.abs(left - (L0 + 24)) <= 0.5 && Math.abs(right - (W - 24)) <= 0.5;
  const touchY = Math.abs(upper - (top + 24)) <= 0.5 && Math.abs(lower - (H - 24)) <= 0.5;
  expect(touchX || touchY).toBe(true);
  expect(Math.abs((left + right) / 2 - (L0 + W) / 2)).toBeLessThanOrEqual(0.5);
  expect(Math.abs((upper + lower) / 2 - (top + H) / 2)).toBeLessThanOrEqual(0.5);
}

test('SPEC-UI-005 툴바 여백 AC-FIT-007 (5): 루트 안 내장 툴바가 덮는 높이를 알리고, ui 옵션 에디터는 createErd가 돌아올 때 이미 그 여백을 피해 맞춰져 있다', async ({
  harness: page,
}) => {
  // 만들기와 읽기를 한 작업 안에서 한다: createErd가 돌아온 직후의 값
  const s = await page.evaluate(() => {
    window.erdUi.mountWithUi();
    const editor = window.erdUi.editor();
    const c = window.erdUi.host().getBoundingClientRect();
    const bar = document.querySelector('[data-erd-part="toolbar"]')?.getBoundingClientRect();
    return {
      insets: editor.getViewInsets(),
      bounds: editor.getContentBounds(),
      viewport: editor.getViewport(),
      canvas: { top: c.top, width: c.width, height: c.height },
      toolbarBottom: bar ? bar.bottom : null,
    };
  });
  expect(s.toolbarBottom).not.toBeNull();
  expect(s.insets.top).toBe(Math.ceil((s.toolbarBottom as number) - s.canvas.top));
  expect(s.insets.top).toBeGreaterThan(0);
  // SPEC-AREA-001 design.md §4.1·§12.1: 아래 탭 띠가 보기 여백 아래 32 이상을 쓴다(아래 편집 도구 막대가 더 높으면 그 위 끝까지).
  // K26 (SPEC-CANVAS-001 run, SPEC-UI-005 결정 2 개정): 보기 카드가 오른쪽 또는 아래 여백에 들어간다(예전에는 오른쪽 0)
  expect(s.insets.left).toBe(0);
  expect(s.insets.bottom).toBeGreaterThanOrEqual(32);
  const card = await page.evaluate(() => {
    const c = window.erdUi.host().getBoundingClientRect();
    const r = document.querySelector('[data-erd-view-card]')?.getBoundingClientRect();
    return r ? { right: Math.ceil(c.right - r.left), bottom: Math.ceil(c.bottom - r.top) } : null;
  });
  if (card) expect(s.insets.right >= card.right || s.insets.bottom >= card.bottom).toBe(true);
  expectFitTop(s, s.insets.top);
  // 그 뒤 프레임에서도 화면이 그대로다(다시 맞춤은 한 번)
  await frames(page, 3);
  expect((await page.evaluate(readFitState)).viewport).toEqual(s.viewport);
});

test('SPEC-UI-005 툴바 여백 AC-FIT-009 (4): 바깥 툴바면 여백 0이고 "화면 맞춤"이 캔버스 가운데에 맞춘다', async ({
  harness: page,
}) => {
  // 애니메이션 끝을 기다리지 않도록 reduced motion(화면 맞춤이 즉시 이동)
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mountLayout(page, {
    width: 1200,
    height: 700,
    toolbarContainer: { place: 'before', width: 1200, height: 48 },
  });
  await page.locator(`#bar [data-erd-part="toolbar"] button[aria-label="${L.viewPanel}"]`).click();
  await page.locator(`#bar [data-erd-part="toolbar"] button[aria-label="${L.fitAll}"]`).click();
  await frames(page, 3);
  const s = await page.evaluate(readFitState);
  expect(s.insets.top).toBe(0);
  const b = s.bounds;
  if (!b) throw new Error('no content bounds');
  const { x, y, zoom } = s.viewport;
  // K26 (SPEC-CANVAS-001 run, SPEC-UI-005 결정 2 개정): 가운데는 보기 카드 여백(오른쪽 또는 아래)까지 뺀 남은 칸의 가운데
  const { left: il, right: ir, bottom: ib } = s.insets;
  expect(
    Math.abs((b.x + b.width / 2 - x) * zoom - (il + s.canvas.width - ir) / 2),
  ).toBeLessThanOrEqual(2);
  // SPEC-AREA-001 design.md §4.1·§12.1(AC-AREA-014 (3)): 바깥 툴바여도 띠가 루트 안에 있어 아래 여백 32 이상
  expect(ib).toBeGreaterThanOrEqual(32);
  expect(
    Math.abs((b.y + b.height / 2 - y) * zoom - (s.canvas.height - ib) / 2),
  ).toBeLessThanOrEqual(2);
});
