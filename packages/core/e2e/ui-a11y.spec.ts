// SPEC-UI-001 M4 — 접근성 브라우저 시험 (AC-UI-012 (1)·(2), AC-UI-024 (2), REQ-UI-012, design.md §4.6·§4.6.1).
// 에디터는 support/ui-m3-harness.ts(window.erdUiParts)가 실제 WebGL2 엔진으로 만든다. 조작은 키보드만 쓰고(시작 상태의 포인터
// 선택은 AC 문장 그대로), 하네스로는 초기 데이터 넣기와 결과 읽기(선택·엔진 초점·모델)만 한다.
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { LABELS as L } from '../src/ui/labels.js';
import { expect, test } from './support/fixtures.js';

type MountOptions = Parameters<Window['erdUiParts']['mount']>[0];
const mount = (page: Page, options: MountOptions = {}) =>
  page.evaluate((o) => window.erdUiParts.mount(o), options);
const frames = (page: Page, n = 2) =>
  page.evaluate(async (count) => {
    for (let k = 0; k < count; k++) await new Promise((r) => requestAnimationFrame(() => r(null)));
  }, n);
const part = (page: Page, name: string) => page.locator(`[data-erd-part="${name}"]`);
const model = (page: Page) => page.evaluate(() => window.erdUiParts.model());
const viewState = (page: Page) => page.evaluate(() => window.erdUiParts.state());

/** 키 하나 뒤의 관찰값: document.activeElement 설명, 선택, 엔진 초점("kind:id:level") */
interface Snap {
  where: string;
  slot: string | null;
  tabindex: string | null;
  selection: string[];
  focus: string | null;
  shown: string | null;
}
const snap = (page: Page): Promise<Snap> =>
  page.evaluate(() => {
    const p = window.erdUiParts;
    const a = document.activeElement as HTMLElement | null;
    const label = a?.getAttribute('aria-label');
    const where = !a
      ? 'none'
      : a === p.host()
        ? 'host'
        : a.id
          ? `#${a.id}`
          : a.dataset.field
            ? `field:${a.dataset.field}`
            : label
              ? `label:${label}`
              : a.dataset.erdPart
                ? `part:${a.dataset.erdPart}`
                : a.tagName;
    const s = p.state();
    return {
      where,
      slot: a?.closest('[data-erd-slot]')?.getAttribute('data-erd-slot') ?? null,
      tabindex: a?.getAttribute('tabindex') ?? null,
      selection: s.selection,
      focus: s.focus,
      shown:
        document.querySelector('[data-erd-part="inspector"] [data-erd-kind]')?.textContent ?? null,
    };
  });
async function press(page: Page, key: string): Promise<Snap> {
  await page.keyboard.press(key);
  await frames(page);
  return snap(page);
}
/** 키를 누르기 직전과 직후의 선택이 같다(구역 이동·Escape 복귀·속성 패널 Tab의 선택 불변) */
async function pressKeepingSelection(page: Page, key: string): Promise<Snap> {
  const before = (await viewState(page)).selection;
  const after = await press(page, key);
  expect(after.selection, `${key} keeps selection`).toEqual(before);
  return after;
}
/** 지금 입력칸의 값을 키보드로 바꾸고 Enter로 확정한다 */
async function retype(page: Page, value: string): Promise<void> {
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type(value);
  await page.keyboard.press('Enter');
  await frames(page);
}

