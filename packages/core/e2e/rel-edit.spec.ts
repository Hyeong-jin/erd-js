// SPEC-REL-001 M3 편집 범위 브라우저 시험 (REQ-REL-015~019, design.md §9.2·§9.4·§9.5·§9.7, AC-REL-015~019).
// 기본 부품을 붙인 에디터(support/ui-m3-harness.ts, window.erdUiParts)에서 캔버스(실제 포인터·키보드)와 내장 메뉴·관계 목록·속성 패널·툴바만으로 조작한다.
// 하네스로는 초기 데이터 넣기(mount)와 결과 읽기(모델·화면 상태·좌표·손잡이 자리·알림 기록)만 한다(scripts/check-e2e-features.mjs).
// 장면은 단위 시험과 같은 test/support/rel-m3.ts(rel015: S0 + c2·p3 + 비식별 p1 → c, rel017: g를 숨긴 필터, rel018: mssql cp → cc).
import type { Page } from '@playwright/test';
import { LABELS as L } from '../src/ui/labels.js';
import { expect, test } from './support/fixtures.js';
import { revealing } from './support/toolbar-overflow.js';

type Pt = { x: number; y: number };
type SceneName = 'rel015' | 'rel017' | 'rel018';

const mount = (page: Page, schema: SceneName, readOnly = false) =>
  page.evaluate((o) => window.erdUiParts.mount(o), {
    schema,
    readOnly,
    center: [450, 150] as [number, number],
  });
const frames = (page: Page, n = 3) =>
  page.evaluate(async (count) => {
    for (let k = 0; k < count; k++) await new Promise((r) => requestAnimationFrame(() => r(null)));
  }, n);
/**
 * SPEC-VIEW-001 M4: 보기 카드(200×188, 위 끝 H−196)가 c2 이름 줄(화면 y 약 514)을 가린다. 접기 토글을 DOM click으로 눌러
 * (초점은 옮기지 않음) 카드를 200×48로 접고 c2를 보이게 한다. 시험이 보는 엔진 동작은 그대로다
 */
const foldViewCard = async (page: Page): Promise<void> => {
  await page.evaluate(() =>
    window.erdUiParts
      .root()
      .querySelector<HTMLButtonElement>(
        '[data-erd-part="zoomButtons"] button[aria-expanded="true"]',
      )
      ?.click(),
  );
  await frames(page);
};
const model = (page: Page) => page.evaluate(() => window.erdUiParts.model());
const viewState = (page: Page) => page.evaluate(() => window.erdUiParts.state());
const notices = (page: Page) => page.evaluate(() => window.erdUiParts.notices());
const part = (page: Page, name: string) => page.locator(`[data-erd-part="${name}"]`);
const tool = (page: Page, label: string) =>
  revealing(part(page, 'toolbar').locator(`[aria-label="${label}"]`));
const menu = (page: Page) => page.locator('[data-erd-menu]');
const menuItem = (page: Page, label: string) =>
  menu(page).locator('[role="menuitem"]', { hasText: label });
const list = (page: Page) => page.locator('[data-erd-connect-list]');
const field = (page: Page, name: string) =>
  part(page, 'inspector').locator(`[data-field="${name}"]`);

