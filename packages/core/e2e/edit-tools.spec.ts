// SPEC-CANVAS-001 M4 — 아래 편집 도구 막대 브라우저 시험(AC-CAN-020, REQ-CAN-020, design.md §13).
// 단추 차례·툴팁·이름표·위 툴바 정리·새 그룹 비활성·끄기는 happy-dom 시험(test/ui/edit-tools.test.ts)이 맡고,
// 여기서는 실제 배치가 필요한 것만 본다: 두 크기의 한 줄·가운데·띠와 카드 비키기(4), 아래 여백과 맞춤(5), 쌓임(6),
// 캔버스 N 키와 손바닥 단추(7), 끄기·숨김 속성 뒤 여백(9), 읽기 전용(10).
// 에디터는 support/ui-m3-harness.ts(window.erdUiParts)가 실제 WebGL2 엔진과 내장 UI로 C0(test/support/canvas-fixture.ts)를 불러 만든다.
import type { Page } from '@playwright/test';
import { LABELS as L } from '../src/ui/labels.js';
import { expect, test } from './support/fixtures.js';

type MountOptions = Parameters<Window['erdUiParts']['mount']>[0];
type Box = {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
};

const mount = (page: Page, extra: Partial<MountOptions> = {}) =>
  page.evaluate((o) => window.erdUiParts.mount(o), {
    fill: true,
    schema: 'c0',
    center: [400, 300],
    snap: false,
    ...extra,
  } as MountOptions);
const frames = (page: Page, n = 3) =>
  page.evaluate(async (count) => {
    for (let k = 0; k < count; k++) await new Promise((r) => requestAnimationFrame(() => r(null)));
  }, n);
const bar = (page: Page) => page.locator('[data-erd-part="editTools"]');
const tool = (page: Page, name: string) =>
  bar(page).locator(`:scope > button[aria-label="${name}"]`);

/** 막대·탭 띠·보기 카드·캔버스 사각형과 단추마다 위 끝(페이지 CSS px). 그려지지 않은 요소는 null */
const layout = (page: Page) =>
  page.evaluate(() => {
    const box = (e: Element | null): Box | null => {
      if (!e || e.getClientRects().length === 0) return null;
      const r = e.getBoundingClientRect();
      return {
        left: r.left,
        top: r.top,
        right: r.right,
        bottom: r.bottom,
        width: r.width,
        height: r.height,
      };
    };
    const root = window.erdUiParts.root();
    const part = root.querySelector('[data-erd-part="editTools"]');
    return {
      bar: box(part),
      strip: box(root.querySelector('[data-erd-area-strip]')),
      card: box(root.querySelector('[data-erd-view-card]')),
      canvas: box(window.erdUiParts.host().querySelector('canvas')),
      buttonTops: part
        ? [...part.querySelectorAll(':scope > button')].map((b) => b.getBoundingClientRect().top)
        : [],
    };
  });
/** 모든 테이블의 화면 사각형 아래 끝(캔버스 기준 CSS px) */
const tableBottoms = (page: Page) =>
  page.evaluate(() => {
    const editor = window.erdUiParts.editor();
    return window.erdUiParts
      .model()
      .tables.map((t) => editor.getElementRect(t.id))
      .filter((r) => r !== null)
      .map((r) => r.y + r.height);
  });
const insets = (page: Page) => page.evaluate(() => window.erdUiParts.editor().getViewInsets());
const getTool = (page: Page) => page.evaluate(() => window.erdUiParts.editor().getTool());
const overlap = (a: Box, b: Box) =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

for (const [width, height] of [
  [1200, 800],
  [375, 667],
] as const) {
  test(`AC-CAN-020 (4)(5)(6) ${width}×${height}: 한 줄, 띠 위, 가운데, 카드와 겹치지 않음, 아래 여백과 맞춤, 막대·띠 z-index 같음`, async ({
    harness: page,
  }) => {
    await page.setViewportSize({ width, height });
    await mount(page);
    await frames(page, 4);
    const s = await layout(page);
    if (!s.bar || !s.strip || !s.canvas) throw new Error(`missing box ${JSON.stringify(s)}`);
    // (4) 단추 위 끝이 모두 같다(한 줄), 막대 아래 끝 ≤ 띠 위 끝
    expect(s.buttonTops.length).toBeGreaterThan(0);
    expect(new Set(s.buttonTops.map((t) => Math.round(t))).size).toBe(1);
    expect(s.bar.bottom).toBeLessThanOrEqual(s.strip.top);
    // 막대 가운데 = 캔버스 가운데(가로, 1 px 안)
    const barMid = (s.bar.left + s.bar.right) / 2;
    const canvasMid = (s.canvas.left + s.canvas.right) / 2;
    expect(Math.abs(barMid - canvasMid)).toBeLessThanOrEqual(1);
    // 막대와 보기 카드가 겹치지 않는다(좁으면 카드가 막대 위로 올라간다, DC16)
    if (s.card) expect(overlap(s.bar, s.card), JSON.stringify([s.bar, s.card])).toBe(false);

    // (5) 아래 여백 = 캔버스 아래 끝 − 막대 위 끝(올림). 두 크기 모두 K26(SPEC-CANVAS-001 run)이 보기 카드를 오른쪽 여백(1200)에
    // 넣거나 넣지 않아(375) 아래 여백은 막대 값 그대로다. 맞춤 뒤 모든 테이블이 막대 위 끝보다 위다
    const covered = Math.ceil(s.canvas.bottom - s.bar.top);
    const before = await insets(page);
    expect(before.bottom).toBe(covered);
    await page.evaluate(() => window.erdUiParts.editor().fitAll());
    await frames(page, 3);
    const barTop = s.bar.top - s.canvas.top;
    for (const b of await tableBottoms(page)) expect(b).toBeLessThanOrEqual(barTop);
    console.log(`[AC-CAN-020 ${width}x${height}] ${JSON.stringify({ covered, insets: before })}`);

    // (6) 막대 자리와 탭 띠의 계산된 z-index가 같다(--erd-ui-z 바탕 + 3)
    const z = await page.evaluate(() => {
      const root = window.erdUiParts.root();
      const read = (sel: string) =>
        getComputedStyle(root.querySelector(sel) as Element).getPropertyValue('z-index');
      return [read('[data-erd-slot="editTools"]'), read('[data-erd-area-strip]')];
    });
    expect(z[0]).toBe(z[1]);
    expect(z[0]).toBe('3');
  });
}

