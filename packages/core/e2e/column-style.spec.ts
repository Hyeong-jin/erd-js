import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page, TestInfo } from '@playwright/test';
import type { CellField } from '../src/editor/types.js';
import type { ColumnStyle, Schema } from '../src/model/types.js';
import { columnOf, s0, s0Styled } from '../test/support/style-schema.js';
import { expect, test } from './support/fixtures.js';
import { decodePng } from './support/png.js';
import { captureEngine, compareImages, updatingBaselines } from './support/screenshot-compare.js';

// SPEC-STYLE-001 M2 엔진 꾸밈 그리기와 단축키 (AC-STY-006 (4), AC-STY-008 바탕, AC-STY-009 (3), AC-STY-010, AC-STY-011 단축키,
// AC-STY-016 (4)). 바탕은 프레임 픽셀로 읽는다(글자색·플래그·선은 test/render/column-style-render.test.ts가 인스턴스 값으로 본다).
// M3: 기능 표면표 행 F-44~F-46(SPEC-STYLE-001 design.md §9.2)이 생겨 [F-44]·[F-45]·[F-46] 표시를 단다. F 행 시험은 엔진 변경 함수를
// 부르지 않고 시작 상태는 window.erdUiParts.mount와 load로만 만든다(scripts/check-e2e-features.mjs). 시각 기준 시험(AC-STY-006 (4))은
// 엔진 하네스의 setTheme을 쓰므로 표시를 달지 않고, 같은 그리기를 F 행 규칙대로 "AC-STY-006 [F-46]"이 프레임 픽셀로 한 번 더 본다
// (SPEC-UI-003 F-39와 같은 방식). M3 꾸밈 팝업은 "AC-STY-013 [F-45]"(포인터·키보드)와 배율 3.0 막대 크기 시험이 본다.

type Rgb = readonly [number, number, number];
const hex = (s: string): Rgb => [
  Number.parseInt(s.slice(1, 3), 16),
  Number.parseInt(s.slice(3, 5), 16),
  Number.parseInt(s.slice(5, 7), 16),
];
const mixRgb = (a: Rgb, b: Rgb, t: number): Rgb =>
  a.map((v, k) => Math.round(v + ((b[k] as number) - v) * t)) as unknown as Rgb;
const near = (actual: Rgb, want: Rgb, tolerance = 2): boolean =>
  actual.every((c, k) => Math.abs(c - (want[k] as number)) <= tolerance);
const expectRgb = (actual: Rgb, want: Rgb, tolerance = 2): void => {
  expect(near(actual, want, tolerance), `${actual.join(',')} vs ${want.join(',')}`).toBe(true);
};

/** 꾸밈 기준 이미지 자리: tests/visual-baselines/engine/column-style/<장면>.png(AC-STY-006 (4)) */
const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const baselineOf = (scene: string): string =>
  join(REPO, 'tests', 'visual-baselines', 'engine', 'column-style', `${scene}.png`);
/** 꾸밈 기준 이미지만 새로 만드는 명령(기존 기준 이미지를 다시 쓰는 pnpm test:e2e:baselines는 쓰지 않는다) */
const REGENERATE_COMMAND_STYLE =
  'pnpm --filter @erd-js/core exec playwright test e2e/column-style.spec.ts -g "AC-STY-006" --update-snapshots=all';

async function mount(
  page: Page,
  schema: Schema,
  options: { theme?: 'light' | 'dark'; readOnly?: boolean; zoom?: number } = {},
): Promise<void> {
  // 스키마는 JSON 글로 넘긴다(Schema 타입을 evaluate 인자로 펼치면 TS2589)
  await page.evaluate(
    async ({ text, theme, readOnly, zoom }) => {
      const h = window.erdHarness;
      await h.mount({
        tables: 0,
        schema: JSON.parse(text) as Schema,
        viewport: { x: -40, y: -40, zoom },
        glyphBudgetMs: Number.POSITIVE_INFINITY,
        preloadFont: true,
        ...(readOnly ? { readOnly } : {}),
      });
      await h.waitForFont();
      await h.waitForWebFont();
      h.setTheme(theme);
      await h.settle();
    },
    {
      text: JSON.stringify(schema),
      theme: options.theme ?? 'light',
      readOnly: options.readOnly === true,
      zoom: options.zoom ?? 1,
    },
  );
}
const settle = (page: Page) =>
  page.evaluate(async () => {
    await window.erdHarness.nextFrame();
    await window.erdHarness.settle();
  });

