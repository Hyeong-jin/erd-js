// SPEC-UI-003 M3 속성 패널 카드 (AC-TED-015~017, design.md §7). 기하 판정(AC-TED-015 (5)(6))은 SPEC-UI-002 자리 시험과 같은 하네스
// window.erdUi.mountLayout(루트 크기를 정함)으로, 카드 내용 판정은 표준 스키마 S0를 붙인 window.erdUiParts(루트 1000×700)로 한다.
// M3 시험에는 [F-xx]를 달지 않는다(design.md DD14, M4에서 단다). F-42가 맡을 "AC-TED-016"·"AC-TED-017"은 지금부터 F 행 규칙(design.md §9.2)을
// 지킨다: 본문과 그 도우미는 엔진 변경 함수(scripts/check-e2e-features.mjs ENGINE_MUTATORS)를 부르지 않고, 시작 상태는 mount·load로 만든 뒤
// 포인터로 고른다. 결과는 직렬화·getSelection·getViewport와 DOM 경계 상자로 읽는다.
// 위치·크기가 뜻이 있는 요소(카드, 스크롤 본문, 머리 단추, 견본 줄, 컬럼 목록, 그룹 선택)는 개수·글자만이 아니라 경계 상자를 잰다(M2 교훈).
import type { Page } from '@playwright/test';
import type { Schema } from '../src/model/types.js';
import { LABELS as L } from '../src/ui/labels.js';
import { expect, test } from './support/fixtures.js';
import type { UiLayoutMountConfig, UiLayoutRects } from './support/harness-types.js';

const frames = (page: Page, n = 3) =>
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

test('AC-TED-015 (5)(6) 카드 폭 300과 툴바 자리 W−332, 호스트 변수가 이긴다', async ({
  harness: page,
}) => {
  for (const [W, H] of [
    [1280, 800],
    [600, 400],
  ] as const) {
    await mountLayout(page, { width: W, height: H });
    const r = await rects(page);
    expect(r.parts.inspector?.width).toBe(300);
    expect(r.slots.toolbar).toMatchObject({ x: 8, y: 8, width: W - 332 });
    expect(r.slots.inspector).toMatchObject({ right: W - 8, y: 8, bottom: H - 256 });
    const card = r.parts.inspector;
    const bar = r.slots.toolbar;
    if (!card || !bar) throw new Error('no card or toolbar slot');
    // 툴바 자리 오른쪽 끝과 카드 왼쪽 끝 사이 16 이상(겹치지 않음)
    expect(card.x - bar.right).toBeGreaterThanOrEqual(16);
  }
  // (6) 루트에 변수를 적고 두 프레임: 다시 붙이지 않고 카드 폭 260
  await mountLayout(page, { width: 1280, height: 800 });
  await page.evaluate(() =>
    window.erdUi.root().style.setProperty('--erd-ui-inspector-width', '260px'),
  );
  await frames(page, 2);
  expect((await rects(page)).parts.inspector?.width).toBe(260);
});

type Box = { x: number; y: number; width: number; height: number };
type PartsOptions = Parameters<Window['erdUiParts']['mount']>[0];

// ── 카드 내용 (window.erdUiParts, S0) ─────────────────────────────────────────────

const card = (page: Page) => page.locator('[data-erd-part="inspector"]');
const fieldOf = (page: Page, name: string) => card(page).locator(`[data-field="${name}"]`);
const headings = (page: Page) => card(page).locator('[data-erd-section] > h3').allTextContents();
const model = (page: Page): Promise<Schema> => page.evaluate(() => window.erdUiParts.model());
const changes = (page: Page): Promise<number> =>
  page.evaluate(() => window.erdUiParts.changes().length);
const selection = (page: Page) => page.evaluate(() => window.erdUiParts.editor().getSelection());
const viewport = (page: Page) => page.evaluate(() => window.erdUiParts.editor().getViewport());
const column = (m: Schema, id: string) =>
  m.tables.flatMap((t) => t.columns).find((c) => c.id === id);