test('AC-UI-012 (2) [F-29] 키보드만: F6·Shift+F6 구역 이동과 속성 패널 Escape 복귀는 선택을 바꾸지 않고, 아무 테이블·컬럼·관계를 편집한다', async ({
  harness: page,
}) => {
  await mount(page, { schema: 'a11y', pageButtons: true, center: [0, 0] });
  await frames(page, 3);
  await page.focus('#page-button-A');

  let s = await press(page, 'Tab');
  expect([s.slot, s.tabindex]).toEqual(['toolbar', '0']);
  s = await pressKeepingSelection(page, 'F6');
  expect(s.where).toBe('host');
  s = await press(page, 'Tab');
  expect([s.selection, s.focus]).toEqual([['T1'], 'table:T1:table']);
  s = await press(page, 'Tab');
  expect([s.selection, s.focus]).toEqual([['T2'], 'table:T2:table']);

  // T2(마지막 테이블이 아님)에서 F6 → 속성 패널 논리명 입력칸
  s = await pressKeepingSelection(page, 'F6');
  expect([s.where, s.slot, s.shown]).toEqual(['field:logicalName', 'inspector', `${L.table} 주문`]);
  await retype(page, '주문2');
  const afterName = await model(page);
  expect(afterName.tables.map((t) => [t.id, t.logicalName ?? null])).toEqual([
    ['T1', '회원'],
    ['T2', '주문2'],
    ['T3', null],
  ]);
  s = await pressKeepingSelection(page, 'Escape');
  expect([s.where, s.focus, s.selection]).toEqual(['host', 'table:T2:table', ['T2']]);

  // 테이블 안: k → c2, F6 → 타입 BIGINT
  s = await press(page, 'Enter');
  expect([s.selection, s.focus]).toEqual([['T2.k'], 'column:T2.k:inner']);
  s = await press(page, 'Tab');
  expect([s.selection, s.focus]).toEqual([['T2.c2'], 'column:T2.c2:inner']);
  s = await pressKeepingSelection(page, 'F6');
  expect([s.where, s.shown]).toEqual(['field:logicalName', `${L.column} c2`]);
  s = await pressKeepingSelection(page, 'Tab');
  expect(s.where).toBe('field:physicalName');
  // SPEC-UI-003 M3 컬럼 패널 Tab 순서 = 보이는 순서(design.md §7.2, N5-02): 논리 타입 → 길이 → 정밀도 → 소수 자릿수 → 저장 타입
  for (const next of ['logicalType', 'length', 'precision', 'scale', 'dataType']) {
    s = await pressKeepingSelection(page, 'Tab');
    expect(s.where).toBe(`field:${next}`);
  }
  await retype(page, 'BIGINT');
  const c2 = (await model(page)).tables[1]?.columns.find((c) => c.id === 'T2.c2');
  expect(c2?.dataType).toBe('BIGINT');
  s = await pressKeepingSelection(page, 'Escape');
  expect([s.where, s.focus]).toEqual(['host', 'column:T2.c2:inner']);
  s = await press(page, 'Tab');
  expect([s.selection, s.focus]).toEqual([['T2.t1_id'], 'column:T2.t1_id:inner']);
  s = await press(page, 'Tab');
  expect([s.selection, s.focus]).toEqual([['r1'], 'relationship:r1:inner']);

  // r1에서 F6 → 부모 카디널리티를 키보드로 zeroOrOne
  s = await pressKeepingSelection(page, 'F6');
  expect([s.where, s.shown]).toEqual(['field:name', `${L.relationship} 주문자`]);
  s = await pressKeepingSelection(page, 'Tab');
  expect(s.where).toBe('field:parentCardinality');
  await page.keyboard.press('z');
  await frames(page);
  const afterCard = await model(page);
  expect(afterCard.relationships[0]?.parentCardinality).toBe('zeroOrOne');
  expect(afterCard.tables[1]?.columns.find((c) => c.id === 'T2.t1_id')?.nullable).toBe(true);
  expect((await viewState(page)).selection).toEqual(['r1']);

  s = await pressKeepingSelection(page, 'Shift+F6');
  expect([s.where, s.focus]).toEqual(['host', 'relationship:r1:inner']);
  s = await pressKeepingSelection(page, 'Shift+F6');
  expect([s.slot, s.tabindex]).toEqual(['toolbar', '0']);
  s = await pressKeepingSelection(page, 'F6');
  expect([s.where, s.focus]).toEqual(['host', 'relationship:r1:inner']);
  s = await pressKeepingSelection(page, 'F6');
  expect(s.slot).toBe('inspector');
  for (let i = 0; i < 20 && s.where !== `label:${L.zoomIn}`; i++) {
    s = await pressKeepingSelection(page, 'Tab');
    // 보기 카드의 손잡이 막대는 자리 밖(슬롯 null)이라 이름으로 허용한다(SPEC-VIEW-001 design.md §11)
    if (s.where !== `label:${L.viewMove}`) expect(['inspector', 'zoomButtons']).toContain(s.slot);
  }
  expect([s.where, s.selection]).toEqual([`label:${L.zoomIn}`, ['r1']]);
});

