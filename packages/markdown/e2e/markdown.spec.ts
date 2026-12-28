// SPEC-UI-001 M2 — 마크다운 연동 브라우저 확인. 실제 엔진(createErd, WebGL2 SwiftShader)과 IntersectionObserver·스크롤로
// AC-UI-014(편집 결과 전달), AC-UI-015(동시 엔진 상한·정지 이미지), AC-UI-016(손실 덮개·자체 복원·재부착·복원 대기 시간 상한),
// AC-UI-025(실시간 미리보기), plan.md B-2(축출된 컨텍스트의 손실·복원 알림 관찰), 결정 O8(WebGL2 미지원)을 본다.
// 페이지 HTML은 전역 준비가 Node에서 markdown-it와 어댑터로 만들었다(support/site.ts).
import { test as base, expect, type Page } from '@playwright/test';
import type { StartOptions } from './support/page-api.js';
import './support/page-api.js';

interface PageLog {
  readonly errors: string[];
  readonly warnings: string[];
}

const test = base.extend<{ log: PageLog }>({
  log: async ({ page }, use) => {
    const log: PageLog = { errors: [], warnings: [] };
    page.on('pageerror', (error) => log.errors.push(`pageerror: ${error.message}`));
    page.on('console', (message) => {
      if (message.type() === 'error') log.errors.push(message.text());
      if (message.type() === 'warning') log.warnings.push(message.text());
    });
    await use(log);
  },
});

const baseUrl = (): string => {
  const url = process.env.ERD_MD_E2E_BASE_URL;
  if (!url) throw new Error('ERD_MD_E2E_BASE_URL is not set (global setup did not run)');
  return url;
};

const TOO_MANY = /Too many active WebGL contexts/i;

async function open(page: Page, file: string, options: StartOptions = {}): Promise<string[]> {
  await page.goto(`${baseUrl()}${file}`);
  await page.waitForFunction(() => 'erdMd' in window);
  return page.evaluate((o) => window.erdMd.start(o), options);
}

const frames = (page: Page, n = 2) =>
  page.evaluate(async (count) => {
    for (let k = 0; k < count; k++) await new Promise((r) => requestAnimationFrame(() => r(null)));
  }, n);

interface Settled {
  readonly states: Record<string, string | null>;
  readonly engines: number;
}

/** 블록 상태와 엔진 수가 연속 세 번(두 프레임 간격) 같을 때까지 기다린다(한 프레임에 부착 하나라 몇 프레임 걸린다) */
async function settle(page: Page, timeoutMs = 15_000): Promise<Settled> {
  const deadline = Date.now() + timeoutMs;
  let prev = '';
  let stable = 0;
  while (Date.now() < deadline) {
    await frames(page);
    const snap = await page.evaluate(() =>
      JSON.stringify({ states: window.erdMd.states(), engines: window.erdMd.engineCount() }),
    );
    if (snap === prev) {
      if (++stable >= 3) return JSON.parse(snap) as Settled;
    } else {
      prev = snap;
      stable = 0;
    }
  }
  throw new Error(`blocks did not settle: ${prev}`);
}

const scrollTo = (page: Page, y: number) => page.evaluate((top) => window.scrollTo(0, top), y);

/** 같은 줄 수의 두 텍스트에서 다른 줄 */
function changedLines(a: string, b: string): { before: string; after: string }[] {
  const x = a.split('\n');
  const y = b.split('\n');
  expect(y.length, 'line count').toBe(x.length);
  return x.flatMap((line, i) => (line === y[i] ? [] : [{ before: line, after: y[i] ?? '' }]));
}

const UPDATE_NAME_TYPE = {
  type: 'updateColumn',
  tableId: 'member',
  columnId: 'member.name',
  set: { dataType: 'TEXT' },
};

