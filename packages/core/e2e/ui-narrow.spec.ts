// SPEC-EDIT-001 M5 — 좁은 배치(AC-EDIT-018~021, REQ-EDIT-018~021)의 브라우저 확인.
// 에디터는 support/ui-harness.ts의 mountLayout이 실제 WebGL2 엔진으로 만들고 mountUi로 부품을 붙인다(루트의 부모 #wrap).
// 상자는 에디터 루트 경계 상자 기준 CSS px(소수 그대로)다. 루트 폭은 루트 인라인 width로 바꾸고, 판정은 루트 크기 관찰이 다음 프레임에 한다.
import type { Page } from '@playwright/test';
import { LABELS as L } from '../src/ui/labels.js';
import { expect, test } from './support/fixtures.js';
import type { UiLayoutMountConfig } from './support/harness-types.js';

const frames = (page: Page, n = 2) =>
  page.evaluate(async (count) => {
    for (let k = 0; k < count; k++) await new Promise((r) => requestAnimationFrame(() => r(null)));
  }, n);

async function mountLayout(page: Page, config: UiLayoutMountConfig): Promise<void> {
  await page.evaluate((c) => window.erdUi.mountLayout(c), config);
  await frames(page, 3);
}

/** 루트에 좁은 배치 표시가 있는가 */
const narrow = (page: Page): Promise<boolean> =>
  page.evaluate(() => window.erdUi.root().hasAttribute('data-erd-narrow'));

const setRootWidth = (page: Page, width: number): Promise<void> =>
  page.evaluate((w) => {
    window.erdUi.root().style.width = `${w}px`;
  }, width);

const setRootVar = (page: Page, name: string, value: string | null): Promise<void> =>
  page.evaluate(
    ([n, v]) => {
      const root = window.erdUi.root();
      if (v === null) root.style.removeProperty(n);
      else root.style.setProperty(n, v);
    },
    [name, value] as const,
  );

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
  right: number;
  bottom: number;
}

/** 선택자에 맞는 첫 요소의 상자(루트 기준 CSS px). 없거나 보이지 않으면 null */
const boxOf = (page: Page, selector: string): Promise<Box | null> =>
  page.evaluate((sel) => {
    const base = window.erdUi.root().getBoundingClientRect();
    const node = document.querySelector<HTMLElement>(sel);
    if (!node || !node.checkVisibility()) return null;
    const r = node.getBoundingClientRect();
    return {
      x: r.left - base.left,
      y: r.top - base.top,
      width: r.width,
      height: r.height,
      right: r.right - base.left,
      bottom: r.bottom - base.top,
    };
  }, selector);

const need = (b: Box | null, what: string): Box => {
  if (!b) throw new Error(`no box: ${what}`);
  return b;
};

const overlapArea = (a: Box, b: Box): number =>
  Math.max(0, Math.min(a.right, b.right) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y));

/** 상자가 루트(0..W, 0..H) 안에 있다 */
function expectInside(b: Box, W: number, H: number): void {
  expect(b.x).toBeGreaterThanOrEqual(-0.5);
  expect(b.y).toBeGreaterThanOrEqual(-0.5);
  expect(b.right).toBeLessThanOrEqual(W + 0.5);
  expect(b.bottom).toBeLessThanOrEqual(H + 0.5);
}

/** 툴바 부품 높이가 보이는 버튼 한 줄인가(AC-UIH-005와 같은 판정) */
const toolbarRow = (page: Page) =>
  page.evaluate(() => {
    const part = document.querySelector<HTMLElement>('[data-erd-part="toolbar"]');
    if (!part) throw new Error('no toolbar part');
    const buttons = [...part.querySelectorAll<HTMLElement>(':scope button')].filter(
      (b) => b.checkVisibility() && !b.closest('[data-erd-overflow]'),
    );
    return {
      height: part.getBoundingClientRect().height,
      maxButton: Math.max(...buttons.map((b) => b.getBoundingClientRect().height)),
    };
  });