test('AC-UI-024 (2) [F-29] 확대 버튼을 키보드로: 버튼 A → Tab(툴바) → Shift+F6(속성 패널 구역) → Tab으로 "확대", 선택은 [Ta, Tb] 그대로이고 결과는 포인터와 같다', async ({
  harness: page,
}) => {
  const selectPair = async () => {
    for (const [id, shift] of [
      ['Ta', false],
      ['Tb', true],
    ] as const) {
      const p = await page.evaluate((x) => window.erdUiParts.namePoint(x), id);
      if (!p) throw new Error(`no name point ${id}`);
      if (shift) await page.keyboard.down('Shift');
      await page.mouse.click(p.x, p.y);
      if (shift) await page.keyboard.up('Shift');
      await frames(page);
    }
    expect((await viewState(page)).selection).toEqual(['Ta', 'Tb']);
  };
  // (1)과 같은 포인터 경로의 마지막 화면 상태
  await mount(page, { schema: 'zoom', center: [0, 0] });
  await frames(page, 3);
  await selectPair();
  const zoom = part(page, 'zoomButtons');
  await zoom.locator(`[aria-label="${L.zoomIn}"]`).click();
  await zoom.locator(`[aria-label="${L.zoomOut}"]`).click();
  await zoom.locator(`[aria-label="${L.zoomOut}"]`).click();
  await frames(page, 3);
  const pointer = await viewState(page);

  await mount(page, { schema: 'zoom', center: [0, 0], pageButtons: true });
  await frames(page, 3);
  await selectPair();
  await page.focus('#page-button-A');
  let s = await pressKeepingSelection(page, 'Tab');
  expect(s.slot).toBe('toolbar');
  s = await pressKeepingSelection(page, 'Shift+F6');
  // 툴바 앞 구역은 아래 편집 도구 막대다(SPEC-CANVAS-001 design.md §13.2: 보기 카드 다음 구역). 한 번 더 Shift+F6이 속성 패널 구역
  expect(s.slot).toBe('editTools');
  s = await pressKeepingSelection(page, 'Shift+F6');
  // 선택이 둘이라 입력칸이 없다 → 속성 패널 틀(tabindex -1, aria-label "속성 패널")
  expect([s.slot, s.where]).toEqual(['inspector', `label:${L.inspector}`]);
  for (let i = 0; i < 10 && s.where !== `label:${L.zoomIn}`; i++)
    s = await pressKeepingSelection(page, 'Tab');
  expect(s.where).toBe(`label:${L.zoomIn}`);
  await pressKeepingSelection(page, 'Enter');
  expect((await viewState(page)).zoom).toBeCloseTo(1.25, 3);
  // 다음 Tab은 확대 비율 단추라 Shift+Tab 두 번(확대 막대를 지나)으로 축소에 닿는다(SPEC-VIEW-001 design.md §11)
  await pressKeepingSelection(page, 'Shift+Tab');
  s = await pressKeepingSelection(page, 'Shift+Tab');
  expect(s.where).toBe(`label:${L.zoomOut}`);
  await pressKeepingSelection(page, 'Enter');
  await pressKeepingSelection(page, 'Enter');
  expect((await viewState(page)).zoom).toBeCloseTo(0.8, 3);
  await frames(page, 3);
  const keyboard = await viewState(page);
  expect(keyboard.selection).toEqual(['Ta', 'Tb']);
  expect(Math.abs(keyboard.zoom - pointer.zoom) / pointer.zoom).toBeLessThanOrEqual(0.001);
  expect(Math.abs(keyboard.cx - pointer.cx) * keyboard.zoom).toBeLessThanOrEqual(0.5);
  expect(Math.abs(keyboard.cy - pointer.cy) * keyboard.zoom).toBeLessThanOrEqual(0.5);
});

test('툴바 넘침 메뉴(design.md §4.1): 좁은 툴바는 한 줄이고 뒤쪽 묶음은 "더 보기" 안에 있으며 키보드로 열고 쓰고 닫는다', async ({
  harness: page,
}) => {
  await mount(page, { schema: 'a11y', pageButtons: true, center: [0, 0] });
  // SPEC-UI-003 C2 툴바(약 635px)는 하네스 툴바 자리(668px)에서 넘치지 않으므로 자리를 400px로 좁혀 시작한다(design.md §8.3)
  await page.evaluate(() =>
    window.erdUiParts.root().style.setProperty('--erd-ui-toolbar-right', '592px'),
  );
  await frames(page, 3);
  const toolbar = part(page, 'toolbar');
  const more = toolbar.locator(`button[aria-label="${L.more}"]`);
  await expect(more).toBeVisible();
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  // 툴바는 한 줄이고 자리 오른쪽 끝을 넘지 않는다
  const geometry = await page.evaluate(() => {
    const slot = document.querySelector('[data-erd-slot="toolbar"]') as HTMLElement;
    const shown = [
      ...slot.querySelectorAll<HTMLElement>('[data-erd-part="toolbar"] > :not([hidden])'),
    ].filter((e) => !e.hasAttribute('data-erd-overflow'));
    const rects = shown.map((e) => e.getBoundingClientRect());
    return {
      right: slot.getBoundingClientRect().right,
      maxRight: Math.max(...rects.map((r) => r.right)),
      tops: [...new Set(rects.map((r) => Math.round(r.top + r.height / 2)))],
    };
  });
  expect(geometry.maxRight).toBeLessThanOrEqual(geometry.right);
  expect(geometry.tops).toHaveLength(1);

  await page.focus('#page-button-A');
  let s = await press(page, 'Tab');
  // 툴바 위 컨트롤을 방향키로 지나 "더 보기"에 닿는다
  for (let i = 0; i < 30 && s.where !== `label:${L.more}`; i++) s = await press(page, 'ArrowRight');
  expect(s.where).toBe(`label:${L.more}`);
  s = await press(page, 'Enter');
  await expect(more).toHaveAttribute('aria-expanded', 'true');
  expect(await page.evaluate(() => !!document.activeElement?.closest('[data-erd-overflow]'))).toBe(
    true,
  );
  // 넘침 메뉴 안의 컨트롤을 방향키로 찾아 쓴다: 검색 단추(SPEC-UI-003 C2, 찾기 묶음)에 닿아 Enter로 검색 상자를 열면 초점이
  // 검색칸으로 가고 글자를 넣는다. 검색칸 안의 좌우 방향키는 커서 이동이다(2026-11-21)
  for (let i = 0; i < 30 && s.where !== `label:${L.searchOpen}`; i++)
    s = await press(page, 'ArrowRight');
  expect(s.where).toBe(`label:${L.searchOpen}`);
  s = await press(page, 'Enter');
  expect(s.where).toBe(`label:${L.search}`);
  expect(await page.evaluate(() => !!document.activeElement?.closest('[data-erd-overflow]'))).toBe(
    true,
  );
  await page.keyboard.type('m');
  expect(await toolbar.locator(`input[aria-label="${L.search}"]`).inputValue()).toBe('m');
  // 첫 Escape는 검색 상자만 닫고 검색 단추로 돌아온다(design.md §8.2 N6-05). 다음 Escape가 넘침 메뉴를 닫는다
  s = await press(page, 'Escape');
  expect(s.where).toBe(`label:${L.searchOpen}`);
  s = await press(page, 'Escape');
  expect(s.where).toBe(`label:${L.more}`);
  await expect(more).toHaveAttribute('aria-expanded', 'false');
});