async function pixel(page: Page, x: number, y: number): Promise<Rgb> {
  const shot = decodePng(
    await page.screenshot({ clip: { x: Math.round(x), y: Math.round(y), width: 1, height: 1 } }),
  );
  return [shot.data[0] ?? 0, shot.data[1] ?? 0, shot.data[2] ?? 0];
}
const cellOf = async (page: Page, id: string, field: CellField) => {
  const r = await page.evaluate(({ c, f }) => window.erdHarness.cellRect(c, f), {
    c: id,
    f: field,
  });
  if (!r) throw new Error(`no cell ${id} ${field}`);
  return r;
};
/** 꾸밈 표본점(acceptance.md 공통 조건): 키 칸 사각형 가운데 */
const samplePoint = async (page: Page, id: string) => {
  const r = await cellOf(page, id, 'key');
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
};
/** PK 줄 표본점(AC-STY-008 (2)): 줄 띠 왼쪽 끝 + 26 CSS px, 세로 가운데 */
const pkSamplePoint = async (page: Page, id: string) => {
  const r = await page.evaluate((c) => window.erdHarness.elementRect(c), id);
  if (!r) throw new Error(`no row ${id}`);
  return { x: r.x + 26, y: r.y + r.height / 2 };
};
const pixelAt = async (page: Page, p: { x: number; y: number }) => pixel(page, p.x, p.y);

const withStyle = (schema: Schema, id: string, style: ColumnStyle): Schema => {
  columnOf(schema, id.split('.')[0] as string, id).style = style;
  return schema;
};

/** 기준 이미지와 비교(갱신 실행이면 새 파일만 쓴다 — 이 시험의 기준 이미지는 column-style 폴더뿐이다) */
async function compareScene(page: Page, scene: string, testInfo: TestInfo): Promise<void> {
  await settle(page);
  const png = await captureEngine(page);
  const path = baselineOf(scene);
  if (updatingBaselines(testInfo)) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, png);
    return;
  }
  if (!existsSync(path)) {
    throw new Error(
      `baseline missing: ${path} — create it with \`${REGENERATE_COMMAND_STYLE}\` (this spec only)`,
    );
  }
  const r = compareImages(decodePng(png), decodePng(readFileSync(path)));
  if (!r.same) writeFileSync(testInfo.outputPath(`${scene}-actual.png`), png);
  console.log(
    `[AC-STY-006 (4)] ${scene} diff=${r.differentPixels}/${r.width * r.height} same=${r.same}`,
  );
  expect(r.same).toBe(true);
}

test('AC-STY-006 (4) 꾸밈 그리기 시각 기준(밝음·어두움)', async ({ harness: page }, testInfo) => {
  await mount(page, s0Styled());
  await compareScene(page, 'light', testInfo);
  await mount(page, s0Styled(), { theme: 'dark' });
  await compareScene(page, 'dark', testInfo);
});

test('AC-STY-008 바탕: 꾸밈 표본점, PK 줄, 고른 줄·칸 위치 줄 우선순위', async ({
  harness: page,
}) => {
  await mount(page, withStyle(s0Styled(), 'member.member_id', { fill: 'red' }));
  // (1) yellow, (2) red(PK 아닌 줄과 PK 줄 — PK 영역 바탕 대신 꾸밈 바탕)
  const memo = await samplePoint(page, 'orders.memo');
  expectRgb(await pixelAt(page, memo), hex('#FFFBDD'));
  expectRgb(await pixelAt(page, await samplePoint(page, 'member.email')), hex('#FEDDDD'));
  expectRgb(await pixelAt(page, await pkSamplePoint(page, 'member.member_id')), hex('#FEDDDD'));
  const kinds = await page.evaluate(() => window.erdHarness.tableRows('orders'));
  expect(((kinds?.kinds[1] ?? 0) >> 10) & 15).toBe(2);
  // 꾸밈 없는 줄은 그대로(몸통·PK 영역)
  expectRgb(await pixelAt(page, await samplePoint(page, 'orders.member_id')), hex('#FFFFFF'));
  expectRgb(await pixelAt(page, await pkSamplePoint(page, 'orders.order_id')), hex('#F2F5F9'));
  // (4) 칸 초점(포인터) → 칸 위치 줄, (3) Escape → 고른 줄, 다시 Escape → 꾸밈 바탕
  const name = await cellOf(page, 'orders.memo', 'name');
  await page.mouse.click(name.x + name.width / 2, name.y + name.height / 2);
  await settle(page);
  expectRgb(await pixelAt(page, memo), hex('#FFF7ED'));
  await page.keyboard.press('Escape');
  await settle(page);
  expectRgb(await pixelAt(page, memo), hex('#FFEDD5'));
  await page.keyboard.press('Escape');
  await settle(page);
  expectRgb(await pixelAt(page, memo), hex('#FFFBDD'));
});

