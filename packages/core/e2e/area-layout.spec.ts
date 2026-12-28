// SPEC-AREA-001 M2 — 영역 탭의 자리 읽기·편집 브라우저 시험(AC-AREA-005 (가), 006, 009, 010, 011 그룹 끌기).
// M3 — 바깥 관계 숨김·"바깥 관계 N" 표시(AC-AREA-012 (1)(2)(4), 겹침 사각형 수).
// 에디터는 support/ui-m3-harness.ts(window.erdUiParts)가 실제 WebGL2 엔진과 내장 UI로 A0·A0g(test/support/area-schema.ts)를 불러 만든다.
// 탭은 공개 setView({ subjectAreaId })로 바꾼다(탭 띠 UI는 M4). 조작은 마우스·키보드 입력이고, 하네스로는 불러오기와 결과 읽기만 한다.
// 실행 취소 단계는 change 알림 중 cause 'command'의 수(commandSteps)로만 잰다. 기능 표면표 꼬리표 [F-59]는 M6 표 게이트에서 단다.
import type { Page } from '@playwright/test';
import type { Schema, SubjectArea } from '../src/model/types.js';
import { HEADER_HEIGHT } from '../src/render/render-data/index.js';
import { fitBounds } from '../src/render/view.js';
import { LABELS as L } from '../src/ui/labels.js';
import { a0Worst } from '../test/support/area-schema.js';
import { expect, test } from './support/fixtures.js';

type MountOptions = Parameters<Window['erdUiParts']['mount']>[0];
type Box = { left: number; top: number; right: number; bottom: number };
type Pt = { x: number; y: number };

test.use({ viewport: { width: 1400, height: 900 } });

const mount = (page: Page, options: MountOptions = {}) =>
  page.evaluate((o) => window.erdUiParts.mount(o), {
    fill: true,
    schema: 'a0',
    center: [300, 200],
    snap: false,
    ...options,
  } as MountOptions);
const frames = (page: Page, n = 3) =>
  page.evaluate(async (count) => {
    for (let k = 0; k < count; k++) await new Promise((r) => requestAnimationFrame(() => r(null)));
  }, n);
const setTab = async (page: Page, area: string | null) => {
  const r = await page.evaluate(
    (a) => window.erdUiParts.editor().setView({ subjectAreaId: a }),
    area,
  );
  expect(r).toEqual({ ok: true });
  await frames(page);
};
const model = (page: Page): Promise<Schema> => page.evaluate(() => window.erdUiParts.model());
const steps = (page: Page): Promise<number> =>
  page.evaluate(() => window.erdUiParts.commandSteps());
const areaOf = async (page: Page, id: string): Promise<SubjectArea> =>
  (await model(page)).subjectAreas.find((a) => a.id === id) as SubjectArea;
const positionOf = async (page: Page, id: string) =>
  (await model(page)).tables.find((t) => t.id === id)?.position;
const tableRect = async (page: Page, id: string): Promise<Box> => {
  const r = await page.evaluate((x) => window.erdUiParts.tableRect(x), id);
  if (!r) throw new Error(`no table ${id}`);
  return r;
};
const groupRect = async (page: Page, id: string): Promise<Box> => {
  const r = await page.evaluate((x) => window.erdUiParts.groupRect(x), id);
  if (!r) throw new Error(`no group ${id}`);
  return r;
};
const worldPoint = (page: Page, x: number, y: number): Promise<Pt> =>
  page.evaluate(([a, b]) => window.erdUiParts.worldPoint(a as number, b as number), [
    x,
    y,
  ] as const);
/** 테이블 머리(헤더 높이 28 안) 가운데 */
const headPoint = async (page: Page, id: string): Promise<Pt> => {
  const r = await tableRect(page, id);
  return { x: (r.left + r.right) / 2, y: r.top + 10 };
};
async function dragBy(page: Page, from: Pt, dx: number, dy: number): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + dx / 2, from.y + dy / 2, { steps: 4 });
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 4 });
  await page.mouse.up();
  await frames(page);
}
async function click(page: Page, at: Pt, button: 'left' | 'right' = 'left'): Promise<void> {
  await page.mouse.click(at.x, at.y, { button });
  await frames(page);
}
const part = (page: Page, name: string) => page.locator(`[data-erd-part="${name}"]`);
/** 아래 편집 도구 막대 단추에 초점을 두고 Enter(SPEC-CANVAS-001 M4: 테이블 추가는 화면 가운데에 만든다) */
const barEnter = async (page: Page, label: string): Promise<void> => {
  await part(page, 'editTools').locator(`[aria-label="${label}"]`).focus();
  await page.keyboard.press('Enter');
};
const menu = (page: Page) => page.locator('[data-erd-menu]');

