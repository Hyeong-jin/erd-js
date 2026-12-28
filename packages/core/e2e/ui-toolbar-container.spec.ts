// SPEC-UI-002 M2 — 바깥 툴바의 브라우저 확인 (AC-UIH-008 (2)·(3)·(5), AC-UIH-009 메뉴 위치, AC-UIH-010 (1); REQ-UIH-007~009).
// 에디터는 support/ui-harness.ts의 mountLayout이 실제 WebGL2 엔진으로 만들고, 루트 앞 컨테이너 #bar를 toolbarContainer로 넘겨 붙인다.
// 컨테이너는 창 왼쪽 위 고정(높이 48)이고 에디터 루트는 그 바로 아래다. DOM 구성은 test/ui/toolbar-container.test.ts가 본다.
import type { Page } from '@playwright/test';
import { LABELS as L } from '../src/ui/labels.js';
import { expect, test } from './support/fixtures.js';
import type { UiLayoutMountConfig } from './support/harness-types.js';

const frames = (page: Page, n = 2) =>
  page.evaluate(async (count) => {
    for (let k = 0; k < count; k++) await new Promise((r) => requestAnimationFrame(() => r(null)));
  }, n);

/** AC-UIH-008의 구성: 루트 앞 컨테이너(폭 width, 높이 48), 에디터 루트 1200×700 */
async function mountOuter(page: Page, width = 1200): Promise<void> {
  const config: UiLayoutMountConfig = {
    width: 1200,
    height: 700,
    toolbarContainer: { place: 'before', width, height: 48 },
  };
  await page.evaluate((c) => window.erdUi.mountLayout(c), config);
  await frames(page, 3);
}

const toolbar = (page: Page) => page.locator('#bar [data-erd-part="toolbar"]');
const more = (page: Page) => toolbar(page).locator(`button[aria-label="${L.more}"]`);

/** 툴바·"더 보기"·넘침 메뉴·컨테이너의 경계 상자(페이지 CSS px)와 넘침 메뉴 안 묶음 수 */
const toolbarState = (page: Page) =>
  page.evaluate(() => {
    const bar = document.getElementById('bar') as HTMLElement;
    const part = bar.querySelector('[data-erd-part="toolbar"]') as HTMLElement;
    const overflow = part.querySelector('[data-erd-overflow]') as HTMLElement;
    const box = (el: Element) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, height: r.height };
    };
    return {
      bar: box(bar),
      toolbar: box(part),
      overflowUnits: overflow.children.length,
      buttonHeight: Math.max(
        ...[...part.querySelectorAll(':scope > button:not([hidden])')].map(
          (b) => b.getBoundingClientRect().height,
        ),
      ),
    };
  });

const setBarWidth = async (page: Page, width: number): Promise<void> => {
  await page.evaluate((w) => {
    (document.getElementById('bar') as HTMLElement).style.width = `${w}px`;
  }, width);
  await frames(page, 2);
};

test('AC-UIH-008 [F-35] 넘침: 컨테이너 폭을 1200 → 300으로 줄이면 한 줄과 "더 보기", 다시 1200이면 모든 묶음이 툴바에 있다', async ({
  harness: page,
}) => {
  await mountOuter(page);
  // 시작(1200): 넘침 없음
  await expect(more(page)).toBeHidden();
  const wide = await toolbarState(page);
  expect(wide.overflowUnits).toBe(0);

  // (2) 300으로 줄이고 두 프레임
  await setBarWidth(page, 300);
  const narrow = await toolbarState(page);
  await expect(more(page)).toBeVisible();
  expect(narrow.overflowUnits).toBeGreaterThan(0);
  // 한 줄: 툴바 높이가 넓을 때와 같고 버튼 한 줄 높이를 넘지 않는다
  expect(narrow.toolbar.height).toBe(wide.toolbar.height);
  expect(narrow.toolbar.height).toBeLessThan(narrow.buttonHeight * 2);
  // 툴바 오른쪽 끝이 컨테이너 안
  expect(narrow.toolbar.right).toBeLessThanOrEqual(narrow.bar.right + 0.5);

  // (3) 다시 1200
  await setBarWidth(page, 1200);
  await expect(more(page)).toBeHidden();
  expect((await toolbarState(page)).overflowUnits).toBe(0);
});

test('AC-UIH-008 (5) [F-35] 방향키: 바깥 툴바의 현재 컨트롤에서 →를 누르면 다음 컨트롤이 tabindex 0과 초점을 받고 앞 컨트롤은 -1이 된다', async ({
  harness: page,
}) => {
  await mountOuter(page);
  const current = toolbar(page).locator('[tabindex="0"]');
  await expect(current).toHaveCount(1);
  const firstLabel = await current.getAttribute('aria-label');
  await current.focus();
  await page.keyboard.press('ArrowRight');
  const after = await page.evaluate(() => {
    const a = document.activeElement as HTMLElement;
    const items = [
      ...document.querySelectorAll<HTMLElement>(
        '#bar [data-erd-part="toolbar"] button, #bar [data-erd-part="toolbar"] select',
      ),
    ];
    return {
      inBar: a.closest('#bar') !== null,
      label: a.getAttribute('aria-label'),
      tabindex: a.getAttribute('tabindex'),
      zeroCount: items.filter((e) => e.getAttribute('tabindex') === '0').length,
    };
  });
  expect(after.inBar).toBe(true);
  expect(after.label).not.toBe(firstLabel);
  expect(after.tabindex).toBe('0');
  expect(after.zeroCount).toBe(1);
  await expect(toolbar(page).locator(`[aria-label="${firstLabel}"]`)).toHaveAttribute(
    'tabindex',
    '-1',
  );
});

