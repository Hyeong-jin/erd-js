// AC-ENG-020 자동 배치 워커 연동과 낡은 결과 처리 (SPEC-ENGINE-001 T-060·T-061, design.md §7, REQ-ENG-020).
// 벤치마크 데이터 1만 개. (2)~(4)는 각각 새 에디터. 결과 전달 시점은 붙잡는 워커 래퍼(e2e/support/held-worker.ts)가 정한다.
// "메인 스레드 긴 작업 기록에 배치 함수가 없다": CDP Profiler(메인 스레드만 표본을 뜬다)로 배치 함수 이름이 표본에 없는지 본다.
// 같은 판정이 실제로 잡는지는 워커 없이(메인 스레드 대체 실행) 같은 표본을 떠서 확인한다(마지막 시험).
import type { CDPSession, Page } from '@playwright/test';
import { expect, test } from './support/fixtures.js';

const TABLES = 10_000;
/** SPEC-CORE-001 배치 계산 함수(입력 준비 buildLayoutInput은 메인 스레드에서 하므로 넣지 않는다) */
const LAYOUT_FUNCTIONS = [
  'runLayoutRequest',
  'layoutPending',
  'layoutTables',
  'layoutSelection',
  'runSubset',
  'arrangeSelection',
  'resolveOverlaps',
  'layeredComponent',
  'splitComponents',
  'buildAdjacency',
  'skylinePack',
  'degreeGrid',
];

interface ProfileNode {
  callFrame: { functionName: string; url: string };
}

async function startProfile(page: Page): Promise<CDPSession> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
  await cdp.send('Profiler.start');
  return cdp;
}

async function layoutFunctionsSampled(
  cdp: CDPSession,
): Promise<{ hits: string[]; samples: number }> {
  const { profile } = (await cdp.send('Profiler.stop')) as {
    profile: { nodes: ProfileNode[]; samples?: number[] };
  };
  const hits = [
    ...new Set(
      profile.nodes
        .map((n) => n.callFrame.functionName)
        .filter((name) => LAYOUT_FUNCTIONS.includes(name)),
    ),
  ].sort();
  return { hits, samples: profile.samples?.length ?? 0 };
}

/** 엔진이 남긴 경고(브라우저 GL 드라이버 메시지 "GPU stall due to ReadPixels" 같은 것은 빼고)와 콘솔 오류 */
function consoleLog(page: Page): { warnings: string[]; errors: string[] } {
  const log = { warnings: [] as string[], errors: [] as string[] };
  page.on('console', (m) => {
    if (m.type() === 'warning' && m.text().startsWith('erd-js:')) log.warnings.push(m.text());
    if (m.type() === 'error') log.errors.push(m.text());
  });
  return log;
}

