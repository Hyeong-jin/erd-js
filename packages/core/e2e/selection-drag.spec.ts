import type { Page } from '@playwright/test';
import { decodePng } from './support/png.js';
import { expect, test } from './support/fixtures.js';

// AC-ENG-013 선택, 다중 드래그, 정렬 보조선, 그룹 이동 (REQ-ENG-013, T-037·T-038·T-039).
// Given 테이블 10개(그룹 하나에 3개 포함, test/support/selection-schema.ts)
// When 클릭, Shift 클릭, 빈 곳에서 영역 드래그로 선택하고, 선택한 4개를 끌어 다른 테이블의 왼쪽 가장자리에서 4px 이내에 놓고,
//      그룹 상자를 끌면
// Then 각 선택 결과가 기대한 집합과 같다. 놓을 때 보조선이 표시되고 위치가 가장자리에 맞춰진다.
//      그룹을 끌면 그룹 안 테이블 3개가 같은 거리만큼 움직인다. 각 드래그는 실행 취소 한 번으로 원래 위치로 돌아간다.
// 입력은 모두 실제 포인터(page.mouse, page.keyboard)다.
// 영역 선택 기본 방식(intersect·contain)은 결정 대기다(progress.md §E.2 M2a 차단 보고). 그래서 영역 사각형은 두 방식의 결과가
// 같도록(대상 테이블을 모두 담고 다른 테이블에는 닿지 않게) 잡고, 두 방식 모두에서 같은 시나리오를 돌린다.

const ZOOM = 0.7;
/** 선택 테두리 색 #DD6A2E (design-direction.md §3 selection 선) */
const SELECTION_RGB = [0xdd, 0x6a, 0x2e];

interface Pt {
  x: number;
  y: number;
}

const header = (page: Page, id: string): Promise<Pt> =>
  page.evaluate((t) => window.erdHarness.headerPoint(t), id);
const selection = (page: Page): Promise<string[]> =>
  page.evaluate(() => window.erdHarness.getSelection());
const positions = (page: Page, ids: string[]) =>
  page.evaluate((list) => list.map((id) => window.erdHarness.modelPosition(id)), ids);

async function click(page: Page, at: Pt, shift = false): Promise<void> {
  if (shift) await page.keyboard.down('Shift');
  await page.mouse.click(at.x, at.y);
  if (shift) await page.keyboard.up('Shift');
}

async function frame(page: Page): Promise<void> {
  await page.evaluate(() => window.erdHarness.nextFrame());
}

