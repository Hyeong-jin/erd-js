// SPEC-DB-001 M4 — DDL 어댑터 등록과 가져오기·내보내기 메뉴 내려받기 (REQ-DB-019, design.md §7.1, acceptance.md AC-DB-019).
// 에디터는 support/ui-m3-harness.ts(window.erdUiParts)가 @erd-js/ddl 어댑터 다섯 개를 createErd 옵션 formats로 등록해 만든다.
// 메뉴는 부품으로만 조작하고, 하네스로는 초기 데이터 넣기(mount)와 결과 읽기(모델·직렬화)만 한다.
// DDL 메뉴는 기존 가져오기·내보내기 메뉴 표면을 그대로 쓰므로 새 F 행이 없다(design.md §6.5).
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { postgresqlDdl } from '../../ddl/src/index.js';
import { LABELS as L } from '../src/ui/labels.js';
import { expect, test } from './support/fixtures.js';
import { openImport, revealing } from './support/toolbar-overflow.js';

type MountOptions = Parameters<Window['erdUiParts']['mount']>[0];

const mount = (page: Page, options: MountOptions = {}) =>
  page.evaluate((o) => window.erdUiParts.mount(o), { schema: 'db' as const, ...options });
const frames = (page: Page, n = 3) =>
  page.evaluate(async (count) => {
    for (let k = 0; k < count; k++) await new Promise((r) => requestAnimationFrame(() => r(null)));
  }, n);
const part = (page: Page, name: string) => page.locator(`[data-erd-part="${name}"]`);
const tool = (page: Page, label: string) =>
  revealing(part(page, 'toolbar').locator(`[aria-label="${label}"]`));

test('AC-DB-019 DDL 어댑터 다섯 개가 메뉴에 나오고 postgresql.sql 내보내기는 diagram.postgresql.sql로 어댑터 serialize 결과를 내려받는다', async ({
  harness: page,
}) => {
  await mount(page, { ddl: true });
  await frames(page);
  await tool(page, L.filePanel).click();
  const menu = part(page, 'importExportMenu');
  await expect(menu).toBeVisible();
  const formats = await menu
    .locator('[data-format]')
    .evaluateAll((es) => es.map((e) => (e as HTMLElement).dataset.format));
  expect(formats).toEqual([
    'json',
    'erd',
    'mssql.sql',
    'mysql.sql',
    'oracle.sql',
    'postgresql.sql',
    'sqlite.sql',
  ]);
  for (const name of formats.slice(2)) {
    await expect(menu.locator(`[data-format="${name}"] [data-action="export"]`)).toBeVisible();
  }
  await openImport(menu, 'sqlite.sql');
  await expect(menu.locator('[data-erd-import] option')).toHaveText(formats as string[]);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    menu.locator('[data-format="postgresql.sql"] [data-action="export"]').click(),
  ]);
  expect(download.suggestedFilename()).toBe('diagram.postgresql.sql');
  expect(download.suggestedFilename().endsWith('.sql')).toBe(true);
  const text = readFileSync(await download.path(), 'utf8');
  // 내려받은 내용 = 에디터에 등록된 postgresql.sql 어댑터의 serialize = 같은 스키마로 Node에서 부른 어댑터 serialize
  expect(text).toBe(
    await page.evaluate(() => window.erdUiParts.editor().serialize('postgresql.sql')),
  );
  const schema = await page.evaluate(() => window.erdUiParts.model());
  expect(text).toBe(postgresqlDdl.serialize(schema));
  expect(text.startsWith('-- erd-js ddl: postgresql\n\nCREATE TABLE ')).toBe(true);
});

// SPEC-DB-001 M5 — AC-DB-022 Z: CREATE TABLE이 하나도 없는 텍스트를 메뉴로 가져오면 어댑터 read가 ErdError를 던지고(design.md §7.1),
// loadIntoStore가 { ok: false }로 돌려주므로 다이어그램이 빈 스키마로 바뀌지 않는다. 오류 이유는 메뉴의 오류 칸(텍스트 노드)에 보인다.
test('AC-DB-022 Z(CREATE TABLE 없음)를 postgresql.sql로 가져오면 serialize(erd)가 바이트 단위로 같고 테이블 셋이 그대로다', async ({
  harness: page,
}) => {
  // 테이블 셋(T1, T2, T3)과 관계 하나가 있는 하네스 스키마
  await mount(page, { ddl: true, schema: 'a11y' });
  await frames(page);
  const before = await page.evaluate(() => window.erdUiParts.editor().serialize('erd'));
  const tablesBefore = (await page.evaluate(() => window.erdUiParts.model())).tables.map(
    (t) => t.id,
  );
  expect(tablesBefore).toEqual(['T1', 'T2', 'T3']);
  await tool(page, L.filePanel).click();
  const menu = part(page, 'importExportMenu');
  await openImport(menu, 'postgresql.sql');
  await menu
    .locator('textarea')
    .fill('CREATE VIEW v_all AS SELECT 1;\nGRANT SELECT ON v_all TO reporting;\n');
  await menu.locator(`[aria-label="${L.importConfirm}"]`).click();
  await frames(page);
  const error = menu.locator('[data-erd-error]');
  await expect(error).toBeVisible();
  await expect(error).toContainText('no CREATE TABLE statement found');
  expect(await page.evaluate(() => window.erdUiParts.editor().serialize('erd'))).toBe(before);
  const tablesAfter = (await page.evaluate(() => window.erdUiParts.model())).tables.map(
    (t) => t.id,
  );
  expect(tablesAfter).toEqual(tablesBefore);
});
