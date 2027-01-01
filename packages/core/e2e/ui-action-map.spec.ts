// SPEC-UI-001 M3 — AC-UI-003 동작 대응표와 공개 API (REQ-UI-003, design.md §3 U-01~U-39).
// SPEC-DB-001 M3: 같은 방식으로 SPEC-DB-001 design.md §6.5의 U-40~U-42(대상 선택기·논리 타입 선택기·재정의 입력칸)도 돈다.
// SPEC-REL-001 sync: SPEC-REL-001 design.md §15의 U-43~U-54(캔버스 메뉴·R 관계 목록·속성 패널 관계 편집)도 돈다. 이 행들은 감시에
// "기록 구간의 변경 호출이 그 행의 호출 하나뿐"을 더한다(U-49는 뒤따르는 focusElement 하나 허용, 부품의 serialize 읽기는 세지 않는다).
// SPEC-UI-003 M4: SPEC-UI-003 design.md §9.1의 U-55~U-60(칸 편집기·"컬럼 추가" 줄·속성 패널 카드)도 돈다. 감시 조건은 U-01~U-42와 같다
// (U-57·U-60처럼 뒤따르는 focusElement·setViewport·setFocus가 있는 행은 §9.1 "호출이 둘인 조작"대로 허용한다).
// SPEC-UI-003 M5: U-61·U-62(컬럼 옆 도구). U-62의 API 쪽은 기록을 다시 부르지 않고(인자가 포인터 이벤트) 같은 줄 옆 점의 누름으로 부른다(actApi).
// SPEC-STYLE-001 M3: SPEC-STYLE-001 design.md §9.1의 U-63~U-67(꾸밈 팝업의 굵게·취소선·글자색·바탕색·꾸밈 지우기)도 돈다. 감시 조건은 U-61과 같다.
// SPEC-VIEW-001 M6: SPEC-VIEW-001 design.md §9.1의 U-68~U-71(확대 비율 단추, 미니맵 접기, 내용으로 돌아가기, 확대 막대 → 키)도 돈다.
// SPEC-CANVAS-001 design.md §9: U-86~U-109(캔버스 물건 메뉴, 편집 도구 막대, 글 편집 칸, 손잡이, 관계 잇기)도 돈다. 엔진이 받는 조작
// (U-100 Esc, U-103·U-104 손잡이 끌기, U-109 관계 잇기 누름)은 감시 대상이 아니고 API 쪽은 행의 함수를 UI 쪽 결과 값으로 부른다(U-39 선례).
// 도구 행의 화면 상태는 getTool() 값까지 비교한다.
// 행마다 새 에디터 두 개(왼쪽 UI 쪽: 감시 + mountUi, 오른쪽 API 쪽: 내장 UI 없음)를 S0으로 만든다(support/ui-m3-harness.ts).
// 순서: 시작 상태 맞추기 → 실행 전 읽기 → UI 쪽 조작 → API 쪽에서 감시 기록과 같은 순서·인자로 그 행의 함수 호출(U-39는 행에 적힌 인자)
// → 실행 뒤 읽기. 행 목록·함수·명령·인자·종류·관찰 경로는 scripts/ui-tables/action-map.json(design.md §3에서 만든 데이터)을 읽는다.
// 구현과 대응표 명령 이름이 다른 행(SPEC-CORE-001 명령 이름 기준): deleteColumn → removeColumn, deleteRelationship → removeRelationship,
// setSubjectAreaTables → updateSubjectArea, addGroup은 소속 변경과 함께 batch 명령 하나 안에 있다(progress.md §E.2 M3 가정).
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { CELL_RING_TOP, cellRingLeft } from '../src/interaction/cell-ring.js';
import { LABELS as L } from '../src/ui/labels.js';
import { groupSchema } from '../test/support/group-schema.js';
import { expect, test } from './support/fixtures.js';
import { openImport, revealing } from './support/toolbar-overflow.js';
import type { ViewState } from './support/ui-m3-harness.js';

interface ActionRow {
  id: string;
  part: string;
  function: string;
  command: string | null;
  literalArgs: unknown[] | null;
  kind: 'change' | 'read';
  observePath: 'serialization' | 'viewState' | 'focusId' | 'domValue' | 'framePixels' | 'clipboard';
  monitored: boolean;
}
const ROWS = (
  JSON.parse(
    readFileSync(new URL('../../../scripts/ui-tables/action-map.json', import.meta.url), 'utf8'),
  ) as {
    rows: ActionRow[];
  }
).rows;

/** 대응표 명령 이름 → SPEC-CORE-001 명령 이름(구현) */
const COMMAND_ALIAS: Record<string, string> = {
  deleteColumn: 'removeColumn',
  deleteRelationship: 'removeRelationship',
  setSubjectAreaTables: 'updateSubjectArea',
};
/**
 * 변경 호출로 세는 공개 API 함수: 대응표에서 종류가 "변경"인 행의 함수. 부품이 메뉴·목록·패널을 그리려고 부르는 serialize('json')·
 * getSelection 같은 읽기 호출은 여기에 없으므로 세지 않는다(SPEC-REL-001 design.md §15 "메뉴와 목록 열기")
 */
const CHANGE_FUNCTIONS = new Set(ROWS.filter((r) => r.kind === 'change').map((r) => r.function));
/** SPEC-REL-001 design.md §15 행: 기록 구간의 변경 호출이 그 행의 호출 하나(+ FOLLOW_UPS)뿐인지도 본다. 앞 행들의 감시 조건은 그대로다 */
const REL_ROWS = new Set(Array.from({ length: 12 }, (_, i) => `U-${43 + i}`));
/** §15 "호출이 둘인 조작": U-49는 execute(addRelationship) 뒤에 새 관계를 고르는 focusElement 하나가 뒤따른다(REQ-REL-017) */
const FOLLOW_UPS: Record<string, string[]> = { 'U-49': ['focusElement'] };
/** 기록된 명령 이름(batch는 안의 명령까지) */
const commandNames = (command: unknown): string[] => {
  const c = command as { type: string; commands?: unknown[] };
  return [c.type, ...(c.commands ?? []).flatMap(commandNames)];
};

test.use({
  viewport: { width: 2080, height: 760 },
  permissions: ['clipboard-read', 'clipboard-write'],
});

const frames = (page: Page, n = 3) =>
  page.evaluate(async (count) => {
    for (let k = 0; k < count; k++) await new Promise((r) => requestAnimationFrame(() => r(null)));
  }, n);
const ui = (page: Page) => page.locator('body > div').first();
const part = (page: Page, name: string) => ui(page).locator(`[data-erd-part="${name}"]`);
const tool = (page: Page, label: string) =>
  revealing(part(page, 'toolbar').locator(`[aria-label="${label}"]`));
/** 아래 편집 도구 막대 단추(SPEC-CANVAS-001 M4: U-01 테이블 추가·U-20 그룹 만들기가 툴바에서 막대로 옮겨 감) */
const barTool = (page: Page, label: string) =>
  part(page, 'editTools').locator(`[aria-label="${label}"]`);
const both = (page: Page, name: string, ...args: unknown[]) =>
  page.evaluate(([n, a]) => window.erdUiMap.both(n as string, ...(a as unknown[])), [
    name,
    args,
  ] as const);
const select = (page: Page, id: string) => both(page, 'focusElement', id);
const center = (page: Page, cx: number, cy: number, zoom?: number) =>
  page.evaluate(([x, y, z]) => window.erdUiMap.center(x as number, y as number, z ?? undefined), [
    cx,
    cy,
    zoom ?? null,
  ] as const);
async function namePoint(
  page: Page,
  side: 'ui' | 'api',
  id: string,
): Promise<{ x: number; y: number }> {
  const p = await page.evaluate(([s, i]) => window.erdUiMap.namePoint(s as 'ui', i as string), [
    side,
    id,
  ] as const);
  if (!p) throw new Error(`no name rect ${side} ${id}`);
  return p;
}
/**
 * 칸 가운데의 페이지 점(SPEC-UI-003 U-55·U-56). 그 쪽 에디터의 getCellRect를 이름 사각형과 같은 좌표로 옮긴다
 * (namePoint − getNameRect 가운데 = 캔버스의 페이지 위치). 그 점이 부품에 가리지 않고 캔버스가 맨 위인지도 본다
 */
async function cellPoint(
  page: Page,
  side: 'ui' | 'api',
  id: string,
  field: 'name' | 'type',
): Promise<{ x: number; y: number }> {
  const p = await page.evaluate(
    ([s, i, f]) => {
      const name = window.erdUiMap.namePoint(s as 'ui', i as string);
      const nr = window.erdUiMap.on(s as 'ui', 'getNameRect', i) as {
        x: number;
        y: number;
        width: number;
        height: number;
      } | null;
      const cell = window.erdUiMap.on(s as 'ui', 'getCellRect', i, f) as {
        x: number;
        y: number;
        width: number;
        height: number;
      } | null;
      if (!name || !nr || !cell) return null;
      const x = name.x - (nr.x + nr.width / 2) + cell.x + cell.width / 2;
      const y = name.y - (nr.y + nr.height / 2) + cell.y + cell.height / 2;
      return { x, y, onCanvas: document.elementFromPoint(x, y)?.tagName === 'CANVAS' };
    },
    [side, id, field] as const,
  );
  if (!p) throw new Error(`no cell rect ${side} ${id} ${field}`);
  expect(p.onCanvas, `${side} ${id} ${field} point is on the canvas (not under a part)`).toBe(true);
  return { x: p.x, y: p.y };
}
/** 컬럼 줄 띠(getElementRect)의 페이지 좌표(SPEC-UI-003 U-61·U-62). 캔버스 위치는 cellPoint와 같은 방법으로 구한다 */
async function rowBand(
  page: Page,
  side: 'ui' | 'api',
  id: string,
): Promise<{ x: number; y: number; width: number; height: number }> {
  const r = await page.evaluate(
    ([s, i]) => {
      const name = window.erdUiMap.namePoint(s as 'ui', i as string);
      const nr = window.erdUiMap.on(s as 'ui', 'getNameRect', i) as {
        x: number;
        y: number;
        width: number;
        height: number;
      } | null;
      const band = window.erdUiMap.on(s as 'ui', 'getElementRect', i) as {
        x: number;
        y: number;
        width: number;
        height: number;
      } | null;
      if (!name || !nr || !band) return null;
      const ox = name.x - (nr.x + nr.width / 2);
      const oy = name.y - (nr.y + nr.height / 2);
      return { x: ox + band.x, y: oy + band.y, width: band.width, height: band.height };
    },
    [side, id] as const,
  );
  if (!r) throw new Error(`no row band ${side} ${id}`);
  return r;
}
/** U-61·U-62 시작 상태: 화면 중심 (760, 120) 뒤 두 에디터의 orders.memo 이름 칸 누름(칸 초점, design.md §9.1 "M5 행").
 * 속성 패널이 캔버스 겹침보다 위라서(2026-12-08 층 차례) 막대(x 403~453)와 꾸밈 팝업(폭 262, ~665)이 패널(x 692~) 왼쪽에 오게 한다 */
const memoCellFocus = async (p: Page): Promise<void> => {
  await center(p, 760, 120);
  await frames(p);
  for (const side of ['ui', 'api'] as const) {
    const pt = await cellPoint(p, side, 'orders.memo', 'name');
    await p.mouse.click(pt.x, pt.y);
  }
};
/** SPEC-STYLE-001 꾸밈 팝업(인라인 편집기 부품 안)과 그 단추 */
const stylePop = (p: Page) => part(p, 'inlineEditor').locator('[data-erd-style-pop]');
const styleFlag = (p: Page, flag: string) =>
  stylePop(p).locator(`button[data-erd-style-flag="${flag}"]`);
const styleSwatch = (p: Page, group: string, name: string) =>
  stylePop(p).locator(`[role="group"][aria-label="${group}"] button[data-erd-swatch="${name}"]`);
