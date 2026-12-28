// SPEC-CANVAS-001 M6 — 선 그리기와 끝 붙이기 브라우저 시험(AC-CAN-024, REQ-CAN-024, design.md §5).
// 에디터는 support/ui-m3-harness.ts(window.erdUiParts)가 실제 WebGL2 엔진과 내장 UI로 C0(test/support/canvas-fixture.ts)를 불러 만든다.
// 조작은 키보드(L)와 마우스 끌기이고, 하네스로는 불러오기·좌표 바꾸기·결과 읽기만 한다. 실행 취소 단계는 commandSteps로 잰다.
import type { Page } from '@playwright/test';
import type { CanvasLineObject } from '../src/model/types.js';
import { expect, test } from './support/fixtures.js';

type MountOptions = Parameters<Window['erdUiParts']['mount']>[0];

test.use({ viewport: { width: 1400, height: 900 } });

const frames = (page: Page, n = 3) =>
  page.evaluate(async (count) => {
    for (let k = 0; k < count; k++) await new Promise((r) => requestAnimationFrame(() => r(null)));
  }, n);
const steps = (page: Page): Promise<number> =>
  page.evaluate(() => window.erdUiParts.commandSteps());
const world = (page: Page, x: number, y: number) =>
  page.evaluate(([wx, wy]) => window.erdUiParts.worldPoint(wx, wy), [x, y] as const);
const lines = async (page: Page): Promise<CanvasLineObject[]> =>
  ((await page.evaluate(() => window.erdUiParts.model())).canvasObjects ?? []).filter(
    (o): o is CanvasLineObject => o.kind === 'line',
  );
/** 물건 사각형(페이지 CSS px). getElementRect는 캔버스 기준이라 캔버스 왼쪽 위를 더한다 */
const rectOf = (page: Page, id: string) =>
  page.evaluate((target) => {
    const r = window.erdUiParts.editor().getElementRect(target);
    const c = window.erdUiParts.host().querySelector('canvas')?.getBoundingClientRect();
    if (!r || !c) return null;
    return {
      left: c.left + r.x,
      top: c.top + r.y,
      right: c.left + r.x + r.width,
      bottom: c.top + r.y + r.height,
    };
  }, id);
const drag = async (page: Page, from: { x: number; y: number }, to: { x: number; y: number }) => {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
  await frames(page);
};

test('AC-CAN-024 선 도구로 customer 안 → 빈 곳 끌기 = 시작 붙음·끝 자유, 끝 손잡이를 note_1 위로 = 붙음, 안 보이는 text_1 자리로 = 자유', async ({
  harness: page,
}) => {
  await page.evaluate((o) => window.erdUiParts.mount(o), {
    fill: true,
    schema: 'c0',
    center: [400, 300],
    snap: false,
  } as MountOptions);
  await frames(page);
  const known = new Set((await lines(page)).map((l) => l.id));
  const customer = await rectOf(page, 'customer');
  if (!customer) throw new Error('customer is not drawn');

  // (1) L(선 도구) → customer 안에서 빈 곳까지 끈다. AC 글의 (600, 400)은 C0에서 테이블 item의 왼쪽 위 꼭짓점이라
  // 빈 곳이 아니다(그 점에 놓으면 끝이 item에 붙는다, 실측). 그래서 위쪽 빈 곳 (640, 320)을 쓴다
  const free = { x: 640, y: 320 };
  await page.evaluate(() => window.erdUiParts.focusHost());
  await page.keyboard.press('l');
  expect(await page.evaluate(() => window.erdUiParts.editor().getTool())).toBe('line');
  const before = await steps(page);
  const start = {
    x: (customer.left + customer.right) / 2,
    y: (customer.top + customer.bottom) / 2,
  };
  await drag(page, start, await world(page, free.x, free.y));
  const made = (await lines(page)).filter((l) => !known.has(l.id));
  expect(made).toHaveLength(1);
  const line = made[0] as CanvasLineObject;
  expect(line.from).toEqual({ ref: 'customer' });
  expect(line.to).toEqual(free);
  expect(await steps(page)).toBe(before + 1);

  // (2) 끝 손잡이(자유 끝)를 note_1 가운데로 끈다
  await drag(page, await world(page, free.x, free.y), await world(page, 220, 140));
  const attached = (await lines(page)).find((l) => l.id === line.id);
  expect(attached?.to).toEqual({ ref: 'note_1' });

  // (3) 끝 손잡이를 text_1(sales 탭 물건이라 "전체" 탭에서 안 보임) 자리로 끈다. 붙은 끝은 note_1 경계 위 점이고,
  // 선이 customer 위쪽에서 note_1 아래쪽으로 오른쪽 위를 향하므로 선 사각형의 오른쪽 위 꼭짓점이다
  const box = await rectOf(page, line.id);
  if (!box) throw new Error(`${line.id} is not drawn`);
  expect(await page.evaluate(() => window.erdUiParts.editor().getElementRect('text_1'))).toBeNull();
  await drag(page, { x: box.right, y: box.top }, await world(page, 160, 35));
  const freed = (await lines(page)).find((l) => l.id === line.id);
  expect(freed?.to).toEqual({ x: 160, y: 35 });
  expect(freed?.from).toEqual({ ref: 'customer' });
});