test.describe('AC-UI-014 편집 결과 전달', () => {
  test('AC-UI-014 일반 블록 B1·B2와 자리표시 블록 P1(data-erd-line 42)이 모두 에디터가 되고, 편집마다 onChange 한 번에 표준 텍스트(바뀐 줄 1줄)·블록 요소·줄 번호(P1 42, B1 undefined)가 온다', async ({
    page,
    log,
  }) => {
    const names = await open(page, 'edit.html', { height: 220 });
    expect(names).toEqual(['B1', 'B2', 'P1']);
    const s = await settle(page);
    expect(s.states).toEqual({ B1: 'attached', B2: 'attached', P1: 'attached' });
    expect(
      await page.evaluate(() => document.querySelectorAll('.erd-js-frame canvas').length),
    ).toBe(3);

    // (1) P1에서 컬럼 타입 하나를 바꾼다
    const p1Source = await page.evaluate(() => window.erdMd.source('P1'));
    expect(await page.evaluate((c) => window.erdMd.execute('P1', c), UPDATE_NAME_TYPE)).toBe(true);
    let changes = await page.evaluate(() => window.erdMd.changes());
    expect(changes).toHaveLength(1);
    expect(changes[0]?.block).toBe('P1');
    expect(changes[0]?.isBlockElement).toBe(true);
    expect(changes[0]?.line).toBe(42);
    const p1Diff = changedLines(p1Source, changes[0]?.text ?? '');
    console.log(`[AC-UI-014 (1)] onChange calls=1 line=42 diff=${JSON.stringify(p1Diff)}`);
    expect(p1Diff).toEqual([{ before: '  name VARCHAR', after: '  name TEXT' }]);

    // (2) B1에서 컬럼 타입 하나를 바꾼다
    const b1Source = await page.evaluate(() => window.erdMd.source('B1'));
    expect(await page.evaluate((c) => window.erdMd.execute('B1', c), UPDATE_NAME_TYPE)).toBe(true);
    changes = await page.evaluate(() => window.erdMd.changes());
    expect(changes).toHaveLength(2);
    expect(changes[1]?.block).toBe('B1');
    expect(changes[1]?.isBlockElement).toBe(true);
    expect(changes[1]?.hasLineKey).toBe(true);
    expect(changes[1]?.line).toBeUndefined();
    const b1Diff = changedLines(b1Source, changes[1]?.text ?? '');
    console.log(`[AC-UI-014 (2)] onChange calls=1 line=undefined diff=${JSON.stringify(b1Diff)}`);
    expect(b1Diff).toEqual([{ before: '  name VARCHAR', after: '  name TEXT' }]);
    expect(log.errors).toEqual([]);
  });
});

test.describe('AC-UI-015 동시 엔진 상한과 정지 이미지', () => {
  for (const cap of [6, 3] as const) {
    test(`AC-UI-015 [상한 ${cap}] 블록 20개를 맨 위에서 맨 아래까지 스크롤하는 동안 붙은 엔진·살아 있는 컨텍스트가 ${cap} 이하, 분리 블록은 분리 직전 프레임과 같은 정지 이미지, 붙은 적 없는 블록은 원문`, async ({
      page,
      log,
    }) => {
      const names = await open(page, 'pool.html', cap === 6 ? {} : { maxEngines: cap });
      expect(names).toHaveLength(20);
      const maxScroll = await page.evaluate(
        () => document.documentElement.scrollHeight - innerHeight,
      );
      const ever = new Set<string>();
      let maxEngines = 0;
      let snapshotsChecked = 0;
      let sourcesChecked = 0;
      for (let y = 0; ; y = Math.min(y + 400, maxScroll)) {
        await scrollTo(page, y);
        const s = await settle(page);
        const live = await page.evaluate(() => window.erdMd.liveContexts());
        expect(s.engines, `engines at scroll ${y}`).toBeLessThanOrEqual(cap);
        expect(live, `live contexts at scroll ${y}`).toBeLessThanOrEqual(cap);
        expect(live).toBe(s.engines);
        maxEngines = Math.max(maxEngines, s.engines);
        const records = await page.evaluate(() => window.erdMd.records());
        for (const r of records) ever.add(r.block);
        // 분리된 엔진은 release로 컨텍스트를 내놓았다(브라우저 한도에 맡기지 않는다)
        expect(records.filter((r) => r.released).length + s.engines).toBe(records.length);
        const views = await page.evaluate(
          (list) =>
            list.map((n) => ({
              name: n,
              kind: window.erdMd.stillKind(n),
              cmp: window.erdMd.compareSnapshot(n),
            })),
          names,
        );
        for (const v of views) {
          const state = s.states[v.name];
          if (!ever.has(v.name)) {
            expect(state, v.name).toBe('pending');
            expect(v.kind, v.name).toBe('source');
            sourcesChecked++;
          } else if (state === 'detached') {
            expect(v.kind, v.name).toBe('snapshot');
            expect(v.cmp, v.name).not.toBeNull();
            expect(v.cmp?.ratio, v.name).toBeLessThanOrEqual(0.001);
            expect(v.cmp?.colors, `${v.name} snapshot is not blank`).toBeGreaterThan(1);
            snapshotsChecked++;
          } else {
            expect(state, v.name).toBe('attached');
            expect(v.kind, v.name).toBe('hidden');
          }
        }
        if (y === maxScroll) break;
      }
      console.log(
        `[AC-UI-015 cap=${cap}] maxEngines=${maxEngines} everAttached=${ever.size} snapshotsChecked=${snapshotsChecked} sourcesChecked=${sourcesChecked} tooManyWarnings=${log.warnings.filter((w) => TOO_MANY.test(w)).length}`,
      );
      expect(maxEngines).toBe(cap);
      expect(ever.size).toBe(20);
      expect(snapshotsChecked).toBeGreaterThan(0);
      expect(sourcesChecked).toBeGreaterThan(0);
      expect(log.warnings.filter((w) => TOO_MANY.test(w))).toEqual([]);
      expect(log.errors).toEqual([]);
    });
  }
});