test('AC-ENG-020 (1): 첫 프레임 임시 격자, 배치 중 패닝, 적용까지 변경 이벤트 0, 메인 스레드에 배치 함수 없음, 선택 다시 배치 → 실행 취소 한 번', async ({
  harness: page,
}) => {
  const log = consoleLog(page);
  const cdp = await startProfile(page);
  const mounted = await page.evaluate(
    (n) => window.erdLayout.mount({ tables: n, positioned: false, hold: false, worker: 'real' }),
    TABLES,
  );
  expect(mounted.tables).toBe(TABLES);
  const first = await page.evaluate(() => window.erdLayout.firstFrame());
  console.log(`[AC-ENG-020 (1) first frame] ${JSON.stringify(first)}`);
  expect(first?.framesDrawn).toBeGreaterThanOrEqual(1);
  expect(first?.drawnTables).toBeGreaterThan(0);
  expect(first?.allUnplaced).toBe(true);
  expect(first?.appliedAtFirstFrame).toBe(0);
  expect(first?.requestsAtFirstFrame).toBe(1);
  expect(first?.grid).toMatchObject({ unplaced: TABLES, overlapFree: true });
  expect(first?.grid.cols).toBe(first?.grid.expectedCols);
  expect(first?.grid.rows).toBe(first?.grid.expectedRows);

  const applied = await page.evaluate(() =>
    window.erdLayout.waitApplied(1, { pan: true, timeoutMs: 90_000 }),
  );
  const changesAfterApply = await page.evaluate(() => window.erdLayout.changes());
  const check = await page.evaluate(() => window.erdLayout.checkResult(1));
  const stats = await page.evaluate(() => window.erdLayout.stats());
  const profile = await layoutFunctionsSampled(cdp);
  console.log(
    `[AC-ENG-020 (1) apply] ${JSON.stringify({ ...applied, changesAfterApply, check, stats, profile, warnings: log.warnings })}`,
  );
  expect(applied.frames).toBeGreaterThan(0);
  expect(applied.changesDuring).toBe(0);
  expect(changesAfterApply).toEqual([]);
  expect(check).toEqual({ checked: TABLES, matched: TABLES, mismatches: [] });
  expect(stats).toMatchObject({ requests: 1, applied: 1, discarded: 0, mode: 'worker' });
  expect(profile.samples).toBeGreaterThan(0);
  expect(profile.hits).toEqual([]);
  expect(log.warnings).toEqual([]);

  // 테이블 20개를 골라 선택 다시 배치 → 명령 하나, 실행 취소 한 번으로 되돌아감
  const chosen = mounted.ids.filter((_, i) => i % 500 === 7).slice(0, 20);
  expect(chosen).toHaveLength(20);
  const result = await page.evaluate(async (ids) => {
    const h = window.erdLayout;
    h.select(ids);
    const before = h.snapshot();
    h.relayout('selection');
    const posted = h.posted();
    await h.waitApplied(2, { pan: false });
    const others = h.tableIds().filter((id) => !ids.includes(id));
    const out = {
      posted,
      changes: h.changes(),
      allFromResult: h.checkResult(posted[1]?.id ?? -1),
      push: h.pushCheck(before, ids),
      selectedMoved: h.compare(before, others).mismatchCount,
      undo: h.undo(),
      afterUndo: 0,
      secondUndo: false,
    };
    await h.settle(2);
    out.afterUndo = h.compare(before).mismatchCount;
    out.secondUndo = h.undo();
    return out;
  }, chosen);
  console.log(`[AC-ENG-020 (1) relayout selection] ${JSON.stringify(result)}`);
  expect(result.posted.map((p) => p.kind)).toEqual(['pending', 'selection']);
  expect(result.changes).toEqual(['command']);
  // 개정 0.8.10(SPEC-LAYOUT-001 M7): (가) 모든 테이블이 선택 배치 응답 위치와 같음, (나) 위치가 바뀐 선택 밖 테이블은
  // 다른 모든 테이블과 간격 40 이상, (다) 선택·선택 밖 사이 겹침 0, (라) 선택한 테이블이 하나 이상 움직임
  expect(result.allFromResult).toEqual({ checked: TABLES, matched: TABLES, mismatches: [] });
  expect(result.push.closePushed).toBe(0);
  expect(result.push.crossOverlaps).toBe(0);
  expect(result.selectedMoved).toBeGreaterThan(0);
  expect(result.undo).toBe(true);
  expect(result.afterUndo).toBe(0);
  expect(result.secondUndo).toBe(false);
  expect(log.errors).toEqual([]);
});

