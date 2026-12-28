// SPEC-UI-002 M3 — 속성 패널 숨김과 숨김 속성의 브라우저 확인 (AC-UIH-013 (3), AC-UIH-014 (2)~(4), AC-UIH-017; REQ-UIH-012·013·016).
// 에디터는 support/ui-harness.ts의 mountLayout이 실제 WebGL2 엔진으로 만들고 mountUi로 붙인다(루트 1280×800, 부모 #wrap).
// 숨김 속성(data-erd-ui-hide)은 공유 스타일 요소의 자손 선택자 규칙이라 happy-dom에서 실행 중 변경을 판정할 수 없다(스파이크 S3,
// progress.md §E.2 M3). 그래서 속성 경로는 이 파일이 판정한다. 비었을 때 숨김의 DOM·알림·초점은 test/ui/inspector-empty.test.ts가 본다.
import type { Page } from '@playwright/test';
import { LABELS as L } from '../src/ui/labels.js';
import { expect, test } from './support/fixtures.js';
import type { UiLayoutMountConfig, UiLayoutRects } from './support/harness-types.js';

const W = 1280;
const H = 800;

const frames = (page: Page, n = 2) =>
  page.evaluate(async (count) => {
    for (let k = 0; k < count; k++) await new Promise((r) => requestAnimationFrame(() => r(null)));
  }, n);

async function mountLayout(page: Page, config: Partial<UiLayoutMountConfig> = {}): Promise<void> {
  // 빈 속성 패널의 자리 기하를 재려고 'show'로 붙인다(기본은 선택이 없으면 숨김, 2026-12-09)
  const ui = { inspectorWhenEmpty: 'show' as const, ...config.ui };
  await page.evaluate((c) => window.erdUi.mountLayout(c), { width: W, height: H, ...config, ui });
  await frames(page, 3);
}

const rects = (page: Page): Promise<UiLayoutRects> => page.evaluate(() => window.erdUi.rects());

/** 숨김 속성을 단다(값이 null이면 뗀다). target: 루트의 부모 #wrap 또는 에디터 루트 */
async function setHide(page: Page, target: 'wrap' | 'root', value: string | null): Promise<void> {
  await page.evaluate(
    ([t, v]) => {
      const root = window.erdUi.root();
      const el = t === 'root' ? root : (document.getElementById('wrap') as HTMLElement);
      if (v === null) el.removeAttribute('data-erd-ui-hide');
      else el.setAttribute('data-erd-ui-hide', v);
    },
    [target, value] as const,
  );
  await frames(page, 2);
}

/** 루트에 CSS 사용자 정의 속성을 인라인으로 적는다 */
async function setRootVar(page: Page, name: string, value: string): Promise<void> {
  await page.evaluate(([n, v]) => window.erdUi.root().style.setProperty(n, v), [
    name,
    value,
  ] as const);
  await frames(page, 2);
}

/** 선택자에 맞는 첫 요소의 계산된 display와 checkVisibility(그려지는가) */
const shown = (page: Page, selector: string) =>
  page.evaluate((s) => {
    const el = document.querySelector<HTMLElement>(s);
    if (!el) throw new Error(`no element ${s}`);
    return { display: getComputedStyle(el).display, visible: el.checkVisibility() };
  }, selector);

/** 지금 자리 요소들을 기억했다가 같은 요소가 그대로 있는지(다시 붙이지 않았는지) 본다 */
const rememberSlots = (page: Page) =>
  page.evaluate(() => {
    (window as unknown as { __slots: Element[] }).__slots = [
      ...document.querySelectorAll('[data-erd-slot]'),
    ];
  });
const sameSlots = (page: Page) =>
  page.evaluate(() => {
    const before = (window as unknown as { __slots: Element[] }).__slots;
    const now = [...document.querySelectorAll('[data-erd-slot]')];
    return before.length === now.length && before.every((el, i) => el === now[i]);
  });