/** 속성 패널(내장 부품 안 패널)이 숨었는가 */
const inspectorHidden = (page: Page): Promise<boolean> =>
  page.evaluate(() => {
    const panel = document.querySelector<HTMLElement>('[data-erd-part="inspector"]');
    if (!panel) throw new Error('no inspector part');
    return panel.hidden === true;
  });

/** 테이블 머리 이름을 포인터로 누른다 */
async function clickName(page: Page, id: string): Promise<void> {
  const point = await page.evaluate((t) => window.erdUi.namePoint(t), id);
  if (!point) throw new Error(`no name rect for ${id}`);
  await page.mouse.click(point.x, point.y);
  await frames(page, 3);
}

/** member(T1)를 툴바 아래 왼쪽에 둔다(AC-UIH-005와 같은 처음 화면) */
const VIEW = { x: -20, y: -64, zoom: 1 };

test('AC-EDIT-018 (1)~(7) 좁은 배치 판정: 루트 내용 폭 600 미만이고 자리 변수가 없을 때만 data-erd-narrow', async ({
  harness: page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  // (1) 599 → 좁음, 툴바 자리 오른쪽 = 루트 오른쪽에서 8
  await mountLayout(page, { width: 599, height: 700 });
  expect(await narrow(page)).toBe(true);
  expect(need(await boxOf(page, '[data-erd-slot="toolbar"]'), 'toolbar').right).toBeCloseTo(591, 0);
  // (3) 599.5(소수 폭) → 좁음
  await mountLayout(page, { width: 599.5, height: 700 });
  expect(await narrow(page)).toBe(true);
  expect(
    Math.abs(need(await boxOf(page, '[data-erd-slot="toolbar"]'), 'toolbar').right - 591.5),
  ).toBeLessThanOrEqual(0.5);
  // (2) 600 → 좁지 않음, 자리 기하는 SPEC-VIEW-001 뒤 기준(툴바 폭 W − 332, 속성 패널 폭 300)
  // 빈 속성 패널 폭을 재려고 'show'(기본은 선택이 없으면 숨김, 2026-12-09)
  await mountLayout(page, { width: 600, height: 700, ui: { inspectorWhenEmpty: 'show' } });
  expect(await narrow(page)).toBe(false);
  const bar600 = need(await boxOf(page, '[data-erd-slot="toolbar"]'), 'toolbar');
  expect(Math.round(bar600.x)).toBe(8);
  expect(Math.round(bar600.width)).toBe(600 - 332);
  expect(Math.round(need(await boxOf(page, '[data-erd-part="inspector"]'), 'insp').width)).toBe(
    300,
  );
  // (4) 375 → 좁음, 폭 800으로 바꾸면 다음 프레임에 좁지 않음
  await mountLayout(page, { width: 375, height: 700 });
  expect(await narrow(page)).toBe(true);
  await setRootWidth(page, 800);
  await frames(page, 2);
  expect(await narrow(page)).toBe(false);
  // (5) 루트에 자리 변수 → 좁지 않음
  await mountLayout(page, {
    width: 375,
    height: 700,
    rootVars: { '--erd-ui-toolbar-right': '200px' },
  });
  expect(await narrow(page)).toBe(false);
  // (6) 부모 요소에 자리 변수 → 좁지 않음
  await mountLayout(page, {
    width: 375,
    height: 700,
    parentVars: { '--erd-ui-inspector-width': '180px' },
  });
  expect(await narrow(page)).toBe(false);
  // (7) 창은 넓고(1280×800) 루트만 좁음 → 루트 폭으로 판정
  await mountLayout(page, { width: 375, height: 700 });
  expect(page.viewportSize()?.width).toBe(1280);
  expect(await narrow(page)).toBe(true);
});

test('AC-EDIT-018 (9) 마운트 뒤 자리 변수는 다음 폭 변화 때 반영된다', async ({
  harness: page,
}) => {
  await mountLayout(page, { width: 375, height: 700 });
  expect(await narrow(page)).toBe(true);
  // 변수를 정해도 폭이 그대로면 다시 판정하지 않는다(spec.md §5.4)
  await setRootVar(page, '--erd-ui-toolbar-right', '200px');
  await frames(page, 2);
  expect(await narrow(page)).toBe(true);
  // 폭 380 → 변수 반영으로 좁지 않음
  await setRootWidth(page, 380);
  await frames(page, 2);
  expect(await narrow(page)).toBe(false);
  // 변수를 지워도 폭이 그대로면 그대로
  await setRootVar(page, '--erd-ui-toolbar-right', null);
  await frames(page, 2);
  expect(await narrow(page)).toBe(false);
  // 폭 370 → 변수 지움 반영으로 좁음
  await setRootWidth(page, 370);
  await frames(page, 2);
  expect(await narrow(page)).toBe(true);
});

// 기능 표면 꼬리표 [F-54](M6 표 게이트, design.md §9.2): 상태는 마운트(루트 375 폭)와 포인터 누름만으로 만든다
test('AC-EDIT-019 [F-54] 375 폭 루트에서 툴바·속성 패널이 겹치지 않음', async ({
  harness: page,
}) => {
  await mountLayout(page, { width: 375, height: 700, viewport: VIEW });
  // (1) 선택 없음: 속성 패널 숨김, 툴바는 루트 안 한 줄
  expect(await inspectorHidden(page)).toBe(true);
  const bar = need(await boxOf(page, '[data-erd-part="toolbar"]'), 'toolbar');
  expect(bar.x).toBeGreaterThanOrEqual(0);
  expect(bar.right).toBeLessThanOrEqual(375);
  const row = await toolbarRow(page);
  expect(row.height).toBeLessThan(row.maxButton * 2);
  // (2) member 머리를 누름 → 속성 패널 보임, 루트 폭 − 8 양쪽, 툴바 아래 8 이상, 보기 도구 위
  await clickName(page, 'member');
  expect(await inspectorHidden(page)).toBe(false);
  const insp = need(await boxOf(page, '[data-erd-part="inspector"]'), 'inspector');
  expect(Math.abs(insp.x - 8)).toBeLessThanOrEqual(1);
  expect(Math.abs(insp.right - 367)).toBeLessThanOrEqual(1);
  expect(insp.y).toBeGreaterThanOrEqual(bar.bottom + 8);
  const card = need(await boxOf(page, '[data-erd-view-card]'), 'view card');
  expect(insp.bottom).toBeLessThan(card.y);
  expect(overlapArea(insp, bar)).toBe(0);
});

test('AC-EDIT-019 팝업 자르기 (3)~(8)', async ({ harness: page }) => {
  const W = 375;
  const H = 700;
  await mountLayout(page, { width: W, height: H, viewport: VIEW });
  const toolbar = page.locator('[data-erd-part="toolbar"]');
  // (3) "더 보기" 넘침 메뉴
  await toolbar.locator(`button[aria-label="${L.more}"]`).click();
  await frames(page);
  expectInside(need(await boxOf(page, '[data-erd-overflow]'), 'overflow'), W, H);
  await page.keyboard.press('Escape');
  await frames(page);
  // (4) 툴바 패널(보기 패널)
  await toolbar.locator('button[data-erd-panel-button]', { hasText: L.viewPanel }).click();
  await frames(page);
  expectInside(need(await boxOf(page, '[data-erd-toolbar-panel]'), 'panel'), W, H);
  await page.keyboard.press('Escape');
  await frames(page);
  // (5) 가져오기·내보내기 메뉴
  await toolbar.locator('button[data-erd-panel-button]', { hasText: L.filePanel }).click();
  await frames(page);
  expectInside(need(await boxOf(page, '[data-erd-part="importExportMenu"]'), 'menu'), W, H);
  await page.keyboard.press('Escape');

  // (6) inspectorWhenEmpty: 'show'면 선택 없이도 보임
  await mountLayout(page, { width: W, height: H, ui: { inspectorWhenEmpty: 'show' } });
  expect(await narrow(page)).toBe(true);
  expect(await inspectorHidden(page)).toBe(false);

  // (7) 320×200: 속성 패널을 열면 루트 안에서 스크롤, 툴바와 겹침 0
  await mountLayout(page, { width: 320, height: 200, viewport: VIEW });
  await clickName(page, 'member');
  const small = need(await boxOf(page, '[data-erd-part="inspector"]'), 'inspector');
  expectInside(small, 320, 200);
  const bar = need(await boxOf(page, '[data-erd-part="toolbar"]'), 'toolbar');
  expect(overlapArea(small, bar)).toBe(0);
  const scroll = await page.evaluate(() => {
    const body = document.querySelector<HTMLElement>('[data-erd-part="inspector"] [data-erd-body]');
    if (!body) throw new Error('no inspector body');
    return {
      overflowY: getComputedStyle(body).overflowY,
      over: body.scrollHeight > body.clientHeight,
    };
  });
  expect(scroll.over).toBe(true);
  expect(scroll.overflowY).toBe('auto');

  // (8) 자리 변수가 있으면 좁은 배치가 꺼지고 빈 속성 패널은 inspectorWhenEmpty 기본(hide, 2026-12-09)대로 숨는다(DE11)
  await mountLayout(page, {
    width: W,
    height: H,
    rootVars: { '--erd-ui-toolbar-right': '200px' },
  });
  expect(await narrow(page)).toBe(false);
  expect(await inspectorHidden(page)).toBe(true);
});

/** 미니맵 접기 단추 */
const foldButton = (page: Page) =>
  page.locator(`[data-erd-part="zoomButtons"] button[aria-label="${L.minimapToggle}"]`);

test('AC-EDIT-020 마운트 폭으로 미니맵 시작 상태', async ({ harness: page }) => {
  // (1) 599로 마운트 → 접힌 채 시작, 지도 등록 없음
  await mountLayout(page, { width: 599, height: 700 });
  await expect(foldButton(page)).toHaveAttribute('aria-expanded', 'false');
  expect(await boxOf(page, '[data-erd-slot="minimap"]')).toBeNull();
  expect(await page.evaluate(() => window.erdUi.overview())).toBeNull();
  const folded = need(await boxOf(page, '[data-erd-view-card]'), 'card');
  // VIEW-001 규칙으로 펼쳤다 다시 접은 상자와 같다(박아 둔 좌표 대신)
  await foldButton(page).click();
  await frames(page);
  // (3) 펼치면 200×140
  const map = need(await boxOf(page, '[data-erd-part="minimap"]'), 'minimap');
  expect(Math.round(map.width)).toBe(200);
  expect(Math.round(map.height)).toBe(140);
  await foldButton(page).click();
  await frames(page);
  const again = need(await boxOf(page, '[data-erd-view-card]'), 'card');
  for (const k of ['x', 'y', 'width', 'height'] as const) {
    expect(Math.abs(again[k] - folded[k])).toBeLessThanOrEqual(1);
  }
  // (4) 접힌 채 루트를 800으로 → 접힘 그대로
  await setRootWidth(page, 800);
  await frames(page, 3);
  await expect(foldButton(page)).toHaveAttribute('aria-expanded', 'false');

  // (2) 600으로 마운트 → 펼친 채, 200×140
  await mountLayout(page, { width: 600, height: 700 });
  await expect(foldButton(page)).toHaveAttribute('aria-expanded', 'true');
  const wide = need(await boxOf(page, '[data-erd-part="minimap"]'), 'minimap');
  expect(Math.round(wide.width)).toBe(200);
  expect(Math.round(wide.height)).toBe(140);
  // (5) 펼친 채 500으로 → 펼침 그대로
  await setRootWidth(page, 500);
  await frames(page, 3);
  await expect(foldButton(page)).toHaveAttribute('aria-expanded', 'true');

  // (6) 375 + 자리 변수 → 접힌 채 시작(호스트 변수와 무관, DE12)
  await mountLayout(page, {
    width: 375,
    height: 700,
    rootVars: { '--erd-ui-toolbar-right': '200px' },
  });
  await expect(foldButton(page)).toHaveAttribute('aria-expanded', 'false');
});

/** 내장 UI 입력칸들의 계산 글자 크기(속성 패널은 member 선택 뒤, 칸 편집기는 member 이름을 두 번 눌러 연 뒤) */
/** 그룹 선택이 보이도록 그룹 하나를 둔 시험 스키마(member 하나) */
const GROUPED = JSON.stringify({
  version: 1,
  tables: [
    {
      id: 'member',
      physicalName: 'member',
      position: { x: 0, y: 0 },
      columns: [
        {
          id: 'member.id',
          physicalName: 'member_id',
          dataType: 'INT',
          nullable: false,
          primaryKey: true,
        },
      ],
    },
  ],
  relationships: [],
  groups: [{ id: 'g1', name: '묶음' }],
  subjectAreas: [],
});

async function fontSizes(page: Page) {
  await mountLayout(page, { width: 1280, height: 800, viewport: VIEW, schemaJson: GROUPED });
  await clickName(page, 'member');
  const read = () =>
    page.evaluate(() => {
      const size = (sel: string): string | null => {
        const node = document.querySelector<HTMLElement>(sel);
        return node ? getComputedStyle(node).fontSize : null;
      };
      return {
        search: size('[data-erd-part="toolbar"] input[type="search"]'),
        name: size('[data-erd-part="inspector"] input[data-field="physicalName"]'),
        group: size('[data-erd-part="inspector"] select[data-field="groupId"]'),
        comment: size('[data-erd-part="inspector"] textarea[data-field="comment"]'),
        zoom: window.erdUi.editor().getViewport().zoom,
      };
    });
  const fields = await read();
  const point = await page.evaluate(() => window.erdUi.namePoint('member'));
  if (!point) throw new Error('no name rect for member');
  await page.mouse.dblclick(point.x, point.y);
  await frames(page, 3);
  const inline = await page.evaluate(() => {
    const input = document.querySelector<HTMLElement>('[data-erd-part="inlineEditor"] input');
    return input ? getComputedStyle(input).fontSize : null;
  });
  return { ...fields, inline };
}

test.describe('AC-EDIT-021 굵은 포인터 16px', () => {
  test.use({ hasTouch: true, isMobile: true });
  test('터치 문맥: 툴바 검색칸·이름·그룹 선택·설명 16px, 칸 편집기는 그대로', async ({
    harness: page,
  }) => {
    expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
    const s = await fontSizes(page);
    expect([s.search, s.name, s.group, s.comment]).toEqual(['16px', '16px', '16px', '16px']);
    // 칸 편집기 글자 크기는 캔버스 글자 × 배율을 인라인으로 따른다(배율 1의 이름 칸 13px). 굵은 포인터 규칙이 바꾸지 않는다
    expect(s.zoom).toBe(1);
    expect(s.inline).toBe('13px');
  });
});

test('AC-EDIT-021 마우스 문맥: 13px(물리 이름은 고정폭 12.5px), 칸 편집기는 그대로', async ({
  harness: page,
}) => {
  expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(false);
  const s = await fontSizes(page);
  expect([s.search, s.name, s.group, s.comment]).toEqual(['13px', '12.5px', '13px', '13px']);
  expect(s.zoom).toBe(1);
  expect(s.inline).toBe('13px');
});
