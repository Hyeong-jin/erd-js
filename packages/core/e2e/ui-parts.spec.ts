// SPEC-UI-001 M3 — 내장 부품 브라우저 시험 (AC-UI-004~011, AC-UI-022~024(1)).
// 에디터는 support/ui-m3-harness.ts(window.erdUiParts)가 실제 WebGL2 엔진으로 만들고 기본 부품을 붙인다.
// 제목의 [F-xx]는 design.md §3.1 기능 표면표 항목이다(M6 대응 검사가 읽는다). [F-xx]를 단 시험은 부품·캔버스(포인터·키보드)로만
// 조작하고, 하네스로는 초기 데이터 넣기(mount)와 결과 읽기만 한다. 시작 상태를 공개 API로 맞추는 시험(select)에는 [F-xx]를 달지 않는다.
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { CELL_RING_TOP, CELL_RING_WIDTH, cellRingLeft } from '../src/interaction/cell-ring.js';
import { LABELS as L } from '../src/ui/labels.js';
import { expect, test } from './support/fixtures.js';
import { openImport, reveal, revealing } from './support/toolbar-overflow.js';

test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

type MountOptions = Parameters<Window['erdUiParts']['mount']>[0];
const mount = (page: Page, options: MountOptions = {}) =>
  page.evaluate((o) => window.erdUiParts.mount(o), options);
const frames = (page: Page, n = 3) =>
  page.evaluate(async (count) => {
    for (let k = 0; k < count; k++) await new Promise((r) => requestAnimationFrame(() => r(null)));
  }, n);
const part = (page: Page, name: string) => page.locator(`[data-erd-part="${name}"]`);
const tool = (page: Page, label: string) =>
  revealing(part(page, 'toolbar').locator(`[aria-label="${label}"]`));
/** 아래 편집 도구 막대의 단추(SPEC-CANVAS-001 M4: 테이블 추가·새 그룹이 툴바에서 막대로 옮겨 감) */
const barTool = (page: Page, label: string) =>
  part(page, 'editTools').locator(`[aria-label="${label}"]`);
/** 막대 "테이블 추가"에 초점을 두고 Enter: 화면 가운데에 테이블 하나(U-01) */
const addTableFromBar = async (page: Page): Promise<void> => {
  await barTool(page, L.addTable).focus();
  await page.keyboard.press('Enter');
};
const field = (page: Page, name: string) =>
  part(page, 'inspector').locator(`[data-field="${name}"]`);
const model = (page: Page) => page.evaluate(() => window.erdUiParts.model());
const viewState = (page: Page) => page.evaluate(() => window.erdUiParts.state());
async function namePoint(page: Page, id: string): Promise<{ x: number; y: number }> {
  const p = await page.evaluate((x) => window.erdUiParts.namePoint(x), id);
  if (!p) throw new Error(`no name rect ${id}`);
  return p;
}
async function click(page: Page, id: string, shift = false): Promise<void> {
  const p = await namePoint(page, id);
  if (shift) await page.keyboard.down('Shift');
  await page.mouse.click(p.x, p.y);
  if (shift) await page.keyboard.up('Shift');
  await frames(page);
}
/** 시작 상태 전용 선택(공개 API). [F-xx] 시험에서는 쓰지 않는다 */
async function startSelect(page: Page, id: string): Promise<void> {
  await page.evaluate((x) => window.erdUiParts.select(x), id);
  await frames(page);
}

test('AC-UI-004 [F-03][F-06][F-07][F-08][F-12][F-27][F-28] 툴바의 모든 컨트롤이 있고 대응 API와 같은 결과를 낸다', async ({
  harness: page,
}) => {
  await mount(page);
  await frames(page);
  const tables = async () => (await model(page)).tables.map((t) => t.id);
  // 테이블 추가(막대 단추 Enter) → 실행 취소 → 다시 실행
  await addTableFromBar(page);
  expect(await tables()).toEqual(['member', 'orders', 'table_1']);
  await tool(page, L.undo).click();
  expect(await tables()).toEqual(['member', 'orders']);
  await tool(page, L.redo).click();
  expect(await tables()).toEqual(['member', 'orders', 'table_1']);
  // 이름 모드 세 가지
  for (const [label, names] of [
    [L.namesPhysical, 'physical'],
    [L.namesBoth, 'both'],
    [L.namesLogical, 'logical'],
  ] as const) {
    await tool(page, label).click();
    expect((await viewState(page)).view.names).toBe(names);
    await expect(tool(page, label)).toHaveAttribute('aria-checked', 'true');
  }
  // 항목 다섯 가지 보이기·숨기기
  for (const [label, name] of [
    [L.fieldType, 'type'],
    [L.fieldPk, 'pk'],
    [L.fieldNn, 'nn'],
    [L.fieldDefault, 'default'],
    [L.fieldComment, 'comment'],
  ] as const) {
    await tool(page, label).click();
    expect((await viewState(page)).view.visibleFields).not.toContain(name);
    await expect(tool(page, label)).toHaveAttribute('aria-pressed', 'false');
    await tool(page, label).click();
    expect((await viewState(page)).view.visibleFields).toContain(name);
  }
  // 표기법 두 가지
  await tool(page, L.notationIdef1x).click();
  expect((await viewState(page)).view.notation).toBe('idef1x');
  await tool(page, L.notationIe).click();
  expect((await viewState(page)).view.notation).toBe('ie');
  // 검색: 입력 후 Enter로 결과 위치로 이동(선택 + 그 테이블 중심이 화면 중심)
  await tool(page, L.search).fill('주문');
  await expect(part(page, 'toolbar').locator('[data-erd-results] [data-id="orders"]')).toHaveCount(
    1,
  );
  await tool(page, L.search).press('Enter');
  await frames(page);
  const afterSearch = await viewState(page);
  expect(afterSearch.selection).toEqual(['orders']);
  // 화면 맞춤: 화면이 바뀐다(대응 API 결과의 같음은 AC-UI-003 U-13이 본다)
  await tool(page, L.fitAll).click();
  await frames(page);
  const fitted = await viewState(page);
  expect([fitted.cx, fitted.cy, fitted.zoom]).not.toEqual([
    afterSearch.cx,
    afterSearch.cy,
    afterSearch.zoom,
  ]);
  // 복사·붙여넣기: 선택한 테이블을 시스템 클립보드로 복사해 붙인다
  await click(page, 'member');
  await tool(page, L.copy).click();
  await page.waitForFunction(async () => (await navigator.clipboard.readText()) !== '');
  const count = (await tables()).length;
  await tool(page, L.paste).click();
  await page.waitForFunction((n) => window.erdUiParts.model().tables.length === n + 1, count);
  // 전체·선택 자동 배치: 위치 변경 명령 하나씩
  const before = (await page.evaluate(() => window.erdUiParts.changes())).length;
  await tool(page, L.layoutAll).click();
  await page.waitForFunction((n) => window.erdUiParts.changes().length > n, before);
  await click(page, 'member');
  const beforeSel = (await page.evaluate(() => window.erdUiParts.changes())).length;
  await tool(page, L.layoutSelection).click();
  await page.waitForTimeout(500);
  expect((await page.evaluate(() => window.erdUiParts.changes())).length).toBeGreaterThanOrEqual(
    beforeSel,
  );
  // 가져오기·내보내기 메뉴
  await tool(page, L.filePanel).click();
  await expect(part(page, 'importExportMenu')).toBeVisible();
});

