import type { Page } from '@playwright/test';
import { decodePng } from './support/png.js';
import { expect, test } from './support/fixtures.js';

// SPEC-UI-003 M1 줄·칸 강조, 자리표시, 크기 불변 (AC-TED-007·008·009). 입력은 실제 포인터·키보드다.
// 바탕은 프레임 픽셀로, 글자색은 글리프 인스턴스 색으로 읽는다(글자 가장자리는 섞여 픽셀로 판정하지 않는다).

type Rgb = readonly [number, number, number];
const hex = (s: string): Rgb => [
  Number.parseInt(s.slice(1, 3), 16),
  Number.parseInt(s.slice(3, 5), 16),
  Number.parseInt(s.slice(5, 7), 16),
];

async function mountS0(
  page: Page,
  unique = false,
  theme: 'light' | 'dark' = 'light',
): Promise<void> {
  await page.evaluate(
    async ({ unique: u, theme: t }) => {
      const h = window.erdHarness;
      const base = h.uiS0();
      const schema = u
        ? {
            ...base,
            tables: base.tables.map((x) => ({
              ...x,
              columns: x.columns.map((c) => (c.id === 'member.email' ? { ...c, unique: true } : c)),
            })),
          }
        : base;
      await h.mount({
        tables: 0,
        schema,
        viewport: { x: -40, y: -40, zoom: 1 },
        glyphBudgetMs: Number.POSITIVE_INFINITY,
        preloadFont: true,
      });
      await h.waitForFont();
      await h.waitForWebFont();
      h.setTheme(t);
      await h.settle();
    },
    { unique, theme },
  );
}
const settle = (page: Page) =>
  page.evaluate(async () => {
    await window.erdHarness.nextFrame();
    await window.erdHarness.settle();
  });

async function pixel(page: Page, x: number, y: number): Promise<Rgb> {
  const shot = decodePng(
    await page.screenshot({
      clip: { x: Math.round(x), y: Math.round(y), width: 1, height: 1 },
    }),
  );
  return [shot.data[0] ?? 0, shot.data[1] ?? 0, shot.data[2] ?? 0];
}
const expectRgb = (actual: Rgb, want: Rgb, tolerance = 2): void => {
  actual.forEach((c, k) =>
    expect(Math.abs(c - (want[k] as number))).toBeLessThanOrEqual(tolerance),
  );
};
const rectOf = async (page: Page, id: string) => {
  const r = await page.evaluate((c) => window.erdHarness.elementRect(c), id);
  if (!r) throw new Error(`no rect ${id}`);
  return r;
};
/** 글자 없는 행 안쪽 점: 이름 칸의 오른쪽 끝 바로 앞(글자보다 오른쪽) */
const blankPoint = async (page: Page, id: string) => {
  const nn = await page.evaluate((c) => window.erdHarness.cellRect(c, 'type'), id);
  if (!nn) throw new Error('no type cell');
  return { x: nn.x - 3, y: nn.y + nn.height / 2 };
};
const clickCell = async (page: Page, id: string, field: 'name' | 'type') => {
  const r = await page.evaluate(({ c, f }) => window.erdHarness.cellRect(c, f), {
    c: id,
    f: field,
  });
  if (!r) throw new Error('no cell');
  await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
  await settle(page);
};

const SELECTION_LINE = hex('#DD6A2E');
// 칸 고리 색: SPEC-VIEW-001 M5(plan.md B9, design.md §7.2)에서 selectionLine(주황)이 아니라 focus(파랑). 모양·자리 판정은 그대로
const CELL_RING = hex('#1F5FBF');