const order = (m: Schema, table: string) =>
  m.tables.find((t) => t.id === table)?.columns.map((c) => c.physicalName);
async function boxOf(locator: ReturnType<Page['locator']>): Promise<Box> {
  const b = await locator.boundingBox();
  if (!b) throw new Error('no box');
  return b;
}
/** inner가 outer 안에 다 들어가는가(소수 픽셀 오차 0.5) */
const inside = (inner: Box, outer: Box): boolean =>
  inner.x >= outer.x - 0.5 &&
  inner.y >= outer.y - 0.5 &&
  inner.x + inner.width <= outer.x + outer.width + 0.5 &&
  inner.y + inner.height <= outer.y + outer.height + 0.5;

/** S0를 붙인다. 처음 화면 중심을 옮겨 두 테이블이 오른쪽 위 카드(x 692~992) 왼쪽에 놓이게 한다(누름이 카드에 걸리지 않게) */
const mountS0 = (page: Page, options: PartsOptions = {}) =>
  page.evaluate((o) => window.erdUiParts.mount(o), {
    schema: 's0' as const,
    center: [450, 120] as [number, number],
    ...options,
  });
/** S0를 고친 스키마를 load로 넣는다(시작 상태를 엔진 변경 함수 없이 만든다, design.md §9.2) */
async function loadVariant(page: Page, change: (s: Schema) => Schema): Promise<void> {
  const text = JSON.stringify(change(await model(page)));
  const result = await page.evaluate(
    (t) => window.erdUiParts.editor().load({ format: 'json', text: t }),
    text,
  );
  expect(result.ok).toBe(true);
  await frames(page);
}
/** 캔버스에서 요소 이름을 포인터로 눌러 고른다 */
async function pick(page: Page, id: string): Promise<void> {
  const p = await page.evaluate((i) => window.erdUiParts.namePoint(i), id);
  if (!p) throw new Error(`no name point ${id}`);
  await page.mouse.click(p.x, p.y);
  await frames(page);
  expect(await selection(page)).toEqual([id]);
}
const withNote = (s: Schema): Schema => ({
  ...s,
  tables: s.tables.map((t) =>
    t.id !== 'orders'
      ? t
      : {
          ...t,
          columns: [
            ...t.columns,
            {
              id: 'orders.note',
              physicalName: 'note',
              dataType: 'VARCHAR',
              length: 10,
              nullable: true,
              primaryKey: false,
            },
          ],
        },
  ),
});
const memoType =
  (dataType: string, extra: Record<string, unknown> = {}) =>
  (s: Schema): Schema => ({
    ...s,
    ...extra,
    tables: s.tables.map((t) => ({
      ...t,
      columns: t.columns.map((c) => {
        if (c.id !== 'orders.memo') return c;
        const next = { ...c, dataType };
        delete next.length;
        return next;
      }),
    })),
  });

