// SPEC-AREA-001 M4 — 아래 탭 띠·탭 안 테이블 목록 브라우저 시험(AC-AREA-014~018, 021; design.md §4·§6·§7.1).
// 자리 시험(AC-AREA-014·021)은 support/ui-harness.ts(window.erdUi.mountLayout)가 루트 크기를 정해 실제 WebGL2 엔진으로 만든다.
// 탭 동작 시험은 support/ui-m3-harness.ts(window.erdUiParts)가 A0(test/support/area-schema.ts)을 불러 만든다(루트 1000×700).
// 실행 취소 단계는 change 알림 중 cause 'command'의 수(commandSteps)로만 잰다. design.md §6.2 키 표의 모든 줄을 이 파일이 확인한다.
import type { Locator, Page } from '@playwright/test';
import type { Schema, SubjectArea } from '../src/model/types.js';
import { LABELS as L } from '../src/ui/labels.js';
import { a0 } from '../test/support/area-schema.js';
import { expect, test } from './support/fixtures.js';
import type { UiLayoutMountConfig } from './support/harness-types.js';

type MountOptions = Parameters<Window['erdUiParts']['mount']>[0];
type Rect = { x: number; y: number; width: number; height: number };

const frames = (page: Page, n = 3) =>
  page.evaluate(async (count) => {
    for (let k = 0; k < count; k++) await new Promise((r) => requestAnimationFrame(() => r(null)));
  }, n);

// ── 탭 동작 하네스(window.erdUiParts) ──────────────────────────────────────────────────────────
const mount = async (page: Page, options: MountOptions = {}) => {
  await page.evaluate((o) => window.erdUiParts.mount(o), {
    schema: 'a0',
    center: [400, 200],
    ...options,
  } as MountOptions);
  await frames(page);
};
const model = (page: Page): Promise<Schema> => page.evaluate(() => window.erdUiParts.model());
const steps = (page: Page): Promise<number> =>
  page.evaluate(() => window.erdUiParts.commandSteps());
const areaOf = async (page: Page, id: string): Promise<SubjectArea | undefined> =>
  (await model(page)).subjectAreas.find((a) => a.id === id);
const activeArea = (page: Page) =>
  page.evaluate(() => window.erdUiParts.editor().getView().subjectAreaId);
const viewport = (page: Page) => page.evaluate(() => window.erdUiParts.editor().getViewport());

const strip = (page: Page): Locator => page.locator('[data-erd-area-strip]');
const tabs = (page: Page): Locator => strip(page).locator('[role="tab"]');
const tab = (page: Page, name: string): Locator =>
  strip(page).getByRole('tab', { name, exact: true });
const tabNames = (page: Page): Promise<string[]> => tabs(page).allTextContents();
const addButton = (page: Page): Locator => strip(page).locator('[data-erd-area-add]');
const renameBox = (page: Page): Locator =>
  strip(page).getByRole('textbox', { name: L.areaRename, exact: true });
const tabMenu = (page: Page): Locator => page.locator('[data-erd-area-menu]');
const list = (page: Page): Locator => page.locator('[data-erd-area-list]');
const focused = (page: Page) =>
  page.evaluate(() => {
    const a = document.activeElement as HTMLElement | null;
    return a ? { role: a.getAttribute('role'), text: a.textContent, tag: a.tagName } : null;
  });