test('AC-TED-007 (1)(2)(3) 칸 위치 줄, 고른 줄, 테이블 테두리', async ({ harness: page }) => {
  await mountS0(page);
  const base = await pixel(
    page,
    ...(Object.values(await blankPoint(page, 'member.email')) as [number, number]),
  );
  await clickCell(page, 'member.email', 'name');
  const at = await blankPoint(page, 'member.email');
  expectRgb(await pixel(page, at.x, at.y), hex('#FFF7ED'));
  const name = await page.evaluate(() => window.erdHarness.cellRect('member.email', 'name'));
  if (!name) throw new Error('no name cell');
  // 칸 고리는 칸 위로 2px 넓힌 자리에 있다(src/interaction/cell-ring.ts)
  expectRgb(await pixel(page, name.x + name.width / 2, name.y - 1), CELL_RING);
  const box = await rectOf(page, 'member');
  expectRgb(await pixel(page, box.x, box.y + box.height / 2), SELECTION_LINE, 8);
  const other = await blankPoint(page, 'member.member_id');
  const untouched = await pixel(page, other.x, other.y);
  expect(untouched).not.toEqual(hex('#FFF7ED'));
  expect(await page.evaluate(() => window.erdHarness.getSelection())).toEqual(['member.email']);

  await page.keyboard.press('Escape');
  await settle(page);
  expectRgb(await pixel(page, at.x, at.y), hex('#FFEDD5'));
  // SPEC-VIEW-001 M5: Escape(키)로 키보드 방식이 켜져 줄 위 변에 행 고리(focus)가 생긴다(AC-VIEW-020 (3)).
  // 칸 고리가 사라졌는지는 행 고리가 없는 칸 오른쪽 변(칸 고리 2px 자리, 글자 없음)에서 본다
  expectRgb(await pixel(page, name.x + name.width / 2, name.y + 0.5), CELL_RING);
  expectRgb(await pixel(page, name.x + name.width - 1, name.y + name.height / 2), hex('#FFEDD5'));
  expectRgb(await pixel(page, box.x, box.y + box.height / 2), SELECTION_LINE, 8);
  expect(await page.evaluate(() => window.erdHarness.getSelection())).toEqual(['member.email']);

  await page.keyboard.press('Escape');
  await settle(page);
  expectRgb(await pixel(page, at.x, at.y), base);
  expectRgb(await pixel(page, box.x, box.y + box.height / 2), SELECTION_LINE, 8);
});

test('AC-TED-007 (4) 여러 컬럼: 두 행 모두 고른 줄, 그 테이블만 테두리', async ({
  harness: page,
}) => {
  await mountS0(page);
  await clickCell(page, 'orders.memo', 'type');
  const first = await page.evaluate(() => window.erdHarness.cellRect('orders.order_id', 'type'));
  if (!first) throw new Error('no cell');
  await page.keyboard.down('Shift');
  await page.mouse.click(first.x + first.width / 2, first.y + first.height / 2);
  await page.keyboard.up('Shift');
  await settle(page);
  expect(await page.evaluate(() => window.erdHarness.getSelection())).toEqual([
    'orders.memo',
    'orders.order_id',
  ]);
  const a = await blankPoint(page, 'orders.order_id');
  expectRgb(await pixel(page, a.x, a.y), hex('#FFEDD5'));
  const orders = await rectOf(page, 'orders');
  const member = await rectOf(page, 'member');
  expectRgb(await pixel(page, orders.x, orders.y + orders.height / 2), SELECTION_LINE, 8);
  const plain = await pixel(page, member.x, member.y + member.height / 2);
  expect(
    Math.abs(plain[0] - (SELECTION_LINE[0] as number)) > 8 ||
      Math.abs(plain[1] - (SELECTION_LINE[1] as number)) > 8,
  ).toBe(true);
});