test('AC-TED-015 (1)~(4) 카드 하나와 머리·섹션, 좁은 높이의 본문 스크롤, 종류 표, 관계 패널 컨트롤 이름', async ({
  harness: page,
}) => {
  // 루트 = 창(1280×800)
  await mountS0(page, { fill: true });
  await frames(page);
  await page.evaluate(() => window.erdUiParts.select('orders.memo'));
  await frames(page);
  // (1) 카드 하나, 머리에 종류 표와 이름, 섹션 제목 순서
  await expect(page.locator('[data-erd-slot="inspector"] [data-erd-card]')).toHaveCount(1);
  await expect(card(page).locator('[data-erd-head] [data-erd-kind] [data-erd-tag]')).toHaveText(
    '컬럼',
  );
  await expect(card(page).locator('[data-erd-head] [data-erd-kind] [data-erd-name]')).toHaveText(
    'memo',
  );
  expect(await headings(page)).toEqual(['이름', '타입', '제약', '기본값', '설명', '꾸밈']);
  // 기하: 카드는 자리 안, 머리는 본문 위, 머리 단추 셋은 머리·카드 안에서 24×24 이상이고 경로 → 이전 → 다음 차례로 놓인다
  const cardBox1 = await boxOf(card(page));
  const slot = await boxOf(page.locator('[data-erd-slot="inspector"]'));
  expect(inside(cardBox1, slot)).toBe(true);
  expect(cardBox1.width).toBe(300);
  const head = await boxOf(card(page).locator('[data-erd-head]'));
  const body = await boxOf(card(page).locator('[data-erd-body]'));
  expect(head.y + head.height).toBeLessThanOrEqual(body.y + 0.5);
  const navBoxes: Box[] = [];
  for (const action of ['back-to-table', 'prev-column', 'next-column']) {
    const b = await boxOf(card(page).locator(`button[data-action="${action}"]`));
    expect(inside(b, head), action).toBe(true);
    expect(b.width, action).toBeGreaterThanOrEqual(24);
    expect(b.height, action).toBeGreaterThanOrEqual(24);
    navBoxes.push(b);
  }
  const [pathBox, prevBox, nextBox] = navBoxes as [Box, Box, Box];
  expect(pathBox.x + pathBox.width).toBeLessThanOrEqual(prevBox.x + 0.5);
  expect(prevBox.x + prevBox.width).toBeLessThanOrEqual(nextBox.x + 0.5);

  // (2) 루트 1280×520: 본문 scrollHeight > clientHeight, Tab으로 옮긴 설명 칸이 본문 상자 안, 카드는 자리 안
  await page.setViewportSize({ width: 1280, height: 520 });
  await frames(page);
  const scroll = await card(page)
    .locator('[data-erd-body]')
    .evaluate((n) => ({ scroll: n.scrollHeight, client: n.clientHeight }));
  expect(scroll.scroll).toBeGreaterThan(scroll.client);
  await fieldOf(page, 'defaultValue').focus();
  await page.keyboard.press('Tab');
  await expect(fieldOf(page, 'comment')).toBeFocused();
  await frames(page);
  const comment = await boxOf(fieldOf(page, 'comment'));
  expect(inside(comment, await boxOf(card(page).locator('[data-erd-body]')))).toBe(true);
  const slot520 = await boxOf(page.locator('[data-erd-slot="inspector"]'));
  expect(slot520.y + slot520.height).toBe(520 - 256);
  expect(inside(await boxOf(card(page)), slot520)).toBe(true);
  await page.setViewportSize({ width: 1280, height: 800 });
  await frames(page);

  // (3) 테이블·관계·그룹의 종류 표
  // 그룹은 focusElement로 고를 수 없어(테이블·컬럼·관계만) 캔버스의 그룹 제목을 포인터로 누른다(orders가 그 그룹에 든다)
  await loadVariant(page, (s) => ({
    ...s,
    groups: [{ id: 'g1', name: '묶음' }],
    tables: s.tables.map((t) => (t.id === 'orders' ? { ...t, groupId: 'g1' } : t)),
  }));
  const tag = card(page).locator('[data-erd-head] [data-erd-tag]');
  for (const [id, text] of [
    ['orders', '테이블'],
    ['r1', '관계'],
  ] as const) {
    await page.evaluate((i) => window.erdUiParts.select(i), id);
    await frames(page);
    await expect(tag, id).toHaveText(text);
  }
  const title = await page.evaluate(() => window.erdUiParts.namePoint('g1'));
  if (!title) throw new Error('no group title point');
  await page.mouse.click(title.x, title.y);
  await frames(page);
  expect(await selection(page)).toEqual(['g1']);
  await expect(tag, 'g1').toHaveText('그룹');
  await expect(card(page).locator('[data-erd-head] [data-erd-name]')).toHaveText('묶음');

  // (4) 관계 패널 컨트롤 이름과 차례(test/ui/inspector-card.test.ts와 같은 목록)
  await page.evaluate(() => window.erdUiParts.select('r1'));
  await frames(page);
  const names = await card(page).evaluate((panel) =>
    [
      ...panel.querySelectorAll(
        'input:not([data-erd-picker]), select, textarea, button:not([role="radio"])',
      ),
    ].map((n) => {
      const name =
        n.tagName === 'BUTTON'
          ? (n.getAttribute('aria-label') ?? '')
          : (n.closest('label')?.querySelector('span')?.textContent ?? '');
      return `${n.tagName.toLowerCase()}:${n.getAttribute('data-field') ?? n.getAttribute('data-action') ?? ''}:${name}`;
    }),
  );
  expect(names).toEqual([
    `button::${L.clearSelection}`,
    `input:name:${L.name}`,
    'select:parentCardinality:부모',
    'select:childCardinality:자식',
    `input:identifying:${L.identifying}`,
    `select:onDelete:${L.onDelete}`,
    `select:onUpdate:${L.onUpdate}`,
    `input:constraintName:${L.constraintName}`,
    `button:go-parent:${L.goToParent}`,
    `button:go-child:${L.goToChild}`,
    'select:pair-0:member_id',
    'input:phraseParent:부모 → 자식',
    'input:phraseChild:자식 → 부모',
    `select:routeSide:${L.routeSide}`,
    `button:reset-route:${L.resetRoute}`,
    `button::${L.reverseRelationship}`,
    `button::${L.deleteRelationship}`,
  ]);
});

