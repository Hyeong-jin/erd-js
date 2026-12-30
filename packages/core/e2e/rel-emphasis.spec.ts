import type { Page } from '@playwright/test';
import type { Schema } from '../src/model/types.js';
import { rel014Schema } from '../test/support/rel-m2.js';
import { expect, test } from './support/fixtures.js';
import { decodePng } from './support/png.js';

// SPEC-REL-001 M2 AC-REL-014 선택·호버 강조와 줄기 순환 (REQ-REL-014, design.md §10.1·§10.2). 실제 WebGL 그리기 기록과 픽셀.
// Given 같은 부모 행에서 나가는 관계 셋 r1~r3이 줄기를 함께 쓰는 장면(test/support/rel-m2.ts rel014Schema), 무관한 테이블 u

const mount = (page: Page) =>
  page.evaluate(async (json) => {
    const h = window.erdHarness;
    await h.mount({
      tables: 0,
      schema: JSON.parse(json) as Schema,
    });
    h.setViewport({ x: -40, y: -40, zoom: 1 });
    await h.settle();
  }, JSON.stringify(rel014Schema()));

const settle = (page: Page) => page.evaluate(() => window.erdHarness.settle());

/** 관계의 k번째 보이는 선분 가운데(페이지 좌표). k가 음수면 끝에서 센다 */
async function segmentMid(page: Page, id: string, k: number) {
  return page.evaluate(
    ({ id, k }) => {
      const h = window.erdHarness;
      const g = h.edgeGeometry().find((e) => e.id === id);
      if (!g) throw new Error(`no edge ${id}`);
      const s = g.segments[k < 0 ? g.segments.length + k : k] as number[];
      return h.worldToClient(
        ((s[0] as number) + (s[2] as number)) / 2,
        ((s[1] as number) + (s[3] as number)) / 2,
      );
    },
    { id, k },
  );
}

test('AC-REL-014 (1): 관계를 고르면 선택선 그리기 호출이 하나 늘고 굵기 유니폼이 기본의 두 배다', async ({
  harness: page,
}) => {
  await mount(page);
  const f0 = await page.evaluate(() => window.erdHarness.lastFrame());
  await page.evaluate(() => window.erdHarness.selectItems([{ kind: 'relationship', id: 'r2' }]));
  await settle(page);
  const f1 = await page.evaluate(() => window.erdHarness.lastFrame());
  console.log(
    `[AC-REL-014 (1)] before=${JSON.stringify(f0.drawCallsByPipeline)} after=${JSON.stringify(f1.drawCallsByPipeline)} widths=${JSON.stringify(f1.strokeWidths)}`,
  );
  // 선택선 그리기 호출 +1(edge 파이프라인). SPEC-REL-001 M3(REQ-REL-015): 관계 하나를 선택하면 재연결 손잡이 표시가 오버레이 호출 하나로
  // 더 그려진다(오버레이 호출은 손잡이 표시의 몫이고 선택선과 무관하다)
  expect(f1.drawCallsByPipeline.edge).toBe((f0.drawCallsByPipeline.edge ?? 0) + 1);
  expect(f1.drawCallsByPipeline.overlay).toBe((f0.drawCallsByPipeline.overlay ?? 0) + 1);
  expect(f1.drawCalls).toBe(f0.drawCalls + 2);
  expect(f1.strokeWidths['edge-selected']).toBe(2 * (f1.strokeWidths.edge as number));
  // 선택을 풀면 원래 호출 수
  await page.evaluate(() => window.erdHarness.selectItems([]));
  await settle(page);
  expect((await page.evaluate(() => window.erdHarness.lastFrame())).drawCalls).toBe(f0.drawCalls);
});

test('AC-REL-014 (3): 테이블 u의 계보 흐림 중 Shift+클릭으로 더한 줄기 관계는 흐리지 않게 그려진다', async ({
  harness: page,
}) => {
  await mount(page);
  const u = await page.evaluate(() => {
    const h = window.erdHarness;
    const r = h.tableRect('u');
    if (!r) throw new Error('no u');
    return h.worldToClient(r.x + r.w / 2, r.y + 10);
  });
  await page.mouse.click(u.x, u.y);
  await settle(page);
  const r1 = await segmentMid(page, 'r1', -1);
  const r2 = await segmentMid(page, 'r2', -1);
  const shot = async () => decodePng(await page.screenshot());
  const darkness = (img: ReturnType<typeof decodePng>, p: { x: number; y: number }) => {
    // 선 가운데 픽셀 주변 3×3에서 가장 어두운 밝기(배경과의 차이)
    let min = 255;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const i = ((Math.round(p.y) + dy) * img.width + Math.round(p.x) + dx) * 4;
        const d = img.data;
        min = Math.min(
          min,
          0.299 * (d[i] as number) + 0.587 * (d[i + 1] as number) + 0.114 * (d[i + 2] as number),
        );
      }
    return 255 - min;
  };
  const dimmed = await shot();
  const before = { r1: darkness(dimmed, r1), r2: darkness(dimmed, r2) };
  await page.keyboard.down('Shift');
  await page.mouse.click(r1.x, r1.y);
  await page.keyboard.up('Shift');
  await settle(page);
  expect(await page.evaluate(() => window.erdHarness.selectionItems().map((e) => e.id))).toEqual([
    'u',
    'r1',
  ]);
  const after = await shot();
  const now = { r1: darkness(after, r1), r2: darkness(after, r2) };
  console.log(`[AC-REL-014 (3)] before=${JSON.stringify(before)} after=${JSON.stringify(now)}`);
  // r1은 흐림(40%)보다 진하게, r2는 그대로
  expect(now.r1).toBeGreaterThan(before.r1 + 20);
  expect(Math.abs(now.r2 - before.r2)).toBeLessThanOrEqual(4);
});

