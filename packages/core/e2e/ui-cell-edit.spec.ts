// SPEC-UI-003 M2 캔버스 칸 편집 UI (AC-TED-010~014, AC-TED-025). 에디터는 support/ui-m3-harness.ts(window.erdUiParts)가 실제 WebGL2 엔진으로
// 만들고 기본 부품을 붙인다. 표준 스키마 S0(`mount({ schema: 's0' })`, ID member·orders).
// M2 시험에는 [F-xx]를 달지 않는다(design.md DD14, M4에서 단다). 다만 F-38·F-40이 맡을 시험("AC-TED-011 키보드만", "AC-TED-025 가상 칸",
// "AC-TED-013")은 지금부터 F 행 규칙(design.md §9.2)을 지킨다: 본문과 그 도우미는 엔진 변경 함수(scripts/check-e2e-features.mjs
// ENGINE_MUTATORS)를 부르지 않고, 시작 상태는 mount·load로만 만든 뒤 포인터·키보드로 조작한다. 결과는 읽기 함수(getCellRect·getElementRect·
// getFocus·serialize)와 DOM으로 읽는다.
import type { Page } from '@playwright/test';
import type { CellField } from '../src/editor/types.js';
import type { Schema } from '../src/model/types.js';
import { CELL_RING_TOP, cellRingLeft } from '../src/interaction/cell-ring.js';
import { LABELS as L } from '../src/ui/labels.js';
import { expect, test } from './support/fixtures.js';

type MountOptions = Parameters<Window['erdUiParts']['mount']>[0];
type Box = { x: number; y: number; width: number; height: number };

/** S0를 붙인다. 처음 화면 중심을 오른쪽으로 옮겨 두 테이블이 오른쪽 위 속성 패널 자리(x 752~992) 왼쪽에 놓이게 한다(누름이 패널에 걸리지 않게) */
const mount = (page: Page, options: MountOptions = {}) =>
  page.evaluate((o) => window.erdUiParts.mount(o), {
    schema: 's0' as const,
    center: [450, 120] as [number, number],
    ...options,
  });
const frames = (page: Page, n = 3) =>
  page.evaluate(async (count) => {
    for (let k = 0; k < count; k++) await new Promise((r) => requestAnimationFrame(() => r(null)));
  }, n);
const model = (page: Page): Promise<Schema> => page.evaluate(() => window.erdUiParts.model());
const json = (page: Page): Promise<string> =>
  page.evaluate(() => window.erdUiParts.editor().serialize('json'));
const focusOf = (page: Page) => page.evaluate(() => window.erdUiParts.editor().getFocus());
const cellFocus = (id: string, field: CellField) => ({
  kind: 'column',
  id,
  level: 'cell',
  tableId: id.split('.')[0],
  field,
});
const editorInput = (page: Page) => page.locator('[data-erd-part="inlineEditor"] input');
const addRowButton = (page: Page) => page.locator('button[data-erd-add-row]');
const floating = (page: Page) => page.locator('button[data-erd-virtual-cell]');
const live = (page: Page) => page.locator('[aria-live="polite"]');
const column = (m: Schema, id: string) =>
  m.tables.flatMap((t) => t.columns).find((c) => c.id === id);

/** S0를 고친 스키마를 load로 넣는다(N10-01: 시작 상태를 엔진 변경 함수 없이 만든다) */
async function loadVariant(page: Page, change: (s: Schema) => Schema): Promise<void> {
  const text = JSON.stringify(change(await model(page)));
  const result = await page.evaluate(
    (t) => window.erdUiParts.editor().load({ format: 'json', text: t }),
    text,
  );
  expect(result.ok).toBe(true);
  await frames(page);
}

/** 칸 사각형(getCellRect)을 페이지 좌표로 */
async function cellBox(
  page: Page,
  id: string,
  field: CellField,
): Promise<(Box & { virtual: boolean }) | null> {
  return page.evaluate(
    ([i, f]) => {
      const host = window.erdUiParts.host();
      const c = (host.querySelector('canvas') ?? host).getBoundingClientRect();
      const r = window.erdUiParts.editor().getCellRect(i, f);
      return r
        ? { x: c.left + r.x, y: c.top + r.y, width: r.width, height: r.height, virtual: r.virtual }
        : null;
    },
    [id, field] as const,
  );
}
/** 테이블 상자·컬럼 행 띠(getElementRect)를 페이지 좌표로 */
async function elementBox(page: Page, id: string): Promise<Box | null> {
  return page.evaluate((i) => {
    const host = window.erdUiParts.host();
    const c = (host.querySelector('canvas') ?? host).getBoundingClientRect();
    const r = window.erdUiParts.editor().getElementRect(i);
    return r ? { x: c.left + r.x, y: c.top + r.y, width: r.width, height: r.height } : null;
  }, id);
}
/** 칸 가운데를 포인터로 한 번 누른다(칸 초점) */
async function clickCell(page: Page, id: string, field: CellField): Promise<void> {
  const r = await cellBox(page, id, field);
  if (!r) throw new Error(`no cell ${id} ${field}`);
  await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
  await frames(page);
}
/** 테이블 머리 이름을 포인터로 누른다 */
async function clickHeader(page: Page, tableId: string, shift = false): Promise<void> {
  const p = await page.evaluate((x) => window.erdUiParts.namePoint(x), tableId);
  if (!p) throw new Error(`no header ${tableId}`);
  if (shift) await page.keyboard.down('Shift');
  await page.mouse.click(p.x, p.y);
  if (shift) await page.keyboard.up('Shift');
  await frames(page);
}
const press = async (page: Page, ...keys: string[]): Promise<void> => {
  for (const k of keys) await page.keyboard.press(k);
  await frames(page);
};
const visibleCount = (page: Page, selector: string) =>
  page.evaluate(
    (sel) =>
      [...document.querySelectorAll<HTMLElement>(sel)].filter((e) => e.checkVisibility()).length,
    selector,
  );

