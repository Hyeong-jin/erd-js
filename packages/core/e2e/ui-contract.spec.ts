// SPEC-UI-001 M1 — UI 부품 끄기·교체 계약의 브라우저 확인 (AC-UI-001 DOM·입력 조건, AC-UI-002, REQ-UI-001).
// AC-UI-001의 번들 조건(시험 앱 모듈 목록에 @erd-js/core/ui 모듈 0개)은 scripts/bundle-size.mjs의 ui-separation 검사가 본다.
// 에디터는 support/ui-harness.ts가 실제 WebGL2 엔진으로 만들고 createErd 옵션 ui(erdUi)로 부품을 붙인다.
import type { Page } from '@playwright/test';
import { expect, test } from './support/fixtures.js';

const frames = (page: Page, n = 3) =>
  page.evaluate(async (count) => {
    for (let k = 0; k < count; k++) await new Promise((r) => requestAnimationFrame(() => r(null)));
  }, n);

/** 편집할 수 있는 이름 가운데의 페이지 좌표. 이름을 그리지 않으면 시험 실패 */
async function namePoint(page: Page, id: string): Promise<{ x: number; y: number }> {
  const point = await page.evaluate((x) => window.erdUi.namePoint(x), id);
  if (!point) throw new Error(`no name rect for ${id}`);
  return point;
}

/** 에디터 루트 아래 요소 수와 문서 전체의 입력칸·툴팁·부품 요소 수 */
const domCounts = (page: Page) =>
  page.evaluate(() => ({
    rootElements: window.erdUi.root().querySelectorAll('*').length,
    inputs: document.querySelectorAll('input, textarea, [contenteditable="true"]').length,
    tooltips: document.querySelectorAll('[role="tooltip"]').length,
    parts: document.querySelectorAll('[data-erd-part], [data-erd-slot], [data-erd-layer]').length,
  }));

test('AC-UI-001: 여덟 부품을 모두 끄면 부품 요소가 없고, 이름을 두 번 눌러도·컬럼에 1초 올려도 입력칸·툴팁이 생기지 않는다', async ({
  harness: page,
}) => {
  // 대조: 기본 옵션이면 부품 요소가 모두 있다(검사가 비어 있는 DOM을 보는 것이 아님을 확인)
  // SPEC-CANVAS-001 DC14·design.md §12.1: 아홉째 부품 editTools가 minimap 다음에 온다
  await page.evaluate(() => window.erdUi.mount('default'));
  const parts = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('[data-erd-part]')].map((e) => e.dataset.erdPart),
  );
  expect(parts).toEqual([
    'toolbar',
    'importExportMenu',
    'inspector',
    'zoomButtons',
    'minimap',
    'editTools',
    'tooltip',
    'inlineEditor',
    'contextMenu',
  ]);

  await page.evaluate(() => window.erdUi.mount('none'));
  await frames(page);
  const before = await domCounts(page);
  expect(before.parts).toBe(0);
  expect(before.inputs).toBe(0);
  expect(before.tooltips).toBe(0);
  // 루트 안에는 캔버스 호스트와 캔버스뿐이다(툴바, 속성 패널, 미니맵, 확대 버튼, 메뉴 요소 없음)
  expect(
    await page.evaluate(() =>
      [...window.erdUi.root().querySelectorAll('*')].map((e) => e.tagName.toLowerCase()),
    ),
  ).toEqual(['div', 'canvas']);

  const name = await namePoint(page, 'member');
  await page.mouse.dblclick(name.x, name.y);
  await frames(page);
  expect(await domCounts(page)).toEqual(before);

  const column = await namePoint(page, 'member.email');
  await page.mouse.move(column.x, column.y);
  await page.waitForTimeout(1000);
  await frames(page);
  // 엔진은 마우스 올림을 알렸지만(아래) 툴팁 요소는 생기지 않는다
  expect(await page.evaluate(() => window.erdUi.hovered())).toContain('member.email');
  expect(await domCounts(page)).toEqual(before);
});

test('AC-UI-002: 툴바·속성 패널을 호스트 부품으로 바꾸면 호스트 툴바로 테이블을 추가하고, 호스트 속성 패널이 선택 알림으로 테이블 ID를 보인다', async ({
  harness: page,
}) => {
  await page.evaluate(() => window.erdUi.mount('replace'));
  await frames(page);

  // 내장 툴바·속성 패널 요소는 없고, 같은 자리에 호스트 부품이 있다. 나머지 내장 부품은 그대로다
  // SPEC-CANVAS-001 §13.4: 아래 편집 도구 막대도 role="toolbar"이지만 위 툴바가 아닌 다른 부품(editTools)이라 세지 않는다
  const dom = await page.evaluate(() => {
    const root = window.erdUi.root();
    return {
      builtinToolbar: root.querySelectorAll(
        '[data-erd-part="toolbar"], [role="toolbar"]:not([data-erd-part="editTools"])',
      ).length,
      builtinInspector: root.querySelectorAll('[data-erd-part="inspector"]').length,
      hostToolbarInSlot:
        root.querySelector('[data-erd-slot="toolbar"] [data-host-part="toolbar"]') !== null,
      hostInspectorInSlot:
        root.querySelector('[data-erd-slot="inspector"] [data-host-part="inspector"]') !== null,
      otherBuiltins: [...root.querySelectorAll<HTMLElement>('[data-erd-part]')].map(
        (e) => e.dataset.erdPart,
      ),
    };
  });
  expect(dom).toEqual({
    builtinToolbar: 0,
    builtinInspector: 0,
    hostToolbarInSlot: true,
    hostInspectorInSlot: true,
    otherBuiltins: [
      'importExportMenu',
      'zoomButtons',
      'minimap',
      'editTools',
      'tooltip',
      'inlineEditor',
      'contextMenu',
    ],
  });

  const tablesBefore = await page.evaluate(() => window.erdUi.tableIds());
  await page.click('[data-host-part="toolbar"] button');
  await frames(page);
  const tablesAfter = await page.evaluate(() => window.erdUi.tableIds());
  expect(tablesAfter).toEqual([...tablesBefore, 'host_t1']);

  // 캔버스에서 테이블 헤더를 포인터로 누르면 선택이 바뀌고, 호스트 속성 패널이 구독 함수로 받은 알림으로 ID를 보인다
  const header = await namePoint(page, 'orders');
  await page.mouse.click(header.x, header.y);
  await frames(page);
  expect(await page.evaluate(() => window.erdUi.editor().getSelection())).toEqual(['orders']);
  await expect(page.locator('[data-host-part="inspector"]')).toHaveText('orders');
});
