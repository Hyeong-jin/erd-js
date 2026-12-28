import type { Page } from '@playwright/test';
import { expect, test } from './support/fixtures.js';
import { ROW_KIND_DROP_OK } from '../src/render/render-data/rows.js';
import { decodePng } from './support/png.js';

// SPEC-REL-001 M2 AC-REL-011 손잡이·문턱·자기 참조 (REQ-REL-011, design.md §9.1·§9.2). 실제 포인터(page.mouse) 입력.
// Given 가까이 단계(배율 1)로 연 S0(test/support/rel-m2.ts s0Schema), 컬럼 행에 포인터를 올린 상태
// When (1) c.id 행 손잡이 판정 영역 크기를 읽고, (2) 손잡이를 누르고 2px만 움직여 놓고, (3) 원본 밖으로 나가지 않고 c.id 행에 놓고,
//      밖으로 나갔다 돌아와 (4가) c 헤더, (4나) c.id 행, (4다) c.cid 행에 각각 따로 놓고, (5) 6px 가장자리·순서 손잡이에서 끌면
// Then (1) 24×24 이상, 절반이 옆면 바깥 (2)·(3) 모델 그대로 (4가) 자기 참조 + c.parent_cid (4나) 자식 컬럼 c.id (4다) (4가)와 같음
//      (5) 연결 드래그·순서 변경. 중간 단계·읽기 전용에는 손잡이가 없다

const json = (page: Page) => page.evaluate(() => window.erdMulti.modelJson('first'));

async function mountS0(page: Page, options: { zoom?: number; readOnly?: boolean } = {}) {
  await page.evaluate(
    async ({ zoom, readOnly }) => {
      const m = window.erdMulti;
      await m.mount({ fixture: 'rel-s0', readOnly });
      m.setViewport('first', { x: -40, y: -40, zoom });
      await m.settle('first');
    },
    { zoom: options.zoom ?? 1, readOnly: options.readOnly ?? false },
  );
}

/** c의 row번째 행 오른쪽 옆면에서 dx 화면 px(양수 = 바깥) */
async function rightOf(page: Page, row: number, dx: number) {
  const r = await page.evaluate(() => window.erdMulti.tableClientRect('first', 'c'));
  const p = await page.evaluate((k) => window.erdMulti.rowPoint('first', 'c', k, 0), row);
  return { x: r.right + dx, y: p.y };
}

/** 테이블 헤더에 올려 띄운 연결 손잡이(side 1 오른쪽) 가운데의 페이지 좌표 */
async function grab(page: Page, tableId: string, side: 1 | -1 = 1) {
  const at = await page.evaluate((id) => window.erdMulti.headerPoint('first', id), tableId);
  await page.mouse.move(at.x, at.y);
  const handles = await page.evaluate(() => window.erdMulti.connectHandles('first'));
  const h = handles.find((x) => x.tableId === tableId && x.side === side);
  if (!h) throw new Error(`no handle ${tableId}`);
  return { x: (h.rect.left + h.rect.right) / 2, y: (h.rect.top + h.rect.bottom) / 2 };
}

async function path(page: Page, points: readonly { x: number; y: number }[]) {
  const [first, ...rest] = points;
  if (!first) return;
  await page.mouse.move(first.x, first.y);
  await page.mouse.down();
  for (const p of rest) await page.mouse.move(p.x, p.y, { steps: 3 });
  await page.mouse.up();
  await page.evaluate(() => window.erdMulti.settle('first'));
}

const relationships = async (page: Page) =>
  (JSON.parse(await json(page)) as { relationships: Record<string, unknown>[] }).relationships;