test('AC-TED-007 (5) 계보가 켜진 뒤 부모 키 칸 누름: 칸 위치 줄이 앞서고 FK 줄은 계보 색', async ({
  harness: page,
}) => {
  await mountS0(page);
  const mid = await page.evaluate(() => {
    const h = window.erdHarness;
    const seg = h.edgeGeometry()[0]?.segments[0];
    if (!seg) throw new Error('no edge');
    return h.worldToClient(
      ((seg[0] as number) + (seg[2] as number)) / 2,
      ((seg[1] as number) + (seg[3] as number)) / 2,
    );
  });
  await page.mouse.click(mid.x, mid.y);
  await settle(page);
  expect(await page.evaluate(() => window.erdHarness.getSelection())).toEqual(['r1']);
  await clickCell(page, 'member.member_id', 'name');
  const key = await blankPoint(page, 'member.member_id');
  expectRgb(await pixel(page, key.x, key.y), hex('#FFF7ED'));
  // FK 줄: 본문 #FFFFFF에 계보 강조 #2563EB를 0.16 섞은 값(pipelines/row.ts)
  const fk = await blankPoint(page, 'orders.member_id');
  expectRgb(await pixel(page, fk.x, fk.y), [220, 230, 252]);
});

test('AC-TED-007 (6) 어두운 테마의 칸 위치 줄과 칸 테두리', async ({ harness: page }) => {
  await mountS0(page, false, 'dark');
  await clickCell(page, 'member.email', 'name');
  const at = await blankPoint(page, 'member.email');
  expectRgb(await pixel(page, at.x, at.y), hex('#38312E'));
  const name = await page.evaluate(() => window.erdHarness.cellRect('member.email', 'name'));
  if (!name) throw new Error('no name cell');
  // 어두운 테마 칸 고리 = focus #7DB2F0(SPEC-VIEW-001 M5, plan.md B9)
  expectRgb(await pixel(page, name.x + name.width / 2, name.y - 1), hex('#7DB2F0'));
});

test('AC-TED-007 글자색: 강조 줄의 타입·NN·UQ와 고르지 않은 줄', async ({ harness: page }) => {
  const near = (actual: readonly number[] | undefined, want: Rgb): void => {
    expect(actual).toBeDefined();
    actual?.forEach((c, k) =>
      expect(Math.abs(c * 255 - (want[k] as number))).toBeLessThanOrEqual(1),
    );
  };
  const colors = (row: number) =>
    page.evaluate((r) => window.erdHarness.rowGlyphColors('member', r), row);

  await mountS0(page, true, 'light');
  await clickCell(page, 'member.email', 'name');
  let c = await colors(1);
  near(c.type, hex('#4A5868'));
  near(c.nn, hex('#A6582A'));
  near(c.uq, hex('#2B6C9E'));
  await page.keyboard.press('Escape');
  await settle(page);
  await page.keyboard.press('Escape');
  await settle(page);
  c = await colors(1);
  near(c.type, hex('#667380'));

  await mountS0(page, true, 'dark');
  await clickCell(page, 'member.email', 'name');
  c = await colors(1);
  near(c.type, hex('#A9B6C3'));
  near(c.nn, hex('#E0925C'));
  near(c.uq, hex('#6FA8D6'));
  await page.keyboard.press('Escape');
  await settle(page);
  c = await colors(1);
  near(c.type, hex('#A9B6C3'));
  near(c.nn, hex('#A9B6C3'));
  near(c.uq, hex('#A9B6C3'));
  const other = await colors(0);
  near(other.type, hex('#8E9BA8'));
});

test('AC-TED-008 자리표시: 없음, 테이블만 고름, 컬럼을 고름, 읽기 전용', async ({
  harness: page,
}) => {
  await mountS0(page);
  const counts = () =>
    page.evaluate(() => [
      window.erdHarness.placeholderCount('orders'),
      window.erdHarness.placeholderCount('member'),
    ]);
  expect(await counts()).toEqual([0, 0]);
  const head = await page.evaluate(() => window.erdHarness.headerPoint('orders'));
  await page.mouse.click(head.x, head.y);
  await settle(page);
  expect(await counts()).toEqual([0, 0]);
  const before = await rectOf(page, 'orders');
  await clickCell(page, 'orders.memo', 'name');
  // memo의 NN + order_id·member_id의 빈 설명 칸
  expect(await counts()).toEqual([3, 0]);
  expect(await rectOf(page, 'orders')).toEqual(before);

  await page.evaluate(async () => {
    const h = window.erdHarness;
    await h.mount({
      tables: 0,
      schema: h.uiS0(),
      viewport: { x: -40, y: -40, zoom: 1 },
      readOnly: true,
      glyphBudgetMs: Number.POSITIVE_INFINITY,
      preloadFont: true,
    });
    await h.waitForFont();
    await h.settle();
  });
  await clickCell(page, 'orders.memo', 'name');
  expect(await counts()).toEqual([0, 0]);
});

