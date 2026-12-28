import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { parseErd } from '../src/formats/erd/index.js';
import type { Schema } from '../src/model/types.js';
import { m4Rel, m4Schema, m4Table } from '../test/support/rel-m4.js';
import { expect, test } from './support/fixtures.js';

// 관계선 우회(2026-12-22 사용자 결정, SPEC-REL-001 design.md §10.6): 가려진 선이 돌아가고, 실행 취소 뒤에는 자동 경로다. 테이블 50개까지는 끄는 동안에도 돌아간다(2026-12-23).

const mount = (page: Page, schema: Schema, view = { x: -60, y: -260, zoom: 1 }) =>
  page.evaluate(
    async ({ json, view }) => {
      const h = window.erdHarness;
      await h.mount({ tables: 0, schema: JSON.parse(json) as Schema });
      h.setViewport(view);
      await h.settle();
    },
    { json: JSON.stringify(schema), view },
  );
const line = (page: Page) =>
  page.evaluate(() => window.erdHarness.edgeGeometry().find((e) => e.id === 'r')?.segments ?? []);
const settle = (page: Page) => page.evaluate(() => window.erdHarness.settle());
const at = (page: Page, x: number, y: number) =>
  page.evaluate(([x, y]) => window.erdHarness.worldToClient(x as number, y as number), [x, y]);

const scene = () =>
  m4Schema(
    [m4Table('P', 0, 0), m4Table('C', 800, 0), m4Table('B', 350, 250)],
    [m4Rel('r', 'P', 'C')],
  );

test('테이블을 선 위로 끌면 끄는 동안 바로 돌아가고, 놓아도 그대로며, 비키거나 실행 취소하면 돌아온다', async ({
  harness: page,
}) => {
  await mount(page, scene());
  const auto = await line(page);
  const from = await at(page, 420, 262);
  const to = await at(page, 420, -8);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await settle(page);
  const detour = await line(page);
  expect(detour).not.toEqual(auto);
  expect(detour.length).toBeLessThanOrEqual(5);
  // 놓기 전에 비키면 바로 돌아온다
  await page.mouse.move(from.x, from.y + 40, { steps: 6 });
  await settle(page);
  expect(await line(page)).toEqual(auto);
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await settle(page);
  expect(await line(page)).toEqual(detour);
  await page.mouse.up();
  await settle(page);
  expect(await line(page)).toEqual(detour);
  await page.keyboard.press('ControlOrMeta+z');
  await settle(page);
  expect(await line(page)).toEqual(auto);
});

test('테이블이 50개를 넘으면 끄는 동안에는 그대로고, 놓으면 돌아간다', async ({
  harness: page,
}) => {
  const s = scene();
  const far = Array.from({ length: 48 }, (_, i) => m4Table(`F${i}`, 5000 + 300 * i, 5000));
  await mount(page, { ...s, tables: [...s.tables, ...far] });
  const auto = await line(page);
  const from = await at(page, 420, 262);
  const to = await at(page, 420, -8);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await settle(page);
  expect(await line(page)).toEqual(auto);
  await page.mouse.up();
  await settle(page);
  expect(await line(page)).not.toEqual(auto);
});

test('우회한 선의 세 구간을 저마다 끌 수 있고, 옮긴 자리는 테이블을 따라가며, 두 번 누르면 자동으로 돌아온다', async ({
  harness: page,
}) => {
  const schema = scene();
  const b = schema.tables[2];
  if (!b) throw new Error('no B');
  await mount(page, {
    ...schema,
    tables: [...schema.tables.slice(0, 2), { ...b, position: { x: 350, y: -20 } }],
  });
  const first = await line(page);
  expect(first).toHaveLength(5);
  await page.evaluate(() => window.erdHarness.selectItems([{ kind: 'relationship', id: 'r' }]));
  await settle(page);
  /** 구간 k의 가운데(화면) */
  const center = async (k: number) => {
    const [x0, y0, x1, y1] = (await line(page))[k] as unknown as [number, number, number, number];
    return at(page, (x0 + x1) / 2, (y0 + y1) / 2);
  };
  const mids = async () => {
    const s = await line(page);
    return [s[1]?.[0], s[2]?.[1], s[3]?.[0]].map((v) => Math.round(v ?? NaN));
  };
  const cursor = () =>
    page.evaluate(() => document.querySelector('canvas')?.style.cursor ?? 'none');
  let want = await mids();
  for (const [k, dx, dy] of [
    [1, 30, 0],
    [2, 0, 40],
    [3, -30, 0],
  ] as const) {
    const from = await center(k);
    await page.mouse.move(from.x, from.y);
    expect(await cursor()).toBe(k === 2 ? 'ns-resize' : 'ew-resize');
    await page.mouse.down();
    await page.mouse.move(from.x + dx, from.y + dy, { steps: 5 });
    await settle(page);
    if (k === 2) await page.screenshot({ path: 'e2e/out/segment-drag.png' });
    await page.mouse.up();
    await settle(page);
    want = want.map((v, i) => v + (i === k - 1 ? dx + dy : 0));
    expect(await mids()).toEqual(want);
  }
  await page.screenshot({ path: 'e2e/out/segment-end.png' });
  const mid = await center(2);
  await page.mouse.dblclick(mid.x, mid.y);
  await settle(page);
  expect(await line(page)).toEqual(first);
});

test('예제 도면(쇼핑몰)의 우회 모습', async ({ harness: page }) => {
  const parsed = parseErd(
    readFileSync(new URL('../../../examples/erd/01-shop.erd', import.meta.url), 'utf8'),
  ) as unknown as { schema?: Schema; value?: Schema };
  const schema = parsed.schema ?? parsed.value;
  if (!schema) throw new Error('no schema');
  const xs = schema.tables.map((t) => t.position?.x ?? 0);
  const ys = schema.tables.map((t) => t.position?.y ?? 0);
  await mount(page, schema, { x: Math.min(...xs) - 60, y: Math.min(...ys) - 60, zoom: 0.75 });
  await page.screenshot({ path: 'e2e/out/detour-shop.png' });
  const long = await page.evaluate(
    () => window.erdHarness.edgeGeometry().filter((e) => e.segments.length > 3).length,
  );
  expect(long).toBeGreaterThan(0);
});

test('테이블 1,000개: 계산을 나눠 하는 동안 다시 그리지 않고, 끝나면 우회한 선이 나온다', async ({
  harness: page,
}) => {
  const seen = await page.evaluate(async () => {
    const h = window.erdHarness;
    await h.mount({ tables: 1000 });
    await h.waitForFont();
    await h.waitForWebFont();
    await h.settle();
    const long = () => h.edgeGeometry().filter((e) => e.segments.length > 3).length;
    const first = long();
    const from = h.lastFrame().index;
    // 테이블 하나를 지운다: 둘레의 선을 다시 찾는다
    const tableId = h.lastDrawn().ids[37] as string;
    const ok = h.execute({ type: 'removeTable', tableId });
    await h.settle();
    return { ok, first, after: long(), drawn: h.lastFrame().index - from };
  });
  expect(seen.ok).toBe(true);
  expect(seen.first).toBeGreaterThan(0);
  expect(seen.after).toBeGreaterThan(0);
  expect(seen.drawn).toBeLessThanOrEqual(5);
});