test('AC-REL-011: 바깥 손잡이 24×24, 문턱, 벗어났다 돌아온 자기 참조, 기존 구역', async ({
  harness: page,
}) => {
  await mountS0(page);
  const initial = await json(page);

  // (1) 테이블에 포인터를 올리면 양 옆 바깥에 손잡이가 하나씩 있고 상자는 28×28, 3분의 1(9px)이 테이블에 겹치고 높이 가운데다(2026-12-22 개정)
  const over = await page.evaluate(() => window.erdMulti.rowPoint('first', 'c', 1, 40));
  await page.mouse.move(over.x, over.y);
  const handles = await page.evaluate(() => window.erdMulti.connectHandles('first'));
  const table = await page.evaluate(() => window.erdMulti.tableClientRect('first', 'c'));
  console.log(`[AC-REL-011 (1)] handles=${JSON.stringify(handles)} table=${JSON.stringify(table)}`);
  expect(handles.map((h) => h.side).sort()).toEqual([-1, 1]);
  for (const h of handles) {
    expect(h.rect.right - h.rect.left).toBeCloseTo(28, 5);
    expect(h.rect.bottom - h.rect.top).toBeCloseTo(28, 5);
    expect(h.side === 1 ? h.rect.left - table.right : table.left - h.rect.right).toBeCloseTo(-9, 5);
    expect((h.rect.top + h.rect.bottom) / 2).toBeCloseTo((table.top + table.bottom) / 2, 5);
  }

  // (2) 바깥 손잡이를 누르고 2px만 움직여 놓는다 → 명령 없음
  const out6 = await grab(page, 'c');
  await path(page, [out6, { x: out6.x + 2, y: out6.y }]);
  expect(await json(page)).toBe(initial);

  // (3) 원본 밖으로 나가지 않고 c.id 행에 놓는다 → 명령 없음
  const in20 = await page.evaluate(() => window.erdMulti.rowPoint('first', 'c', 1, 20));
  await path(page, [await grab(page, 'c'), { x: in20.x + 10, y: in20.y }, in20]);
  expect(await json(page)).toBe(initial);

  // (4다) 나갔다 돌아와 c.cid 행(부모 키 자신): 그 컬럼은 FK로 쓸 수 없지만 헤더에 놓은 것과 같은 자기 참조다(2026-12-22)
  const far = await rightOf(page, 1, 120);
  const cid = await page.evaluate(() => window.erdMulti.rowPoint('first', 'c', 0, 40));
  await grab(page, 'c');
  await page.mouse.move(out6.x, out6.y);
  await page.mouse.down();
  await page.mouse.move(far.x, far.y, { steps: 3 });
  await page.mouse.move(cid.x, cid.y, { steps: 3 });
  const drop = await page.evaluate(() => window.erdMulti.connectDrop('first'));
  console.log(`[AC-REL-011 (4다)] drop=${JSON.stringify(drop)}`);
  expect(drop).toMatchObject({ tableId: 'c', columnId: 'c.cid', rejection: null });
  await page.mouse.up();
  expect((await relationships(page))[0]).toMatchObject({
    parentTableId: 'c',
    childTableId: 'c',
    childColumnIds: ['c.parent_cid'],
  });
  await page.evaluate(() => window.erdMulti.undo('first'));
  expect(await json(page)).toBe(initial);

  // (4가) 나갔다 돌아와 c 헤더 → 자기 참조, 새 소유 c.parent_cid
  const header = await page.evaluate(() => window.erdMulti.headerPoint('first', 'c'));
  await path(page, [await grab(page, 'c'), far, header]);
  const a = await relationships(page);
  console.log(`[AC-REL-011 (4가)] ${JSON.stringify(a)}`);
  expect(a).toHaveLength(1);
  expect(a[0]).toMatchObject({
    parentTableId: 'c',
    childTableId: 'c',
    childColumnIds: ['c.parent_cid'],
  });
  await page.evaluate(() => window.erdMulti.undo('first'));
  expect(await json(page)).toBe(initial);

  // (4나) 나갔다 돌아와 c.id 행 → 자식 컬럼 c.id(연결, 새 컬럼 없음)
  const cId = await page.evaluate(() => window.erdMulti.rowPoint('first', 'c', 1, 40));
  await path(page, [await grab(page, 'c'), far, cId]);
  const b = await relationships(page);
  console.log(`[AC-REL-011 (4나)] ${JSON.stringify(b)}`);
  expect(b[0]).toMatchObject({ parentTableId: 'c', childTableId: 'c', childColumnIds: ['c.id'] });
  expect(await page.evaluate(() => window.erdMulti.columnIds('first', 'c'))).toEqual([
    'c.cid',
    'c.id',
  ]);
  await page.evaluate(() => window.erdMulti.undo('first'));

  // (5) 행의 가장자리는 테이블 끌기, 순서 손잡이(안쪽 12~24 화면 px)는 순서 변경
  const edge = await page.evaluate(() => window.erdMulti.rowPoint('first', 'c', 1, 3));
  await page.mouse.move(edge.x, edge.y);
  await page.mouse.down();
  await page.mouse.move(edge.x - 30, edge.y + 30, { steps: 3 });
  expect(await page.evaluate(() => window.erdMulti.inputMode('first'))).toBe('dragging');
  await page.keyboard.press('Escape');
  await page.mouse.up();
  const grip = await page.evaluate(() => window.erdMulti.rowPoint('first', 'c', 1, 18));
  await page.mouse.move(grip.x, grip.y);
  await page.mouse.down();
  await page.mouse.move(grip.x, grip.y - 20, { steps: 3 });
  expect(await page.evaluate(() => window.erdMulti.inputMode('first'))).toBe('reordering');
  await page.keyboard.press('Escape');
  await page.mouse.up();
  expect(await json(page)).toBe(initial);
});