test('AC-ENG-020 (2): 첫 결과를 붙잡은 채 Ta 끌기, Td execute (5000, 5000), Tb 삭제 → 풀면 셋은 그대로, 나머지는 결과 위치', async ({
  harness: page,
}) => {
  const log = consoleLog(page);
  const { ids } = await page.evaluate(
    (n) => window.erdLayout.mount({ tables: n, positioned: false, hold: true, worker: 'real' }),
    TABLES,
  );
  const [ta, td, tb] = [ids[100], ids[200], ids[300]] as [string, string, string];
  const held = await page.evaluate(() => window.erdLayout.waitHeld(1, 90_000));
  expect(held).toHaveLength(1);

  // Ta: 포인터로 헤더를 끌어 옮긴다
  const grab = await page.evaluate((id) => window.erdLayout.dragPoint(id), ta);
  await page.evaluate(() => window.erdLayout.settle(3));
  const before = await page.evaluate((id) => window.erdLayout.position(id), ta);
  await page.mouse.move(grab.x, grab.y);
  await page.mouse.down();
  await page.mouse.move(grab.x + 60, grab.y + 40);
  await page.mouse.move(grab.x + 150, grab.y + 90);
  await page.mouse.up();
  await page.evaluate(() => window.erdLayout.settle(3));
  const dragged = await page.evaluate((id) => window.erdLayout.position(id), ta);
  expect(before).toBeNull();
  expect(dragged).not.toBeNull();

  const r = await page.evaluate(
    async ({ td, tb, ta, id }) => {
      const h = window.erdLayout;
      const moved = h.execute({
        type: 'updateTable',
        tableId: td,
        set: { position: { x: 5000, y: 5000 } },
      });
      const removed = h.execute({ type: 'removeTable', tableId: tb });
      const changesBefore = h.changes().length;
      h.release(id);
      await h.waitApplied(1, { pan: false });
      return {
        moved,
        removed,
        changesBefore,
        changesAfter: h.changes().length,
        ta: h.position(ta),
        td: h.position(td),
        tb: h.position(tb),
        others: h.checkResult(id, [ta, td, tb]),
        posted: h.posted().length,
      };
    },
    { td, tb, ta, id: held[0] as number },
  );
  console.log(`[AC-ENG-020 (2)] ${JSON.stringify({ dragged, ...r, errors: log.errors })}`);
  expect(r.moved && r.removed).toBe(true);
  expect(r.ta).toEqual(dragged);
  expect(r.td).toEqual({ x: 5000, y: 5000 });
  expect(r.tb).toBeUndefined();
  expect(r.others).toEqual({ checked: TABLES - 3, matched: TABLES - 3, mismatches: [] });
  expect(r.changesAfter).toBe(r.changesBefore);
  expect(r.posted).toBe(1);
  expect(log.errors).toEqual([]);
});

test('AC-ENG-020 (3): 첫 결과를 붙잡은 채 Tc의 위치만 다른 스키마로 교체 → 풀면 Tc는 교체된 위치', async ({
  harness: page,
}) => {
  const { ids } = await page.evaluate(
    (n) => window.erdLayout.mount({ tables: n, positioned: false, hold: true, worker: 'real' }),
    TABLES,
  );
  const tc = ids[500] as string;
  const held = await page.evaluate(() => window.erdLayout.waitHeld(1, 90_000));
  const r = await page.evaluate(
    async ({ tc, id }) => {
      const h = window.erdLayout;
      const schema = JSON.parse(h.serializeJson()) as {
        tables: { id: string; position?: { x: number; y: number } }[];
      };
      for (const t of schema.tables) if (t.id === tc) t.position = { x: 7000, y: -70 };
      const loaded = h.load(JSON.stringify(schema));
      const replaced = h.position(tc);
      h.release(id);
      await h.waitApplied(1, { pan: false });
      return {
        loaded,
        replaced,
        tc: h.position(tc),
        others: h.checkResult(id, [tc]),
        posted: h.posted().length,
        changes: h.changes(),
      };
    },
    { tc, id: held[0] as number },
  );
  console.log(`[AC-ENG-020 (3)] ${JSON.stringify(r)}`);
  expect(r.loaded).toBe(true);
  expect(r.replaced).toEqual({ x: 7000, y: -70 });
  expect(r.tc).toEqual({ x: 7000, y: -70 });
  expect(r.others).toEqual({ checked: TABLES - 1, matched: TABLES - 1, mismatches: [] });
  expect(r.posted).toBe(1);
  expect(r.changes).toEqual(['replace']);
});

