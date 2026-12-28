// SPEC-DB-001 M3 — 대상 DB·논리 타입·DB별 재정의 UI 부품 (REQ-DB-017, design.md §6.4·§6.5 F-31~F-33, acceptance.md AC-DB-017).
// 기본 부품을 붙인 에디터(support/ui-m3-harness.ts, window.erdUiParts)에서 마우스·키보드만으로 조작한다. 하네스로는 초기 데이터 넣기(mount)와
// 결과 읽기(모델·직렬화·변경 알림·이름 좌표)만 한다. scripts/check-e2e-features.mjs가 [F-xx] 시험의 엔진 공개 API 직접 호출 0곳을 본다.
// 공개 API 감시(UI가 부른 모델 변경 함수가 execute뿐이고 명령 이름이 U-40~U-42와 같음)는 ui-action-map.spec.ts의 대응표 행이 맡는다.
import type { Page } from '@playwright/test';
import { LABELS as L } from '../src/ui/labels.js';
import { expect, test } from './support/fixtures.js';
import { revealing } from './support/toolbar-overflow.js';

type MountOptions = Parameters<Window['erdUiParts']['mount']>[0];

const mount = (page: Page, options: MountOptions = {}) =>
  page.evaluate((o) => window.erdUiParts.mount(o), { schema: 'db' as const, ...options });
const frames = (page: Page, n = 3) =>
  page.evaluate(async (count) => {
    for (let k = 0; k < count; k++) await new Promise((r) => requestAnimationFrame(() => r(null)));
  }, n);
const part = (page: Page, name: string) => page.locator(`[data-erd-part="${name}"]`);
const target = (page: Page) =>
  revealing(part(page, 'toolbar').locator(`select[aria-label="${L.targetDb}"]`));
const field = (page: Page, name: string) =>
  part(page, 'inspector').locator(`[data-field="${name}"]`);
const erd = (page: Page) => page.evaluate(() => window.erdUiParts.editor().serialize('erd'));
const model = (page: Page) => page.evaluate(() => window.erdUiParts.model());
const changes = (page: Page) => page.evaluate(() => window.erdUiParts.changes());
const memo = async (page: Page) =>
  (await model(page)).tables
    .find((t) => t.id === 'orders')
    ?.columns.find((c) => c.id === 'orders.memo');

async function clickName(page: Page, id: string): Promise<void> {
  const p = await page.evaluate((x) => window.erdUiParts.namePoint(x), id);
  if (!p) throw new Error(`no name rect ${id}`);
  await page.mouse.click(p.x, p.y);
  await frames(page);
}
/** DB별 재정의 묶음을 펼친다(닫혀 있으면 요약 줄을 누른다) */
async function openOverrides(page: Page): Promise<void> {
  const box = part(page, 'inspector').locator('details[data-erd-physical-types]');
  if ((await box.getAttribute('open')) === null) await box.locator('summary').click();
}

test('AC-DB-017 (1)~(5) [F-31][F-32][F-33] 대상 선택기·논리 타입 선택기·재정의 입력칸을 마우스·키보드로 조작하면 모델과 직렬화가 바뀐다', async ({
  harness: page,
}) => {
  await mount(page);
  await frames(page);
  // (1) 툴바 대상 선택기에서 PostgreSQL
  await target(page).selectOption('postgresql');
  await frames(page);
  expect((await erd(page)).split('\n')[1]).toBe('@target postgresql');
  await expect(target(page)).toHaveValue('postgresql');
  // (2) memo를 캔버스에서 눌러 고르고 논리 타입 선택기에서 NVARCHAR
  await clickName(page, 'orders.memo');
  await field(page, 'logicalType').selectOption('NVARCHAR');
  await frames(page);
  expect(await memo(page)).toMatchObject({ dataType: 'NVARCHAR', length: 100 });
  // (3) oracle 재정의 입력칸에 CLOB 입력 후 Enter
  await openOverrides(page);
  const oracle = field(page, 'physicalTypes.oracle');
  await oracle.click();
  await page.keyboard.type('CLOB');
  await page.keyboard.press('Enter');
  await frames(page);
  expect(await erd(page)).toContain('@dbtype orders.memo oracle CLOB');
  // (4) 같은 칸을 비우고 Enter
  await oracle.fill('');
  await oracle.press('Enter');
  await frames(page);
  expect(await erd(page)).not.toContain('@dbtype');
  expect(await memo(page)).not.toHaveProperty('physicalTypes');
  // 네 조작이 각각 명령 하나(변경 알림 원인 command 넷)
  expect(await changes(page)).toEqual(['command', 'command', 'command', 'command']);
  // (5) 원문 타입 컬럼을 고르고 논리 타입 선택기를 연다: 맨 위 "사용자 정의: TINYINT(4)"가 선택되어 있고 17개가 나열된다
  await clickName(page, 'orders.flag');
  const select = field(page, 'logicalType');
  await select.focus();
  await page.keyboard.press('Escape');
  const options = await select.locator('option').allTextContents();
  expect(options[0]).toBe(`${L.customType}: TINYINT(4)`);
  expect(options).toHaveLength(18);
  expect(await select.evaluate((e) => (e as HTMLSelectElement).selectedIndex)).toBe(0);
  expect(await changes(page)).toHaveLength(4);
});

test('AC-DB-017 (6) [F-31][F-32][F-33] 읽기 전용 에디터에서는 세 부품이 비활성이고 직렬화가 바뀌지 않는다', async ({
  harness: page,
}) => {
  await mount(page, { readOnly: true });
  await frames(page);
  const before = await erd(page);
  await expect(target(page)).toBeDisabled();
  await clickName(page, 'orders.memo');
  await expect(field(page, 'logicalType')).toBeDisabled();
  await openOverrides(page);
  const oracle = field(page, 'physicalTypes.oracle');
  await expect(oracle).not.toBeEditable();
  await oracle.click();
  await page.keyboard.type('CLOB');
  await page.keyboard.press('Enter');
  await frames(page);
  expect(await erd(page)).toBe(before);
  expect(await changes(page)).toEqual([]);
});

test('AC-DB-017 (7) [F-31] 모르는 대상(mariadb) 문서: "알 수 없음: mariadb"가 선택된 채 보이고 선택기를 열고 닫기만 해서는 직렬화가 그대로다', async ({
  harness: page,
}) => {
  await mount(page, { schema: 'dbUnknown' });
  await frames(page);
  const before = await erd(page);
  const select = target(page);
  const first = await select.locator('option').first().textContent();
  expect(first).toBe(`${L.targetUnknown}: mariadb`);
  expect(await select.evaluate((e) => (e as HTMLSelectElement).selectedIndex)).toBe(0);
  await select.click();
  await page.keyboard.press('Escape');
  await frames(page);
  expect(await erd(page)).toBe(before);
  expect(await changes(page)).toEqual([]);
  // 다른 항목을 명시적으로 고르면 그때 바뀐다
  await select.selectOption('oracle');
  await frames(page);
  expect((await erd(page)).split('\n')[1]).toBe('@target oracle');
});
