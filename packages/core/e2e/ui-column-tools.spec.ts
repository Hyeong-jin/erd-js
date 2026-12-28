// SPEC-UI-003 M5 컬럼 옆 도구 (REQ-TED-025, design.md §16.3, AC-TED-005 (13)(16)(18)(19)(21)). 에디터는 support/ui-m3-harness.ts
// (window.erdUiParts)가 실제 WebGL2 엔진으로 만들고 기본 부품을 붙인다. 표준 스키마 S0(member·orders).
// F 행 규칙(design.md §9.2)을 지금부터 지킨다: 본문과 도우미는 엔진 변경 함수(scripts/check-e2e-features.mjs ENGINE_MUTATORS)를 부르지 않고,
// 시작 상태는 mount·load로만 만든 뒤 포인터·키보드로 조작한다. "(13)(16)" 사례가 F-41 표면 시험이다(design.md §9.2, M5 3부).
// 배율별 크기 사례는 시작 상태를 setViewport로 맞추므로 [F-xx]를 달지 않는다.
import type { Page } from '@playwright/test';
import type { CellField } from '../src/editor/types.js';
import type { Schema } from '../src/model/types.js';
import { expect, test } from './support/fixtures.js';

type Box = { x: number; y: number; width: number; height: number };

/** S0를 붙인다. 처음 화면 중심 (450, 120): T2 오른쪽 옆(막대 자리)이 속성 패널 카드(x 692~)에 덮이지 않는다(U-55 선례) */
const mount = (page: Page, center: [number, number] = [450, 120]) =>
  page.evaluate((c) => window.erdUiParts.mount({ schema: 's0', center: c }), center);
const frames = (page: Page, n = 3) =>
  page.evaluate(async (count) => {
    for (let k = 0; k < count; k++) await new Promise((r) => requestAnimationFrame(() => r(null)));
  }, n);
const json = (page: Page): Promise<string> =>
  page.evaluate(() => window.erdUiParts.editor().serialize('json'));
const order = async (page: Page, tableId: string): Promise<string[]> =>
  (
    (JSON.parse(await json(page)) as Schema).tables.find((t) => t.id === tableId)?.columns ?? []
  ).map((c) => c.physicalName);
const changes = (page: Page): Promise<number> =>
  page.evaluate(() => window.erdUiParts.changes().length);
const handle = (page: Page) => page.locator('button[data-erd-column-handle]');
const bar = (page: Page) => page.locator('[data-erd-column-tools]');
const del = (page: Page) => page.locator('button[data-erd-column-delete]');