async function namePoint(page: Page, id: string): Promise<Pt> {
  const p = await page.evaluate((x) => window.erdUiParts.namePoint(x), id);
  if (!p) throw new Error(`no name rect ${id}`);
  return p;
}
async function rowPoint(page: Page, id: string, row: number, dx: number): Promise<Pt> {
  const p = await page.evaluate(([t, r, d]) => window.erdUiParts.rowPoint(t, r, d), [
    id,
    row,
    dx,
  ] as const);
  if (!p) throw new Error(`no row ${id}`);
  return p;
}
async function linePoint(page: Page, id: string): Promise<Pt> {
  const p = await page.evaluate((x) => window.erdUiParts.relationshipPoint(x, 'middle'), id);
  if (!p) throw new Error(`no line point ${id}`);
  return p;
}
async function click(page: Page, at: Pt, button: 'left' | 'right' = 'left'): Promise<void> {
  await page.mouse.click(at.x, at.y, { button });
  await frames(page);
}
/** 왼쪽 버튼으로 from을 눌러 points를 지나 마지막 점에서 놓는다. during은 놓기 직전에 부른다 */
async function drag(page: Page, from: Pt, points: Pt[], during?: () => Promise<void>) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 30, from.y + 30, { steps: 3 });
  for (const p of points) await page.mouse.move(p.x, p.y, { steps: 4 });
  await frames(page);
  if (during) await during();
  await page.mouse.up();
  await frames(page);
}
/** 관계선을 눌러 그 관계 하나를 고르고 재연결 손잡이 자리를 읽는다 */
async function selectLine(page: Page, id: string) {
  await click(page, await linePoint(page, id));
  expect((await viewState(page)).selection).toEqual([id]);
  const handles = await page.evaluate(() => window.erdUiParts.reconnectHandles());
  const at = (end: string) => {
    const h = handles.find((x) => x.end === end);
    if (!h) throw new Error(`no ${end} handle`);
    return h;
  };
  return { handles, parent: at('parent'), child: at('child') };
}
/** 빈 곳을 눌러 캔버스에 초점을 두고 Tab으로 첫 테이블(화면 순서)에 키보드 초점을 둔다 */
async function focusFirstTable(page: Page): Promise<void> {
  const empty = await page.evaluate(() => window.erdUiParts.worldPoint(250, 200));
  await click(page, empty);
  await page.keyboard.press('Tab');
  await frames(page);
}
/** 지금 DOM 초점 요소에 keydown을 보낸다(한글 입력기 상태의 key ㄱ·code KeyR 같은 키를 흉내 낸다) */
type KeyInit = { key: string; code: string; shiftKey?: boolean; ctrlKey?: boolean };
const keyOnFocus = (page: Page, init: KeyInit) =>
  page.evaluate((i: KeyInit) => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...i }),
    );
  }, init);
const hostFocused = (page: Page) =>
  page.evaluate(() => document.activeElement === window.erdUiParts.host());

test('AC-REL-015 [F-23] 재연결 손잡이: 자식 끝을 c2 헤더·c2.ref 행에, 부모 끝을 p3.x 행에 놓고, c2.label은 놓기 전 거부', async ({
  harness: page,
}) => {
  // (1) 자식 끝 손잡이 → c2 헤더: 자식 끝 재연결 하나(규칙: 새 소유 c2.p1_id, 새 FK 이름 REQ-CORE-013 개정), 새 관계 없음. 실행 취소 한 번으로 처음 모델
  await mount(page, 'rel015');
  await frames(page);
  const initial = await model(page);
  let h = await selectLine(page, 'r');
  console.log(`[AC-REL-015] handles=${JSON.stringify(h.handles)}`);
  for (const x of h.handles) {
    expect(x.width).toBeGreaterThanOrEqual(24);
    expect(x.height).toBeGreaterThanOrEqual(24);
  }
  let mode: string | null = null;
  await drag(page, h.child, [await namePoint(page, 'c2')], async () => {
    mode = await page.evaluate(() => window.erdUiParts.inputMode());
  });
  expect(mode).toBe('connecting');
  let m = await model(page);
  expect(m.relationships.map((r) => [r.id, r.childTableId, r.childColumnIds])).toEqual([
    ['r', 'c2', ['c2.p1_id']],
  ]);
  await tool(page, L.undo).click();
  await frames(page);
  expect(await model(page)).toEqual(initial);

  // (2) 자식 끝 손잡이 → c2.ref 행: columnIds [c2.ref], 자식 컬럼이 c2.ref(연결)
  await mount(page, 'rel015');
  await frames(page);
  h = await selectLine(page, 'r');
  await drag(page, h.child, [await rowPoint(page, 'c2', 1, 40)]);
  m = await model(page);
  expect(m.relationships[0]?.childColumnIds).toEqual(['c2.ref']);
  expect(m.tables.find((t) => t.id === 'c2')?.columns.map((c) => c.id)).toEqual([
    'c2.cid',
    'c2.ref',
    'c2.label',
  ]);

  // (3) c2.label 행 위: 놓기 전 거부 이유(타입 다름), 놓으면 명령 없음
  await mount(page, 'rel015');
  await frames(page);
  h = await selectLine(page, 'r');
  let reason: string | null = null;
  await drag(page, h.child, [await rowPoint(page, 'c2', 2, 40)], async () => {
    reason = await page.evaluate(
      () => document.querySelector('[data-erd-rejection]')?.textContent ?? null,
    );
  });
  expect(reason).toMatch(/differs in type/);
  expect(await model(page)).toEqual(initial);

  // (4) 부모 끝 손잡이 → p3.x 행: 부모 끝 재연결(새 부모 PK p3.id), p3.x는 쓰이지 않음
  await mount(page, 'rel015');
  await frames(page);
  h = await selectLine(page, 'r');
  await drag(page, h.parent, [await rowPoint(page, 'p3', 1, 40)]);
  m = await model(page);
  expect(
    m.relationships.map((r) => [r.parentTableId, r.parentColumnIds, r.childColumnIds]),
  ).toEqual([['p3', ['p3.id'], ['c.id']]]);

  // (5) 선택을 풀면 손잡이가 없다
  await click(page, await page.evaluate(() => window.erdUiParts.worldPoint(250, 200)));
  expect(await page.evaluate(() => window.erdUiParts.reconnectHandles())).toEqual([]);
});