/** U-63~U-67 시작 상태: 칸 초점 준비(memoCellFocus) 뒤 UI 쪽만 막대의 "꾸밈" 단추를 눌러 팝업을 열어 둔다(design.md §9.1) */
const openStylePop = async (p: Page): Promise<void> => {
  await memoCellFocus(p);
  await frames(p);
  await part(p, 'inlineEditor').locator('button[data-erd-column-style]').click();
  await expect(stylePop(p)).toBeVisible();
};
async function clickName(page: Page, side: 'ui' | 'api', id: string, shift = false): Promise<void> {
  const p = await namePoint(page, side, id);
  if (shift) await page.keyboard.down('Shift');
  await page.mouse.click(p.x, p.y);
  if (shift) await page.keyboard.up('Shift');
}
const changes = (page: Page, side: 'ui' | 'api') =>
  page.evaluate((s) => window.erdUiMap.changes(s), side);
async function waitChange(page: Page, side: 'ui' | 'api', from: number): Promise<void> {
  await page.waitForFunction(([s, f]) => window.erdUiMap.changes(s as 'ui') > (f as number), [
    side,
    from,
  ] as const);
}

/** 화면 상태 + 지금 도구(SPEC-CANVAS-001 design.md §9 도구 행 U-96~U-100·U-105~U-108의 관찰 경로 "화면 상태. getTool() 값까지 같다") */
type MapView = ViewState & { tool: unknown };
interface Snapshot {
  erd: string;
  ids: string[];
  state: MapView;
}
const snap = (page: Page, side: 'ui' | 'api'): Promise<Snapshot> =>
  page.evaluate(
    (s) => ({
      erd: window.erdUiMap.erd(s),
      ids: window.erdUiMap.ids(s),
      state: { ...window.erdUiMap.state(s), tool: window.erdUiMap.on(s, 'getTool') },
    }),
    side,
  );

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** 실행 뒤에만 있는 ID를 처음 나오는 순서대로 __new1__, __new2__ …로 바꾼다(AC-UI-003 직렬화 정규화) */
function normalize(erd: string, before: string[], after: string[]): string {
  const old = new Set(before);
  const fresh = after.filter((id) => !old.has(id));
  const token = (id: string, flags = '') =>
    new RegExp(`(?<![A-Za-z0-9_])${escape(id)}(?![A-Za-z0-9_])`, flags);
  const order = fresh
    .map((id) => ({ id, at: erd.search(token(id)) }))
    .filter((x) => x.at >= 0)
    .sort((a, b) => a.at - b.at);
  const names = new Map(order.map((x, k) => [x.id, `__new${k + 1}__`]));
  let out = erd;
  for (const id of [...names.keys()].sort((a, b) => b.length - a.length)) {
    out = out.replace(token(id, 'g'), names.get(id) as string);
  }
  return out;
}

/** 화면 상태 비교: 배율 상대 오차 0.1% 이하, 중심 오차 0.5 화면 px 이하, 나머지 완전히 같음 */
function expectSameView(
  a: ViewState & { tool?: unknown },
  b: ViewState & { tool?: unknown },
  label: string,
): void {
  expect(Math.abs(a.zoom - b.zoom) / b.zoom, `${label} zoom`).toBeLessThanOrEqual(0.001);
  expect(Math.abs(a.cx - b.cx) * b.zoom, `${label} cx`).toBeLessThanOrEqual(0.5);
  expect(Math.abs(a.cy - b.cy) * b.zoom, `${label} cy`).toBeLessThanOrEqual(0.5);
  expect(
    { view: a.view, theme: a.theme, selection: a.selection, focus: a.focus, tool: a.tool },
    label,
  ).toEqual({
    view: b.view,
    theme: b.theme,
    selection: b.selection,
    focus: b.focus,
    tool: b.tool,
  });
}
const sameView = (a: MapView, b: MapView): boolean => {
  try {
    expectSameView(a, b, '');
    return true;
  } catch {
    return false;
  }
};

/** 행마다: 시작 상태(S0에 더함), UI 조작, API 쪽 비동기 결과 기다리기, 읽기 행 DOM 비교 */
interface Plan {
  start?: (page: Page) => Promise<void>;
  act: (page: Page) => Promise<void>;
  /** 조작 결과가 비동기면 UI 쪽 완료를 기다린다 */
  settleUi?: (page: Page, changesBefore: number) => Promise<void>;
  settleApi?: (page: Page, changesBefore: number) => Promise<void>;
  /** 읽기 행: 관찰 경로 칸의 비교. apiReturn = API 쪽 마지막 호출 반환값 */
  read?: (page: Page, apiReturn: unknown, ctx: { download?: string }) => Promise<void>;
  /**
   * API 쪽 조작을 기록 다시 부르기(replay) 대신 이 함수로 한다. 인자가 포인터 이벤트라 다시 부를 수 없는 행(U-62 startColumnReorder):
   * 같은 줄 옆 점의 누름 이벤트로 그 함수를 부른 뒤 같은 포인터 이동·놓기를 캔버스에 보낸다(design.md §9.1 "M5 행").
   * SPEC-AREA-001 M6(design.md §12.1): from = 기록 구간 시작(띠 행은 기록된 여러 함수를 차례로 다시 부른다)
   */
  actApi?: (page: Page, from: number) => Promise<unknown>;
}

const S0_T2_FAR = async (page: Page) => {
  await both(page, 'execute', {
    type: 'updateTable',
    tableId: 'orders',
    set: { position: { x: 700, y: 300 } },
  });
};
/** UI 쪽만: 툴바 팝업(보기·다이어그램 패널, 자동 배치 메뉴, 검색 상자)을 여는 단추를 눌러 열어 둔다(SPEC-UI-001 개정 A6, SPEC-DB-001 D1) */
const openTool = async (page: Page, opener: string): Promise<void> => {
  // 배치처럼 묶음 안 단추가 여는 메뉴면 그 단추를 누른다
  const named = tool(page, opener);
  const inner = named.locator('> [aria-haspopup]');
  const button = (await inner.count()) > 0 ? revealing(inner) : named;
  if ((await button.getAttribute('aria-expanded')) !== 'true') await button.click();
};
// SPEC-AREA-001 M6(design.md §9.1 U-18·U-19 고침, U-78~U-82): 영역 띠·탭 메뉴·테이블 목록. 띠는 UI 쪽에만 있다
const strip = (page: Page) => page.locator('[data-erd-area-strip]');
const areaTab = (page: Page, name: string) => strip(page).getByRole('tab', { name, exact: true });
const areaList = (page: Page) => page.locator('[data-erd-area-list]');
/** 두 에디터에 영역 하나를 더한다(행의 시작 상태 "영역 `a1`") */
const addArea = (page: Page, id: string, extra: Record<string, unknown> = {}) =>
  both(page, 'execute', {
    type: 'addSubjectArea',
    subjectArea: { id, name: id, tableIds: ['member'], ...extra },
  });
/** 탭을 오른쪽 눌러 탭 메뉴의 항목을 누른다 */
async function areaMenuItem(page: Page, tabName: string, item: string): Promise<void> {
  await areaTab(page, tabName).click({ button: 'right' });
  await page
    .locator('[data-erd-area-menu]')
    .getByRole('menuitem', { name: item, exact: true })
    .click();
}
/**
 * 띠 조작은 명령 뒤 새 탭을 활성으로 만든다(setView, 처음이면 fitAll). API 쪽은 기록된 execute·setView·fitAll을 그 차례로 다시 부른다
 * (탭 바꾸기·만들기·복제는 명령 다음에 활성 바꾸기가 온다)
 */
const replayAreaCalls = (page: Page, from: number) =>
  page.evaluate((f) => {
    for (const name of ['execute', 'setView', 'fitAll']) window.erdUiMap.replay(name, f);
    return null;
  }, from);
/** 캔버스 메뉴 부품(SPEC-REL-001 M4 여덟 번째 부품)의 메뉴와 관계 테이블 목록 */
const menu = (page: Page) => part(page, 'contextMenu').locator('[data-erd-menu]');
const menuItem = (page: Page, action: string) => menu(page).locator(`[data-action="${action}"]`);
const connectList = (page: Page) => part(page, 'contextMenu').locator('[data-erd-connect-list]');

// SPEC-CANVAS-001 design.md §9(U-86~U-109): 캔버스 물건. 시작 상태의 물건은 두 에디터에 같은 명령으로 넣는다(S0 테이블과 겹치지 않는
// 왼쪽 아래 빈 곳, 화면 중심 (300, 100)·배율 1이면 페이지 점 = 월드 점 + (200, 250))
const NOTE_AT = { x: -150, y: 200, w: 200, h: 120 };
const NOTE_MID = { x: NOTE_AT.x + NOTE_AT.w / 2, y: NOTE_AT.y + NOTE_AT.h / 2 };
const addNote = (page: Page, id = 'note_1', extra: Record<string, unknown> = {}) =>
  both(page, 'execute', {
    type: 'addCanvasObject',
    object: { id, kind: 'note', ...NOTE_AT, ...extra },
  });
/** UI 쪽 월드 점 → 페이지 점(UI 쪽 캔버스 위치와 지금 화면 위치) */
const uiPoint = (page: Page, x: number, y: number) =>
  page.evaluate(
    ([wx, wy]) => {
      const v = window.erdUiMap.on('ui', 'getViewport') as { x: number; y: number; zoom: number };
      const c = (
        document.querySelector('body > div canvas') as HTMLCanvasElement
      ).getBoundingClientRect();
      return {
        x: c.left + ((wx as number) - v.x) * v.zoom,
        y: c.top + ((wy as number) - v.y) * v.zoom,
      };
    },
    [x, y] as const,
  );
/** UI 쪽 월드 점을 오른쪽 눌러 캔버스 메뉴(물건 메뉴·빈 캔버스 메뉴)를 연다 */
async function openMenuAt(page: Page, x: number, y: number): Promise<void> {
  const pt = await uiPoint(page, x, y);
  await page.mouse.click(pt.x, pt.y, { button: 'right' });
  await expect(menu(page)).toBeVisible();
}
/** UI 쪽 월드 점 from을 눌러 to까지 끈다 */
async function dragWorld(
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
): Promise<void> {
  const a = await uiPoint(page, from.x, from.y);
  const b = await uiPoint(page, to.x, to.y);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.mouse.up();
}
/** 도구 단추(data-erd-tool). 펼침 표시(▾)가 오른쪽에 붙은 단추(도형·관계·선)도 왼쪽 끝을 누르면 도구를 켠다 */
const toolButtonOf = (page: Page, name: string) =>
  part(page, 'editTools').locator(`:scope > button[data-erd-tool="${name}"]`);
const pressTool = (page: Page, name: string) =>
  toolButtonOf(page, name).click({ position: { x: 4, y: 4 } });
/**
 * 엔진이 받는 손잡이 끌기의 API 쪽(감시 대상이 아닌 행, U-39 선례): UI 쪽 결과 모델의 그 물건에서 keys 값을 읽어
 * updateCanvasObject 하나로 부른다
 */
const copyObjectToApi = (page: Page, id: string, keys: string[]) =>
  page.evaluate(
    ([objectId, names]) => {
      const model = JSON.parse(window.erdUiMap.on('ui', 'serialize', 'json') as string) as {
        canvasObjects?: Record<string, unknown>[];
      };
      const o = model.canvasObjects?.find((c) => c.id === objectId);
      if (!o) throw new Error(`no canvas object ${objectId as string}`);
      const set = Object.fromEntries((names as string[]).map((k) => [k, o[k]]));
      window.erdUiMap.on('api', 'execute', { type: 'updateCanvasObject', objectId, set });
      return null;
    },
    [id, keys] as const,
  );
