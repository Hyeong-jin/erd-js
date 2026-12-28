// SPEC-PLUGIN-002 M5 — 도메인 web 부분의 브라우저 확인 (AC-PLG2-020·021; REQ-PLG2-020·021, design.md §9).
// 에디터는 support/plugin-harness.ts의 mount가 실제 WebGL2 엔진과 내장 UI로 만들고(문서 D0: t1의 c1이 도메인 d1 amount에 연결),
// web 단계 런타임으로 도메인 플러그인(core+web 소스)을 코드 등록한다. 시험은 포인터·키로만 움직이고 직렬화·선택·알림 영역은 읽기만 한다.
// 화면은 .local/verify/SPEC-PLUGIN-002/에 남긴다(E10: 도메인 패널, 불일치 배지, 지우기 확인 대화상자)
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { expect, test } from './support/fixtures.js';

const SHOTS = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../../.local/verify/SPEC-PLUGIN-002',
);
const MANIFEST_FILE = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../plugin-domain/erd-plugin.json',
);
const ID = '@erd-js/plugin-domain';

const frames = (page: Page, n = 2) =>
  page.evaluate(async (count) => {
    for (let k = 0; k < count; k++) await new Promise((r) => requestAnimationFrame(() => r(null)));
  }, n);

interface Col {
  id: string;
  dataType: string;
  precision?: number;
  scale?: number;
  /** JSON 직렬화는 extra 키를 컬럼 객체에 펼쳐 쓴다 */
  plugins?: Record<string, { value?: { domainId?: string } }>;
}
interface Doc {
  tables: { columns: Col[] }[];
  meta?: { plugins?: Record<string, { value?: { domains?: { id: string; name: string }[] } }> };
}
/** 직렬화 읽기(JSON) */
const doc = (page: Page): Promise<Doc> =>
  page.evaluate(() => JSON.parse(window.erdPlugins.editor().serialize('json')) as Doc);
const column = async (page: Page, id: string) => {
  const c = (await doc(page)).tables.flatMap((t) => t.columns).find((x) => x.id === id);
  if (!c) throw new Error(`no column ${id}`);
  return {
    type: [c.dataType, c.precision ?? null, c.scale ?? null],
    link: c.plugins?.[ID]?.value?.domainId ?? null,
  };
};
const domains = async (page: Page) =>
  ((await doc(page)).meta?.plugins?.[ID]?.value?.domains ?? []).map((d) => d.name);

/** 실행 횟수: change 사건을 세는 감시를 단다(읽기 전용 구독) */
const watchChanges = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __erdChanges: number };
    w.__erdChanges = 0;
    window.erdPlugins.editor().on('change', () => {
      w.__erdChanges++;
    });
  });
const changes = (page: Page) =>
  page.evaluate(() => (window as unknown as { __erdChanges: number }).__erdChanges);

const panel = (page: Page) => page.locator(`[data-erd-plugin-panel="${ID}/domains"]`);
const section = (page: Page) => page.locator(`[data-erd-plugin-section="${ID}/domain"] select`);

/** 포인터를 빈 곳으로 뺐다가 그 점에 올린다(앞서 띄운 초점 툴팁을 닫고 새 hover로 다시 띄운다) */
async function hover(page: Page, pt: { x: number; y: number }): Promise<void> {
  await page.mouse.move(1, 790);
  await expect(page.locator('[data-erd-part="tooltip"]')).toBeHidden();
  await page.mouse.move(pt.x, pt.y);
  await expect(page.locator('[data-erd-part="tooltip"]')).toBeVisible();
}

/** 이름 칸을 눌러 그 요소를 고른다 */
async function pick(page: Page, id: string): Promise<void> {
  const pt = await page.evaluate((i) => window.erdPlugins.namePoint(i), id);
  if (!pt) throw new Error(`no name point ${id}`);
  await page.mouse.click(pt.x, pt.y);
  await frames(page);
}