test('AC-AREA-005 자리 읽기', async ({ harness: page }) => {
  // 화면 이동은 바로 끝난다(playwright.config.ts reducedMotion: 'reduce')
  await mount(page);
  await setTab(page, 'a1');
  // orders 사각형 왼쪽 위가 월드 (40,40)
  const orders = await tableRect(page, 'orders');
  const at = await worldPoint(page, 40, 40);
  expect(Math.abs(orders.left - at.x)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(orders.top - at.y)).toBeLessThanOrEqual(0.5);
  // 내용 범위는 소속 상자를 담고 member(0,0)를 담지 않는다(왼쪽 위 = orders 탭 자리)
  const bounds = await page.evaluate(() => window.erdUiParts.editor().getContentBounds());
  expect(bounds).not.toBeNull();
  expect([bounds?.x, bounds?.y]).toEqual([40, 40]);
  // fitAll 뒤 화면 = 그 내용 범위를 보기 여백 안 24 px 여백(FIT_PADDING)으로 맞춘 값
  const fit = await page.evaluate(() => {
    const e = window.erdUiParts.editor();
    e.fitAll();
    const c = (
      window.erdUiParts.host().querySelector('canvas') as HTMLCanvasElement
    ).getBoundingClientRect();
    return { v: e.getViewport(), insets: e.getViewInsets(), w: c.width, h: c.height };
  });
  const b = bounds as NonNullable<typeof bounds>;
  const expected = fitBounds({ x: b.x, y: b.y, w: b.width, h: b.height }, fit.w, fit.h, fit.insets);
  expect(fit.v.zoom).toBeCloseTo(expected.zoom, 6);
  expect(fit.v.x).toBeCloseTo(expected.x, 3);
  expect(fit.v.y).toBeCloseTo(expected.y, 3);
  // focusElement 뒤 월드 (40,260)의 order_item 상자가 캔버스 안에 다 보인다
  await page.evaluate(() => window.erdUiParts.editor().setViewport({ x: 3000, y: 3000, zoom: 1 }));
  expect(await page.evaluate(() => window.erdUiParts.editor().focusElement('order_item'))).toBe(
    true,
  );
  await frames(page);
  const canvas = await page.evaluate(() => {
    const c = (
      window.erdUiParts.host().querySelector('canvas') as HTMLCanvasElement
    ).getBoundingClientRect();
    return { left: c.left, top: c.top, right: c.right, bottom: c.bottom };
  });
  const item = await tableRect(page, 'order_item');
  const itemAt = await worldPoint(page, 40, 260);
  expect(Math.abs(item.left - itemAt.x)).toBeLessThanOrEqual(0.5);
  expect(item.left).toBeGreaterThanOrEqual(canvas.left);
  expect(item.top).toBeGreaterThanOrEqual(canvas.top);
  expect(item.right).toBeLessThanOrEqual(canvas.right);
  expect(item.bottom).toBeLessThanOrEqual(canvas.bottom);
  // orders만 고른 copySelection() 조각의 기준점이 (40,40)
  expect(await page.evaluate(() => window.erdUiParts.editor().focusElement('orders'))).toBe(true);
  const anchor = await page.evaluate(() => {
    const f = window.erdUiParts.editor().copySelection();
    return f ? (JSON.parse(f.json) as { anchor: unknown }).anchor : null;
  });
  expect(anchor).toEqual({ x: 40, y: 40 });
});

