// SPEC-UI-001 M6 — 기능 표면표 E2E (REQ-UI-020, AC-UI-021, design.md §3.1·§8).
// M3·M4 시험이 맡지 않은 항목(F-02·13·15·16·17·18·21·22·26)을 기본 부품을 붙인 에디터(support/ui-m3-harness.ts, window.erdUiParts)에서
// 표면표가 정한 표면만으로 조작한다: 캔버스(실제 포인터·키보드), 속성 패널, 툴바, 브라우저 창 크기, 호스트 옵션.
// 하네스로는 초기 데이터 넣기(mount)와 결과 읽기(모델·화면 상태·좌표·보조선·입력 상태·그린 테이블)만 한다.
// scripts/check-e2e-features.mjs가 [F-xx]를 단 시험의 본문과 도우미에서 엔진 공개 API 직접 호출이 0곳인지 본다.
import type { Page } from '@playwright/test';
import { LABELS as L } from '../src/ui/labels.js';
import { expect, test } from './support/fixtures.js';
import { revealing } from './support/toolbar-overflow.js';

type MountOptions = Parameters<Window['erdUiParts']['mount']>[0];
type Pt = { x: number; y: number };

const mount = (page: Page, options: MountOptions = {}) =>
  page.evaluate((o) => window.erdUiParts.mount(o), { schema: 'features' as const, ...options });
const frames = (page: Page, n = 3) =>
  page.evaluate(async (count) => {
    for (let k = 0; k < count; k++) await new Promise((r) => requestAnimationFrame(() => r(null)));
  }, n);
const part = (page: Page, name: string) => page.locator(`[data-erd-part="${name}"]`);
const tool = (page: Page, label: string) =>
  revealing(part(page, 'toolbar').locator(`[aria-label="${label}"]`));
const field = (page: Page, name: string) =>
  part(page, 'inspector').locator(`[data-field="${name}"]`);
const model = (page: Page) => page.evaluate(() => window.erdUiParts.model());
const viewState = (page: Page) => page.evaluate(() => window.erdUiParts.state());
const positionOf = async (page: Page, id: string) =>
  (await model(page)).tables.find((t) => t.id === id)?.position ?? null;

async function namePoint(page: Page, id: string): Promise<Pt> {
  const p = await page.evaluate((x) => window.erdUiParts.namePoint(x), id);
  if (!p) throw new Error(`no name rect ${id}`);
  return p;
}
async function worldPoint(page: Page, x: number, y: number): Promise<Pt> {
  return page.evaluate(([wx, wy]) => window.erdUiParts.worldPoint(wx, wy), [x, y] as const);
}
async function click(page: Page, at: Pt, shift = false): Promise<void> {
  if (shift) await page.keyboard.down('Shift');
  await page.mouse.click(at.x, at.y);
  if (shift) await page.keyboard.up('Shift');
  await frames(page);
}
/** 왼쪽 버튼으로 from에서 to까지 몇 번에 나눠 끈다. during은 놓기 직전에 부른다 */
async function drag(page: Page, from: Pt, to: Pt, during?: () => Promise<void>): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x * 2 + to.x) / 3, (from.y * 2 + to.y) / 3, { steps: 3 });
  await page.mouse.move(to.x, to.y, { steps: 3 });
  await frames(page);
  if (during) await during();
  await page.mouse.up();
  await frames(page);
}

