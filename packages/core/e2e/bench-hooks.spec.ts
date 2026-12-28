import { expect, test } from './support/fixtures.js';

// M8a T-065·T-066 대리 지표 수집용 시험 페이지 연결 (SPEC-ENGINE-001 AC-ENG-023, design.md §9.2).
// CI 대리 지표 도구(bench/engine-ci)가 쓰는 시험 페이지 기능을 확인한다:
//   - 엔진 프레임 함수 앞뒤 performance.now()로 잰 CPU 프레임 시간(엔진이 그린 프레임마다 하나, 계측 기록 프레임 번호와 같다)
//   - 시험 변경 두 개: 그리기 호출 +1(extra-draw), 매 프레임 전체 업로드(full-upload)
//   - 자동 배치 중 패닝: 위치 없는 데이터 + 결과를 붙잡는 배치 워커(패닝하는 동안 배치 결과가 오지 않는다)

test('CPU 프레임 시간: 엔진이 그린 프레임마다 하나, 계측 기록과 같은 프레임 번호', async ({
  harness: page,
}) => {
  const result = await page.evaluate(async () => {
    const h = window.erdHarness;
    await h.mount({ tables: 1_000, font: 'none' });
    await h.settle();
    const before = h.lastFrame().index;
    const v = h.getViewport();
    for (let i = 1; i <= 5; i++) {
      h.setViewport({ x: v.x + i * 10, y: v.y, zoom: v.zoom });
      await h.nextFrame();
    }
    const drawn = h
      .frames()
      .filter((f) => f.index > before)
      .map((f) => f.index);
    const cpu = h.cpuFrames(before + 1);
    const all = h.cpuFrames();
    const first = all[0];
    return {
      drawn,
      cpu: cpu.map((c) => c.index),
      nonNegative: cpu.every((c) => c.ms >= 0 && c.end >= c.ms),
      loadMs: first ? first.end - h.mountedAt() : null,
      firstIndex: first?.index ?? null,
    };
  });
  console.log(`[M8a cpuFrames] ${JSON.stringify(result)}`);
  // 화면 이동마다 한 프레임 이상: 멀리 단계 이름은 화면이 멈춘 프레임에 다시 만든다(2026-11-20, 멈춤 확인 프레임)
  expect(result.drawn.length).toBeGreaterThanOrEqual(5);
  expect(result.cpu).toEqual(result.drawn);
  expect(result.nonNegative).toBe(true);
  expect(result.firstIndex).toBe(1);
  expect(result.loadMs).toBeGreaterThan(0);
});

test('시험 변경 extra-draw: 프레임마다 그리기 호출이 정확히 하나 늘어난다', async ({
  harness: page,
}) => {
  const result = await page.evaluate(async () => {
    const h = window.erdHarness;
    const run = async (regression?: 'extra-draw') => {
      await h.mount({ tables: 1_000, font: 'none', ...(regression ? { regression } : {}) });
      await h.settle();
      const fit = h.frames()[0];
      const v = h.getViewport();
      h.setViewport({ x: v.x + 30, y: v.y, zoom: v.zoom });
      await h.nextFrame();
      const pan = h.lastFrame();
      return {
        fit: fit?.drawCalls ?? -1,
        pan: pan.drawCalls,
        extraKey: pan.drawCallsByPipeline['regression-extra-draw'] ?? 0,
      };
    };
    return { normal: await run(), extra: await run('extra-draw') };
  });
  console.log(`[M8a extra-draw] ${JSON.stringify(result)}`);
  expect(result.extra.fit).toBe(result.normal.fit + 1);
  expect(result.extra.pan).toBe(result.normal.pan + 1);
  expect(result.extra.extraKey).toBe(1);
  expect(result.normal.extraKey).toBe(0);
});

test('시험 변경 full-upload: 바뀐 것이 적은 패닝 프레임에도 버퍼 전체를 올린다', async ({
  harness: page,
}) => {
  const result = await page.evaluate(async () => {
    const h = window.erdHarness;
    const run = async (regression?: 'full-upload') => {
      await h.mount({ tables: 1_000, font: 'none', ...(regression ? { regression } : {}) });
      await h.settle();
      const first = h.frames()[0]?.uploadBytes ?? -1;
      const v = h.getViewport();
      h.setViewport({ x: v.x + 30, y: v.y, zoom: v.zoom });
      await h.nextFrame();
      return { first, pan: h.lastFrame().uploadBytes, after: h.lastFrame().uploadsAfterFirstDraw };
    };
    return { normal: await run(), full: await run('full-upload') };
  });
  console.log(`[M8a full-upload] ${JSON.stringify(result)}`);
  expect(result.full.pan).toBeGreaterThan(result.normal.pan);
  expect(result.full.after).toBe(0);
});

test('자동 배치 중 패닝: 위치 없는 데이터와 결과를 붙잡는 워커 — 붙잡은 동안 모델 위치가 없다', async ({
  harness: page,
}) => {
  const result = await page.evaluate(async () => {
    const h = window.erdHarness;
    await h.mount({ tables: 1_000, font: 'none', unpositioned: true, layoutHold: true });
    await h.settle();
    const start = performance.now();
    while (h.layoutHeld().length === 0 && performance.now() - start < 20_000) await h.wait(20);
    const v = h.getViewport();
    for (let i = 1; i <= 3; i++) {
      h.setViewport({ x: v.x + i * 10, y: v.y, zoom: v.zoom });
      await h.nextFrame();
    }
    const schema = JSON.parse(h.modelJson()) as { tables: { position?: unknown }[] };
    return {
      held: h.layoutHeld(),
      positioned: schema.tables.filter((t) => t.position !== undefined).length,
      drawnTables: h.lastFrame().drawnTables,
    };
  });
  console.log(`[M8a layoutHold] ${JSON.stringify(result)}`);
  expect(result.held).toEqual([1]);
  expect(result.positioned).toBe(0);
  expect(result.drawnTables).toBeGreaterThan(0);
});
