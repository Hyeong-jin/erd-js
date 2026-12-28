// SPEC-CANVAS-001 기능 표면표 F-61~F-64(물건 카드 넷)·F-66(영역 지우기 확인) 브라우저 시험(design.md §9, AC-CAN-018·AC-CAN-025 표면).
// 칸 구성과 명령 모양은 happy-dom 시험(test/ui/canvas-inspector.test.ts·area-delete-confirm.test.ts)이 맡고, 여기서는 실제 엔진과 내장 UI에서
// 포인터로 물건을 골라 카드 칸을 누르면 모델이 바뀌고 실행 취소 단계가 하나씩 느는지 본다.
// [F-xx] 시험은 하네스 불러오기(mount)와 포인터·키보드 입력만 쓰고, 결과는 model·commandSteps·getElementRect 읽기로 본다(AREA-001 design.md §9 규칙).
import type { Page } from '@playwright/test';
import type { CanvasObject } from '../src/model/types.js';
import { LABELS as L } from '../src/ui/labels.js';
import { expect, test } from './support/fixtures.js';

type MountOptions = Parameters<Window['erdUiParts']['mount']>[0];

test.use({ viewport: { width: 1400, height: 900 } });

const mount = (page: Page) =>
  page.evaluate((o) => window.erdUiParts.mount(o), {
    fill: true,
    schema: 'c0',
    center: [400, 250],
    snap: false,
  } as MountOptions);
const frames = (page: Page, n = 3) =>
  page.evaluate(async (count) => {
    for (let k = 0; k < count; k++) await new Promise((r) => requestAnimationFrame(() => r(null)));
  }, n);
const steps = (page: Page): Promise<number> =>
  page.evaluate(() => window.erdUiParts.commandSteps());
const objectOf = async (page: Page, id: string): Promise<CanvasObject | undefined> =>
  ((await page.evaluate(() => window.erdUiParts.model())).canvasObjects ?? []).find(
    (o) => o.id === id,
  );
const inspector = (page: Page) => page.locator('[data-erd-part="inspector"]');
const field = (page: Page, name: string) => inspector(page).locator(`[data-erd-field="${name}"]`);
/** 카드 칸 이름(data-erd-field) 목록 */
const fieldNames = (page: Page) =>
  inspector(page)
    .locator('[data-erd-field]')
    .evaluateAll((es) => es.map((e) => (e as HTMLElement).dataset.erdField ?? ''));
/** 월드 점을 눌러 그 물건을 고른다(포인터) */
async function pick(page: Page, x: number, y: number): Promise<void> {
  const p = await page.evaluate(([wx, wy]) => window.erdUiParts.worldPoint(wx, wy), [
    x,
    y,
  ] as const);
  await page.mouse.click(p.x, p.y);
  await frames(page);
}
/** 카드 칸 하나를 누르고 단계가 하나 느는지 본다 */
async function press(page: Page, target: ReturnType<Page['locator']>): Promise<void> {
  const before = await steps(page);
  await target.click();
  await frames(page);
  expect(await steps(page)).toBe(before + 1);
}
const swatch = (page: Page, name: string, color: string) =>
  field(page, name).locator(`[data-erd-swatch="${color}"]`);
const choice = (page: Page, name: string, value: string) =>
  field(page, name).locator(`[role="radio"][data-value="${value}"]`);

test('[F-61] 메모 카드 — 채움·테두리 굵기·점선·색·글 크기·글 색·글자 꾸밈·층·잠금, 칸 누름 하나 = 실행 취소 한 단계', async ({
  harness: page,
}) => {
  await mount(page);
  await frames(page);
  await pick(page, 220, 140); // note_1 가운데
  expect(await fieldNames(page)).toEqual(
    expect.arrayContaining([
      'fill',
      'borderWidth',
      'dashed',
      'color',
      'fontSize',
      'textColor',
      'textStyle',
      'layer',
      'locked',
    ]),
  );
  expect(await fieldNames(page)).not.toContain('shape');
  await press(page, swatch(page, 'fill', 'blue'));
  await press(page, choice(page, 'borderWidth', '2'));
  await press(page, swatch(page, 'textColor', 'red'));
  // 글자 꾸밈 팝업의 기울임
  await field(page, 'textStyle').locator('[data-field="textStyle"]').click();
  await press(page, inspector(page).locator('[data-erd-text-style-menu] [data-style="italic"]'));
  const before = await steps(page);
  await field(page, 'locked').locator('input[type="checkbox"]').check();
  await frames(page);
  expect(await steps(page)).toBe(before + 1);
  expect(await objectOf(page, 'note_1')).toMatchObject({
    fill: 'blue',
    borderWidth: 2,
    textColor: 'red',
    italic: true,
    locked: true,
  });
});