/** 탭에 초점을 두고 키 하나를 누른다 */
async function keyOn(page: Page, name: string, key: string): Promise<void> {
  await tab(page, name).focus();
  await page.keyboard.press(key);
  await frames(page);
}
/** 탭 메뉴를 오른쪽 누름으로 열고 항목을 누른다 */
async function menuItem(page: Page, tabName: string, item: string): Promise<void> {
  await tab(page, tabName).click({ button: 'right' });
  await frames(page);
  await tabMenu(page).getByRole('menuitem', { name: item, exact: true }).click();
  await frames(page);
}
/** 탭 from을 끌어 탭 to의 왼쪽 끝(앞)에 놓는다 */
async function dragBefore(page: Page, from: string, to: string): Promise<void> {
  const a = (await tab(page, from).boundingBox()) as Rect;
  const b = (await tab(page, to).boundingBox()) as Rect;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + 3, b.y + b.height / 2, { steps: 6 });
  await page.mouse.up();
  await frames(page);
}
/** 테이블 머리(헤더 높이 28 안) 가운데를 누른다 */
async function clickTable(page: Page, id: string, shift = false): Promise<void> {
  const r = await page.evaluate((x) => window.erdUiParts.tableRect(x), id);
  if (!r) throw new Error(`no table ${id}`);
  if (shift) await page.keyboard.down('Shift');
  await page.mouse.click((r.left + r.right) / 2, r.top + 10);
  if (shift) await page.keyboard.up('Shift');
  await frames(page);
}

// ── 자리 하네스(window.erdUi.mountLayout) ─────────────────────────────────────────────────────
async function mountLayout(page: Page, config: UiLayoutMountConfig): Promise<void> {
  await page.evaluate((c) => window.erdUi.mountLayout(c), config);
  await frames(page);
}
/** 루트 기준 정수 사각형: 띠, 보기 카드, 줄(zoomButtons 자리), 좁은 속성 패널 자리, 보기 여백 */
const layout = (page: Page) =>
  page.evaluate(() => {
    const root = window.erdUi.root();
    const o = root.getBoundingClientRect();
    const box = (s: string) => {
      const e = root.querySelector(s);
      if (!e || !(e as HTMLElement).checkVisibility()) return null;
      const r = e.getBoundingClientRect();
      return {
        x: Math.round(r.left - o.left),
        y: Math.round(r.top - o.top),
        width: Math.round(r.width),
        height: Math.round(r.height),
      };
    };
    return {
      strip: box('[data-erd-area-strip]'),
      card: box('[data-erd-view-card]'),
      bar: box('[data-erd-part="editTools"]'),
      row: box('[data-erd-slot="zoomButtons"]'),
      inspector: box('[data-erd-slot="inspector"]'),
      insets: window.erdUi.editor().getViewInsets(),
    };
  });
async function setHide(page: Page, value: string | null): Promise<void> {
  await page.evaluate((v) => {
    const wrap = document.getElementById('wrap') as HTMLElement;
    if (v === null) wrap.removeAttribute('data-erd-ui-hide');
    else wrap.setAttribute('data-erd-ui-hide', v);
  }, value);
  await frames(page);
}
const overlap = (a: Rect, b: Rect): number =>
  Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));