interface Saved {
  readonly json: string | null;
  readonly viewport: { x: number; y: number; zoom: number } | null;
  readonly id: number | null;
}

/** 블록 화면 위치를 기본 맞춤과 다르게 바꾸고 스키마·화면 위치·엔진 기록 id를 읽는다 */
async function prepare(page: Page, name: string, k: number): Promise<Saved> {
  return page.evaluate(
    ([n, i]) => {
      window.erdMd.setViewport(n, { x: -10 - i * 7, y: -20 - i * 3, zoom: 1.1 + i * 0.05 });
      return {
        json: window.erdMd.serialize(n),
        viewport: window.erdMd.getViewport(n),
        id: window.erdMd.currentRecord(n),
      };
    },
    [name, k] as const,
  );
}

async function current(page: Page, name: string): Promise<Saved> {
  return page.evaluate(
    (n) => ({
      json: window.erdMd.serialize(n),
      viewport: window.erdMd.getViewport(n),
      id: window.erdMd.currentRecord(n),
    }),
    name,
  );
}

const waitState = (page: Page, name: string, state: string) =>
  page.waitForFunction(([n, s]) => window.erdMd.states()[n] === s, [name, state] as const, {
    timeout: 10_000,
  });

test.describe('AC-UI-016 손실 중 덮개, 자체 복원, 재부착', () => {
  test('AC-UI-016 (1)~(3) 정지 이미지 덮개와 같은 엔진의 자체 복원(Ba), 원문 덮개(Bb), 복원 대기 블록을 화면 밖으로 보냈다 다시 보이면 새 엔진(Bc)', async ({
    page,
    log,
  }) => {
    await open(page, 'loss.html', { rootMargin: '0px', height: 220 });
    await scrollTo(page, 1000);
    let s = await settle(page);
    expect(s.states).toEqual({ Ba: 'attached', Bb: 'attached', Bc: 'attached' });
    // Ba만 화면 밖으로 보냈다가 다시 붙인다(정지 이미지가 생긴다)
    await scrollTo(page, 1250);
    s = await settle(page);
    expect(s.states).toEqual({ Ba: 'detached', Bb: 'attached', Bc: 'attached' });
    await scrollTo(page, 1000);
    s = await settle(page);
    expect(s.states).toEqual({ Ba: 'attached', Bb: 'attached', Bc: 'attached' });
    const ba = await prepare(page, 'Ba', 0);
    const bb = await prepare(page, 'Bb', 1);
    const bc = await prepare(page, 'Bc', 2);

    // (1) Ba: 손실 → 정지 이미지 덮개, 같은 엔진 → 복원 알림 뒤 덮개 걷힘, 스키마·화면 위치 그대로
    await page.evaluate(() => window.erdMd.lose('Ba'));
    await waitState(page, 'Ba', 'restoring');
    expect(await page.evaluate(() => window.erdMd.stillKind('Ba'))).toBe('snapshot');
    expect(await page.evaluate(() => window.erdMd.currentRecord('Ba'))).toBe(ba.id);
    await page.evaluate(() => window.erdMd.restore('Ba'));
    await waitState(page, 'Ba', 'attached');
    expect(await page.evaluate(() => window.erdMd.stillKind('Ba'))).toBe('hidden');
    const baAfter = await current(page, 'Ba');
    expect(baAfter.id).toBe(ba.id);
    expect(baAfter.json).toBe(ba.json);
    expect(baAfter.viewport).toEqual(ba.viewport);
    expect(
      (await page.evaluate(() => window.erdMd.records())).find((r) => r.id === ba.id)?.restoredAt,
    ).not.toBeNull();

    // (2) Bb: 정지 이미지가 없으므로 원문 코드 블록 덮개, 복원 알림 뒤 걷힘
    await page.evaluate(() => window.erdMd.lose('Bb'));
    await waitState(page, 'Bb', 'restoring');
    expect(await page.evaluate(() => window.erdMd.stillKind('Bb'))).toBe('source');
    expect(await page.evaluate(() => window.erdMd.currentRecord('Bb'))).toBe(bb.id);
    await page.evaluate(() => window.erdMd.restore('Bb'));
    await waitState(page, 'Bb', 'attached');
    expect(await page.evaluate(() => window.erdMd.stillKind('Bb'))).toBe('hidden');

    // (3) Bc: 손실(복원하지 않음) → 5초 전에 화면 밖 → 분리·해제 → 다시 보이면 새 엔진, 스키마·화면 위치 그대로
    const t0 = await page.evaluate(() => window.erdMd.lose('Bc'));
    await waitState(page, 'Bc', 'restoring');
    await scrollTo(page, 600);
    s = await settle(page);
    expect(s.states.Bc).toBe('detached');
    expect(
      (await page.evaluate(() => window.erdMd.records())).find((r) => r.id === bc.id)?.released,
    ).toBe(true);
    await scrollTo(page, 1000);
    s = await settle(page);
    const elapsed = (await page.evaluate(() => window.erdMd.now())) - t0;
    expect(s.states.Bc).toBe('attached');
    const bcAfter = await current(page, 'Bc');
    console.log(
      `[AC-UI-016 (1)-(3)] Ba same engine id=${ba.id}; Bb cover=source; Bc engine ${bc.id} → ${bcAfter.id}, elapsed since loss ${elapsed.toFixed(0)} ms`,
    );
    expect(elapsed).toBeLessThan(5000);
    expect(bcAfter.id).not.toBe(bc.id);
    expect(bcAfter.json).toBe(bc.json);
    expect(bcAfter.viewport).toEqual(bc.viewport);
    expect(log.errors).toEqual([]);
  });

  test('AC-UI-016 (4)·(5) 상한 2: 복원 대기 블록 Y는 순위 밖이면 분리·해제(엔진 수 2 이하), 돌아오면 새 엔진. Be는 손실 뒤 5~5.5초에 분리·해제되고 8초까지 다시 붙지 않으며, 화면 밖에 나갔다 오면 새 엔진', async ({
    page,
    log,
  }) => {
    await open(page, 'cap2.html', { maxEngines: 2, rootMargin: '0px', height: 380 });
    await scrollTo(page, 0);
    let s = await settle(page);
    expect(s.states).toMatchObject({ Y: 'attached', X: 'attached', Z: 'pending' });
    const y = await prepare(page, 'Y', 0);

    // (4) Y 손실(복원하지 않음) → Y가 위에 걸린 채 Z가 들어오도록 스크롤(Y가 가운데에서 가장 멀다)
    const t0 = await page.evaluate(() => window.erdMd.lose('Y'));
    await waitState(page, 'Y', 'restoring');
    await scrollTo(page, 300);
    s = await settle(page);
    expect(s.engines).toBeLessThanOrEqual(2);
    expect(await page.evaluate(() => window.erdMd.onScreen('Y'))).toBe(true);
    expect(s.states.Y).toBe('detached');
    expect(s.states.Z).toBe('attached');
    expect(
      (await page.evaluate(() => window.erdMd.records())).find((r) => r.id === y.id)?.released,
    ).toBe(true);
    expect(['snapshot', 'source']).toContain(
      await page.evaluate(() => window.erdMd.stillKind('Y')),
    );
    await scrollTo(page, 0);
    s = await settle(page);
    const elapsedY = (await page.evaluate(() => window.erdMd.now())) - t0;
    expect(s.engines).toBeLessThanOrEqual(2);
    expect(s.states.Y).toBe('attached');
    const yAfter = await current(page, 'Y');
    expect(elapsedY).toBeLessThan(5000);
    expect(yAfter.id).not.toBe(y.id);
    expect(yAfter.json).toBe(y.json);
    expect(yAfter.viewport).toEqual(y.viewport);

    // (5) Be까지 스크롤 → 손실(복원하지 않음) → 화면에 둔 채 8초
    const beTop = await page.evaluate(
      () =>
        (document.querySelector('section[data-name="Be"]') as HTMLElement).getBoundingClientRect()
          .top + scrollY,
    );
    await scrollTo(page, beTop - 200);
    s = await settle(page);
    expect(s.states.Be).toBe('attached');
    const be = await prepare(page, 'Be', 1);
    const tBe = await page.evaluate(() => window.erdMd.lose('Be'));
    await page.waitForFunction((t) => window.erdMd.now() >= t + 8000, tBe, {
      timeout: 20_000,
      polling: 100,
    });
    const recs = await page.evaluate(() => window.erdMd.records());
    const beRec = recs.find((r) => r.id === be.id);
    const detachAfter = (beRec?.releasedAt ?? Infinity) - tBe;
    const newBe = recs.filter((r) => r.block === 'Be' && r.createdAt > tBe);
    const beKind = await page.evaluate(() => window.erdMd.stillKind('Be'));
    console.log(
      `[AC-UI-016 (4)-(5)] Y engine ${y.id} → ${yAfter.id} (elapsed ${elapsedY.toFixed(0)} ms); Be detached ${detachAfter.toFixed(0)} ms after loss, new Be engines before 8 s: ${newBe.length}, shown: ${beKind}`,
    );
    expect(detachAfter).toBeGreaterThanOrEqual(5000);
    expect(detachAfter).toBeLessThanOrEqual(5500);
    expect(newBe).toEqual([]);
    expect(['snapshot', 'source']).toContain(beKind);
    expect(await page.evaluate(() => window.erdMd.states().Be)).toBe('detached');
    // 화면 밖으로 나갔다가 다시 보이면 새 엔진
    await scrollTo(page, 0);
    await settle(page);
    await scrollTo(page, beTop - 200);
    s = await settle(page);
    expect(s.states.Be).toBe('attached');
    const beAfter = await current(page, 'Be');
    expect(beAfter.id).not.toBe(be.id);
    expect(beAfter.json).toBe(be.json);
    expect(beAfter.viewport).toEqual(be.viewport);
    expect(log.errors).toEqual([]);
  });
});

