import { TABLE_RADIUS } from '../src/render/pipelines/table-box.js';
import { expect, test } from './support/fixtures.js';
import { decodePng } from './support/png.js';
import { captureEngine, compareImages } from './support/screenshot-compare.js';

// M7a T-058 AC-ENG-011 컨텍스트 손실과 복원 (REQ-ENG-011, design.md §8).
// 벤치마크 데이터를 띄우고 테이블 3개를 선택한 두 상태 — (가) 전체 보기, (나) 컬럼 수준 확대(컬럼 글자 12px) — 에서
// 손실 전 스크린숏 S0을 찍고, WEBGL_lose_context로 잃게 했다가 복원한 뒤 glyphPending이 꺼진 첫 프레임의 S1을 찍는다(5번 반복).
//  - 손실 이벤트의 defaultPrevented가 참(복원 요청)
//  - S1과 S0이 §0.1 같음 판정으로 같다(같은 실행 안 비교, 기준 이미지 없음)
//  - 선택과 화면 위치 유지, 호스트 코드 감시자 기록에 호스트가 부른 엔진 함수 0개
//  - 5번 반복 뒤 살아 있는 GPU 리소스(버퍼·텍스처·프로그램·VAO) 수가 첫 복원 뒤와 같다(손실 전과도 같다)

const ROUNDS = 5;

for (const state of ['fit-all', 'column'] as const) {
  test(`AC-ENG-011 (${state}): 손실·복원 5번 — 같은 화면, 선택·화면 위치 유지, 호스트 호출 0, 리소스 수 그대로`, async ({
    harness: page,
  }) => {
    test.setTimeout(300_000);
    const before = await page.evaluate(async (st) => {
      const h = window.erdHarness;
      await h.mount({ tables: 1_000 });
      await h.waitForFont();
      if (st === 'column') {
        // SPEC-LAYOUT-001 L31: 새 배치에서는 columnZoom(첫 테이블에서 40px 앞, 배율 1) 화면에 테이블이 둘뿐이다.
        // 배율 1(컬럼 수준)은 그대로 두고 시작 위치만 60px 더 물러 첫 테이블에서 100px 앞으로 옮겨 셋 이상 보이게 한다.
        h.columnZoom();
        const v = h.getViewport();
        h.setViewport({ ...v, x: v.x - 60, y: v.y - 60 });
      }
      await h.settle();
      const ids = h.lastDrawn().ids.slice(0, 3);
      h.selectTables(ids);
      await h.settle();
      return {
        ids,
        selection: h.getSelection(),
        viewport: h.getViewport(),
        live: h.liveResources(),
        glyphs: h.glyphSummary().count,
      };
    }, state);
    expect(before.ids).toHaveLength(3);
    expect(before.selection).toEqual(before.ids);
    const s0 = decodePng(await captureEngine(page));
    const rounds: { diff: number; same: boolean; live: unknown; hostCalls: string[] }[] = [];
    for (let k = 0; k < ROUNDS; k++) {
      const hostCalls = await page.evaluate(async (round) => {
        const h = window.erdHarness;
        h.watchHostCalls(true);
        h.loseContext();
        await h.waitForContextLog(2 * round + 1);
        h.restoreContext();
        await h.waitForContextLog(2 * round + 2);
        await h.settle();
        return h.hostCalls();
      }, k);
      const s1 = decodePng(await captureEngine(page));
      const cmp = compareImages(s1, s0);
      const live = await page.evaluate(() => {
        const h = window.erdHarness;
        h.watchHostCalls(false);
        return h.liveResources();
      });
      rounds.push({ diff: cmp.differentPixels, same: cmp.same, live, hostCalls });
    }
    const after = await page.evaluate(() => {
      const h = window.erdHarness;
      return {
        selection: h.getSelection(),
        viewport: h.getViewport(),
        log: h.contextLog(),
        prevented: h.lostPrevented(),
        glyphs: h.glyphSummary().count,
        pending: h.lastFrame().glyphPending,
        glError: h.glError(),
      };
    });
    console.log(
      `[AC-ENG-011 ${state}] liveBefore=${JSON.stringify(before.live)} rounds=${JSON.stringify(
        rounds.map((r) => ({ diff: r.diff, live: r.live, hostCalls: r.hostCalls.length })),
      )} prevented=${JSON.stringify(after.prevented)} log=${after.log.length} glyphs=${before.glyphs}->${after.glyphs}`,
    );
    for (const r of rounds) {
      expect(r.same, `S1 vs S0 different pixels ${r.diff}/1024000`).toBe(true);
      expect(r.hostCalls).toEqual([]);
      expect(r.live).toEqual(rounds[0]?.live);
    }
    expect(rounds[0]?.live).toEqual(before.live);
    expect(after.prevented).toEqual(Array.from({ length: ROUNDS }, () => true));
    expect(after.log).toEqual(
      Array.from({ length: ROUNDS }, () => ['contextlost', 'contextrestored']).flat(),
    );
    expect(after.selection).toEqual(before.selection);
    expect(after.viewport).toEqual(before.viewport);
    expect(after.glyphs).toBe(before.glyphs);
    expect(after.pending).toBe(false);
    expect(after.glError).toBe(0);
  });
}