test('AC-REL-016 [F-22][F-23] 메뉴: 오른쪽 클릭·Shift+F10·ContextMenu, macOS Ctrl+누름, 자기 참조, 방향 뒤집기, Escape 복귀', async ({
  harness: page,
}) => {
  // macOS 플랫폼을 흉내 낸다(엔진은 마운트할 때 navigator.platform을 읽는다)
  await page.evaluate(() =>
    Object.defineProperty(Navigator.prototype, 'platform', {
      get: () => 'MacIntel',
      configurable: true,
    }),
  );
  await mount(page, 'rel015');
  await frames(page);
  await foldViewCard(page);
  const initial = await model(page);
  await page.evaluate(() => {
    const w = window as unknown as { ctxPrevented: boolean[] };
    w.ctxPrevented = [];
    document.addEventListener('contextmenu', (e) => w.ctxPrevented.push(e.defaultPrevented));
  });

  // (1) 관계 위 오른쪽 클릭: 기본 메뉴를 막고, 그 관계를 고르고, contextmenu 알림 하나, 관계 메뉴가 열린다
  await click(page, await linePoint(page, 'r'), 'right');
  expect(
    await page.evaluate(() => (window as unknown as { ctxPrevented: boolean[] }).ctxPrevented),
  ).toEqual([true]);
  expect((await viewState(page)).selection).toEqual(['r']);
  const first = await notices(page);
  expect(first).toHaveLength(1);
  expect(first[0]).toMatchObject({ type: 'contextmenu', value: { id: 'r', source: 'pointer' } });
  await expect(menu(page)).toBeVisible();
  expect(await menu(page).locator('[role="menuitem"]').allTextContents()).toEqual([
    L.menuGoToParent,
    L.menuGoToChild,
    L.makeIdentifying,
    L.reverseRelationship,
    L.changeParent,
    L.changeChild,
    L.deleteRelationship,
  ]);
  // 방향키로 항목을 옮기고 Escape로 닫으면 DOM 초점이 캔버스 호스트로 돌아온다(F6 구역이 아닌 층)
  await page.keyboard.press('ArrowDown');
  await expect(menuItem(page, L.menuGoToChild)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu(page)).toBeHidden();
  expect(await hostFocused(page)).toBe(true);

  // (2) 테이블 초점에서 Shift+F10, (3) ContextMenu 키: 초점 테이블의 메뉴(keyboard 출처)
  await focusFirstTable(page);
  await page.keyboard.press('Shift+F10');
  await frames(page);
  expect((await notices(page)).at(-1)).toMatchObject({
    type: 'contextmenu',
    value: { id: 'p1', source: 'keyboard' },
  });
  expect(await menu(page).locator('[role="menuitem"]').allTextContents()).toEqual([
    L.createRelationshipTo,
    L.selfRelationship,
    L.setColor,
    L.autoLayout,
    L.deleteFromModel,
  ]);
  await page.keyboard.press('Escape');
  await page.keyboard.press('ContextMenu');
  await frames(page);
  expect((await notices(page)).at(-1)).toMatchObject({ value: { id: 'p1', source: 'keyboard' } });
  await expect(menu(page)).toBeVisible();
  await page.keyboard.press('Escape');

  // (4) macOS Ctrl+주 버튼을 누르고 움직여도 테이블이 움직이지 않는다
  const before = (await model(page)).tables.find((t) => t.id === 'c2')?.position;
  const head = await namePoint(page, 'c2');
  await page.keyboard.down('Control');
  await page.mouse.move(head.x, head.y);
  await page.mouse.down();
  await page.mouse.move(head.x + 80, head.y + 40, { steps: 4 });
  expect(await page.evaluate(() => window.erdUiParts.inputMode())).not.toBe('dragging');
  await page.mouse.up();
  await page.keyboard.up('Control');
  await page.keyboard.press('Escape');
  await frames(page);
  expect((await model(page)).tables.find((t) => t.id === 'c2')?.position).toEqual(before);
  expect(await model(page)).toEqual(initial);

  // (5) 테이블 메뉴의 자기 참조 만들기: c2 → c2 비식별 관계 하나
  await click(page, head, 'right');
  await menuItem(page, L.selfRelationship).click();
  await frames(page);
  const self = (await model(page)).relationships.filter(
    (r) => r.parentTableId === 'c2' && r.childTableId === 'c2',
  );
  expect(self.map((r) => r.identifying)).toEqual([false]);
  await tool(page, L.undo).click();
  await frames(page);
  expect(await model(page)).toEqual(initial);

  // (6) 관계 메뉴의 방향 뒤집기: 같은 ID가 c → p1, p1에 새 소유 FK p1.c_cid(c 고유 키의 새 FK 이름), 연결 컬럼 c.id는 그대로. 실행 취소 한 번
  await click(page, await linePoint(page, 'r'), 'right');
  await menuItem(page, L.reverseRelationship).click();
  await frames(page);
  const reversed = await model(page);
  expect(
    reversed.relationships.map((r) => [r.id, r.parentTableId, r.childTableId, r.childColumnIds]),
  ).toEqual([['r', 'c', 'p1', ['p1.c_cid']]]);
  expect(reversed.tables.find((t) => t.id === 'c')?.columns.map((c) => c.id)).toEqual([
    'c.cid',
    'c.id',
  ]);
  await tool(page, L.undo).click();
  await frames(page);
  expect(await model(page)).toEqual(initial);
});