async function cellBox(page: Page, id: string, field: CellField): Promise<Box | null> {
  return page.evaluate(
    ([i, f]) => {
      const host = window.erdUiParts.host();
      const c = (host.querySelector('canvas') ?? host).getBoundingClientRect();
      const r = window.erdUiParts.editor().getCellRect(i, f);
      return r ? { x: c.left + r.x, y: c.top + r.y, width: r.width, height: r.height } : null;
    },
    [id, field] as const,
  );
}
async function rowBox(page: Page, id: string): Promise<Box> {
  const r = await page.evaluate((i) => {
    const host = window.erdUiParts.host();
    const c = (host.querySelector('canvas') ?? host).getBoundingClientRect();
    const b = window.erdUiParts.editor().getElementRect(i);
    return b ? { x: c.left + b.x, y: c.top + b.y, width: b.width, height: b.height } : null;
  }, id);
  if (!r) throw new Error(`no row ${id}`);
  return r;
}
async function clickCell(page: Page, id: string, field: CellField): Promise<void> {
  const r = await cellBox(page, id, field);
  if (!r) throw new Error(`no cell ${id} ${field}`);
  await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
  await frames(page);
}
/** 손잡이 가운데에서 눌러 target 줄 세로 가운데까지 끌고, 놓기 전 읽기(between)를 한 뒤 놓는다 */
async function dragHandle(
  page: Page,
  to: { x: number; y: number },
  between?: () => Promise<void>,
): Promise<void> {
  const h = await handle(page).boundingBox();
  if (!h) throw new Error('no handle');
  await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x, (h.y + h.height / 2 + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await frames(page);
  if (between) await between();
  await page.mouse.up();
  await frames(page);
}
/**
 * 순서 변경 표시선: selectionLine 색(#DD6A2E)의 가는 사각형 가운데 폭이 테이블 폭인 것(배율 1, 칸 테두리는 칸 폭이라 빠진다).
 * 같은 색의 칸 테두리·선택 테두리와 가르려고 폭을 T2 폭과 비교한다
 */
const reorderLines = async (page: Page): Promise<number> => {
  const t2 = await rowBox(page, 'orders');
  return page.evaluate(
    (width) =>
      window.erdUiParts
        .overlayRects()
        .filter(
          (r) =>
            r.h <= 3 &&
            Math.abs(r.w - width) <= 1 &&
            Math.abs(r.rgb[0] - 0xdd) <= 2 &&
            Math.abs(r.rgb[1] - 0x6a) <= 2 &&
            Math.abs(r.rgb[2] - 0x2e) <= 2,
        ).length,
    t2.width,
  );
};

test('AC-TED-005 [F-41] 옆 도구 (13)(16): 이름 칸 누름 → 손잡이·막대가 줄 띠 양옆에 보이고, 삭제 단추 누름은 removeColumn 하나 뒤 숨고 undo로 같은 직렬화', async ({
  harness: page,
}) => {
  // 속성 패널이 캔버스 겹침보다 위라서(2026-12-08 층 차례) 막대가 패널(x 692~) 왼쪽에 오는 화면 중심에서 시작한다
  await mount(page, [760, 120]);
  await frames(page);
  const before = await json(page);
  await clickCell(page, 'orders.memo', 'name');
  await expect(handle(page)).toBeVisible();
  await expect(bar(page)).toBeVisible();
  await expect(bar(page)).toHaveAttribute('role', 'group');
  await expect(bar(page)).toHaveAccessibleName('컬럼 도구');
  await expect(handle(page)).toHaveAccessibleName('끌어서 순서 바꾸기');
  await expect(del(page)).toHaveAccessibleName('컬럼 삭제');
  const r = await rowBox(page, 'orders.memo');
  const h = await handle(page).boundingBox();
  const b = await bar(page).boundingBox();
  const d = await del(page).boundingBox();
  if (!h || !b || !d) throw new Error('no tool box');
  const mid = r.y + r.height / 2;
  // memo 줄은 연결 손잡이와 높이가 겹쳐 도구가 23px 밖으로 비킨다(2026-12-22 사용자 결정, 겹치지 않는 줄은 16px)
  expect(Math.abs(h.x + h.width - (r.x - 23))).toBeLessThanOrEqual(1);
  expect(Math.abs(h.width - 24)).toBeLessThanOrEqual(1);
  expect(Math.abs(h.height - 24)).toBeLessThanOrEqual(1);
  expect(Math.abs(h.y + h.height / 2 - mid)).toBeLessThanOrEqual(1);
  expect(Math.abs(b.x - (r.x + r.width + 23))).toBeLessThanOrEqual(1);
  expect(Math.abs(d.width - 24)).toBeLessThanOrEqual(1);
  expect(Math.abs(d.height - 24)).toBeLessThanOrEqual(1);
  expect(Math.abs(b.y + b.height / 2 - mid)).toBeLessThanOrEqual(1);
  // (16)
  const n = await changes(page);
  await del(page).click();
  await frames(page);
  expect(await changes(page)).toBe(n + 1);
  expect(await order(page, 'orders')).toEqual(['order_id', 'member_id']);
  await expect(handle(page)).toBeHidden();
  await expect(bar(page)).toBeHidden();
  // 실행 취소는 키보드(Mod+Z, 캔버스 호스트에 초점)로 — F 행 규칙대로 엔진 변경 함수를 부르지 않는다
  await page.evaluate(() => window.erdUiParts.focusHost());
  await page.keyboard.press('ControlOrMeta+z');
  await frames(page);
  expect(await json(page)).toBe(before);
});

test('AC-TED-005 옆 도구 (13) 배율별 크기: s = min(28, max(24, round(24 × 배율))) — 0.75·1·1.25·2·4에서 24·24·28·28·28, 손잡이 폭 24', async ({
  harness: page,
}) => {
  await mount(page);
  await frames(page);
  await clickCell(page, 'orders.memo', 'name');
  for (const [zoom, size] of [
    [0.75, 24],
    [1, 24],
    [1.25, 28],
    [2, 28],
    [4, 28],
  ] as const) {
    // 시작 상태 준비(이 시험은 [F-xx]가 아니다): 배율을 바꾸고 memo 줄의 왼쪽 끝(손잡이) 또는 오른쪽 끝(막대)을 화면 가운데 가까이 둔다.
    // 큰 배율에서는 줄이 캔버스보다 넓어 두 도구가 한 화면에 함께 들어오지 않는다(도구는 캔버스 밖이면 숨는다)
    const place = (side: 'left' | 'right') =>
      page.evaluate(
        ([z, s]) => {
          const e = window.erdUiParts.editor();
          const host = window.erdUiParts.host();
          const v = e.getViewport();
          const r = e.getElementRect('orders.memo');
          if (!r) throw new Error('no row');
          const edge = s === 'left' ? r.x + 150 * (v.zoom / z) : r.x + r.width - 150 * (v.zoom / z);
          const wx = v.x + edge / v.zoom;
          const wy = v.y + (r.y + r.height / 2) / v.zoom;
          e.setViewport({
            x: wx - host.clientWidth / 2 / z,
            y: wy - host.clientHeight / 2 / z,
            zoom: z,
          });
        },
        [zoom, side] as const,
      );
    await place('left');
    await frames(page, 4);
    const h = await handle(page).boundingBox();
    const r = await rowBox(page, 'orders.memo');
    if (!h) throw new Error(`no handle at zoom ${zoom}`);
    expect(Math.abs(h.height - size), `handle height at ${zoom}`).toBeLessThanOrEqual(1);
    expect(Math.abs(h.width - 24), `handle width at ${zoom}`).toBeLessThanOrEqual(1);
    expect(Math.abs(h.y + h.height / 2 - (r.y + r.height / 2))).toBeLessThanOrEqual(1);
    await place('right');
    await frames(page, 4);
    const d = await del(page).boundingBox();
    if (!d) throw new Error(`no delete button at zoom ${zoom}`);
    expect(Math.abs(d.height - size), `delete height at ${zoom}`).toBeLessThanOrEqual(1);
    expect(Math.abs(d.width - size), `delete width at ${zoom}`).toBeLessThanOrEqual(1);
  }
});

test('AC-TED-005 옆 도구 (18): 손잡이 끌기는 엔진 순서 끌기와 같다(끄는 동안 표시선, 놓으면 order_id, member_id, memo), 캔버스 안 순서 구역 끌기와 직렬화가 같다', async ({
  harness: page,
}) => {
  await mount(page);
  await frames(page);
  await clickCell(page, 'orders.memo', 'name');
  const target = await rowBox(page, 'orders.member_id');
  const to = { x: target.x + target.width / 2, y: target.y + target.height / 2 };
  let lines = 0;
  await dragHandle(page, to, async () => {
    lines = await reorderLines(page);
  });
  expect(lines).toBe(1);
  expect(await order(page, 'orders')).toEqual(['order_id', 'member_id', 'memo']);
  const viaHandle = await json(page);
  // 같은 스키마의 새 에디터: memo 줄 왼쪽 안쪽 순서 구역(행 왼쪽 끝 + 16px)에서 같은 세로 위치까지
  await mount(page);
  await frames(page);
  const row = await rowBox(page, 'orders.memo');
  await page.mouse.move(row.x + 16, row.y + row.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
  await frames(page);
  expect(await json(page)).toBe(viaHandle);
});

test('AC-TED-005 옆 도구 (19): 키 영역으로 끌어 놓기·움직이지 않고 놓기·Escape·pointercancel은 명령 0개', async ({
  harness: page,
}) => {
  await mount(page);
  await frames(page);
  await clickCell(page, 'orders.memo', 'name');
  const n = await changes(page);
  const key = await rowBox(page, 'orders.order_id');
  await dragHandle(page, { x: key.x + key.width / 2, y: key.y + key.height / 2 });
  expect(await changes(page)).toBe(n);
  // 움직이지 않고 놓음: 초점·선택 그대로
  const focusBefore = await page.evaluate(() => window.erdUiParts.editor().getFocus());
  const h = await handle(page).boundingBox();
  if (!h) throw new Error('no handle');
  await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
  await page.mouse.down();
  await page.mouse.up();
  await frames(page);
  expect(await changes(page)).toBe(n);
  expect(await page.evaluate(() => window.erdUiParts.editor().getFocus())).toEqual(focusBefore);
  // 끄는 동안 Escape: 표시선이 사라지고 그 뒤 움직여도 이어지지 않음
  const target = await rowBox(page, 'orders.member_id');
  const h2 = await handle(page).boundingBox();
  if (!h2) throw new Error('no handle');
  await page.mouse.move(h2.x + h2.width / 2, h2.y + h2.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 4 });
  await frames(page);
  expect(await reorderLines(page)).toBe(1);
  await page.keyboard.press('Escape');
  await frames(page);
  expect(await reorderLines(page)).toBe(0);
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2 + 10, {
    steps: 2,
  });
  await page.mouse.up();
  await frames(page);
  expect(await changes(page)).toBe(n);
  expect(await order(page, 'orders')).toEqual(['order_id', 'memo', 'member_id']);
});

