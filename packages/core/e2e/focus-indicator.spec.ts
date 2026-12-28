// SPEC-VIEW-001 M5 — 포커스와 선택 나누기 브라우저 시험 (AC-VIEW-020~024, design.md §7).
// 에디터는 support/ui-m3-harness.ts(window.erdUiParts)가 실제 WebGL2 엔진으로 만들고 기본 부품을 붙인다. 루트는 fill(1280×800 창 전체).
// 제목의 [F-49]는 하네스 focusHost(DOM 초점)와 키 입력만 쓰는 "AC-VIEW-020 [F-49] 키보드 포커스 모양" 하나에만 단다(plan.md §F M5).
// 꼬리표 없는 시험은 시작 상태를 공개 API(setFocus 등)로 맞출 수 있다. 픽셀은 화면 사진에서 읽고 채널마다 ±2를 허용한다.
// 시험 ID 대응(acceptance.md): T1 = member, T2 = orders, email = member.email, r1 = member → orders.
import type { Page } from '@playwright/test';
import { cellRingLeft } from '../src/interaction/cell-ring.js';
import { DARK_THEME, LIGHT_THEME } from '../src/render/theme.js';
import { expect, test } from './support/fixtures.js';
import { decodePng, type RgbaImage } from './support/png.js';

type MountOptions = Parameters<Window['erdUiParts']['mount']>[0];
type Rgb = [number, number, number];
type Mode = 'light' | 'dark';

const to255 = (c: readonly number[]): Rgb => c.slice(0, 3).map((v) => Math.round(v * 255)) as Rgb;
const COLORS = {
  light: { focus: to255(LIGHT_THEME.focus), selection: to255(LIGHT_THEME.selectionLine) },
  dark: { focus: to255(DARK_THEME.focus), selection: to255(DARK_THEME.selectionLine) },
} as const;
const DROP: Record<Mode, Rgb> = { light: [21, 128, 61], dark: [74, 222, 128] };

const mount = (page: Page, options: MountOptions = {}) =>
  page.evaluate((o) => window.erdUiParts.mount(o), { fill: true, ...options });
const frames = (page: Page, n = 3) =>
  page.evaluate(async (count) => {
    for (let k = 0; k < count; k++) await new Promise((r) => requestAnimationFrame(() => r(null)));
  }, n);
const shot = async (page: Page): Promise<RgbaImage> => {
  await frames(page);
  return decodePng(await page.screenshot());
};
const pixel = (img: RgbaImage, x: number, y: number): Rgb => {
  const i = (Math.floor(y) * img.width + Math.floor(x)) * 4;
  return [img.data[i] ?? 0, img.data[i + 1] ?? 0, img.data[i + 2] ?? 0];
};
const near = (a: Rgb, b: Rgb, tol = 2): boolean =>
  a.every((v, i) => Math.abs(v - (b[i] ?? 0)) <= tol);
const expectNear = (a: Rgb, b: Rgb, what: string): void =>
  expect(near(a, b), `${what}: ${a.join(',')} ≠ ${b.join(',')}`).toBe(true);

const tableRect = async (page: Page, id: string) => {
  const r = await page.evaluate((x) => window.erdUiParts.tableRect(x), id);
  if (!r) throw new Error(`no table ${id}`);
  return r;
};
const focusOf = (page: Page) => page.evaluate(() => window.erdUiParts.state().focus);
const press = async (page: Page, key: string, n = 1): Promise<void> => {
  for (let k = 0; k < n; k++) await page.keyboard.press(key);
  await frames(page);
};

/** 읽을 높이: 가운데에는 연결 손잡이가 겹치므로 머리줄 */
const clearY = (r: { top: number }): number => r.top + 18;
/** 테이블 왼쪽 가장자리의 바깥 3 px(고리 띠 -4 ≤ d < -2) 픽셀 */
const ringPixel = async (page: Page, img: RgbaImage, id: string): Promise<Rgb> => {
  const r = await tableRect(page, id);
  return pixel(img, r.left - 3, clearY(r));
};
/** 테이블 왼쪽 안쪽 테두리(1 px 안) 픽셀 */
const borderPixel = async (page: Page, img: RgbaImage, id: string): Promise<Rgb> => {
  const r = await tableRect(page, id);
  return pixel(img, r.left + 1, clearY(r));
};

