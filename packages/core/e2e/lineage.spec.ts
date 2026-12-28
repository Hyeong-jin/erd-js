import type { Page } from '@playwright/test';
import { DARK_THEME, LIGHT_THEME } from '../src/render/theme.js';
import { expect, test } from './support/fixtures.js';
import { decodePng } from './support/png.js';
import { captureEngine } from './support/screenshot-compare.js';

// AC-ENG-018 계보 조명 (REQ-ENG-018, T-053).
// Given 부모 → 자식(식별) → 손자(식별), 부모 → 다른 자식(비식별) 관계와 무관한 관계가 있는 데이터(test/support/lineage-schema.ts:
//       P → C(PC, 식별) → G(CG, 식별), P → D(PD, 비식별), X → Y(XY, 무관))
// When 부모 테이블의 PK 컬럼을 선택하고, 선택을 풀고, 부모 테이블 자체를 선택하면(실제 포인터 클릭)
// Then 두 선택 모두에서 세 관계의 선과 도킹 행이 강조색이고, 무관한 관계선의 불투명도는 40%다. 선택을 풀면 모든 선이 원래대로 돌아간다.
// 판정: 렌더링 데이터의 계보 비트(강조·흐림)와 도킹 행 비트, 그리고 스크린숏 픽셀(강조선 = rel.active, 흐린 선 = 관계선 색 40% 합성).

const LINEAGE = ['CG', 'PC', 'PD'];
const ROWS_TABLE = ['C#C.no', 'C#C.p_id', 'D#D.p_id', 'G#G.c_no', 'G#G.p_id', 'P#P.id'];
const ROWS_COLUMN = ['C#C.p_id', 'D#D.p_id', 'G#G.p_id', 'P#P.id'];

const to255 = (rgb: readonly number[]) => rgb.map((v) => Math.round(v * 255));
const near = (a: readonly number[], b: readonly number[], tol = 8) =>
  a.every((v, i) => Math.abs(v - (b[i] as number)) <= tol);

/**
 * 관계선 하나의 가장 긴 선분을 따라 화면 픽셀 색(RGB)을 모은다. 선 굵기가 1px(T-072, 전에는 1.5px)이라 정수 좌표 위의 선은 그 좌표
 * 양옆 픽셀 열(행) 가운데 하나에만 칠해진다. 그래서 표본 점마다 선에 수직으로 −1·0·+1 픽셀을 보고 바탕색에서 가장 먼 색(선이 칠한 픽셀)을 고른다
 */
async function lineColors(
  page: Page,
  id: string,
  bg: readonly number[] = to255(LIGHT_THEME.canvasBg),
): Promise<number[][]> {
  const points = await page.evaluate((rel) => {
    const h = window.erdHarness;
    const g = h.edgeGeometry().find((e) => e.id === rel);
    if (!g) throw new Error(`no edge ${rel}`);
    const seg = [...g.segments].sort(
      (a, b) =>
        Math.hypot((b[2] ?? 0) - (b[0] ?? 0), (b[3] ?? 0) - (b[1] ?? 0)) -
        Math.hypot((a[2] ?? 0) - (a[0] ?? 0), (a[3] ?? 0) - (a[1] ?? 0)),
    )[0] as number[];
    const out: { x: number; y: number; vertical: boolean }[] = [];
    for (let t = 0.2; t <= 0.8; t += 0.02) {
      out.push({
        ...h.worldToClient(
          (seg[0] as number) + ((seg[2] as number) - (seg[0] as number)) * t,
          (seg[1] as number) + ((seg[3] as number) - (seg[1] as number)) * t,
        ),
        vertical: seg[0] === seg[2],
      });
    }
    return out;
  }, id);
  const image = decodePng(await captureEngine(page));
  const at = (x: number, y: number) => {
    const k = (y * image.width + x) * 4;
    return [image.data[k], image.data[k + 1], image.data[k + 2]] as number[];
  };
  const far = (c: readonly number[]) =>
    c.reduce((s, v, i) => s + Math.abs(v - (bg[i] as number)), 0);
  return points.map((p) => {
    const x = Math.floor(p.x);
    const y = Math.floor(p.y);
    const around = [-1, 0, 1].map((d) => (p.vertical ? at(x + d, y) : at(x, y + d)));
    return around.reduce((best, c) => (far(c) > far(best) ? c : best));
  });
}