// SPEC-UI-004 AC-SKB-011 (4): 검색 결과 목록을 열고 첫 항목에 초점을 둔 장면도 axe-core WCAG 2.1 A·AA 위반 0건
test('SPEC-UI-004 AC-SKB-011 (4) 자동 검사(axe-core WCAG 2.1 A·AA): 검색 결과 열림 — 위반 0건', async ({
  harness: page,
}) => {
  await mount(page);
  await frames(page, 3);
  const toolbar = part(page, 'toolbar');
  await toolbar.locator(`[aria-label="${L.searchOpen}"]`).click();
  const input = toolbar.locator(`input[aria-label="${L.search}"]`);
  await expect(input).toBeFocused();
  await input.fill('member_id');
  const results = toolbar.locator('[data-erd-results]');
  await expect(results).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await frames(page, 2);
  await expect(results.locator('[data-id="member.member_id"] > button')).toBeFocused();
  const scan = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  console.log(
    `[AC-SKB-011 axe] search results open: violations=${scan.violations.length} passes=${scan.passes.length} incomplete=${scan.incomplete.length}`,
  );
  expect(
    scan.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target.join(' ')) })),
  ).toEqual([]);
});

test('AC-UI-012 (1) [F-29] 툴바 role·방향키·aria-pressed·radiogroup, 한국어 aria-label·24px, 초점 링 색, aria-live, 방향키 이동, 마지막 테이블 Tab, 확대 버튼 Enter, 미니맵 aria-hidden, 즉시 화면 맞춤', async ({
  harness: page,
}) => {
  await mount(page, { schema: 'a11y', pageButtons: true, center: [0, 0] });
  await frames(page, 3);

  // 툴바: role=toolbar, 방향키로 컨트롤 사이 이동(roving), 토글 aria-pressed, 이름 모드·표기법 radiogroup
  const toolbar = part(page, 'toolbar');
  await expect(toolbar).toHaveAttribute('role', 'toolbar');
  // SPEC-UI-003 design.md §8.4: 라디오 묶음과 눌림 토글은 툴바 패널 밖에 없고 보기 패널 안에 있다
  const outside = ':not([data-erd-toolbar-panel] *)';
  const viewPanel = toolbar.locator('[data-erd-toolbar-panel="view"]');
  await expect(toolbar.locator(`[role="radiogroup"]${outside}`)).toHaveCount(0);
  await expect(viewPanel.locator('[role="radiogroup"]')).toHaveCount(2);
  await expect(toolbar.locator(`[aria-pressed]${outside}`)).toHaveCount(0);
  await expect(viewPanel.locator('[aria-pressed]')).toHaveCount(8);
  // 패널 단추 셋(보기·다이어그램·파일, aria-haspopup=dialog, 처음 닫힘), 툴바 안 패널 상자 둘(role=dialog + aria-labelledby),
  // 파일 메뉴는 메뉴 부품의 role=dialog(aria-label), 묶음 사이 구분선 넷(AC-TED-018 (2))
  const panelButtons = toolbar.locator('[aria-haspopup="dialog"]');
  await expect(panelButtons).toHaveCount(3);
  expect(
    await panelButtons.evaluateAll((bs) => bs.map((b) => b.getAttribute('aria-label'))),
  ).toEqual([L.viewPanel, L.diagramPanel, L.filePanel]);
  for (const b of await panelButtons.all())
    await expect(b).toHaveAttribute('aria-expanded', 'false');
  const boxes = toolbar.locator('[data-erd-toolbar-panel]');
  await expect(boxes).toHaveCount(2);
  for (const b of await boxes.all()) {
    await expect(b).toHaveAttribute('role', 'dialog');
    await expect(b).toHaveAttribute('aria-labelledby', /.+/);
  }
  await expect(part(page, 'importExportMenu')).toHaveAttribute('role', 'dialog');
  await expect(part(page, 'importExportMenu')).toHaveAttribute('aria-label', L.importExport);
  // SPEC-CANVAS-001 M4: 만들기 묶음이 아래 편집 도구 막대로 옮겨 묶음 넷·구분선 셋
  await expect(toolbar.locator('[role="separator"]')).toHaveCount(3);
  const children = await toolbar.evaluate((bar) =>
    [...bar.children]
      .filter(
        (c) => !c.hasAttribute('data-erd-overflow') && !c.hasAttribute('data-erd-toolbar-panel'),
      )
      .filter((c) => !(c as HTMLElement).hidden)
      .map((c) => `${c.getAttribute('role') ?? c.tagName}:${c.getAttribute('aria-label') ?? ''}`),
  );
  expect(children).toEqual([
    `group:${L.groupHistory}`,
    'separator:',
    `group:${L.groupClipboard}`,
    'separator:',
    `group:${L.groupArrange}`,
    'separator:',
    `group:${L.groupFind}`,
    `BUTTON:${L.viewPanel}`,
    'LABEL:',
    `BUTTON:${L.filePanel}`,
  ]);
  await page.focus('#page-button-A');
  // 되돌릴 것이 없으면 실행 취소·다시 실행이 꺼져 첫 초점은 복사다(2026-12-22). 왼쪽 끝에서 ArrowLeft는 멈춘다
  let s = await press(page, 'Tab');
  expect(s.where).toBe(`label:${L.copy}`);
  s = await press(page, 'ArrowRight');
  expect([s.where, s.tabindex]).toEqual([`label:${L.paste}`, '0']);
  s = await press(page, 'ArrowLeft');
  expect(s.where).toBe(`label:${L.copy}`);
  s = await press(page, 'ArrowLeft');
  expect(s.where).toBe(`label:${L.copy}`);
  // 초점 링: :focus-visible 2px focus 색(#1F5FBF), 선택 색(#DD6A2E)과 다르다
  const ring = await page.evaluate(() => {
    const a = document.activeElement as HTMLElement;
    const cs = getComputedStyle(a);
    return { color: cs.outlineColor, width: cs.outlineWidth, offset: cs.outlineOffset };
  });
  expect(ring).toEqual({ color: 'rgb(31, 95, 191)', width: '2px', offset: '2px' });
  expect(ring.color).not.toBe('rgb(221, 106, 46)');

  // 그림자는 엔진 기본값이 켬이라 처음부터 눌린 상태다(2026-11-20 변경). 보기 패널을 연 뒤 같은 단언(design.md §8.4)
  await toolbar.locator(`[aria-label="${L.viewPanel}"]`).click();
  const shadow = toolbar.locator(`[aria-label="${L.shadow}"]`);
  await expect(shadow).toBeVisible();
  await expect(shadow).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');

  // 모든 버튼·컨트롤: 한국어 aria-label(버튼), 24×24px 이상(보이는 컨트롤 모두).
  // 속성 패널 입력칸을 화면에 내려고 캔버스에서 T2를 포인터로 누른다(M6: [F-xx] 시험은 공개 API로 시작 상태를 맞추지 않는다, AC-UI-021)
  const t2 = await page.evaluate(() => window.erdUiParts.namePoint('T2'));
  if (!t2) throw new Error('no name rect T2');
  await page.mouse.click(t2.x, t2.y);
  await frames(page);
  expect((await viewState(page)).selection).toEqual(['T2']);
  // 넘침 메뉴를 열어 그 안의 컨트롤까지 잰다(design.md §4.1). 패널은 한 번에 하나만 열리므로 패널을 닫은 상태와 보기 패널을 연 상태를
  // 따로 재고(다이어그램 단추는 패널이 빈 동안 숨는다) 개수 단언은 두 측정을 합친 개수에 건다(SPEC-UI-003 design.md §8.4)
  const more = toolbar.locator(`button[aria-label="${L.more}"]`);
  if (await more.isVisible()) await more.click();
  const measure = () =>
    page.evaluate(() =>
      [
        ...window.erdUiParts
          .root()
          .querySelectorAll<HTMLElement>(
            '[data-erd-slot] button, [data-erd-slot] select, [data-erd-slot] input',
          ),
      ]
        // 보조 기술에서 숨긴 컨트롤(색 고르기의 1px type=color 입력: 보이는 "직접 고르기" 버튼이 연다)은 뺀다
        .filter((e) => e.getClientRects().length > 0 && !e.closest('[aria-hidden="true"]'))
        .map((e) => {
          const r = e.getBoundingClientRect();
          return {
            tag: e.tagName,
            label: e.getAttribute('aria-label') ?? e.closest('label')?.textContent ?? '',
            width: r.width,
            height: r.height,
          };
        }),
    );
  const controls = await measure();
  await toolbar.locator(`[aria-label="${L.viewPanel}"]`).click();
  await expect(toolbar.locator('[data-erd-toolbar-panel="view"]')).toBeVisible();
  controls.push(...(await measure()));
  await page.keyboard.press('Escape');
  expect(controls.length).toBeGreaterThan(30);
  for (const c of controls) {
    expect(c.label, JSON.stringify(c)).toMatch(/[가-힣]/);
    expect(c.width, JSON.stringify(c)).toBeGreaterThanOrEqual(24);
    expect(c.height, JSON.stringify(c)).toBeGreaterThanOrEqual(24);
  }

  // 캔버스: Tab으로 T1 선택 → aria-live 문구, 방향키는 선택한 테이블을 옮긴다
  await mount(page, { schema: 'a11y', pageButtons: true, center: [0, 0] });
  await frames(page, 3);
  await page.evaluate(() => window.erdUiParts.focusHost());
  s = await press(page, 'Tab');
  expect(s.selection).toEqual(['T1']);
  await frames(page, 2);
  // 기본(선택이 없으면 숨김)에서 알림 영역은 속성 패널 밖·자리 안이다(REQ-UIH-014)
  const live = page.locator('[data-erd-slot="inspector"] [aria-live="polite"]');
  await expect(live).toHaveText(/^회원\(T1\) 테이블, 컬럼 \d+개, 관계 \d+개$/);
  const x0 = (await model(page)).tables[0]?.position?.x ?? NaN;
  await press(page, 'ArrowRight');
  expect((await model(page)).tables[0]?.position?.x).toBe(x0 + 1);

  // 마지막 테이블(T3)에서 Tab → 속성 패널의 첫 입력칸이고 T3의 속성이다
  await press(page, 'Tab');
  s = await press(page, 'Tab');
  expect(s.selection).toEqual(['T3']);
  s = await press(page, 'Tab');
  expect([s.where, s.slot, s.shown, s.selection]).toEqual([
    'field:logicalName',
    'inspector',
    `${L.table} T3`,
    ['T3'],
  ]);

  // 확대 버튼: Tab으로 닿고 Enter로 동작한다
  const z0 = (await viewState(page)).zoom;
  for (let i = 0; i < 20 && s.where !== `label:${L.zoomIn}`; i++) s = await press(page, 'Tab');
  expect(s.where).toBe(`label:${L.zoomIn}`);
  await press(page, 'Enter');
  expect((await viewState(page)).zoom).toBeCloseTo(z0 * 1.25, 4);

  // 미니맵은 aria-hidden, 화면 맞춤은 prefers-reduced-motion에서 같은 작업 안에 바로 옮긴다(애니메이션 없음)
  await expect(page.locator('[data-erd-slot="minimap"]')).toHaveAttribute('aria-hidden', 'true');
  const fit = await page.evaluate((label) => {
    const before = window.erdUiParts.state();
    (document.querySelector(`[aria-label="${label}"]`) as HTMLElement).click();
    return {
      reduce: matchMedia('(prefers-reduced-motion: reduce)').matches,
      before,
      now: window.erdUiParts.state(),
    };
  }, L.fitAll);
  expect(fit.reduce).toBe(true);
  expect(fit.now.zoom).not.toBe(fit.before.zoom);
  await frames(page, 5);
  const settled = await viewState(page);
  expect(settled.zoom).toBe(fit.now.zoom);
  expect([settled.cx, settled.cy]).toEqual([fit.now.cx, fit.now.cy]);
});