test('AC-REL-014 (4): 줄기 공유 선분의 같은 점을 누를 때마다 줄기의 다음 관계(관계 배열 순서)가 선택된다', async ({
  harness: page,
}) => {
  await mount(page);
  const shared = await segmentMid(page, 'r1', 0);
  const picked: string[] = [];
  for (let k = 0; k < 4; k++) {
    await page.mouse.click(shared.x, shared.y);
    await settle(page);
    picked.push(
      ...(await page.evaluate(() => window.erdHarness.selectionItems().map((e) => e.id))),
    );
  }
  console.log(`[AC-REL-014 (4)] picked=${JSON.stringify(picked)}`);
  const order = ['r1', 'r2', 'r3'];
  const first = order.indexOf(picked[0] as string);
  expect(first).toBeGreaterThanOrEqual(0);
  expect(picked).toEqual([0, 1, 2, 3].map((k) => order[(first + k) % 3]));
});

test('강조선은 테이블 위에 보인다: 테이블 밑에 깔린 구간이 고르기 전에는 안 보이고, 고르거나 마우스를 올리면 비쳐 보인다', async ({
  harness: page,
}) => {
  // p → c 선이 가운데 테이블 mid의 본문 밑을 가로로 지난다(통로를 고정한 선은 우회하지 않는다)
  const table = (id: string, x: number, y: number, columns: object[]) => ({
    id,
    physicalName: id,
    logicalName: id,
    position: { x, y },
    columns,
  });
  const col = (id: string, primaryKey = false) => ({
    id,
    physicalName: id.split('.')[1],
    logicalName: id.split('.')[1],
    dataType: 'BIGINT',
    nullable: !primaryKey,
    primaryKey,
  });
  await page.evaluate(
    async ([tables]) => {
      const h = window.erdHarness;
      const view = { names: 'logical', notation: 'ie', relationshipSides: false };
      const base = { version: 1, groups: [], subjectAreas: [], indexes: [], view };
      await h.mount({
        tables: 0,
        schema: {
          ...base,
          tables,
          relationships: [
            {
              id: 'r',
              parentTableId: 'p',
              childTableId: 'c',
              parentColumnIds: ['p.id'],
              childColumnIds: ['c.p_id'],
              identifying: false,
              parentCardinality: 'one',
              childCardinality: 'zeroOrMany',
              route: { laneOffset: 33 },
            },
          ],
        } as never,
      });
      h.setViewport({ x: -40, y: -40, zoom: 1 });
      await h.settle();
    },
    [
      [
        table('p', 0, 100, [col('p.id', true)]),
        table('mid', 330, 40, [
          col('mid.id', true),
          ...['a', 'b', 'c', 'd', 'e', 'f'].map((n) => col(`mid.${n}`)),
        ]),
        table('c', 760, 100, [col('c.id', true), col('c.p_id')]),
      ],
    ] as const,
  );
  const spot = await page.evaluate(() => {
    const h = window.erdHarness;
    const mid = h.tableRect('mid');
    const segments = (h.edgeGeometry()[0]?.segments ?? []) as unknown as [
      number,
      number,
      number,
      number,
    ][];
    const line = segments.find(
      (g) =>
        g[1] === g[3] &&
        mid !== null &&
        Math.min(g[0], g[2]) < mid.x &&
        Math.max(g[0], g[2]) > mid.x + mid.w,
    );
    if (!mid || !line) throw new Error('line does not pass under mid');
    return {
      under: h.worldToClient(mid.x + mid.w - 12, line[1]),
      outside: h.worldToClient(mid.x + mid.w + 40, line[1]),
    };
  });
  const under = async () => {
    await settle(page);
    const img = decodePng(await page.screenshot());
    // 점선의 빈칸을 피하려고 한 주기(10px)를 훑어 가장 어두운(선이 지나는) 픽셀을 읽는다
    const at = (dx: number): number[] => {
      const i = (Math.floor(spot.under.y) * img.width + Math.round(spot.under.x) - dx) * 4;
      return [0, 1, 2].map((k) => Number(img.data[i + k]));
    };
    const sum = (c: number[]) => c.reduce((x, y) => x + y, 0);
    return Array.from({ length: 12 }, (_, dx) => at(dx)).reduce((x, y) =>
      sum(y) < sum(x) ? y : x,
    );
  };
  const diff = (a: number[], b: number[]) =>
    Math.max(...a.map((v, k) => Math.abs(v - (b[k] ?? 0))));
  await page.mouse.move(5, 5);
  const plain = await under();
  await page.mouse.move(spot.outside.x, spot.outside.y);
  const hovered = await under();
  await page.mouse.click(spot.outside.x, spot.outside.y);
  await page.mouse.move(5, 5);
  const selected = await under();
  console.log(`[emphasis over table] ${JSON.stringify({ plain, hovered, selected })}`);
  expect(diff(plain, hovered)).toBeGreaterThan(40);
  expect(diff(plain, selected)).toBeGreaterThan(40);
  await page.keyboard.press('Escape');
  expect(diff(plain, await under())).toBeLessThanOrEqual(2);
  // 연결된 테이블을 골라도 보인다: 부모(p)를 고르면 강조색, 자식(c)을 고르면 보통 선 색
  for (const id of ['p', 'c']) {
    await page.evaluate((x) => window.erdHarness.selectItems([{ kind: 'table', id: x }]), id);
    const linked = await under();
    console.log(`[emphasis over table] table ${id}: ${JSON.stringify(linked)}`);
    expect(diff(plain, linked), id).toBeGreaterThan(40);
  }
  await page.evaluate(() => window.erdHarness.selectItems([{ kind: 'table', id: 'mid' }]));
  expect(diff(plain, await under())).toBeLessThanOrEqual(2);
});