test('AC-STY-008 (5) 연결 끌기 놓기 표시는 꾸밈 바탕 위에 섞인다', async ({ harness: page }) => {
  await mount(page, s0Styled());
  const from = await page.evaluate(() => window.erdHarness.elementRect('member.member_id'));
  if (!from) throw new Error('no row');
  const t = await page.evaluate(() => window.erdHarness.elementRect('member'));
  if (!t) throw new Error('no table');
  // 테이블 오른쪽 연결 손잡이(3분의 1이 테이블에 겹친 28px 상자)의 가운데
  const start = { x: t.x + t.width + 5, y: t.y + t.height / 2 };
  const target = await cellOf(page, 'orders.memo', 'type');
  await page.mouse.move(from.x + from.width - 20, start.y);
  await settle(page);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 60, start.y, { steps: 3 });
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 5 });
  await settle(page);
  const kinds = await page.evaluate(() => window.erdHarness.tableRows('orders'));
  const kind = kinds?.kinds[1] ?? 0;
  const memo = await samplePoint(page, 'orders.memo');
  const base = hex('#FFFBDD');
  // 놓기 색 dropLine(SPEC-VIEW-001 M5에서 focus 대신)
  const drop = hex('#15803D');
  console.log(`[AC-STY-008 (5)] kind=${kind}`);
  expect(kind & (32 | 64)).not.toBe(0);
  expect((kind >> 10) & 15).toBe(2);
  if (kind & 32) {
    expectRgb(await pixelAt(page, memo), mixRgb(base, drop, 0.14));
    expectRgb(mixRgb(base, drop, 0.14), hex('#DEEAC7'));
  } else {
    // 빗금 아닌 점이 꾸밈 바탕 그대로인 점이 있다(6 px 주기 안 6점)
    const row: Rgb[] = [];
    for (let dx = 0; dx < 6; dx++) row.push(await pixel(page, memo.x + dx, memo.y));
    expect(row.some((c) => near(c, base))).toBe(true);
  }
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await settle(page);
});

test('AC-STY-008 (7) 중간 단계(0.45)는 꾸밈을 그리지 않는다: 꾸밈 없는 S0와 같은 화면', async ({
  harness: page,
}) => {
  await mount(page, s0(), { zoom: 0.45 });
  const plain = decodePng(await captureEngine(page));
  await mount(page, s0Styled(), { zoom: 0.45 });
  const styled = decodePng(await captureEngine(page));
  const r = compareImages(styled, plain);
  console.log(`[AC-STY-008 (7)] diff=${r.differentPixels}`);
  expect(r.differentPixels).toBe(0);
});

test('AC-STY-009 (3) 어두운 테마의 꾸밈 바탕 #3B3023', async ({ harness: page }) => {
  await mount(page, s0Styled(), { theme: 'dark' });
  expectRgb(await pixelAt(page, await samplePoint(page, 'orders.memo')), hex('#3B3023'));
  expectRgb(await pixelAt(page, await samplePoint(page, 'member.email')), hex('#402127'));
});

test('AC-STY-016 (4) 새 읽기 전용 에디터에서도 꾸밈 바탕 #FFFBDD', async ({ harness: page }) => {
  await mount(page, s0Styled(), { readOnly: true });
  expectRgb(await pixelAt(page, await samplePoint(page, 'orders.memo')), hex('#FFFBDD'));
});

// ── 단축키(AC-STY-011 (11), F 행 규칙: mount·load로 시작하고 포인터·키보드로 조작, 결과는 serialize·DOM으로 읽음) ──