/** 테이블 수준에서 Tab으로 orders에 가 Enter로 들어간 뒤 Tab을 눌러 관계 r1까지 */
async function tabToRelationship(page: Page): Promise<void> {
  for (let k = 0; k < 10; k++) {
    const f = await focusOf(page);
    if (f?.startsWith('relationship:r1')) return;
    if (f === 'table:orders:table') await press(page, 'Enter');
    else await press(page, 'Tab');
  }
  throw new Error(`no r1 focus: ${await focusOf(page)}`);
}

for (const theme of ['light', 'dark'] as const) {
  const C = COLORS[theme];
  test(`AC-VIEW-020 [F-49] 키보드 포커스 모양 (${theme})`, async ({ harness: page }) => {
    await mount(page, { theme });
    await page.evaluate(() => window.erdUiParts.focusHost());
    // (1) Tab → member 테이블 수준(선택도 됨): 바깥 파랑 고리 + 안쪽 주황 테두리
    await press(page, 'Tab');
    expect(await focusOf(page)).toBe('table:member:table');
    let img = await shot(page);
    expectNear(await ringPixel(page, img, 'member'), C.focus, '(1) 바깥 고리');
    expectNear(await borderPixel(page, img, 'member'), C.selection, '(1) 안쪽 테두리');
    expect(near(await ringPixel(page, img, 'orders'), C.focus)).toBe(false);

    // (3) Enter → 첫 컬럼, ↓ → email 행 고리
    await press(page, 'Enter');
    await press(page, 'ArrowDown');
    expect(await focusOf(page)).toBe('column:member.email:inner');
    const email = await page.evaluate(() => window.erdUiParts.rowPoint('member', 1, 0));
    const r = await tableRect(page, 'member');
    if (!email) throw new Error('no email row');
    img = await shot(page);
    // 행 위쪽 가장자리 1 px 안(행 가운데 - 행 높이/2 + 1)과 왼쪽 가장자리 1 px 안
    expectNear(pixel(img, (r.left + r.right) / 2, email.y - 12 + 1), C.focus, '(3) 행 고리 위');
    expectNear(pixel(img, r.left + 1, email.y), C.focus, '(3) 행 고리 왼쪽');

    // (5) → → 칸 수준(이름 → 타입): 칸 고리가 focus 색, 주황 칸 고리 없음
    await press(page, 'ArrowRight', 2);
    const f5 = await page.evaluate(() => window.erdUiParts.editor().getFocus());
    expect(f5).toMatchObject({ kind: 'column', id: 'member.email', level: 'cell', field: 'type' });
    const cell = await page.evaluate(() =>
      window.erdUiParts.editor().getCellRect('member.email', 'type'),
    );
    if (!cell) throw new Error('no type cell');
    const canvas = await page.evaluate(() => {
      const b = (
        window.erdUiParts.host().querySelector('canvas') as HTMLCanvasElement
      ).getBoundingClientRect();
      return { x: b.left, y: b.top };
    });
    img = await shot(page);
    expectNear(
      pixel(img, canvas.x + cell.x - cellRingLeft('type') + 1, canvas.y + cell.y + cell.height / 2),
      C.focus,
      '(5) 칸 고리',
    );
    const overlay = await page.evaluate(() => window.erdUiParts.overlayRects());
    expect(overlay.filter((o) => near(o.rgb, C.selection))).toEqual([]);

    // (4) Escape 두 번으로 테이블 수준, Tab으로 orders 안에 들어가 관계 r1: 양 끝 12 px 빈 네모
    await press(page, 'Escape', 2);
    await tabToRelationship(page);
    const ends = await page.evaluate(() => window.erdUiParts.reconnectHandles());
    expect(ends).toHaveLength(2);
    img = await shot(page);
    for (const e of ends) {
      // 네모 왼쪽 변 [cx-6, cx-4) 안의 점. 가운데 8 px 손잡이(주황) 바깥이다
      expectNear(pixel(img, e.x - 5, e.y), C.focus, `(4) ${e.end} 빈 네모`);
      expect(near(pixel(img, e.x - 5, e.y), C.selection)).toBe(false);
    }
  });

  test(`AC-VIEW-020 선택과 포커스 겹침 (${theme})`, async ({ harness: page }) => {
    await mount(page, { theme });
    await page.evaluate(() => window.erdUiParts.focusHost());
    // (2) 범위 선택으로 member·orders를 고른 뒤 setFocus('orders')
    const a = await tableRect(page, 'member');
    const b = await tableRect(page, 'orders');
    await page.mouse.move(a.left - 30, Math.min(a.top, b.top) - 30);
    await page.mouse.down();
    await page.mouse.move(b.right + 30, Math.max(a.bottom, b.bottom) + 30, { steps: 6 });
    await page.mouse.up();
    expect(await page.evaluate(() => window.erdUiParts.editor().getSelection())).toEqual(
      expect.arrayContaining(['member', 'orders']),
    );
    await page.evaluate(() => window.erdUiParts.editor().setFocus('orders'));
    const img = await shot(page);
    expectNear(await borderPixel(page, img, 'member'), C.selection, 'member 안쪽 테두리');
    expectNear(await borderPixel(page, img, 'orders'), C.selection, 'orders 안쪽 테두리');
    expectNear(await ringPixel(page, img, 'orders'), C.focus, 'orders 바깥 고리');
    expect(near(await ringPixel(page, img, 'member'), C.focus)).toBe(false);
  });
}