test('AC-TED-010 칸 편집기 열기와 자리: 값·캐럿, pad 덮기, 확대 뒤 다시 놓기, 숨긴 자리면 열지 않음', async ({
  harness: page,
}) => {
  await mount(page);
  await frames(page);
  // (1) 설명 칸 Enter
  await clickCell(page, 'orders.memo', 'comment');
  await press(page, 'Enter');
  const input = editorInput(page);
  await expect(input).toHaveValue('메모');
  expect(await input.evaluate((e: HTMLInputElement) => [e.selectionStart, e.selectionEnd])).toEqual(
    [2, 2],
  );
  const expectCover = async (field: CellField) => {
    const r = await cellBox(page, 'orders.memo', field);
    const box = await input.boundingBox();
    if (!r || !box) throw new Error('no rect');
    // 칸 초점 고리와 같은 상자(src/interaction/cell-ring.ts): 왼쪽 5px·위 2px 밖, 아래는 칸 경계
    expect(Math.abs(r.x - box.x - cellRingLeft('name'))).toBeLessThanOrEqual(1);
    expect(Math.abs(r.y - box.y - CELL_RING_TOP)).toBeLessThanOrEqual(1);
    expect(Math.abs(box.y + box.height - (r.y + r.height))).toBeLessThanOrEqual(1);
  };
  await expectCover('comment');
  // (3) 연 채 확대: 새 칸 사각형에 다시 놓인다
  await page.evaluate(() => window.erdUiParts.editor().zoomBy(1.25));
  await frames(page, 4);
  await expect(input).toHaveCount(1);
  await expectCover('comment');
  await input.press('Escape');
  await expect(input).toHaveCount(0);
  // (2) 이름 칸에서 글자 x
  await page.evaluate(() => window.erdUiParts.editor().zoomBy(0.8));
  await frames(page, 4);
  await clickCell(page, 'orders.memo', 'name');
  await press(page, 'x');
  await expect(input).toHaveValue('x');
  await input.press('Escape');
  // (7) 인라인 편집기 자리를 숨기면 칸 Enter, 추가 자리 Enter, Mod+Enter 모두 입력칸 없음, addColumn 없음, 직렬화 그대로
  await page.evaluate(() =>
    window.erdUiParts.root().setAttribute('data-erd-ui-hide', 'inlineEditor'),
  );
  const before = await json(page);
  await clickCell(page, 'orders.memo', 'comment');
  expect(await focusOf(page)).toEqual(cellFocus('orders.memo', 'comment'));
  await press(page, 'Enter');
  expect(await visibleCount(page, '[data-erd-part="inlineEditor"] input')).toBe(0);
  await press(page, 'ArrowDown', 'ArrowDown');
  expect((await focusOf(page))?.kind).toBe('addRow');
  await press(page, 'Enter');
  await clickCell(page, 'orders.memo', 'name');
  await press(page, 'ControlOrMeta+Enter');
  expect(await visibleCount(page, '[data-erd-part="inlineEditor"] input')).toBe(0);
  expect(await json(page)).toBe(before);
});

test('AC-TED-010 포인터만: 타입 칸을 두 번 눌러 열고 목록 항목을 눌러 확정한다', async ({
  harness: page,
}) => {
  await mount(page);
  await frames(page);
  const r = await cellBox(page, 'orders.memo', 'type');
  if (!r) throw new Error('no type cell');
  await page.mouse.dblclick(r.x + r.width / 2, r.y + r.height / 2);
  await expect(editorInput(page)).toHaveCount(1);
  await expect(page.locator('[role="listbox"] [role="option"]')).toHaveCount(17);
  await page.locator('[role="listbox"] [role="option"]', { hasText: /^BIGINT$/ }).click();
  await expect(editorInput(page)).toHaveCount(0);
  expect(column(await model(page), 'orders.memo')?.dataType).toBe('BIGINT');
});

test('AC-TED-011 [F-38] 키보드만: 확정·변경 없음·Tab·Shift+Tab·지우기·Escape·다른 곳 누름·조합 중 Enter', async ({
  harness: page,
}) => {
  await mount(page);
  await frames(page);
  const host = () => page.evaluate(() => document.activeElement === window.erdUiParts.host());
  const input = editorInput(page);
  // 시작 상태: 포인터로 memo 이름 칸을 누른다. 이후는 키보드만
  await clickCell(page, 'orders.memo', 'name');
  // (1) 설명 "주문 메모" Enter: 명령 하나, 닫힘, 칸 초점 그대로, DOM 초점 캔버스 호스트
  await press(page, 'ArrowRight', 'ArrowRight', 'ArrowRight');
  expect(await focusOf(page)).toEqual(cellFocus('orders.memo', 'comment'));
  await press(page, 'Enter');
  await input.fill('주문 메모');
  await press(page, 'Enter');
  await expect(input).toHaveCount(0);
  expect(column(await model(page), 'orders.memo')?.comment).toBe('주문 메모');
  expect(await focusOf(page)).toEqual(cellFocus('orders.memo', 'comment'));
  expect(await host()).toBe(true);
  // (2) 바꾸지 않고 Enter: 명령 0개
  let before = await json(page);
  await press(page, 'Enter', 'Enter');
  expect(await json(page)).toBe(before);
  // (3) 이름 "memo2" Tab: 논리명 명령, 칸 초점 (memo, type)
  await press(page, 'ArrowLeft', 'ArrowLeft', 'ArrowLeft', 'Enter');
  await input.fill('memo2');
  await press(page, 'Tab');
  await expect(input).toHaveCount(0);
  expect(column(await model(page), 'orders.memo')?.logicalName).toBe('memo2');
  expect(await focusOf(page)).toEqual(cellFocus('orders.memo', 'type'));
  // (4) 이름 칸에서 바꾸지 않고 Shift+Tab: 명령 0개, 칸 초점 (memo, key)
  before = await json(page);
  await press(page, 'ArrowLeft', 'Enter', 'Shift+Tab');
  await expect(input).toHaveCount(0);
  expect(await focusOf(page)).toEqual(cellFocus('orders.memo', 'key'));
  expect(await json(page)).toBe(before);
  // (5) 설명을 지우고 Enter: comment 없음
  await press(page, 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'Enter');
  await input.fill('');
  await press(page, 'Enter');
  expect(column(await model(page), 'orders.memo')?.comment).toBeUndefined();
  // (6) 이름을 지우고 Enter: 명령 0개, 닫힘. (5)로 orders의 설명 자리가 없어져 설명 칸이 가상 칸이 됐으므로 이름 칸은 포인터로 고른다
  before = await json(page);
  await clickCell(page, 'orders.memo', 'name');
  await press(page, 'Enter');
  await input.fill('');
  await press(page, 'Enter');
  await expect(input).toHaveCount(0);
  expect(await json(page)).toBe(before);
  // (7) Escape: 명령 0개, 칸 초점 그대로
  await press(page, 'Enter');
  await input.fill('버림');
  await press(page, 'Escape');
  expect(await json(page)).toBe(before);
  expect(await focusOf(page)).toEqual(cellFocus('orders.memo', 'name'));
  // (10) 한글 조합 중 Enter는 확정하지 않는다
  await press(page, 'Enter');
  await input.evaluate((e: HTMLInputElement) => {
    e.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    e.value = '메모ㅎ';
    e.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Enter',
        isComposing: true,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await expect(input).toHaveCount(1);
  expect(await json(page)).toBe(before);
  await input.evaluate((e: HTMLInputElement) =>
    e.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true })),
  );
  // (8) 입력 중 다른 곳(빈 캔버스)을 누르면 확정 명령 하나
  await input.fill('memo3');
  const empty = await elementBox(page, 'orders');
  if (!empty) throw new Error('no orders box');
  await page.mouse.click(empty.x + empty.width / 2, empty.y + empty.height + 120);
  await frames(page);
  await expect(input).toHaveCount(0);
  expect(column(await model(page), 'orders.memo')?.logicalName).toBe('memo3');
});