type MountOptions = Parameters<Window['erdUiParts']['mount']>[0];
const mountUi = (page: Page, options: MountOptions = {}) =>
  page.evaluate((o) => window.erdUiParts.mount(o), {
    schema: 's0' as const,
    center: [450, 120] as [number, number],
    ...options,
  });
const frames = (page: Page, n = 3) =>
  page.evaluate(async (count) => {
    for (let k = 0; k < count; k++) await new Promise((r) => requestAnimationFrame(() => r(null)));
  }, n);
const uiModel = (page: Page): Promise<Schema> => page.evaluate(() => window.erdUiParts.model());
const styleOf = async (page: Page, id: string) =>
  columnOf(await uiModel(page), id.split('.')[0] as string, id).style;
async function uiCellBox(page: Page, id: string, field: CellField) {
  return page.evaluate(
    ([i, f]) => {
      const host = window.erdUiParts.host();
      const c = (host.querySelector('canvas') ?? host).getBoundingClientRect();
      const r = window.erdUiParts.editor().getCellRect(i, f);
      return r ? { x: c.left + r.x + r.width / 2, y: c.top + r.y + r.height / 2 } : null;
    },
    [id, field] as const,
  );
}
async function clickUiCell(page: Page, id: string, field: CellField, shift = false) {
  const p = await uiCellBox(page, id, field);
  if (!p) throw new Error(`no cell ${id}`);
  if (shift) await page.keyboard.down('Shift');
  await page.mouse.click(p.x, p.y);
  if (shift) await page.keyboard.up('Shift');
  await frames(page);
}

test('AC-STY-011 [F-44] 단축키 (11): 칸 초점 Mod+B, 여러 컬럼 한 단계, 칸 편집기 안에서는 꺼짐', async ({
  harness: page,
}) => {
  await mountUi(page);
  // (1) 칸 초점 (orders.memo, name)에서 Mod+B
  await clickUiCell(page, 'orders.memo', 'name');
  await page.keyboard.press('ControlOrMeta+b');
  await frames(page);
  expect(await styleOf(page, 'orders.memo')).toEqual({ bold: true });
  await page.keyboard.press('ControlOrMeta+i');
  await page.keyboard.press('ControlOrMeta+u');
  await page.keyboard.press('ControlOrMeta+Shift+x');
  await frames(page);
  expect(await styleOf(page, 'orders.memo')).toEqual({
    bold: true,
    italic: true,
    underline: true,
    strike: true,
  });

  // (3) memo만 bold인 S0를 불러와 두 컬럼을 고르고(초점 order_id) Mod+B, Mod+Z 한 번
  const start = JSON.stringify(withStyle(s0(), 'orders.memo', { bold: true }));
  const loaded = await page.evaluate(
    (t) => window.erdUiParts.editor().load({ format: 'json', text: t }),
    start,
  );
  expect(loaded.ok).toBe(true);
  await frames(page);
  const before = await page.evaluate(() => window.erdUiParts.editor().serialize('json'));
  await clickUiCell(page, 'orders.memo', 'name');
  await clickUiCell(page, 'orders.order_id', 'name', true);
  expect(await page.evaluate(() => window.erdUiParts.editor().getSelection())).toEqual([
    'orders.memo',
    'orders.order_id',
  ]);
  await page.keyboard.press('ControlOrMeta+b');
  await frames(page);
  expect(await styleOf(page, 'orders.memo')).toEqual({ bold: true });
  expect(await styleOf(page, 'orders.order_id')).toEqual({ bold: true });
  await page.keyboard.press('ControlOrMeta+z');
  await frames(page);
  expect(await page.evaluate(() => window.erdUiParts.editor().serialize('json'))).toBe(before);

  // (7) 칸 편집기(<input>)에 초점이 있을 때 Mod+B: 모델·입력칸 값 그대로
  await clickUiCell(page, 'orders.memo', 'name');
  await page.keyboard.press('Enter');
  const input = page.locator('[data-erd-part="inlineEditor"] input');
  await expect(input).toBeFocused();
  const value = await input.inputValue();
  const model = await page.evaluate(() => window.erdUiParts.editor().serialize('json'));
  await page.keyboard.press('ControlOrMeta+b');
  await frames(page);
  expect(await input.inputValue()).toBe(value);
  expect(await page.evaluate(() => window.erdUiParts.editor().serialize('json'))).toBe(model);
});