/** AC-UIH-001 (가)(design.md §3.1 표, 루트 1280×800)의 자리 사각형. skip에 든 자리는 보지 않는다 */
function expectDefaultGeometry(r: UiLayoutRects, skip: readonly string[] = []): void {
  const { slots, parts } = r;
  if (!skip.includes('toolbar'))
    expect(slots.toolbar).toMatchObject({ x: 8, y: 8, width: W - 332 });
  expect(slots.importExportMenu).toMatchObject({ x: 8, y: 48 });
  if (!skip.includes('inspector')) {
    expect(slots.inspector).toMatchObject({ right: W - 8, y: 8, bottom: H - 256 });
    expect(parts.inspector?.width).toBe(300);
  }
  // SPEC-VIEW-001 design.md §3.10: 줄이 보기 카드 아래 끝, 지도 칸은 줄(32) 위
  // SPEC-AREA-001 design.md §4.2·§12.1: 툴바가 보이면 아래 탭 띠(32) 위로 올라간다. 툴바를 숨긴 칸은 그대로
  const strip = skip.includes('toolbar') ? 0 : 32;
  expect(slots.zoomButtons).toMatchObject({ right: W - 8, bottom: H - 8 - strip });
  if (!skip.includes('minimap')) {
    expect(slots.minimap).toMatchObject({
      x: W - 208,
      y: H - 180 - strip,
      width: 200,
      height: 140,
    });
  }
  expect(r.layer).toEqual({ x: 0, y: 0, width: W, height: H, right: W, bottom: H });
}

const zoomBottom = async (page: Page): Promise<number | undefined> =>
  (await rects(page)).slots.zoomButtons?.bottom;

/** 테이블 T1(member)을 캔버스 누름으로 고르고 캔버스 호스트에 DOM 초점을 둔다 */
async function selectT1AndFocusCanvas(page: Page): Promise<void> {
  const point = await page.evaluate(() => window.erdUi.namePoint('member'));
  if (!point) throw new Error('no name point for member');
  await page.mouse.click(point.x, point.y);
  await frames(page);
  await page.evaluate(() => window.erdUi.host().focus());
}

/** 지금 초점 요소의 자리 이름, aria-label, 툴바 현재 컨트롤 여부, 캔버스 여부와 선택 */
const focusState = (page: Page) =>
  page.evaluate(() => {
    const a = document.activeElement as HTMLElement | null;
    return {
      canvas: a ? window.erdUi.host().contains(a) : false,
      slot: a?.closest('[data-erd-slot]')?.getAttribute('data-erd-slot') ?? null,
      label: a?.getAttribute('aria-label') ?? null,
      toolbarCurrent: a?.matches('[role="toolbar"] [tabindex="0"]') ?? false,
      selection: window.erdUi.editor().getSelection(),
    };
  });

