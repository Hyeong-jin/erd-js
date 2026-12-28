// AC-LAY-026 (2)(3) (SPEC-LAYOUT-001 REQ-LAY-026, M6) — Pretendard 폭 표가 편집기 실제 글꼴 측정과 맞는지 본다.
// (2) 견본 글 20개 × 글자 크기 11·12·13: 글자마다 measureText를 더한 합(편집기 방식)과 headless 폭, |차| ≤ max(1 px, 2%).
// (3) 픽스처 다섯을 편집기(시험용 Pretendard 부분 글꼴)에 띄우고 표마다 렌더러 크기와 headless 크기를 비교한다.
//     높이는 같고 너비 차는 4 px 이하. 부분 글꼴에 없는 글자를 담은 표는 비교에서 빼고 그 수를 적는다(spec §6 A7).
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { estimateTableSize, layoutDocument, sizeViewOf } from '../src/layout/index.js';
import { headlessTextMeasure } from '../src/layout/text-advance.js';
import { erdAdapter, loadSchema } from '../src/model/index.js';
import type { Schema } from '../src/model/types.js';
import { expect, test } from './support/fixtures.js';

const SAMPLES = [
  // ASCII 12
  'id',
  'member_id',
  'VARCHAR(255)',
  'BIGINT',
  'created_at',
  'DECIMAL(12,2)',
  'TIMESTAMP',
  'order_item',
  'PK FK UQ NN',
  'CURRENT_DATE',
  'Wide Mixed Case',
  'x_1 + y_2 = z',
  // 한글 5
  '회원',
  '주문 번호',
  '배송지 주소',
  '상품 카테고리',
  '결제 금액 합계',
  // 섞음 3
  '회원 ID',
  '주문일시 (KST)',
  'email 주소 2',
];

const FIXTURES = ['syntax-example', 't1-order', 't2-academy', 't5-shop', 't7-blog'];

async function mountWithFont(page: Page, schema: Schema): Promise<void> {
  // 스키마는 JSON 글로 넘긴다(Schema 타입을 evaluate 인자로 펼치면 TS2589)
  await page.evaluate(async (text) => {
    const h = window.erdHarness;
    await h.mount({
      tables: 0,
      schema: JSON.parse(text) as Schema,
      viewport: { x: -40, y: -40, zoom: 1 },
      glyphBudgetMs: Number.POSITIVE_INFINITY,
      preloadFont: true,
    });
    await h.waitForFont();
    await h.waitForWebFont();
    await h.settle();
  }, JSON.stringify(schema));
}

/** 편집기 방식: 글자마다 measureText(글자)를 더한 합 */
const perGlyph = (page: Page, text: string, px: number): Promise<number> =>
  page.evaluate(
    ({ t, size }) => [...t].reduce((sum, ch) => sum + window.erdHarness.measureText(ch, size), 0),
    { t: text, size: px },
  );

/** 부분 글꼴에 없는 글자: 대체 글꼴 둘(고정폭·세리프)로 잰 폭이 서로 다르면 웹 글꼴이 그 글자를 갖지 않은 것이다 */
const missingGlyphs = (page: Page, chars: readonly string[]): Promise<string[]> =>
  page.evaluate((list) => {
    const family = window.erdHarness.mountFonts().web?.split(',')[0] ?? '';
    const ctx = document.createElement('canvas').getContext('2d');
    if (!ctx) throw new Error('no 2d context');
    const width = (ch: string, fallback: string): number => {
      ctx.font = `40px ${family}, ${fallback}`;
      return ctx.measureText(ch).width;
    };
    return list.filter((ch) => ch.trim() !== '' && width(ch, 'monospace') !== width(ch, 'serif'));
  }, chars);

test('AC-LAY-026 (2) 견본 글 20개: 글자마다 잰 합과 headless 폭 차이가 max(1 px, 2%) 이하', async ({
  harness: page,
}) => {
  await mountWithFont(page, loadSchema('erd 1\n', erdAdapter).schema);
  const rows: string[] = [];
  for (const text of SAMPLES) {
    for (const px of [11, 12, 13]) {
      const actual = await perGlyph(page, text, px);
      const headless = headlessTextMeasure(text, px);
      rows.push(
        `${px} ${JSON.stringify(text)} actual=${actual.toFixed(3)} headless=${headless.toFixed(3)}`,
      );
      expect(
        Math.abs(headless - actual),
        `${px}px ${JSON.stringify(text)} actual ${actual} headless ${headless}`,
      ).toBeLessThanOrEqual(Math.max(1, actual * 0.02));
    }
  }
  console.log(rows.join('\n'));
});

test('AC-LAY-026 (3) 픽스처 다섯: 렌더러 크기와 headless 크기, 높이 같고 너비 차 4 px 이하', async ({
  harness: page,
}) => {
  const log: string[] = [];
  let compared = 0;
  let excluded = 0;
  for (const name of FIXTURES) {
    const text = readFileSync(
      new URL(`../test/layout/fixtures/aspect/${name}.erd`, import.meta.url),
      'utf8',
    );
    // 픽스처에는 자리가 없다. 자리 없는 표는 편집기가 배치를 기다리므로 먼저 headless 배치로 자리를 준다
    const schema = layoutDocument(loadSchema(text, erdAdapter).schema, { scope: 'all' }).schema;
    await mountWithFont(page, schema);
    const view = sizeViewOf(schema);
    const chars = [...new Set([...JSON.stringify(schema.tables)])];
    const missing = new Set(await missingGlyphs(page, chars));
    for (const table of schema.tables) {
      const rect = await page.evaluate((id) => window.erdHarness.tableRect(id), table.id);
      if (rect === null) throw new Error(`${name}: no rect ${table.id}`);
      const size = estimateTableSize(table, { measure: headlessTextMeasure, view });
      const lack = [...new Set([...JSON.stringify(table)])].filter((ch) => missing.has(ch));
      log.push(
        `${name} ${table.id} renderer=${rect.w}x${rect.h} headless=${size.width}x${size.height}` +
          (lack.length > 0 ? ` excluded(${lack.join('')})` : ''),
      );
      if (lack.length > 0) {
        excluded += 1;
        continue;
      }
      compared += 1;
      expect(size.height, `${name} ${table.id} height`).toBe(rect.h);
      expect(Math.abs(size.width - rect.w), `${name} ${table.id} width`).toBeLessThanOrEqual(4);
    }
  }
  log.push(`compared ${compared}, excluded ${excluded}`);
  console.log(log.join('\n'));
  expect(compared).toBeGreaterThan(0);
});