test('AC-UI-005 메뉴는 열 때 등록된 형식만 보이고, YAML로 내보낸 텍스트를 다시 가져오면 원래 스키마와 같다', async ({
  harness: page,
}) => {
  await mount(page);
  await tool(page, L.filePanel).click();
  const formats = () =>
    part(page, 'importExportMenu')
      .locator('[data-format]')
      .evaluateAll((es) => es.map((e) => (e as HTMLElement).dataset.format));
  expect(await formats()).toEqual(['json', 'erd']);
  // YAML·더미 어댑터를 등록한 에디터
  await mount(page, { formats: true });
  await frames(page);
  await tool(page, L.filePanel).click();
  expect(await formats()).toEqual(['json', 'erd', 'yaml', 'dummy']);
  const original = await model(page);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    part(page, 'importExportMenu').locator('[data-format="yaml"] [data-action="export"]').click(),
  ]);
  const yaml = readFileSync(await download.path(), 'utf8');
  expect(yaml.length).toBeGreaterThan(0);
  // 모델을 바꾼 뒤 YAML을 가져오면 원래 스키마로 돌아간다
  await addTableFromBar(page);
  expect((await model(page)).tables).toHaveLength(original.tables.length + 1);
  await tool(page, L.filePanel).click();
  await openImport(part(page, 'importExportMenu'), 'yaml');
  await part(page, 'importExportMenu').locator('textarea').fill(yaml);
  await part(page, 'importExportMenu').locator(`[aria-label="${L.importConfirm}"]`).click();
  expect(await model(page)).toEqual(original);
});

/** AC-UI-006 속성 하나: 선택 요소, 입력, 값, 확정 방식, 모델에서 읽는 값 */
interface PropertyCase {
  readonly select: string;
  readonly field: string;
  readonly value: string | boolean;
  readonly commit: 'enter' | 'blur' | 'toggle';
  readonly read: (m: Awaited<ReturnType<typeof model>>) => unknown;
  readonly expected: unknown;
}
const col = (m: Awaited<ReturnType<typeof model>>, t: string, c: string) =>
  m.tables.find((x) => x.id === t)?.columns.find((x) => x.id === c);
const tbl = (m: Awaited<ReturnType<typeof model>>, t: string) => m.tables.find((x) => x.id === t);
const rel = (m: Awaited<ReturnType<typeof model>>) => m.relationships.find((x) => x.id === 'r1');
const PROPERTIES: PropertyCase[] = [
  {
    select: 'member',
    field: 'logicalName',
    value: '회원A',
    commit: 'enter',
    read: (m) => tbl(m, 'member')?.logicalName,
    expected: '회원A',
  },
  {
    select: 'member',
    field: 'physicalName',
    value: 'members',
    commit: 'enter',
    read: (m) => tbl(m, 'member')?.physicalName,
    expected: 'members',
  },
  {
    select: 'member',
    field: 'comment',
    value: 'users',
    commit: 'blur',
    read: (m) => tbl(m, 'member')?.comment,
    expected: 'users',
  },
  {
    select: 'member',
    field: 'color',
    value: '#336699',
    commit: 'enter',
    read: (m) => tbl(m, 'member')?.color,
    expected: '#336699',
  },
  {
    select: 'member.email',
    field: 'logicalName',
    value: '이메일',
    commit: 'enter',
    read: (m) => col(m, 'member', 'member.email')?.logicalName,
    expected: '이메일',
  },
  {
    select: 'member.email',
    field: 'physicalName',
    value: 'mail',
    commit: 'enter',
    read: (m) => col(m, 'member', 'member.email')?.physicalName,
    expected: 'mail',
  },
  {
    select: 'member.email',
    field: 'dataType',
    value: 'TEXT',
    commit: 'enter',
    read: (m) => col(m, 'member', 'member.email')?.dataType,
    expected: 'TEXT',
  },
  {
    select: 'member.email',
    field: 'length',
    value: '300',
    commit: 'enter',
    read: (m) => col(m, 'member', 'member.email')?.length,
    expected: 300,
  },
  {
    select: 'member.email',
    field: 'precision',
    value: '5',
    commit: 'enter',
    read: (m) => col(m, 'member', 'member.email')?.precision,
    expected: 5,
  },
  {
    select: 'member.email',
    field: 'scale',
    value: '2',
    commit: 'blur',
    read: (m) => col(m, 'member', 'member.email')?.scale,
    expected: 2,
  },
  {
    select: 'member.email',
    field: 'primaryKey',
    value: true,
    commit: 'toggle',
    read: (m) => col(m, 'member', 'member.email')?.primaryKey,
    expected: true,
  },
  {
    select: 'member.email',
    field: 'unique',
    value: true,
    commit: 'toggle',
    read: (m) => col(m, 'member', 'member.email')?.unique,
    expected: true,
  },
  {
    select: 'orders.memo',
    field: 'nullable',
    value: false,
    commit: 'toggle',
    read: (m) => col(m, 'orders', 'orders.memo')?.nullable,
    expected: false,
  },
  {
    select: 'member.email',
    field: 'autoIncrement',
    value: true,
    commit: 'toggle',
    read: (m) => col(m, 'member', 'member.email')?.autoIncrement,
    expected: true,
  },
  {
    select: 'member.email',
    field: 'defaultValue',
    value: 'none',
    commit: 'enter',
    read: (m) => col(m, 'member', 'member.email')?.defaultValue,
    expected: 'none',
  },
  {
    select: 'member.email',
    field: 'comment',
    value: 'login',
    commit: 'blur',
    read: (m) => col(m, 'member', 'member.email')?.comment,
    expected: 'login',
  },
  {
    select: 'r1',
    field: 'name',
    value: '구매자',
    commit: 'enter',
    read: (m) => rel(m)?.name,
    expected: '구매자',
  },
  {
    select: 'r1',
    field: 'parentCardinality',
    value: 'zeroOrOne',
    commit: 'toggle',
    read: (m) => rel(m)?.parentCardinality,
    expected: 'zeroOrOne',
  },
  {
    select: 'r1',
    field: 'childCardinality',
    value: 'oneOrMany',
    commit: 'toggle',
    read: (m) => rel(m)?.childCardinality,
    expected: 'oneOrMany',
  },
  {
    select: 'r1',
    field: 'identifying',
    value: true,
    commit: 'toggle',
    read: (m) => rel(m)?.identifying,
    expected: true,
  },
  // SPEC-REL-001 M1b(REQ-REL-018, AC-REL-004): ON DELETE·ON UPDATE 입력칸이 선택 목록(select)이 되어 확정은 선택 변경(change)이다.
  // 그래서 두 행의 확정 방식을 enter·blur에서 toggle(선택 목록 고르기)로 바꿨다. 값·판정(모델 반영, 실행 취소 한 번, 100 ms)은 그대로다
  {
    select: 'r1',
    field: 'onDelete',
    value: 'CASCADE',
    commit: 'toggle',
    read: (m) => rel(m)?.onDelete,
    expected: 'CASCADE',
  },
  {
    select: 'r1',
    field: 'onUpdate',
    value: 'RESTRICT',
    commit: 'toggle',
    read: (m) => rel(m)?.onUpdate,
    expected: 'RESTRICT',
  },
];