test('AC-PLG2-020 만들기 → 섹션으로 적용 → 되돌리기 한 번 → 다시 적용 → 정밀도 12로 고치기', async ({
  harness: page,
}) => {
  await page.evaluate(() => window.erdPlugins.mount({ plugin: 'domain' }));
  await frames(page, 3);
  expect(await page.evaluate(() => window.erdPlugins.failures())).toEqual([]);
  await watchChanges(page);
  await expect(panel(page)).toBeVisible();
  await expect(panel(page).locator('.erd-p-domain-row')).toHaveText([
    /amount · amount · DECIMAL\(10,2\) · 컬럼 1개/,
  ]);

  // 만들기: DECIMAL(10,2) price
  await panel(page).getByLabel('이름', { exact: true }).fill('price');
  await panel(page).getByLabel('물리명', { exact: true }).fill('price');
  await panel(page).getByLabel('논리 타입', { exact: true }).selectOption('DECIMAL');
  await panel(page).getByLabel('정밀도', { exact: true }).fill('10');
  await panel(page).getByLabel('소수 자릿수', { exact: true }).fill('2');
  await panel(page).getByRole('button', { name: '만들기', exact: true }).click();
  await frames(page);
  expect(await changes(page)).toBe(1);
  expect(await domains(page)).toEqual(['amount', 'price']);
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, 'm5-domain-panel.png') });

  // c2(INTEGER, 연결 없음)에 섹션으로 price 적용: execute 1회
  await pick(page, 'c2');
  await expect(section(page)).toBeVisible();
  const priceId = await section(page).locator('option', { hasText: 'price' }).getAttribute('value');
  await section(page).selectOption({ label: 'price' });
  await frames(page);
  expect(await changes(page)).toBe(2);
  expect(await column(page, 'c2')).toEqual({ type: ['DECIMAL', 10, 2], link: priceId });

  // 되돌리기 한 번(Mod+Z, 캔버스 초점): 연결과 타입이 함께 돌아간다
  await pick(page, 'c2');
  await page.keyboard.press('ControlOrMeta+z');
  await frames(page);
  expect(await column(page, 'c2')).toEqual({ type: ['INTEGER', null, null], link: null });

  // 다시 적용
  await section(page).selectOption({ label: 'price' });
  await frames(page);
  expect(await column(page, 'c2')).toEqual({ type: ['DECIMAL', 10, 2], link: priceId });

  // 고치기: price 정밀도 12 → 연결 컬럼 c2 정밀도 12(execute 1회)
  const before = await changes(page);
  await panel(page).getByRole('button', { name: '고치기 price' }).click();
  await panel(page).getByLabel('정밀도', { exact: true }).fill('12');
  await panel(page).getByRole('button', { name: '저장', exact: true }).click();
  await frames(page);
  expect((await changes(page)) - before).toBe(1);
  expect(await column(page, 'c2')).toEqual({ type: ['DECIMAL', 12, 2], link: priceId });
  // c1은 다른 도메인(amount) 그대로
  expect(await column(page, 'c1')).toEqual({ type: ['DECIMAL', 10, 2], link: 'd1' });
});

test('AC-PLG2-021 (1) 불일치 배지는 그 컬럼에만, (4) 적용 토스트 1회', async ({
  harness: page,
}) => {
  await page.evaluate(() => window.erdPlugins.mount({ plugin: 'domain' }));
  await frames(page, 3);
  // c1 타입을 속성 패널 타입 칸으로 INTEGER로 바꾼다
  await pick(page, 'c1');
  const type = page.locator('[data-erd-part="inspector"] [data-field="dataType"]');
  await type.fill('INTEGER');
  await type.press('Enter');
  await frames(page);
  expect((await column(page, 'c1')).type[0]).toBe('INTEGER');
  // 300 ms 뒤 c1에만 배지: c1 위에 머물면 툴팁에 장식 글, c2에는 없다
  await page.waitForTimeout(400);
  await frames(page, 3);
  const c1 = await page.evaluate(() => window.erdPlugins.namePoint('c1'));
  const c2 = await page.evaluate(() => window.erdPlugins.namePoint('c2'));
  if (!c1 || !c2) throw new Error('no name point');
  const tip = page.locator('[data-erd-part="tooltip"]');
  await hover(page, c1);
  await expect(tip).toContainText('도메인 amount과 타입이 다름');
  await page.screenshot({
    path: join(SHOTS, 'm5-mismatch-badge.png'),
    clip: { x: Math.max(0, c1.x - 160), y: Math.max(0, c1.y - 60), width: 520, height: 200 },
  });
  await hover(page, c2);
  await expect(tip).toContainText('INTEGER');
  await expect(tip).not.toContainText('도메인 amount과 타입이 다름');

  // (4) c1에 섹션으로 amount를 다시 고르면 알림 영역에 적용 글 1회
  await pick(page, 'c1');
  await page.evaluate(() => {
    const announcer = document.querySelector('[data-erd-announcer]') as HTMLElement;
    const w = window as unknown as { __erdSaid: string[] };
    w.__erdSaid = [];
    new MutationObserver(() => {
      if (announcer.textContent) w.__erdSaid.push(announcer.textContent);
    }).observe(announcer, { childList: true, characterData: true, subtree: true });
  });
  await section(page).selectOption('d1');
  await frames(page, 4);
  expect(
    await page.evaluate(() => (window as unknown as { __erdSaid: string[] }).__erdSaid),
  ).toEqual(['도메인 amount을 컬럼 1개에 적용']);
  expect((await column(page, 'c1')).type).toEqual(['DECIMAL', 10, 2]);
  // 배지가 사라진다
  await page.waitForTimeout(400);
  await hover(page, c1);
  await expect(tip).toContainText('DECIMAL');
  await expect(tip).not.toContainText('도메인 amount과 타입이 다름');
});

