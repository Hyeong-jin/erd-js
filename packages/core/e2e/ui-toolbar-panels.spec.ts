// SPEC-UI-003 M4 — 툴바 C2 패널과 넘침의 브라우저 확인 (AC-TED-019·020, REQ-TED-019·020, design.md §8.2·§8.3).
// 에디터는 support/ui-harness.ts의 mountLayout이 실제 WebGL2 엔진으로 만든다(루트 1280×800, 툴바 자리 폭 948). 툴바 자리 폭은
// SPEC-UI-002 변수 --erd-ui-toolbar-right로 바꾼다(자리 폭 = 1280 − 8 − 오른쪽 거리). 조작은 포인터·키보드로 하고 하네스로는 읽기만 한다.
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
const toolbar = (page: Page) => page.locator('[data-erd-part="toolbar"]');
const tool = (page: Page, label: string) => toolbar(page).locator(`[aria-label="${label}"]`);
const panel = (page: Page, kind: 'view') =>
  toolbar(page).locator(`[data-erd-toolbar-panel="${kind}"]`);
const names = (page: Page) => page.evaluate(() => window.erdUi.editor().getView().names);
const focusedLabel = (page: Page) =>
  page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? null);

/** 툴바 자리 폭(CSS px)을 바꾸고 두 프레임 기다린다 */
async function setToolbarWidth(page: Page, width: number): Promise<void> {
  await page.evaluate((w) => {
    window.erdUi.root().style.setProperty('--erd-ui-toolbar-right', `${1280 - 8 - w}px`);
  }, width);
  await frames(page, 2);
}

/** 넘침 상태: 메뉴로 간 묶음(메뉴 안 순서), 툴바 위 묶음, 패널 단추 글자 보임, 툴바 높이, 자리 안에 다 들어감, 내용 폭 */
const overflowState = (page: Page) =>
  page.evaluate(() => {
    const slot = document.querySelector('[data-erd-slot="toolbar"]') as HTMLElement;
    const part = slot.querySelector('[data-erd-part="toolbar"]') as HTMLElement;
    const overflow = part.querySelector('[data-erd-overflow]') as HTMLElement;
    const s = slot.getBoundingClientRect();
    const inside = (e: Element) => {
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.left >= s.left - 0.5 && r.right <= s.right + 0.5;
    };
    // 다이어그램 패널이 비어 숨은 단추는 뺀다(2026-12-22)
    const panelButtons = [
      ...part.querySelectorAll<HTMLElement>(':scope > [data-erd-panel-button]'),
    ].filter((b) => !b.hidden);
    // 툴바 위에 남은 묶음(SPEC-CANVAS-001 M4: 만들기 묶음은 아래 편집 도구 막대로 옮겨 첫 묶음이 아니다. 메뉴로 간 묶음은 숨는다)
    const groups = [...part.querySelectorAll<HTMLElement>(':scope > [role="group"]')].filter(
      (g) => !g.hidden,
    );
    const more = part.querySelector(':scope > button[aria-haspopup="true"]') as HTMLElement;
    return {
      inMenu: [...overflow.children].map((c) => c.getAttribute('aria-label')),
      onBar: [...part.querySelectorAll(':scope > [role="group"]')]
        .filter((g) => !(g as HTMLElement).hidden)
        .map((g) => g.getAttribute('aria-label')),
      labels: panelButtons.map(
        (b) => (b.querySelector('[data-erd-text]') as HTMLElement).getClientRects().length > 0,
      ),
      names: panelButtons.map((b) => b.getAttribute('aria-label')),
      height: part.getBoundingClientRect().height,
      fits: [...groups, ...panelButtons].every(inside),
      more: !more.hidden,
      need: part.scrollWidth + part.offsetWidth - part.clientWidth,
    };
  });