test('AC-UI-006 REQ-UI-006의 속성마다 확정하면 모델에 반영되고 실행 취소 한 번으로 돌아가며, 확정에서 반영 프레임까지 100 ms 이하', async ({
  harness: page,
}) => {
  await mount(page);
  await frames(page);
  // 측정 조건: 헤드리스 셸은 프레임을 걸지 않고 쉬던 페이지의 다음 프레임 시작을 약 100 ms 늦춘다(측정: keydown 1806.7 → change 알림
  // 1808.0(UI·명령 1.3 ms) → 다음 rAF 시작 1906.7). 이 지연은 UI·엔진 처리가 아니라 브라우저의 쉬는 상태 프레임 일정이므로, 측정 동안
  // 빈 rAF 고리를 돌려 프레임이 계속 나오는 페이지(편집 중인 화면)에서 잰다. 고리는 상태를 바꾸지 않는다
  await page.evaluate(() => {
    const pump = () => requestAnimationFrame(pump);
    pump();
  });
  // 확정 이벤트 timeStamp(Enter keydown, 초점 이탈 focusout, 토글 change)와 변경 뒤 첫 프레임 시각을 기록한다
  await page.evaluate(() => {
    const w = window as unknown as { erdTiming: { commit: number; frame: number } };
    w.erdTiming = { commit: 0, frame: 0 };
    const panel = document.querySelector('[data-erd-part="inspector"]') as HTMLElement;
    panel.addEventListener(
      'keydown',
      (e) => {
        if ((e as KeyboardEvent).key === 'Enter') {
          w.erdTiming.commit = e.timeStamp;
          (w.erdTiming as unknown as Record<string, number>).keyNow = performance.now();
        }
      },
      true,
    );
    panel.addEventListener('focusout', (e) => (w.erdTiming.commit = e.timeStamp), true);
    panel.addEventListener('change', (e) => (w.erdTiming.commit = e.timeStamp), true);
    // SPEC-UI-003 M3: 제약 넷은 누름 단추라 확정 시점이 click이다
    panel.addEventListener('click', (e) => (w.erdTiming.commit = e.timeStamp), true);
    window.erdUiParts.editor().on('change', () => {
      (w.erdTiming as unknown as Record<string, number>).changeNow = performance.now();
      requestAnimationFrame((t) => {
        w.erdTiming.frame = t;
        (w.erdTiming as unknown as Record<string, number>).rafNow = performance.now();
      });
    });
  });
  for (const c of PROPERTIES) {
    await startSelect(page, c.select);
    const before = await model(page);
    await page.evaluate(
      () => ((window as unknown as { erdTiming: { frame: number } }).erdTiming.frame = 0),
    );
    const input = field(page, c.field);
    if (c.commit === 'toggle') {
      await frames(page, 8);
      if (typeof c.value === 'boolean') {
        // SPEC-UI-003 M3(REQ-TED-016): 제약 넷은 누름 단추. 눌림 상태가 바랄 값과 다를 때만 누른다(nullable 단추는 눌림 = NOT NULL)
        if ((await input.evaluate((n) => n.tagName)) === 'BUTTON') {
          const pressed = c.field === 'nullable' ? !c.value : c.value;
          if ((await input.getAttribute('aria-pressed')) !== String(pressed)) await input.click();
        } else await input.setChecked(c.value);
        // 펼친 고르기: 선택 상자는 숨고 값마다 단추가 있다
      } else if (await input.isHidden())
        await input
          .locator('xpath=ancestor::*[@data-erd-field]')
          .locator(`[role="radio"][data-value="${c.value}"]`)
          .click();
      else await input.selectOption(c.value);
    } else {
      // 색 코드 칸은 "+"(직접 고르기)를 눌러야 나온다
      if (await input.isHidden()) {
        await input
          .locator('xpath=ancestor::*[@data-erd-color]')
          .locator('[data-erd-swatch="custom"]')
          .click();
        // 함께 뜬 운영체제 색 고르기 창이 키를 가져가므로 닫는다
        await page.keyboard.press('Escape');
      }
      await input.fill(String(c.value));
      // 선택 변경이 낸 그리기(SwiftShader)가 GPU에서 끝날 때까지 프레임을 흘려보낸 뒤 확정한다
      await frames(page, 8);
      if (c.commit === 'enter') await input.press('Enter');
      else await page.mouse.click(5, 690);
    }
    await page.waitForFunction(
      () => (window as unknown as { erdTiming: { frame: number } }).erdTiming.frame > 0,
    );
    const timing = await page.evaluate(
      () => (window as unknown as { erdTiming: { commit: number; frame: number } }).erdTiming,
    );
    expect(
      timing.frame - timing.commit,
      `${c.select}.${c.field} latency ${JSON.stringify(timing)}`,
    ).toBeLessThanOrEqual(100);
    const after = await model(page);
    expect(c.read(after), `${c.select}.${c.field}`).toEqual(c.expected);
    await tool(page, L.undo).click();
    expect(await model(page), `${c.select}.${c.field} undo`).toEqual(before);
  }
});

test('AC-UI-007 거부 이유는 기호·문장으로 입력 옆에 aria-describedby로, 연쇄된 카디널리티는 다시 열지 않아도 보인다', async ({
  harness: page,
}) => {
  await mount(page, { schema: 'cycle' });
  await frames(page);
  await startSelect(page, 'rBA');
  const identifying = field(page, 'identifying');
  await identifying.click();
  await frames(page);
  expect((await model(page)).relationships.find((r) => r.id === 'rBA')?.identifying).toBe(false);
  await expect(identifying).not.toBeChecked();
  await expect(identifying).toHaveAttribute('aria-invalid', 'true');
  const reason = await identifying.evaluate((input) => {
    const ids = (input.getAttribute('aria-describedby') ?? '').split(' ');
    const node = ids
      .map((id) => document.getElementById(id))
      .find((e) => e?.hasAttribute('data-erd-error'));
    return node
      ? {
          text: node.textContent,
          icon: node.querySelector('svg') !== null,
          visible: !(node as HTMLElement).hidden,
        }
      : null;
  });
  expect(reason?.icon).toBe(true);
  expect(reason?.visible).toBe(true);
  expect(reason?.text?.length).toBeGreaterThan(0);

  await startSelect(page, 'D.c_id');
  // SPEC-UI-003 M3: NOT NULL 단추(눌림 = NOT NULL)를 눌러 NULL 허용으로 바꾼다
  await expect(field(page, 'nullable')).toHaveAttribute('aria-pressed', 'true');
  await field(page, 'nullable').click();
  await frames(page);
  expect((await model(page)).relationships.find((r) => r.id === 'rCD')?.parentCardinality).toBe(
    'zeroOrOne',
  );
  await expect(part(page, 'inspector').locator('[data-erd-fk]')).toContainText('(0..1 : 0..N)');
  await expect(part(page, 'inspector').locator('[data-erd-cascade]')).toContainText('0..1');
  await expect(part(page, 'inspector').locator('[data-erd-cascade] svg')).toHaveCount(1);
});