test('AC-AREA-014 띠 자리', async ({ harness: page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // (1) 기본 1280×800: 띠 (0,768,1280,32), 카드 (1072,572,200,188), 줄 아래 끝 760
  // SPEC-CANVAS-001 §13.2: 편집 도구 막대 아래 끝 = 띠 위 끝 − 8 = 760. 막대는 가운데라 카드와 가로로 안 겹쳐 카드는 그대로(DC16)
  await mountLayout(page, { width: 1280, height: 800 });
  let r = await layout(page);
  expect(r.strip).toEqual({ x: 0, y: 768, width: 1280, height: 32 });
  expect(r.card).toEqual({ x: 1072, y: 572, width: 200, height: 188 });
  expect((r.row as Rect).y + (r.row as Rect).height).toBe(760);
  let bar = r.bar as Rect;
  expect(bar.y + bar.height).toBe(760);
  expect(overlap(bar, r.card as Rect)).toBe(0);
  // 아래 여백: K26(카드를 피하는 맞춤)이 아래 쪽을 골라 800 − 카드 위 끝 = 228, 오른쪽 여백 0
  expect(r.insets).toMatchObject({ bottom: 800 - 572, right: 0 });
  // DC15만 보려면 카드 부품을 숨긴다: 아래 여백 = 캔버스 아래 끝 − 막대 위 끝(띠보다 막대가 위)
  await setHide(page, 'minimap zoomButtons');
  r = await layout(page);
  expect(r.insets).toMatchObject({ bottom: 800 - bar.y, right: 0 });
  await setHide(page, null);
  r = await layout(page);
  // (5) fitAll 뒤 내용 범위 아래 끝 ≤ 800 − 아래 여백 − 24(화면 y, 루트 = 창 왼쪽 위)
  const lower = await page.evaluate(() => {
    const editor = window.erdUi.editor();
    editor.fitAll();
    const b = editor.getContentBounds();
    const v = editor.getViewport();
    return b ? (b.y + b.height - v.y) * v.zoom : null;
  });
  expect(lower).not.toBeNull();
  expect(lower as number).toBeLessThanOrEqual(800 - r.insets.bottom - 24 + 0.5);
  // (6) 같은 마운트에서 툴바 숨김으로 바꾸면 띠 없음. 막대는 캔버스 아래 끝 − 8에 붙는다(§13.2)
  await setHide(page, 'toolbar');
  r = await layout(page);
  expect(r.strip).toBeNull();
  bar = r.bar as Rect;
  expect(bar.y + bar.height).toBe(792);
  // (2) 툴바 숨김: 카드 (1072,604,200,188). 아래 여백은 K26 카드 값 800 − 604 = 196
  expect(r.card).toEqual({ x: 1072, y: 604, width: 200, height: 188 });
  expect(r.insets).toMatchObject({ bottom: 800 - 604, right: 0 });
  // 카드 부품까지 숨기면 막대만 남아 DC15 값 800 − 막대 위 끝(0이 아님)
  await setHide(page, 'toolbar minimap zoomButtons');
  r = await layout(page);
  expect(r.insets).toMatchObject({ bottom: 800 - bar.y, right: 0 });
  // (3) 바깥 툴바(루트 앞 컨테이너): 띠는 루트 아래 (0,768,1280,32), 막대 아래 끝 760, 아래 여백은 K26 카드 값
  await mountLayout(page, {
    width: 1280,
    height: 800,
    toolbarContainer: { place: 'before', width: 1280, height: 48 },
  });
  r = await layout(page);
  expect(r.strip).toEqual({ x: 0, y: 768, width: 1280, height: 32 });
  bar = r.bar as Rect;
  expect(bar.y + bar.height).toBe(760);
  expect(r.insets).toMatchObject({ bottom: 800 - (r.card as Rect).y, right: 0 });
  // (7) 손잡이 막대를 화면 y 790으로 끌어 놓으면 카드 아래 끝 ≤ 760, 띠와 겹침 0
  await mountLayout(page, { width: 1280, height: 800 });
  const grip = (await page.locator('[data-erd-view-grip]').boundingBox()) as Rect;
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(grip.x + grip.width / 2, 790, { steps: 6 });
  await page.mouse.up();
  await frames(page);
  r = await layout(page);
  let card = r.card as Rect;
  expect(card.y + card.height).toBeLessThanOrEqual(760);
  expect(overlap(card, r.strip as Rect)).toBe(0);
  // (7) 새 마운트에서 손잡이 막대에 초점, ↓ 한 번
  await mountLayout(page, { width: 1280, height: 800 });
  await page.locator('[data-erd-view-grip]').focus();
  await page.keyboard.press('ArrowDown');
  await frames(page);
  r = await layout(page);
  card = r.card as Rect;
  expect(card.y + card.height).toBeLessThanOrEqual(760);
  expect(overlap(card, r.strip as Rect)).toBe(0);
  // (4) 375×667: 좁은 속성 패널 위 끝 54, 아래 끝 525
  await mountLayout(page, { width: 375, height: 667 });
  r = await layout(page);
  const insp = r.inspector as Rect;
  expect(insp.y).toBe(54);
  // 막대 위로 올라간 보기 카드(위 끝 533)에서 8 띄운다
  expect(insp.y + insp.height).toBe(525);
  expect(overlap(insp, r.card as Rect)).toBe(0);
  expect(r.strip).toEqual({ x: 0, y: 635, width: 375, height: 32 });
});

test('AC-AREA-015 [F-25] 띠로 탭 바꾸기', async ({ harness: page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mount(page, { schema: 'a0a1' });
  expect(await tabNames(page)).toEqual([L.areaAll, '주문', '회원']);
  await expect(addButton(page)).toHaveAccessibleName(L.areaAdd);
  await expect(strip(page).getByRole('tablist')).toHaveAttribute('aria-label', L.areaTabs);
  await expect(strip(page).getByRole('tablist')).toHaveAttribute('aria-orientation', 'horizontal');
  // §6.2 띠 Tab 줄: "+"에서 Shift+Tab → 활성 탭, Tab → "+"(탭 목록은 탭 순서 칸 하나)
  await addButton(page).focus();
  await page.keyboard.press('Shift+Tab');
  // (1) 초점 = 활성 탭 "주문", 이 탭만 tabindex 0
  expect(await focused(page)).toEqual({ role: 'tab', text: '주문', tag: 'DIV' });
  await expect(tab(page, '주문')).toHaveAttribute('aria-selected', 'true');
  await expect(tab(page, '주문')).toHaveAttribute(
    'aria-keyshortcuts',
    'F2 Delete Alt+Shift+ArrowLeft Alt+Shift+ArrowRight',
  );
  const controls = await tab(page, '주문').getAttribute('aria-controls');
  expect(controls).toBe(await page.evaluate(() => window.erdUiParts.host().id));
  expect(await strip(page).locator('[role="tab"][tabindex="0"]').allTextContents()).toEqual([
    '주문',
  ]);
  await page.keyboard.press('Tab');
  expect((await focused(page))?.text).toBe(await addButton(page).textContent());
  await page.keyboard.press('Shift+Tab');
  const first = await viewport(page);
  // (2) → 한 번: 초점 "회원", 활성은 a1 그대로
  await page.keyboard.press('ArrowRight');
  await frames(page);
  expect((await focused(page))?.text).toBe('회원');
  expect(await activeArea(page)).toBe('a1');
  // → 끝에서 돌지 않음
  await page.keyboard.press('ArrowRight');
  expect((await focused(page))?.text).toBe('회원');
  // (3) Enter: 활성 "회원". "처음 가는 탭이라 화면 = 그 탭 fitAll 화면" 칸은 fitAll을 API로 불러 견주므로
  // SPEC-AREA-001 M6 design.md:392에 따라 꼬리표 없는 아래 시험 "AC-AREA-015 (3) 처음 가는 탭 화면"으로 나눴다
  await page.keyboard.press('Enter');
  await frames(page);
  expect(await activeArea(page)).toBe('a2');
  await expect(tab(page, '회원')).toHaveAttribute('aria-selected', 'true');
  // (4) Home 뒤 Space: 활성 "전체", 탭 없음. ← 처음에서 돌지 않음
  await page.keyboard.press('Home');
  expect((await focused(page))?.text).toBe(L.areaAll);
  await page.keyboard.press('ArrowLeft');
  expect((await focused(page))?.text).toBe(L.areaAll);
  await page.keyboard.press('Space');
  await frames(page);
  expect(await activeArea(page)).toBeNull();
  // End: 마지막 탭으로 초점
  await page.keyboard.press('End');
  expect((await focused(page))?.text).toBe('회원');
  // (5) "전체"에서 member·orders를 고르고 "주문" 탭을 누르면 (1) 화면으로 돌아오고 선택은 orders만
  await clickTable(page, 'member');
  await clickTable(page, 'orders', true);
  expect(
    (await page.evaluate(() => window.erdUiParts.editor().getSelection())).slice().sort(),
  ).toEqual(['member', 'orders']);
  await tab(page, '주문').click();
  await frames(page);
  expect(await activeArea(page)).toBe('a1');
  const back = await viewport(page);
  expect(back.zoom).toBeCloseTo(first.zoom, 6);
  expect(back.x).toBeCloseTo(first.x, 3);
  expect(back.y).toBeCloseTo(first.y, 3);
  expect(await page.evaluate(() => window.erdUiParts.editor().getSelection())).toEqual(['orders']);
});

// SPEC-AREA-001 M6 design.md:392: [F-25] 시험에서 나눈 칸. 결과를 공개 fitAll과 견주므로 꼬리표를 달지 않는다(단정은 그대로)
test('AC-AREA-015 (3) 처음 가는 탭 화면', async ({ harness: page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mount(page, { schema: 'a0a1' });
  await addButton(page).focus();
  await page.keyboard.press('Shift+Tab');
  expect((await focused(page))?.text).toBe('주문');
  await page.keyboard.press('ArrowRight');
  await frames(page);
  // (3) Enter: 활성 "회원", 처음 가는 탭이라 화면 = 그 탭 fitAll 화면
  await page.keyboard.press('Enter');
  await frames(page);
  expect(await activeArea(page)).toBe('a2');
  const fitted = await viewport(page);
  await page.evaluate(() => window.erdUiParts.editor().fitAll());
  const again = await viewport(page);
  expect(fitted.zoom).toBeCloseTo(again.zoom, 6);
  expect(fitted.x).toBeCloseTo(again.x, 3);
  expect(fitted.y).toBeCloseTo(again.y, 3);
});

test('AC-AREA-015 읽기 전용', async ({ harness: page }) => {
  // (6) 읽기 전용 에디터에서 "회원" 탭 누르기: 탭 a2, 'view' 알림 하나, 모델 그대로, 띠 안 [role=toolbar] 0개
  await mount(page, { readOnly: true });
  const before = await model(page);
  await tab(page, '회원').click();
  await frames(page);
  expect(await activeArea(page)).toBe('a2');
  expect(await page.evaluate(() => window.erdUiParts.changes())).toEqual(['view']);
  const after = await model(page);
  expect({ ...after, view: undefined }).toEqual({ ...before, view: undefined });
  expect(await strip(page).locator('[role="toolbar"]').count()).toBe(0);
});

test('AC-AREA-016 만들기와 이름', async ({ harness: page }) => {
  await mount(page);
  // (1) "+": subject_area_1 "주제 영역 1"이 마지막 탭으로 생기고 활성, 목록이 열림, 한 단계
  let k = await steps(page);
  await addButton(page).click();
  await frames(page);
  expect(await tabNames(page)).toEqual([L.areaAll, '주문', '회원', '주제 영역 1']);
  expect((await model(page)).subjectAreas.at(-1)).toEqual({
    id: 'subject_area_1',
    name: '주제 영역 1',
    tableIds: [],
  });
  expect(await activeArea(page)).toBe('subject_area_1');
  await expect(list(page)).toBeVisible();
  expect(await steps(page)).toBe(k + 1);
  // (2) 목록 취소: 빈 캔버스, 띠 그대로
  await list(page).getByRole('button', { name: L.areaClose, exact: true }).click();
  await frames(page);
  await expect(list(page)).toBeHidden();
  expect(await page.evaluate(() => window.erdUiParts.editor().getContentBounds())).toBeNull();
  expect(await tabNames(page)).toEqual([L.areaAll, '주문', '회원', '주제 영역 1']);
  expect(await steps(page)).toBe(k + 1);
  // (3) F2, "결제", Enter: 이름 바뀜, 한 단계
  k = await steps(page);
  await keyOn(page, '주제 영역 1', 'F2');
  await expect(renameBox(page)).toBeFocused();
  await renameBox(page).fill('결제');
  await page.keyboard.press('Enter');
  await frames(page);
  expect((await areaOf(page, 'subject_area_1'))?.name).toBe('결제');
  expect(await steps(page)).toBe(k + 1);
  await expect(tab(page, '결제')).toBeFocused();
  // (4) 두 번 누르기, "주문"(다른 영역 이름), Enter: 그대로
  await tab(page, '결제').dblclick();
  await expect(renameBox(page)).toBeFocused();
  await renameBox(page).fill('주문');
  await page.keyboard.press('Enter');
  await frames(page);
  expect((await areaOf(page, 'subject_area_1'))?.name).toBe('결제');
  expect(await steps(page)).toBe(k + 1);
  // (5) F2, 공백만, Enter: 그대로
  await keyOn(page, '결제', 'F2');
  await renameBox(page).fill('   ');
  await page.keyboard.press('Enter');
  await frames(page);
  expect((await areaOf(page, 'subject_area_1'))?.name).toBe('결제');
  // (6) F2, "임시", Escape: 그대로
  await keyOn(page, '결제', 'F2');
  await renameBox(page).fill('임시');
  await page.keyboard.press('Escape');
  await frames(page);
  expect((await areaOf(page, 'subject_area_1'))?.name).toBe('결제');
  await expect(renameBox(page)).toHaveCount(0);
  expect(await steps(page)).toBe(k + 1);
  // (7) F2, "정산", 캔버스 누름(blur 확정): 이름 바뀜, 한 단계
  await keyOn(page, '결제', 'F2');
  await renameBox(page).fill('정산');
  await page.mouse.click(500, 400);
  await frames(page);
  expect((await areaOf(page, 'subject_area_1'))?.name).toBe('정산');
  expect(await steps(page)).toBe(k + 2);

  // (8) 따로: 읽기 전용. "+" 숨김, 탭 메뉴에 바꾸는 항목 없음, F2·Delete·Alt+Shift+→·끌기 모두 아무것도 안 함
  await mount(page, { readOnly: true });
  const before = await model(page);
  await expect(addButton(page)).toBeHidden();
  await keyOn(page, '주문', 'Shift+F10');
  expect(await tabMenu(page).getByRole('menuitem').count()).toBe(0);
  await tab(page, '주문').click({ button: 'right' });
  await frames(page);
  expect(await tabMenu(page).getByRole('menuitem').count()).toBe(0);
  await keyOn(page, '주문', 'F2');
  await expect(renameBox(page)).toHaveCount(0);
  await keyOn(page, '주문', 'Delete');
  await keyOn(page, '주문', 'Alt+Shift+ArrowRight');
  await dragBefore(page, '회원', '주문');
  expect(await tabNames(page)).toEqual([L.areaAll, '주문', '회원']);
  expect((await model(page)).subjectAreas).toEqual(before.subjectAreas);
  expect(await steps(page)).toBe(0);
});

test('AC-AREA-017 [F-56] 탭 지우기·복제·순서', async ({ harness: page }) => {
  await mount(page);
  const sorted = (a?: SubjectArea) => (a ? [...a.tableIds].sort() : []);
  // (1) "회원" 탭 메뉴 "복제": "회원" 바로 뒤 "회원 2"(a2_2), 활성, 한 단계
  let k = await steps(page);
  await menuItem(page, '회원', L.areaDuplicate);
  expect(await tabNames(page)).toEqual([L.areaAll, '주문', '회원', '회원 2']);
  const copy = await areaOf(page, 'a2_2');
  expect(copy?.name).toBe('회원 2');
  expect(sorted(copy)).toEqual(sorted(await areaOf(page, 'a2')));
  expect(copy?.positions).toEqual((await areaOf(page, 'a2'))?.positions);
  expect(await activeArea(page)).toBe('a2_2');
  expect(await steps(page)).toBe(k + 1);
  // (2) "주문"에 Alt+Shift+→: 한 칸 뒤, 모델 차례 같음, 활성 그대로
  await keyOn(page, '주문', 'Alt+Shift+ArrowRight');
  expect(await tabNames(page)).toEqual([L.areaAll, '회원', '주문', '회원 2']);
  expect((await model(page)).subjectAreas.map((a) => a.id)).toEqual(['a2', 'a1', 'a2_2']);
  expect(await steps(page)).toBe(k + 2);
  expect(await activeArea(page)).toBe('a2_2');
  await expect(tab(page, '주문')).toBeFocused();
  // (3) "회원 2"를 끌어 "회원" 앞에
  await dragBefore(page, '회원 2', '회원');
  expect(await tabNames(page)).toEqual([L.areaAll, '회원 2', '회원', '주문']);
  expect(await steps(page)).toBe(k + 3);
  // (4) "주문"을 끌어 "전체" 앞에: "전체"는 첫째로 남고 "주문"이 영역 첫째
  await dragBefore(page, '주문', L.areaAll);
  expect(await tabNames(page)).toEqual([L.areaAll, '주문', '회원 2', '회원']);
  expect(await steps(page)).toBe(k + 4);
  // Alt+Shift+←: 한 칸 앞("회원 2" → "주문" 앞), 영역 첫째는 "전체" 앞으로 못 감
  await keyOn(page, '회원 2', 'Alt+Shift+ArrowLeft');
  expect(await tabNames(page)).toEqual([L.areaAll, '회원 2', '주문', '회원']);
  await keyOn(page, '회원 2', 'Alt+Shift+ArrowLeft');
  expect(await tabNames(page)).toEqual([L.areaAll, '회원 2', '주문', '회원']);
  expect(await steps(page)).toBe(k + 5);
  // (5) "전체"에 F2·Delete·Alt+Shift+←: 아무것도 바뀌지 않음
  const before = await model(page);
  await keyOn(page, L.areaAll, 'F2');
  await expect(renameBox(page)).toHaveCount(0);
  await keyOn(page, L.areaAll, 'Delete');
  await keyOn(page, L.areaAll, 'Alt+Shift+ArrowLeft');
  expect((await model(page)).subjectAreas).toEqual(before.subjectAreas);
  expect(await steps(page)).toBe(k + 5);
  // (6) "주문"에 Delete: a1 없어지고 테이블은 남음, 한 단계
  await keyOn(page, '주문', 'Delete');
  const s = await model(page);
  expect(s.subjectAreas.map((a) => a.id)).toEqual(['a2_2', 'a2']);
  expect(s.tables.map((t) => t.id)).toContain('orders');
  expect(s.tables.map((t) => t.id)).toContain('order_item');
  expect(await steps(page)).toBe(k + 6);
  expect(await tabNames(page)).toEqual([L.areaAll, '회원 2', '회원']);
  // Shift+F10·메뉴 키: 탭 메뉴(이름 바꾸기·복제·지우기·테이블 넣기·빼기…), Escape는 닫고 탭으로 초점
  for (const key of ['Shift+F10', 'ContextMenu']) {
    await keyOn(page, '회원', key);
    await expect(tabMenu(page).getByRole('menuitem')).toHaveText([
      L.areaMenuRename,
      L.areaDuplicate,
      L.areaTables,
      L.areaDelete,
    ]);
    await expect(tabMenu(page).getByRole('menuitem').first()).toBeFocused();
    await page.keyboard.press('Escape');
    await frames(page);
    await expect(tabMenu(page)).toBeHidden();
    await expect(tab(page, '회원')).toBeFocused();
  }
  // 메뉴 "이름 바꾸기"는 F2와 같은 편집기
  await menuItem(page, '회원', L.areaMenuRename);
  await expect(renameBox(page)).toBeFocused();
  await page.keyboard.press('Escape');
  // 메뉴 "지우기"는 Delete와 같음
  k = await steps(page);
  await menuItem(page, '회원', L.areaDelete);
  expect(await tabNames(page)).toEqual([L.areaAll, '회원 2']);
  expect(await steps(page)).toBe(k + 1);
});

test('AC-AREA-018 [F-57] 테이블 목록', async ({ harness: page }) => {
  await mount(page);
  const rows = () => list(page).locator('input[type="checkbox"][data-table-id]');
  // (1) "회원" 탭 메뉴 "테이블 넣기·빼기…", "ord" 입력 → orders·order_item 둘
  await menuItem(page, '회원', L.areaTables);
  await expect(list(page)).toBeVisible();
  const search = list(page).getByRole('textbox', { name: L.areaSearch, exact: true });
  await expect(search).toBeFocused();
  await search.fill('ord');
  await expect(rows()).toHaveCount(2);
  expect(await rows().evaluateAll((es) => es.map((e) => e.getAttribute('data-table-id')))).toEqual([
    'orders',
    'order_item',
  ]);
  // (2) orders 체크, "관계 테이블도 함께 넣기" 체크, 적용: 셋이 들고 자리 = 바탕 자리, member 키 없음, 한 단계
  const k = await steps(page);
  await list(page).locator('[data-table-id="orders"]').check();
  await list(page).getByRole('checkbox', { name: L.areaWithRelated, exact: true }).check();
  await list(page).getByRole('button', { name: L.areaApply, exact: true }).click();
  await frames(page);
  // 적용해도, 캔버스를 눌러도 닫기 전까지 떠 있다(2026-12-24 사용자 결정)
  await page.mouse.click(700, 300);
  await expect(list(page)).toBeVisible();
  let a2 = (await areaOf(page, 'a2')) as SubjectArea;
  expect([...a2.tableIds].sort()).toEqual(['coupon', 'member', 'order_item', 'orders']);
  expect(a2.positions).toEqual({
    orders: { x: 300, y: 0 },
    order_item: { x: 600, y: 0 },
    coupon: { x: 300, y: 300 },
  });
  expect(await steps(page)).toBe(k + 1);
  // (3) 다시 열어 member 체크 해제, 확인: member 빠짐, 한 단계
  await menuItem(page, '회원', L.areaTables);
  await expect(list(page).locator('[data-table-id="member"]')).toBeChecked();
  await list(page).locator('[data-table-id="member"]').uncheck();
  await list(page).getByRole('button', { name: L.areaApply, exact: true }).click();
  await frames(page);
  a2 = (await areaOf(page, 'a2')) as SubjectArea;
  expect([...a2.tableIds].sort()).toEqual(['coupon', 'order_item', 'orders']);
  expect(await steps(page)).toBe(k + 2);
  // 바꾼 것 없이 적용하면 명령 없음
  await menuItem(page, '회원', L.areaTables);
  await list(page).getByRole('button', { name: L.areaApply, exact: true }).click();
  await frames(page);
  expect(await steps(page)).toBe(k + 2);
});

test('AC-AREA-021 좁은 폭', async ({ harness: page }) => {
  const schema = a0();
  schema.subjectAreas = [1, 2, 3, 4, 5, 6].map((n) => ({
    id: `long${n}`,
    name: `아주 길게 지은 주제 영역 이름 ${n}번째`,
    tableIds: ['member'],
  }));
  await mountLayout(page, { width: 375, height: 667, schemaJson: JSON.stringify(schema) });
  const tablist = page.locator('[data-erd-area-strip] [role="tablist"]');
  const size = await tablist.evaluate((e) => ({ scroll: e.scrollWidth, client: e.clientWidth }));
  expect(size.scroll).toBeGreaterThan(size.client);
  const plus = (await page.locator('[data-erd-area-add]').boundingBox()) as Rect;
  expect(plus.x + plus.width).toBe(375);
  expect(plus.width).toBe(32);
  await page.locator('[data-erd-area-strip] [role="tab"]').first().focus();
  await page.keyboard.press('End');
  await frames(page);
  const shown = await page.evaluate(() => {
    const t = (document.activeElement as HTMLElement).getBoundingClientRect();
    const l = (
      document.querySelector('[data-erd-area-strip] [role="tablist"]') as HTMLElement
    ).getBoundingClientRect();
    return {
      text: (document.activeElement as HTMLElement).textContent,
      inside: t.left >= l.left - 0.5 && t.right <= l.right + 0.5,
    };
  });
  expect(shown).toEqual({ text: '아주 길게 지은 주제 영역 이름 6번째', inside: true });
});