test('AC-TED-016 [F-42] 컬럼 패널: 이름 두 칸, 흐린 인자 칸, 제약 단추, 테이블 경로·다음 컬럼, 저장 타입과 DDL 타입 줄', async ({
  harness: page,
}) => {
  await mountS0(page);
  await frames(page);
  await pick(page, 'orders.memo');
  const cardBox = await boxOf(card(page));
  // (1) 이름 두 칸: 같은 줄(위 끝 같음), 겹치지 않음, 카드 안
  const logical = await boxOf(fieldOf(page, 'logicalName'));
  const physical = await boxOf(fieldOf(page, 'physicalName'));
  expect(Math.abs(logical.y - physical.y)).toBeLessThanOrEqual(1);
  expect(logical.x + logical.width).toBeLessThanOrEqual(physical.x);
  expect(inside(logical, cardBox) && inside(physical, cardBox)).toBe(true);
  // 제약 단추 넷: 높이 28, 카드 안
  for (const name of ['primaryKey', 'nullable', 'unique', 'autoIncrement']) {
    await fieldOf(page, name).scrollIntoViewIfNeeded();
    const b = await boxOf(fieldOf(page, name));
    expect(b.height, name).toBeGreaterThanOrEqual(28 - 0.5);
    expect(inside(b, cardBox), name).toBe(true);
  }

  // (3) NOT NULL 단추: false → true, nullable: false, 변경 하나
  const nn = fieldOf(page, 'nullable');
  await expect(nn).toHaveAttribute('aria-pressed', 'false');
  let before = await changes(page);
  await nn.click();
  await frames(page);
  await expect(nn).toHaveAttribute('aria-pressed', 'true');
  expect(column(await model(page), 'orders.memo')?.nullable).toBe(false);
  expect((await changes(page)) - before).toBe(1);

  // (4) 기본 키: 켜면 PK·NOT NULL 함께(변경 하나), 다시 누르면 PK만 끄고 NOT NULL 단추는 눌린 채(변경 하나).
  // 실행 취소 한 번에 둘 다 되돌아가는 판정은 엔진 변경 함수(undo)를 쓰므로 단위 시험(test/ui/inspector-card.test.ts)이 맡는다
  await mountS0(page);
  await frames(page);
  await pick(page, 'orders.memo');
  const pk = fieldOf(page, 'primaryKey');
  before = await changes(page);
  await pk.click();
  await frames(page);
  expect(column(await model(page), 'orders.memo')).toMatchObject({
    primaryKey: true,
    nullable: false,
  });
  await expect(pk).toHaveAttribute('aria-pressed', 'true');
  await expect(fieldOf(page, 'nullable')).toHaveAttribute('aria-pressed', 'true');
  await pk.click();
  await frames(page);
  expect(column(await model(page), 'orders.memo')).toMatchObject({
    primaryKey: false,
    nullable: false,
  });
  await expect(pk).toHaveAttribute('aria-pressed', 'false');
  await expect(fieldOf(page, 'nullable')).toHaveAttribute('aria-pressed', 'true');
  expect((await changes(page)) - before).toBe(2);

  // (5) 테이블 경로 단추: 선택 orders, 화면 그대로(이름이 화면 안)
  await loadVariant(page, (s) => s);
  await pick(page, 'orders.memo');
  const view = await viewport(page);
  await card(page).locator('button[data-action="back-to-table"]').click();
  await frames(page);
  expect(await selection(page)).toEqual(['orders']);
  expect(await viewport(page)).toEqual(view);

  // (6) 다음 컬럼: memo 다음은 member_id, 그 패널의 다음 컬럼은 비활성
  await pick(page, 'orders.memo');
  await card(page).locator('button[data-action="next-column"]').click();
  await frames(page);
  expect(await selection(page)).toEqual(['orders.member_id']);
  await expect(card(page).locator('button[data-action="next-column"]')).toBeDisabled();
  await expect(card(page).locator('button[data-action="prev-column"]')).toBeEnabled();

  // (2) 논리 타입별 흐린 칸(흐린 칸도 입력 가능)
  for (const [dataType, unused] of [
    ['VARCHAR', ['precision', 'scale']],
    ['DECIMAL', ['length']],
    ['DATE', ['length', 'precision', 'scale']],
    ['MONEY', []],
  ] as const) {
    await loadVariant(page, memoType(dataType));
    await pick(page, 'orders.memo');
    for (const name of ['length', 'precision', 'scale']) {
      const input = fieldOf(page, name);
      if ((unused as readonly string[]).includes(name))
        await expect(input, `${dataType} ${name}`).toHaveAttribute('data-erd-unused', '');
      else await expect(input, `${dataType} ${name}`).not.toHaveAttribute('data-erd-unused');
    }
    if (unused[0]) {
      await fieldOf(page, unused[0]).fill('5');
      await expect(fieldOf(page, unused[0])).toHaveValue('5');
    }
  }

  // (7) 대상 DB oracle: 저장 타입 VARCHAR(120) Enter → dataType만 바뀜(길이 필드 100 그대로), DDL 타입 줄 VARCHAR2(100), "NULL 허용" 없음
  await mountS0(page);
  await frames(page);
  await loadVariant(page, (s) => ({ ...s, target: 'oracle' }));
  await pick(page, 'orders.memo');
  before = await changes(page);
  await fieldOf(page, 'dataType').fill('VARCHAR(120)');
  await fieldOf(page, 'dataType').press('Enter');
  await frames(page);
  expect(column(await model(page), 'orders.memo')).toMatchObject({
    dataType: 'VARCHAR(120)',
    length: 100,
  });
  expect((await changes(page)) - before).toBe(1);
  const ddl = card(page).locator('[data-erd-ddl-type]');
  await expect(ddl).toHaveText(`${L.ddlType}: VARCHAR2(100)`);
  await ddl.scrollIntoViewIfNeeded();
  expect(inside(await boxOf(ddl), await boxOf(card(page)))).toBe(true);
  await expect(card(page)).not.toContainText(L.nullable);
});