test('AC-TED-019 [F-43] 보기 패널: 누르면 열리고 첫 라디오에 초점, 라디오 방향키는 즉시 고르며 Tab은 보이는 칸 묶음으로, Escape는 닫고 단추로', async ({
  harness: page,
}) => {
  await mountLayout(page, { width: 1280, height: 800 });
  const view = tool(page, L.viewPanel);
  await view.click();
  await expect(panel(page, 'view')).toBeVisible();
  await expect(view).toHaveAttribute('aria-expanded', 'true');
  expect(await focusedLabel(page)).toBe(L.namesLogical);
  const seen: string[] = [];
  for (const key of ['ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowLeft']) {
    await page.keyboard.press(key);
    await frames(page);
    seen.push(await names(page));
    expect(
      await page.evaluate(() =>
        (document.activeElement as HTMLElement).getAttribute('aria-checked'),
      ),
    ).toBe('true');
  }
  expect(seen).toEqual(['physical', 'both', 'logical', 'both']);
  await page.keyboard.press('Tab');
  expect(await focusedLabel(page)).toBe(L.fieldType);
  await page.keyboard.press('Escape');
  await expect(panel(page, 'view')).toBeHidden();
  await expect(view).toBeFocused();
  await expect(view).toHaveAttribute('aria-expanded', 'false');
  expect(await toolbar(page).locator('[data-erd-toolbar-panel] [tabindex="0"]').count()).toBe(0);
  await view.click();
  expect(await focusedLabel(page)).toBe(L.namesBoth);
  // 초점이 패널 밖으로 나가면 닫힌다(마지막 컨트롤에서 Tab)
  await tool(page, L.darkTheme).focus();
  await page.keyboard.press('Tab');
  await expect(panel(page, 'view')).toBeHidden();
});

test('AC-TED-019 [F-43] 대상 DB와 파일 메뉴: 팝업은 한 번에 하나만 열리고, 이름표 "대상 DB"가 선택 상자와 연결된다', async ({
  harness: page,
}) => {
  await mountLayout(page, { width: 1280, height: 800 });
  const file = tool(page, L.filePanel);
  // 다이어그램 패널이 빈 동안 단추는 숨고, 대상 DB는 툴바 위에 바로 있다(2026-12-22 사용자 결정)
  await expect(tool(page, L.diagramPanel)).toBeHidden();
  const target = toolbar(page).locator(`:scope > label select[aria-label="${L.targetDb}"]`);
  await expect(target).toBeVisible();
  expect(
    await target.evaluate((e) => (e as HTMLSelectElement).labels?.[0]?.textContent ?? ''),
  ).toContain(L.targetDb);
  await file.click();
  const menu = page.locator('[data-erd-part="importExportMenu"]');
  await expect(menu).toBeVisible();
  await expect(file).toHaveAttribute('aria-expanded', 'true');
  await tool(page, L.viewPanel).click();
  await expect(menu).toBeHidden();
  await expect(file).toHaveAttribute('aria-expanded', 'false');
  await expect(panel(page, 'view')).toBeVisible();
  await file.click();
  await expect(panel(page, 'view')).toBeHidden();
  await expect(menu).toBeVisible();
});