/** 관계 잇기 누름의 API 쪽(U-109): UI 쪽에만 있는 새 관계의 두 테이블·종류로 addRelationship 하나를 부른다 */
const copyNewRelationshipToApi = (page: Page) =>
  page.evaluate(() => {
    type Rel = Record<string, unknown> & { id: string };
    const read = (side: 'ui' | 'api') =>
      (
        JSON.parse(window.erdUiMap.on(side, 'serialize', 'json') as string) as {
          relationships: Rel[];
        }
      ).relationships;
    const known = new Set(read('api').map((r) => r.id));
    const made = read('ui').filter((r) => !known.has(r.id));
    if (made.length !== 1) throw new Error(`expected one new relationship, got ${made.length}`);
    const r = made[0] as Rel;
    window.erdUiMap.on('api', 'execute', {
      type: 'addRelationship',
      relationship: {
        parentTableId: r.parentTableId,
        childTableId: r.childTableId,
        identifying: r.identifying,
        parentCardinality: r.parentCardinality,
        childCardinality: r.childCardinality,
      },
    });
    return null;
  });
/** SPEC-PLUGIN-002 M2: UI 쪽 에디터에 시험 플러그인 test.cmd를 붙인다(U-114~U-116 시작 상태) */
const pluginsOnUi = async (page: Page): Promise<void> => {
  await page.evaluate(() => window.erdUiMap.plugins());
  await frames(page);
};
const CMD_RENAME = '이름 끝에 _x';
/** SPEC-PLUGIN-002 M5: 두 에디터에 D0을 불러오고 UI 쪽에만 도메인 플러그인을 붙인다(U-110~U-113 시작 상태) */
const domainOnUi = async (page: Page): Promise<void> => {
  await page.evaluate(() => window.erdUiMap.domain());
  await frames(page);
};
const DOMAIN_ID = '@erd-js/plugin-domain';
/** 도메인 패널(플러그인 패널 모음 안) */
const domainPanel = (page: Page) =>
  ui(page).locator(`[data-erd-plugin-panel="${DOMAIN_ID}/domains"]`);
/** c1 타입을 두 에디터에서 INTEGER로 바꾼다(도메인 d1과 다르게) */
const c1Mismatch = (page: Page) =>
  both(page, 'execute', {
    type: 'updateColumn',
    tableId: 't1',
    columnId: 'c1',
    set: { dataType: 'INTEGER' },
  });
/** UI 쪽만: 관계선 가운데 점을 오른쪽 클릭해 메뉴를 연다 */
async function openLineMenu(page: Page, id: string): Promise<void> {
  const pt = await page.evaluate((i) => window.erdUiMap.relationshipPoint(i), id);
  if (!pt) throw new Error(`no line point ${id}`);
  await page.mouse.click(pt.x, pt.y, { button: 'right' });
  await expect(menu(page)).toBeVisible();
}
/** 관계 목록에서 고를 항목(aria-activedescendant)이 그 테이블인지 */
async function expectActiveTable(page: Page, tableId: string): Promise<void> {
  await expect(connectList(page)).toBeVisible();
  const active = await connectList(page)
    .locator('[role="combobox"]')
    .getAttribute('aria-activedescendant');
  expect(active).not.toBeNull();
  await expect(connectList(page).locator(`[id="${active}"]`)).toHaveAttribute(
    'data-table-id',
    tableId,
  );
}
/** 관계선을 컬럼 행에 붙이는 방식: 경로 옆면과 통로 거리는 이 방식에만 있다 */
const columnRows = (page: Page) => both(page, 'setView', { relationshipSides: false });
/** U-47·U-53 시작 상태: r1의 route를 { laneOffset: 40 }으로 넣은 뒤 r1 선택 */
const S0_R1_ROUTE = async (page: Page) => {
  await columnRows(page);
  await both(page, 'execute', {
    type: 'updateRelationship',
    relationshipId: 'r1',
    set: { route: { laneOffset: 40 } },
  });
  await select(page, 'r1');
};
const nonEmpty = (v: unknown) =>
  expect(v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0)).toBe(
    false,
  );