test('AC-TED-017 [F-42] 테이블 패널: 컬럼 목록 누름·Alt+방향키·끌어 놓기, 추가 단추, 색 견본·접기·그룹', async ({
  harness: page,
}) => {
  await mountS0(page);
  await frames(page);
  await loadVariant(page, withNote);
  await pick(page, 'orders');
  const options = card(page).locator('[role="listbox"] [role="option"]');
  const optionOf = (id: string) => card(page).locator(`[role="option"][data-erd-column="${id}"]`);
  // (1) 항목 4개(표시 순서)와 글자, 섹션 제목, 목록·항목 기하
  await expect(options).toHaveCount(4);
  expect(
    await options.evaluateAll((all) => all.map((o) => o.getAttribute('data-erd-column'))),
  ).toEqual(['orders.order_id', 'orders.memo', 'orders.member_id', 'orders.note']);
  expect(
    await options.evaluateAll((all) =>
      all.map((o) =>
        ['key', 'name', 'type', 'nn'].map((p) => o.querySelector(`[data-erd-${p}]`)?.textContent),
      ),
    ),
  ).toEqual([
    ['PK', 'order_id', 'INT', 'NN'],
    ['', 'memo', 'VARCHAR(100)', ''],
    ['FK', 'member_id', 'INT', 'NN'],
    ['', 'note', 'VARCHAR(10)', ''],
  ]);
  expect(await headings(page)).toEqual(['이름', '모양', '설명', '주제 영역', '컬럼 4']);
  // 컬럼 목록은 맨 아래라 본문을 내려서 본다
  await card(page).locator('[role="listbox"]').scrollIntoViewIfNeeded();
  const cardBox = await boxOf(card(page));
  const listBox = await boxOf(card(page).locator('[role="listbox"]'));
  expect(inside(listBox, cardBox)).toBe(true);
  let lastY = -1;
  for (let i = 0; i < 4; i++) {
    const b = await boxOf(options.nth(i));
    expect(b.height).toBeGreaterThanOrEqual(24);
    expect(inside(b, listBox)).toBe(true);
    expect(b.y).toBeGreaterThan(lastY);
    lastY = b.y;
  }

  // (2) memo 항목 누름: 선택 orders.memo, 화면 그대로
  const view = await viewport(page);
  await optionOf('orders.memo').click();
  await frames(page);
  expect(await selection(page)).toEqual(['orders.memo']);
  expect(await viewport(page)).toEqual(view);

  // (3) note 항목에서 Alt+ArrowUp: moveColumn 하나(note가 member_id 위로), 초점은 note 항목에 남음
  await loadVariant(page, (s) => s);
  await pick(page, 'orders');
  let before = await changes(page);
  await optionOf('orders.note').focus();
  await page.keyboard.press('Alt+ArrowUp');
  await frames(page);
  expect(order(await model(page), 'orders')).toEqual(['order_id', 'memo', 'note', 'member_id']);
  expect((await changes(page)) - before).toBe(1);
  await expect(optionOf('orders.note')).toBeFocused();

  // (4) note를 끌어 키 영역 order_id 위에 놓으면 명령 없음, (5) memo 위에 놓으면 moveColumn 하나
  await mountS0(page);
  await frames(page);
  await loadVariant(page, withNote);
  await pick(page, 'orders');
  const json = await page.evaluate(() => window.erdUiParts.editor().serialize('json'));
  before = await changes(page);
  await optionOf('orders.note').dragTo(optionOf('orders.order_id'));
  await frames(page);
  expect(await page.evaluate(() => window.erdUiParts.editor().serialize('json'))).toBe(json);
  await optionOf('orders.note').dragTo(optionOf('orders.memo'));
  await frames(page);
  expect(order(await model(page), 'orders')).toEqual(['order_id', 'note', 'memo', 'member_id']);
  expect((await changes(page)) - before).toBe(1);

  // (6) 추가 단추: 새 컬럼(column_1)이 생기고 칸 편집기가 그 이름 칸에 열림
  await pick(page, 'orders');
  await card(page).locator('button[data-action="add-column"]').click();
  await frames(page);
  expect(column(await model(page), 'orders.column_1')).toMatchObject({
    physicalName: 'column_1',
    dataType: 'VARCHAR',
    length: 255,
  });
  // [MODIFY, §D.2] SPEC-EDIT-001 REQ-EDIT-013·015: column_1을 고른 편집기, Escape는 새 컬럼을 버린다(기록 없음)
  await expect(page.locator('[data-erd-part="inlineEditor"] input')).toHaveValue('column_1');
  await page.keyboard.press('Escape');
  await frames(page);
  expect(column(await model(page), 'orders.column_1')).toBeUndefined();

  // (7) 색 견본 12개(각 24×24 이상, 카드 안, 두 줄 이상으로 감김), 접기 하나, 그룹 선택이 그룹 이름을 보임
  await mountS0(page);
  await frames(page);
  await loadVariant(page, (s) => ({ ...withNote(s), groups: [{ id: 'g1', name: '묶음' }] }));
  await pick(page, 'orders');
  const appearance = card(page).locator('[data-erd-section="appearance"]');
  const swatches = appearance.locator('button[data-erd-swatch]');
  await expect(swatches).toHaveCount(12);
  await swatches.last().scrollIntoViewIfNeeded();
  const card7 = await boxOf(card(page));
  const tops = new Set<number>();
  for (let i = 0; i < 12; i++) {
    const b = await boxOf(swatches.nth(i));
    expect(b.width).toBeGreaterThanOrEqual(24);
    expect(b.height).toBeGreaterThanOrEqual(24);
    expect(inside(b, card7)).toBe(true);
    tops.add(Math.round(b.y));
  }
  expect(tops.size).toBeGreaterThanOrEqual(2);
  before = await changes(page);
  await appearance.locator('[data-field="collapsed"]').check();
  await frames(page);
  expect((await model(page)).tables.find((t) => t.id === 'orders')?.collapsed).toBe(true);
  expect((await changes(page)) - before).toBe(1);
  const group = appearance.locator('[data-field="groupId"]');
  expect(await group.locator('option').allTextContents()).toEqual([L.groupNone, '묶음']);
  await group.scrollIntoViewIfNeeded();
  expect(inside(await boxOf(group), await boxOf(card(page)))).toBe(true);
});