test('AC-TED-019 [F-43] 바깥 툴바: toolbarContainer 툴바의 보기 패널은 컨테이너 안 툴바 아래에 가리지 않고 열리고, Escape·캔버스 누름으로 닫힌다', async ({
  harness: page,
}) => {
  await mountLayout(page, {
    width: 1200,
    height: 700,
    toolbarContainer: { place: 'before', width: 1200, height: 48 },
  });
  const view = page.locator(`#bar [data-erd-part="toolbar"] [aria-label="${L.viewPanel}"]`);
  await view.click();
  const box = page.locator('#bar [data-erd-toolbar-panel="view"]');
  await expect(box).toBeVisible();
  const geometry = await page.evaluate((label) => {
    const container = document.getElementById('bar') as HTMLElement;
    const part = container.querySelector('[data-erd-part="toolbar"]') as HTMLElement;
    const slot = part.closest('[data-erd-slot]') as HTMLElement;
    const p = part.querySelector('[data-erd-toolbar-panel="view"]') as HTMLElement;
    const b = part.querySelector(`[aria-label="${label}"]`) as HTMLElement;
    const first = p.querySelector('[tabindex="0"]') as HTMLElement;
    const f = first.getBoundingClientRect();
    const hit = document.elementFromPoint(f.left + f.width / 2, f.top + f.height / 2);
    const pr = p.getBoundingClientRect();
    return {
      inContainer: container.contains(p),
      top: pr.top - part.getBoundingClientRect().bottom,
      left: pr.left - b.getBoundingClientRect().left,
      right: pr.right - slot.getBoundingClientRect().right,
      fitsLeft: b.getBoundingClientRect().left + pr.width <= slot.getBoundingClientRect().right,
      hitIsFirst: hit === first || first.contains(hit),
      hit: hit ? `${hit.tagName} ${hit.getAttribute('aria-label') ?? ''}` : 'none',
    };
  }, L.viewPanel);
  expect(geometry.inContainer).toBe(true);
  expect(Math.abs(geometry.top)).toBeLessThanOrEqual(1);
  if (geometry.fitsLeft) expect(Math.abs(geometry.left)).toBeLessThanOrEqual(1);
  else expect(Math.abs(geometry.right)).toBeLessThanOrEqual(1);
  expect(geometry.hitIsFirst, `elementFromPoint hit ${geometry.hit}`).toBe(true);
  await page.keyboard.press('Escape');
  await expect(box).toBeHidden();
  await expect(view).toHaveAttribute('aria-expanded', 'false');
  await expect(view).toBeFocused();
  await view.click();
  await expect(box).toBeVisible();
  const center = await page.evaluate(() => {
    const r = window.erdUi.host().getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await page.mouse.click(center.x, center.y);
  await expect(box).toBeHidden();
});

// SPEC-CANVAS-001 M4(design.md §12.1): 만들기 묶음이 아래 편집 도구 막대로 옮겨 묶음 넷. 넷이 다 메뉴로 가고 글자를 보이는 상태가
// 만들기 묶음 폭(약 85)만큼 좁아져(SPEC-UI-003 progress.md R19 실측 351 − 85 ≈ 266) 260은 경계에 가깝다. 그래서 (2)는 220에서 본다
test('AC-TED-020 넘침: 760은 모두 툴바 위, 220은 더 보기·패널 단추(글자 숨김), 760→240 훑기의 순서 불변식, 열린 패널은 판정에서 빠진다', async ({
  harness: page,
}) => {
  await mountLayout(page, { width: 1280, height: 800 });
  const all = [L.groupHistory, L.groupClipboard, L.groupArrange, L.groupFind];
  const panels = [L.viewPanel, L.filePanel];
  // (1) 760
  await setToolbarWidth(page, 760);
  let s = await overflowState(page);
  expect([s.onBar, s.inMenu, s.labels, s.more]).toEqual([all, [], [true, true], false]);
  // 열린 패널은 넘침 판정에서 뺀다(design.md §8.3 R4-10): 보기 패널을 열어도 묶음이 메뉴로 가지 않는다
  await tool(page, L.viewPanel).click();
  await expect(panel(page, 'view')).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('resize')));
  await frames(page, 2);
  s = await overflowState(page);
  expect([s.onBar, s.more]).toEqual([all, false]);
  await page.keyboard.press('Escape');
  // (2) 220: 묶음 넷이 다 메뉴, 패널 단추 글자 숨김
  await setToolbarWidth(page, 220);
  s = await overflowState(page);
  expect([s.onBar, s.labels, s.names, s.more]).toEqual([[], [false, false], panels, true]);
  // (3) 760 → 240, 20씩: 한 줄, 패널 단추는 자리 안, 메뉴의 묶음은 찾기 → 배치 → 클립보드 → 되돌리기의 앞부분,
  // 글자는 네 묶음이 다 간 뒤에만 숨고, 줄어들수록 메뉴로 간 묶음 수가 줄지 않는다
  const order = [L.groupFind, L.groupArrange, L.groupClipboard, L.groupHistory];
  const need = new Map<string, number>();
  let last = 0;
  for (let w = 760; w >= 240; w -= 20) {
    await setToolbarWidth(page, w);
    s = await overflowState(page);
    expect(s.height, `width ${w}`).toBeLessThanOrEqual(40);
    expect(s.fits, `width ${w}`).toBe(true);
    const gone = order.slice(0, s.inMenu.length);
    expect([...s.inMenu].sort(), `width ${w}`).toEqual([...gone].sort());
    if (s.labels.includes(false)) expect(s.inMenu.length, `width ${w}`).toBe(4);
    expect(s.inMenu.length, `width ${w}`).toBeGreaterThanOrEqual(last);
    last = s.inMenu.length;
    const state = s.labels.includes(false) ? 'labels hidden' : `${s.inMenu.length} in menu`;
    if (!need.has(state)) need.set(state, s.need);
  }
  // 상태마다 처음 본 내용 폭(그 상태를 담는 데 드는 툴바 자리 폭, progress.md §E.2 R19 기록용 — 판정 아님)
  console.log(`[M4-boundary] ${JSON.stringify([...need])}`);
  // (4) 다시 760
  await setToolbarWidth(page, 760);
  s = await overflowState(page);
  expect([s.onBar, s.inMenu, s.labels, s.more]).toEqual([all, [], [true, true], false]);
});

