import type { Page } from '@playwright/test';
import type { FrameSummary } from './support/harness-types.js';
import { expect, test } from './support/fixtures.js';

// AC-ENG-007 드래그 부분 갱신 (REQ-ENG-007, T-015, M2 T-038 포인터 드래그 재확인).
// Given 관계 5개가 연결된 테이블 하나(test/support/drag-subject.ts)와 벤치마크 데이터
// When 그 테이블을 30프레임 동안 드래그하면서 프레임별 업로드 바이트를 기록하면
// Then 다시 쓴 관계는 모두 이웃 범위(끌린 테이블 또는 이웃 테이블에 한 끝이 붙은 관계) 안이고, 프레임별 업로드 바이트는 상한 B
// (끌린 테이블 1개 + 이웃 범위 관계 수 × 관계 하나) 이하다. B에는 테이블 전체 수가 들어가지 않는다(T-077, 이웃 범위 상한).
// M3은 렌더링 데이터의 이동 경로를 직접 구동했다. M2부터 실제 포인터 드래그(page.mouse)다: 헤더를 누르고 프레임마다 (7, 3)px씩 옮긴다.
// 정렬 보조선 붙이기는 주변 테이블 배치에 따라 이동량을 바꾸므로(1,000·10,000 데이터의 주변이 다름), 두 데이터의 바이트 열 비교는
// 붙이기를 끈 실행으로 하고, 붙이기를 켠 기본 실행은 프레임마다 상한 이하인지만 본다. 누르는 순간의 선택 표시(상태 비트 4바이트)는
// 드래그 전 프레임이라 30프레임 기록에 들지 않는다.

const SUBJECT = 'ac007_subject';

interface Run {
  tables: number;
  snap: boolean;
  bound: number;
  /** 이웃 범위 관계 ID(T-077) */
  range: string[];
  /** 프레임마다 다시 쓴 관계 ID */
  rewritten: string[][];
  frames: Pick<FrameSummary, 'uploadBytes' | 'uploadsAfterFirstDraw' | 'drawCalls'>[];
  glError: number;
  moved: boolean;
}

async function dragRun(page: Page, tables: number, snap: boolean): Promise<Run> {
  const start = await page.evaluate(
    async ({ n, id, s }) => {
      const h = window.erdHarness;
      await h.mount({ tables: n, dragSubject: true, snap: s });
      await h.nextFrame();
      h.zoomToTable(id);
      // M4: 글꼴 도착·글리프 생성이 끝난 뒤 드래그한다(드래그 프레임은 글리프를 옮기기만 한다)
      await h.waitForFont();
      await h.settle();
      return { at: h.headerPoint(id), model: h.modelPosition(id) };
    },
    { n: tables, id: SUBJECT, s: snap },
  );
  await page.mouse.move(start.at.x, start.at.y);
  await page.mouse.down();
  // 누르기(선택 표시) 프레임을 끝낸 뒤부터 센다
  const before = await page.evaluate(async () => {
    await window.erdHarness.settle();
    window.erdHarness.drainRewritten();
    return window.erdHarness.frameCount();
  });
  const rewritten: string[][] = [];
  for (let f = 1; f <= 30; f++) {
    await page.mouse.move(start.at.x + f * 7, start.at.y + f * 3);
    rewritten.push(
      await page.evaluate(async () => {
        await window.erdHarness.nextFrame();
        return window.erdHarness.drainRewritten();
      }),
    );
  }
  const frames = await page.evaluate((from) => window.erdHarness.frames().slice(from), before);
  await page.mouse.up();
  return page.evaluate(
    ({ id, n, s, recorded, model, written }) => {
      const h = window.erdHarness;
      const after = h.modelPosition(id);
      return {
        tables: n,
        snap: s,
        // 누를 때 선택으로 끌린 테이블 1개를 올린다(드래그 시작은 이미 맨 위라 변화 없음) — 순위 텍스처 몫 4 B × 1
        bound: h.uploadBound(id, 1),
        range: h.neighbourRange(id),
        rewritten: written,
        frames: recorded.map((f) => ({
          uploadBytes: f.uploadBytes,
          uploadsAfterFirstDraw: f.uploadsAfterFirstDraw,
          drawCalls: f.drawCalls,
        })),
        glError: h.glError(),
        moved: after !== null && model !== null && (after.x !== model.x || after.y !== model.y),
      };
    },
    { id: SUBJECT, n: tables, s: snap, recorded: frames, model: start.model, written: rewritten },
  );
}

