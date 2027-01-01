import { expect, test } from './support/fixtures.js';

// AC-ENG-001 그리기 호출 상한 — 본판 (REQ-ENG-001, M1 T-004·T-005 스파이크 판을 M3 T-014 본 렌더러로 교체).
// Given 테이블 1,000 / 5,000 / 10,000개 벤치마크 데이터(mixed, 고정 시드, 자동 배치 위치)
// When 전체 보기와 컬럼이 보이는 확대 상태(배율 1)에서 한 프레임씩 그리고 GL 계측 래퍼 기록을 읽으면
// Then 모든 프레임의 그리기 호출 수 ≤ 12, 같은 확대 상태의 글리프 외 파이프라인별 호출 수가 세 데이터에서 같고,
//      글리프 파이프라인 호출 수 ≤ 아틀라스 페이지 상한(4).
// 판정 근거는 계측 래퍼 기록뿐이다. SwiftShader 프레임 속도는 쓰지 않는다(plan.md §G).

const COUNTS = [1_000, 5_000, 10_000] as const;

test('AC-ENG-001: 세 데이터 × 두 확대 상태의 그리기 호출 기록', async ({ harness }, testInfo) => {
  test.setTimeout(180_000);
  const rows = [];
  for (const tables of COUNTS) {
    const row = await harness.evaluate(async (n) => {
      const h = window.erdHarness;
      await h.mount({ tables: n });
      await h.nextFrame();
      const fit = h.lastFrame();
      h.columnZoom();
      // M4: 글꼴 도착과 글리프 생성(프레임 예산 4 ms로 여러 프레임)이 끝난 프레임을 읽는다
      await h.settle();
      const column = h.lastFrame();
      const glError = h.glError();
      h.release();
      return { tables: n, fit, column, glError };
    }, tables);
    rows.push(row);
  }
  await testInfo.attach('ac-eng-001-frames.json', {
    body: JSON.stringify(rows, null, 2),
    contentType: 'application/json',
  });
  for (const r of rows) {
    console.log(
      `[AC-ENG-001] tables=${r.tables} fit=${JSON.stringify(r.fit.drawCallsByPipeline)} column=${JSON.stringify(r.column.drawCallsByPipeline)}`,
    );
  }

  const withoutGlyph = (calls: Record<string, number>) =>
    Object.fromEntries(Object.entries(calls).filter(([name]) => name !== 'glyph'));
  for (const r of rows) {
    expect(r.glError).toBe(0);
    for (const frame of [r.fit, r.column]) {
      expect(frame.drawCalls).toBeLessThanOrEqual(12);
      expect(frame.drawCallsByPipeline.glyph ?? 0).toBeLessThanOrEqual(4);
      expect(frame.uploadsAfterFirstDraw).toBe(0);
    }
    expect(r.column.drawCallsByPipeline.glyph ?? 0).toBeGreaterThanOrEqual(1);
    expect(r.fit.instancesByPipeline['table-box']).toBe(r.tables);
  }
  const [base, ...others] = rows;
  if (!base) throw new Error('no frames recorded');
  for (const r of others) {
    expect(withoutGlyph(r.fit.drawCallsByPipeline)).toEqual(
      withoutGlyph(base.fit.drawCallsByPipeline),
    );
    expect(withoutGlyph(r.column.drawCallsByPipeline)).toEqual(
      withoutGlyph(base.column.drawCallsByPipeline),
    );
  }
});

// AC-ENG-001 층 판정 (4) (M9, T-086 RED → T-092·T-094 GREEN): 끝 기호 선 파이프라인(marker)을 뺀 파이프라인별 그리기 호출 수가
// M9 직전 기준선(bench/engine-ci/baseline.json, 커밋 3af47a3)의 같은 시나리오(tables-N/fit, tables-N/column) 값과 같다.
// 끝 기호 선 파이프라인은 중간·가까이 단계 프레임마다 정확히 1회, 멀리 단계 0회. 프레임 전체 호출 수는 그림자 끔 9회 이하.
// T-095가 baseline.json을 M9 값(marker 포함)으로 다시 쟀으므로, 비교 값은 커밋 3af47a3의 baseline.json(두 환경 같음)에서
// 옮겨 둔 고정 값이다(`git show 3af47a3:bench/engine-ci/baseline.json`, 첫 환경 darwin-arm64의 drawCallsByPipeline).
const PRE_M9_FIT = { edge: 1, 'table-box': 1 } as const;
const PRE_M9_COLUMN = { edge: 1, glyph: 1, row: 1, symbol: 1, 'table-box': 1 } as const;
const PRE_M9_DRAW_CALLS: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  'tables-1000/fit': PRE_M9_FIT,
  'tables-1000/column': PRE_M9_COLUMN,
  'tables-5000/fit': PRE_M9_FIT,
  'tables-5000/column': PRE_M9_COLUMN,
  'tables-10000/fit': PRE_M9_FIT,
  'tables-10000/column': PRE_M9_COLUMN,
};