// ── 꾸밈 그리기 표면만(F-46): S0 불러오기(mount, 테마는 생성 옵션) 뒤 S0-꾸밈을 load, 결과는 readFrame 프레임 픽셀 ──

/** 캔버스 프레임(readFrame)의 사각형 안 점들. DPR 1이라 CSS px = 장치 px */
const framePixels = (page: Page, rect: { x: number; y: number; width: number; height: number }) =>
  page.evaluate((r) => {
    const frame = window.erdUiParts.editor().readFrame();
    if (!frame) throw new Error('no frame');
    const out: [number, number, number][] = [];
    for (let y = Math.ceil(r.y); y < r.y + r.height; y++) {
      for (let x = Math.ceil(r.x); x < r.x + r.width; x++) {
        const i = (y * frame.width + x) * 4;
        out.push([frame.data[i] ?? 0, frame.data[i + 1] ?? 0, frame.data[i + 2] ?? 0]);
      }
    }
    return out;
  }, rect);
const uiCellRect = async (page: Page, id: string, field: CellField) => {
  const r = await page.evaluate(([i, f]) => window.erdUiParts.editor().getCellRect(i, f), [
    id,
    field,
  ] as const);
  if (!r) throw new Error(`no cell ${id} ${field}`);
  return r;
};
/** 칸 가운데 한 점의 프레임 픽셀(꾸밈 표본점은 키 칸 가운데, acceptance.md 공통 조건) */
const uiCellCenterPixel = async (page: Page, id: string, field: CellField): Promise<Rgb> => {
  const r = await uiCellRect(page, id, field);
  const [p] = await framePixels(page, {
    x: Math.round(r.x + r.width / 2),
    y: Math.round(r.y + r.height / 2),
    width: 1,
    height: 1,
  });
  return p as unknown as Rgb;
};

test('AC-STY-006 [F-46] 꾸밈 그리기 표면만: S0-꾸밈을 불러오면 밝음·어두움에서 줄 바탕과 꾸밈 글자색이 캔버스에 그려진다', async ({
  harness: page,
}) => {
  for (const [theme, fills, text] of [
    ['light', { memo: '#FFFBDD', email: '#FEDDDD' }, '#1D4ED8'],
    ['dark', { memo: '#3B3023', email: '#402127' }, '#93C5FD'],
  ] as const) {
    await mountUi(page, { theme });
    const loaded = await page.evaluate(
      (t) => window.erdUiParts.editor().load({ format: 'json', text: t }),
      JSON.stringify(s0Styled()),
    );
    expect(loaded.ok).toBe(true);
    await frames(page, 4);
    expectRgb(await uiCellCenterPixel(page, 'orders.memo', 'key'), hex(fills.memo));
    expectRgb(await uiCellCenterPixel(page, 'member.email', 'key'), hex(fills.email));
    // orders.memo 이름 칸: 꾸밈 글자색(파랑) 글자 픽셀이 있다(굵게·밑줄·취소선 모양은 시각 기준 AC-STY-006 (4)가 본다)
    const name = await uiCellRect(page, 'orders.memo', 'name');
    const inked = (await framePixels(page, name)).filter((p) => near(p, hex(text), 24));
    expect(inked.length, `${theme} blue text pixels`).toBeGreaterThan(10);
  }
});

// ── 꾸밈 팝업(F-45): 막대 "꾸밈" 단추·포인터·키보드·편집 요청 열기(AC-STY-013 (1)(2)(4)(5)(8), AC-STY-014 (1), AC-STY-015 (1)~(10)) ──

const styleButton = (page: Page) => page.locator('button[data-erd-column-style]');
const stylePop = (page: Page) => page.locator('[data-erd-style-pop]');
const activeLabel = (page: Page) =>
  page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? null);
/** 컬럼 줄 띠(getElementRect)의 페이지 사각형 */
async function uiRowBox(page: Page, id: string) {
  const r = await page.evaluate((i) => {
    const host = window.erdUiParts.host();
    const c = (host.querySelector('canvas') ?? host).getBoundingClientRect();
    const b = window.erdUiParts.editor().getElementRect(i);
    return b ? { x: c.left + b.x, y: c.top + b.y, width: b.width, height: b.height } : null;
  }, id);
  if (!r) throw new Error(`no row ${id}`);
  return r;
}