test('AC-UIH-009 [F-35] 메뉴 위치: 가져오기·내보내기 버튼을 누르면 메뉴 자리가 툴바 자리 안이고 메뉴가 버튼 아래(가로 ±1, 세로 +4±1)에 가리지 않고 열리며 Escape로 버튼에 돌아온다', async ({
  harness: page,
}) => {
  await mountOuter(page);
  const button = toolbar(page).locator(`button[aria-label="${L.filePanel}"]`);
  await expect(button).toBeVisible();
  await button.click();
  const menu = page.locator('[data-erd-part="importExportMenu"]');
  await expect(menu).toBeVisible();
  const geometry = await page.evaluate((label) => {
    const slot = document.querySelector('[data-erd-slot="importExportMenu"]') as HTMLElement;
    const b = (
      document.querySelector(`#bar button[aria-label="${label}"]`) as HTMLElement
    ).getBoundingClientRect();
    const m = (
      document.querySelector('[data-erd-part="importExportMenu"]') as HTMLElement
    ).getBoundingClientRect();
    const first = document.querySelector(
      '[data-erd-part="importExportMenu"] button',
    ) as HTMLElement;
    const f = first.getBoundingClientRect();
    const hit = document.elementFromPoint(f.left + f.width / 2, f.top + f.height / 2);
    return {
      parentSlot: slot.parentElement?.getAttribute('data-erd-slot') ?? null,
      dx: m.left - b.left,
      dy: m.top - b.bottom,
      hitIsFirst: hit === first || first.contains(hit),
      hit: hit
        ? `${hit.tagName} ${hit.closest('[data-erd-slot]')?.getAttribute('data-erd-slot') ?? ''} ${hit.getAttribute('aria-label') ?? ''}`
        : 'none',
    };
  }, L.filePanel);
  expect(geometry.parentSlot).toBe('toolbar');
  expect(Math.abs(geometry.dx)).toBeLessThanOrEqual(1);
  expect(Math.abs(geometry.dy - 4)).toBeLessThanOrEqual(1);
  expect(geometry.hitIsFirst, `elementFromPoint hit ${geometry.hit}`).toBe(true);
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(button).toBeFocused();
});

test('AC-UIH-010 (1) [F-35] F6 구역 순서: 바깥 툴바에서도 캔버스 → 속성 패널 → 툴바 → 캔버스, Shift+F6은 반대이고 선택은 늘 [member]', async ({
  harness: page,
}) => {
  await mountOuter(page);
  // 툴바 자리는 에디터 루트 밖(#bar 안)이다: 툴바에서 누른 키는 루트로 올라가지 않는다
  await expect(page.locator('#bar > [data-erd-slot="toolbar"]')).toHaveCount(1);
  // 테이블 T1(member)을 포인터로 고른다
  const point = await page.evaluate(() => window.erdUi.namePoint('member'));
  if (!point) throw new Error('no name point for member');
  await page.mouse.click(point.x, point.y);
  await frames(page);
  await page.evaluate(() => window.erdUi.host().focus());
  const read = () =>
    page.evaluate(() => {
      const a = document.activeElement;
      const inSlot = (...names: string[]) =>
        names.some((n) => document.querySelector(`[data-erd-slot="${n}"]`)?.contains(a));
      const region = !a
        ? 'none'
        : window.erdUi.host().contains(a)
          ? 'canvas'
          : inSlot('inspector', 'zoomButtons')
            ? 'inspector'
            : inSlot('editTools')
              ? 'editTools'
              : inSlot('toolbar', 'importExportMenu')
                ? 'toolbar'
                : 'other';
      return { region, selection: window.erdUi.editor().getSelection() };
    });
  const start = await read();
  expect(start).toEqual({ region: 'canvas', selection: ['member'] });
  // SPEC-CANVAS-001 §13.2: 아래 편집 도구 막대 구역이 속성 패널(보기 카드) 구역 다음, 툴바 구역 앞에 든다
  const seen: string[] = [];
  for (const key of ['F6', 'F6', 'F6', 'F6', 'Shift+F6', 'Shift+F6', 'Shift+F6', 'Shift+F6']) {
    await page.keyboard.press(key);
    await frames(page);
    const s = await read();
    expect(s.selection, `${key} keeps selection`).toEqual(['member']);
    seen.push(s.region);
  }
  expect(seen).toEqual([
    'inspector',
    'editTools',
    'toolbar',
    'canvas',
    'toolbar',
    'editTools',
    'inspector',
    'canvas',
  ]);
});