test('AC-VIEW-021 키보드 방식', async ({ harness: page }) => {
  const C = COLORS.light;
  await mount(page);
  await page.evaluate(() => window.erdUiParts.focusHost());
  await press(page, 'Tab');
  let img = await shot(page);
  expectNear(await ringPixel(page, img, 'member'), C.focus, '시작 고리');
  const focusRects = async () =>
    (await page.evaluate(() => window.erdUiParts.overlayRects())).filter((o) =>
      near(o.rgb, C.focus),
    );

  // (1) 빈 곳 누름: 고리 없음
  const m = await tableRect(page, 'member');
  await page.mouse.click(m.left + 60, m.bottom + 200);
  img = await shot(page);
  expect(near(await ringPixel(page, img, 'member'), C.focus)).toBe(false);
  expect(await focusRects()).toEqual([]);
  // (2) → 키: 새 포커스 요소에 고리
  await press(page, 'ArrowRight');
  const id = (await focusOf(page))?.split(':')[1] as string;
  img = await shot(page);
  expectNear(await ringPixel(page, img, id), C.focus, '(2) 새 포커스 고리');
  // (3) 칸 누름: 칸 고리 보임
  const name = await page.evaluate(() =>
    window.erdUiParts.editor().getCellRect('member.email', 'name'),
  );
  const canvas = await page.evaluate(() => {
    const b = (
      window.erdUiParts.host().querySelector('canvas') as HTMLCanvasElement
    ).getBoundingClientRect();
    return { x: b.left, y: b.top };
  });
  if (!name) throw new Error('no name cell');
  await page.mouse.click(canvas.x + name.x + name.width / 2, canvas.y + name.y + name.height / 2);
  expect((await page.evaluate(() => window.erdUiParts.editor().getFocus()))?.level).toBe('cell');
  expect(await focusRects()).toHaveLength(4);
  // 키보드로 member 테이블 수준에 되돌린 뒤 (4) 툴바 단추에 DOM 초점: 고리 없음
  await press(page, 'Escape', 2);
  expect(await focusOf(page)).toBe('table:member:table');
  img = await shot(page);
  expectNear(await ringPixel(page, img, 'member'), C.focus, '(4) 전 고리');
  await page.locator('[data-erd-part="toolbar"] button:enabled').first().focus();
  img = await shot(page);
  expect(near(await ringPixel(page, img, 'member'), C.focus)).toBe(false);
  // (5) 캔버스에 DOM 초점을 되돌림: 같은 포커스, 고리 다시 보임
  await page.evaluate(() => window.erdUiParts.focusHost());
  expect(await focusOf(page)).toBe('table:member:table');
  img = await shot(page);
  expectNear(await ringPixel(page, img, 'member'), C.focus, '(5) 다시 보인 고리');
});

