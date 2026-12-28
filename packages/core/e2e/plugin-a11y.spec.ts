// SPEC-PLUGIN-002 M7 — 플러그인 화면의 접근성 브라우저 시험 (AC-PLG2-023; REQ-PLG2-023, design.md §10).
// 에디터는 support/plugin-harness.ts의 mount가 실제 WebGL2 엔진과 내장 UI로 만들고, web 단계 런타임으로 도메인 플러그인
// (@erd-js/plugin-domain: 패널·컬럼 섹션·대화상자·토스트·명령·장식·점검)을 붙인다(문서 D0: t1의 c1이 도메인 d1 amount에 연결).
// 흐름은 키보드만 쓴다. 하네스로는 마운트, 테마 정하기(시작 상태), 결과 읽기(직렬화·선택·DOM 초점)만 한다.
// 각 단계 뒤 axe-core(WCAG 2.1 A·AA, ui-a11y.spec.ts와 같은 태그)를 밝은·어두운 테마에서 돌려 위반 0을 본다.
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from './support/fixtures.js';

const ID = '@erd-js/plugin-domain';
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

const frames = (page: Page, n = 2) =>
  page.evaluate(async (count) => {
    for (let k = 0; k < count; k++) await new Promise((r) => requestAnimationFrame(() => r(null)));
  }, n);

/** 지금 초점: 접근 이름(aria-label → label 글 → 글자), 자리, 플러그인 패널·섹션, 대화상자 안인지 */
interface Here {
  name: string;
  tag: string;
  slot: string | null;
  panel: string | null;
  section: string | null;
  dialog: boolean;
  canvas: boolean;
  /** 내장 속성 패널 입력칸의 data-field */
  field: string | null;
}
const here = (page: Page): Promise<Here> =>
  page.evaluate(() => {
    const a = document.activeElement as HTMLElement | null;
    const labelled = a?.closest('label')?.querySelector('span')?.textContent ?? null;
    const name = a?.getAttribute('aria-label') ?? labelled ?? a?.textContent?.trim() ?? '';
    return {
      name,
      tag: a?.tagName.toLowerCase() ?? 'none',
      slot: a?.closest('[data-erd-slot]')?.getAttribute('data-erd-slot') ?? null,
      panel: a?.closest('[data-erd-plugin-panel]')?.getAttribute('data-erd-plugin-panel') ?? null,
      section:
        a?.closest('[data-erd-plugin-section]')?.getAttribute('data-erd-plugin-section') ?? null,
      dialog: (a?.closest('[role="dialog"]') ?? null) !== null,
      canvas: window.erdPlugins.host().contains(a),
      field: a?.dataset.field ?? null,
    };
  });

/** 키 하나를 누르고 두 프레임 기다린 뒤 초점을 읽는다 */
async function press(page: Page, key: string): Promise<Here> {
  await page.keyboard.press(key);
  await frames(page);
  return here(page);
}

/** Tab(또는 Shift+Tab)을 눌러 접근 이름이 name인 컨트롤에 닿는다(포인터 없이) */
async function tabTo(page: Page, name: string, max = 60, key = 'Tab'): Promise<Here> {
  let h = await here(page);
  for (let i = 0; i < max && h.name !== name; i++) h = await press(page, key);
  expect(h.name, `Tab으로 "${name}"에 닿는다`).toBe(name);
  return h;
}

const selection = (page: Page) => page.evaluate(() => window.erdPlugins.editor().getSelection());

interface Col {
  id: string;
  dataType: string;
  plugins?: Record<string, { value?: { domainId?: string } }>;
}
interface Doc {
  tables: { columns: Col[] }[];
  meta?: { plugins?: Record<string, { value?: { domains?: { id: string; name: string }[] } }> };
}
const doc = (page: Page): Promise<Doc> =>
  page.evaluate(() => JSON.parse(window.erdPlugins.editor().serialize('json')) as Doc);
const column = async (page: Page, id: string) => {
  const c = (await doc(page)).tables.flatMap((t) => t.columns).find((x) => x.id === id);
  return { type: c?.dataType ?? null, link: c?.plugins?.[ID]?.value?.domainId ?? null };
};
const domains = async (page: Page) =>
  ((await doc(page)).meta?.plugins?.[ID]?.value?.domains ?? []).map((d) => d.name);