test('AC-PLG2-021 (2) 지우기 확인: 취소면 남고, 지우기면 도메인만 지워지고 연결 ID는 남는다', async ({
  harness: page,
}) => {
  await page.evaluate(() => window.erdPlugins.mount({ plugin: 'domain' }));
  await frames(page, 3);
  await watchChanges(page);
  const dialog = page.locator('[data-erd-dialog-layer] [role="dialog"]');
  await panel(page).getByRole('button', { name: '지우기 amount' }).click();
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute('aria-modal', 'true');
  await expect(dialog).toContainText('도메인 amount을 지우면 컬럼 1개의 연결이 끊깁니다');
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, 'm5-delete-confirm.png') });
  await dialog.getByRole('button', { name: '취소', exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(await changes(page)).toBe(0);
  expect(await domains(page)).toEqual(['amount']);

  await panel(page).getByRole('button', { name: '지우기 amount' }).click();
  await dialog.getByRole('button', { name: '지우기', exact: true }).click();
  await frames(page);
  expect(await changes(page)).toBe(1);
  expect(await domains(page)).toEqual([]);
  expect((await column(page, 'c1')).link).toBe('d1');
  await expect(panel(page).locator('.erd-p-domain-empty')).toHaveText('도메인이 없습니다');
});

test('AC-PLG2-021 (3) 툴바 플러그인 → 도메인 편집은 도메인 패널 첫 컨트롤에 초점', async ({
  harness: page,
}) => {
  await page.evaluate(() => window.erdPlugins.mount({ plugin: 'domain' }));
  await frames(page, 3);
  const toolbar = page.locator('[data-erd-part="toolbar"]');
  await toolbar.locator('[data-erd-plugin-commands]').click();
  await toolbar.getByRole('menuitem', { name: '도메인 편집' }).click();
  await frames(page);
  const first = panel(page).locator('button, input, select').first();
  await expect(first).toBeFocused();
});

test('AC-PLG2-021 선언 파일: 시험 페이지의 등록 내용 = erd-plugin.json, 화면 자리 여섯과 parts.web', async ({
  harness: page,
}) => {
  const file = JSON.parse(readFileSync(MANIFEST_FILE, 'utf8')) as {
    parts: Record<string, string>;
    contributes: { slot: string }[];
  };
  expect(file.parts).toEqual({ core: 'core.mjs', web: 'web.mjs' });
  expect(file.contributes.map((c) => c.slot)).toEqual(
    expect.arrayContaining(['inspector', 'panel', 'dialog', 'command', 'decoration', 'theme']),
  );
  await page.evaluate(() => window.erdPlugins.mount({ plugin: 'domain' }));
  const loaded = await page.evaluate(() => window.erdPlugins.failures().map((f) => f.reason.code));
  expect(loaded).toEqual([]);
  expect(await page.evaluate(() => window.erdPlugins.domainManifest())).toEqual(file);
});