test('AC-VIEW-022 setFocus', async ({ harness: page }) => {
  const C = COLORS.light;
  await mount(page);
  const m = await tableRect(page, 'member');
  // member 선택(포인터 머리 누름) 뒤 (1) 캔버스에 DOM 초점
  await page.mouse.click((m.left + m.right) / 2, m.top + 10);
  await page.evaluate(() => {
    const p = window.erdUiParts;
    (window as unknown as { focusEvents: number }).focusEvents = 0;
    p.editor().on('focuschange', () => {
      (window as unknown as { focusEvents: number }).focusEvents++;
    });
    p.focusHost();
    p.editor().setFocus('orders');
  });
  expect(await page.evaluate(() => window.erdUiParts.editor().getSelection())).toEqual(['member']);
  expect(
    await page.evaluate(() => (window as unknown as { focusEvents: number }).focusEvents),
  ).toBe(1);
  let img = await shot(page);
  expectNear(await borderPixel(page, img, 'member'), C.selection, '(1) member 주황 테두리');
  expectNear(await ringPixel(page, img, 'orders'), C.focus, '(1) orders 고리');

  // (2) 툴바 단추에 DOM 초점, setFocus('orders') 다시(member로 옮긴 뒤): 고리 없음, 캔버스가 초점을 되찾으면 보임
  await page.evaluate(() => window.erdUiParts.editor().setFocus('member'));
  await page.locator('[data-erd-part="toolbar"] button:enabled').first().focus();
  await page.evaluate(() => window.erdUiParts.editor().setFocus('orders'));
  expect((await page.evaluate(() => window.erdUiParts.editor().getFocus()))?.id).toBe('orders');
  img = await shot(page);
  expect(near(await ringPixel(page, img, 'orders'), C.focus)).toBe(false);
  await page.evaluate(() => window.erdUiParts.focusHost());
  img = await shot(page);
  expectNear(await ringPixel(page, img, 'orders'), C.focus, '(2) 되찾은 뒤 고리');
  expect(await page.evaluate(() => window.erdUiParts.editor().getSelection())).toEqual(['member']);
});

for (const theme of ['light', 'dark'] as const) {
  test(`AC-VIEW-024 놓기 대상 색 (${theme})`, async ({ harness: page }) => {
    await mount(page, { theme });
    // member 왼쪽 연결 손잡이(3분의 1이 테이블에 겹친 28px 상자)에서 orders.member_id 행(셋째 행)으로 끌고 누른 채 읽는다
    const m = await tableRect(page, 'member');
    const from = { x: m.left - 5, y: (m.top + m.bottom) / 2 };
    const to = await page.evaluate(() => window.erdUiParts.rowPoint('orders', 2, 60));
    if (!to) throw new Error('no rows');
    await page.mouse.move(m.left + 40, from.y);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move((from.x + to.x) / 2, from.y + 40, { steps: 4 });
    await page.mouse.move(to.x, to.y, { steps: 4 });
    expect(await page.evaluate(() => window.erdUiParts.inputMode())).toBe('connecting');
    const o = await tableRect(page, 'orders');
    const img = await shot(page);
    // 막대: 테이블 테두리 안 2 px 들임 다음 2 px([left+2, left+4)) 가운데
    expectNear(pixel(img, o.left + 3, to.y), DROP[theme], '놓기 막대');
    await page.mouse.up();
  });
}