/** axe 검사. 예외 규칙은 없다(ui-a11y.spec.ts와 같다) */
async function axe(page: Page, step: string): Promise<void> {
  await frames(page);
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  console.log(
    `[AC-PLG2-023 axe] ${step}: violations=${results.violations.length} ` +
      `passes=${results.passes.length} incomplete=${results.incomplete.length} ` +
      `rules=[${results.violations
        .map((v) => `${v.id}×${v.nodes.length}:${v.nodes.map((n) => n.target.join(' ')).join('|')}`)
        .join(', ')}] incompleteRules=[${results.incomplete
        .map((v) => `${v.id}×${v.nodes.length}`)
        .join(', ')}]`,
  );
  expect(
    results.violations.map((v) => ({ id: v.id, targets: v.nodes.map((n) => n.target.join(' ')) })),
    `${step}: axe 위반 0`,
  ).toEqual([]);
}

for (const theme of ['light', 'dark'] as const) {
  test(`AC-PLG2-023 키보드만 흐름과 axe(${theme}): F6 → 도메인 패널 만들기 → 방향키 컬럼 → 섹션 → 툴바 "플러그인" → 지우기 대화상자 → 점검 결과 Enter`, async ({
    harness: page,
  }) => {
    await page.evaluate(() => window.erdPlugins.mount({ plugin: 'domain' }));
    await frames(page, 3);
    // 시작 상태: 테마(ui-a11y.spec.ts 장면처럼 시작 전에 정한다)
    await page.evaluate((t) => window.erdPlugins.editor().setTheme(t), theme);
    await frames(page, 3);
    expect(await page.evaluate(() => window.erdPlugins.editor().getTheme())).toBe(theme);
    expect(await page.evaluate(() => window.erdPlugins.failures())).toEqual([]);
    const step = (name: string) => `${theme} ${name}`;
    await axe(page, step('0 처음 화면(패널 모음·점검 패널)'));

    // 1. 툴바 → F6 캔버스 → F6 인스펙터 구역: 비었을 때 숨김이라 패널 모음의 첫 컨트롤
    let h = await press(page, 'Tab');
    expect(h.slot).toBe('toolbar');
    h = await press(page, 'F6');
    expect(h.canvas).toBe(true);
    h = await press(page, 'F6');
    expect(h.slot).toBe('inspector');
    expect(h.panel).not.toBeNull();
    expect(await selection(page)).toEqual([]);
    await axe(page, step('1 F6 인스펙터 구역(패널 모음)'));

    // 2. 도메인 패널에서 만들기: 이름·물리명 입력, 논리 타입은 글자 입력(typeahead), 만들기 Enter
    await tabTo(page, '이름');
    expect((await here(page)).panel).toBe(`${ID}/domains`);
    await page.keyboard.type('price');
    await press(page, 'Tab');
    expect((await here(page)).name).toBe('물리명');
    await page.keyboard.type('price');
    h = await press(page, 'Tab');
    expect([h.name, h.tag]).toEqual(['논리 타입', 'select']);
    await page.keyboard.type('INTEGER');
    await frames(page);
    expect(await page.evaluate(() => (document.activeElement as HTMLSelectElement).value)).toBe(
      'INTEGER',
    );
    await tabTo(page, '만들기');
    await press(page, 'Enter');
    expect(await domains(page)).toEqual(['amount', 'price']);
    await axe(page, step('2 도메인 패널 만들기 뒤'));

    // 3. Esc로 캔버스 → Tab 테이블 → Enter 첫 컬럼 → 방향키 아래 → c2
    h = await press(page, 'Escape');
    expect(h.canvas).toBe(true);
    await press(page, 'Tab');
    expect(await selection(page)).toEqual(['t1']);
    await press(page, 'Enter');
    expect(await selection(page)).toEqual(['c1']);
    await press(page, 'ArrowDown');
    expect(await selection(page)).toEqual(['c2']);
    await axe(page, step('3 방향키로 컬럼 c2'));

    // 4. F6으로 속성 패널 → Tab으로 컬럼 섹션 "도메인" 고르기 칸 → 글자 입력으로 price 고르기 → 토스트
    h = await press(page, 'F6');
    expect(h.slot).toBe('inspector');
    h = await tabTo(page, '도메인');
    expect([h.section, h.tag]).toEqual([`${ID}/domain`, 'select']);
    await page.keyboard.type('price');
    await frames(page, 3);
    const c2 = await column(page, 'c2');
    expect(c2.type).toBe('INTEGER');
    expect(c2.link).not.toBeNull();
    expect(c2.link).not.toBe('d1');
    const toast = page.locator('[data-erd-toast]');
    await expect(toast).toBeVisible();
    await expect(toast).toHaveText('도메인 price을 컬럼 1개에 적용');
    expect(await selection(page)).toEqual(['c2']);
    await axe(page, step('4 섹션으로 도메인 적용(토스트 보임)'));

    // 5. 툴바 "플러그인" 목록: Shift+F6 두 번(캔버스 → 툴바), 방향키로 플러그인 단추, Enter로 펼침
    h = await press(page, 'Shift+F6');
    expect(h.canvas).toBe(true);
    h = await press(page, 'Shift+F6');
    expect(h.slot).toBe('toolbar');
    const plugins = page.locator('[data-erd-part="toolbar"] [data-erd-plugin-commands]');
    for (let i = 0; i < 40; i++) {
      if (await plugins.evaluate((b) => b === document.activeElement)) break;
      await press(page, 'ArrowRight');
    }
    await expect(plugins).toBeFocused();
    await expect(plugins).toHaveAttribute('aria-expanded', 'false');
    await press(page, 'Enter');
    await expect(plugins).toHaveAttribute('aria-expanded', 'true');
    const item = page.getByRole('menuitem', { name: '도메인 편집' });
    await expect(item).toBeVisible();
    await axe(page, step('5 툴바 플러그인 목록 펼침'));
    await press(page, 'Escape');
    await expect(plugins).toHaveAttribute('aria-expanded', 'false');
    await expect(plugins).toBeFocused();

    // 6. 다시 펼쳐 "도메인 편집" Enter → 도메인 패널 첫 컨트롤 → "지우기 amount" Enter → 대화상자
    await press(page, 'Enter');
    await expect(item).toBeFocused();
    h = await press(page, 'Enter');
    expect(h.panel).toBe(`${ID}/domains`);
    await tabTo(page, '지우기 amount');
    const dialog = page.locator('[data-erd-dialog-layer] [role="dialog"]');
    await press(page, 'Enter');
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute('aria-modal', 'true');
    await expect(dialog).toHaveAccessibleName(/.+/);
    expect((await here(page)).dialog).toBe(true);
    // 초점 가두기: Tab·Shift+Tab을 여러 번 눌러도 대화상자 안
    for (const key of ['Tab', 'Tab', 'Tab', 'Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab']) {
      expect((await press(page, key)).dialog, `${key} 뒤 대화상자 안`).toBe(true);
    }
    await axe(page, step('6 지우기 확인 대화상자 열림'));
    // Esc: 닫히고 "지우기 amount"로 초점이 돌아온다, 아무것도 지우지 않는다
    h = await press(page, 'Escape');
    await expect(dialog).toBeHidden();
    expect(h.name).toBe('지우기 amount');
    expect(await domains(page)).toEqual(['amount', 'price']);
    // 다시 열어 "취소" 단추를 Tab으로 골라 Enter: 같은 결과
    await press(page, 'Enter');
    await expect(dialog).toBeVisible();
    await tabTo(page, '취소', 6);
    h = await press(page, 'Enter');
    await expect(dialog).toBeHidden();
    expect(h.name).toBe('지우기 amount');
    expect(await domains(page)).toEqual(['amount', 'price']);

    // 7. 불일치 만들기: 캔버스로 → c1 고르기(방향키 위) → F6 속성 패널 저장 타입 칸 INTEGER → 300 ms 뒤 점검 결과 1개
    h = await press(page, 'Escape');
    expect(h.canvas).toBe(true);
    await press(page, 'ArrowUp');
    expect(await selection(page)).toEqual(['c1']);
    h = await press(page, 'F6');
    for (let i = 0; i < 20 && h.field !== 'dataType'; i++) h = await press(page, 'Tab');
    expect(h.field).toBe('dataType');
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('INTEGER');
    await press(page, 'Enter');
    expect((await column(page, 'c1')).type).toBe('INTEGER');
    await page.waitForTimeout(400);
    await frames(page, 3);
    const checks = page.locator('[data-erd-plugin-panel="/erd:checks"]');
    const result = checks.locator('[data-erd-checks-list] button');
    await expect(result).toHaveCount(1);
    await axe(page, step('7 점검 결과 하나(불일치)'));

    // 8. Tab으로 점검 결과 → Enter → 그 컬럼 선택, 초점 툴팁에 장식 글
    await press(page, 'Escape');
    await press(page, 'F6');
    let found = false;
    for (let i = 0; i < 80 && !found; i++) {
      await press(page, 'Tab');
      found = await result.first().evaluate((b) => b === document.activeElement);
    }
    expect(found, 'Tab으로 점검 결과에 닿는다').toBe(true);
    await press(page, 'Enter');
    await frames(page, 3);
    expect(await selection(page)).toEqual(['c1']);
    // 결과 누름은 focusElement로 캔버스 초점을 c1에 둔다: 초점 툴팁에 선택 설명과 장식 글이 함께 있다
    const tip = page.locator('[data-erd-part="tooltip"]');
    await expect(tip).toBeVisible();
    await expect(tip).toContainText('amount');
    await expect(tip).toContainText('도메인 amount과 타입이 다름');
    await axe(page, step('8 점검 결과 Enter 뒤(장식 툴팁 보임)'));
  });
}