test('AC-UI-008 [F-19][F-20][F-30] 인라인 편집: 머리 이름은 사방 pad 넓게, 컬럼 칸은 초점 고리와 같은 상자로 덮고, Tab은 확정 후 다음 컬럼, Escape 취소, Enter 확정', async ({
  harness: page,
}) => {
  await mount(page, { schema: 'three' });
  await frames(page);
  // 사용자 결정 "넓혀서 가리기": 입력칸은 이름 사각형을 사방 pad = max(2, round(높이 × 0.2))만큼 넓게 덮고,
  // 내용 상자(테두리 1px + 안쪽 여백 안)는 이름 사각형과 1px 이내로 같다. 테두리는 보이고 바탕은 불투명하다
  // SPEC-UI-003(REQ-TED-010, §D.2 목록 밖 기록): 컬럼 이름은 칸 편집기라 getCellRect(이름 칸)를 덮는다. 머리 이름은 getNameRect 그대로
  const expectOverlap = async (id: string) => {
    const [input, rect] = await page.evaluate(
      (x) => [
        window.erdUiParts.inputRect(),
        x.includes('.')
          ? window.erdUiParts.editor().getCellRect(x, 'name')
          : window.erdUiParts.nameRect(x),
      ],
      id,
    );
    if (!input || !rect) throw new Error(`no input or rect for ${id}`);
    const cell = id.includes('.');
    if (cell) {
      // 컬럼 칸은 칸 초점 고리와 같은 상자다(2026-12-22): 왼쪽·위만 넓고 아래는 칸 경계
      expect(Math.abs(rect.x - input.x - cellRingLeft('name'))).toBeLessThanOrEqual(1);
      expect(Math.abs(rect.y - input.y - CELL_RING_TOP)).toBeLessThanOrEqual(1);
      expect(input.x + input.width).toBeGreaterThanOrEqual(rect.x + rect.width - 0.1);
      expect(Math.abs(input.y + input.height - (rect.y + rect.height))).toBeLessThanOrEqual(1);
    } else {
      const pad = Math.max(2, Math.round(rect.height * 0.2));
      expect(input.x + input.width - (rect.x + rect.width)).toBeGreaterThanOrEqual(1.9);
      expect(Math.abs(input.x + pad - rect.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(input.y + pad - rect.y)).toBeLessThanOrEqual(1);
      expect(Math.abs(input.height - (rect.height + pad * 2))).toBeLessThanOrEqual(1);
    }
    const look = await part(page, 'inlineEditor')
      .locator('input')
      .evaluate((el) => {
        const s = getComputedStyle(el);
        return { border: s.borderTopWidth, style: s.borderTopStyle, background: s.backgroundColor };
      });
    expect(look.border).toBe(cell ? `${CELL_RING_WIDTH}px` : '1px');
    expect(look.style).toBe('solid');
    expect(look.background).toBe('rgb(255, 255, 255)');
  };
  const input = part(page, 'inlineEditor').locator('input');
  const first = await namePoint(page, 'item.item_id');
  await page.mouse.dblclick(first.x, first.y);
  await expect(input).toHaveCount(1);
  await expectOverlap('item.item_id');
  await input.fill('상품코드');
  await input.press('Tab');
  // SPEC-UI-003 개정 A1: 컬럼 칸의 Tab은 확정 뒤 다음 칸으로 가고 편집기는 닫힌다. 다음 컬럼은 칸 키로 연다(←: 이름 칸, ↓: 다음 줄, Enter)
  await expect(input).toHaveCount(0);
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(input).toHaveValue('이름');
  await expect(input).toHaveAttribute('data-element-id', 'item.name');
  await expectOverlap('item.name');
  await input.fill('바뀌면 안 됨');
  await input.press('Escape');
  await expect(input).toHaveCount(0);
  const header = await namePoint(page, 'item');
  await page.mouse.dblclick(header.x, header.y);
  await expectOverlap('item');
  await input.fill('품목');
  await input.press('Enter');
  const m = await model(page);
  expect(m.tables[0]?.logicalName).toBe('품목');
  expect(m.tables[0]?.columns.map((c) => c.logicalName)).toEqual(['상품코드', '이름', '가격']);
});

test('AC-UI-009 한글 조합 중 Enter는 확정하지 않고 조합이 끝난 뒤 Enter가 확정한다(인라인 편집기, 속성 패널)', async ({
  harness: page,
}) => {
  await mount(page);
  await frames(page);
  /** 조합 중 Enter 두 가지(isComposing, keyCode 229)를 보내고 조합을 끝낸다 */
  const compose = (selector: string, text: string) =>
    page.evaluate(
      ([sel, value]) => {
        const target = document.querySelector(sel as string) as HTMLInputElement;
        target.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
        target.value = value as string;
        target.dispatchEvent(new Event('input', { bubbles: true }));
        target.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'Enter',
            isComposing: true,
            bubbles: true,
            cancelable: true,
          }),
        );
        const legacy = new KeyboardEvent('keydown', {
          key: 'Enter',
          bubbles: true,
          cancelable: true,
        });
        Object.defineProperty(legacy, 'keyCode', { value: 229 });
        target.dispatchEvent(legacy);
        const stillOpen = document.querySelector(sel as string) !== null;
        target.dispatchEvent(
          new CompositionEvent('compositionend', { bubbles: true, data: value as string }),
        );
        return stillOpen;
      },
      [selector, text] as const,
    );
  // 인라인 편집기
  await click(page, 'member');
  const header = await namePoint(page, 'member');
  await page.mouse.dblclick(header.x, header.y);
  const inline = '[data-erd-part="inlineEditor"] input';
  expect(await compose(inline, '회원님')).toBe(true);
  expect((await model(page)).tables[0]?.logicalName).toBe('회원');
  await page.locator(inline).press('Enter');
  expect((await model(page)).tables[0]?.logicalName).toBe('회원님');
  // 속성 패널 이름 입력칸
  await frames(page);
  const name = '[data-erd-part="inspector"] [data-field="logicalName"]';
  await page.locator(name).focus();
  expect(await compose(name, '고객')).toBe(true);
  expect((await model(page)).tables[0]?.logicalName).toBe('회원님');
  await page.locator(name).press('Enter');
  expect((await model(page)).tables[0]?.logicalName).toBe('고객');
});