/** 테이블 이름에 올려 띄운 왼쪽 연결 손잡이 가운데 */
async function grabLeft(page: Page, tableId: string) {
  const over = await namePoint(page, tableId);
  await page.mouse.move(over.x, over.y);
  await frames(page);
  const box = await page
    .locator('[data-erd-connect-handle][data-erd-left]:not([hidden])')
    .boundingBox();
  return box && { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test('F-02 [F-02] 패닝: 스페이스+드래그와 가운데 버튼 드래그가 화면을 끈 만큼 옮기고 모델은 그대로다', async ({
  harness: page,
}) => {
  await mount(page);
  await frames(page);
  const before = await model(page);
  // 빈 곳(월드 (-150, 350))을 눌러 캔버스에 초점을 둔다(선택은 빈 목록)
  const empty = await worldPoint(page, -150, 350);
  await click(page, empty);
  expect((await viewState(page)).selection).toEqual([]);

  // 스페이스+드래그: 오른쪽 아래로 (120, 80) 화면 px → 화면 중심은 월드에서 (−120, −80)/배율만큼
  const s0 = await viewState(page);
  await page.keyboard.down(' ');
  let mode: string | null = null;
  await drag(page, empty, { x: empty.x + 120, y: empty.y - 80 }, async () => {
    mode = await page.evaluate(() => window.erdUiParts.inputMode());
  });
  await page.keyboard.up(' ');
  expect(mode).toBe('panning');
  const s1 = await viewState(page);
  expect(Math.abs(s1.cx - (s0.cx - 120 / s0.zoom)) * s0.zoom).toBeLessThanOrEqual(0.5);
  expect(Math.abs(s1.cy - (s0.cy + 80 / s0.zoom)) * s0.zoom).toBeLessThanOrEqual(0.5);
  expect(s1.zoom).toBe(s0.zoom);

  // 가운데 버튼 드래그(SPEC-ENGINE-001 D-5): 왼쪽으로 (−90, 60)
  const from = await worldPoint(page, -150, 350);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(from.x - 45, from.y + 30, { steps: 3 });
  await page.mouse.move(from.x - 90, from.y + 60, { steps: 3 });
  await page.mouse.up({ button: 'middle' });
  await frames(page);
  const s2 = await viewState(page);
  expect(Math.abs(s2.cx - (s1.cx + 90 / s1.zoom)) * s1.zoom).toBeLessThanOrEqual(0.5);
  expect(Math.abs(s2.cy - (s1.cy - 60 / s1.zoom)) * s1.zoom).toBeLessThanOrEqual(0.5);
  expect(await model(page)).toEqual(before);
});

test('F-13 [F-13] 컨테이너 크기 변화: 창 크기를 바꾸면 캔버스가 컨테이너를 따라가고 그 크기로 다시 그린다', async ({
  harness: page,
}) => {
  await mount(page, { fill: true });
  await frames(page, 4);
  const sizeOf = () =>
    page.evaluate(() => {
      const canvas = window.erdUiParts.host().querySelector('canvas') as HTMLCanvasElement;
      const root = window.erdUiParts.root().getBoundingClientRect();
      return {
        root: [Math.round(root.width), Math.round(root.height)],
        css: [canvas.clientWidth, canvas.clientHeight],
        buffer: [canvas.width, canvas.height],
      };
    });
  expect(await sizeOf()).toEqual({ root: [1280, 800], css: [1280, 800], buffer: [1280, 800] });
  const zoom = (await viewState(page)).zoom;

  await page.setViewportSize({ width: 900, height: 600 });
  // 크기 관찰(ResizeObserver) → 다음 프레임에 캔버스 크기와 그리기가 따라온다
  await expect.poll(async () => (await sizeOf()).buffer).toEqual([900, 600]);
  await frames(page, 4);
  expect(await sizeOf()).toEqual({ root: [900, 600], css: [900, 600], buffer: [900, 600] });
  expect((await viewState(page)).zoom).toBe(zoom);
  const drawn = await page.evaluate(() => window.erdUiParts.lastDrawn());
  expect(drawn.ids.sort()).toEqual(['A', 'B', 'C', 'D']);
  // 부품도 새 크기 안에 있다(미니맵 오른쪽 아래 모서리가 창 안)
  const minimap = await page.evaluate(() => window.erdUiParts.minimap().frame);
  expect(minimap).not.toBeNull();
  if (minimap) {
    expect(minimap.x + minimap.width).toBeLessThanOrEqual(900);
    expect(minimap.y + minimap.height).toBeLessThanOrEqual(600);
  }
});

test('F-15 [F-15] 읽기 전용: 호스트 옵션으로 켜면 캔버스·부품 조작이 모델을 바꾸지 않는다(선택·화면 이동은 된다)', async ({
  harness: page,
}) => {
  await mount(page, { readOnly: true });
  await frames(page);
  const before = await model(page);
  const a = await namePoint(page, 'A');
  // 선택은 된다
  await click(page, a);
  expect((await viewState(page)).selection).toEqual(['A']);
  // 끌기, Delete, 방향키, 실행 취소·붙여넣기 단축키, 두 번 누르기: 모델 그대로
  await drag(page, a, { x: a.x + 60, y: a.y + 70 });
  await click(page, await namePoint(page, 'A'));
  for (const key of ['Delete', 'ArrowRight', 'ControlOrMeta+z', 'ControlOrMeta+v']) {
    await page.keyboard.press(key);
    await frames(page);
  }
  const header = await namePoint(page, 'A');
  await page.mouse.dblclick(header.x, header.y);
  await expect(part(page, 'inlineEditor').locator('input')).toHaveCount(0);
  // 속성 패널 입력칸은 읽기만, 구조 편집 버튼과 툴바의 바꾸는 동작은 없다
  await expect(field(page, 'logicalName')).not.toBeEditable();
  await expect(part(page, 'inspector').locator(`[aria-label="${L.addColumn}"]`)).toHaveCount(0);
  // SPEC-CANVAS-001 M4: 테이블 추가는 아래 편집 도구 막대에 있고, 읽기 전용에서는 막대 부품이 없다
  await expect(part(page, 'editTools')).toHaveCount(0);
  // 관계 만들기 드래그: 연결 손잡이가 없고, 행을 끌어도 바뀌지 않는다(A → B)
  await expect(page.locator('[data-erd-connect-handle]:not([hidden])')).toHaveCount(0);
  const from = await page.evaluate(() => window.erdUiParts.rowPoint('A', 0, 4));
  const to = await page.evaluate(() => window.erdUiParts.rowPoint('B', 0, 60));
  if (!from || !to) throw new Error('no row points');
  await drag(page, from, to);
  expect(await model(page)).toEqual(before);
  expect(await page.evaluate(() => window.erdUiParts.changes())).toEqual([]);
  // 확대(보기 조작)는 된다
  await part(page, 'zoomButtons').locator(`[aria-label="${L.zoomIn}"]`).click();
  expect((await viewState(page)).zoom).toBeCloseTo(1.25, 5);
});

test('F-16 [F-16] 다중 선택 이동: 두 테이블을 고르고 하나를 끌면 둘 다 같은 거리만큼 움직이고, 툴바 실행 취소 한 번으로 돌아간다', async ({
  harness: page,
}) => {
  await mount(page);
  await frames(page);
  await click(page, await namePoint(page, 'A'));
  await click(page, await namePoint(page, 'B'), true);
  expect((await viewState(page)).selection).toEqual(['A', 'B']);
  const [a0, b0] = [await positionOf(page, 'A'), await positionOf(page, 'B')];
  const grab = await namePoint(page, 'A');
  await drag(page, grab, { x: grab.x + 33, y: grab.y + 57 });
  const [a1, b1] = [await positionOf(page, 'A'), await positionOf(page, 'B')];
  if (!a0 || !b0 || !a1 || !b1) throw new Error('no positions');
  const zoom = (await viewState(page)).zoom;
  const da = { x: a1.x - a0.x, y: a1.y - a0.y };
  expect({ x: b1.x - b0.x, y: b1.y - b0.y }).toEqual(da);
  expect(Math.abs(da.x - 33 / zoom)).toBeLessThanOrEqual(4);
  expect(Math.abs(da.y - 57 / zoom)).toBeLessThanOrEqual(4);
  // C·D는 그대로
  expect(await positionOf(page, 'C')).toEqual({ x: 0, y: 220 });
  expect(await positionOf(page, 'D')).toEqual({ x: 260, y: 220 });
  await tool(page, L.undo).click();
  expect([await positionOf(page, 'A'), await positionOf(page, 'B')]).toEqual([a0, b0]);
});

test('F-17 [F-17] 선택: 클릭, Shift 클릭, 빈 곳 클릭, 빈 곳에서 영역 드래그', async ({
  harness: page,
}) => {
  await mount(page);
  await frames(page);
  const selection = async () => (await viewState(page)).selection;
  await click(page, await namePoint(page, 'A'));
  expect(await selection()).toEqual(['A']);
  await click(page, await namePoint(page, 'C'), true);
  expect(await selection()).toEqual(['A', 'C']);
  await click(page, await worldPoint(page, -150, 350));
  expect(await selection()).toEqual([]);
  // 영역: A를 모두 담고 B·C·D에는 닿지 않는 사각형(빈 곳에서 시작). 겹침·포함 어느 방식이든 [A]
  const a = await page.evaluate(() => window.erdUiParts.tableRect('A'));
  const c = await page.evaluate(() => window.erdUiParts.tableRect('C'));
  const b = await page.evaluate(() => window.erdUiParts.tableRect('B'));
  if (!a || !b || !c) throw new Error('no table rects');
  let mode: string | null = null;
  await drag(
    page,
    { x: a.left - 40, y: a.top - 40 },
    { x: (a.right + b.left) / 2, y: (a.bottom + c.top) / 2 },
    async () => {
      mode = await page.evaluate(() => window.erdUiParts.inputMode());
    },
  );
  expect(mode).toBe('marquee');
  expect(await selection()).toEqual(['A']);
  // A와 C를 담는 영역
  await drag(
    page,
    { x: a.left - 40, y: a.top - 40 },
    { x: (a.right + b.left) / 2, y: c.bottom + 20 },
  );
  expect((await selection()).sort()).toEqual(['A', 'C']);
});

test('F-18 [F-18] 정렬 보조선: 다른 테이블 왼쪽 가장자리 4px 안에서 끄는 동안 보조선이 보이고 놓으면 가장자리에 붙는다', async ({
  harness: page,
}) => {
  await mount(page);
  await frames(page);
  const zoom = (await viewState(page)).zoom;
  const grab = await namePoint(page, 'C');
  // C(0, 220)를 오른쪽으로 263 월드(B·D 왼쪽 260에서 3), 아래로 160 끈다
  let guides: unknown[] = [];
  await drag(page, grab, { x: grab.x + 263 * zoom, y: grab.y + 160 * zoom }, async () => {
    guides = await page.evaluate(() => window.erdUiParts.guides());
  });
  expect(guides.length).toBeGreaterThanOrEqual(1);
  const c = await positionOf(page, 'C');
  expect(c?.x).toBe(260);
  expect(Math.abs((c?.y ?? NaN) - 380)).toBeLessThanOrEqual(4);
  // 놓은 뒤에는 보조선이 없다
  expect(await page.evaluate(() => window.erdUiParts.guides())).toEqual([]);
});

test('F-21 [F-21] 컬럼 속성 편집: 캔버스에서 컬럼을 누르고 속성 패널에서 타입·길이·NULL 여부를 바꾸면 모델에 반영되고 실행 취소로 돌아간다', async ({
  harness: page,
}) => {
  await mount(page);
  await frames(page);
  await click(page, await namePoint(page, 'A.name'));
  expect((await viewState(page)).selection).toEqual(['A.name']);
  const column = async () =>
    (await model(page)).tables.find((t) => t.id === 'A')?.columns.find((c) => c.id === 'A.name');
  const before = await model(page);
  await field(page, 'dataType').fill('TEXT');
  await field(page, 'dataType').press('Enter');
  await frames(page);
  await field(page, 'length').fill('80');
  await field(page, 'length').press('Enter');
  await frames(page);
  // SPEC-UI-003 M3: NOT NULL 단추(눌림 = NOT NULL)를 눌러 NOT NULL로 바꾼다
  await expect(field(page, 'nullable')).toHaveAttribute('aria-pressed', 'false');
  await field(page, 'nullable').click();
  await frames(page);
  expect(await column()).toMatchObject({ dataType: 'TEXT', length: 80, nullable: false });
  for (let k = 0; k < 3; k++) await tool(page, L.undo).click();
  expect(await model(page)).toEqual(before);
});

test('F-22·F-26 [F-22][F-26] 관계 만들기 드래그와 FK 자동 생성, 속성 패널 편집의 연쇄 결과', async ({
  harness: page,
}) => {
  await mount(page);
  await frames(page);
  const before = await model(page);
  // A의 왼쪽 연결 손잡이에서 C의 헤더로 끈다(SPEC-ENGINE-001 AC-ENG-014와 같은 방식).
  // SPEC-REL-001 개정 A5: 부모 키가 1컬럼이면 컬럼 행 놓기는 그 컬럼을 고르고(memo 행은 타입이 달라 거부), 헤더 놓기가 규칙(새 FK 컬럼)이다
  const from = await grabLeft(page, 'A');
  const to = await namePoint(page, 'C');
  if (!from) throw new Error('no row points');
  let mode: string | null = null;
  await drag(page, from, to, async () => {
    mode = await page.evaluate(() => window.erdUiParts.inputMode());
  });
  expect(mode).toBe('connecting');
  const created = await model(page);
  expect(created.relationships).toHaveLength(1);
  const rel = created.relationships[0];
  expect(rel).toMatchObject({ parentTableId: 'A', childTableId: 'C', parentColumnIds: ['A.a_id'] });
  // F-26: C에 FK 컬럼이 자동으로 생겼다(관계가 가리키는 자식 컬럼, 부모 PK와 같은 타입)
  const cBefore = before.tables.find((t) => t.id === 'C')?.columns ?? [];
  const cAfter = created.tables.find((t) => t.id === 'C')?.columns ?? [];
  expect(cAfter).toHaveLength(cBefore.length + 1);
  const fk = cAfter.find((c) => c.id === rel?.childColumnIds[0]);
  expect(cBefore.map((c) => c.id)).not.toContain(fk?.id);
  expect(fk?.dataType).toBe('INT');
  expect(rel?.parentCardinality).toBe('one');

  // 연쇄(SPEC-CORE-001 REQ-CORE-018): 캔버스에서 FK 컬럼을 누르고 속성 패널에서 NULL 허용을 켜면 부모 카디널리티가 zeroOrOne
  await click(page, await namePoint(page, fk?.id as string));
  expect((await viewState(page)).selection).toEqual([fk?.id]);
  // SPEC-UI-003 M3: NOT NULL 단추(눌림 = NOT NULL)를 눌러 NULL 허용으로 바꾼다
  await expect(field(page, 'nullable')).toHaveAttribute('aria-pressed', 'true');
  await field(page, 'nullable').click();
  await frames(page);
  const cascaded = await model(page);
  expect(cascaded.relationships[0]?.parentCardinality).toBe('zeroOrOne');
  await expect(part(page, 'inspector').locator('[data-erd-cascade]')).toContainText('zeroOrOne');

  // 툴바 실행 취소 두 번으로 처음 모델
  await tool(page, L.undo).click();
  await tool(page, L.undo).click();
  expect(await model(page)).toEqual(before);
});