test('AC-TED-009 크기·도킹 불변: 가상 칸 초점에서 테이블 사각형·관계선 끝점·그 자리 픽셀이 같다', async ({
  harness: page,
}) => {
  await mountS0(page);
  const read = () =>
    page.evaluate(() => ({
      member: window.erdHarness.elementRect('member'),
      orders: window.erdHarness.elementRect('orders'),
      edges: window.erdHarness
        .edgeGeometry()
        .map((e) => ({ id: e.id, parent: e.parent, child: e.child })),
    }));
  const before = await read();
  const virtual = await page.evaluate(() => window.erdHarness.cellRect('member.email', 'default'));
  if (!virtual?.virtual) throw new Error('default is not virtual');
  const clip = {
    x: Math.round(virtual.x),
    y: Math.round(virtual.y),
    width: Math.round(virtual.width),
    height: Math.round(virtual.height),
  };
  const shotBefore = await page.screenshot({ clip });
  await page.evaluate(() => {
    window.erdHarness.setFocusTo({
      kind: 'column',
      id: 'member.email',
      level: 'cell',
      tableId: 'member',
      field: 'default',
    });
  });
  await settle(page);
  expect(await read()).toEqual(before);
  expect(Buffer.compare(await page.screenshot({ clip }), shotBefore)).toBe(0);
  // 컬럼까지 고르면 계보 조명이 관계선 색을 바꿀 수 있으나(지금 규칙) 크기·도킹은 그대로다
  await page.evaluate(() => {
    window.erdHarness.selectItems([{ kind: 'column', id: 'member.email', tableId: 'member' }]);
  });
  await settle(page);
  expect(await read()).toEqual(before);
});

// SPEC-UI-003 M4 기능 표면표 F-39(design.md §9.2): 위 시험들은 엔진 하네스(window.erdHarness)의 시작 상태 함수(setTheme·setFocusTo 등)를
// 써서 F 행 규칙(scripts/check-e2e-features.mjs)을 지키지 못한다. 그래서 같은 AC-TED-007 (1)(2)(3) 흐름을 규칙대로 한 번 더 본다:
// 시작 상태는 S0 불러오기(window.erdUiParts.mount)뿐이고, 칸은 포인터·Escape로 고르며, 결과는 읽기 함수(getCellRect·getElementRect·
// getSelection·readFrame)로 읽는다. 바탕은 캔버스 프레임 픽셀이라 내장 UI의 DOM(툴팁·추가 줄)이 판정에 끼지 않는다.
const mountParts = (page: Page) =>
  page.evaluate(() => window.erdUiParts.mount({ schema: 's0', center: [450, 120] }));
const partsFrames = (page: Page, n = 3) =>
  page.evaluate(async (count) => {
    for (let k = 0; k < count; k++) await new Promise((r) => requestAnimationFrame(() => r(null)));
  }, n);
/** 캔버스 기준 사각형(getCellRect·getElementRect)과 캔버스의 페이지 위치 */
const partsRect = (page: Page, id: string, field: 'name' | 'type' | null) =>
  page.evaluate(
    ([i, f]) => {
      const host = window.erdUiParts.host();
      const c = (host.querySelector('canvas') ?? host).getBoundingClientRect();
      const editor = window.erdUiParts.editor();
      const r = f === null ? editor.getElementRect(i) : editor.getCellRect(i, f);
      return r ? { rect: r, left: c.left, top: c.top } : null;
    },
    [id, field] as const,
  );