const PLANS: Record<string, Plan> = {
  // SPEC-CANVAS-001 design.md §9(R8): 막대 "테이블 추가"에 초점을 두고 Enter(화면 가운데에 만들기)
  'U-01': {
    act: async (p) => {
      await barTool(p, L.addTable).focus();
      await p.keyboard.press('Enter');
    },
  },
  'U-02': {
    start: (p) =>
      both(p, 'execute', { type: 'updateTable', tableId: 'member', set: { logicalName: '회원2' } }),
    act: (p) => tool(p, L.undo).click(),
  },
  'U-03': {
    start: async (p) => {
      await both(p, 'execute', {
        type: 'updateTable',
        tableId: 'member',
        set: { logicalName: '회원2' },
      });
      await both(p, 'undo');
    },
    act: (p) => tool(p, L.redo).click(),
  },
  'U-04': {
    start: (p) => select(p, 'member'),
    act: (p) => tool(p, L.copy).click(),
    read: async (p, apiReturn) => {
      await p.waitForFunction(async () => (await navigator.clipboard.readText()) !== '');
      const system = await p.evaluate(() => navigator.clipboard.readText());
      const text = (apiReturn as { text: string } | null)?.text;
      nonEmpty(system);
      nonEmpty(text);
      expect(system).toBe(text);
    },
  },
  'U-05': {
    start: async (p) => {
      await select(p, 'member');
      // UI 쪽만: 시스템 클립보드 text/plain에 그 상태의 copySelection() text
      await p.evaluate(async () => {
        const fragment = window.erdUiMap.on('ui', 'copySelection') as { text: string };
        await navigator.clipboard.writeText(fragment.text);
      });
    },
    act: (p) => tool(p, L.paste).click(),
    settleUi: (p, n) => waitChange(p, 'ui', n),
  },
  'U-06': {
    start: async (p) => {
      await S0_T2_FAR(p);
      await openTool(p, L.groupArrange);
    },
    act: (p) => tool(p, L.layoutAll).click(),
    settleUi: (p, n) => waitChange(p, 'ui', n),
    settleApi: (p, n) => waitChange(p, 'api', n),
  },
  'U-07': {
    start: async (p) => {
      await S0_T2_FAR(p);
      await frames(p);
      // T2(700, 300)의 이름 줄은 UI 쪽에서 미니맵에 가려진다: 헤더 안에서 캔버스가 보이는 점을 누른다.
      // SPEC-VIEW-001 M4: 보기 카드(200×188)는 헤더 줄 전체를 가리므로 UI 쪽 카드를 접기 토글(DOM click, 초점 그대로)로 접는다
      await p.evaluate(() =>
        document
          .querySelector<HTMLButtonElement>(
            '[data-erd-part="zoomButtons"] button[aria-expanded="true"]',
          )
          ?.click(),
      );
      await frames(p);
      for (const side of ['ui', 'api'] as const) {
        await clickName(p, side, 'member');
        const t2 = await p.evaluate((s) => window.erdUiMap.headerPoint(s, 'orders'), side);
        if (!t2) throw new Error(`no visible header point ${side}`);
        await p.keyboard.down('Shift');
        await p.mouse.click(t2.x, t2.y);
        await p.keyboard.up('Shift');
      }
      const selections = await p.evaluate(() => [
        window.erdUiMap.state('ui').selection,
        window.erdUiMap.state('api').selection,
      ]);
      expect(selections).toEqual([
        ['member', 'orders'],
        ['member', 'orders'],
      ]);
      await openTool(p, L.groupArrange);
    },
    act: (p) => tool(p, L.layoutSelection).click(),
    settleUi: (p, n) => waitChange(p, 'ui', n),
    settleApi: (p, n) => waitChange(p, 'api', n),
  },
  'U-08': {
    start: (p) => openTool(p, L.viewPanel),
    act: (p) => tool(p, L.namesPhysical).click(),
  },
  'U-09': { start: (p) => openTool(p, L.viewPanel), act: (p) => tool(p, L.fieldType).click() },
  'U-10': {
    start: (p) => openTool(p, L.viewPanel),
    act: (p) => tool(p, L.notationIdef1x).click(),
  },
  'U-11': {
    start: (p) => openTool(p, L.searchOpen),
    act: (p) => tool(p, L.search).fill('주문'),
    read: async (p, apiReturn) => {
      const shown = await part(p, 'toolbar')
        .locator('[data-erd-results] [data-id]')
        .evaluateAll((es) => es.map((e) => (e as HTMLElement).dataset.id));
      const returned = (apiReturn as { id: string }[]).map((r) => r.id);
      nonEmpty(shown);
      nonEmpty(returned);
      expect(shown).toEqual(returned);
    },
  },
  'U-12': {
    start: async (p) => {
      await center(p, 5000, 5000);
      await openTool(p, L.searchOpen);
      await tool(p, L.search).fill('주문');
    },
    act: (p) => part(p, 'toolbar').locator('[data-erd-results] [data-id="orders"] button').click(),
  },
  'U-13': { start: (p) => center(p, 5000, 5000, 3), act: (p) => tool(p, L.fitAll).click() },
  'U-14': {
    act: (p) => tool(p, L.filePanel).click(),
    read: async (p, apiReturn) => {
      const shown = await part(p, 'importExportMenu')
        .locator('[data-format]')
        .evaluateAll((es) => es.map((e) => (e as HTMLElement).dataset.format));
      nonEmpty(shown);
      expect(shown).toEqual(apiReturn);
    },
  },
  'U-15': {
    start: (p) => tool(p, L.filePanel).click(),
    act: async (p) => {
      const x = await p.evaluate(() => window.erdUiMap.xText());
      await openImport(part(p, 'importExportMenu'), 'erd');
      await part(p, 'importExportMenu').locator('textarea').fill(x);
      await part(p, 'importExportMenu').locator(`[aria-label="${L.importConfirm}"]`).click();
    },
  },
  'U-16': {
    start: (p) => tool(p, L.filePanel).click(),
    act: async () => undefined,
    read: async (_p, apiReturn, ctx) => {
      nonEmpty(ctx.download);
      nonEmpty(apiReturn);
      expect(ctx.download).toBe(apiReturn);
    },
  },
  'U-17': { start: (p) => openTool(p, L.viewPanel), act: (p) => tool(p, L.darkTheme).click() },
  // [MODIFY, §D.2] SPEC-AREA-001 M6(design.md §12.1, §9.1 U-18 고침): 툴바 선택기 대신 영역 띠의 탭 a1을 누른다(setView 뒤 fitAll)
  'U-18': {
    start: (p) => addArea(p, 'a1'),
    act: (p) => areaTab(p, 'a1').click(),
    actApi: replayAreaCalls,
  },
  // [MODIFY, §D.2] SPEC-AREA-001 M6(design.md §12.1, §9.1 U-19 고침): 다이어그램 패널 단추 대신 띠 "+"(addSubjectArea 뒤 새 탭 활성)
  'U-19': {
    act: (p) => strip(p).locator('[data-erd-area-add]').click(),
    actApi: replayAreaCalls,
  },
  // SPEC-CANVAS-001 design.md §9(R8): 막대 "새 그룹", 다이어그램 패널을 열지 않는다
  'U-20': {
    start: (p) => select(p, 'member'),
    act: (p) => barTool(p, L.newGroup).click(),
  },
  'U-21': {
    start: (p) => select(p, 'member'),
    act: async (p) => {
      const input = part(p, 'inspector').locator('[data-field="logicalName"]');
      await input.fill('회원2');
      await input.press('Enter');
    },
  },
  'U-22': {
    start: (p) => select(p, 'orders.memo'),
    act: async (p) => {
      const input = part(p, 'inspector').locator('[data-field="dataType"]');
      await input.fill('BIGINT');
      await input.press('Enter');
    },
  },
  'U-23': {
    start: (p) => select(p, 'r1'),
    act: async (p) => {
      const input = part(p, 'inspector').locator('[data-field="name"]');
      await input.fill('구매자');
      await input.press('Enter');
    },
  },
  'U-24': {
    start: (p) => select(p, 'member'),
    act: (p) => part(p, 'inspector').locator(`[aria-label="${L.addColumn}"]`).click(),
  },
  'U-25': {
    start: (p) => select(p, 'orders.memo'),
    act: (p) => part(p, 'inspector').locator(`[aria-label="${L.deleteColumn}"]`).click(),
  },
  'U-26': {
    start: (p) => select(p, 'r1'),
    act: (p) => part(p, 'inspector').locator(`[aria-label="${L.deleteRelationship}"]`).click(),
  },
  'U-27': {
    start: (p) => select(p, 'member'),
    act: (p) => part(p, 'inspector').locator('[data-field="collapsed"]').check(),
  },
  'U-28': {
    start: (p) => select(p, 'member'),
    act: (p) => part(p, 'inspector').locator('[data-area-id="sa2"]').check(),
  },
  'U-29': { act: (p) => part(p, 'zoomButtons').locator(`[aria-label="${L.zoomIn}"]`).click() },
  'U-30': { act: (p) => part(p, 'zoomButtons').locator(`[aria-label="${L.zoomOut}"]`).click() },
  'U-31': {
    start: async (p) => {
      await select(p, 'member');
      await center(p, 5000, 5000);
      // 선택하면 속성 패널이 보여 UI 쪽 맞춤 여백에 오른쪽 여백이 더해진다(SPEC-CANVAS-001 K26). API 쪽에도 같은 여백을 준다
      await frames(p, 2);
      await p.evaluate(() =>
        window.erdUiMap.on('api', 'setViewInsets', window.erdUiMap.on('ui', 'getViewInsets')),
      );
    },
    // 선택 영역 확대 단추는 없어졌다(SPEC-VIEW-001 design.md §2.8): 캔버스 호스트에서 Shift+2
    act: async (p) => {
      await p.evaluate(() => window.erdUiMap.focusHost('ui'));
      await p.keyboard.press('Shift+2');
    },
  },
  'U-32': {
    start: async (p) => {
      for (const side of ['ui', 'api'] as const) await clickName(p, side, 'member');
    },
    act: async (p) => {
      const pt = await namePoint(p, 'ui', 'member');
      await p.mouse.dblclick(pt.x, pt.y);
    },
    read: async (p, apiReturn) => {
      const input = await p.evaluate(() => window.erdUiMap.inputRect());
      const r = apiReturn as { x: number; y: number; width: number; height: number } | null;
      nonEmpty(input);
      nonEmpty(r);
      if (!input || !r) return;
      // 입력칸은 getNameRect 사각형을 사방 pad = max(2, round(높이 × 0.2))만큼 넓게 덮어 원래 글자를 가린다
      const pad = Math.max(2, Math.round(r.height * 0.2));
      expect(Math.abs(input.x + pad - r.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(input.y + pad - r.y)).toBeLessThanOrEqual(1);
      expect(input.x + input.width - (r.x + r.width)).toBeGreaterThanOrEqual(1.9);
      expect(Math.abs(input.y + input.height - pad - (r.y + r.height))).toBeLessThanOrEqual(1);
    },
  },
  'U-33': {
    start: async (p) => {
      for (const side of ['ui', 'api'] as const) await clickName(p, side, 'member');
      const pt = await namePoint(p, 'ui', 'member');
      await p.mouse.dblclick(pt.x, pt.y);
    },
    act: async (p) => {
      const input = part(p, 'inlineEditor').locator('input');
      await input.fill('회원2');
      await input.press('Enter');
    },
  },
  'U-34': {
    start: async (p) => {
      const pt = await namePoint(p, 'ui', 'orders.memo');
      await p.mouse.dblclick(pt.x, pt.y);
      await expect(part(p, 'inlineEditor').locator('input')).toHaveCount(1);
    },
    act: async (p) => {
      const input = part(p, 'inlineEditor').locator('input');
      await input.fill('note');
      await input.press('Enter');
    },
  },
  'U-35': {
    act: async (p) => {
      const pt = await namePoint(p, 'ui', 'orders.memo');
      await p.mouse.move(pt.x, pt.y);
      await p.waitForTimeout(1000);
    },
    read: async (p, apiReturn) => {
      const shown = await p.evaluate(() => window.erdUiMap.tooltipText());
      const expected = await p.evaluate(
        (info) => window.erdUiMap.hoverText(info as never),
        apiReturn,
      );
      nonEmpty(shown);
      nonEmpty(apiReturn);
      expect(shown).toBe(expected);
    },
  },
  'U-36': { act: async () => undefined },
  'U-37': {
    start: (p) => both(p, 'setViewport', { x: 0 - 500 / 4, y: 0 - 350 / 4, zoom: 4 }),
    act: async (p) => {
      const { frame, indicator } = await p.evaluate(() => window.erdUiMap.minimap());
      if (!frame || !indicator) throw new Error('no minimap');
      // 틀 안(테두리 1px 안쪽)이면서 표시 사각형 경계에서 2px 이상 밖인 점 중 틀 중심에 가장 가까운 점
      const cx = frame.x + frame.width / 2;
      const cy = frame.y + frame.height / 2;
      let best: { x: number; y: number; d: number } | null = null;
      for (let x = Math.ceil(frame.x + 1); x <= Math.floor(frame.x + frame.width - 2); x++) {
        for (let y = Math.ceil(frame.y + 1); y <= Math.floor(frame.y + frame.height - 2); y++) {
          const outside =
            x < indicator.x - 2 ||
            x > indicator.x + indicator.width + 2 ||
            y < indicator.y - 2 ||
            y > indicator.y + indicator.height + 2;
          if (!outside) continue;
          const d = Math.hypot(x - cx, y - cy);
          if (!best || d < best.d) best = { x, y, d };
        }
      }
      if (!best) throw new Error('no point outside the indicator');
      await p.mouse.click(best.x, best.y);
    },
  },
  'U-38': {
    start: (p) => clickName(p, 'ui', 'member').then(() => clickName(p, 'api', 'member')),
    act: async () => undefined,
    read: async (p, apiReturn) => {
      const shown = await p.evaluate(() => window.erdUiMap.liveText());
      nonEmpty(shown);
      nonEmpty(apiReturn);
      expect(shown).toBe(apiReturn);
    },
  },
  'U-39': {
    start: (p) => p.evaluate(() => window.erdUiMap.focusHost('ui')),
    act: (p) => p.keyboard.press('Tab'),
  },
  // SPEC-DB-001 design.md §6.5 이어 쓴 행(REQ-DB-017, AC-DB-017 감시 기록)
  'U-40': {
    // 대상 DB는 툴바 위에 바로 있다(2026-12-22)
    act: async (p) => {
      await tool(p, L.targetDb).selectOption('postgresql');
    },
  },
  'U-41': {
    start: (p) => select(p, 'orders.memo'),
    act: async (p) => {
      await part(p, 'inspector').locator('[data-field="logicalType"]').selectOption('NVARCHAR');
    },
  },
  'U-42': {
    start: (p) => select(p, 'orders.memo'),
    act: async (p) => {
      const box = part(p, 'inspector').locator('details[data-erd-physical-types]');
      if ((await box.getAttribute('open')) === null) await box.locator('summary').click();
      const input = part(p, 'inspector').locator('[data-field="physicalTypes.oracle"]');
      await input.fill('CLOB');
      await input.press('Enter');
    },
  },
  // SPEC-REL-001 design.md §15 이어 쓴 행(캔버스 메뉴·R 관계 목록·속성 패널 관계 편집). 메뉴·목록 열기는 시작 상태다
  'U-43': {
    start: async (p) => {
      await select(p, 'r1');
      await openLineMenu(p, 'r1');
    },
    act: (p) => menuItem(p, 'reverse').click(),
  },
  'U-44': {
    start: async (p) => {
      await select(p, 'r1');
      await openLineMenu(p, 'r1');
    },
    act: async (p) => {
      await expect(menuItem(p, 'identifying')).toHaveText(L.makeIdentifying);
      await menuItem(p, 'identifying').click();
    },
  },
  'U-45': {
    start: async (p) => {
      await select(p, 'member');
      const pt = await namePoint(p, 'ui', 'member');
      await p.mouse.click(pt.x, pt.y, { button: 'right' });
      await expect(menu(p)).toBeVisible();
    },
    act: (p) => menuItem(p, 'self').click(),
  },
  'U-46': {
    start: async (p) => {
      await select(p, 'r1');
      await openLineMenu(p, 'r1');
      await menuItem(p, 'parent').click();
      await expect(connectList(p)).toHaveAttribute('aria-label', L.newParentList);
      await expectActiveTable(p, 'orders');
    },
    act: (p) => connectList(p).locator('[role="combobox"]').press('Enter'),
  },
  'U-47': {
    start: async (p) => {
      await S0_R1_ROUTE(p);
      await openLineMenu(p, 'r1');
    },
    act: (p) => menuItem(p, 'reset-route').click(),
  },
  'U-48': {
    start: async (p) => {
      await select(p, 'r1');
      await openLineMenu(p, 'r1');
    },
    act: (p) => menuItem(p, 'delete').click(),
  },
  'U-49': {
    start: async (p) => {
      await select(p, 'member');
      await both(p, 'setFocus', 'member');
      await p.evaluate(() => window.erdUiMap.focusHost('ui'));
      await p.keyboard.press('KeyR');
      await expect(connectList(p)).toHaveAttribute('aria-label', L.connectList);
      await expectActiveTable(p, 'orders');
    },
    act: (p) => connectList(p).locator('[role="combobox"]').press('Enter'),
  },
  'U-50': {
    start: (p) => select(p, 'r1'),
    act: (p) => part(p, 'inspector').locator('[data-action="go-parent"]').click(),
  },
  'U-51': {
    start: async (p) => {
      await both(p, 'execute', {
        type: 'addColumn',
        tableId: 'orders',
        column: {
          id: 'orders.buyer_id',
          physicalName: 'buyer_id',
          dataType: 'INT',
          nullable: false,
          primaryKey: false,
        },
      });
      await select(p, 'r1');
    },
    act: async (p) => {
      await part(p, 'inspector')
        .locator('[data-field="pair-0"]')
        .selectOption({ label: 'buyer_id' });
    },
  },
  'U-52': {
    start: async (p) => {
      await columnRows(p);
      await select(p, 'r1');
    },
    act: async (p) => {
      await part(p, 'inspector')
        .locator('[data-erd-field="routeSide"] [data-value="left"]')
        .click();
    },
  },
  'U-53': {
    start: S0_R1_ROUTE,
    act: (p) => part(p, 'inspector').locator('[data-action="reset-route"]').click(),
  },
  'U-54': {
    start: (p) => select(p, 'r1'),
    act: async (p) => {
      const input = part(p, 'inspector').locator('[data-field="phraseParent"]');
      await input.fill('주문한다');
      await input.press('Enter');
    },
  },
  // SPEC-UI-003 design.md §9.1 이어 쓴 행(칸 편집기·"컬럼 추가" 줄·속성 패널 카드). 타입 칸을 누르는 U-55·U-56은 처음 화면 중심을
  // (450, 120)으로 옮겨 둔다: 기본 중심 (300, 100)에서는 컬럼을 고르면 자리 높이를 채운 속성 패널 카드(x 692~992)가 orders의 타입 칸을 덮는다
  // (progress.md §E.2 M3 "카드 기하", design.md §15 F-11). 화면 위치는 행의 시작 상태가 아니라 누를 점을 드러내는 준비다
  'U-55': {
    start: async (p) => {
      await center(p, 450, 120);
      await frames(p);
      for (const side of ['ui', 'api'] as const) {
        const pt = await cellPoint(p, side, 'orders.memo', 'name');
        await p.mouse.click(pt.x, pt.y);
      }
    },
    act: async (p) => {
      const pt = await cellPoint(p, 'ui', 'orders.memo', 'type');
      await p.mouse.dblclick(pt.x, pt.y);
      await expect(part(p, 'inlineEditor').locator('input')).toHaveCount(1);
    },
    read: async (p) => {
      const input = await p.evaluate(() => window.erdUiMap.inputRect());
      // 기록된 getCellRect 호출 가운데 이 칸 편집기의 호출(추가 줄 위치 계산의 호출은 다른 인자다)을 API 쪽에서 다시 부른 값
      const r = (await p.evaluate(() =>
        window.erdUiMap.on('api', 'getCellRect', 'orders.memo', 'type'),
      )) as { x: number; y: number; width: number; height: number } | null;
      expect(
        await p.evaluate(() => window.erdUiMap.calls('getCellRect', 0)),
        'U-55 getCellRect(orders.memo, type) recorded',
      ).toContainEqual(['orders.memo', 'type']);
      nonEmpty(input);
      nonEmpty(r);
      if (!input || !r) return;
      // 입력칸은 칸 초점 고리와 같은 상자다(src/interaction/cell-ring.ts): 왼쪽·위만 넓고 아래는 칸 경계
      expect(Math.abs(input.x + cellRingLeft('type') - r.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(input.y + CELL_RING_TOP - r.y)).toBeLessThanOrEqual(1);
      expect(Math.abs(input.y + input.height - (r.y + r.height))).toBeLessThanOrEqual(1);
    },
  },
  'U-56': {
    start: async (p) => {
      await center(p, 450, 120);
      await frames(p);
      const pt = await cellPoint(p, 'ui', 'orders.memo', 'type');
      await p.mouse.dblclick(pt.x, pt.y);
      await expect(part(p, 'inlineEditor').locator('input')).toHaveCount(1);
    },
    act: async (p) => {
      const input = part(p, 'inlineEditor').locator('input');
      await input.fill('BIG');
      await expect(
        ui(p).locator('[role="listbox"] [role="option"][aria-selected="true"]'),
      ).toHaveText('BIGINT');
      await input.press('Enter');
    },
  },
  'U-57': {
    // M5(REQ-TED-013, design.md §16.2): 테이블만 고르면 줄이 보이지 않으므로 member.email 이름 칸을 눌러 칸 초점을 둔다
    start: async (p) => {
      for (const side of ['ui', 'api'] as const) {
        const pt = await cellPoint(p, side, 'member.email', 'name');
        await p.mouse.click(pt.x, pt.y);
      }
    },
    act: async (p) => {
      const row = ui(p).locator('button[data-erd-add-row]');
      await expect(row).toBeVisible();
      await row.click();
    },
  },
  'U-58': {
    start: (p) => select(p, 'orders.memo'),
    act: (p) => part(p, 'inspector').locator('button[data-field="nullable"]').click(),
  },
  'U-59': {
    start: async (p) => {
      await both(p, 'execute', {
        type: 'addColumn',
        tableId: 'orders',
        column: {
          id: 'orders.note',
          physicalName: 'note',
          dataType: 'VARCHAR',
          length: 10,
          nullable: true,
          primaryKey: false,
        },
      });
      await select(p, 'orders');
      await frames(p);
      await part(p, 'inspector').locator('[role="option"][data-erd-column="orders.note"]').focus();
    },
    act: (p) => p.keyboard.press('Alt+ArrowUp'),
  },
  'U-60': {
    start: (p) => select(p, 'orders.memo'),
    act: (p) => part(p, 'inspector').locator('[data-action="back-to-table"]').click(),
  },
  // SPEC-UI-003 M5 컬럼 옆 도구(design.md §9.1 "M5 행", §16.3). 막대·꾸밈 팝업이 속성 패널 카드에 덮이지 않게 화면 중심 (760, 120)에서 시작한다
  'U-61': {
    start: memoCellFocus,
    act: (p) => part(p, 'inlineEditor').locator('button[data-erd-column-delete]').click(),
  },
  'U-62': {
    start: memoCellFocus,
    act: async (p) => {
      const h = await part(p, 'inlineEditor')
        .locator('button[data-erd-column-handle]')
        .boundingBox();
      const to = await rowBand(p, 'ui', 'orders.member_id');
      if (!h) throw new Error('no handle');
      await p.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
      await p.mouse.down();
      await p.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 6 });
      await p.mouse.up();
    },
    actApi: async (p) => {
      const memo = await rowBand(p, 'api', 'orders.memo');
      const to = await rowBand(p, 'api', 'orders.member_id');
      // 같은 줄 옆 점: 손잡이 자리(줄 왼쪽 끝 − 16 − 12)
      const x = memo.x - 28;
      const y = memo.y + memo.height / 2;
      await p.evaluate(([px, py]) => window.erdUiMap.apiHandle('orders.memo', px, py), [
        x,
        y,
      ] as const);
      await p.mouse.move(x, y);
      await p.mouse.down();
      await p.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 6 });
      await p.mouse.up();
      return null;
    },
  },
  // SPEC-STYLE-001 M3 꾸밈 팝업(design.md §9.1): 시작 상태 "칸 초점 준비"(U-61과 같음) 뒤 UI 쪽만 "꾸밈" 단추를 눌러 팝업을 열어 둔다
  'U-63': { start: openStylePop, act: (p) => styleFlag(p, 'bold').click() },
  'U-64': { start: openStylePop, act: (p) => styleFlag(p, 'strike').click() },
  'U-65': { start: openStylePop, act: (p) => styleSwatch(p, L.styleColor, 'blue').click() },
  'U-66': { start: openStylePop, act: (p) => styleSwatch(p, L.fillColor, 'yellow').click() },
  'U-67': {
    // orders.memo에 style { bold: true, fill: 'yellow' }가 든 S0를 두 에디터에 load로 불러온 뒤 칸 초점 준비
    start: async (p) => {
      const text = (await p.evaluate(() =>
        window.erdUiMap.on('ui', 'serialize', 'json'),
      )) as string;
      const schema = JSON.parse(text) as {
        tables: { id: string; columns: { id: string; style?: unknown }[] }[];
      };
      const memo = schema.tables
        .find((t) => t.id === 'orders')
        ?.columns.find((c) => c.id === 'orders.memo');
      if (!memo) throw new Error('no orders.memo');
      memo.style = { bold: true, fill: 'yellow' };
      await both(p, 'load', { format: 'json', text: JSON.stringify(schema) });
      await frames(p);
      await openStylePop(p);
    },
    act: (p) => stylePop(p).locator('button[data-erd-style-clear]').click(),
  },
  // SPEC-VIEW-001 M6 보기 카드·미니맵(design.md §9.1): 시작 상태는 두 에디터 모두 setViewport(center)
  'U-68': {
    start: (p) => center(p, 5000, 5000, 2),
    act: (p) => part(p, 'zoomButtons').locator('button[data-erd-zoom-ratio]').click(),
  },
  // 접기: UI 쪽은 미니맵을 지우는 drawOverview(null), API 쪽은 그 호출을 다시 부른다. 비교 구역은 U-36처럼 마지막 미니맵 사각형.
  // UI 없는 API 쪽은 미니맵이 처음부터 없어 전후가 같으므로, 시작 상태에서 UI 쪽과 같은 사각형으로 미니맵을 그려 둔다(지워짐이 보이게)
  'U-69': {
    start: async (p) => {
      const rect = (await p.evaluate(() => window.erdUiMap.calls('drawOverview', 0)))
        .map((a) => a[0])
        .filter((r) => r !== null)
        .at(-1);
      if (!rect) throw new Error('no drawOverview region recorded');
      await p.evaluate((r) => window.erdUiMap.on('api', 'drawOverview', r), rect);
    },
    act: (p) => part(p, 'zoomButtons').locator(`[aria-label="${L.minimapToggle}"]`).click(),
  },
  'U-70': {
    start: (p) => center(p, 50000, 50000, 1),
    act: (p) => part(p, 'minimap').locator('button[data-erd-back-to-content]').click(),
  },
  'U-71': {
    start: (p) => center(p, 5000, 5000, 1),
    act: async (p) => {
      await part(p, 'zoomButtons').locator('input[data-erd-zoom-level]').focus();
      await p.keyboard.press('ArrowRight');
    },
  },
  // SPEC-AREA-001 M6(design.md §9.1 U-78~U-85): 탭 띠·탭 메뉴·목록(툴바 부품 행)과 테이블 메뉴(캔버스 메뉴 부품 행). 시작 상태의 영역 a1은
  // S0에 더한다(소속 member). 띠 행은 API 쪽에서 기록된 execute·setView·fitAll을 차례로 다시 부른다
  'U-78': {
    start: (p) => addArea(p, 'a1'),
    act: async (p) => {
      await areaTab(p, 'a1').focus();
      await p.keyboard.press('F2');
      await strip(p).getByRole('textbox', { name: L.areaRename, exact: true }).fill('결제');
      await p.keyboard.press('Enter');
    },
    actApi: replayAreaCalls,
  },
  'U-79': {
    start: (p) => addArea(p, 'a1'),
    act: (p) => areaMenuItem(p, 'a1', L.areaDelete),
    actApi: replayAreaCalls,
  },
  'U-80': {
    start: (p) => addArea(p, 'a1', { positions: { member: { x: 40, y: 40 } } }),
    act: (p) => areaMenuItem(p, 'a1', L.areaDuplicate),
    actApi: replayAreaCalls,
  },
  'U-81': {
    start: async (p) => {
      await addArea(p, 'a1');
      await addArea(p, 'a2', { tableIds: ['orders'] });
    },
    act: async (p) => {
      await areaTab(p, 'a1').focus();
      await p.keyboard.press('Alt+Shift+ArrowRight');
    },
    actApi: replayAreaCalls,
  },
  'U-82': {
    start: (p) => addArea(p, 'a1'),
    act: async (p) => {
      await areaMenuItem(p, 'a1', L.areaTables);
      await areaList(p).locator('[data-table-id="orders"]').check();
      await areaList(p).getByRole('button', { name: L.areaApply, exact: true }).click();
    },
    actApi: replayAreaCalls,
  },
  'U-83': {
    start: async (p) => {
      await addArea(p, 'a1');
      await select(p, 'orders');
      const pt = await namePoint(p, 'ui', 'orders');
      await p.mouse.click(pt.x, pt.y, { button: 'right' });
      await expect(menu(p)).toBeVisible();
    },
    act: async (p) => {
      await expect(menuItem(p, 'add-to-area')).toHaveText(L.addToArea);
      await menuItem(p, 'add-to-area').click();
      await menu(p).getByRole('menuitem', { name: 'a1', exact: true }).click();
    },
  },
  'U-84': {
    start: async (p) => {
      await addArea(p, 'a1');
      await both(p, 'setView', { subjectAreaId: 'a1' });
      await select(p, 'member');
      const pt = await namePoint(p, 'ui', 'member');
      await p.mouse.click(pt.x, pt.y, { button: 'right' });
      await expect(menu(p)).toBeVisible();
    },
    act: async (p) => {
      await expect(menuItem(p, 'add-outside-tables')).toHaveText(`${L.addOutsideTables} (1)`);
      await menuItem(p, 'add-outside-tables').click();
    },
  },
  'U-85': {
    start: async (p) => {
      await addArea(p, 'a1');
      await both(p, 'setView', { subjectAreaId: 'a1' });
      await select(p, 'member');
      const pt = await namePoint(p, 'ui', 'member');
      await p.mouse.click(pt.x, pt.y, { button: 'right' });
      await expect(menu(p)).toBeVisible();
    },
    act: async (p) => {
      await expect(menuItem(p, 'delete-from-model')).toHaveText(L.deleteFromModel);
      await menuItem(p, 'delete-from-model').click();
    },
  },
  // SPEC-CANVAS-001 design.md §9 U-86~U-88: 빈 캔버스(월드 (-150, 300))를 오른쪽 눌러 연 메뉴의 "여기에 메모·도형·글자"
  ...Object.fromEntries(
    (
      [
        ['U-86', 'note', L.menuNoteHere],
        ['U-87', 'shape', L.menuShapeHere],
        ['U-88', 'text', L.menuTextHere],
      ] as const
    ).map(([id, kind, label]): [string, Plan] => [
      id,
      {
        act: async (p) => {
          await openMenuAt(p, -150, 300);
          await expect(menuItem(p, `new-${kind}`)).toHaveText(label);
          await menuItem(p, `new-${kind}`).click();
        },
      },
    ]),
  ),
  // U-89~U-95: 메모 note_1(월드 왼쪽 아래 빈 곳)을 오른쪽 눌러 연 물건 메뉴의 항목
  'U-89': {
    start: (p) => addNote(p),
    act: async (p) => {
      await openMenuAt(p, NOTE_MID.x, NOTE_MID.y);
      await menuItem(p, 'layer-back').click();
    },
  },
  'U-90': {
    start: (p) => addNote(p, 'note_1', { layer: 'back' }),
    act: async (p) => {
      await openMenuAt(p, NOTE_MID.x, NOTE_MID.y);
      await menuItem(p, 'layer-front').click();
    },
  },
  'U-91': {
    start: async (p) => {
      await addNote(p);
      await addNote(p, 'note_2', { x: NOTE_AT.x + 210 });
    },
    act: async (p) => {
      await openMenuAt(p, NOTE_MID.x, NOTE_MID.y);
      await menuItem(p, 'to-top').click();
    },
  },
  'U-92': {
    start: async (p) => {
      await addNote(p);
      await addNote(p, 'note_2', { x: NOTE_AT.x + 210 });
    },
    act: async (p) => {
      await openMenuAt(p, NOTE_MID.x + 210, NOTE_MID.y);
      await menuItem(p, 'to-bottom').click();
    },
  },
  'U-93': {
    start: (p) => addNote(p),
    act: async (p) => {
      await openMenuAt(p, NOTE_MID.x, NOTE_MID.y);
      await menuItem(p, 'lock').click();
    },
  },
  'U-94': {
    start: async (p) => {
      await addArea(p, 'a1');
      await addNote(p);
    },
    act: async (p) => {
      await openMenuAt(p, NOTE_MID.x, NOTE_MID.y);
      await menuItem(p, 'move-to-tab').click();
      await menu(p).getByRole('menuitem', { name: 'a1', exact: true }).click();
    },
  },
  'U-95': {
    start: (p) => addNote(p),
    act: async (p) => {
      await openMenuAt(p, NOTE_MID.x, NOTE_MID.y);
      await menuItem(p, 'delete-object').click();
    },
  },
  // U-96~U-99·U-105~U-108: 막대 도구 단추 누름 = setTool 하나(U-97은 도형 ▾ 고르기의 "타원")
  'U-96': { act: (p) => pressTool(p, 'note') },
  'U-97': {
    act: async (p) => {
      await toolButtonOf(p, 'shape').focus();
      await p.keyboard.press('ArrowDown');
      const ellipse = ui(p).locator('[data-erd-shape-menu] [data-shape="ellipse"]');
      await expect(ellipse).toBeVisible();
      await ellipse.click();
    },
  },
  'U-98': { act: (p) => pressTool(p, 'text') },
  'U-99': { act: (p) => pressTool(p, 'line') },
  // U-100: 도구가 켜진 캔버스에서 Esc는 엔진 키(고르기로). API 쪽은 행의 setTool('select')
  'U-100': {
    start: async (p) => {
      await both(p, 'setTool', 'note');
      await p.evaluate(() => window.erdUiMap.focusHost('ui'));
    },
    act: (p) => p.keyboard.press('Escape'),
    actApi: (p) => p.evaluate(() => window.erdUiMap.on('api', 'setTool', 'select')),
  },
  // U-101: 막대 "메모"에 초점을 두고 Enter = 화면 가운데에 메모 하나(execute 하나, 뒤따르는 focusElement는 관찰 밖)
  'U-101': {
    act: async (p) => {
      await toolButtonOf(p, 'note').focus();
      await p.keyboard.press('Enter');
    },
  },
  // U-102: 메모를 두 번 눌러 연 글 편집 칸에 쓰고 Esc = updateCanvasObject { text } 하나
  'U-102': {
    start: (p) => addNote(p),
    act: async (p) => {
      const pt = await uiPoint(p, NOTE_MID.x, NOTE_MID.y);
      await p.mouse.dblclick(pt.x, pt.y);
      const input = ui(p).locator('textarea[data-erd-canvas-text]');
      await expect(input).toBeFocused();
      await p.keyboard.type('할 일');
      await p.keyboard.press('Escape');
      await expect(input).toHaveCount(0);
    },
  },
  // U-103: UI 쪽에서 고른 메모의 오른쪽 변 손잡이를 40 끈다. API 쪽은 UI 쪽 결과의 x·y·w·h로 updateCanvasObject 하나
  'U-103': {
    start: async (p) => {
      await addNote(p);
      const pt = await uiPoint(p, NOTE_MID.x, NOTE_MID.y);
      await p.mouse.click(pt.x, pt.y);
    },
    act: (p) =>
      dragWorld(
        p,
        { x: NOTE_AT.x + NOTE_AT.w, y: NOTE_MID.y },
        { x: NOTE_AT.x + NOTE_AT.w + 40, y: NOTE_MID.y },
      ),
    actApi: (p) => copyObjectToApi(p, 'note_1', ['x', 'y', 'w', 'h']),
  },
  // U-104: UI 쪽에서 고른 선 line_1의 끝(to) 손잡이를 빈 곳으로 끈다. API 쪽은 UI 쪽 결과의 from·to로 updateCanvasObject 하나
  'U-104': {
    start: async (p) => {
      await both(p, 'execute', {
        type: 'addCanvasObject',
        object: { id: 'line_1', kind: 'line', from: { x: -150, y: 300 }, to: { x: 50, y: 300 } },
      });
      const pt = await uiPoint(p, -50, 300);
      await p.mouse.click(pt.x, pt.y);
    },
    act: (p) => dragWorld(p, { x: 50, y: 300 }, { x: 90, y: 330 }),
    actApi: (p) => copyObjectToApi(p, 'line_1', ['from', 'to']),
  },
  'U-105': {
    start: (p) => both(p, 'setTool', 'hand'),
    act: (p) => pressTool(p, 'select'),
  },
  'U-106': { act: (p) => pressTool(p, 'hand') },
  'U-107': { act: (p) => pressTool(p, 'table') },
  'U-108': { act: (p) => pressTool(p, 'relationship') },
  // U-109: 관계 잇기 도구로 T1(member) 이름 → T2(orders) 이름을 누른다. API 쪽은 UI 쪽 새 관계의 두 테이블·종류로 addRelationship 하나
  'U-109': {
    start: (p) => both(p, 'setTool', 'relationship'),
    act: async (p) => {
      for (const id of ['member', 'orders']) {
        const pt = await namePoint(p, 'ui', id);
        await p.mouse.click(pt.x, pt.y);
        await frames(p, 2);
      }
    },
    actApi: (p) => copyNewRelationshipToApi(p),
  },
  // SPEC-PLUGIN-002 M5(design.md §11.3, D0): UI 쪽에만 도메인 플러그인을 붙인다. API 쪽은 기록한 execute(batch)·focusElement를 다시 부른다.
  // U-110: D0의 c1은 이미 d1 값이라 고르기만으로는 바뀌는 것이 없다. 시작 상태에서 두 쪽 c1 타입을 INTEGER로 바꿔 두고(연결 ID는 d1 그대로)
  // 섹션에서 d1을 고르면 적용이 타입 칸을 d1 값으로 되돌린다(plan.md 결정 D-M5-3)
  'U-110': {
    start: async (p) => {
      await domainOnUi(p);
      await c1Mismatch(p);
      await select(p, 'c1');
    },
    act: async (p) => {
      await part(p, 'inspector')
        .locator(`[data-erd-plugin-section="${DOMAIN_ID}/domain"] select`)
        .selectOption('d1');
    },
  },
  'U-111': {
    start: (p) => domainOnUi(p),
    act: async (p) => {
      const panel = domainPanel(p);
      await panel.getByLabel('이름', { exact: true }).fill('code');
      await panel.getByLabel('물리명', { exact: true }).fill('code');
      await panel.getByLabel('논리 타입', { exact: true }).selectOption('VARCHAR');
      await panel.getByLabel('길이', { exact: true }).fill('20');
      await panel.getByRole('button', { name: '만들기', exact: true }).click();
    },
  },
  // U-112: 점검 패널(M4)이 도메인 core 점검의 type-mismatch 결과를 보이면 그 결과 단추를 누른다 → focusElement('c1')
  'U-112': {
    start: async (p) => {
      await domainOnUi(p);
      await c1Mismatch(p);
      await expect(
        ui(p).locator('[data-erd-plugin-panel="/erd:checks"] [data-erd-checks-list] button', {
          hasText: 'differs from domain amount',
        }),
      ).toBeVisible();
    },
    act: (p) =>
      ui(p)
        .locator('[data-erd-plugin-panel="/erd:checks"] [data-erd-checks-list] button', {
          hasText: 'differs from domain amount',
        })
        .click(),
  },
  'U-113': {
    start: async (p) => {
      await domainOnUi(p);
      await domainPanel(p).getByRole('button', { name: '지우기 amount' }).click();
      await expect(ui(p).locator('[data-erd-dialog-layer] [role="dialog"]')).toBeVisible();
    },
    act: (p) =>
      ui(p)
        .locator('[data-erd-dialog-layer] [role="dialog"]')
        .getByRole('button', { name: '지우기', exact: true })
        .click(),
  },
  // 다대다를 매개 테이블로 풀기(2026-12-31 사용자 요청)
  'U-117': {
    start: async (p) => {
      await both(p, 'execute', { type: 'removeRelationship', relationshipId: 'r1' });
      await both(p, 'execute', {
        type: 'addRelationship',
        relationship: {
          id: 'mn',
          parentTableId: 'member',
          childTableId: 'orders',
          identifying: false,
          parentCardinality: 'zeroOrMany',
          childCardinality: 'zeroOrMany',
        },
      });
      await select(p, 'mn');
      await openLineMenu(p, 'mn');
    },
    act: (p) => menuItem(p, 'junction').click(),
  },
  // SPEC-PLUGIN-002 M2(design.md §11.3): UI 쪽에만 시험 플러그인 test.cmd를 붙인다. 명령 rename은 고른 테이블(t1 = member) 물리 이름 끝에
  // _x를 붙이는 execute(updateTable) 하나다. API 쪽은 기록한 그 호출을 다시 부른다
  'U-114': {
    start: async (p) => {
      await pluginsOnUi(p);
      await select(p, 'member');
    },
    act: async (p) => {
      await part(p, 'toolbar').locator('[data-erd-plugin-commands]').click();
      await part(p, 'toolbar').getByRole('menuitem', { name: CMD_RENAME }).click();
    },
  },
  'U-115': {
    start: async (p) => {
      await pluginsOnUi(p);
      await select(p, 'member');
      const pt = await namePoint(p, 'ui', 'member');
      await p.mouse.click(pt.x, pt.y, { button: 'right' });
    },
    act: (p) => menu(p).locator('[data-command="test.cmd:rename"]').click(),
  },
  'U-116': {
    start: async (p) => {
      await pluginsOnUi(p);
      await select(p, 'member');
    },
    act: async (p) => {
      await tool(p, L.filePanel).click();
      await part(p, 'importExportMenu').locator('[data-command="test.cmd:rename"]').click();
    },
  },
};