test('AC-ENG-020 (4): 전체 다시 배치 결과를 붙잡은 채 선택 다시 배치 → 첫 결과는 버림, 둘째만 명령 하나로, 실행 취소 한 번', async ({
  harness: page,
}) => {
  const { ids } = await page.evaluate(
    (n) => window.erdLayout.mount({ tables: n, positioned: true, hold: true, worker: 'real' }),
    TABLES,
  );
  const chosen = ids.filter((_, i) => i % 500 === 11).slice(0, 20);
  expect(chosen).toHaveLength(20);
  const r = await page.evaluate(async (chosen) => {
    const h = window.erdLayout;
    const noRequestAtMount = h.posted().length;
    h.select(chosen);
    const before = h.snapshot();
    h.relayout('all');
    await h.waitHeld(1, 90_000);
    h.relayout('selection');
    const held = await h.waitHeld(2, 90_000);
    const posted = h.posted();
    const [allId, selectionId] = [posted[0]?.id ?? -1, posted[1]?.id ?? -1];
    h.release(allId);
    await h.settle(3);
    const afterFirst = {
      changes: h.changes(),
      unchanged: h.compare(before).mismatchCount,
      stats: h.stats(),
    };
    h.release(selectionId);
    await h.waitApplied(1, { pan: false });
    const others = h.tableIds().filter((id) => !chosen.includes(id));
    const afterSecond = {
      changes: h.changes(),
      all: h.checkResult(selectionId),
      push: h.pushCheck(before, chosen),
      selectedMoved: h.compare(before, others).mismatchCount,
    };
    const undo = h.undo();
    await h.settle(2);
    return {
      noRequestAtMount,
      held,
      posted,
      afterFirst,
      afterSecond,
      undo,
      afterUndo: h.compare(before).mismatchCount,
      secondUndo: h.undo(),
    };
  }, chosen);
  console.log(`[AC-ENG-020 (4)] ${JSON.stringify(r)}`);
  expect(r.noRequestAtMount).toBe(0);
  expect(r.posted.map((p) => p.kind)).toEqual(['all', 'selection']);
  expect(r.afterFirst.changes).toEqual([]);
  expect(r.afterFirst.unchanged).toBe(0);
  expect(r.afterFirst.stats).toMatchObject({ discarded: 1, applied: 0 });
  expect(r.afterSecond.changes).toEqual(['command']);
  // 개정 0.8.10(SPEC-LAYOUT-001 M7): 결과를 통째로 씀, 밀린 선택 밖 테이블 간격 40 이상, 선택·선택 밖 겹침 0
  expect(r.afterSecond.all).toEqual({ checked: TABLES, matched: TABLES, mismatches: [] });
  expect(r.afterSecond.push.closePushed).toBe(0);
  expect(r.afterSecond.push.crossOverlaps).toBe(0);
  expect(r.afterSecond.selectedMoved).toBeGreaterThan(0);
  expect(r.undo).toBe(true);
  expect(r.afterUndo).toBe(0);
  expect(r.secondUndo).toBe(false);
});

test('T-060 워커를 쓸 수 없으면 메인 스레드 대체 실행: console.warn 한 번, 변경 이벤트 0 (배치 함수 표본 판정의 양성 대조)', async ({
  harness: page,
}) => {
  const log = consoleLog(page);
  const cdp = await startProfile(page);
  await page.evaluate(() =>
    window.erdLayout.mount({ tables: 1_000, positioned: false, hold: false, worker: 'none' }),
  );
  const applied = await page.evaluate(() => window.erdLayout.waitApplied(1, { pan: true }));
  const stats = await page.evaluate(() => window.erdLayout.stats());
  const changes = await page.evaluate(() => window.erdLayout.changes());
  const profile = await layoutFunctionsSampled(cdp);
  console.log(
    `[T-060 fallback] ${JSON.stringify({ applied, stats, changes, profile, warnings: log.warnings })}`,
  );
  expect(log.warnings).toHaveLength(1);
  expect(log.warnings[0]).toContain('Web Worker is unavailable');
  expect(stats).toMatchObject({ applied: 1, mode: 'main' });
  expect(changes).toEqual([]);
  expect(applied.changesDuring).toBe(0);
  expect(profile.hits.length).toBeGreaterThan(0);
});