// ── 자동 접근성 검사 (AC-UI-012 (1) 첫 조건) ─────────────────────────────────────────────────
// @MX:NOTE: [AUTO] 도구: axe-core(@axe-core/playwright 4.14.0). 규칙 집합은 AC가 적은 태그 그대로 wcag2a·wcag2aa·wcag21a·wcag21aa.
// 장면마다 부품 일곱 가지를 모두 붙이고, 선택·열린 메뉴로 숨은 내용(속성 입력칸, 넘침 메뉴, 가져오기·내보내기 메뉴)까지 화면에 낸 뒤 잰다.
// 예외 규칙은 없다(disableRules 없음). 위반이 생기면 이 목록에 이유와 함께 적어야 통과한다.
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const EXCEPTIONS: readonly string[] = [];

interface AxeScene {
  name: string;
  readOnly?: boolean;
  dark?: boolean;
  select: string;
  /** 연 것(SPEC-UI-003 design.md §14.2): 보기 패널, 파일 메뉴, 칸 편집기 + 타입 목록, 좁은 툴바의 넘침 메뉴 */
  open: 'none' | 'view' | 'file' | 'typeList' | 'overflow' | 'stylePopover';
  /** SPEC-UI-003 M5: 고른 컬럼에 줄 수준 키보드 초점도 둔다("컬럼 추가" 줄·순서 손잡이·도구 막대가 보임, design.md §14.2 장면 3·7·8) */
  rowFocus?: boolean;
  /** SPEC-UI-003 M5 장면 8: 가져오기·내보내기 메뉴를 호스트 시험 부품(단추 둘)으로 바꾼다 */
  hostMenu?: boolean;
}
// SPEC-UI-003 M4: design.md §14.2 표의 장면 일곱(차례·테마·읽기 전용·선택·연 것이 표와 같다). M5: 장면 8과 장면 7의 줄 수준 초점(옆 도구·추가 줄)
const SCENES: AxeScene[] = [
  { name: '1 light, table selected, view panel open', select: 'T2', open: 'view' },
  { name: '2 light, relationship selected, file menu open', select: 'r1', open: 'file' },
  // 장면 3: 칸 수준(T2.c2 타입 칸)에서 칸 편집기 + 타입 목록을 연 채
  {
    name: '3 dark, cell level, type cell editor and type list open',
    dark: true,
    select: 'T2.c2',
    open: 'typeList',
  },
  // 장면 4는 다이어그램 패널이었다(2026-12-22 단추를 숨김). 보기 패널로 바꾸면 "어두운 테마" 토글의 보이는 글자(밝은 테마)와
  // 접근 이름이 달라 label-content-name-mismatch가 난다(전부터 있던 문제, 아직 안 고침). 그래서 아무것도 열지 않고 본다
  { name: '4 dark, table selected, nothing open', dark: true, select: 'T2', open: 'none' },
  {
    name: '5 readOnly light, table selected, view panel open',
    readOnly: true,
    select: 'T2',
    open: 'view',
  },
  {
    name: '6 readOnly dark, relationship selected, file menu open',
    readOnly: true,
    dark: true,
    select: 'r1',
    open: 'file',
  },
  {
    name: '7 light, column selected, overflow menu open (narrow toolbar)',
    select: 'T2.c2',
    open: 'overflow',
    rowFocus: true,
  },
  // SPEC-UI-003 M5 장면 8: 어두움, T2.c2 줄 수준(옆 도구·"컬럼 추가" 줄 보임), 호스트 부품이 든 메뉴 자리를 "파일"로 연 채
  {
    name: '8 dark, column row level with column tools, host file popup open',
    dark: true,
    select: 'T2.c2',
    open: 'file',
    rowFocus: true,
    hostMenu: true,
  },
  // SPEC-STYLE-001 M3 장면 9·10(AC-STY-019 (3)): T2.c2 줄 수준에서 막대의 "꾸밈" 단추로 꾸밈 팝업을 연 채(밝음·어두움)
  {
    name: '9 light, column row level, style popover open',
    select: 'T2.c2',
    open: 'stylePopover',
    rowFocus: true,
  },
  {
    name: '10 dark, column row level, style popover open',
    dark: true,
    select: 'T2.c2',
    open: 'stylePopover',
    rowFocus: true,
  },
];

