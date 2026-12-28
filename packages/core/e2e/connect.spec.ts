import type { Page } from '@playwright/test';
import { expect, test } from './support/fixtures.js';
import type { PageRect } from './support/harness-types.js';

// AC-ENG-014 관계 만들기 드래그와 거부 이유 위치 (REQ-ENG-014, T-040·T-041).
// Given 테이블 A, B, C와 식별 관계 A → B가 있고(test/support/keyboard-schema.ts connectSchema), 에디터 컨테이너에 키보드 초점이 있는 데이터
// When (1) A의 PK 행 가장자리에서 C 테이블 컬럼으로 끌어 놓은 뒤 실행 취소하고, (2) 포인터를 캔버스 안 (x, y)에 둔 채 시스템 클립보드에
//      읽을 수 없는 텍스트를 넣고 Mod+V를 누르고, (3) C를 클릭, A를 Shift 클릭한 뒤 포인터를 캔버스 밖으로 옮겨 같은 붙여넣기를 하고,
//      (3′) Escape로 선택을 모두 푼 뒤(포인터는 캔버스 밖) 같은 붙여넣기를 하고, (4) 공개 API로 B → A 관계를 식별로 만드는 명령을 실행하면
// Then (1) A → C 관계와 C의 FK 컬럼이 생기고 실행 취소 한 번으로 둘 다 사라진다. (2) 이유 문구 요소의 가장 가까운 변이 (x, y)에서 16px 이내.
//      (3) 선택 순서가 가장 이른 C의 화면 사각형에서 16px 이내. (3′) 문구 사각형이 캔버스 중심점을 포함한다.
//      (4) 비어 있지 않은 이유를 담은 거부 결과, 캔버스에 문구 요소가 없다. (2)~(4) 모델과 실행 취소 기록이 바뀌지 않는다.
// 입력은 실제 포인터·키보드(page.mouse, page.keyboard)와 시스템 클립보드(navigator.clipboard)다. Mod = ControlOrMeta.

const ZOOM = 0.6;
const BAD_TEXT = '이건 erd가 아니다 }}} @@@';

/** 점에서 사각형까지 거리(안이면 0) */
const pointToRect = (p: { x: number; y: number }, r: PageRect): number =>
  Math.hypot(Math.max(r.left - p.x, 0, p.x - r.right), Math.max(r.top - p.y, 0, p.y - r.bottom));
/** 두 사각형 사이 거리(겹치면 0) */
const rectToRect = (a: PageRect, b: PageRect): number =>
  Math.hypot(
    Math.max(b.left - a.right, 0, a.left - b.right),
    Math.max(b.top - a.bottom, 0, a.top - b.bottom),
  );

const state = (page: Page) =>
  page.evaluate(() => ({
    json: window.erdMulti.modelJson('first'),
    canUndo: window.erdMulti.canUndo('first'),
    canRedo: window.erdMulti.canRedo('first'),
  }));

async function pasteBad(page: Page): Promise<PageRect> {
  await page.evaluate((text) => navigator.clipboard.writeText(text), BAD_TEXT);
  await page.keyboard.press('ControlOrMeta+V');
  await page.waitForFunction(() => window.erdMulti.rejectionRect('first') !== null);
  return page.evaluate(() => window.erdMulti.rejectionRect('first') as PageRect);
}