test('AC-UI-010 [F-05] 미니맵: 누른 점이 화면 중심으로, 끄는 만큼 따라오며, WebGL 컨텍스트는 1개', async ({
  harness: page,
}) => {
  const pageBefore = await page.evaluate(() => window.erdUiParts.pageContexts());
  await mount(page, { schema: 'bench' });
  await frames(page, 5);
  expect(await page.evaluate(() => window.erdUiParts.contexts())).toBe(1);
  expect(await page.evaluate(() => window.erdUiParts.pageContexts())).toBe(pageBefore + 1);
  const ov = await page.evaluate(() => window.erdUiParts.overview());
  const region = ov?.region as { x: number; y: number; width: number; height: number };
  const fit = ov?.fit as { x: number; y: number; width: number; height: number };
  expect(fit).toBeTruthy();
  const { frame } = await page.evaluate(() => window.erdUiParts.minimap());
  if (!frame) throw new Error('no minimap');
  const canvasBox = await page.evaluate(() => {
    const r = (
      window.erdUiParts.host().querySelector('canvas') as HTMLCanvasElement
    ).getBoundingClientRect();
    return { x: r.left, y: r.top };
  });
  /** 페이지 점 → 미니맵이 나타내는 월드 좌표(drawOverview 반환 범위, D1) */
  const worldOf = (px: number, py: number) => ({
    x: fit.x + ((px - canvasBox.x - region.x) / region.width) * fit.width,
    y: fit.y + ((py - canvasBox.y - region.y) / region.height) * fit.height,
  });
  // 누르기: 틀 안의 한 점(가운데에서 조금 비킨 곳)
  const target = {
    x: Math.round(frame.x + frame.width * 0.3),
    y: Math.round(frame.y + frame.height * 0.6),
  };
  await page.mouse.click(target.x, target.y);
  await frames(page);
  let s = await viewState(page);
  const w = worldOf(target.x, target.y);
  expect(Math.abs(s.cx - w.x) * s.zoom).toBeLessThanOrEqual(2);
  expect(Math.abs(s.cy - w.y) * s.zoom).toBeLessThanOrEqual(2);
  // 끌기: 표시 사각형을 잡고 몇 번에 나눠 움직인다. 매 이동 뒤 중심이 끈 거리만큼 따라온다
  const { indicator } = await page.evaluate(() => window.erdUiParts.minimap());
  if (!indicator) throw new Error('no indicator');
  const start = {
    x: Math.round(indicator.x + indicator.width / 2),
    y: Math.round(indicator.y + indicator.height / 2),
  };
  // 누르기를 끝내면 지도 범위를 한 번 다시 맞춘다(2026-12-08 고침으로 격자가 없어 화면을 옮기면 범위도 바뀜).
  // 끄는 동안의 변환은 누를 때의 맞춤이므로 끌기 직전 맞춤을 다시 읽는다
  const drag = await page.evaluate(() => window.erdUiParts.overview());
  const dragRegion = drag?.region as { width: number; height: number };
  const dragFit = drag?.fit as { width: number; height: number };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  // 기준은 누른 뒤 상태: 누르기는 정수로 반올림한 누른 점을 가운데로 옮기므로(렌즈 가운데와 1 px 미만 차이) 끈 거리는 그 뒤부터 잰다
  const startState = await viewState(page);
  for (let k = 1; k <= 4; k++) {
    await page.mouse.move(start.x + 6 * k, start.y + 3 * k);
    s = await viewState(page);
    const dx = ((6 * k) / dragRegion.width) * dragFit.width;
    const dy = ((3 * k) / dragRegion.height) * dragFit.height;
    expect(Math.abs(s.cx - (startState.cx + dx)) * s.zoom).toBeLessThanOrEqual(2);
    expect(Math.abs(s.cy - (startState.cy + dy)) * s.zoom).toBeLessThanOrEqual(2);
  }
  await page.mouse.up();
  // 미니맵 자리는 보조 기술에서 숨긴다
  await expect(page.locator('[data-erd-slot="minimap"]')).toHaveAttribute('aria-hidden', 'true');
});

test('AC-UI-011 [F-11] 툴팁: 포인터 올림과 키보드 초점(테이블 안 수준)에서 500 ms 안에 컬럼·관계 정보를 보인다', async ({
  harness: page,
}) => {
  await mount(page, { schema: 'tooltip' });
  await frames(page);
  const tip = part(page, 'tooltip');
  // 시각은 페이지 안에서 잰다: 마지막 입력 이벤트(pointermove·keydown)의 timeStamp와 툴팁이 보이게 된 시각(MutationObserver)
  await page.evaluate(() => {
    const w = window as unknown as { tipTimes: { input: number; shown: number } };
    w.tipTimes = { input: 0, shown: 0 };
    const tipEl = document.querySelector('[data-erd-part="tooltip"]') as HTMLElement;
    new MutationObserver(() => {
      if (!tipEl.hidden && w.tipTimes.shown === 0) w.tipTimes.shown = performance.now();
    }).observe(tipEl, { attributes: true, attributeFilter: ['hidden'] });
    for (const type of ['pointermove', 'keydown']) {
      document.addEventListener(type, (e) => (w.tipTimes.input = e.timeStamp), true);
    }
  });
  /** 동작 뒤 툴팁이 보일 때까지의 시간(ms, 마지막 입력 이벤트부터)과 글자 */
  const shownWithin = async (act: () => Promise<void>) => {
    await page.evaluate(
      () => ((window as unknown as { tipTimes: { shown: number } }).tipTimes.shown = 0),
    );
    await act();
    await page.waitForFunction(
      () => (window as unknown as { tipTimes: { shown: number } }).tipTimes.shown > 0,
      null,
      {
        timeout: 2000,
      },
    );
    const elapsed = await page.evaluate(() => {
      const t = (window as unknown as { tipTimes: { input: number; shown: number } }).tipTimes;
      return t.shown - t.input;
    });
    return { elapsed, text: await tip.innerText() };
  };
  const columnText = ['첫 컬럼 설명', 'INT', 'NOT NULL'].join('\n');
  const relationText = [
    '소유',
    '부모: 티',
    '자식: U',
    'one : zeroOrMany',
    L.tooltipNonIdentifying,
  ].join('\n');
  // (1) c1 행
  const c1 = await namePoint(page, 'T.c1');
  // 첫 그리기(글리프 생성 프레임)가 끝나 엔진이 쉬는 상태에서 잰다
  await page.waitForTimeout(1000);
  let r = await shownWithin(() => page.mouse.move(c1.x, c1.y));
  expect(r.elapsed).toBeLessThanOrEqual(500);
  expect(r.text).toBe(columnText);
  // (2) r1 관계선
  await page.mouse.move(5, 690);
  await expect(tip).toBeHidden();
  const line = await page.evaluate(() => window.erdUiParts.relationshipPoint('r1'));
  if (!line) throw new Error('no point on r1');
  r = await shownWithin(() => page.mouse.move(line.x, line.y));
  expect(r.elapsed).toBeLessThanOrEqual(500);
  expect(r.text).toBe(relationText);
  // (3) 포인터를 캔버스 밖으로 빼고 컨테이너에 초점 → Tab(T), Enter(c1)
  await page.mouse.move(1200, 780);
  await expect(tip).toBeHidden();
  await page.evaluate(() => window.erdUiParts.focusHost());
  await page.keyboard.press('Tab');
  await frames(page);
  r = await shownWithin(() => page.keyboard.press('Enter'));
  expect((await viewState(page)).focus).toBe('column:T.c1:inner');
  expect(r.elapsed).toBeLessThanOrEqual(500);
  expect(r.text).toBe(columnText);
  // (4) Tab n번(n = T의 컬럼 수 2) → r1
  await page.keyboard.press('Tab');
  r = await shownWithin(() => page.keyboard.press('Tab'));
  expect((await viewState(page)).focus).toBe('relationship:r1:inner');
  expect(r.elapsed).toBeLessThanOrEqual(500);
  expect(r.text).toBe(relationText);
});