// SPEC-EDIT-001 M4 그룹 포커스 고리(REQ-EDIT-010, AC-EDIT-010). G0, 화면 사진은 .local/verify/SPEC-EDIT-001-M4/에 남긴다
const EVIDENCE_M4 = '../../.local/verify/SPEC-EDIT-001-M4';
const groupRect = async (page: Page, id: string) => {
  const r = await page.evaluate((x) => window.erdUiParts.groupRect(x), id);
  if (!r) throw new Error(`no group ${id}`);
  return r;
};
/** 다음 프레임들 동안 부른 WebGL 그리기 호출 수(act가 다시 그리기를 건다) */
const drawCallsDuring = (page: Page, act: () => Promise<void>): Promise<number> =>
  (async () => {
    await page.evaluate(() => {
      const proto = WebGL2RenderingContext.prototype as unknown as Record<string, unknown>;
      const w = window as unknown as { __draws: number; __saved?: [string, unknown][] };
      w.__draws = 0;
      w.__saved = [
        'drawArrays',
        'drawElements',
        'drawArraysInstanced',
        'drawElementsInstanced',
      ].map((k) => [k, proto[k]]);
      for (const [k, f] of w.__saved) {
        proto[k] = function (this: unknown, ...a: unknown[]) {
          w.__draws++;
          return (f as (...x: unknown[]) => unknown).apply(this, a);
        };
      }
    });
    await act();
    await frames(page);
    return page.evaluate(() => {
      const proto = WebGL2RenderingContext.prototype as unknown as Record<string, unknown>;
      const w = window as unknown as { __draws: number; __saved: [string, unknown][] };
      for (const [k, f] of w.__saved) proto[k] = f;
      return w.__draws;
    });
  })();

for (const theme of ['light', 'dark'] as const) {
  const C = COLORS[theme];
  test(`AC-EDIT-010 그룹 바깥 고리 (${theme})`, async ({ harness: page }) => {
    await mount(page, { theme, schema: 'g0', center: [450, 150] });
    await page.evaluate(() => window.erdUiParts.focusHost());
    // (1) Tab으로 g1: 위쪽 변 바깥 3 px = focus, 안쪽 1 px = selectionLine
    const ringDraws = await drawCallsDuring(page, () => press(page, 'Tab'));
    expect(await focusOf(page)).toBe('group:g1:table');
    let b = await groupRect(page, 'g1');
    const x = b.left + 200;
    let img = decodePng(
      await page.screenshot({ path: `${EVIDENCE_M4}/synthetic-ring-${theme}.png` }),
    );
    expectNear(pixel(img, x, b.top - 3), C.focus, '(1) 바깥 고리');
    expectNear(pixel(img, x, b.top + 1), C.selection, '(1) 선택 테두리');
    expectNear(pixel(img, b.left - 3, b.top + 20), C.focus, '(1) 왼쪽 고리');
    // (2) 빈 곳을 누른 뒤 g1 상자를 누름: 고리 없음, 선택 테두리만. 그리기 호출 수는 고리가 있을 때와 같다
    await page.mouse.click(b.left - 200, b.bottom + 150);
    const plainDraws = await drawCallsDuring(page, () => page.mouse.click(b.left + 8, b.top + 248));
    expect(await page.evaluate(() => window.erdUiParts.editor().getSelection())).toEqual(['g1']);
    expect(ringDraws).toBe(plainDraws);
    img = await shot(page);
    expect(near(pixel(img, x, b.top - 3), C.focus)).toBe(false);
    expectNear(pixel(img, x, b.top + 1), C.selection, '(2) 선택 테두리');
    // (3) 따로: g1 접고 Tab → 제목 상자 둘레에 같은 고리
    await mount(page, { theme, schema: 'g0', center: [450, 150] });
    await page.evaluate(() =>
      window.erdUiParts
        .editor()
        .execute({ type: 'updateGroup', groupId: 'g1', set: { collapsed: true } }),
    );
    await page.evaluate(() => window.erdUiParts.focusHost());
    await press(page, 'Tab');
    expect(await focusOf(page)).toBe('group:g1:table');
    b = await groupRect(page, 'g1');
    expect(b.bottom - b.top).toBeCloseTo(40, 0);
    img = decodePng(
      await page.screenshot({ path: `${EVIDENCE_M4}/synthetic-ring-collapsed-${theme}.png` }),
    );
    expectNear(pixel(img, b.left + 60, b.top - 3), C.focus, '(3) 위 고리');
    expectNear(pixel(img, b.left + 60, b.bottom + 2), C.focus, '(3) 아래 고리');
  });
}