test('AC-TED-012 타입 목록: 17개·거르기·돌기·자유 입력·DDL 줄', async ({ harness: page }) => {
  await mount(page);
  await frames(page);
  const input = editorInput(page);
  const options = page.locator('[role="listbox"] [role="option"]');
  const selected = page.locator('[role="listbox"] [role="option"][aria-selected="true"]');
  await clickCell(page, 'orders.memo', 'type');
  // (1) 연 직후(다른 동작·프레임 없이) 목록은 입력칸 바로 아래, 같은 왼쪽 끝에 있다(M2 실제 앱 결함: 왼쪽 위 구석에 떴음)
  await page.keyboard.press('Enter');
  const placed = await page.evaluate(() => {
    const box = (sel: string) => document.querySelector(sel)?.getBoundingClientRect() ?? null;
    return {
      input: box('[data-erd-part="inlineEditor"] input'),
      list: box('[data-erd-type-list]'),
    };
  });
  if (!placed.input || !placed.list) throw new Error('no input or type list');
  expect(Math.abs(placed.list.x - placed.input.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(placed.list.y - (placed.input.y + placed.input.height))).toBeLessThanOrEqual(1);
  await expect(options).toHaveCount(17);
  await expect(selected).toHaveText('VARCHAR');
  await expect(input).toHaveAttribute('role', 'combobox');
  // (2)(3)
  await input.fill('int');
  await expect(options).toHaveText(['SMALLINT', 'INTEGER', 'BIGINT']);
  await expect(selected).toHaveText('SMALLINT');
  await input.press('ArrowUp');
  await expect(selected).toHaveText('BIGINT');
  await input.press('Enter');
  expect(column(await model(page), 'orders.memo')?.dataType).toBe('BIGINT');
  // (4) 맞는 항목 없음
  await press(page, 'Enter');
  await input.fill('VARCHAR(50)');
  await expect(options).toHaveCount(0);
  await expect(page.locator('[data-erd-no-match]')).toHaveText(L.noTypeMatch);
  await input.press('Enter');
  expect(column(await model(page), 'orders.memo')?.dataType).toBe('VARCHAR(50)');
  // (7) 대상 DB oracle, 물리명 보기, memo는 S0 그대로 VARCHAR 길이 100(보기 설정이 든 스키마를 load)
  await loadVariant(page, (s) => ({
    ...s,
    target: 'oracle',
    view: {
      names: 'physical',
      notation: 'ie',
      visibleFields: ['type', 'pk', 'nn', 'default', 'comment'],
    },
    tables: s.tables.map((t) => ({
      ...t,
      columns: t.columns.map((c) => (c.id === 'orders.memo' ? { ...c, dataType: 'VARCHAR' } : c)),
    })),
  }));
  await clickCell(page, 'orders.memo', 'type');
  await press(page, 'Enter');
  await expect(page.locator('[data-erd-ddl]')).toHaveText('DDL: VARCHAR2(100)');
});

test('AC-TED-013 [F-40] "컬럼 추가" 줄: 보임 조건, 자리, 누름·Enter·Mod+Enter, Escape·빈 이름이면 지움', async ({
  harness: page,
}) => {
  await mount(page);
  await frames(page);
  const row = addRowButton(page);
  const input = editorInput(page);
  // (1)
  await expect(row).toBeHidden();
  // (2) 테이블만 고르면 보이지 않는다(M5, REQ-TED-013). (3) 칸 초점에서 보임
  const tableBefore = await elementBox(page, 'member');
  await clickHeader(page, 'member');
  await expect(row).toBeHidden();
  await clickCell(page, 'member.email', 'name');
  await expect(row).toBeVisible();
  await expect(row).toHaveAccessibleName(L.addColumn);
  const t1 = await elementBox(page, 'member');
  const box = await row.boundingBox();
  if (!t1 || !box || !tableBefore) throw new Error('no box');
  expect(Math.abs(box.x - t1.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(box.width - t1.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(box.y - (t1.y + t1.height))).toBeLessThanOrEqual(1);
  expect(t1.height).toBe(tableBefore.height);
  // (4)(5) 누름 → 새 컬럼, 칸 초점 (새 ID, name), column_1을 고른 편집기, 화면 그대로 → "nickname" Enter → 다음 새 컬럼
  // [MODIFY, §D.2] SPEC-EDIT-001 REQ-EDIT-013·014·015: 빈 편집기 → column_N 고름, Enter 연속 추가, 빈 Enter·Escape는 묶음 취소
  const view = await page.evaluate(() => window.erdUiParts.state());
  await row.click();
  await frames(page);
  let m = await model(page);
  const added = m.tables[0]?.columns.at(-1);
  expect(added).toMatchObject({
    id: 'member.column_1',
    physicalName: 'column_1',
    dataType: 'VARCHAR',
    length: 255,
    nullable: true,
    primaryKey: false,
  });
  expect(await focusOf(page)).toEqual(cellFocus('member.column_1', 'name'));
  await expect(input).toHaveValue('column_1');
  expect(await input.evaluate((x: HTMLInputElement) => [x.selectionStart, x.selectionEnd])).toEqual(
    [0, 8],
  );
  const after = await page.evaluate(() => window.erdUiParts.state());
  expect([after.cx, after.cy, after.zoom]).toEqual([view.cx, view.cy, view.zoom]);
  await input.fill('nickname');
  await input.press('Enter');
  m = await model(page);
  expect(column(m, 'member.column_1')?.logicalName).toBe('nickname');
  // 바로 아래 다음 새 컬럼 편집기 → Escape로 그 컬럼만 버린다
  await expect(input).toHaveValue('column_2');
  await input.press('Escape');
  await frames(page);
  expect(column(await model(page), 'member.column_2')).toBeUndefined();
  // (6) 다시 누르고 바로 Escape: 지워져 직렬화가 그 전과 같다
  const before = await json(page);
  await clickCell(page, 'member.email', 'name');
  await row.click();
  await expect(input).toHaveCount(1);
  await input.press('Escape');
  await frames(page);
  expect(await json(page)).toBe(before);
  // (7) 추가 자리: 줄 강조, Enter로 같은 흐름
  await clickCell(page, 'member.column_1', 'name');
  await press(page, 'ArrowDown');
  expect((await focusOf(page))?.kind).toBe('addRow');
  await expect(row).toHaveAttribute('data-erd-active', '');
  await press(page, 'Enter');
  await expect(input).toHaveValue('column_2');
  await input.press('Escape');
  await frames(page);
  expect(await json(page)).toBe(before);
  // (8) (email, type)에서 Mod+Enter: email 바로 아래(모델 위치 2), 빈 이름 Enter로 지움
  await clickCell(page, 'member.email', 'type');
  await press(page, 'ControlOrMeta+Enter');
  m = await model(page);
  expect(m.tables[0]?.columns.map((c) => c.id)).toEqual([
    'member.member_id',
    'member.email',
    'member.column_2',
    'member.column_1',
  ]);
  await input.fill('');
  await input.press('Enter');
  await frames(page);
  expect(await json(page)).toBe(before);
  // (12) 테이블 둘
  await clickHeader(page, 'member');
  await clickHeader(page, 'orders', true);
  await expect(row).toBeHidden();
  // (9) 접힌 T1
  await loadVariant(page, (s) => ({
    ...s,
    tables: s.tables.map((t) => (t.id === 'member' ? { ...t, collapsed: true } : t)),
  }));
  await clickHeader(page, 'member');
  await expect(row).toBeHidden();
});

test('AC-TED-013 (13)(14) "컬럼 추가" 줄 보임 조건(M5): 줄 수준 보임, 테이블 수준 숨김, 관계 초점은 어느 테이블 아래에도 없음, 속성 패널 목록 누름은 그 테이블 아래 보임, 새 컬럼 편집기가 열린 동안 보임', async ({
  harness: page,
}) => {
  await mount(page);
  await frames(page);
  const row = addRowButton(page);
  await clickCell(page, 'member.email', 'name');
  await press(page, 'Escape');
  expect((await focusOf(page))?.level).toBe('inner');
  await expect(row).toBeVisible();
  await press(page, 'Escape');
  expect((await focusOf(page))?.level).toBe('table');
  await expect(row).toBeHidden();
  await press(page, 'Enter');
  expect((await focusOf(page))?.level).toBe('inner');
  await expect(row).toBeVisible();
  // 관계 r1 초점: 테이블 수준에서 Tab으로 T2, Enter로 그 안, Tab으로 관계까지
  await press(page, 'Escape');
  for (let k = 0; k < 8 && (await focusOf(page))?.kind !== 'relationship'; k++) {
    await press(page, 'Tab');
    if ((await focusOf(page))?.id === 'orders') await press(page, 'Enter');
  }
  expect((await focusOf(page))?.kind).toBe('relationship');
  await expect(row).toBeHidden();
  // 속성 패널 T2 테이블 패널의 컬럼 목록 memo 항목 누름: focusElement가 그 컬럼에 줄 수준 초점을 둔다(SPEC-VIEW-001 §7.4).
  // 그래서 캔버스에서 그 컬럼을 누른 것처럼 orders 아래에만 줄이 보인다. 다시 마운트해 초점이 없는 상태에서
  await mount(page);
  await frames(page);
  await clickHeader(page, 'orders');
  await page.locator('[data-erd-column-list] [role="option"]', { hasText: 'memo' }).click();
  await frames(page);
  expect(await page.evaluate(() => window.erdUiParts.editor().getSelection())).toEqual([
    'orders.memo',
  ]);
  expect(await focusOf(page)).toMatchObject({
    kind: 'column',
    id: 'orders.memo',
    level: 'inner',
    tableId: 'orders',
  });
  await expect(row).toBeVisible();
  const t2 = await elementBox(page, 'orders');
  const listRow = await row.boundingBox();
  if (!t2 || !listRow) throw new Error('no box');
  // 위 끝 = orders 아래 끝(±1), 왼쪽·폭이 orders와 같음(member 아래가 아님)
  expect(Math.abs(listRow.y - (t2.y + t2.height))).toBeLessThanOrEqual(1);
  expect(Math.abs(listRow.x - t2.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(listRow.width - t2.width)).toBeLessThanOrEqual(1);
  // (14) 추가 자리에서 Enter: 새 컬럼 편집기가 열린 동안 보이고 새 컬럼 줄 아래로, Escape 뒤 초점이 T1 안이면 보임
  await clickCell(page, 'member.email', 'name');
  await press(page, 'ArrowDown');
  expect((await focusOf(page))?.kind).toBe('addRow');
  const t1 = await elementBox(page, 'member');
  await press(page, 'Enter');
  await expect(editorInput(page)).toHaveCount(1);
  await expect(row).toBeVisible();
  const grown = await elementBox(page, 'member');
  const box = await row.boundingBox();
  if (!t1 || !grown || !box) throw new Error('no box');
  expect(grown.height).toBeGreaterThan(t1.height);
  expect(Math.abs(box.y - (grown.y + grown.height))).toBeLessThanOrEqual(1);
  await editorInput(page).press('Escape');
  await frames(page);
  // 새 컬럼이 지워지면 엔진이 그 초점을 정리한다. 남은 초점의 규칙대로: T1 안(컬럼·추가 자리)이면 보이고 아니면 숨는다
  const left = await focusOf(page);
  const inside = left?.tableId === 'member' && (left.kind === 'column' || left.kind === 'addRow');
  if (inside) await expect(row).toBeVisible();
  else await expect(row).toBeHidden();
});

test('AC-TED-013 (15) 테이블 아래: 칸 초점과 선택 없는 setFocus 모두 줄 위 끝 = 테이블 아래 끝이고 테이블 상자와 겹치지 않으며 계산 스타일이 같다', async ({
  harness: page,
}) => {
  const read = async () => {
    const box = await addRowButton(page).boundingBox();
    const table = await elementBox(page, 'member');
    const style = await addRowButton(page).evaluate((e) => {
      const s = getComputedStyle(e);
      return [s.backgroundColor, s.borderTopStyle, s.borderTopColor, s.borderBottomStyle];
    });
    if (!box || !table) throw new Error('no box');
    return { box, table, style };
  };
  await mount(page);
  await frames(page);
  await clickCell(page, 'member.email', 'name');
  const a = await read();
  await mount(page);
  await frames(page);
  await page.evaluate(() =>
    window.erdUiParts
      .editor()
      .setFocus({ kind: 'column', id: 'member.email', level: 'inner', tableId: 'member' }),
  );
  await frames(page);
  const b = await read();
  for (const s of [a, b]) {
    expect(Math.abs(s.box.y - (s.table.y + s.table.height))).toBeLessThanOrEqual(1);
    expect(s.box.y).toBeGreaterThanOrEqual(s.table.y + s.table.height - 1);
  }
  expect(b.style).toEqual(a.style);
});

test('AC-TED-013 (11) [F-40] 읽기 전용 에디터에서 T1을 고르면 줄이 보이지 않는다', async ({
  harness: page,
}) => {
  await mount(page, { readOnly: true });
  await frames(page);
  await clickHeader(page, 'member');
  expect(await visibleCount(page, 'button[data-erd-add-row]')).toBe(0);
});

for (const config of [
  { name: '기본 부품', ui: undefined },
  { name: 'toolbar: false', ui: { toolbar: false } },
] as const) {
  test(`AC-TED-014 읽기 전용(${config.name}): 칸 이동·알림은 되고 편집·추가 줄·떠 있는 칸·editrequest는 없다`, async ({
    harness: page,
  }) => {
    await mount(page, { readOnly: true, ...(config.ui ? { ui: config.ui } : {}) });
    await frames(page);
    await page.evaluate(() => {
      const w = window as unknown as { editRequests: number };
      w.editRequests = 0;
      window.erdUiParts.editor().on('editrequest', () => (w.editRequests += 1));
    });
    const before = await json(page);
    await clickCell(page, 'orders.memo', 'name');
    await press(page, 'Enter', 'ArrowRight');
    expect(await focusOf(page)).toEqual(cellFocus('orders.memo', 'type'));
    // 칸 알림(AC-TED-021 (4))
    await expect(live(page)).toHaveText('memo, 타입: VARCHAR');
    // 줄 색: 칸 초점이 있는 memo 행은 rowCursor(#FFF7ED). 설명 칸 오른쪽 끝 안쪽 픽셀을 읽는다
    const band = await elementBox(page, 'orders.memo');
    if (!band) throw new Error('no memo band');
    const pixel = await page.evaluate(
      ([x, y]) => {
        const host = window.erdUiParts.host();
        const canvas = host.querySelector('canvas') as HTMLCanvasElement;
        const c = canvas.getBoundingClientRect();
        const frame = window.erdUiParts.editor().readFrame();
        if (!frame) return null;
        const s = frame.width / c.width;
        const i = (Math.round((y - c.top) * s) * frame.width + Math.round((x - c.left) * s)) * 4;
        return [frame.data[i], frame.data[i + 1], frame.data[i + 2]];
      },
      [band.x + band.width - 6, band.y + band.height / 2] as const,
    );
    expect(pixel).not.toBeNull();
    const [r, g, b] = pixel as number[];
    expect(Math.abs((r as number) - 255)).toBeLessThanOrEqual(3);
    expect(Math.abs((g as number) - 247)).toBeLessThanOrEqual(3);
    expect(Math.abs((b as number) - 237)).toBeLessThanOrEqual(3);
    await press(page, 'x', 'Space', 'Delete', 'Alt+ArrowUp', 'ControlOrMeta+Enter');
    const comment = await cellBox(page, 'orders.memo', 'comment');
    if (!comment) throw new Error('no comment cell');
    await page.mouse.dblclick(comment.x + comment.width / 2, comment.y + comment.height / 2);
    await frames(page);
    await press(page, 'ArrowRight', 'ArrowRight');
    // 읽기 전용에는 가상 칸이 없어 설명 칸에 머문다
    expect(await focusOf(page)).toEqual(cellFocus('orders.memo', 'comment'));
    await clickHeader(page, 'orders');
    expect(await visibleCount(page, '[data-erd-part="inlineEditor"] input')).toBe(0);
    expect(await visibleCount(page, 'button[data-erd-add-row]')).toBe(0);
    expect(await visibleCount(page, 'button[data-erd-virtual-cell]')).toBe(0);
    expect(
      await page.evaluate(() => (window as unknown as { editRequests: number }).editRequests),
    ).toBe(0);
    expect(await json(page)).toBe(before);
  });
}

test('AC-TED-025 [F-38] 가상 칸: 떠 있는 칸, 편집 뒤 진짜 칸, Tab 드나들기, 누름, 연결 손잡이, 추가 줄과 겹치지 않음', async ({
  harness: page,
}) => {
  await mount(page);
  await frames(page);
  const input = editorInput(page);
  const float = floating(page);
  const t1Before = await elementBox(page, 'member');
  // 시작 상태: 포인터로 email 이름 칸을 누른다. 이후는 키보드와 포인터
  await clickCell(page, 'member.email', 'name');
  await press(page, 'ArrowRight', 'ArrowRight', 'ArrowRight');
  expect(await focusOf(page)).toEqual(cellFocus('member.email', 'comment'));
  // (1) ArrowRight → 가상 기본값 칸
  await press(page, 'ArrowRight');
  expect(await focusOf(page)).toEqual(cellFocus('member.email', 'default'));
  await expect(float).toBeVisible();
  expect(await visibleCount(page, 'button[data-erd-virtual-cell]')).toBe(1);
  const virtual = await cellBox(page, 'member.email', 'default');
  const fbox = await float.boundingBox();
  if (!virtual || !fbox) throw new Error('no virtual box');
  expect(virtual.virtual).toBe(true);
  for (const k of ['x', 'y', 'width', 'height'] as const) {
    expect(Math.abs(fbox[k] - virtual[k])).toBeLessThanOrEqual(1);
  }
  await expect(float).toContainText(L.defaultValue);
  expect(await elementBox(page, 'member')).toEqual(t1Before);
  await expect(live(page)).toHaveText(`email, ${L.defaultValue}: ${L.emptyValue}`);
  // (8) 추가 줄과 떠 있는 칸의 경계 상자는 겹치지 않는다
  const rbox = await addRowButton(page).boundingBox();
  if (!rbox) throw new Error('no add row');
  const overlapW = Math.min(rbox.x + rbox.width, fbox.x + fbox.width) - Math.max(rbox.x, fbox.x);
  const overlapH = Math.min(rbox.y + rbox.height, fbox.y + fbox.height) - Math.max(rbox.y, fbox.y);
  expect(Math.max(0, overlapW) * Math.max(0, overlapH)).toBe(0);
  // (6) 행 오른쪽 옆면 6px 밖은 캔버스, 20px 밖은 떠 있는 칸
  const band = await elementBox(page, 'member.email');
  if (!band) throw new Error('no band');
  const mid = band.y + band.height / 2;
  const hits = await page.evaluate(
    ([x6, x20, y]) => {
      const host = window.erdUiParts.host();
      const a = document.elementFromPoint(x6, y);
      const b = document.elementFromPoint(x20, y);
      return [!!a && host.contains(a), b?.hasAttribute('data-erd-virtual-cell') ?? false];
    },
    [band.x + band.width + 6, band.x + band.width + 20, mid] as const,
  );
  expect(hits).toEqual([true, true]);
  // (9) Delete: 명령 0개
  const before = await json(page);
  await press(page, 'Delete');
  expect(await json(page)).toBe(before);
  // (5) 떠 있는 칸을 한 번 누르면 편집기, Escape 뒤 명령 0개, 떠 있는 칸 그대로
  await float.click();
  await expect(input).toHaveCount(1);
  await input.press('Escape');
  await frames(page);
  expect(await json(page)).toBe(before);
  await expect(float).toBeVisible();
  // (4) 설명 칸 편집기 Tab → 가상 칸(명령 없음, 떠 있는 칸 보임), 가상 칸 편집기 Shift+Tab → 설명 칸
  await press(page, 'ArrowLeft', 'Enter');
  await input.press('Tab');
  await frames(page);
  expect(await focusOf(page)).toEqual(cellFocus('member.email', 'default'));
  await expect(input).toHaveCount(0);
  await expect(float).toBeVisible();
  expect(await json(page)).toBe(before);
  await press(page, 'Enter');
  await input.press('Shift+Tab');
  await frames(page);
  expect(await focusOf(page)).toEqual(cellFocus('member.email', 'comment'));
  // (2) 가상 칸 Enter, now() Enter → 진짜 칸, 떠 있는 칸 hidden, T1 폭이 늘어남
  await press(page, 'ArrowRight', 'Enter');
  const ibox = await input.boundingBox();
  if (!ibox) throw new Error('no input');
  const pad = Math.max(2, Math.round(virtual.height * 0.2));
  expect(Math.abs(virtual.x - ibox.x - pad)).toBeLessThanOrEqual(1);
  expect(Math.abs(virtual.y - ibox.y - pad)).toBeLessThanOrEqual(1);
  await input.fill('now()');
  await input.press('Enter');
  await frames(page, 4);
  expect(column(await model(page), 'member.email')?.defaultValue).toBe('now()');
  expect((await cellBox(page, 'member.email', 'default'))?.virtual).toBe(false);
  expect(await focusOf(page)).toEqual(cellFocus('member.email', 'default'));
  await expect(float).toBeHidden();
  expect((await elementBox(page, 'member'))?.width).toBeGreaterThan(t1Before?.width ?? 0);
  // (6) 끝: 연결 손잡이에서 T2 머리로 끌어 놓으면 관계가 하나 더 생긴다(연결 손잡이 그대로). 새 기본값 칸이 생긴 뒤의 옆면에서 시작한다
  const band2 = await elementBox(page, 'member');
  const head = await page.evaluate(() => window.erdUiParts.namePoint('orders'));
  if (!band2 || !head) throw new Error('no drag points');
  const count = (await model(page)).relationships.length;
  await page.mouse.move(band2.x + band2.width - 40, band2.y + band2.height / 2);
  await page.mouse.move(band2.x + band2.width + 5, band2.y + band2.height / 2);
  await page.mouse.down();
  await page.mouse.move(head.x, head.y, { steps: 6 });
  await page.mouse.up();
  await frames(page);
  expect((await model(page)).relationships.length).toBe(count + 1);
});

test('AC-TED-025 [F-38] 가상 칸 (3)(7): 기본값·설명 자리가 없는 변형, 기본값을 숨긴 보기 설정', async ({
  harness: page,
}) => {
  await mount(page);
  await frames(page);
  const float = floating(page);
  // (3) T1 email의 설명을 뺀 S0 변형: 기본값 → 설명 차례로 가상 칸, 세 번째 →는 그대로. ↓ 추가 자리, ↑ 설명(가상)
  await loadVariant(page, (s) => ({
    ...s,
    tables: s.tables.map((t) =>
      t.id === 'member'
        ? {
            ...t,
            columns: t.columns.map((c) =>
              c.id === 'member.email'
                ? (Object.fromEntries(
                    Object.entries(c).filter(([k]) => k !== 'comment'),
                  ) as typeof c)
                : c,
            ),
          }
        : t,
    ),
  }));
  await clickCell(page, 'member.email', 'name');
  await press(page, 'ArrowRight', 'ArrowRight');
  expect(await focusOf(page)).toEqual(cellFocus('member.email', 'nn'));
  await press(page, 'ArrowRight');
  expect(await focusOf(page)).toEqual(cellFocus('member.email', 'default'));
  await press(page, 'ArrowRight');
  expect(await focusOf(page)).toEqual(cellFocus('member.email', 'comment'));
  await expect(float).toBeVisible();
  await press(page, 'ArrowRight');
  expect(await focusOf(page)).toEqual(cellFocus('member.email', 'comment'));
  await press(page, 'ArrowDown');
  expect((await focusOf(page))?.kind).toBe('addRow');
  await expect(float).toBeHidden();
  await expect(addRowButton(page)).toHaveAttribute('data-erd-active', '');
  await press(page, 'ArrowUp');
  expect(await focusOf(page)).toEqual(cellFocus('member.email', 'comment'));
  await expect(float).toBeVisible();
  // (7) 기본값을 숨긴 보기 설정이 든 S0 변형: 설명은 진짜 칸, → 그대로, 보이는 떠 있는 칸 0개(N10-03)
  await mount(page);
  await frames(page);
  await loadVariant(page, (s) => ({
    ...s,
    view: { names: 'logical', notation: 'ie', visibleFields: ['type', 'pk', 'nn', 'comment'] },
  }));
  await clickCell(page, 'member.email', 'comment');
  expect(await focusOf(page)).toEqual(cellFocus('member.email', 'comment'));
  await press(page, 'ArrowRight');
  expect(await focusOf(page)).toEqual(cellFocus('member.email', 'comment'));
  expect(await visibleCount(page, 'button[data-erd-virtual-cell]')).toBe(0);
});

test('AC-TED-025 (10) 배율 0.75에서 떠 있는 칸은 24×24 이상(폭 120), 세로 가운데 = 행 가운데', async ({
  harness: page,
}) => {
  await mount(page);
  await frames(page);
  await page.evaluate(() => {
    const e = window.erdUiParts.editor();
    const v = e.getViewport();
    e.setViewport({ ...v, zoom: 0.75 });
  });
  await frames(page, 4);
  await clickCell(page, 'member.email', 'comment');
  await press(page, 'ArrowRight');
  const box = await floating(page).boundingBox();
  const band = await elementBox(page, 'member.email');
  if (!box || !band) throw new Error('no box');
  expect(box.height).toBeGreaterThanOrEqual(24);
  expect(Math.abs(box.width - 120)).toBeLessThanOrEqual(1);
  expect(Math.abs(box.y + box.height / 2 - (band.y + band.height / 2))).toBeLessThanOrEqual(1);
});

// SPEC-UI-003 M5 결정 13(design.md §16.4, AC-TED-021 (5)): 내장 부품의 테마가 처음부터, 그리고 테마가 바뀔 때마다 엔진 테마를 따른다.
// 계산 색은 --erd-bg(어두움 rgb(26, 32, 39), 밝음 rgb(255, 255, 255))와 --erd-text(어두움 rgb(213, 221, 229), 밝음 rgb(59, 72, 86))
const BG = { dark: 'rgb(26, 32, 39)', light: 'rgb(255, 255, 255)' } as const;
const TEXT = { dark: 'rgb(213, 221, 229)', light: 'rgb(59, 72, 86)' } as const;
const bgOf = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((e) => getComputedStyle(e).backgroundColor);
const colorOf = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((e) => getComputedStyle(e).color);
/** 보이는 "컬럼 추가" 줄·옆 도구 단추·툴바 첫 단추의 계산 바탕이 그 테마의 --erd-bg인가 */
async function expectTheme(page: Page, theme: 'light' | 'dark', step: string): Promise<void> {
  for (const selector of [
    'button[data-erd-add-row]',
    'button[data-erd-column-handle]',
    'button[data-erd-column-delete]',
    '[data-erd-part="toolbar"] button',
  ]) {
    expect(await bgOf(page, selector), `${step}: ${selector}`).toBe(BG[theme]);
  }
}

test('AC-TED-021 (5) 어두운 테마: 처음부터 어두운 에디터의 "컬럼 추가" 줄·옆 도구·떠 있는 칸, 툴바 테마 단추와 호스트 setTheme 뒤에도 그 테마의 --erd-bg', async ({
  harness: page,
}) => {
  await mount(page, { theme: 'dark' });
  await frames(page);
  // (가) 아무 편집기도 열지 않은 채 T2.memo 이름 칸 누름
  await clickCell(page, 'orders.memo', 'name');
  await expect(addRowButton(page)).toBeVisible();
  await expect(page.locator('button[data-erd-column-handle]')).toBeVisible();
  await expectTheme(page, 'dark', '(가)');
  // (나) ArrowRight 네 번으로 가상 칸(기본값) — 떠 있는 칸
  await press(page, 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight');
  await expect(floating(page)).toBeVisible();
  expect(await bgOf(page, 'button[data-erd-virtual-cell]')).toBe(BG.dark);
  await press(page, 'Escape');
  // (다) 툴바 보기 패널의 어두운 테마 단추로 밝게, 다시 어둡게
  await page.locator(`[data-erd-part="toolbar"] [aria-label="${L.viewPanel}"]`).click();
  const themeButton = page.locator(
    `[data-erd-toolbar-panel="view"] button[aria-label="${L.darkTheme}"]`,
  );
  await themeButton.click();
  await frames(page);
  await expectTheme(page, 'light', '(다) 밝게');
  await themeButton.click();
  await frames(page);
  await expectTheme(page, 'dark', '(다) 어둡게');
  // (라) 호스트 setTheme — 엔진 알림 themechange(개정 E10) 뒤 다음 프레임
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.erdUiParts.editor().setTheme('light'));
  await frames(page);
  await expectTheme(page, 'light', '(라) setTheme light');
  await page.evaluate(() => window.erdUiParts.editor().setTheme('dark'));
  await frames(page);
  await expectTheme(page, 'dark', '(라) setTheme dark');
  // (마) 호스트 시험 부품을 넣은 에디터: "파일"을 누르면 자리 안 단추가 --erd-bg·--erd-text
  await mount(page, { theme: 'dark', hostMenu: true });
  await frames(page);
  await clickCell(page, 'orders.memo', 'name');
  await expectTheme(page, 'dark', '(마)');
  await page.locator(`[data-erd-part="toolbar"] [aria-label="${L.filePanel}"]`).click();
  await frames(page);
  expect(await bgOf(page, '[data-host-part] button')).toBe(BG.dark);
  expect(await colorOf(page, '[data-host-part] button')).toBe(TEXT.dark);
});

// ── SPEC-EDIT-001 컬럼 연속 추가(AC-EDIT-013~015) ──────────────────────────────────────────────────────────

/** 실행 취소 단계 수: undo를 끝까지 부른 뒤 같은 수만큼 redo로 되돌린다(F 행이 아닌 시험만 쓴다) */
const undoDepth = (page: Page) =>
  page.evaluate(() => {
    const e = window.erdUiParts.editor();
    let n = 0;
    while (e.undo()) n++;
    for (let i = 0; i < n; i++) e.redo();
    return n;
  });
const memberColumns = async (page: Page) =>
  (await model(page)).tables.find((t) => t.id === 'member')?.columns.map((c) => c.id);

test('AC-EDIT-013 추가 줄 누름: column_1을 고른 새 컬럼 편집기', async ({ harness: page }) => {
  await mount(page);
  await frames(page);
  await clickCell(page, 'member.email', 'name');
  const depth = await undoDepth(page);
  await addRowButton(page).click();
  await frames(page);
  const input = editorInput(page);
  await expect(input).toHaveValue('column_1');
  expect(await input.evaluate((x: HTMLInputElement) => [x.selectionStart, x.selectionEnd])).toEqual(
    [0, 8],
  );
  expect(column(await model(page), 'member.column_1')).toMatchObject({
    physicalName: 'column_1',
    dataType: 'VARCHAR',
    length: 255,
    nullable: true,
  });
  expect(await focusOf(page)).toEqual(cellFocus('member.column_1', 'name'));
  // 묶음이 열린 동안은 기록이 늘지 않는다(Tab으로 끝내면 한 단계)
  await press(page, 'Tab');
  await expect(input).toHaveCount(0);
  expect(await undoDepth(page)).toBe(depth + 1);
});

// [F-55](design.md §9.2): 시작 상태는 포인터로 member.email 이름 칸을 누르는 것까지(AC-TED-011 선례). 그 뒤 (1)(2)는 키보드만 쓴다
test('AC-EDIT-014 [F-55] Enter로 컬럼 이어 만들기 (1)(2), 키보드만', async ({ harness: page }) => {
  await mount(page);
  await frames(page);
  await clickCell(page, 'member.email', 'name');
  const input = editorInput(page);
  // 추가 자리로 내려가 Enter → column_1 편집기(값 고름)
  await press(page, 'ArrowDown', 'Enter');
  await expect(input).toHaveValue('column_1');
  // (1) "nickname"으로 고른 글을 바꾸고 Enter → 논리명, 바로 아래 column_2 편집기
  await page.keyboard.type('nickname');
  await press(page, 'Enter');
  expect(column(await model(page), 'member.column_1')?.logicalName).toBe('nickname');
  await expect(input).toHaveValue('column_2');
  let ids = (await memberColumns(page)) ?? [];
  expect(ids.indexOf('member.column_2')).toBe(ids.indexOf('member.column_1') + 1);
  // (2) 아무것도 치지 않고 Enter → column_2는 논리명 키 없음, column_3 편집기
  await press(page, 'Enter');
  expect(column(await model(page), 'member.column_2')).not.toHaveProperty('logicalName');
  await expect(input).toHaveValue('column_3');
  ids = (await memberColumns(page)) ?? [];
  expect(ids.indexOf('member.column_3')).toBe(ids.indexOf('member.column_2') + 1);
  // 마지막 새 컬럼은 Escape로 버린다
  await press(page, 'Escape');
  await expect(input).toHaveCount(0);
  expect(column(await model(page), 'member.column_3')).toBeUndefined();
});

test('AC-EDIT-014 IME 조합: 조합 중 Enter는 확정·다음 컬럼을 만들지 않는다 (3)', async ({
  harness: page,
}) => {
  await mount(page);
  await frames(page);
  await clickCell(page, 'member.email', 'name');
  await addRowButton(page).click();
  const input = editorInput(page);
  await expect(input).toHaveValue('column_1');
  // 실제 Chromium IME 이벤트: 조합을 시작해 "별며"까지 두고, 조합 중 Enter, 그 뒤 "별명"으로 조합 확정
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.imeSetComposition', { text: '별며', selectionStart: 2, selectionEnd: 2 });
  await page.keyboard.press('Enter');
  await frames(page);
  await expect(input).toHaveCount(1);
  expect(column(await model(page), 'member.column_2')).toBeUndefined();
  await cdp.send('Input.insertText', { text: '별명' });
  await frames(page);
  await expect(input).toHaveValue('별명');
  expect(column(await model(page), 'member.column_2')).toBeUndefined();
  await press(page, 'Escape');
});

test('AC-EDIT-015 Escape는 기록 없음: 첫 새 컬럼 Escape는 직렬화·기록이 추가 전과 같다 (5)', async ({
  harness: page,
}) => {
  await mount(page);
  await frames(page);
  await clickCell(page, 'member.email', 'name');
  const before = await json(page);
  const depth = await undoDepth(page);
  await addRowButton(page).click();
  const input = editorInput(page);
  await expect(input).toHaveValue('column_1');
  await press(page, 'Escape');
  await expect(input).toHaveCount(0);
  expect(await json(page)).toBe(before);
  expect(await undoDepth(page)).toBe(depth);
  expect(await focusOf(page)).toEqual(cellFocus('member.email', 'name'));
});

test('컬럼을 이어서 추가해도 입력칸이 주제 영역 탭과 편집 도구 막대에 가리지 않고, 위로 옮겨 가면 툴바에 가리지 않는다', async ({
  harness: page,
}) => {
  await mount(page, { center: [450, -120] });
  await frames(page);
  const edge = (selector: string, side: 'top' | 'bottom') =>
    page.evaluate(
      ([s, k]) =>
        (document.querySelector(s as string) as Element).getBoundingClientRect()[
          k as 'top' | 'bottom'
        ],
      [selector, side] as const,
    );
  const floor = Math.min(
    await edge('[data-erd-area-strip]', 'top'),
    await edge('[data-erd-part="editTools"]', 'top'),
  );
  await clickCell(page, 'member.email', 'name');
  for (let k = 0; k < 8; k++) {
    await press(page, 'ControlOrMeta+Enter');
    const box = await editorInput(page).boundingBox();
    const row = await addRowButton(page).boundingBox();
    if (!box || !row) throw new Error('no editor');
    expect(box.y + box.height, `column ${k}`).toBeLessThanOrEqual(floor);
    // 다음 컬럼을 더할 줄도 보인다
    expect(row.y + row.height, `add row ${k}`).toBeLessThanOrEqual(floor);
    await page.keyboard.type(`c${k}`);
    await press(page, 'Enter');
  }
  const ceiling = await edge('[data-erd-part="toolbar"]', 'bottom');
  for (let k = 0; k < 40; k++) await press(page, 'ArrowUp');
  const top = await cellBox(page, (await focusOf(page))?.id ?? '', 'name');
  expect(top?.y).toBeGreaterThanOrEqual(ceiling);
});