test.describe('AC-UI-025 실시간 미리보기', () => {
  test('AC-UI-025 확대·이동하고 테이블 2개를 선택하고 실행 취소 기록 1단계인 블록에 새 원문(선택한 테이블 하나 삭제, 다른 테이블 컬럼 변경)을 넘기면 변경 하나(replace), 기록 비움, 화면 그대로, 남은 테이블만 선택, 직렬화 = 새 원문', async ({
    page,
    log,
  }) => {
    await open(page, 'preview.html', { height: 400 });
    const s = await settle(page);
    expect(s.states.PV).toBe('attached');
    await page.evaluate(() => window.erdMd.setViewport('PV', { x: -20, y: -30, zoom: 1.1 }));
    await frames(page, 3);
    const a = await page.evaluate(() => window.erdMd.namePoint('PV', 'ta'));
    const b = await page.evaluate(() => window.erdMd.namePoint('PV', 'tb'));
    if (!a || !b) throw new Error('table names are not drawn');
    await page.mouse.click(a.x, a.y);
    await page.keyboard.down('Shift');
    await page.mouse.click(b.x, b.y);
    await page.keyboard.up('Shift');
    expect(await page.evaluate(() => window.erdMd.selection('PV'))).toEqual(['ta', 'tb']);
    // 실행 취소 기록 1단계
    expect(
      await page.evaluate(() =>
        window.erdMd.execute('PV', {
          type: 'updateColumn',
          tableId: 'tc',
          columnId: 'tc.name',
          set: { dataType: 'TEXT' },
        }),
      ),
    ).toBe(true);
    const before = await page.evaluate(() => ({
      viewport: window.erdMd.getViewport('PV'),
      id: window.erdMd.currentRecord('PV'),
      causes: window.erdMd.records().find((r) => r.id === window.erdMd.currentRecord('PV'))?.causes
        .length,
      changes: window.erdMd.changes().length,
    }));
    const next = await page.evaluate(() =>
      window.erdMd.editedText('PV', 'ta', 'tb.name', 'BIGINT'),
    );
    expect(await page.evaluate((t) => window.erdMd.update('PV', t), next)).toBe(true);
    const after = await page.evaluate(() => ({
      id: window.erdMd.currentRecord('PV'),
      causes: window.erdMd.records().find((r) => r.id === window.erdMd.currentRecord('PV'))?.causes,
      changes: window.erdMd.changes().length,
      viewport: window.erdMd.getViewport('PV'),
      selection: window.erdMd.selection('PV'),
      erd: window.erdMd.serialize('PV', 'erd'),
    }));
    const newCauses = after.causes?.slice(before.causes ?? 0);
    console.log(
      `[AC-UI-025] new change causes=${JSON.stringify(newCauses)} selection=${JSON.stringify(after.selection)} viewport ${JSON.stringify(before.viewport)} → ${JSON.stringify(after.viewport)}`,
    );
    expect(after.id).toBe(before.id);
    expect(newCauses).toEqual(['replace']);
    // 외부 교체는 onChange로 되돌려 보내지 않는다
    expect(after.changes).toBe(before.changes);
    expect(await page.evaluate(() => window.erdMd.undo('PV'))).toBe(false);
    expect(after.viewport).toEqual(before.viewport);
    expect(after.selection).toEqual(['tb']);
    expect(after.erd).toBe(next);
    expect(log.errors).toEqual([]);
  });
});