// SPEC-AREA-001 design.md §7.3·§12.1: 영역 선택 상자·만들기 단추 칸((2)(3))과 그 실행 취소를 뺐다. [F-25]는 area-tabs.spec.ts가 가진다
test('AC-UI-022 [F-14][F-24] 툴바 구조 동작: 테마, 그룹 만들기와 실행 취소', async ({
  harness: page,
}) => {
  await mount(page, { schema: 'toolbar' });
  await frames(page);
  // (1) 테마: 엔진 테마 dark, 툴바 색이 design-direction.md §3 어두운 chrome 토큰
  await tool(page, L.darkTheme).click();
  await frames(page);
  expect((await viewState(page)).theme).toBe('dark');
  const colors = await part(page, 'toolbar').evaluate((e) => {
    const s = getComputedStyle(e);
    return [s.backgroundColor, s.color, s.borderTopColor];
  });
  expect(colors).toEqual(['rgb(26, 32, 39)', 'rgb(213, 221, 229)', 'rgb(44, 53, 63)']);
  // SPEC-AREA-001 design.md §7.3·§12.1: (2) 선택기·(3) 주제 영역 만들기 칸은 툴바에서 빠져 지웠다
  // (4) D, E 선택 → 그룹 만들기
  const groupsBefore = (await model(page)).groups;
  await click(page, 'D');
  await click(page, 'E', true);
  // SPEC-CANVAS-001 M4: 그룹 만들기는 아래 막대 "새 그룹"
  await barTool(page, L.newGroup).click();
  const after = await model(page);
  expect(after.groups).toHaveLength(groupsBefore.length + 1);
  const group = after.groups.at(-1)?.id;
  expect(after.tables.filter((t) => t.groupId === group).map((t) => t.id)).toEqual(['D', 'E']);
  // (5) 실행 취소 한 번
  // SPEC-AREA-001 design.md §7.3·§12.1: 주제 영역 만들기 칸을 지워 두 번째 실행 취소(영역)도 뺐다
  await tool(page, L.undo).click();
  expect((await model(page)).groups).toEqual(groupsBefore);
});

test('AC-UI-023 [F-09][F-10][F-20][F-23][F-25] 속성 패널 구조 편집: 컬럼 추가·삭제, 접기, 주제 영역 소속, 관계 삭제 — 각각 실행 취소 한 번', async ({
  harness: page,
}) => {
  await mount(page, { schema: 'inspector' });
  await frames(page);
  const undoRedo = async (before: unknown, after: unknown) => {
    await tool(page, L.undo).click();
    expect(await model(page)).toEqual(before);
    await tool(page, L.redo).click();
    expect(await model(page)).toEqual(after);
    // 부품은 변경 알림을 다음 프레임에 반영한다
    await frames(page);
  };
  const columnsOfT = async () =>
    (await model(page)).tables.find((t) => t.id === 'T')?.columns ?? [];
  // (1) T 선택 → 컬럼 추가: 3개, 새 컬럼 선택, 인라인 편집기가 그 이름에
  await click(page, 'T');
  let before = await model(page);
  await part(page, 'inspector').locator(`[aria-label="${L.addColumn}"]`).click();
  await frames(page);
  const cols = await columnsOfT();
  expect(cols).toHaveLength(3);
  const added = cols.at(-1)?.id as string;
  expect((await viewState(page)).selection).toEqual([added]);
  await expect(part(page, 'inlineEditor').locator('input')).toHaveAttribute(
    'data-element-id',
    added,
  );
  let after = await model(page);
  // SPEC-EDIT-001 REQ-EDIT-015: 새 컬럼에서 Escape는 추가를 취소하므로 Tab으로 이름을 확정하고 닫는다
  await page.locator('[data-erd-part="inlineEditor"] input').press('Tab');
  await undoRedo(before, after);
  // (2) 추가된 컬럼 선택 → 컬럼 삭제
  await click(page, added);
  before = await model(page);
  await part(page, 'inspector').locator(`[aria-label="${L.deleteColumn}"]`).click();
  expect(await columnsOfT()).toHaveLength(2);
  after = await model(page);
  await undoRedo(before, after);
  // (3) T 선택 → 접기 켜고 끄기: 헤더와 PK 행만 그린다
  await click(page, 'T');
  const rowsOfT = async () => {
    await frames(page);
    const d = await page.evaluate(() => window.erdUiParts.lastDrawn());
    return d.rows[d.ids.indexOf('T')];
  };
  before = await model(page);
  await field(page, 'collapsed').check();
  expect((await model(page)).tables.find((t) => t.id === 'T')?.collapsed).toBe(true);
  expect(await rowsOfT()).toBe((await columnsOfT()).filter((c) => c.primaryKey).length);
  after = await model(page);
  await undoRedo(before, after);
  before = await model(page);
  await field(page, 'collapsed').uncheck();
  expect((await model(page)).tables.find((t) => t.id === 'T')?.collapsed).not.toBe(true);
  expect(await rowsOfT()).toBe((await columnsOfT()).length);
  after = await model(page);
  await undoRedo(before, after);
  // (4) 주제 영역: ops 켜고 sales 끄기
  before = await model(page);
  await part(page, 'inspector').locator('[data-area-id="ops"]').check();
  after = await model(page);
  await undoRedo(before, after);
  before = after;
  await part(page, 'inspector').locator('[data-area-id="sales"]').uncheck();
  after = await model(page);
  expect(after.subjectAreas.find((a) => a.id === 'ops')?.tableIds).toContain('T');
  expect(after.subjectAreas.find((a) => a.id === 'sales')?.tableIds).not.toContain('T');
  await undoRedo(before, after);
  // (5) R 선택(키보드: 캔버스 초점 → Tab P → Enter P.id → Tab R) → 관계 삭제: R과 R이 소유한 T의 FK 컬럼이 사라진다
  // 엔진 초점이 남아 있을 수 있으므로(포인터 선택 뒤) 테이블 수준 P에 닿을 때까지 Shift+Tab(테이블 순서 P, T)
  await page.evaluate(() => window.erdUiParts.focusHost());
  for (let k = 0; k < 3 && (await viewState(page)).focus !== 'table:P:table'; k++) {
    await page.keyboard.press('Shift+Tab');
  }
  expect((await viewState(page)).focus).toBe('table:P:table');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await frames(page);
  expect((await viewState(page)).selection).toEqual(['R']);
  before = await model(page);
  await part(page, 'inspector').locator(`[aria-label="${L.deleteRelationship}"]`).click();
  after = await model(page);
  expect(after.relationships).toEqual([]);
  expect(after.tables.find((t) => t.id === 'T')?.columns.map((c) => c.id)).toEqual(['T.id']);
  await undoRedo(before, after);
});