test('AC-REL-011: 멀리 단계와 읽기 전용에는 연결 손잡이가 없다', async ({ harness: page }) => {
  for (const options of [{ zoom: 0.2 }, { readOnly: true }]) {
    await mountS0(page, options);
    const over = await page.evaluate(() => window.erdMulti.rowPoint('first', 'c', 1, 40));
    await page.mouse.move(over.x, over.y);
    expect(await page.evaluate(() => window.erdMulti.connectHandles('first'))).toEqual([]);
    const out = await rightOf(page, 1, 22);
    await page.mouse.move(out.x, out.y);
    await page.mouse.down();
    await page.mouse.move(out.x + 40, out.y + 40, { steps: 3 });
    expect(await page.evaluate(() => window.erdMulti.inputMode('first'))).not.toBe('connecting');
    await page.mouse.up();
  }
});
test('AC-REL-012: 미리보기 — 스냅 대상이 바뀔 때만 경로 계산, 휠 확대·자동 패닝에도 시작점은 원본 행 도킹 점', async ({
  harness: page,
}) => {
  await mountS0(page);
  const start = await grab(page, 'p1');
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 200, start.y + 40, { steps: 2 });
  const preview = () => page.evaluate(() => window.erdMulti.connectPreview('first'));
  // (1) c.id 행 스냅 안에서 30번 움직여도 경로 계산 횟수 그대로
  const cId = await page.evaluate(() => window.erdMulti.rowPoint('first', 'c', 1, 40));
  await page.mouse.move(cId.x, cId.y);
  const at = (await preview())?.routeCount ?? -1;
  for (let k = 0; k < 30; k++) await page.mouse.move(cId.x + (k % 7), cId.y + (k % 5) - 2);
  expect((await preview())?.routeCount).toBe(at);
  // (2) c.cid 행으로 옮기면 정확히 1 늘고 선분 3개 이하
  const cCid = await page.evaluate(() => window.erdMulti.rowPoint('first', 'c', 0, 40));
  await page.mouse.move(cCid.x, cCid.y);
  const snapped = await preview();
  expect(snapped?.routeCount).toBe(at + 1);
  expect(snapped?.segments.length).toBeLessThanOrEqual(3);
  // (3) 빈 곳에서 10번 → 정확히 10
  const canvas = await page.evaluate(() => window.erdMulti.canvasClientRect('first'));
  const empty = { x: canvas.left + 700, y: canvas.top + 520 };
  await page.mouse.move(empty.x, empty.y);
  const before = (await preview())?.routeCount ?? -1;
  for (let k = 1; k <= 10; k++) await page.mouse.move(empty.x + k, empty.y);
  expect((await preview())?.routeCount).toBe(before + 10);
  const dock = await page.evaluate(() => window.erdMulti.worldRow('first', 'p1', 0));
  const firstPoint = async () => (await preview())?.segments[0] ?? [NaN, NaN, NaN, NaN];
  // (4) 휠로 두 배 확대
  await page.mouse.wheel(0, -Math.log(2) / 0.002);
  await page.evaluate(() => window.erdMulti.settle('first'));
  const zoomed = await page.evaluate(() => window.erdMulti.getViewport('first'));
  const f4 = await firstPoint();
  console.log(
    `[AC-REL-012 (4)] zoom=${zoomed.zoom} first=${JSON.stringify(f4)} dock=${JSON.stringify(dock)}`,
  );
  expect(Math.abs((f4[0] as number) - (dock.x + dock.w))).toBeLessThanOrEqual(0.01);
  expect(Math.abs((f4[1] as number) - dock.rowY)).toBeLessThanOrEqual(0.01);
  // (5) 오른쪽 가장자리 띠에 1초
  const v0 = await page.evaluate(() => window.erdMulti.getViewport('first'));
  await page.mouse.move(canvas.right - 6, canvas.top + 300);
  await page.waitForTimeout(1_000);
  const v1 = await page.evaluate(() => window.erdMulti.getViewport('first'));
  const f5 = await firstPoint();
  console.log(
    `[AC-REL-012 (5)] v0=${JSON.stringify(v0)} v1=${JSON.stringify(v1)} first=${JSON.stringify(f5)}`,
  );
  expect(v1.x).toBeGreaterThan(v0.x);
  expect(Math.abs((f5[0] as number) - (dock.x + dock.w))).toBeLessThanOrEqual(0.01);
  expect(Math.abs((f5[1] as number) - dock.rowY)).toBeLessThanOrEqual(0.01);
  await page.keyboard.press('Escape');
  await page.mouse.up();
});