test('AC-STY-013 [F-45] 꾸밈 팝업: "꾸밈" 단추로 열고 포인터·키보드로 꾸밈, 팝업 안 Mod+B는 엔진에 가지 않음, Alt+S 열기·Tab·Escape', async ({
  harness: page,
}) => {
  // 속성 패널이 캔버스 겹침보다 위라서(2026-12-08 층 차례) 막대·꾸밈 팝업이 패널(x 692~) 왼쪽에 오는 화면 중심에서 시작한다
  await mountUi(page, { center: [760, 120], keymap: { openColumnStyle: ['Alt+S'] } });
  // AC-STY-013 (1)(2): 칸 초점 (orders.memo, name) → 막대 [꾸밈][삭제], 단추 24×24, 막대 폭 50
  await clickUiCell(page, 'orders.memo', 'name');
  const bar = page.locator('[data-erd-column-tools]');
  await expect(bar).toBeVisible();
  expect(
    await bar.evaluate((b) =>
      [...b.children].map((c) =>
        c.hasAttribute('data-erd-column-style')
          ? 'style'
          : c.hasAttribute('data-erd-column-delete')
            ? 'delete'
            : '?',
      ),
    ),
  ).toEqual(['style', 'delete']);
  const barBox = await bar.boundingBox();
  const styleBox = await styleButton(page).boundingBox();
  const deleteBox = await page.locator('button[data-erd-column-delete]').boundingBox();
  if (!barBox || !styleBox || !deleteBox) throw new Error('no tool box');
  expect(Math.abs(barBox.width - 50)).toBeLessThanOrEqual(1);
  for (const b of [styleBox, deleteBox]) {
    expect(Math.abs(b.width - 24)).toBeLessThanOrEqual(1);
    expect(Math.abs(b.height - 24)).toBeLessThanOrEqual(1);
  }
  expect(styleBox.x).toBeLessThan(deleteBox.x);
  await expect(styleButton(page)).toHaveAccessibleName('꾸밈');
  await expect(styleButton(page)).toHaveAttribute('aria-haspopup', 'dialog');
  await expect(styleButton(page)).toHaveAttribute('tabindex', '-1');

  // AC-STY-013 (4)(8): 포인터로 "꾸밈" 단추 → 팝업, aria-expanded, 초점 "굵게"
  await styleButton(page).click();
  await expect(stylePop(page)).toBeVisible();
  await expect(styleButton(page)).toHaveAttribute('aria-expanded', 'true');
  expect(await activeLabel(page)).toBe('굵게');
  // 팝업 자리: 단추 아래 4 px, 단추 왼쪽 끝 기준(design.md §7.3)
  const popBox = await stylePop(page).boundingBox();
  if (!popBox) throw new Error('no popover box');
  expect(Math.abs(popBox.x - styleBox.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(popBox.y - (styleBox.y + styleBox.height + 4))).toBeLessThanOrEqual(1);

  // AC-STY-015 (8): 팝업 안 Mod+B·ArrowDown은 엔진 단축키가 아니다(모델·엔진 초점 그대로)
  const model = await uiModel(page);
  const focus = await page.evaluate(() => window.erdUiParts.editor().getFocus());
  await page.keyboard.press('ControlOrMeta+b');
  await page.keyboard.press('ArrowDown');
  await frames(page);
  expect(await uiModel(page)).toEqual(model);
  expect(await page.evaluate(() => window.erdUiParts.editor().getFocus())).toEqual(focus);

  // AC-STY-014 (1): 포인터로 "굵게" → bold, 팝업 열린 채, aria-pressed
  await stylePop(page).locator('button[data-erd-style-flag="bold"]').click();
  await frames(page);
  expect(await styleOf(page, 'orders.memo')).toEqual({ bold: true });
  await expect(stylePop(page)).toBeVisible();
  await expect(stylePop(page).locator('button[data-erd-style-flag="bold"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  // AC-STY-015 (2)(4): Tab → 글자색 묶음, End → "회색", Enter → 글자색 gray
  await page.keyboard.press('Tab');
  await page.keyboard.press('End');
  expect(await activeLabel(page)).toBe('회색');
  await page.keyboard.press('Enter');
  await frames(page);
  expect(await styleOf(page, 'orders.memo')).toEqual({ bold: true, color: 'gray' });

  // AC-STY-015 (5): Escape → 숨음, DOM 초점 캔버스 호스트
  await page.keyboard.press('Escape');
  await expect(stylePop(page)).toBeHidden();
  await expect(styleButton(page)).toHaveAttribute('aria-expanded', 'false');
  expect(await page.evaluate(() => document.activeElement === window.erdUiParts.host())).toBe(true);

  // AC-STY-013 (5): 열린 채 "꾸밈" 단추를 다시 누르면 닫힌다
  await styleButton(page).click();
  await expect(stylePop(page)).toBeVisible();
  await styleButton(page).click();
  await expect(stylePop(page)).toBeHidden();

  // AC-STY-015 (6): 캔버스 빈 곳 누름이면 닫힌다
  await styleButton(page).click();
  await expect(stylePop(page)).toBeVisible();
  await page.mouse.click(60, 600);
  await expect(stylePop(page)).toBeHidden();

  // AC-STY-015 (9)(10): 칸 초점 (orders.memo, type)에서 Alt+S → 줄 띠 오른쪽 끝 + 16, 줄 아래 + 4, 초점 "굵게"
  await clickUiCell(page, 'orders.memo', 'type');
  await page.keyboard.press('Alt+S');
  await expect(stylePop(page)).toBeVisible();
  expect(await activeLabel(page)).toBe('굵게');
  const row = await uiRowBox(page, 'orders.memo');
  const opened = await stylePop(page).boundingBox();
  if (!opened) throw new Error('no popover box');
  expect(Math.abs(opened.x - (row.x + row.width + 16))).toBeLessThanOrEqual(1);
  expect(Math.abs(opened.y - (row.y + row.height + 4))).toBeLessThanOrEqual(1);
  // Tab 네 번은 돌아서 "굵게", Shift+Tab은 "꾸밈 지우기"(팝업 밖으로 나가지 않음)
  const seen: (string | null)[] = [];
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('Tab');
    seen.push(await activeLabel(page));
  }
  // 글자색 묶음의 탭 정지는 지금 값(회색) 견본, 바탕색은 "색 없음"(design.md §7.4 roving)
  expect(seen).toEqual(['회색', '색 없음', '꾸밈 지우기', '굵게']);
  await page.keyboard.press('Shift+Tab');
  expect(await activeLabel(page)).toBe('꾸밈 지우기');
  // Space로 "꾸밈 지우기" → style 없음, 열린 채. Escape로 닫고 캔버스로
  await page.keyboard.press('Space');
  await frames(page);
  expect(await styleOf(page, 'orders.memo')).toBeUndefined();
  await expect(stylePop(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(stylePop(page)).toBeHidden();
  expect(await page.evaluate(() => document.activeElement === window.erdUiParts.host())).toBe(true);
});

test('AC-STY-013 (1) 배율 3.0: 꾸밈·삭제 단추 28×28, 막대 폭 58(= 2·28 + 2)', async ({
  harness: page,
}) => {
  await mountUi(page);
  await clickUiCell(page, 'orders.memo', 'name');
  // 시작 상태 준비(이 시험은 [F-xx]가 아니다): 배율 3.0에서 memo 줄 오른쪽 끝을 화면 가운데 가까이 둔다(막대가 캔버스 안)
  await page.evaluate(() => {
    const e = window.erdUiParts.editor();
    const host = window.erdUiParts.host();
    const v = e.getViewport();
    const r = e.getElementRect('orders.memo');
    if (!r) throw new Error('no row');
    const wx = v.x + (r.x + r.width) / v.zoom;
    const wy = v.y + (r.y + r.height / 2) / v.zoom;
    e.setViewport({ x: wx - host.clientWidth / 2 / 3, y: wy - host.clientHeight / 2 / 3, zoom: 3 });
  });
  await frames(page, 4);
  const bar = await page.locator('[data-erd-column-tools]').boundingBox();
  const style = await styleButton(page).boundingBox();
  const del = await page.locator('button[data-erd-column-delete]').boundingBox();
  if (!bar || !style || !del) throw new Error('no tool box at zoom 3');
  expect(Math.abs(bar.width - 58)).toBeLessThanOrEqual(1);
  expect(Math.abs(bar.height - 28)).toBeLessThanOrEqual(1);
  for (const b of [style, del]) {
    expect(Math.abs(b.width - 28)).toBeLessThanOrEqual(1);
    expect(Math.abs(b.height - 28)).toBeLessThanOrEqual(1);
  }
});