async function state(page: Page) {
  return page.evaluate(async () => {
    await window.erdHarness.settle();
    return window.erdHarness.lineageState();
  });
}

test('AC-ENG-018: PK 컬럼 선택 → 해제 → 부모 테이블 선택의 계보 조명', async ({
  harness: page,
}) => {
  test.setTimeout(120_000);
  const points = await page.evaluate(async () => {
    const h = window.erdHarness;
    await h.mount({ tables: 0, fixture: 'lineage', viewport: { x: 0, y: 0, zoom: 1 } });
    await h.waitForFont();
    await h.settle();
    const p = h.tableRect('P');
    if (!p) throw new Error('no P');
    return {
      pkRow: h.worldToClient(p.x + p.w / 2, p.y + 28 + 11),
      header: h.worldToClient(p.x + p.w / 2, p.y + 10),
      empty: h.worldToClient(1_100, 700),
    };
  });
  const light = to255(LIGHT_THEME.relActive);
  const line = to255(LIGHT_THEME.relLine);
  const bg = to255(LIGHT_THEME.canvasBg);
  const dim = line.map((v, i) => Math.round(v * 0.4 + (bg[i] as number) * 0.6));

  const before = await state(page);
  expect(Object.values(before.edges)).toEqual(['plain', 'plain', 'plain', 'plain']);
  const plainColors = await lineColors(page, 'XY');
  expect(plainColors.some((c) => near(c, line))).toBe(true);

  // 1. 부모 테이블 P의 PK 컬럼 행을 클릭
  await page.mouse.click(points.pkRow.x, points.pkRow.y);
  const column = await state(page);
  expect(await page.evaluate(() => window.erdHarness.getSelection())).toEqual(['P.id']);
  const pick = (s: typeof column, kind: string) =>
    Object.entries(s.edges)
      .filter(([, v]) => v === kind)
      .map(([k]) => k)
      .sort();
  expect(pick(column, 'active')).toEqual(LINEAGE);
  expect(pick(column, 'dim')).toEqual(['XY']);
  expect(column.rows).toEqual(ROWS_COLUMN);
  const activeColors = await lineColors(page, 'PC');
  const dimColors = await lineColors(page, 'XY');
  // 강조선은 rel.active 색, 무관한 선은 관계선 색 40%를 배경에 합성한 색(전체 색 픽셀 없음)
  expect(activeColors.filter((c) => near(c, light)).length).toBeGreaterThan(
    activeColors.length / 2,
  );
  expect(dimColors.some((c) => near(c, dim))).toBe(true);
  expect(dimColors.some((c) => near(c, line))).toBe(false);

  // 2. 빈 곳을 클릭해 선택을 푼다: 모든 선이 원래대로
  await page.mouse.click(points.empty.x, points.empty.y);
  const cleared = await state(page);
  expect(await page.evaluate(() => window.erdHarness.getSelection())).toEqual([]);
  expect(Object.values(cleared.edges).every((v) => v === 'plain')).toBe(true);
  expect(cleared.rows).toEqual([]);
  const restored = await lineColors(page, 'XY');
  expect(restored.some((c) => near(c, line))).toBe(true);

  // 3. 부모 테이블 자체(헤더)를 클릭
  await page.mouse.click(points.header.x, points.header.y);
  const tableSel = await state(page);
  expect(await page.evaluate(() => window.erdHarness.getSelection())).toEqual(['P']);
  expect(pick(tableSel, 'active')).toEqual(LINEAGE);
  expect(pick(tableSel, 'dim')).toEqual(['XY']);
  expect(tableSel.rows).toEqual(ROWS_TABLE);
  const tableActive = await lineColors(page, 'CG');
  expect(tableActive.filter((c) => near(c, light)).length).toBeGreaterThan(tableActive.length / 2);

  // 어두운 테마에서도 강조색은 그 테마의 rel.active
  await page.evaluate(() => window.erdHarness.setTheme('dark'));
  await state(page);
  const dark = await lineColors(page, 'PD', to255(DARK_THEME.canvasBg));
  expect(dark.some((c) => near(c, to255(DARK_THEME.relActive)))).toBe(true);
  console.log(
    `[AC-ENG-018] column=${JSON.stringify(column.edges)} table=${JSON.stringify(tableSel.edges)} rows(column)=${column.rows.length} rows(table)=${tableSel.rows.length} dimSample=${JSON.stringify(dimColors.find((c) => near(c, dim)))} expectedDim=${JSON.stringify(dim)}`,
  );
});