// SPEC-AREA-001 M6 design.md:387·:392: 꼬리표 [F-59]를 달고, 시작 상태는 불러오기로만 만든다 —
// (0)~(2)는 `@view area=a1`로 연 문서(a0a1), (3)은 "전체" 탭 문서(a0)를 따로 불러온다(띠를 누르면 처음 가는 탭이라 화면이 맞춰져
// 끌기 거리(화면 px)가 월드 100이 아니게 되므로 배율 1인 첫 화면에서 끈다). 단정은 그대로다
test('AC-AREA-006 [F-59] 탭 안 끌기', async ({ harness: page }) => {
  await mount(page, { schema: 'a0a1' });
  await frames(page);
  // (0) 월드 (310,10)은 orders 바탕 자리 상자 안이지만 탭에서는 빈 곳
  await click(page, await worldPoint(page, 310, 10));
  expect(await page.evaluate(() => window.erdUiParts.editor().getSelection())).toEqual([]);
  // (1) orders 머리줄을 (+100, 0) 끌어 놓는다
  const before = await steps(page);
  await dragBy(page, await headPoint(page, 'orders'), 100, 0);
  expect((await areaOf(page, 'a1')).positions?.['orders']).toEqual({ x: 140, y: 40 });
  expect(await positionOf(page, 'orders')).toEqual({ x: 300, y: 0 });
  expect(await steps(page)).toBe(before + 1);
  // (2) Ctrl+Z
  await page.keyboard.press('ControlOrMeta+Z');
  await frames(page);
  expect((await areaOf(page, 'a1')).positions?.['orders']).toEqual({ x: 40, y: 40 });
  // (3) "전체" 탭에서 orders를 (+100, 0) 끌기
  await mount(page);
  await frames(page);
  await dragBy(page, await headPoint(page, 'orders'), 100, 0);
  expect(await positionOf(page, 'orders')).toEqual({ x: 400, y: 0 });
  expect((await areaOf(page, 'a1')).positions?.['orders']).toEqual({ x: 40, y: 40 });
});

test('AC-AREA-009 자동 소속', async ({ harness: page }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await mount(page);
  await setTab(page, 'a1');
  // (1) 막대 "테이블 추가"
  const ids0 = (await model(page)).tables.map((t) => t.id);
  let k = await steps(page);
  await barEnter(page, L.addTable);
  await frames(page);
  let s = await model(page);
  const added = s.tables.find((t) => !ids0.includes(t.id));
  expect(added).toBeDefined();
  const a1 = s.subjectAreas.find((a) => a.id === 'a1') as SubjectArea;
  expect(a1.tableIds).toContain(added?.id);
  expect(a1.positions?.[added?.id as string]).toEqual(added?.position);
  expect(await steps(page)).toBe(k + 1);
  expect(await page.evaluate(() => window.erdUiParts.editor().undo())).toBe(true);
  s = await model(page);
  expect(s.tables.map((t) => t.id)).toEqual(ids0);
  expect((s.subjectAreas.find((a) => a.id === 'a1') as SubjectArea).tableIds).toEqual([
    'orders',
    'order_item',
  ]);

  // (2) "전체" 탭에서 member를 고르고 Mod+C, 탭 a1로 바꾸고 Mod+V
  await setTab(page, null);
  await click(page, await headPoint(page, 'member'));
  await page.keyboard.press('ControlOrMeta+C');
  await setTab(page, 'a1');
  await page.evaluate(() => window.erdUiParts.focusHost());
  k = await steps(page);
  await page.keyboard.press('ControlOrMeta+V');
  await frames(page);
  s = await model(page);
  const pasted = s.tables.find((t) => !ids0.includes(t.id));
  expect(pasted).toBeDefined();
  const a1b = s.subjectAreas.find((a) => a.id === 'a1') as SubjectArea;
  const a2b = s.subjectAreas.find((a) => a.id === 'a2') as SubjectArea;
  expect(a1b.tableIds).toContain(pasted?.id);
  expect(a1b.positions?.[pasted?.id as string]).toEqual(pasted?.position);
  expect(a2b.tableIds).toEqual(['member']);
  expect(await steps(page)).toBe(k + 1);
  expect(await page.evaluate(() => window.erdUiParts.editor().undo())).toBe(true);
  s = await model(page);
  expect(s.tables.map((t) => t.id)).toEqual(ids0);
  expect((s.subjectAreas.find((a) => a.id === 'a1') as SubjectArea).tableIds).toEqual([
    'orders',
    'order_item',
  ]);

  // (3) load: A0 글에 테이블 줄 하나를 더한 글 → 새 테이블은 어느 영역에도 들지 않는다
  const text = await page.evaluate(() => window.erdUiParts.editor().serialize('erd'));
  const more: string = text.replace(
    'table member {',
    'table extra {\n  extra_id BIGINT [pk]\n}\ntable member {',
  );
  const loaded = await page.evaluate(
    (t: string) => window.erdUiParts.editor().load({ format: 'erd', text: t }),
    more,
  );
  expect(loaded.ok).toBe(true);
  s = await model(page);
  expect(s.tables.some((t) => t.id === 'extra')).toBe(true);
  for (const area of s.subjectAreas) expect(area.tableIds).not.toContain('extra');
});