test('AC-UIH-013 [F-36] 캔버스 누름: inspectorWhenEmpty hide에서 T1을 누르면 패널이 보이고, 빈 캔버스를 누르면 숨으며 그 자리는 포인터를 캔버스로 넘긴다', async ({
  harness: page,
}) => {
  await mountLayout(page, { ui: { inspectorWhenEmpty: 'hide' } });
  const panel = page.locator('[data-erd-part="inspector"]');
  await expect(panel).toBeHidden();
  // T1 헤더를 캔버스로 누른다
  const point = await page.evaluate(() => window.erdUi.namePoint('member'));
  if (!point) throw new Error('no name point for member');
  await page.mouse.click(point.x, point.y);
  await frames(page);
  await expect(panel).toBeVisible();
  const R = await panel.boundingBox();
  if (!R) throw new Error('no inspector box');
  expect(R.width).toBeGreaterThan(0);
  expect(R.height).toBeGreaterThan(0);
  // R 밖의 빈 캔버스 지점(왼쪽 아래)을 눌러 선택을 지운다
  const empty = { x: 150, y: 600 };
  expect(empty.x < R.x || empty.x > R.x + R.width || empty.y > R.y + R.height).toBe(true);
  await page.mouse.click(empty.x, empty.y);
  await frames(page);
  expect(await page.evaluate(() => window.erdUi.editor().getSelection())).toEqual([]);
  await expect(panel).toBeHidden();
  const box = await page.evaluate(() => {
    const r = (
      document.querySelector('[data-erd-part="inspector"]') as HTMLElement
    ).getBoundingClientRect();
    return { width: r.width, height: r.height };
  });
  expect(box).toEqual({ width: 0, height: 0 });
  // R 가운데 점 P: 맨 위 요소와 누름(pointerdown)의 대상이 캔버스 호스트나 그 자손이다
  const P = { x: R.x + R.width / 2, y: R.y + R.height / 2 };
  const hitInHost = await page.evaluate(
    ({ x, y }) => window.erdUi.host().contains(document.elementFromPoint(x, y)),
    P,
  );
  expect(hitInHost).toBe(true);
  await page.evaluate(() => {
    const w = window as unknown as { __down: EventTarget | null };
    w.__down = null;
    document.addEventListener('pointerdown', (e) => (w.__down = e.target), {
      capture: true,
      once: true,
    });
  });
  await page.mouse.click(P.x, P.y);
  await frames(page);
  const downInHost = await page.evaluate(() =>
    window.erdUi
      .host()
      .contains((window as unknown as { __down: Node | null }).__down as Node | null),
  );
  expect(downInHost).toBe(true);
});

test('AC-UIH-014 [F-37] F6 건너뛰기: 숨김 속성으로 숨긴 속성 패널·확대 버튼·툴바 구역은 건너뛰고 선택은 그대로다', async ({
  harness: page,
}) => {
  // (2) 루트에 inspector → 확대 버튼 자리의 첫 컨트롤. SPEC-VIEW-001 design.md §3.7: 줄 차례의 첫 컨트롤은 접기 토글
  await mountLayout(page);
  await setHide(page, 'root', 'inspector');
  await selectT1AndFocusCanvas(page);
  await page.keyboard.press('F6');
  let s = await focusState(page);
  expect(s).toMatchObject({ slot: 'zoomButtons', label: L.minimapToggle, selection: ['member'] });

  // (3) 루트에 inspector zoomButtons → 속성 패널 구역을 건너뛴다. SPEC-CANVAS-001 §13.2: 그다음 구역은 아래 편집 도구 막대(현재 단추),
  // 한 번 더 누르면 툴바의 현재 컨트롤
  await mountLayout(page);
  await setHide(page, 'root', 'inspector zoomButtons');
  await selectT1AndFocusCanvas(page);
  await page.keyboard.press('F6');
  s = await focusState(page);
  expect(s).toMatchObject({ slot: 'editTools', toolbarCurrent: true, selection: ['member'] });
  await page.keyboard.press('F6');
  s = await focusState(page);
  expect(s).toMatchObject({ slot: 'toolbar', toolbarCurrent: true, selection: ['member'] });

  // (4) 루트에 toolbar → F6 한 번이면 속성 패널 구역, 두 번이면 편집 도구 막대(§13.2), 세 번이면 캔버스(툴바 구역을 건너뜀)
  await mountLayout(page);
  await setHide(page, 'root', 'toolbar');
  await selectT1AndFocusCanvas(page);
  await page.keyboard.press('F6');
  s = await focusState(page);
  expect(s.slot).toBe('inspector');
  expect(s.selection).toEqual(['member']);
  await page.keyboard.press('F6');
  s = await focusState(page);
  expect(s).toMatchObject({ slot: 'editTools', selection: ['member'] });
  await page.keyboard.press('F6');
  s = await focusState(page);
  expect(s).toMatchObject({ canvas: true, selection: ['member'] });
});