/** 캔버스 프레임(readFrame)의 한 점. DPR 1이라 CSS px = 장치 px */
const framePixel = (page: Page, x: number, y: number): Promise<Rgb> =>
  page.evaluate(
    ([px, py]) => {
      const frame = window.erdUiParts.editor().readFrame();
      if (!frame) throw new Error('no frame');
      const i = (Math.round(py) * frame.width + Math.round(px)) * 4;
      return [frame.data[i] ?? 0, frame.data[i + 1] ?? 0, frame.data[i + 2] ?? 0] as const;
    },
    [x, y] as const,
  );
const partsSelection = (page: Page) =>
  page.evaluate(() => window.erdUiParts.editor().getSelection());

test('AC-TED-007 [F-39] 표면만: S0 불러오기 뒤 이름 칸 누름 → 칸 위치 줄·칸 테두리·테이블 테두리, Escape → 고른 줄, 다시 Escape → 바탕', async ({
  harness: page,
}) => {
  await mountParts(page);
  await partsFrames(page);
  const type = await partsRect(page, 'member.email', 'type');
  const name = await partsRect(page, 'member.email', 'name');
  const table = await partsRect(page, 'member', null);
  const other = await partsRect(page, 'member.member_id', 'type');
  if (!type || !name || !table || !other) throw new Error('no member rects');
  const blank = { x: type.rect.x - 3, y: type.rect.y + type.rect.height / 2 };
  const base = await framePixel(page, blank.x, blank.y);
  const nameAt = (y = name.rect.y + 0.5) => [name.rect.x + name.rect.width / 2, y] as const;
  const border = [table.rect.x, table.rect.y + table.rect.height / 2] as const;

  // 이름 칸을 누르고 포인터는 빈 곳으로 치운다(hover 툴팁은 DOM이라 프레임에 없지만 같은 조건으로 둔다)
  await page.mouse.click(
    name.left + name.rect.x + name.rect.width / 2,
    name.top + name.rect.y + name.rect.height / 2,
  );
  await page.mouse.move(name.left + 5, name.top + 690);
  await partsFrames(page);
  expect(await partsSelection(page)).toEqual(['member.email']);
  expectRgb(await framePixel(page, blank.x, blank.y), hex('#FFF7ED'));
  expectRgb(await framePixel(page, ...nameAt(name.rect.y - 1)), CELL_RING);
  expectRgb(await framePixel(page, ...border), SELECTION_LINE, 8);
  const untouched = await framePixel(page, other.rect.x - 3, other.rect.y + other.rect.height / 2);
  expect(untouched).not.toEqual(hex('#FFF7ED'));

  await page.keyboard.press('Escape');
  await partsFrames(page);
  expectRgb(await framePixel(page, blank.x, blank.y), hex('#FFEDD5'));
  // SPEC-VIEW-001 M5: Escape(키)로 줄 위 변에 행 고리(focus). 칸 고리가 사라졌는지는 칸 오른쪽 변에서 본다
  expectRgb(await framePixel(page, ...nameAt()), CELL_RING);
  expectRgb(
    await framePixel(page, name.rect.x + name.rect.width - 1, name.rect.y + name.rect.height / 2),
    hex('#FFEDD5'),
  );
  expectRgb(await framePixel(page, ...border), SELECTION_LINE, 8);
  expect(await partsSelection(page)).toEqual(['member.email']);

  await page.keyboard.press('Escape');
  await partsFrames(page);
  expectRgb(await framePixel(page, blank.x, blank.y), base);
  expectRgb(await framePixel(page, ...border), SELECTION_LINE, 8);
});