/**
 * SPEC-EDIT-001 design.md §9.1 행(U-72~U-77): 시작 상태가 G0 불러오기·메뉴 열기·새 컬럼 묶음처럼 행마다 달라 공용 행 시험 대신 아래 행 시험
 * (파일 끝 "SPEC-EDIT-001 U-7x")이 돈다. 행 시험은 이 표의 행 데이터(함수·명령·인자·관찰 경로)를 읽어 판정한다(M6 표 게이트)
 */
const EDIT_ROWS = new Set(['U-72', 'U-73', 'U-74', 'U-75', 'U-76', 'U-77']);
const rowOf = (id: string): ActionRow => {
  const row = ROWS.find((r) => r.id === id);
  if (!row) throw new Error(`no action-map row ${id}`);
  return row;
};

// [MODIFY, §D.2] SPEC-EDIT-001 M6(design.md §9.1 "행 수 71 → 77"): U-72~U-77이 표에 들어와 행 수와 실행 계획 조건이 바뀐다
// [MODIFY, §D.2] SPEC-AREA-001 M6(design.md §12.1, §9.3 "행 수 85"): U-78~U-85가 들어오고 U-18·U-19는 띠 조작으로 고친 행이다
// [MODIFY] SPEC-CANVAS-001 design.md §9(행 수 85 → 109): U-86~U-109가 들어오고 U-01·U-20은 편집 도구 막대로 고친 행이다
// [MODIFY] SPEC-PLUGIN-002 design.md §11.3(행 수 109 → 116): U-110~U-116이 들어온다. 그 행의 기능이 생기기 전까지는 대기 행 집합에 두고
// 실행 계획 검사에서 뺀다(M2 끝에 U-114~U-116, M5 끝에 U-110~U-113을 지운다). 그 행의 RED는 아래 행 시험(제목에 행 id)이 맡는다
// SPEC-PLUGIN-002 M2: U-114~U-116은 실행 계획이 생겨 대기 행에서 뺐다
// SPEC-PLUGIN-002 M5: U-110~U-113도 실행 계획이 생겨 대기 행 집합이 비었다
const PLUGIN2_PENDING = new Set<string>([]);
test('AC-UI-003 표 형식: 행 117개(SPEC-UI-001 U-01~U-39 + SPEC-DB-001 U-40~U-42 + SPEC-REL-001 U-43~U-54 + SPEC-UI-003 U-55~U-62 + SPEC-STYLE-001 U-63~U-67 + SPEC-VIEW-001 U-68~U-71 + SPEC-EDIT-001 U-72~U-77 + SPEC-AREA-001 U-78~U-85 + SPEC-CANVAS-001 U-86~U-109 + SPEC-PLUGIN-002 U-110~U-116 + 매개 테이블 U-117), 행마다 함수 하나·명령 하나 이하, 모든 행에 실행 계획 또는 행 시험이 있다', () => {
  expect(ROWS.map((r) => r.id)).toEqual(
    Array.from({ length: 117 }, (_, i) => `U-${String(i + 1).padStart(2, '0')}`),
  );
  for (const row of ROWS) {
    expect(row.function, row.id).toMatch(/^[a-zA-Z]+$/);
    if (PLUGIN2_PENDING.has(row.id)) continue;
    if (EDIT_ROWS.has(row.id)) expect(PLANS[row.id], row.id).toBeUndefined();
    else expect(PLANS[row.id], row.id).toBeDefined();
  }
});