test('AC-ENG-014: 관계 만들기 드래그, 거부 이유 세 기준점, 공개 API 거부는 결과로만', async ({
  harness: page,
}) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.evaluate(async (zoom) => {
    const m = window.erdMulti;
    await m.mount({ fixture: 'connect' });
    m.setViewport('first', { x: -20, y: -20, zoom });
    await m.settle('first');
  }, ZOOM);
  const initial = await state(page);

  // (1) A의 오른쪽 연결 손잡이에서(2026-12-22: 테이블 옆 상자 하나) C의 헤더로 끌어 놓는다.
  // SPEC-REL-001 개정 A5(REQ-ENG-014 놓는 곳): 부모 키가 1컬럼이면 컬럼 행 놓기는 그 컬럼을 고른다. 예전에 놓던 C.name 행은
  // A.a_id와 타입이 달라 사전 검사가 거부하므로, 새 FK 컬럼(규칙)을 보는 이 단계는 헤더(규칙)에 놓는다. 판정은 그대로다
  const over = await page.evaluate(() => window.erdMulti.headerPoint('first', 'A'));
  await page.mouse.move(over.x, over.y);
  const from = await page.evaluate(() => {
    const h = window.erdMulti.connectHandles('first').find((x) => x.side === 1);
    if (!h) throw new Error('no handle');
    return { x: (h.rect.left + h.rect.right) / 2, y: (h.rect.top + h.rect.bottom) / 2 };
  });
  const to = await page.evaluate(() => window.erdMulti.headerPoint('first', 'C'));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 3 });
  await page.mouse.move(to.x, to.y, { steps: 3 });
  expect(await page.evaluate(() => window.erdMulti.inputMode('first'))).toBe('connecting');
  await page.mouse.up();
  expect(await page.evaluate(() => window.erdMulti.activeElementId())).toBe('ed-first');
  const created = await page.evaluate(() => {
    const schema = JSON.parse(window.erdMulti.modelJson('first')) as {
      relationships: { parentTableId: string; childTableId: string; identifying: boolean }[];
    };
    return {
      rel: schema.relationships.find((r) => r.parentTableId === 'A' && r.childTableId === 'C'),
      cColumns: window.erdMulti.columnIds('first', 'C'),
    };
  });
  console.log(`[AC-ENG-014 (1)] created=${JSON.stringify(created)}`);
  expect(created.rel).toMatchObject({ identifying: false });
  expect(created.cColumns).toHaveLength(3);
  await page.keyboard.press('ControlOrMeta+Z');
  const afterUndo = await state(page);
  expect(afterUndo.json).toBe(initial.json);
  expect(afterUndo.canUndo).toBe(false);

  const before = await state(page);

  // (2) 포인터를 캔버스 안 (x, y)에 두고 읽을 수 없는 텍스트를 붙여넣기
  const canvas = await page.evaluate(() => window.erdMulti.canvasClientRect('first'));
  const p = { x: canvas.left + 300, y: canvas.top + 120 };
  await page.mouse.move(p.x, p.y);
  const r2 = await pasteBad(page);
  const d2 = pointToRect(p, r2);
  const text = await page.evaluate(() => window.erdMulti.rejectionText('first'));
  console.log(
    `[AC-ENG-014 (2)] pointer=${JSON.stringify(p)} rect=${JSON.stringify(r2)} distance=${d2.toFixed(2)} text=${text}`,
  );
  expect(text?.length ?? 0).toBeGreaterThan(0);
  expect(d2).toBeLessThanOrEqual(16);

  // (3) C 클릭, A Shift 클릭 → [C, A]. 포인터를 캔버스 밖(아래)으로
  const c = await page.evaluate(() => window.erdMulti.headerPoint('first', 'C'));
  const a = await page.evaluate(() => window.erdMulti.headerPoint('first', 'A'));
  await page.mouse.click(c.x, c.y);
  await page.keyboard.down('Shift');
  await page.mouse.click(a.x, a.y);
  await page.keyboard.up('Shift');
  expect(await page.evaluate(() => window.erdMulti.getSelection('first'))).toEqual(['C', 'A']);
  await page.mouse.move(canvas.left + 100, canvas.bottom + 120);
  const r3 = await pasteBad(page);
  const cRect = await page.evaluate(() => window.erdMulti.tableClientRect('first', 'C'));
  const d3 = rectToRect(r3, cRect);
  console.log(
    `[AC-ENG-014 (3)] C=${JSON.stringify(cRect)} rect=${JSON.stringify(r3)} distance=${d3.toFixed(2)}`,
  );
  expect(d3).toBeLessThanOrEqual(16);

  // (3′) Escape로 선택 해제(포인터는 밖) → 가운데
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => window.erdMulti.getSelection('first'))).toEqual([]);
  const r3b = await pasteBad(page);
  const center = { x: (canvas.left + canvas.right) / 2, y: (canvas.top + canvas.bottom) / 2 };
  console.log(`[AC-ENG-014 (3')] center=${JSON.stringify(center)} rect=${JSON.stringify(r3b)}`);
  expect(pointToRect(center, r3b)).toBe(0);

  // 3초 뒤 저절로 닫힌다
  await page.waitForTimeout(3_200);
  expect(await page.evaluate(() => window.erdMulti.rejectionRect('first'))).toBeNull();

  // (4) 공개 API로 B → A 식별 관계(식별 고리) → 거부 결과, 캔버스 문구 없음
  const result = await page.evaluate(() =>
    window.erdMulti.execute('first', {
      type: 'addRelationship',
      relationship: {
        parentTableId: 'B',
        childTableId: 'A',
        identifying: true,
        parentCardinality: 'one',
        childCardinality: 'zeroOrMany',
      },
    }),
  );
  await page.evaluate(() => window.erdHarness.nextFrame());
  console.log(`[AC-ENG-014 (4)] result=${JSON.stringify(result)}`);
  expect(result.ok).toBe(false);
  expect(result.message.length).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.erdMulti.rejectionRect('first'))).toBeNull();

  // (2)~(4) 모델과 실행 취소 기록 그대로
  expect(await state(page)).toEqual(before);
});
