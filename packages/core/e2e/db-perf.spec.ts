// SPEC-DB-001 M3 — AC-DB-015 대상 전환 실시간 반영과 상대 성능 (REQ-DB-015, design.md §6.2 성능 판정).
// Given 벤치마크 데이터(테이블 1만, 컬럼 10만, mixed)를 물리 보기·대상 oracle로 띄운 에디터(CI와 같은 버전 고정 Chromium + SwiftShader).
// When 대상을 postgresql로 바꾸는 명령을 실행한 시각부터 새 타입 글자가 처음 그려진 프레임의 requestAnimationFrame 시각까지 5회,
//      같은 실행에서 이름 표시를 논리 ↔ 물리로 바꾸는 시간을 같은 방식으로 5회 잰다.
// Then 대상 전환 중앙값 ≤ 이름 표시 전환 중앙값 × 1.5, 전환 뒤 첫 프레임에서 보이는 모든 컬럼의 그린 글자가 postgresql 물리 타입 글자.
// 판정은 같은 실행 안의 상대 비교다(절대 시간은 기기마다 다르다). 측정값은 progress.md §E.2에 남긴다.
import { physicalTypeText } from '../src/dialects/index.js';
import type { Column, Schema } from '../src/model/types.js';
import { expect, test } from './support/fixtures.js';

const RUNS = 5;
const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] as number;
};
const noSpace = (s: string) => s.replace(/\s/g, '');

test('AC-DB-015 대상 전환(oracle → postgresql) 반영 시간 중앙값 ≤ 이름 표시 전환 중앙값 × 1.5, 첫 프레임 글자가 postgresql 물리 타입', async ({
  harness: page,
}) => {
  test.setTimeout(600_000);
  await page.evaluate(async () => {
    const h = window.erdHarness;
    await h.mount({ tables: 10_000 });
    h.columnZoom();
    h.setView({ names: 'physical' });
    h.execute({ type: 'updateSchema', set: { target: 'oracle' } });
    await h.settle();
  });
  const schema = await page.evaluate(() => JSON.parse(window.erdHarness.modelJson()) as unknown);
  const tables = new Map((schema as Schema).tables.map((t) => [t.id, t]));
  const drawnIds = (await page.evaluate(() => window.erdHarness.lastDrawn())).ids;
  expect(drawnIds.length).toBeGreaterThan(0);
  const probe = drawnIds[0] as string;
  /** 보이는 테이블의 그린 타입 글자가 그 DB 물리 타입 글자와 다른 컬럼 */
  const expectedTypes = (db: 'oracle' | 'postgresql', id: string) =>
    Object.fromEntries(
      (tables.get(id)?.columns ?? []).map((c: Column) => [c.id, noSpace(physicalTypeText(c, db))]),
    );

  /**
   * 명령 하나를 실행하고 probe 테이블의 그린 글자가 want와 같아진 첫 rAF 시각까지(ms). 그 프레임에 보이는 모든 테이블의 그린 타입 글자도 돌려준다
   */
  const timed = (kind: 'target' | 'names', value: string, want: Record<string, string>) =>
    page.evaluate(
      async ([k, v, id, w]) => {
        const h = window.erdHarness;
        const same = () => {
          const shown = h.drawnTypes(id as string);
          return (
            Object.entries(w as Record<string, string>).every(
              ([c, t]) => shown[c] === undefined || shown[c] === t,
            ) && Object.keys(shown).length > 0
          );
        };
        const t0 = performance.now();
        if (k === 'target') h.execute({ type: 'updateSchema', set: { target: v as string } });
        else h.setView({ names: v as 'logical' });
        const ts = await new Promise<number>((resolve) => {
          const tick = (now: number) => (same() ? resolve(now) : requestAnimationFrame(tick));
          requestAnimationFrame(tick);
        });
        const visible = h.lastDrawn().ids;
        const drawn = Object.fromEntries(visible.map((t) => [t, h.drawnTypes(t)]));
        await h.settle();
        return { ms: ts - t0, drawn };
      },
      [kind, value, probe, want] as const,
    );

  const pg = expectedTypes('postgresql', probe);
  const ora = expectedTypes('oracle', probe);
  const logical = Object.fromEntries(
    (tables.get(probe)?.columns ?? []).map((c) => [c.id, noSpace(c.dataType)]),
  );
  // 데우기(글자 아틀라스·JIT): 측정하지 않는다
  await timed('target', 'postgresql', pg);
  await timed('target', 'oracle', ora);
  await timed('names', 'logical', logical);
  await timed('names', 'physical', ora);

  const targetMs: number[] = [];
  const namesMs: number[] = [];
  let mismatches = 0;
  for (let k = 0; k < RUNS; k++) {
    const r = await timed('target', 'postgresql', pg);
    targetMs.push(r.ms);
    // 전환 뒤 첫 프레임: 보이는 모든 테이블의 그린 타입 글자가 postgresql 물리 타입 글자
    for (const [id, shown] of Object.entries(r.drawn)) {
      const want = expectedTypes('postgresql', id);
      for (const [c, text] of Object.entries(shown)) if (want[c] !== text) mismatches++;
    }
    expect(Object.keys(r.drawn).length).toBeGreaterThan(0);
    await timed('target', 'oracle', ora);
  }
  // 이름 표시 전환 5회: 물리 → 논리 → 물리 → 논리 → 물리 → 논리(각 전환을 한 번으로 잰다)
  for (let k = 0; k < RUNS; k++) {
    const toLogical = k % 2 === 0;
    namesMs.push(
      (await timed('names', toLogical ? 'logical' : 'physical', toLogical ? logical : ora)).ms,
    );
  }
  const names = namesMs;
  const ratio = median(targetMs) / median(names);
  const summary = {
    tables: tables.size,
    columns: [...tables.values()].reduce((n, t) => n + t.columns.length, 0),
    probe,
    targetMs: targetMs.map((x) => Math.round(x * 10) / 10),
    namesMs: names.map((x) => Math.round(x * 10) / 10),
    targetMedian: Math.round(median(targetMs) * 10) / 10,
    namesMedian: Math.round(median(names) * 10) / 10,
    ratio: Math.round(ratio * 1000) / 1000,
    mismatches,
  };
  console.log(`[AC-DB-015] ${JSON.stringify(summary)}`);
  expect(mismatches).toBe(0);
  expect(ratio).toBeLessThanOrEqual(1.5);
});