// SPEC-UI-004 AC-SKB-007 (6): 행 시험이 아니다(행 수에 넣지 않는다). 결과 항목을 마우스로 누르면(Chromium은 누를 때 단추에 초점을 줌)
// focusElement는 정확히 한 번이고 초점은 검색칸으로 간다. 검색칸 ↓ 뒤 Enter(단추 기본 동작의 click)는 ↓ 하나·Enter 하나로 두 번이다
test('SPEC-UI-004 결과 누름 한 번 = focusElement 한 번', async ({ harness: page }) => {
  await page.evaluate(() => window.erdUiMap.mount());
  await frames(page);
  await openTool(page, L.searchOpen);
  const input = part(page, 'toolbar').locator(`input[aria-label="${L.search}"]`);
  const results = part(page, 'toolbar').locator('[data-erd-results]');
  const focusCount = (from: number) =>
    page.evaluate((f) => window.erdUiMap.calls('focusElement', f).length, from);
  // 마우스 누름
  await tool(page, L.search).fill('member_id');
  await expect(results).toBeVisible();
  let from = await page.evaluate(() => window.erdUiMap.mark());
  await results.locator('[data-id="orders.member_id"] > button').click();
  await frames(page);
  expect(await focusCount(from)).toBe(1);
  await expect(input).toBeFocused();
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false);
  expect((await page.evaluate(() => window.erdUiMap.state('ui'))).selection).toEqual([
    'orders.member_id',
  ]);
  // 실제 키보드: 검색칸 ↓ 뒤 Enter
  await input.fill('member_id');
  await expect(results).toBeVisible();
  from = await page.evaluate(() => window.erdUiMap.mark());
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await frames(page);
  expect(await focusCount(from)).toBe(2);
  await expect(input).toBeFocused();
  await expect(results).toBeHidden();
});