/** 색 필드(data-field=name)의 이름 글자 아래 끝과 견본 줄 위 끝 사이 간격(CSS px) */
const swatchGap = (page: Page, name: string): Promise<number> =>
  card(page)
    .locator(`[data-field="${name}"]`)
    .evaluate((input) => {
      const name = input.closest('label')?.querySelector('span');
      const row = input.closest('[data-erd-color]')?.querySelector('[data-erd-swatches]');
      if (!name || !row) throw new Error('no swatch row');
      return row.getBoundingClientRect().top - name.getBoundingClientRect().bottom;
    });

test('AC-EDIT-022 견본 줄은 이름 바로 아래(겹치지 않고 10px 안)', async ({ harness: page }) => {
  // (1) S0 member 테이블 카드의 색 필드
  await mountS0(page);
  await frames(page);
  await page.evaluate(() => window.erdUiParts.select('member'));
  await frames(page);
  expect(Math.abs((await swatchGap(page, 'color')) - 5)).toBeLessThanOrEqual(5);
  // (2) G0 g1 그룹 카드의 테두리 색·바탕 색
  await mountS0(page, { schema: 'g0' });
  await frames(page);
  await page.evaluate(() => window.erdUiParts.select('g1'));
  await frames(page);
  for (const name of ['color', 'fill']) {
    expect(Math.abs((await swatchGap(page, name)) - 5), name).toBeLessThanOrEqual(5);
  }
  // (3) 속성 패널 밖(캔버스 메뉴 팔레트·꾸밈 팝업)의 견본 줄은 그대로: 같은 모양의 라벨 다음 견본 줄도 위 여백 0
  const outside = await page.evaluate(() => {
    const part = document.querySelector('[data-erd-part="contextMenu"]') ?? document.body;
    const box = document.createElement('div');
    box.setAttribute('data-erd-style-pop', '');
    const label = document.createElement('label');
    const row = document.createElement('div');
    row.setAttribute('data-erd-swatches', '');
    box.append(label, row);
    part.append(box);
    const margin = getComputedStyle(row).marginTop;
    box.remove();
    return margin;
  });
  expect(outside).toBe('0px');
});