test.describe('결정 O8 WebGL2 미지원', () => {
  test('O8 엔진이 미지원 안내 경로로 끝난 블록은 원문 코드 블록을 그대로 보이고 상한 계산에서 빠져 다른 블록이 상한까지 붙는다', async ({
    page,
    log,
  }) => {
    await open(page, 'unsupported.html', {
      maxEngines: 2,
      failWebgl2: 2,
      height: 150,
      rootMargin: '0px',
    });
    const s = await settle(page);
    const states = Object.values(s.states);
    const unsupported = Object.entries(s.states)
      .filter(([, v]) => v === 'unsupported')
      .map(([k]) => k);
    const view = await page.evaluate(
      (names) => names.map((n) => ({ n, ...window.erdMd.sourceState(n) })),
      unsupported,
    );
    const records = await page.evaluate(() => window.erdMd.records());
    const live = await page.evaluate(() => window.erdMd.liveContexts());
    console.log(
      `[O8] states=${JSON.stringify(s.states)} engines=${s.engines} live=${live} unsupported=${JSON.stringify(view)}`,
    );
    expect(states.filter((v) => v === 'unsupported')).toHaveLength(2);
    expect(states.filter((v) => v === 'attached')).toHaveLength(2);
    expect(s.engines).toBe(2);
    expect(live).toBe(2);
    for (const v of view) {
      expect(v.visible, v.n).toBe(true);
      expect(v.hasFrame, v.n).toBe(false);
      expect(v.hasNotice, v.n).toBe(false);
    }
    // 미지원 엔진은 만들자마자 해제했고, 어떤 엔진도 손실 알림을 내지 않았다
    expect(records.filter((r) => unsupported.includes(r.block)).every((r) => r.released)).toBe(
      true,
    );
    expect(records.every((r) => r.lostAt === null)).toBe(true);
    expect(log.errors).toEqual([]);
  });
});