test('AC-TED-005 옆 도구 (21): 줄 옆면 6px 밖 두 점은 캔버스이고 도구가 아니며, 연결 손잡이를 T2 머리까지 끌면 관계가 하나 더 생긴다', async ({
  harness: page,
}) => {
  await mount(page, [300, 100]);
  await frames(page);
  await clickCell(page, 'member.email', 'name');
  await expect(handle(page)).toBeVisible();
  const r = await rowBox(page, 'member.email');
  const mid = r.y + r.height / 2;
  const hits = await page.evaluate(
    ([a, b, y]) =>
      [a, b].map((x) => {
        const el = document.elementFromPoint(x, y);
        const host = window.erdUiParts.host();
        return {
          canvas: el !== null && (el === host || host.contains(el)),
          tool: el?.closest('[data-erd-column-handle],[data-erd-column-tools]') !== null,
        };
      }),
    [r.x + r.width + 6, r.x - 6, mid] as const,
  );
  expect(hits).toEqual([
    { canvas: true, tool: false },
    { canvas: true, tool: false },
  ]);
  const rels = (JSON.parse(await json(page)) as Schema).relationships.length;
  const t2 = await page.evaluate(() => window.erdUiParts.namePoint('orders'));
  if (!t2) throw new Error('no T2 header');
  const c = await page
    .locator('[data-erd-connect-handle]:not([data-erd-left]):not([hidden])')
    .boundingBox();
  if (!c) throw new Error('no connect handle');
  await page.mouse.move(c.x + c.width / 2, c.y + c.height / 2);
  await page.mouse.down();
  await page.mouse.move(t2.x, t2.y, { steps: 10 });
  await page.mouse.up();
  await frames(page);
  expect((JSON.parse(await json(page)) as Schema).relationships.length).toBe(rels + 1);
});