test('AC-AREA-010 지우기', async ({ harness: page }) => {
  // (1) 탭 a1에서 orders를 고르고 Delete → 그 탭에서만 빠진다
  await mount(page);
  await setTab(page, 'a1');
  await click(page, await headPoint(page, 'orders'));
  let k = await steps(page);
  await page.keyboard.press('Delete');
  await frames(page);
  let s = await model(page);
  expect(s.tables.some((t) => t.id === 'orders')).toBe(true);
  let a1 = s.subjectAreas.find((a) => a.id === 'a1') as SubjectArea;
  expect(a1.tableIds).toEqual(['order_item']);
  expect(Object.hasOwn(a1.positions ?? {}, 'orders')).toBe(false);
  expect(await page.evaluate(() => window.erdUiParts.editor().getElementRect('orders'))).toBeNull();
  expect(await steps(page)).toBe(k + 1);

  // (2) 따로: orders 메뉴 "모델에서 지우기"
  await mount(page);
  await setTab(page, 'a1');
  k = await steps(page);
  await click(page, await headPoint(page, 'orders'), 'right');
  await expect(menu(page)).toBeVisible();
  await expect(menu(page).locator('[role="menuitem"]', { hasText: L.removeFromTab })).toBeVisible();
  await menu(page).locator('[role="menuitem"]', { hasText: L.deleteFromModel }).click();
  await frames(page);
  s = await model(page);
  expect(s.tables.some((t) => t.id === 'orders')).toBe(false);
  expect(s.relationships.map((r) => r.id)).toEqual(['r3']);
  expect(await steps(page)).toBe(k + 1);

  // (3) 따로: orders와 관계 r2를 함께 고르고 Delete → orders는 a1에서만 빠지고 r2는 모델에서 지워짐, 한 단계
  await mount(page);
  await setTab(page, 'a1');
  await click(page, await headPoint(page, 'orders'));
  const line = await page.evaluate(() => window.erdUiParts.relationshipPoint('r2', 'middle'));
  expect(line).not.toBeNull();
  await page.keyboard.down('Shift');
  await click(page, line as Pt);
  await page.keyboard.up('Shift');
  expect(
    [...(await page.evaluate(() => window.erdUiParts.editor().getSelection()))].sort(),
  ).toEqual(['orders', 'r2']);
  k = await steps(page);
  await page.keyboard.press('Delete');
  await frames(page);
  s = await model(page);
  expect(s.tables.some((t) => t.id === 'orders')).toBe(true);
  expect(s.relationships.some((r) => r.id === 'r2')).toBe(false);
  a1 = s.subjectAreas.find((a) => a.id === 'a1') as SubjectArea;
  expect(a1.tableIds).toEqual(['order_item']);
  expect(await steps(page)).toBe(k + 1);

  // (4) 따로: "전체" 탭에서 coupon을 고르고 Delete → 모델에서 없어진다
  await mount(page);
  await click(page, await headPoint(page, 'coupon'));
  await page.keyboard.press('Delete');
  await frames(page);
  expect((await model(page)).tables.some((t) => t.id === 'coupon')).toBe(false);
});

/** 캔버스 프레임(readFrame)에서 페이지 사각형 안의 글자 픽셀 수: 캔버스 오른쪽 가운데 바탕 픽셀과 채널 차이가 40을 넘는 점. DPR 1 */
const inkIn = (page: Page, box: Box) =>
  page.evaluate((b) => {
    const frame = window.erdUiParts.editor().readFrame();
    const c = (
      window.erdUiParts.host().querySelector('canvas') as HTMLCanvasElement
    ).getBoundingClientRect();
    if (!frame) throw new Error('no frame');
    const at = (x: number, y: number): number => (y * frame.width + x) * 4;
    const bg = at(frame.width - 4, Math.floor(frame.height / 2));
    let ink = 0;
    for (let y = Math.ceil(b.top - c.top); y < b.bottom - c.top; y++) {
      for (let x = Math.ceil(b.left - c.left); x < b.right - c.left; x++) {
        const i = at(x, y);
        for (let k = 0; k < 3; k++) {
          if (Math.abs((frame.data[i + k] ?? 0) - (frame.data[bg + k] ?? 0)) > 40) {
            ink++;
            break;
          }
        }
      }
    }
    return ink;
  }, box);