// M9 쌓기 순서 유지 (T-086 RED → T-088 GREEN, acceptance.md AC-ENG-011, design.md §3.7 "컨텍스트 복원").
// 벤치마크 데이터 + 층 판정 L·U(처음 U가 위). L의 겹치지 않은 부분을 클릭해 올리고(L이 U 위), Shift 클릭으로 L·U와 겹치지 않는
// 테이블 2개(A·M)를 더해 3개를 선택한 두 상태 (가) 전체 보기, (나) 컬럼 수준 확대(L ∩ U가 화면 안).
// S0′: U를 뺀 같은 데이터로 따로 만든 에디터에서 같은 화면 위치·같은 선택으로 찍는다(손실을 겪는 에디터의 모델·쌓기 순서는 건드리지 않음).
// 5번의 복원마다 S1의 L ∩ U 안 모든 픽셀이 S0′과 같고, 복원 뒤 첫 프레임에 올린 순위 텍스처 칸별 값 = 손실 직전 CPU 순위.
for (const state of ['fit-all', 'column'] as const) {
  test(`AC-ENG-011 쌓기 순서 (${state}): 복원 뒤에도 L이 U 위, 첫 프레임 순위 텍스처 = 손실 직전 CPU 순위`, async ({
    harness: page,
  }) => {
    test.setTimeout(400_000);
    const origin = { x: -6_000, y: -6_000 };
    const near = { x: origin.x - 60, y: origin.y - 60, zoom: 1 };
    const point = (id: string, bottom: boolean) =>
      page.evaluate(
        ({ id, bottom }) => {
          const h = window.erdHarness;
          const r = h.tableRect(id);
          if (!r) throw new Error(id);
          return h.worldToClient(r.x + r.w / 2, bottom ? r.y + r.h - 6 : r.y + 10);
        },
        { id, bottom },
      );
    await page.evaluate(async (v) => {
      const h = window.erdHarness;
      await h.mount({ tables: 1_000, layeringBench: true });
      await h.waitForFont();
      h.setViewport(v);
      await h.settle();
    }, near);
    // L의 겹치지 않은 헤더 왼쪽(U는 L.x + 20부터)을 눌러 테이블 L을 고르고 올린다
    const lAt = await page.evaluate(() => {
      const h = window.erdHarness;
      const r = h.tableRect('lay_L');
      if (!r) throw new Error('lay_L');
      return h.worldToClient(r.x + 10, r.y + 15);
    });
    await page.mouse.click(lAt.x, lAt.y);
    for (const id of ['lay_A', 'lay_M']) {
      const at = await point(id, false);
      await page.keyboard.down('Shift');
      await page.mouse.click(at.x, at.y);
      await page.keyboard.up('Shift');
    }
    const prepared = await page.evaluate(async (st) => {
      const h = window.erdHarness;
      if (st === 'fit-all') h.fitAll();
      await h.settle();
      const l = h.tableRect('lay_L');
      const u = h.tableRect('lay_U');
      if (!l || !u) throw new Error('no L/U');
      const x = Math.max(l.x, u.x);
      const y = Math.max(l.y, u.y);
      return {
        lu: { x, y, w: Math.min(l.x + l.w, u.x + u.w) - x, h: Math.min(l.y + l.h, u.y + u.h) - y },
        viewport: h.getViewport(),
        selection: h.getSelection(),
        ranks: h.ranks(),
      };
    }, state);
    expect(prepared.selection).toEqual(['lay_L', 'lay_A', 'lay_M']);
    expect((prepared.ranks.lay_L as number) > (prepared.ranks.lay_U as number)).toBe(true);
    // S0′: U를 뺀 같은 데이터로 따로 만든 에디터. 같은 화면 위치·같은 선택
    const s0prime = await (async () => {
      const shotPage = await page.context().newPage();
      await shotPage.goto(page.url());
      await shotPage.waitForFunction(() => 'erdHarness' in window);
      const shotArg: { viewport: { x: number; y: number; zoom: number }; selection: string[] } = {
        viewport: { x: prepared.viewport.x, y: prepared.viewport.y, zoom: prepared.viewport.zoom },
        selection: [...prepared.selection],
      };
      await shotPage.evaluate(async ({ viewport, selection }) => {
        const h = window.erdHarness;
        await h.mount({ tables: 1_000, layeringBench: true, exclude: { tables: ['lay_U'] } });
        await h.waitForFont();
        h.setViewport(viewport);
        h.selectTables(selection);
        await h.settle();
      }, shotArg);
      const img = decodePng(await captureEngine(shotPage));
      await shotPage.evaluate(() => window.erdHarness.release());
      await shotPage.close();
      return img;
    })();
    const v = prepared.viewport;
    /** 마지막 inLu가 비교한 픽셀 수(가장자리·모서리를 뺀 뒤에도 비교할 픽셀이 남았는지 확인) */
    let compared = 0;
    const inLu = (img: ReturnType<typeof decodePng>, ref: ReturnType<typeof decodePng>): number => {
      const x0 = (prepared.lu.x - v.x) * v.zoom;
      const y0 = (prepared.lu.y - v.y) * v.zoom;
      const x1 = x0 + prepared.lu.w * v.zoom;
      const y1 = y0 + prepared.lu.h * v.zoom;
      // L ∩ U 네 모서리의 정사각형(테이블 모서리 반지름 + 1 화면 px)은 뺀다: 둥근 모서리 밖으로 아래 테이블이 보이는 것이 맞다
      const corner = TABLE_RADIUS * v.zoom + 1;
      // 가장자리 1 화면 px 안의 픽셀도 뺀다: 경계가 픽셀 중간에 걸리면(전체 보기 배율 0.05에서 L 윗변이 픽셀 26.477) 그 줄을 L이
      // 칠할지는 래스터화가 정하고, 그 줄에는 U 머리줄이나 캔버스가 비친다. 겹침 순서는 안쪽 픽셀이 판정한다(2026-11-21)
      let diff = 0;
      compared = 0;
      for (let y = Math.floor(y0); y < Math.ceil(y1); y++) {
        if (y + 0.5 < y0 || y + 0.5 >= y1 || y < 0 || y >= img.height) continue;
        for (let x = Math.floor(x0); x < Math.ceil(x1); x++) {
          if (x + 0.5 < x0 || x + 0.5 >= x1 || x < 0 || x >= img.width) continue;
          if (x + 0.5 - x0 < 1 || x1 - (x + 0.5) < 1 || y + 0.5 - y0 < 1 || y1 - (y + 0.5) < 1)
            continue;
          const nearX = x + 0.5 - x0 < corner || x1 - (x + 0.5) < corner;
          const nearY = y + 0.5 - y0 < corner || y1 - (y + 0.5) < corner;
          if (nearX && nearY) continue;
          const at = (y * img.width + x) * 4;
          compared++;
          for (let c = 0; c < 4; c++)
            if (Math.abs((img.data[at + c] as number) - (ref.data[at + c] as number)) > 8) {
              diff++;
              break;
            }
        }
      }
      return diff;
    };
    const rounds: { diff: number; ranksMatch: boolean }[] = [];
    expect(inLu(s0prime, s0prime), 'self-compare').toBe(0);
    expect(compared, 'compared pixels inside L ∩ U').toBeGreaterThan(0);
    for (let k = 0; k < ROUNDS; k++) {
      const result = await page.evaluate(async (round) => {
        const h = window.erdHarness;
        const cpu = h.ranks();
        const from = h.frameCount();
        h.loseContext();
        await h.waitForContextLog(2 * round + 1);
        h.restoreContext();
        await h.waitForContextLog(2 * round + 2);
        await h.settle();
        const uploads = h.rankUploadsSince(from);
        const first = uploads.find((u) => Object.keys(u.ranks).length > 0);
        const ok =
          first !== undefined &&
          Object.entries(cpu).every(([id, r]) => first.ranks[id] === r) &&
          Object.keys(first.ranks).length >= Object.keys(cpu).length;
        return { ok };
      }, k);
      const s1 = decodePng(await captureEngine(page));
      rounds.push({ diff: inLu(s1, s0prime), ranksMatch: result.ok });
    }
    console.log(`[AC-ENG-011 쌓기 순서 ${state}] ${JSON.stringify(rounds)}`);
    for (const r of rounds) {
      expect(r.diff, 'L ∩ U vs S0′ different pixels').toBe(0);
      expect(r.ranksMatch, 'first restored frame rank texels = CPU ranks').toBe(true);
    }
  });
}