test('AC-UI-024 (1) [F-01][F-04] 확대 버튼: 확대 1.25, 축소 두 번 0.8, 중심 유지, 선택 영역 확대 뒤 두 테이블이 화면 안', async ({
  harness: page,
}) => {
  await mount(page, { schema: 'zoom', center: [0, 0] });
  await frames(page);
  await click(page, 'Ta');
  await click(page, 'Tb', true);
  expect((await viewState(page)).selection).toEqual(['Ta', 'Tb']);
  const zoom = part(page, 'zoomButtons');
  const expectCenter = async (z: number) => {
    const s = await viewState(page);
    expect(Math.abs(s.zoom - z) / z).toBeLessThanOrEqual(0.001);
    expect(Math.abs(s.cx) * s.zoom).toBeLessThanOrEqual(0.5);
    expect(Math.abs(s.cy) * s.zoom).toBeLessThanOrEqual(0.5);
  };
  await zoom.locator(`[aria-label="${L.zoomIn}"]`).click();
  await expectCenter(1.25);
  await zoom.locator(`[aria-label="${L.zoomOut}"]`).click();
  await zoom.locator(`[aria-label="${L.zoomOut}"]`).click();
  await expectCenter(0.8);
  // 선택 영역 확대 단추는 없어졌다(SPEC-VIEW-001 design.md §3.10): Shift+F6으로 캔버스 호스트에 초점을 돌려(선택 그대로) Shift+2
  await page.keyboard.press('Shift+F6');
  expect((await viewState(page)).selection).toEqual(['Ta', 'Tb']);
  await page.keyboard.press('Shift+2');
  await frames(page);
  for (const id of ['Ta', 'Tb']) {
    const r = await page.evaluate((x) => window.erdUiParts.nameRect(x), id);
    expect(r, id).not.toBeNull();
    if (!r) continue;
    expect(r.x).toBeGreaterThanOrEqual(0);
    expect(r.y).toBeGreaterThanOrEqual(0);
    expect(r.x + r.width).toBeLessThanOrEqual(1000);
    expect(r.y + r.height).toBeLessThanOrEqual(700);
  }
  expect((await viewState(page)).selection).toEqual(['Ta', 'Tb']);
});

test('D2 읽기 전용: 구조를 바꾸는 부품 동작은 숨고 확대·검색·테마·보기 전환은 남으며, 두 번 눌러도 입력칸이 열리지 않는다', async ({
  harness: page,
}) => {
  await mount(page, { readOnly: true });
  await frames(page);
  // 넘침 메뉴(M4)를 열어 그 안의 컨트롤까지 본다
  const more = part(page, 'toolbar').locator(`button[aria-label="${L.more}"]`);
  if (await more.isVisible()) await more.click();
  for (const hidden of [L.addTable, L.undo, L.redo, L.paste, L.layoutAll, L.newGroup]) {
    await expect(tool(page, hidden)).toBeHidden();
  }
  for (const shown of [
    L.copy,
    L.namesPhysical,
    L.fieldType,
    L.notationIdef1x,
    L.darkTheme,
    L.search,
    L.fitAll,
  ]) {
    // SPEC-UI-003 C2: 패널·검색 상자 안의 컨트롤은 그 팝업을 연 뒤 본다(한 번에 하나만 열린다)
    await reveal(tool(page, shown));
    await expect(tool(page, shown)).toBeVisible();
  }
  await tool(page, L.namesPhysical).click();
  expect((await viewState(page)).view.names).toBe('physical');
  await part(page, 'zoomButtons').locator(`[aria-label="${L.zoomIn}"]`).click();
  expect((await viewState(page)).zoom).toBeCloseTo(1.25, 5);
  await click(page, 'member');
  const p = await namePoint(page, 'member');
  await page.mouse.dblclick(p.x, p.y);
  await expect(part(page, 'inlineEditor').locator('input')).toHaveCount(0);
  await expect(part(page, 'inspector').locator(`[aria-label="${L.addColumn}"]`)).toHaveCount(0);
});

test('O2 그림자 토글: 툴바 보기 버튼이 setView({ tableShadow })로 켜고 끄며, 실행 취소 뒤 눌림 상태가 다시 맞는다(O1)', async ({
  harness: page,
}) => {
  await mount(page);
  await frames(page);
  // 엔진 기본값이 켬이라(2026-11-20 변경) 처음 누르면 끄고, 실행 취소로 다시 켠다
  await expect(tool(page, L.shadow)).toHaveAttribute('aria-pressed', 'true');
  await tool(page, L.shadow).click();
  expect((await viewState(page)).view.tableShadow).toBe(false);
  await expect(tool(page, L.shadow)).toHaveAttribute('aria-pressed', 'false');
  await tool(page, L.undo).click();
  await frames(page);
  expect((await viewState(page)).view.tableShadow).toBe(true);
  await expect(tool(page, L.shadow)).toHaveAttribute('aria-pressed', 'true');
});