for (const marqueeMode of ['intersect', 'contain'] as const) {
  test(`AC-ENG-013: 클릭·Shift 클릭·영역 선택, 4개 끌기와 보조선, 그룹 끌기, 실행 취소 (영역 방식 ${marqueeMode})`, async ({
    harness: page,
  }) => {
    test.setTimeout(120_000);
    const rects = await page.evaluate(
      async ({ mode, zoom }) => {
        const h = window.erdHarness;
        await h.mount({ tables: 0, fixture: 'selection', marqueeMode: mode });
        h.setViewport({ x: -60, y: -60, zoom });
        await h.settle();
        const out: Record<string, { x: number; y: number; w: number; h: number }> = {};
        for (let k = 1; k <= 10; k++) {
          const r = h.tableRect(`t${k}`);
          if (r) out[`t${k}`] = r;
        }
        return out;
      },
      { mode: marqueeMode, zoom: ZOOM },
    );
    const r = (id: string) => {
      const value = rects[id];
      if (!value) throw new Error(`no rect ${id}`);
      return value;
    };

    // 1. 클릭 → [t1], Shift 클릭 → [t1, t3], 빈 곳 클릭 → []
    await click(page, await header(page, 't1'));
    expect(await selection(page)).toEqual(['t1']);
    await click(page, await header(page, 't3'), true);
    expect(await selection(page)).toEqual(['t1', 't3']);
    const emptyPoint = await page.evaluate(() => window.erdHarness.worldToClient(260, -40));
    await click(page, emptyPoint);
    expect(await selection(page)).toEqual([]);

    // 2. 영역 선택: t2·t3을 모두 담고 t1·t4와 둘째 행에는 닿지 않는 사각형 → [t2, t3]
    const t1 = r('t1');
    const t3 = r('t3');
    const t4 = r('t4');
    const fromWorld = { x: (t1.x + t1.w + r('t2').x) / 2, y: -30 };
    const toWorld = { x: (t3.x + t3.w + t4.x) / 2, y: t3.y + t3.h + 20 };
    const [from, to] = await page.evaluate(
      ([a, b]) => [
        window.erdHarness.worldToClient(a.x, a.y),
        window.erdHarness.worldToClient(b.x, b.y),
      ],
      [fromWorld, toWorld] as const,
    );
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2);
    await page.mouse.move(to.x, to.y);
    await frame(page);
    const during = await page.evaluate(() => ({
      mode: window.erdHarness.inputMode(),
      rect: window.erdHarness.marqueeRect(),
      overlay: window.erdHarness.lastFrame().drawCallsByPipeline.overlay ?? 0,
    }));
    await page.mouse.up();
    expect(during.mode).toBe('marquee');
    expect(during.rect).not.toBeNull();
    expect(during.overlay).toBe(1);
    expect(await selection(page)).toEqual(['t2', 't3']);

    // 선택 테두리: 선택한 t2의 왼쪽 테두리 픽셀이 선택색이다
    await frame(page);
    const edge = await page.evaluate(
      (t) => window.erdHarness.worldToClient(t.x, t.y + t.h / 2),
      r('t2'),
    );
    const shot = decodePng(
      await page.screenshot({
        clip: { x: Math.round(edge.x), y: Math.round(edge.y), width: 1, height: 1 },
      }),
    );
    const px = [shot.data[0] ?? 0, shot.data[1] ?? 0, shot.data[2] ?? 0];
    console.log(`[AC-ENG-013 ${marqueeMode}] selection border pixel rgb=${px.join(',')}`);
    px.forEach((c, k) => expect(Math.abs(c - (SELECTION_RGB[k] ?? 0))).toBeLessThanOrEqual(8));

    // 3. 4개 선택(t1 클릭, t2·t3·t4 Shift 클릭) 뒤 t1 헤더를 잡고 아래로 100px, 오른쪽으로 3px 끈다.
    //    선택 경계 상자 왼쪽(x = 0)이 t6 왼쪽 가장자리(x = 0)에서 화면 3px → 보조선 표시, x = 0에 붙음
    await click(page, await header(page, 't1'));
    for (const id of ['t2', 't3', 't4']) await click(page, await header(page, id), true);
    expect(await selection(page)).toEqual(['t1', 't2', 't3', 't4']);
    const ids4 = ['t1', 't2', 't3', 't4'];
    const before4 = await positions(page, ids4);
    const grab = await header(page, 't1');
    await page.mouse.move(grab.x, grab.y);
    await page.mouse.down();
    await page.mouse.move(grab.x + 2, grab.y + 50);
    await page.mouse.move(grab.x + 3, grab.y + 100);
    await frame(page);
    const dragging = await page.evaluate(() => ({
      guides: window.erdHarness.guides(),
      held: window.erdHarness.inputMode(),
      overlay: window.erdHarness.lastFrame().drawCallsByPipeline.overlay ?? 0,
      model: window.erdHarness.modelPosition('t1'),
    }));
    await page.mouse.up();
    console.log(`[AC-ENG-013 ${marqueeMode}] guides at drop=${JSON.stringify(dragging.guides)}`);
    expect(dragging.held).toBe('dragging');
    expect(dragging.guides.some((g) => g.axis === 'x' && g.at === 0)).toBe(true);
    expect(dragging.overlay).toBe(1);
    // 드래그 중에는 모델이 바뀌지 않는다
    expect(dragging.model).toEqual(before4[0]);
    const after4 = await positions(page, ids4);
    expect(after4[0]?.x).toBe(0);
    const dy = (after4[0]?.y ?? 0) - (before4[0]?.y ?? 0);
    expect(dy).toBeCloseTo(100 / ZOOM, 6);
    after4.forEach((p, k) => {
      expect(p?.x).toBe(before4[k]?.x);
      expect(p?.y).toBeCloseTo((before4[k]?.y ?? 0) + dy, 9);
    });
    expect(await page.evaluate(() => window.erdHarness.guides())).toEqual([]);
    // 실행 취소 한 번으로 원래 위치
    expect(await page.evaluate(() => window.erdHarness.undo())).toBe(true);
    expect(await positions(page, ids4)).toEqual(before4);
    expect(await page.evaluate(() => window.erdHarness.canUndo())).toBe(false);

    // 4. 그룹 상자 끌기: t6 왼쪽 위 바깥 8px(그룹 상자 안, 테이블 밖)을 잡고 (40, 30) 끈다
    const members = ['t6', 't7', 't8'];
    const beforeGroup = await positions(page, [...members, 't9']);
    const t6 = r('t6');
    const g = await page.evaluate((p) => window.erdHarness.worldToClient(p.x, p.y), {
      x: t6.x - 8,
      y: t6.y - 8,
    });
    await page.mouse.move(g.x, g.y);
    await page.mouse.down();
    await page.mouse.move(g.x + 20, g.y + 15);
    await page.mouse.move(g.x + 40, g.y + 30);
    await page.mouse.up();
    expect(await page.evaluate(() => window.erdHarness.selectionItems())).toEqual([
      { kind: 'group', id: 'g1' },
    ]);
    const afterGroup = await positions(page, [...members, 't9']);
    const delta = {
      x: (afterGroup[0]?.x ?? 0) - (beforeGroup[0]?.x ?? 0),
      y: (afterGroup[0]?.y ?? 0) - (beforeGroup[0]?.y ?? 0),
    };
    console.log(`[AC-ENG-013 ${marqueeMode}] group delta=${JSON.stringify(delta)}`);
    // 화면 (40, 30) = 월드 (57.1, 42.9). 붙이기가 있으면 화면 4px(월드 5.7) 안에서 달라질 수 있다
    expect(Math.abs(delta.x - 40 / ZOOM)).toBeLessThanOrEqual(4 / ZOOM + 1e-9);
    expect(Math.abs(delta.y - 30 / ZOOM)).toBeLessThanOrEqual(4 / ZOOM + 1e-9);
    members.forEach((_, k) => {
      expect(afterGroup[k]?.x).toBeCloseTo((beforeGroup[k]?.x ?? 0) + delta.x, 9);
      expect(afterGroup[k]?.y).toBeCloseTo((beforeGroup[k]?.y ?? 0) + delta.y, 9);
    });
    expect(afterGroup[3]).toEqual(beforeGroup[3]);
    expect(await page.evaluate(() => window.erdHarness.undo())).toBe(true);
    expect(await positions(page, [...members, 't9'])).toEqual(beforeGroup);
    expect(await page.evaluate(() => window.erdHarness.glError())).toBe(0);
  });
}