for (const row of ROWS.filter((r) => !EDIT_ROWS.has(r.id))) {
  test(`AC-UI-003 ${row.id} ${row.function}${row.command ? `(${row.command})` : ''} — ${row.kind}, ${row.observePath}`, async ({
    harness: page,
  }) => {
    const plan = PLANS[row.id] as Plan;
    await page.evaluate(() => window.erdUiMap.mount());
    await frames(page);
    // 두 캔버스 호스트의 크기가 같다
    const sizes = await page.evaluate(() => window.erdUiMap.hostSizes());
    expect(sizes).toEqual([
      [1000, 700],
      [1000, 700],
    ]);
    await plan.start?.(page);
    await frames(page, 4);

    // 기록 구간: 시작 상태 뒤부터(조작 없음 행 U-36·U-38은 mountUi부터)
    const from =
      row.id === 'U-36' || row.id === 'U-38'
        ? 0
        : await page.evaluate(() => window.erdUiMap.mark());
    const before = { ui: await snap(page, 'ui'), api: await snap(page, 'api') };
    const minimapRegion =
      row.id === 'U-36' || row.id === 'U-69'
        ? ((await page.evaluate(() => window.erdUiMap.calls('drawOverview', 0)))
            .map((a) => a[0] as { x: number; y: number; width: number; height: number } | null)
            .filter((r) => r !== null)
            .at(-1) ?? null)
        : null;
    if (minimapRegion) {
      expect(
        await page.evaluate((r) => window.erdUiMap.snapshot('api', 'apiBefore', r), minimapRegion),
      ).toBe(true);
    }
    const uiChanges = await changes(page, 'ui');
    const apiChanges = await changes(page, 'api');

    const ctx: { download?: string } = {};
    if (row.id === 'U-16') {
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        part(page, 'importExportMenu')
          .locator('[data-format="erd"] [data-action="export"]')
          .click(),
      ]);
      const path = await download.path();
      ctx.download = readFileSync(path, 'utf8');
    }
    await plan.act(page);
    await plan.settleUi?.(page, uiChanges);
    await frames(page, 4);

    let apiReturn: unknown;
    let uiFocus: string | null = null;
    if (plan.actApi) {
      apiReturn = await plan.actApi(page, from);
    } else if (row.function === 'setFocus') {
      // U-39: API 쪽 인자는 UI 쪽 조작 뒤 getFocus()의 요소 ID
      uiFocus = await page.evaluate(
        () => (window.erdUiMap.on('ui', 'getFocus') as { id: string } | null)?.id ?? null,
      );
      expect(uiFocus).not.toBeNull();
      apiReturn = await page.evaluate((id) => window.erdUiMap.on('api', 'setFocus', id), uiFocus);
    } else {
      apiReturn = await page.evaluate(
        ([n, f]) => window.erdUiMap.replay(n as string, f as number),
        [row.function, from] as const,
      );
    }
    await plan.settleApi?.(page, apiChanges);
    await frames(page, 4);
    const after = { ui: await snap(page, 'ui'), api: await snap(page, 'api') };

    // 감시: UI 쪽 기록에 그 행의 함수 호출이 하나 이상, execute 행은 명령 이름, 인자 값을 적은 행은 그 인자
    if (row.monitored) {
      const calls = await page.evaluate(
        ([n, f]) => window.erdUiMap.calls(n as string, f as number),
        [row.function, from] as const,
      );
      expect(calls.length, `${row.id} recorded ${row.function}`).toBeGreaterThan(0);
      if (row.command) {
        const want = COMMAND_ALIAS[row.command] ?? row.command;
        expect(
          calls.flatMap((a) => commandNames(a[0])),
          row.id,
        ).toContain(want);
      }
      if (row.literalArgs && row.literalArgs.length > 0) {
        expect(calls, row.id).toContainEqual(row.literalArgs);
      }
      if (REL_ROWS.has(row.id)) {
        // §15 행: 기록 구간의 변경 호출은 그 행의 호출 하나(+ U-49의 focusElement 하나)뿐이다. 읽기 호출(serialize 등)은 세지 않는다
        const names = await page.evaluate((f) => window.erdUiMap.names(f), from);
        expect(
          names.filter((n) => CHANGE_FUNCTIONS.has(n)),
          `${row.id} change calls`,
        ).toEqual([row.function, ...(FOLLOW_UPS[row.id] ?? [])]);
        if (row.id === 'U-49') {
          // 뒤따르는 focusElement의 인자는 방금 만든 관계 ID다. 규칙으로 만든 관계라 새 FK 컬럼도 새 ID다
          // (새 FK 이름은 member_id — 부모 컬럼이 이미 `member_`로 시작해 그대로. 같은 부모의 r1이 쓰는 orders.member_id에는 잇지 않고
          // `_N` 새 컬럼 member_id_2를 만든다, REQ-CORE-013 개정)
          const fresh = after.ui.ids.filter((id) => !before.ui.ids.includes(id));
          const rel = 'member(member.member_id)-orders(orders.member_id_2)';
          expect(fresh, 'U-49 new column and relationship').toEqual(['orders.member_id_2', rel]);
          expect(
            await page.evaluate((f) => window.erdUiMap.calls('focusElement', f), from),
            'U-49 focusElement',
          ).toEqual([[rel]]);
        }
      }
    }

    if (row.kind === 'change') {
      if (row.observePath === 'serialization') {
        const u = normalize(after.ui.erd, before.ui.ids, after.ui.ids);
        const a = normalize(after.api.erd, before.api.ids, after.api.ids);
        expect(u, `${row.id} serialization ui = api`).toBe(a);
        expect(after.ui.erd, `${row.id} ui changed`).not.toBe(before.ui.erd);
        expect(after.api.erd, `${row.id} api changed`).not.toBe(before.api.erd);
      } else if (row.observePath === 'viewState') {
        expectSameView(after.ui.state, after.api.state, `${row.id} view ui = api`);
        expect(sameView(after.ui.state, before.ui.state), `${row.id} ui view changed`).toBe(false);
        expect(sameView(after.api.state, before.api.state), `${row.id} api view changed`).toBe(
          false,
        );
      } else if (row.observePath === 'focusId') {
        expect(after.api.state.focus?.split(':')[1]).toBe(uiFocus);
        expect(after.ui.state.focus?.split(':')[1]).toBe(after.api.state.focus?.split(':')[1]);
        expect(before.ui.state.focus).not.toBe(after.ui.state.focus);
        expect(before.api.state.focus).not.toBe(after.api.state.focus);
      }
    } else {
      if (row.observePath === 'framePixels') {
        if (!minimapRegion) throw new Error('no drawOverview region recorded');
        expect(
          await page.evaluate((r) => window.erdUiMap.snapshot('ui', 'uiAfter', r), minimapRegion),
        ).toBe(true);
        expect(
          await page.evaluate((r) => window.erdUiMap.snapshot('api', 'apiAfter', r), minimapRegion),
        ).toBe(true);
        expect(
          await page.evaluate(() => window.erdUiMap.diff('uiAfter', 'apiAfter')),
        ).toBeLessThanOrEqual(0.001);
        expect(
          await page.evaluate(() => window.erdUiMap.diff('apiBefore', 'apiAfter')),
        ).toBeGreaterThan(0.001);
      } else {
        await plan.read?.(page, apiReturn, ctx);
      }
      // 읽기 행: 두 에디터 모두 실행 전후의 직렬화와 화면 상태가 같다
      for (const side of ['ui', 'api'] as const) {
        expect(after[side].erd, `${row.id} ${side} serialization unchanged`).toBe(before[side].erd);
        expectSameView(after[side].state, before[side].state, `${row.id} ${side} view unchanged`);
      }
    }
  });
}