// SPEC-UI-003 M5 AC-TED-019 (15)(개정 W4, design.md §16.5): 호스트 가져오기·내보내기 부품이면 "파일" 단추가 메뉴 자리 자신을 팝업으로 연다.
// 에디터는 support/ui-m3-harness.ts(window.erdUiParts)의 hostMenu 구성(메뉴 자리에 div[data-host-part]와 단추 둘, 기본 툴바 폭, 넘침 없음)
test('AC-TED-019 (15) 호스트 부품 파일 패널: 자리 위 끝 = "파일" 단추 아래 끝 + 4, 왼쪽 끝 = 단추 왼쪽 끝, 안 단추의 계산 색 = --erd-bg·--erd-text', async ({
  harness: page,
}) => {
  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate(
      (t) => window.erdUiParts.mount({ schema: 's0', hostMenu: true, theme: t }),
      theme,
    );
    await frames(page, 3);
    const file = page.locator(`[data-erd-part="toolbar"] [aria-label="${L.filePanel}"]`);
    const slot = page.locator('[data-erd-slot="importExportMenu"]');
    await expect(slot).toBeHidden();
    await file.click();
    await expect(slot).toBeVisible();
    await expect(slot).toHaveAttribute('role', 'dialog');
    await expect(slot).toHaveAccessibleName(L.importExport);
    const b = await file.boundingBox();
    const s = await slot.boundingBox();
    if (!b || !s) throw new Error('no box');
    expect(Math.abs(s.y - (b.y + b.height + 4)), `${theme}: top`).toBeLessThanOrEqual(1);
    expect(Math.abs(s.x - b.x), `${theme}: left`).toBeLessThanOrEqual(1);
    await expect(page.locator('[data-host-part] button').first()).toBeFocused();
    const colors = await page
      .locator('[data-host-part] button')
      .first()
      .evaluate((e) => [getComputedStyle(e).backgroundColor, getComputedStyle(e).color]);
    expect(colors, `${theme}: colors`).toEqual(
      theme === 'dark'
        ? ['rgb(26, 32, 39)', 'rgb(213, 221, 229)']
        : ['rgb(255, 255, 255)', 'rgb(59, 72, 86)'],
    );
    await page.keyboard.press('Escape');
    await expect(slot).toBeHidden();
    await expect(file).toBeFocused();
  }
});