test('AC-REL-016 (8)(9) [F-23] 키보드만으로 부모 바꾸기…·자식 바꾸기…(재연결의 키보드 경로)', async ({
  harness: page,
}) => {
  /** p1에 Tab, Enter로 들어가 Tab으로 관계 r에 초점을 두고 ContextMenu → 항목 label → 목록에서 query → Enter */
  const reconnectByKeyboard = async (label: string, query: string) => {
    await focusFirstTable(page);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    await frames(page);
    expect((await viewState(page)).focus).toBe('relationship:r:inner');
    await page.keyboard.press('ContextMenu');
    await frames(page);
    const labels = await menu(page).locator('[role="menuitem"]').allTextContents();
    for (let k = 0; k < labels.indexOf(label); k++) await page.keyboard.press('ArrowDown');
    await expect(menuItem(page, label)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(list(page)).toBeVisible();
    await expect(list(page).locator('input')).toBeFocused();
    const shown = await list(page)
      .locator('[role="option"]')
      .evaluateAll((os) => os.map((o) => (o as HTMLElement).dataset.tableId));
    await page.keyboard.type(query);
    await page.keyboard.press('Enter');
    await frames(page);
    return shown;
  };

  // (8) 부모 바꾸기… → p2: 목록에 지금 부모 p1이 없고, 부모 끝 재연결 하나(실행 취소 한 번)
  await mount(page, 'rel015');
  await frames(page);
  const initial = await model(page);
  const parents = await reconnectByKeyboard(L.changeParent, 'p2');
  expect(parents).not.toContain('p1');
  expect((await model(page)).relationships.map((r) => [r.id, r.parentTableId])).toEqual([
    ['r', 'p2'],
  ]);
  expect(await hostFocused(page)).toBe(true);
  await tool(page, L.undo).click();
  await frames(page);
  expect(await model(page)).toEqual(initial);

  // (9) 자식 바꾸기… → g: 목록에 지금 자식 c가 없고, 자식 끝 재연결 하나
  await mount(page, 'rel015');
  await frames(page);
  const children = await reconnectByKeyboard(L.changeChild, 'g');
  expect(children).not.toContain('c');
  expect((await model(page)).relationships.map((r) => [r.id, r.childTableId])).toEqual([
    ['r', 'g'],
  ]);
});

test('AC-REL-017 [F-22] 키보드 R: 한글 입력기 상태(key ㄱ, code KeyR)로 목록을 열고 Enter로 p1 → c를 만든다', async ({
  harness: page,
}) => {
  await mount(page, 'rel017');
  await frames(page);
  await focusFirstTable(page);
  expect((await viewState(page)).focus).toBe('table:p1:table');
  await keyOnFocus(page, { key: 'ㄱ', code: 'KeyR' });
  await frames(page);
  expect(await notices(page)).toEqual([{ type: 'connectrequest', value: 'p1' }]);
  await expect(list(page)).toBeVisible();
  const shown = await list(page)
    .locator('[role="option"]')
    .evaluateAll((os) => os.map((o) => (o as HTMLElement).dataset.tableId));
  expect(shown).not.toContain('p1');
  expect(shown).not.toContain('g');
  await page.keyboard.type('c');
  await page.keyboard.press('Enter');
  await frames(page);
  const created = (await model(page)).relationships.filter((r) => r.id !== 'r');
  expect(created.map((r) => [r.parentTableId, r.childTableId])).toEqual([['p1', 'c']]);
  expect((await viewState(page)).selection).toEqual([created[0]?.id]);
  expect(await hostFocused(page)).toBe(true);

  // Shift+R·Ctrl+R와 컬럼 초점의 R은 목록을 열지 않는다
  await keyOnFocus(page, { key: 'R', code: 'KeyR', shiftKey: true });
  await keyOnFocus(page, { key: 'r', code: 'KeyR', ctrlKey: true });
  await focusFirstTable(page);
  await page.keyboard.press('Enter');
  await keyOnFocus(page, { key: 'r', code: 'KeyR' });
  await frames(page);
  expect(await notices(page)).toHaveLength(1);
  await expect(list(page)).toBeHidden();
});

test('AC-REL-018 [F-23] 속성 패널: 요약·이동 버튼, 대응 표 소유·연결 표시와 remap, 제약 이름·동사구, mssql RESTRICT 비활성, 24px·키보드', async ({
  harness: page,
}) => {
  await mount(page, 'rel018');
  await frames(page);
  await click(page, await linePoint(page, 'cpcc'));
  const inspector = part(page, 'inspector');
  // (1) 요약 줄과 이동 버튼
  await expect(inspector.locator('[data-erd-summary]')).toHaveText(
    `cp(a, b) ${L.relationshipArrow} cc(a, b)`,
  );
  await inspector.locator('[data-action="go-parent"]').click();
  await frames(page);
  expect((await viewState(page)).selection).toEqual(['cp']);
  await click(page, await linePoint(page, 'cpcc'));

  // 모든 입력이 키보드로 닿고(탭 순서 안, 비활성 아님) 24×24 px 이상. 펼친 고르기의 단추는 묶음에 탭 자리 하나(나머지는 방향키)
  const controls = await inspector.locator('input, select, button').evaluateAll((els) =>
    els
      .filter((e) => !(e as HTMLElement).hidden && e.getAttribute('aria-checked') !== 'false')
      .map((e) => {
        const r = e.getBoundingClientRect();
        const c = e as HTMLInputElement;
        return { w: r.width, h: r.height, tab: c.tabIndex, disabled: c.disabled };
      }),
  );
  console.log(`[AC-REL-018] controls=${JSON.stringify(controls)}`);
  for (const c of controls) {
    expect(c.w).toBeGreaterThanOrEqual(24);
    expect(c.h).toBeGreaterThanOrEqual(24);
    expect(c.tab).toBeGreaterThanOrEqual(0);
    expect(c.disabled).toBe(false);
  }

  // (2) 행마다 소유·연결 표시, 자식 쪽을 바꾸면 remapRelationship 하나(변경 알림 하나)
  await expect(inspector.locator('[data-erd-ownership]')).toHaveText([
    L.linkedColumn,
    L.ownedColumn,
  ]);
  const changes0 = (await page.evaluate(() => window.erdUiParts.changes())).length;
  await field(page, 'pair-0').selectOption('cc.z');
  await frames(page);
  expect((await model(page)).relationships[0]?.childColumnIds).toEqual(['cc.z', 'cc.b']);
  expect((await page.evaluate(() => window.erdUiParts.changes())).length).toBe(changes0 + 1);

  // (3) 제약 이름·동사구: 바꿀 때마다 명령 하나
  await field(page, 'constraintName').fill('fk_cpcc');
  await field(page, 'constraintName').press('Enter');
  await field(page, 'phraseParent').fill('가진다');
  await field(page, 'phraseParent').press('Enter');
  await frames(page);
  const rel = (await model(page)).relationships[0];
  expect([rel?.constraintName, rel?.phrase]).toEqual(['fk_cpcc', { parent: '가진다' }]);
  expect((await page.evaluate(() => window.erdUiParts.changes())).length).toBe(changes0 + 3);

  // (4) mssql: RESTRICT는 비활성이고 이유 글자가 있다
  const restrict = field(page, 'onDelete').locator('option[value="RESTRICT"]');
  await expect(restrict).toHaveAttribute('disabled', '');
  await expect(restrict).toHaveText(`RESTRICT (${L.actionUnsupported})`);
});

test('AC-REL-019 읽기 전용: 손잡이·바꾸는 메뉴 항목·키보드 목록이 없고 변경 알림 0', async ({
  harness: page,
}) => {
  await mount(page, 'rel015', true);
  await frames(page);
  const initial = await model(page);
  // 컬럼 행 호버: 연결 손잡이 없음
  const over = await rowPoint(page, 'c', 1, 40);
  await page.mouse.move(over.x, over.y);
  await frames(page);
  expect(await page.evaluate(() => window.erdUiParts.connectHandleCount())).toBe(0);
  // 관계 선택: 재연결 손잡이 없음
  await click(page, await linePoint(page, 'r'));
  expect((await viewState(page)).selection).toEqual(['r']);
  expect(await page.evaluate(() => window.erdUiParts.reconnectHandles())).toEqual([]);
  // 오른쪽 클릭·Shift+F10: 바꾸는 항목만 있는 메뉴라 열리지 않는다
  await click(page, await linePoint(page, 'r'), 'right');
  await expect(menu(page)).toBeHidden();
  await focusFirstTable(page);
  await page.keyboard.press('Shift+F10');
  await frames(page);
  await expect(menu(page)).toBeHidden();
  // KeyR: connectrequest 알림이 없고 목록이 열리지 않는다
  await keyOnFocus(page, { key: 'r', code: 'KeyR' });
  await frames(page);
  expect((await notices(page)).filter((n) => n.type === 'connectrequest')).toEqual([]);
  await expect(list(page)).toBeHidden();
  // 손잡이 자리였던 곳을 끌어도 모델 그대로, 변경 알림 0
  const end = await linePoint(page, 'r');
  await drag(page, end, [await namePoint(page, 'c2')]);
  expect(await model(page)).toEqual(initial);
  expect(await page.evaluate(() => window.erdUiParts.changes())).toEqual([]);
});

test('[F-22][F-23] 캔버스 메뉴 부품: contextMenu만 끄면 오른쪽 클릭·R 키에 메뉴·목록이 없고 인라인 편집기는 열리며, inlineEditor만 끄면 메뉴는 그대로 (SPEC-REL-001 M4 사용자 결정)', async ({
  harness: page,
}) => {
  // (1) contextMenu만 끔: 메뉴·목록 요소가 없다. 오른쪽 클릭은 엔진이 기본 메뉴를 막고 알림만 낸다
  await page.evaluate((o) => window.erdUiParts.mount(o), {
    schema: 'rel015' as const,
    center: [450, 150] as [number, number],
    ui: { contextMenu: false },
  });
  await frames(page);
  await foldViewCard(page);
  await expect(part(page, 'contextMenu')).toHaveCount(0);
  await click(page, await linePoint(page, 'r'), 'right');
  expect((await notices(page)).map((n) => n.type)).toContain('contextmenu');
  await expect(menu(page)).toHaveCount(0);
  await focusFirstTable(page);
  await keyOnFocus(page, { key: 'r', code: 'KeyR' });
  await frames(page);
  expect((await notices(page)).map((n) => n.type)).toContain('connectrequest');
  await expect(list(page)).toHaveCount(0);
  // 인라인 편집기는 그대로: 테이블 이름을 두 번 누르면 입력칸이 열린다
  const name = await namePoint(page, 'c2');
  await page.mouse.dblclick(name.x, name.y);
  await frames(page);
  await expect(part(page, 'inlineEditor').locator('input')).toHaveCount(1);
  await page.keyboard.press('Escape');

  // (2) inlineEditor만 끔: 인라인 편집기는 없고 오른쪽 클릭 메뉴는 열린다
  await page.evaluate((o) => window.erdUiParts.mount(o), {
    schema: 'rel015' as const,
    center: [450, 150] as [number, number],
    ui: { inlineEditor: false },
  });
  await frames(page);
  await foldViewCard(page);
  const again = await namePoint(page, 'c2');
  await page.mouse.dblclick(again.x, again.y);
  await frames(page);
  await expect(page.locator('[data-erd-part="inlineEditor"] input')).toHaveCount(0);
  await click(page, await linePoint(page, 'r'), 'right');
  await expect(menu(page)).toBeVisible();
  await expect(menuItem(page, L.reverseRelationship)).toBeVisible();
  await page.keyboard.press('Escape');
  await frames(page);
  await expect(menu(page)).toBeHidden();
  expect(await hostFocused(page)).toBe(true);
});

test('관계 메뉴 "부모로 가기"·"자식으로 가기": 그 테이블을 고르고 초점을 준다. 다 보이면 화면은 그대로, 화면 밖이면 보이게 옮긴다', async ({
  harness: page,
}) => {
  await page.evaluate(() => window.erdUiParts.mount({ fill: true, schema: 's0' }));
  const read = () =>
    page.evaluate(() => {
      const e = window.erdUiParts.editor();
      return { view: e.getViewport(), selection: e.getSelection(), focus: e.getFocus()?.id };
    });
  const rel = await page.evaluate(() => {
    const r = window.erdUiParts.model().relationships[0];
    if (!r) throw new Error('no relationship');
    return { id: r.id, parent: r.parentTableId, child: r.childTableId };
  });
  /** 관계를 고르고 화면을 옮긴 뒤 키보드 메뉴(Shift+F10)로 간다 */
  const goTo = async (action: 'go-parent' | 'go-child', view: { x: number; y: number }) => {
    await page.evaluate(
      ([v, id]) => {
        const e = window.erdUiParts.editor();
        e.focusElement(id as string);
        e.setViewport(v as { x: number; y: number; zoom: number });
      },
      [{ ...view, zoom: 1 }, rel.id] as const,
    );
    await page.evaluate(() => window.erdUiParts.focusHost());
    await page.keyboard.press('Shift+F10');
    await page.locator(`[data-erd-menu] [data-action="${action}"]`).click();
    await page.waitForTimeout(400);
    return read();
  };
  const boxes = await page.evaluate(() => window.erdUiParts.model().tables.map((t) => t.position));
  const near = { x: Math.min(...boxes.map((b) => b?.x ?? 0)) - 60, y: -120 };
  const parent = await goTo('go-parent', near);
  expect([parent.selection, parent.focus]).toEqual([[rel.parent], rel.parent]);
  expect(parent.view).toEqual({ ...near, zoom: 1 });
  const child = await goTo('go-child', { x: near.x + 3000, y: near.y });
  expect([child.selection, child.focus]).toEqual([[rel.child], rel.child]);
  const box = await page.evaluate((id) => {
    const h = window.erdUiParts.host();
    const r = window.erdUiParts.editor().getElementRect(id);
    return r && { ...r, w: h.clientWidth, h: h.clientHeight };
  }, rel.child);
  expect(box && box.x >= 0 && box.x + box.width <= box.w && box.y >= 0).toBe(true);
});