// SPEC-EDIT-001 M2 U-72(design.md §9.1): 그룹 메뉴 "그룹 삭제" 누름 → execute(removeGroup), 변경, 시작 상태 G0·g1 메뉴 열림, 관찰 경로 직렬화.
// M6 표 게이트: 행 데이터(action-map.json U-72)의 함수·명령·종류·관찰 경로로 판정한다. 같은 감시·다시 부르기로 두 쪽 직렬화를 비교한다
test('SPEC-EDIT-001 U-72 그룹 메뉴 "그룹 삭제" — execute(removeGroup), 직렬화', async ({
  harness: page,
}) => {
  const row = rowOf('U-72');
  expect([row.function, row.command, row.kind, row.observePath]).toEqual([
    'execute',
    'removeGroup',
    'change',
    'serialization',
  ]);
  await page.evaluate(() => window.erdUiMap.mount());
  await frames(page);
  await both(page, 'load', { format: 'json', text: JSON.stringify(groupSchema()) });
  await center(page, 450, 200);
  await frames(page, 4);
  // g1 상자 왼쪽 띠(테이블 밖): 월드 (392, 200) → UI 쪽 페이지 점(화면 중심 (450, 200), 1000×700, 배율 1)
  const pt = { x: 392 - (450 - 500), y: 200 - (200 - 350) };
  expect(
    await page.evaluate(([x, y]) => document.elementFromPoint(x as number, y as number)?.tagName, [
      pt.x,
      pt.y,
    ] as const),
  ).toBe('CANVAS');
  await page.mouse.click(pt.x, pt.y, { button: 'right' });
  await expect(menu(page)).toBeVisible();
  const before = { ui: await snap(page, 'ui'), api: await snap(page, 'api') };
  const from = await page.evaluate(() => window.erdUiMap.mark());
  await expect(menuItem(page, 'delete-group')).toHaveText(L.deleteGroup);
  await menuItem(page, 'delete-group').click();
  await frames(page, 4);
  const names = await page.evaluate((f) => window.erdUiMap.names(f), from);
  expect(names.filter((n) => CHANGE_FUNCTIONS.has(n))).toEqual([row.function]);
  const execs = await page.evaluate(([n, f]) => window.erdUiMap.calls(n as string, f as number), [
    row.function,
    from,
  ] as const);
  expect(execs.flatMap((a) => commandNames(a[0]))).toEqual([row.command]);
  await page.evaluate(([n, f]) => window.erdUiMap.replay(n as string, f as number), [
    row.function,
    from,
  ] as const);
  await frames(page, 4);
  const after = { ui: await snap(page, 'ui'), api: await snap(page, 'api') };
  expect(after.ui.erd).toBe(after.api.erd);
  expect(after.ui.erd).not.toBe(before.ui.erd);
  expect(after.api.erd).not.toBe(before.api.erd);
  const depth = await page.evaluate(() => [
    window.erdUiMap.undoDepth('ui'),
    window.erdUiMap.undoDepth('api'),
  ]);
  expect(depth[0]).toBe(depth[1]);
});

// SPEC-EDIT-001 M3 U-73·U-74(design.md §9.1): 그룹 메뉴 "접기" 누름, 속성 패널 그룹 카드 "접기" 체크 → execute(updateGroup { collapsed: true }),
// 변경, 시작 상태 G0(U-74는 g1 선택), 관찰 경로 직렬화. M6 표 게이트: 행 데이터로 판정한다(U-72와 같은 방식)
for (const id of ['U-73', 'U-74'] as const) {
  test(`SPEC-EDIT-001 ${id} ${id === 'U-73' ? '그룹 메뉴 "접기"' : '그룹 카드 "접기" 체크'} — execute(updateGroup), 직렬화`, async ({
    harness: page,
  }) => {
    const row = rowOf(id);
    expect([row.part, row.function, row.command, row.kind, row.observePath]).toEqual([
      id === 'U-73' ? 'contextMenu' : 'inspector',
      'execute',
      'updateGroup',
      'change',
      'serialization',
    ]);
    await page.evaluate(() => window.erdUiMap.mount());
    await frames(page);
    await both(page, 'load', { format: 'json', text: JSON.stringify(groupSchema()) });
    await center(page, 450, 200);
    await frames(page, 4);
    // g1 상자 왼쪽 띠(테이블 밖): 월드 (392, 200) → UI 쪽 페이지 점(U-72와 같음)
    const pt = { x: 392 - (450 - 500), y: 200 - (200 - 350) };
    let from: number;
    let before: { ui: Awaited<ReturnType<typeof snap>>; api: Awaited<ReturnType<typeof snap>> };
    if (id === 'U-73') {
      await page.mouse.click(pt.x, pt.y, { button: 'right' });
      await expect(menu(page)).toBeVisible();
      before = { ui: await snap(page, 'ui'), api: await snap(page, 'api') };
      from = await page.evaluate(() => window.erdUiMap.mark());
      await expect(menuItem(page, 'collapse-group')).toHaveText(L.collapseGroup);
      await menuItem(page, 'collapse-group').click();
    } else {
      await page.mouse.click(pt.x, pt.y);
      await frames(page, 4);
      const box = page.locator('[data-erd-part="inspector"] [data-field="collapsed"]').first();
      await expect(box).toBeVisible();
      await expect(box).not.toBeChecked();
      before = { ui: await snap(page, 'ui'), api: await snap(page, 'api') };
      from = await page.evaluate(() => window.erdUiMap.mark());
      await box.click();
    }
    await frames(page, 4);
    const names = await page.evaluate((f) => window.erdUiMap.names(f), from);
    expect(names.filter((n) => CHANGE_FUNCTIONS.has(n))).toEqual([row.function]);
    const execs = await page.evaluate(([n, f]) => window.erdUiMap.calls(n as string, f as number), [
      row.function,
      from,
    ] as const);
    expect(execs.flatMap((a) => commandNames(a[0]))).toEqual([row.command]);
    await page.evaluate(([n, f]) => window.erdUiMap.replay(n as string, f as number), [
      row.function,
      from,
    ] as const);
    await frames(page, 4);
    const after = { ui: await snap(page, 'ui'), api: await snap(page, 'api') };
    expect(after.ui.erd).toBe(after.api.erd);
    expect(after.ui.erd).not.toBe(before.ui.erd);
    expect(after.ui.erd).toContain('[collapsed]');
    const depth = await page.evaluate(() => [
      window.erdUiMap.undoDepth('ui'),
      window.erdUiMap.undoDepth('api'),
    ]);
    expect(depth[0]).toBe(depth[1]);
  });
}

// SPEC-EDIT-001 M4 U-75(design.md §9.1): 툴바 검색 그룹 결과 고르기 → focusElement('g1'), 변경(선택·화면), 시작 상태 G0·질의 "주문 처리",
// 관찰 경로 선택·화면 상태(표에서는 화면 상태). M6 표 게이트: 행 데이터(함수·글자 그대로의 인자)로 판정한다(U-72와 같은 방식)
test('SPEC-EDIT-001 U-75 툴바 검색 그룹 결과 고르기 — focusElement, 선택·화면 상태', async ({
  harness: page,
}) => {
  const row = rowOf('U-75');
  expect([row.function, row.literalArgs, row.kind, row.observePath]).toEqual([
    'focusElement',
    ['g1'],
    'change',
    'viewState',
  ]);
  await page.evaluate(() => window.erdUiMap.mount());
  await frames(page);
  await both(page, 'load', { format: 'json', text: JSON.stringify(groupSchema()) });
  await center(page, 5000, 5000);
  await frames(page, 4);
  await openTool(page, L.searchOpen);
  await tool(page, L.search).fill('주문 처리');
  const item = part(page, 'toolbar').locator('[data-erd-results] [data-id="g1"] button');
  await expect(item.locator('[data-erd-owner]')).toHaveText(L.group);
  const before = { ui: await snap(page, 'ui'), api: await snap(page, 'api') };
  const from = await page.evaluate(() => window.erdUiMap.mark());
  await item.click();
  await frames(page, 4);
  const names = await page.evaluate((f) => window.erdUiMap.names(f), from);
  expect(names.filter((n) => CHANGE_FUNCTIONS.has(n))).toEqual([row.function]);
  expect(
    await page.evaluate(([n, f]) => window.erdUiMap.calls(n as string, f as number), [
      row.function,
      from,
    ] as const),
  ).toEqual([row.literalArgs]);
  await page.evaluate(([n, f]) => window.erdUiMap.replay(n as string, f as number), [
    row.function,
    from,
  ] as const);
  await frames(page, 4);
  const after = { ui: await snap(page, 'ui'), api: await snap(page, 'api') };
  expect(after.ui.erd).toBe(before.ui.erd);
  expect(after.ui.state.selection).toEqual(['g1']);
  expectSameView(after.ui.state, after.api.state, 'U-75');
  expect(sameView(after.ui.state, before.ui.state)).toBe(false);
});

// SPEC-EDIT-001 M1 U-76·U-77(design.md §9.1): 새 컬럼 편집기의 편집 묶음. M6 표 게이트: 행 데이터(첫 공개 함수 beginTransaction, 종류,
// 관찰 경로 직렬화)로 판정한다. 같은 감시·다시 부르기 방식으로 두 쪽의 직렬화와 실행 취소 단계 수를 비교한다
for (const id of ['U-76', 'U-77'] as const) {
  test(`SPEC-EDIT-001 ${id} 새 컬럼 편집기 ${id === 'U-76' ? '이름 Enter' : 'Escape'} — beginTransaction → execute(addColumn) → ${id === 'U-76' ? 'execute(updateColumn) → commit' : 'cancel'}`, async ({
    harness: page,
  }) => {
    const mapRow = rowOf(id);
    expect([mapRow.part, mapRow.function, mapRow.command, mapRow.kind, mapRow.observePath]).toEqual(
      [
        'inlineEditor',
        'beginTransaction',
        null,
        id === 'U-76' ? 'change' : 'read',
        'serialization',
      ],
    );
    await page.evaluate(() => window.erdUiMap.mount());
    await frames(page);
    for (const side of ['ui', 'api'] as const) {
      const pt = await cellPoint(page, side, 'member.email', 'name');
      await page.mouse.click(pt.x, pt.y);
    }
    await frames(page, 4);
    const from = await page.evaluate(() => window.erdUiMap.mark());
    const before = await page.evaluate(() => window.erdUiMap.erd('api'));
    const row = ui(page).locator('button[data-erd-add-row]');
    await expect(row).toBeVisible();
    await row.click();
    const input = part(page, 'inlineEditor').locator('input');
    await expect(input).toHaveValue('column_1');
    if (id === 'U-76') {
      await input.fill('nickname');
      await input.press('Enter');
      // 연속 추가로 열린 다음 새 컬럼은 Escape로 버린다(그 묶음도 기록·다시 부르기에 든다)
      await expect(input).toHaveValue('column_2');
    }
    await input.press('Escape');
    await frames(page, 4);
    const names = await page.evaluate((f) => window.erdUiMap.replayTransaction(f), from);
    expect(names.slice(0, id === 'U-76' ? 4 : 3)).toEqual(
      id === 'U-76'
        ? [mapRow.function, 'execute', 'execute', 'tx.commit']
        : [mapRow.function, 'execute', 'tx.cancel'],
    );
    const execs = await page.evaluate((f) => window.erdUiMap.calls('execute', f), from);
    expect(execs.flatMap((a) => commandNames(a[0])).slice(0, id === 'U-76' ? 2 : 1)).toEqual(
      id === 'U-76' ? ['addColumn', 'updateColumn'] : ['addColumn'],
    );
    await frames(page, 4);
    const [uiErd, apiErd] = await page.evaluate(() => [
      window.erdUiMap.erd('ui'),
      window.erdUiMap.erd('api'),
    ]);
    expect(uiErd).toBe(apiErd);
    if (id === 'U-77') expect(apiErd).toBe(before);
    const depth = await page.evaluate(() => [
      window.erdUiMap.undoDepth('ui'),
      window.erdUiMap.undoDepth('api'),
    ]);
    expect(depth).toEqual(id === 'U-76' ? [1, 1] : [0, 0]);
  });
}