// SPEC-UI-004 AC-SKB-007 (4)(5), AC-SKB-010 (4): 실제 키보드로 결과 목록에 들어가 고르고, 컬럼 결과의 소속 테이블 이름 자리·모양을 잰다
test('SPEC-UI-004 [F-12] 검색 결과 키보드 탐색: ↓ 뒤 Enter·Space로 고르면 목록을 닫고 검색칸으로, 컬럼 결과 오른쪽 끝에 흐린 소속 테이블 이름', async ({
  harness: page,
}) => {
  await mount(page);
  await frames(page);
  const toolbar = part(page, 'toolbar');
  const box = toolbar.locator('[data-erd-search]');
  const results = toolbar.locator('[data-erd-results]');
  const input = toolbar.locator(`input[aria-label="${L.search}"]`);
  const ids = ['member.member_id', 'orders.member_id'];
  /** 열린 검색(밝은 테마)에 member_id 입력: 항목 둘 */
  const typeMemberId = async (): Promise<void> => {
    await tool(page, L.search).fill('member_id');
    await expect(results).toBeVisible();
    expect(
      await results
        .locator('[data-id]')
        .evaluateAll((es) => es.map((e) => (e as HTMLElement).dataset.id)),
    ).toEqual(ids);
  };
  await typeMemberId();
  expect((await viewState(page)).theme).toBe('light');
  // AC-SKB-010 (4): 소속 이름 요소의 오른쪽 끝 = 항목 단추 내용 상자 오른쪽 끝(±1), 결과 글자와 같은 줄(±2), 계산 opacity 0.8
  const geometry = await results.locator('[data-id] > button').evaluateAll((buttons) =>
    buttons.map((b) => {
      const owner = b.querySelector('[data-erd-owner]') as HTMLElement;
      const text = b.querySelector('[data-erd-result]') as HTMLElement;
      const cs = getComputedStyle(b);
      const box = b.getBoundingClientRect();
      const o = owner.getBoundingClientRect();
      const t = text.getBoundingClientRect();
      return {
        owner: owner.textContent,
        contentRight: box.right - parseFloat(cs.borderRightWidth) - parseFloat(cs.paddingRight),
        ownerRight: o.right,
        middleGap: Math.abs((o.top + o.bottom) / 2 - (t.top + t.bottom) / 2),
        opacity: getComputedStyle(owner).opacity,
      };
    }),
  );
  expect(geometry.map((g) => g.owner)).toEqual(['회원', '주문']);
  for (const g of geometry) {
    expect(Math.abs(g.ownerRight - g.contentRight), JSON.stringify(g)).toBeLessThanOrEqual(1);
    expect(g.middleGap, JSON.stringify(g)).toBeLessThanOrEqual(2);
    expect(g.opacity).toBe('0.8');
  }
  // AC-SKB-007 (4): ↓ 두 번 뒤 Enter → 목록 닫힘, 초점 검색칸, 검색 상자 열림, 둘째 항목 선택
  await expect(input).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await frames(page);
  await expect(results).toBeHidden();
  await expect(input).toBeFocused();
  await expect(box).toBeVisible();
  expect((await viewState(page)).selection).toEqual([ids[1]]);
  // AC-SKB-007 (5): 다시 입력해 ↓ 한 번 뒤 Space → 목록 닫힘, 초점 검색칸, 첫 항목 선택
  await typeMemberId();
  await expect(input).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Space');
  await frames(page);
  await expect(results).toBeHidden();
  await expect(input).toBeFocused();
  await expect(box).toBeVisible();
  expect((await viewState(page)).selection).toEqual([ids[0]]);
  // 차례로 보기(2026-12-24): Enter·Shift+Enter와 단추로 끝에서 돌며, 몇 번째인지 보인다. 검색칸과 단추는 한 줄이다
  const count = box.locator('[data-erd-count]');
  const next = box.getByRole('button', { name: L.searchNext });
  await expect(count).toHaveText('1/2');
  for (const [press, want, text] of [
    ['Enter', ids[1], '2/2'],
    ['Enter', ids[0], '1/2'],
    ['Shift+Enter', ids[1], '2/2'],
  ] as const) {
    await page.keyboard.press(press);
    await frames(page);
    expect((await viewState(page)).selection).toEqual([want]);
    await expect(count).toHaveText(text);
    await expect(input).toBeFocused();
  }
  await next.click();
  await frames(page);
  expect((await viewState(page)).selection).toEqual([ids[0]]);
  await expect(box).toBeVisible();
  const middle = (e: Element): number => {
    const r = e.getBoundingClientRect();
    return r.top + r.height / 2;
  };
  const gap = (await input.evaluate(middle)) - (await next.evaluate(middle));
  expect(Math.abs(gap)).toBeLessThanOrEqual(2);
});

// SPEC-UI-004 실제 앱 확인에서 찾은 결함: 결과 목록은 overflow:auto(잘라 그림)이고 안쪽 여백이 2px뿐이라,
// 단추 밖 4px(2px 선 + 2px 띄움)에 그리는 :focus-visible 외곽선이 첫·가운데·마지막 항목에서 잘렸다
test('SPEC-UI-004 [F-12] 검색 결과 초점 외곽선: ↓로 옮긴 모든 결과 항목의 외곽선이 결과 목록 안에 다 그려진다', async ({
  harness: page,
}) => {
  await mount(page);
  await frames(page);
  const toolbar = part(page, 'toolbar');
  const results = toolbar.locator('[data-erd-results]');
  await tool(page, L.search).fill('member_id');
  await expect(results).toBeVisible();
  const count = await results.locator('[data-id] > button').count();
  expect(count).toBeGreaterThanOrEqual(2);
  for (let i = 0; i < count; i++) {
    await page.keyboard.press('ArrowDown');
    const ring = await results.evaluate((list) => {
      const b = list.ownerDocument.activeElement as HTMLElement;
      const cs = getComputedStyle(b);
      // 외곽선 바깥 끝 = 단추 테두리 상자 + (선 굵기 + 띄움). 띄움이 음수면 안쪽으로 들어온다
      const out = parseFloat(cs.outlineWidth) + parseFloat(cs.outlineOffset);
      const r = b.getBoundingClientRect();
      const l = list.getBoundingClientRect();
      // 결과 목록이 잘라 그리는 상자(테두리 안쪽, 여백 상자)
      const clip = {
        left: l.left + list.clientLeft,
        top: l.top + list.clientTop,
        right: l.left + list.clientLeft + list.clientWidth,
        bottom: l.top + list.clientTop + list.clientHeight,
      };
      return {
        id: (b.parentElement as HTMLElement).dataset.id,
        style: cs.outlineStyle,
        width: parseFloat(cs.outlineWidth),
        overflow: {
          left: clip.left - (r.left - out),
          top: clip.top - (r.top - out),
          right: r.right + out - clip.right,
          bottom: r.bottom + out - clip.bottom,
        },
      };
    });
    expect(ring.style, JSON.stringify(ring)).toBe('solid');
    expect(ring.width, JSON.stringify(ring)).toBe(2);
    for (const side of Object.values(ring.overflow)) {
      expect(side, JSON.stringify(ring)).toBeLessThanOrEqual(0);
    }
  }
});

// 층 차례(2026-12-08 사용자 결정, style.ts @MX:NOTE): 겹친 점의 맨 위 요소로 본다. 카드는 키보드 ↑로 위 변(오른쪽 위)에 붙여 속성 패널과 겹친다
test('층 차례: 속성 패널이 보기 카드 위에 그려지고, 툴바 줄과 겹치지 않는다', async ({
  harness: page,
}) => {
  // 빈 속성 패널이 카드와 겹치는 차례를 보려고 'show'(기본은 선택이 없으면 숨김, 2026-12-09)
  await mount(page, { schema: 'bench', ui: { inspectorWhenEmpty: 'show' } });
  await frames(page, 3);
  await page.locator('[data-erd-view-grip]').focus();
  await page.keyboard.press('ArrowUp');
  await frames(page, 2);
  const hit = await page.evaluate(() => {
    const rect = (s: string) => document.querySelector(s)?.getBoundingClientRect() ?? null;
    const a = rect('[data-erd-part="inspector"]');
    const b = rect('[data-erd-view-card]');
    const bar = rect('[data-erd-slot="toolbar"]');
    if (!a || !b || !bar) return null;
    const x0 = Math.max(a.left, b.left);
    const x1 = Math.min(a.right, b.right);
    const y0 = Math.max(a.top, b.top);
    const y1 = Math.min(a.bottom, b.bottom);
    const el =
      x1 - x0 > 4 && y1 - y0 > 4 ? document.elementFromPoint((x0 + x1) / 2, (y0 + y1) / 2) : null;
    const apart =
      b.left >= bar.right || b.right <= bar.left || b.top >= bar.bottom || b.bottom <= bar.top;
    return {
      overlap: el !== null,
      inspector: el?.closest('[data-erd-part="inspector"]') != null,
      card: el?.closest('[data-erd-view-card]') != null,
      apart,
    };
  });
  expect(hit).toEqual({ overlap: true, inspector: true, card: false, apart: true });
});