test('AC-ENG-001 층 판정 (4): 파이프라인별 그리기 호출 = M9 직전 기준선, 끝 기호 선 1회', async ({
  harness,
}) => {
  test.setTimeout(180_000);
  const expected = (scenario: string) => PRE_M9_DRAW_CALLS[scenario];
  const withoutMarker = (calls: Record<string, number>) =>
    Object.fromEntries(Object.entries(calls).filter(([name]) => name !== 'marker'));
  for (const tables of COUNTS) {
    const r = await harness.evaluate(async (n) => {
      const h = window.erdHarness;
      await h.mount({ tables: n });
      await h.nextFrame();
      const fit = h.lastFrame();
      h.columnZoom();
      await h.settle();
      const column = h.lastFrame();
      h.release();
      return { fit, column };
    }, tables);
    expect(withoutMarker(r.fit.drawCallsByPipeline)).toEqual(expected(`tables-${tables}/fit`));
    expect(withoutMarker(r.column.drawCallsByPipeline)).toEqual(
      expected(`tables-${tables}/column`),
    );
    expect(r.fit.drawCallsByPipeline.marker ?? 0, 'far: no marker call').toBe(0);
    expect(r.column.drawCallsByPipeline.marker, 'near: marker call').toBe(1);
    expect(r.column.drawCalls).toBeLessThanOrEqual(9);
  }
});

// 스크린숏은 테스트 결과 폴더(e2e/out/test-results)에 남는다. 기준 이미지 비교는 M5(acceptance.md §0.1)부터다.
test('본 렌더러 화면 확인용 스크린숏(판정 대상 아님)', async ({ harness }, testInfo) => {
  const shoot = async (name: string): Promise<void> => {
    const path = testInfo.outputPath(name);
    await harness.screenshot({ path });
    await testInfo.attach(name, { path, contentType: 'image/png' });
  };
  await harness.evaluate(async () => {
    await window.erdHarness.mount({ tables: 10_000 });
    await window.erdHarness.nextFrame();
  });
  await shoot('fit-all.png');
  await harness.evaluate(async () => {
    window.erdHarness.columnZoom();
    await window.erdHarness.nextFrame();
  });
  await shoot('column-zoom.png');
  await harness.evaluate(async () => {
    window.erdHarness.setZoom(5.5 / 12);
    await window.erdHarness.nextFrame();
  });
  await shoot('middle-band.png');
});

