import type { Page } from '@playwright/test';
import { expect, test } from './support/fixtures.js';

// AC-ENG-016 읽기 전용 (REQ-ENG-016, T-046).
// Given 읽기 전용으로 만든 에디터(호스트 옵션 readOnly: true, test/support/keyboard-schema.ts 데이터)
// When 드래그, 삭제 키, 붙여넣기, 컬럼 순서 드래그, 관계 만들기 드래그를 시도하고, Tab으로 초점을 옮기고 복사를 하면
// Then 모델과 실행 취소 기록이 바뀌지 않고 변경 이벤트가 0개다. 선택, 키보드 초점 이동, 복사는 동작한다.
// 입력은 실제 포인터·키보드(page.mouse, page.keyboard)와 시스템 클립보드다.

const ZOOM = 0.8;

async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
}

test('AC-ENG-016: 읽기 전용 — 모델 변경 0, 선택·초점 이동·복사는 동작', async ({
  harness: page,
}) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.evaluate(async (zoom) => {
    const h = window.erdMulti;
    await h.mount({ fixture: 'keyboard', readOnly: true });
    h.setViewport('first', { x: -10, y: -10, zoom });
    await h.settle('first');
  }, ZOOM);
  const before = await page.evaluate(() => ({
    json: window.erdMulti.modelJson('first'),
    canUndo: window.erdMulti.canUndo('first'),
    canRedo: window.erdMulti.canRedo('first'),
  }));
  const tried: string[] = [];

  // 테이블 드래그(T1 헤더) → 위치 그대로, 선택은 된다
  const header = await page.evaluate(() => window.erdMulti.headerPoint('first', 'T1'));
  await drag(page, header, { x: header.x + 80, y: header.y + 40 });
  expect(await page.evaluate(() => window.erdMulti.getSelection('first'))).toEqual(['T1']);
  tried.push('table drag');

  // 삭제 키
  await page.keyboard.press('Delete');
  await page.keyboard.press('Backspace');
  tried.push('Delete/Backspace');

  // 컬럼 순서 드래그(c1 손잡이 → c3 행), 관계 만들기 드래그(T1 c1 가장자리 → T2 컬럼)
  const handle = await page.evaluate(() => window.erdMulti.rowPoint('first', 'T1', 0, 12));
  const row3 = await page.evaluate(() => window.erdMulti.rowPoint('first', 'T1', 2, 12));
  await drag(page, handle, row3);
  tried.push('column reorder drag');
  const edge = await page.evaluate(() => window.erdMulti.rowPoint('first', 'T1', 0, 4));
  const t2col = await page.evaluate(() => window.erdMulti.rowPoint('first', 'T2', 1, 60));
  await drag(page, edge, t2col);
  tried.push('relationship drag');

  // 실행 취소 키도 모델을 바꾸지 않는다
  await page.keyboard.press('ControlOrMeta+Z');

  // Tab으로 초점 이동(선택도 따라간다)
  await page.evaluate(() => window.erdMulti.focusContainer('first'));
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => window.erdMulti.getFocus('first'))).toEqual({
    kind: 'table',
    id: 'T1',
    level: 'table',
    tableId: null,
  });
  expect(await page.evaluate(() => window.erdMulti.getSelection('first'))).toEqual(['T1']);
  tried.push('Tab focus');

  // 복사는 동작한다
  await page.evaluate(() => navigator.clipboard.writeText('(empty)'));
  await page.keyboard.press('ControlOrMeta+C');
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied.startsWith('erd 1')).toBe(true);
  tried.push('copy');

  // 붙여넣기(방금 복사한 유효한 조각)도 모델을 바꾸지 않는다
  await page.keyboard.press('ControlOrMeta+V');
  await page.evaluate(() => window.erdHarness.nextFrame());
  tried.push('paste');

  const after = await page.evaluate(() => ({
    json: window.erdMulti.modelJson('first'),
    canUndo: window.erdMulti.canUndo('first'),
    canRedo: window.erdMulti.canRedo('first'),
    changes: window.erdMulti.changeCount('first'),
    rejection: window.erdMulti.rejectionRect('first'),
    t1: window.erdMulti.modelPosition('first', 'T1'),
    columns: window.erdMulti.columnIds('first', 'T1'),
  }));
  console.log(
    `[AC-ENG-016] tried=${tried.join(', ')} changes=${after.changes} canUndo=${after.canUndo} t1=${JSON.stringify(after.t1)} columns=${after.columns.join(',')}`,
  );
  expect(after.json).toBe(before.json);
  expect(after.canUndo).toBe(before.canUndo);
  expect(after.canRedo).toBe(before.canRedo);
  expect(after.changes).toBe(0);
  expect(after.rejection).toBeNull();
});