test('AC-REL-013: 놓을 수 있음 행 표시(흑백에서도 보임), FK로 쓸 수 없는 행도 놓을 수 있음, 놓은 뒤 선택·초점', async ({
  harness: page,
}) => {
  await page.evaluate(async () => {
    const m = window.erdMulti;
    await m.mount({ fixture: 'rel-013' });
    m.setViewport('first', { x: -40, y: -40, zoom: 1 });
    await m.settle('first');
  });
  const start = await grab(page, 'p1');
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 40, start.y + 40, { steps: 2 });
  // (2) c 위: c.id도, FK로 쓸 수 없는 c.cid(비식별 자식 PK)도 놓을 수 있음(2026-12-22 사용자 결정)
  const cId = await page.evaluate(() => window.erdMulti.rowPoint('first', 'c', 1, 30));
  await page.mouse.move(cId.x, cId.y, { steps: 2 });
  await page.evaluate(() => window.erdMulti.settle('first'));
  const kinds = await page.evaluate(() => [
    window.erdMulti.rowKind('first', 'c', 'c.id'),
    window.erdMulti.rowKind('first', 'c', 'c.cid'),
  ]);
  console.log(`[AC-REL-013 (2)] kinds c.id=${kinds[0]} c.cid=${kinds[1]}`);
  expect(kinds.map((kind) => Number(kind) & ROW_KIND_DROP_OK)).toEqual([
    ROW_KIND_DROP_OK,
    ROW_KIND_DROP_OK,
  ]);
  const c = await page.evaluate(() => window.erdMulti.tableClientRect('first', 'c'));
  const rowTop = async (row: number) =>
    (await page.evaluate((k) => window.erdMulti.rowPoint('first', 'c', k, 0), row)).y - 12;
  const shot = decodePng(
    await page.screenshot({
      clip: { x: c.left, y: c.top, width: c.right - c.left, height: c.bottom - c.top },
    }),
  );
  const gray = (x: number, y: number) => {
    const i = (Math.round(y) * shot.width + Math.round(x)) * 4;
    const d = shot.data;
    return 0.299 * (d[i] as number) + 0.587 * (d[i + 1] as number) + 0.114 * (d[i + 2] as number);
  };
  // 놓을 수 있는 행: 왼쪽 2px 막대(옆 바탕과 밝기가 다름)
  for (const row of [0, 1]) {
    const y = (await rowTop(row)) - c.top;
    const bar = Math.abs(gray(3, y + 12) - gray(10, y + 3));
    console.log(`[AC-REL-013 (2)] row=${row} bar=${bar}`);
    expect(bar, `row ${row}`).toBeGreaterThan(20);
  }

  // (3) 타입이 다른 t.name 행 위에 머물러도 거부 이유가 뜨지 않는다(놓으면 새 FK 컬럼으로 만든다)
  const tName = await page.evaluate(() => window.erdMulti.rowPoint('first', 't', 1, 30));
  await page.mouse.move(tName.x, tName.y, { steps: 2 });
  await page.evaluate(() => window.erdMulti.settle('first'));
  expect(await page.evaluate(() => window.erdMulti.rejectionRect('first'))).toBeNull();
  expect(
    Number(await page.evaluate(() => window.erdMulti.rowKind('first', 't', 't.name'))) &
      ROW_KIND_DROP_OK,
  ).toBe(ROW_KIND_DROP_OK);

  // (4) c.id 행에 놓으면 자식 컬럼 c.id(연결), 새 관계가 선택되고 키보드 초점이 그 관계에 있다
  await page.mouse.move(cId.x, cId.y, { steps: 2 });
  await page.mouse.up();
  await page.evaluate(() => window.erdMulti.settle('first'));
  const after = await page.evaluate(() => ({
    rels: JSON.parse(window.erdMulti.modelJson('first')).relationships as {
      id: string;
      childColumnIds: string[];
    }[],
    selection: window.erdMulti.getSelection('first'),
    focus: window.erdMulti.getFocus('first'),
    kinds: [
      window.erdMulti.rowKind('first', 'c', 'c.id'),
      window.erdMulti.rowKind('first', 'c', 'c.cid'),
    ],
  }));
  console.log(`[AC-REL-013 (4)] ${JSON.stringify(after)}`);
  expect(after.rels).toHaveLength(1);
  expect(after.rels[0]?.childColumnIds).toEqual(['c.id']);
  expect(after.selection).toEqual([after.rels[0]?.id]);
  expect(after.focus).toMatchObject({ kind: 'relationship', id: after.rels[0]?.id });
  // 드래그가 끝나면 놓기 표시가 지워진다
  expect(after.kinds.every((k) => (k & (32 | 64)) === 0)).toBe(true);
});