test.describe('plan.md B-2 / research.md U1 축출 관찰', () => {
  test('B-2 Chromium에서 엔진과 별개로 webgl2 컨텍스트를 더 만들어 엔진 컨텍스트가 축출되면 손실 알림·덮개가 오고, 복원 알림 여부와 관계없이 덮개는 복원 대기 시간 상한 안에 끝난다', async ({
    page,
    log,
  }) => {
    await open(page, 'b2.html', { rootMargin: '0px' });
    const s = await settle(page);
    expect(s.states.E1).toBe('attached');
    const observation = await page.evaluate(async () => {
      const md = window.erdMd;
      const id = md.currentRecord('E1');
      const rec = () => md.records().find((r) => r.id === id);
      const tick = () => new Promise((r) => setTimeout(r, 30));
      let created = 0;
      let lostAfterRaw: number | null = null;
      for (let i = 0; i < 40 && lostAfterRaw === null; i++) {
        created = md.makeRawContexts(1);
        await tick();
        if (rec()?.lostAt !== null) lostAfterRaw = created;
      }
      const stateAfterLoss = md.states().E1;
      const coverAfterLoss = md.stillKind('E1');
      const freed = md.freeRawContexts();
      const freedAt = md.now();
      // 복원 알림이나 시간 초과 분리를 기다린다(최대 8초)
      while (md.now() - freedAt < 8000) {
        const r = rec();
        if (r?.restoredAt !== null || r?.released) break;
        await new Promise((res) => setTimeout(res, 100));
      }
      await new Promise((res) => setTimeout(res, 300));
      const r = rec();
      return {
        rawContextsCreated: created,
        lostAfterRaw,
        engineLostAt: r?.lostAt ?? null,
        stateAfterLoss,
        coverAfterLoss,
        rawFreed: freed,
        restoredAt: r?.restoredAt ?? null,
        restoredMsAfterLoss:
          r?.restoredAt != null && r?.lostAt != null ? r.restoredAt - r.lostAt : null,
        releasedAt: r?.releasedAt ?? null,
        releasedMsAfterLoss:
          r?.releasedAt != null && r?.lostAt != null ? r.releasedAt - r.lostAt : null,
        finalState: md.states().E1,
        finalCover: md.stillKind('E1'),
      };
    });
    const tooMany = log.warnings.filter((w) => TOO_MANY.test(w));
    console.log(`[B-2] observation ${JSON.stringify(observation)}`);
    console.log(
      `[B-2] console warnings matching "Too many active WebGL contexts": ${tooMany.length}`,
    );
    for (const w of tooMany.slice(0, 3)) console.log(`[B-2] warning: ${w}`);
    // 관찰: 엔진 컨텍스트가 축출되었다(손실 알림 → 복원 대기 → 덮개)
    expect(observation.lostAfterRaw).not.toBeNull();
    expect(observation.stateAfterLoss).toBe('restoring');
    expect(['snapshot', 'source']).toContain(observation.coverAfterLoss);
    // 결과와 관계없이 덮개는 무기한 남지 않는다: 복원되었으면 붙은 상태, 아니면 시간 초과 분리(손실 뒤 5~5.5초)
    expect(observation.finalState).not.toBe('restoring');
    if (observation.restoredAt === null) {
      expect(observation.finalState).toBe('detached');
      expect(observation.releasedMsAfterLoss).toBeGreaterThanOrEqual(5000);
      expect(observation.releasedMsAfterLoss).toBeLessThanOrEqual(5500);
    } else {
      expect(observation.finalState).toBe('attached');
      expect(observation.finalCover).toBe('hidden');
    }
    expect(log.errors).toEqual([]);
  });
});