// SPEC-EDIT-001 M6 — AC-EDIT-024 그리기 예산(REQ-EDIT-024, design.md §8): 이 SPEC의 새 표시(접힌 그룹 제목 상자·합친 관계선, 놓기 강조,
// 그룹 포커스 고리)가 모두 기존 호출 안이라 한 프레임 그리기 호출 ≤ 12, 겹침 사각형 ≤ 16.
// 에디터는 support/ui-m3-harness.ts(window.erdUiParts, 기본 부품 전부 — 미니맵 포함, 그림자 기본 켬)가 G0로 만든다.
// 장면 둘: (가) g1·g2 접음 + Tab으로 g1 포커스 고리(키보드 방식). (나) g1 접음 + coupon을 펼친 g2 상자 위로 끄는 중(놓기 강조).
// 접힌 그룹은 놓기 대상이 아니고(REQ-EDIT-006, group-move.ts dropTargetAt) 포인터 끄는 동안 포커스 표시는 숨으므로(SPEC-VIEW-001 §7.1)
// 세 표시가 한 프레임에 함께 있을 수는 없다. 그래서 두 장면의 최댓값을 판정한다. 프레임 수는 GL 계측 래퍼 기록(lastFrames)으로 읽는다
test.describe('AC-EDIT-024 접힌 그룹 최악 장면', () => {
  test.use({ viewport: { width: 1600, height: 1000 } });
  const frames = async (page: import('@playwright/test').Page, n = 4): Promise<void> => {
    await page.evaluate(async (count) => {
      for (let k = 0; k < count; k++)
        await new Promise((r) => requestAnimationFrame(() => r(null)));
    }, n);
  };
  const budget = async (page: import('@playwright/test').Page) => {
    const recent = await page.evaluate(() => window.erdUiParts.lastFrames(4));
    const overlay = await page.evaluate(() => window.erdUiParts.overlayRects());
    return {
      draws: Math.max(...recent.map((f) => f.drawCalls)),
      byPipeline: recent.at(-1)?.byPipeline ?? {},
      overlay: overlay.length,
    };
  };

  test('AC-EDIT-024 접힌 그룹 최악 장면 — 그리기 호출 ≤ 12, 겹침 사각형 ≤ 16 (AC-CAN-011 (3) 물건 없는 장면)', async ({
    harness: page,
  }) => {
    // (가) g1·g2 접음 + g1 포커스 고리
    await page.evaluate(() =>
      window.erdUiParts.mount({ fill: true, schema: 'g0', center: [450, 300] }),
    );
    await page.evaluate(() => {
      const e = window.erdUiParts.editor();
      e.execute({ type: 'updateGroup', groupId: 'g1', set: { collapsed: true } });
      e.execute({ type: 'updateGroup', groupId: 'g2', set: { collapsed: true } });
    });
    await page.evaluate(() => window.erdUiParts.focusHost());
    await page.keyboard.press('Tab');
    await frames(page);
    expect(await page.evaluate(() => window.erdUiParts.state().focus)).toBe('group:g1:table');
    const a = await budget(page);
    console.log(
      `[AC-EDIT-024] (가) draws=${a.draws} overlay=${a.overlay} ${JSON.stringify(a.byPipeline)}`,
    );
    expect(a.draws).toBeGreaterThan(0);
    expect(a.draws).toBeLessThanOrEqual(12);
    expect(a.overlay).toBeLessThanOrEqual(16);

    // (나) g1 접음 + coupon 머리를 펼친 g2 상자 가운데로 끄는 중(놓지 않음)
    await page.evaluate(() =>
      window.erdUiParts.mount({ fill: true, schema: 'g0', center: [450, 300] }),
    );
    await page.evaluate(() =>
      window.erdUiParts
        .editor()
        .execute({ type: 'updateGroup', groupId: 'g1', set: { collapsed: true } }),
    );
    await frames(page);
    const coupon = await page.evaluate(() => window.erdUiParts.tableRect('coupon'));
    const g2 = await page.evaluate(() => window.erdUiParts.groupRect('g2'));
    if (!coupon || !g2) throw new Error('no coupon or g2 rect');
    const from = { x: (coupon.left + coupon.right) / 2, y: coupon.top + 10 };
    const to = { x: (g2.left + g2.right) / 2, y: (g2.top + g2.bottom) / 2 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
    await page.mouse.move(to.x, to.y, { steps: 4 });
    await frames(page);
    expect(await page.evaluate(() => window.erdUiParts.inputMode())).toBe('dragging');
    await page.screenshot({
      path: '../../.local/verify/SPEC-EDIT-001-M6/synthetic-ac-edit-024-drop.png',
    });
    const b = await budget(page);
    console.log(
      `[AC-EDIT-024] (나) draws=${b.draws} overlay=${b.overlay} ${JSON.stringify(b.byPipeline)}`,
    );
    expect(b.draws).toBeGreaterThan(0);
    expect(b.draws).toBeLessThanOrEqual(12);
    expect(b.overlay).toBeLessThanOrEqual(16);
    await page.mouse.up();
    await frames(page);
    // 놓은 뒤 coupon은 g2 소속(놓기 강조가 실제로 g2를 가리켰다)
    expect(
      (await page.evaluate(() => window.erdUiParts.model())).tables.find((t) => t.id === 'coupon')
        ?.groupId,
    ).toBe('g2');
  });
});