test('AC-UIH-014 [F-37] 바깥 툴바: #wrap에 toolbar를 달면 #wrap 안 바깥 툴바 자리가 그려지지 않고 F6·Shift+F6이 툴바 구역을 건너뛴다', async ({
  harness: page,
}) => {
  await mountLayout(page, { toolbarContainer: { place: 'before', width: W, height: 48 } });
  await expect(page.locator('#bar > [data-erd-slot="toolbar"]')).toHaveCount(1);
  await setHide(page, 'wrap', 'toolbar');
  expect((await shown(page, '#bar > [data-erd-slot="toolbar"]')).visible).toBe(false);
  await selectT1AndFocusCanvas(page);
  // SPEC-CANVAS-001 §13.2: 속성 패널 구역 다음은 루트 안 편집 도구 막대 구역이다. 숨긴 툴바 구역만 건너뛴다
  await page.keyboard.press('F6');
  let s = await focusState(page);
  expect(s.slot).toBe('inspector');
  await page.keyboard.press('F6');
  s = await focusState(page);
  expect(s.slot).toBe('editTools');
  await page.keyboard.press('F6');
  s = await focusState(page);
  expect(s.canvas).toBe(true);
  await page.keyboard.press('Shift+F6');
  s = await focusState(page);
  expect(s.slot).toBe('editTools');
  await page.keyboard.press('Shift+F6');
  s = await focusState(page);
  expect(s.slot).toBe('inspector');
  expect(s.selection).toEqual(['member']);
});

test('AC-UIH-017 [F-37] 숨김 속성 (1)~(4): #wrap의 inspector minimap은 다시 붙이지 않고 숨기고, 확대 버튼을 미니맵 아래 거리로 내리며, 값을 바꾸거나 떼면 돌아온다', async ({
  harness: page,
}) => {
  // (1)
  await mountLayout(page);
  await rememberSlots(page);
  await setHide(page, 'wrap', 'inspector minimap');
  expect(await sameSlots(page)).toBe(true);
  expect((await shown(page, '[data-erd-slot="inspector"]')).display).toBe('none');
  expect((await shown(page, '[data-erd-slot="minimap"]')).display).toBe('none');
  // SPEC-AREA-001 design.md §4.2·§12.1: 툴바가 보여 아래 탭 띠(32) 위(H − 8 − 32)
  expect(await zoomBottom(page)).toBe(H - 40);

  // (2) 루트의 --erd-ui-zoom-bottom이 이긴다
  await mountLayout(page);
  await setHide(page, 'wrap', 'inspector minimap');
  await setRootVar(page, '--erd-ui-zoom-bottom', '40px');
  // SPEC-AREA-001 design.md §4.2·§12.1: 아래 변수는 띠 위 끝에서 잰다(H − 40 − 32)
  expect(await zoomBottom(page)).toBe(H - 72);

  // (3) inspector minimap → minimap
  await mountLayout(page);
  await setHide(page, 'wrap', 'inspector minimap');
  expect((await shown(page, '[data-erd-slot="inspector"]')).display).toBe('none');
  await setHide(page, 'wrap', 'minimap');
  expect((await shown(page, '[data-erd-slot="inspector"]')).display).not.toBe('none');
  let r = await rects(page);
  expect(r.slots.inspector).toMatchObject({ right: W - 8, y: 8, bottom: H - 256 });
  expect(r.parts.inspector?.width).toBe(300);
  expect((await shown(page, '[data-erd-slot="minimap"]')).display).toBe('none');
  // SPEC-AREA-001 design.md §4.2·§12.1: 띠(32) 위
  expect(r.slots.zoomButtons?.bottom).toBe(H - 40);

  // (4) 단 동안 숨고, 떼면 AC-UIH-001 (가)
  await mountLayout(page);
  await setHide(page, 'wrap', 'inspector minimap');
  expect((await shown(page, '[data-erd-slot="inspector"]')).visible).toBe(false);
  expect((await shown(page, '[data-erd-slot="minimap"]')).visible).toBe(false);
  await setHide(page, 'wrap', null);
  r = await rects(page);
  expectDefaultGeometry(r);
  // SPEC-VIEW-001 design.md §3.10: 지도가 보이면 줄 아래 끝 H−8
  // SPEC-AREA-001 design.md §4.2·§12.1: 띠(32) 위라 H−40
  expect(r.slots.zoomButtons?.bottom).toBe(760);
});