test('[F-62] 도형 카드 — 메모 카드 칸 + 모양, 모양 "타원"과 채움이 모델에 든다', async ({
  harness: page,
}) => {
  await mount(page);
  await frames(page);
  await pick(page, 480, 110); // shape_1 가운데(뒤 층, 앞에 아무것도 없음)
  expect(await fieldNames(page)).toEqual(
    expect.arrayContaining([
      'shape',
      'fill',
      'borderWidth',
      'dashed',
      'color',
      'fontSize',
      'layer',
      'locked',
    ]),
  );
  await press(page, choice(page, 'shape', 'ellipse'));
  await press(page, swatch(page, 'fill', 'green'));
  await press(page, choice(page, 'fontSize', '24'));
  expect(await objectOf(page, 'shape_1')).toMatchObject({
    shape: 'ellipse',
    fill: 'green',
    fontSize: 24,
  });
});

test('[F-63] 글자 카드 — 글 크기·색·글자 꾸밈·층·잠금(채움·테두리·모양 없음), 맞춤 "왼쪽"과 층 "뒤"', async ({
  harness: page,
}) => {
  await mount(page);
  await frames(page);
  // text_1은 영역 sales 물건이라 그 탭에서 보인다
  await page
    .locator('[data-erd-area-strip]')
    .getByRole('tab', { name: 'sales', exact: true })
    .click();
  await frames(page, 4);
  const r = await page.evaluate(() => window.erdUiParts.editor().getElementRect('text_1'));
  if (!r) throw new Error('text_1 is not drawn in tab sales');
  const box = await page.evaluate(
    () =>
      window.erdUiParts.host().querySelector('canvas')?.getBoundingClientRect().toJSON() as DOMRect,
  );
  await page.mouse.click(box.left + r.x + r.width / 2, box.top + r.y + r.height / 2);
  await frames(page);
  const names = await fieldNames(page);
  for (const f of ['fontSize', 'textColor', 'textStyle', 'layer', 'locked'])
    expect(names).toContain(f);
  for (const f of ['fill', 'borderWidth', 'color', 'shape']) expect(names).not.toContain(f);
  await field(page, 'textStyle').locator('[data-field="textStyle"]').click();
  await press(page, inspector(page).locator('[data-erd-text-style-menu] [data-align="left"]'));
  const before = await steps(page);
  await field(page, 'layer').locator('select').selectOption('back');
  await frames(page);
  expect(await steps(page)).toBe(before + 1);
  expect(await objectOf(page, 'text_1')).toMatchObject({ align: 'left', layer: 'back' });
});

test('[F-64] 선 카드 — 색·굵기·점선·화살표·층·잠금(채움·글 없음), 화살표 "없음"·굵기 4·색', async ({
  harness: page,
}) => {
  await mount(page);
  await frames(page);
  // line_1: shape_1 아래 변 근처에서 자유 점 (400, 300)까지. 토막 가운데 근처를 누른다
  await pick(page, 430, 230);
  const names = await fieldNames(page);
  for (const f of ['color', 'borderWidth', 'dashed', 'arrow', 'layer', 'locked'])
    expect(names).toContain(f);
  for (const f of ['fill', 'fontSize', 'textStyle', 'shape']) expect(names).not.toContain(f);
  await press(page, choice(page, 'arrow', 'none'));
  await press(page, choice(page, 'borderWidth', '4'));
  await press(page, swatch(page, 'color', 'purple'));
  expect(await objectOf(page, 'line_1')).toMatchObject({
    arrow: 'none',
    borderWidth: 4,
    color: 'purple',
  });
});

test('[F-66] 영역 지우기 확인 — 물건이 든 탭은 "물건 N개" 문장으로 묻고, 확인하면 영역과 그 물건이 한 단계로 지워진다', async ({
  harness: page,
}) => {
  await mount(page);
  await frames(page);
  const strip = page.locator('[data-erd-area-strip]');
  await strip.getByRole('tab', { name: 'sales', exact: true }).click({ button: 'right' });
  const menu = page.locator('[data-erd-area-menu]');
  await menu.getByRole('menuitem', { name: L.areaDelete, exact: true }).click();
  await expect(menu.locator('[data-erd-area-ask]')).toHaveText(
    `${L.areaDeleteAsk} ${L.areaDeleteObjects} 1${L.areaDeleteObjectsUnit}`,
  );
  // 묻는 동안은 아무것도 지우지 않는다
  expect((await page.evaluate(() => window.erdUiParts.model())).subjectAreas).toHaveLength(1);
  const before = await steps(page);
  await menu.getByRole('menuitem', { name: L.areaConfirm, exact: true }).click();
  await frames(page);
  const model = await page.evaluate(() => window.erdUiParts.model());
  expect(model.subjectAreas).toEqual([]);
  expect((model.canvasObjects ?? []).map((o) => o.id)).not.toContain('text_1');
  expect(await steps(page)).toBe(before + 1);
});