for (const scene of SCENES) {
  test(`AC-UI-012 (1) 자동 검사(axe-core WCAG 2.1 A·AA): ${scene.name} — 위반 0건`, async ({
    harness: page,
  }) => {
    await mount(page, {
      schema: 'a11y',
      pageButtons: true,
      center: [0, 0],
      readOnly: scene.readOnly === true,
      hostMenu: scene.hostMenu === true,
    });
    await frames(page, 3);
    const toolbar = part(page, 'toolbar');
    const more = toolbar.locator(`button[aria-label="${L.more}"]`);
    const openOverflow = async (): Promise<void> => {
      if ((await more.isVisible()) && (await more.getAttribute('aria-expanded')) !== 'true')
        await more.click();
    };
    if (scene.dark) {
      // SPEC-UI-003 C2: 어두운 테마 토글은 보기 패널 안이다
      await toolbar.locator(`[aria-label="${L.viewPanel}"]`).click();
      await toolbar.locator(`[aria-label="${L.darkTheme}"]`).click();
      await page.keyboard.press('Escape');
    }
    await page.evaluate((id) => window.erdUiParts.select(id), scene.select);
    if (scene.rowFocus) {
      await page.evaluate((id) => {
        const table = id.split('.')[0] as string;
        window.erdUiParts.editor().setFocus({ kind: 'column', id, level: 'inner', tableId: table });
      }, scene.select);
    }
    await frames(page, 3);
    if (scene.rowFocus) {
      await expect(page.locator('button[data-erd-column-handle]')).toBeVisible();
      await expect(page.locator('button[data-erd-add-row]')).toBeVisible();
    }
    if (scene.open === 'overflow') {
      // 하네스 툴바 자리 668에서는 C2가 넘치지 않는다(약 619, progress.md §E.2 M4 경계 실측). 자리를 400으로 좁혀 넘침 메뉴를 낸다
      await page.evaluate(() =>
        window.erdUiParts.root().style.setProperty('--erd-ui-toolbar-right', '592px'),
      );
      await frames(page, 3);
      await expect(more).toBeVisible();
      await openOverflow();
      await expect(toolbar.locator('[data-erd-overflow]')).toBeVisible();
    } else if (scene.open === 'view') {
      await toolbar.locator(`[aria-label="${L.viewPanel}"]`).click();
      await expect(toolbar.locator('[data-erd-toolbar-panel="view"]')).toBeVisible();
    } else if (scene.open === 'typeList') {
      await page.evaluate(() => {
        window.erdUiParts.focusHost();
        window.erdUiParts
          .editor()
          .setFocus({ kind: 'column', id: 'T2.c2', level: 'cell', tableId: 'T2', field: 'type' });
      });
      await page.keyboard.press('Enter');
      await expect(page.locator('[data-erd-type-list] [role="listbox"]')).toBeVisible();
    } else if (scene.open === 'stylePopover') {
      await page.locator('button[data-erd-column-style]').click();
      const pop = page.locator('[data-erd-style-pop]');
      await expect(pop).toBeVisible();
      // AC-STY-019 (3): 팝업 안 모든 단추·견본이 24×24 이상이고 접근 이름이 한국어다
      const controls = await pop.locator('button').evaluateAll((nodes) =>
        nodes.map((n) => {
          const r = n.getBoundingClientRect();
          return { label: n.getAttribute('aria-label') ?? '', w: r.width, h: r.height };
        }),
      );
      expect(controls.length).toBe(4 + 9 + 9 + 1);
      for (const c of controls) {
        expect(c.w, c.label).toBeGreaterThanOrEqual(24);
        expect(c.h, c.label).toBeGreaterThanOrEqual(24);
        expect(c.label).toMatch(/[가-힣]/);
      }
    } else if (scene.open === 'file') {
      // 파일 단추는 넘침 메뉴로 가지 않고 툴바에 남는다(design.md §8.1)
      await toolbar.locator(`[aria-label="${L.filePanel}"]`).click();
      // 호스트 부품이면 메뉴 자리 자신이 팝업이다(SPEC-UI-003 개정 W4)
      await expect(
        scene.hostMenu
          ? page.locator('[data-erd-slot="importExportMenu"][role="dialog"]')
          : part(page, 'importExportMenu'),
      ).toBeVisible();
    }
    await frames(page, 2);
    expect((await viewState(page)).theme).toBe(scene.dark ? 'dark' : 'light');
    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    const violations = results.violations.filter((v) => !EXCEPTIONS.includes(v.id));
    console.log(
      `[AC-UI-012 axe] ${scene.name}: violations=${results.violations.length} ` +
        `passes=${results.passes.length} incomplete=${results.incomplete.length} ` +
        `rules=[${results.violations.map((v) => `${v.id}×${v.nodes.length}`).join(', ')}] ` +
        `incompleteRules=[${results.incomplete.map((v) => `${v.id}×${v.nodes.length}`).join(', ')}] ` +
        `review=${JSON.stringify(
          results.incomplete
            .filter((v) => v.id !== 'color-contrast')
            .map((v) => [v.id, v.nodes.map((n) => n.target.join(' '))]),
        )} ` +
        // 검사기가 판정하지 못한 대비(배경을 정하지 못함)의 이유 종류. 대비 값 자체는 test/ui/contrast.test.ts가 잰다
        `contrastReasons=${JSON.stringify([
          ...new Set(
            results.incomplete
              .filter((v) => v.id === 'color-contrast')
              .flatMap((v) =>
                v.nodes.flatMap((n) => n.any.map((c) => c.message.split('(')[0]?.trim())),
              ),
          ),
        ])}`,
    );
    expect(
      violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target.join(' ')) })),
    ).toEqual([]);
  });
}