test('AC-UIH-017 [F-37] 숨김 속성 (5)·(6)·(9): 모르는 이름은 효과가 없고, 확대 버튼은 자리에서 푼 미니맵 아래 거리를 따르며, 안쪽 변수는 상속되지 않는다', async ({
  harness: page,
}) => {
  // (5) toolbar tooltip nope + 컬럼 행에 마우스
  await mountLayout(page);
  await setHide(page, 'wrap', 'toolbar tooltip nope');
  const row = await page.evaluate(() => window.erdUi.namePoint('member.email'));
  if (!row) throw new Error('no name point for member.email');
  await page.mouse.move(row.x, row.y);
  await frames(page, 3);
  expect((await shown(page, '[data-erd-slot="toolbar"]')).visible).toBe(false);
  expect((await shown(page, '[data-erd-slot="tooltip"]')).visible).toBe(false);
  expectDefaultGeometry(await rects(page), ['toolbar']);

  // (6) 루트 --erd-ui-minimap-bottom: 20px 뒤 #wrap에 minimap
  await mountLayout(page);
  await setRootVar(page, '--erd-ui-minimap-bottom', '20px');
  await setHide(page, 'wrap', 'minimap');
  expect((await shown(page, '[data-erd-slot="minimap"]')).visible).toBe(false);
  // SPEC-AREA-001 design.md §4.2·§12.1: 아래 변수는 띠 위 끝에서 잰다(H − 20 − 32)
  expect(await zoomBottom(page)).toBe(H - 52);

  // (9) 루트의 --erd-ui-zoom-default: 300px는 읽는 규칙이 없어 닿지 않는다(SPEC-VIEW-001 design.md §3.10). 지도가 보이면 카드 아래 끝 8 → 792
  // SPEC-AREA-001 design.md §4.2·§12.1: 띠(32) 위라 792 → 760, 지도를 숨겨도 H − 8 − 32
  await mountLayout(page);
  await setRootVar(page, '--erd-ui-zoom-default', '300px');
  expect(await zoomBottom(page)).toBe(760);
  await setHide(page, 'wrap', 'minimap');
  expect(await zoomBottom(page)).toBe(H - 40);
});

test('AC-UIH-017 [F-37] 숨김 속성 (7)·(8): 속성을 단 요소 안의 바깥 툴바와 모든 에디터에 걸리고, 밖의 자리에는 걸리지 않는다', async ({
  harness: page,
}) => {
  // (7) #wrap 안 #bar의 바깥 툴바, #wrap 밖 #bar2의 두 번째 에디터
  await mountLayout(page, { toolbarContainer: { place: 'before', width: W, height: 48 } });
  await page.evaluate(() => window.erdUi.mountSecond({ inWrap: false, toolbarContainer: true }));
  await frames(page, 3);
  await setHide(page, 'wrap', 'toolbar');
  expect((await shown(page, '#bar > [data-erd-slot="toolbar"]')).visible).toBe(false);
  const bar2 = await shown(page, '#bar2 > [data-erd-slot="toolbar"]');
  expect(bar2.visible).toBe(true);
  expect(bar2.display).not.toBe('none');

  // (8) #wrap 안 에디터 둘
  await mountLayout(page);
  await page.evaluate(() => window.erdUi.mountSecond({ inWrap: true }));
  await frames(page, 3);
  const inspectors = () =>
    page.evaluate(() => {
      const first = window.erdUi.root().querySelector('[data-erd-slot="inspector"]') as HTMLElement;
      const second = document.querySelector('#root2 [data-erd-slot="inspector"]') as HTMLElement;
      return [first.checkVisibility(), second.checkVisibility()];
    });
  await setHide(page, 'wrap', 'inspector');
  expect(await inspectors()).toEqual([false, false]);
  await setHide(page, 'wrap', null);
  await setHide(page, 'root', 'inspector');
  expect(await inspectors()).toEqual([false, true]);
});