test('AC-ENG-007: 포인터로 30프레임 드래그하는 동안 프레임별 업로드 바이트', async ({
  harness: page,
}, testInfo) => {
  test.setTimeout(180_000);
  const runs: Run[] = [];
  for (const snap of [false, true]) {
    for (const tables of [1_000, 10_000]) runs.push(await dragRun(page, tables, snap));
  }
  await testInfo.attach('ac-eng-007-frames.json', {
    body: JSON.stringify(runs, null, 2),
    contentType: 'application/json',
  });
  for (const r of runs) {
    const bytes = r.frames.map((f) => f.uploadBytes);
    console.log(
      `[AC-ENG-007] tables=${r.tables} snap=${r.snap} bound=${r.bound} frames=${bytes.length} max=${Math.max(...bytes)} min=${Math.min(...bytes)}`,
    );
    expect(r.glError).toBe(0);
    expect(r.moved).toBe(true);
    for (const f of r.frames) {
      // 붙이기를 켜면 같은 자리에 붙어 보조선만 바뀐 프레임(업로드 0, 보조선은 유니폼)이 있을 수 있다
      if (!r.snap) expect(f.uploadBytes).toBeGreaterThan(0);
      expect(f.uploadBytes).toBeLessThanOrEqual(r.bound);
      expect(f.uploadsAfterFirstDraw).toBe(0);
      expect(f.drawCalls).toBeLessThanOrEqual(12);
    }
    // (1) 다시 쓴 관계는 모두 이웃 범위 안(놓기 전 30걸음)
    const range = new Set(r.range);
    for (const ids of r.rewritten) for (const id of ids) expect(range.has(id), id).toBe(true);
  }
  const exact = runs.filter((r) => !r.snap);
  const [small, large] = exact;
  if (!small || !large) throw new Error('missing run');
  expect(small.frames).toHaveLength(30);
  expect(large.frames).toHaveLength(30);
  // (3) B에는 테이블 전체 수가 들어가지 않는다: 두 데이터의 B 차이는 이웃 범위 관계 수 차이 × 관계 하나 몫(선분 5칸 + 멀리 선분 + 노치 2 + 끝 기호 선 12칸)뿐이다.
  // 이웃 범위는 데이터마다 다르므로 1,000·10,000 프레임별 바이트가 같다는 옛 판정은 이 판정으로 바뀌었다(acceptance.md AC-ENG-007, T-077)
  // M9(T-094): 선분 5칸 + 멀리 선분 + 노치 2(기호 48 B) + 끝 기호 선 고정 12칸(값 8개 = 32 B)
  const perRelationship = 5 * 36 + 20 + 2 * 48 + 12 * 32;
  expect(large.bound - small.bound).toBe(
    (large.range.length - small.range.length) * perRelationship,
  );
  for (const r of runs.filter((x) => x.snap)) {
    // 붙이기가 같은 자리를 연달아 고르고 보조선도 그대로면 그 입력에는 프레임이 없다(그릴 것 없음)
    expect(r.frames.length).toBeGreaterThanOrEqual(15);
    expect(r.frames.length).toBeLessThanOrEqual(30);
    expect(r.frames.filter((f) => f.uploadBytes > 0).length).toBeGreaterThanOrEqual(15);
  }
});