test('AC-CAN-020 (7) 캔버스에서 N을 누르면 "메모" 단추만 눌림, "손바닥" 단추를 누르면 getTool() = "hand"', async ({
  harness: page,
}) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await mount(page);
  await frames(page);
  await page.evaluate(() => window.erdUiParts.focusHost());
  await page.keyboard.press('n');
  await frames(page);
  expect(await getTool(page)).toBe('note');
  const pressed = await bar(page)
    .locator(':scope > button[aria-pressed]')
    .evaluateAll((bs) =>
      bs.map((b) => [b.getAttribute('aria-label'), b.getAttribute('aria-pressed')]),
    );
  for (const [name, value] of pressed)
    expect(value, name ?? '').toBe(name === L.toolNote ? 'true' : 'false');
  await tool(page, L.toolHand).click();
  expect(await getTool(page)).toBe('hand');
  await expect(tool(page, L.toolHand)).toHaveAttribute('aria-pressed', 'true');
});

// 기능 표면표 F-65(design.md §9): 막대의 아홉 조작, 눌림 상태, 툴팁, 375 px 한 줄. 하네스 불러오기와 포인터·키보드 입력만 쓴다
test('[F-65] 아래 편집 도구 막대 — 375 px 한 줄에 고르기·손바닥·테이블 추가·그룹 만들기·관계 잇기·메모·도형·글자·선, 툴팁 "이름 (글자)", 눌림 상태', async ({
  harness: page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await mount(page);
  await frames(page, 4);
  const s = await layout(page);
  expect(new Set(s.buttonTops.map((t) => Math.round(t))).size).toBe(1);
  const tools = await bar(page)
    .locator(':scope > button[data-erd-tool]')
    .evaluateAll((bs) => bs.map((b) => [b.getAttribute('data-erd-tool'), b.getAttribute('title')]));
  expect(tools.map(([t]) => t)).toEqual([
    'select',
    'hand',
    'table',
    'relationship',
    'note',
    'shape',
    'text',
    'line',
  ]);
  // 툴팁: 도구 키가 있는 단추는 "이름 (글자)"
  for (const [t, title] of tools) expect(title ?? '', t ?? '').toMatch(/^\S.* \(.+\)$/);
  await expect(bar(page).locator(`:scope > button[aria-label="${L.newGroup}"]`)).toHaveCount(1);
  // 눌림 상태: 처음은 고르기, "글자" 누르면 글자만, 캔버스 L 키면 선만
  const pressedOf = () =>
    bar(page)
      .locator(':scope > button[data-erd-tool]')
      .evaluateAll((bs) =>
        bs
          .filter((b) => b.getAttribute('aria-pressed') === 'true')
          .map((b) => b.getAttribute('data-erd-tool')),
      );
  expect(await pressedOf()).toEqual(['select']);
  await bar(page).locator(':scope > button[data-erd-tool="text"]').click();
  expect(await pressedOf()).toEqual(['text']);
  await page.evaluate(() => window.erdUiParts.focusHost());
  await page.keyboard.press('l');
  await frames(page);
  expect(await pressedOf()).toEqual(['line']);
});

test('AC-CAN-020 (9) editTools: false와 숨김 속성 data-erd-ui-hide="editTools" 모두 막대가 그려지지 않고 아래 여백은 탭 띠 높이다', async ({
  harness: page,
}) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  // editTools: false
  await mount(page, { ui: { editTools: false } });
  await frames(page, 4);
  expect((await layout(page)).bar).toBeNull();
  const off = await insets(page);
  // 숨김 속성
  await mount(page);
  await frames(page, 4);
  expect((await layout(page)).bar).not.toBeNull();
  await page.evaluate(() => window.erdUiParts.root().setAttribute('data-erd-ui-hide', 'editTools'));
  await frames(page, 4);
  expect((await layout(page)).bar).toBeNull();
  const hidden = await insets(page);
  console.log(`[AC-CAN-020 (9)] ${JSON.stringify({ off, hidden })}`);
  // 탭 띠(32)만 덮는다. 보기 카드를 아래 여백에 넣는 쪽(K26)이 아니면 32 그대로다
  for (const v of [off, hidden]) expect(v.bottom).toBe(32);
});

test('AC-CAN-020 (10) readOnly면 막대가 없고 V·H·T·N 뒤에도 getTool() = "select"', async ({
  harness: page,
}) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await mount(page, { readOnly: true });
  await frames(page);
  await expect(bar(page)).toHaveCount(0);
  await page.evaluate(() => window.erdUiParts.focusHost());
  for (const key of ['v', 'h', 't', 'n']) {
    await page.keyboard.press(key);
    expect(await getTool(page), key).toBe('select');
  }
});