const drawn = (page: Page): Promise<string[]> =>
  page.evaluate(() => window.erdUiParts.drawnRelationships());
const marker = (page: Page, id: string) =>
  page.evaluate((x) => window.erdUiParts.outsideMarker(x), id);
const labelGlyphs = (page: Page, id: string): Promise<string> =>
  page.evaluate((x) => window.erdUiParts.glyphText(x, 'label'), id);

// SPEC-AREA-001 M6 design.md:392: [F-60] 시험은 탭 a1을 `@view area=a1`로 연 문서(a0a1)를 불러와 시작하고, "전체" 탭은 띠를 눌러 바꾼다
test('AC-AREA-012 [F-60] 바깥 관계 표시', async ({ harness: page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mount(page, { schema: 'a0a1' });
  await frames(page);
  // (1) 그려진 관계는 r2 하나
  expect(await drawn(page)).toEqual(['r2']);
  // (2) orders 머리줄 오른쪽에 "바깥 관계 2", order_item에 "바깥 관계 1": 글자 인스턴스와 프레임 픽셀
  const orders = await tableRect(page, 'orders');
  const mo = await marker(page, 'orders');
  const mi = await marker(page, 'order_item');
  expect(mo?.text).toBe('바깥 관계 2');
  expect(mi?.text).toBe('바깥 관계 1');
  // 불러온 첫 화면은 숫자 글리프가 아틀라스에 드는 데 프레임이 더 걸릴 수 있어 같은 기대값을 기다린다(SPEC-AREA-001 M6)
  await expect
    .poll(async () => (await labelGlyphs(page, 'orders')).replace(/\s/g, ''))
    .toBe('바깥관계2');
  await expect
    .poll(async () => (await labelGlyphs(page, 'order_item')).replace(/\s/g, ''))
    .toBe('바깥관계1');
  const m = mo as NonNullable<typeof mo>;
  // 자리: 상자 오른쪽 끝 + 6(월드), 머리줄 띠(HEADER_HEIGHT) 안
  const zoom = (await page.evaluate(() => window.erdUiParts.editor().getViewport())).zoom;
  expect(m.left - orders.right).toBeCloseTo(6 * zoom, 3);
  expect(Math.abs(m.top - orders.top)).toBeLessThanOrEqual(0.5);
  expect(m.bottom - m.top).toBeCloseTo(HEADER_HEIGHT * zoom, 3);
  expect(await inkIn(page, m)).toBeGreaterThan(20);
  expect(await inkIn(page, mi as NonNullable<typeof mi>)).toBeGreaterThan(20);
  // 표시 위 누름은 선택을 바꾸지 않는다
  expect(await page.evaluate(() => window.erdUiParts.editor().getSelection())).toEqual([]);
  await click(page, { x: (m.left + m.right) / 2, y: (m.top + m.bottom) / 2 });
  expect(await page.evaluate(() => window.erdUiParts.editor().getSelection())).toEqual([]);
  // (3) 겹침 사각형 수는 두 프레임에서 같다(그리기 호출은 area-budget.test.ts)
  const overlayTab = (await page.evaluate(() => window.erdUiParts.overlayRects())).length;
  // (4) "전체" 탭(띠를 누름): 표시 없음, 관계 넷
  await page
    .locator('[data-erd-area-strip]')
    .getByRole('tab', { name: L.areaAll, exact: true })
    .click();
  await frames(page);
  expect(
    await page.evaluate(() => window.erdUiParts.editor().getView().subjectAreaId ?? null),
  ).toBeNull();
  expect(await drawn(page)).toEqual(['r1', 'r2', 'r3', 'r4']);
  for (const id of ['member', 'orders', 'order_item', 'product', 'coupon']) {
    expect(await marker(page, id), id).toBeNull();
    expect(await labelGlyphs(page, id), id).toBe('');
  }
  const overlayAll = (await page.evaluate(() => window.erdUiParts.overlayRects())).length;
  expect(overlayTab).toBe(overlayAll);
  expect(overlayTab).toBeLessThanOrEqual(16);
});

test('AC-AREA-011 그룹 끌기', async ({ harness: page }) => {
  await mount(page, { schema: 'a0g' });
  await setTab(page, 'a1');
  // g1 상자는 orders 탭 자리 상자만 감싼다
  const g1 = await groupRect(page, 'g1');
  const orders = await tableRect(page, 'orders');
  expect(g1.left).toBeLessThan(orders.left);
  expect(g1.right).toBeGreaterThan(orders.right);
  expect(await page.evaluate(() => window.erdUiParts.groupRect('g2'))).toBeNull();
  // g1 제목 띠를 (+50, 0) 끈다
  const k = await steps(page);
  await dragBy(page, { x: (g1.left + orders.left) / 2 + 2, y: g1.top + 6 }, 50, 0);
  expect((await areaOf(page, 'a1')).positions?.['orders']).toEqual({ x: 90, y: 40 });
  expect(await positionOf(page, 'member')).toEqual({ x: 0, y: 0 });
  expect(await steps(page)).toBe(k + 1);
});

// SPEC-AREA-001 M6 — AC-AREA-024 그리기 예산(REQ-AREA-024, design.md §5.2): 가장 무거운 프레임 = A0w(소속 30개가 바깥 관계를 가져 "바깥 관계 N"
// 표시, 접힌 그룹 g1 {w0, w1}) + 탭 a1 + 키보드 관계 초점. 그리기 호출 ≤ 12(GL 계측 래퍼 lastFrames), 겹침 사각형 ≤ 16(§5.2 최악 13은
// 기록값이라 판정은 ≤ 16만). 키보드 관계 초점은 실제 키(Tab·Enter)로 orders 안의 그려지는 관계 r2까지 간다
test('AC-AREA-024 겹침 사각형', async ({ harness: page }) => {
  await mount(page, { center: [600, 400] });
  const loaded = await page.evaluate(
    (t: string) => window.erdUiParts.editor().load({ format: 'json', text: t }),
    JSON.stringify(a0Worst()),
  );
  expect(loaded.ok).toBe(true);
  await setTab(page, 'a1');
  const s = await model(page);
  expect(s.groups.find((g) => g.id === 'g1')?.collapsed).toBe(true);
  expect((await marker(page, 'w5'))?.text).toBe('바깥 관계 1');
  expect((await marker(page, 'orders'))?.text).toBe('바깥 관계 2');
  // 키보드 관계 초점: 호스트 초점 → Tab으로 orders 테이블 → Enter로 안 → Tab으로 관계까지
  await page.evaluate(() => window.erdUiParts.focusHost());
  const focus = () => page.evaluate(() => window.erdUiParts.state().focus);
  for (let k = 0; k < 40 && (await focus()) !== 'table:orders:table'; k++) {
    await page.keyboard.press('Tab');
    await frames(page, 1);
  }
  expect(await focus()).toBe('table:orders:table');
  await page.keyboard.press('Enter');
  // 안쪽 차례는 컬럼 뒤 관계(모델 차례)다. 그려지는 관계 r2(orders→order_item)에 닿을 때까지 Tab
  for (let k = 0; k < 10 && (await focus()) !== 'relationship:r2:inner'; k++) {
    await page.keyboard.press('Tab');
    await frames(page, 1);
  }
  expect(await focus()).toBe('relationship:r2:inner');
  await frames(page, 4);
  const recent = await page.evaluate(() => window.erdUiParts.lastFrames(4));
  const overlay = (await page.evaluate(() => window.erdUiParts.overlayRects())).length;
  const draws = Math.max(...recent.map((f) => f.drawCalls));
  console.log(
    `[AC-AREA-024] draws=${draws} overlay=${overlay} ${JSON.stringify(recent.at(-1)?.byPipeline ?? {})}`,
  );
  expect(draws).toBeGreaterThan(0);
  expect(draws).toBeLessThanOrEqual(12);
  expect(overlay).toBeLessThanOrEqual(16);
});