// SPEC-UI-003 M5 (결정 10, 개정 E8)는 캔버스에 키보드 초점 링을 그리지 않았다. SPEC-VIEW-001 M5(design.md §7, §11)가 이를 바꿔
// 키보드 방식(키·setFocus)일 때 포커스 색 표시가 생긴다: 테이블은 테두리 밖 띠(상자 셰이더), 줄은 행 고리·관계는 빈 네모·칸은 칸 고리
// (겹침 사각형). 추가 자리는 캔버스 고리가 없다. 포인터로 누른 칸은 칸 고리만 보인다. 단계와 관찰 경로는 그대로다
const FOCUS_COLOR = { light: hex('#1F5FBF'), dark: hex('#7DB2F0') } as const;
const near = (a: readonly number[], b: Rgb, tolerance = 2): boolean =>
  a.every((c, k) => Math.abs(c - (b[k] as number)) <= tolerance);
for (const theme of ['light', 'dark'] as const) {
  test(`AC-TED-007 (11) 초점 표시 (${theme === 'light' ? '밝은' : '어두운'} 테마): Tab·Enter·→·관계·setFocus·포인터 누름 단계마다 focus 색이 그 모양대로 생기고, 추가 자리는 캔버스 고리가 없다`, async ({
    harness: page,
  }) => {
    await mountS0(page, false, theme);
    const focusColor = FOCUS_COLOR[theme];
    /** overlay: focus 색 겹침 사각형이 있어야 하는가, band: 초점 요소 테두리 밖 띠에 focus 색 픽셀이 있어야 하는가 */
    const check = async (
      step: string,
      want: { overlay: boolean; band: boolean },
    ): Promise<void> => {
      await settle(page);
      const colors = await page.evaluate(() => window.erdHarness.overlayColors());
      expect(
        colors.some((c) => near(c, focusColor)),
        step,
      ).toBe(want.overlay);
      const f = await page.evaluate(() => window.erdHarness.getFocus());
      const id = f?.kind === 'addRow' ? f.tableId : f?.id;
      const r = id ? await page.evaluate((x) => window.erdHarness.elementRect(x), id) : null;
      if (!r) return;
      // 초점 요소 사각형 바깥 2~4 CSS px 띠(위·왼쪽 가운데 점)
      for (const [x, y] of [
        [r.x + r.width / 2, r.y - 3],
        [r.x - 3, r.y + r.height / 2],
      ] as const) {
        expect(near(await pixel(page, x, y), focusColor), `${step} (${x}, ${y})`).toBe(want.band);
      }
    };
    await page.evaluate(() => window.erdHarness.focus());
    await page.keyboard.press('Tab');
    await check('Tab: T1 테이블 수준', { overlay: false, band: true });
    expect((await page.evaluate(() => window.erdHarness.getFocus()))?.level).toBe('table');
    await page.keyboard.press('Enter');
    await check('Enter: 줄 수준', { overlay: true, band: false });
    await page.keyboard.press('ArrowRight');
    await check('ArrowRight: 칸 수준', { overlay: true, band: false });
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    // 테이블 수준에서 Tab으로 T2, Enter로 그 안에 들어가 Tab으로 관계 r1(T2가 자식)까지
    for (let k = 0; k < 8; k++) {
      if ((await page.evaluate(() => window.erdHarness.getFocus()))?.kind === 'relationship') break;
      await page.keyboard.press('Tab');
      if ((await page.evaluate(() => window.erdHarness.getFocus()))?.id === 'orders')
        await page.keyboard.press('Enter');
    }
    expect((await page.evaluate(() => window.erdHarness.getFocus()))?.kind).toBe('relationship');
    await check('관계 초점', { overlay: true, band: false });
    await page.evaluate(() =>
      window.erdHarness.setFocusTo({
        kind: 'addRow',
        id: 'member',
        level: 'inner',
        tableId: 'member',
      }),
    );
    await check('추가 자리', { overlay: false, band: false });
    await page.evaluate(() => window.erdHarness.setFocusTo('orders'));
    await check('setFocus(T2)', { overlay: false, band: true });
    await clickCell(page, 'orders.memo', 'name');
    await check('포인터로 T2.memo 이름 칸 누름', { overlay: true, band: false });
  });
}
