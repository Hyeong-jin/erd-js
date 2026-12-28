import type { Page } from '@playwright/test';
import { expect, test } from './support/fixtures.js';
import type { EditorSlot, FocusLogEntry } from './support/harness-types.js';

// AC-ENG-015 컬럼 순서, 단축키, 2단계 키보드 이동, F6 비처리, 초점 설정, 클립보드 (REQ-ENG-015, T-042~T-045).
// Given 같은 페이지의 에디터 두 개(그리고 (5)에서 만드는 셋째, 모두 내장 UI 없음). 첫 에디터에는 화면 순서로 T1, T2, T3이 있고,
//       T1에는 컬럼 c1, c2, c3과 모델 순서로 관계 r1(T1이 부모), r2(T1이 자식)가 있다(test/support/keyboard-schema.ts).
//       페이지에는 에디터 뒤에 초점을 받을 수 있는 버튼 B가 있고, 첫 에디터 컨테이너의 부모 요소 P에 keydown을 기록하는 리스너 L이 있다.
// 입력은 실제 포인터·키보드(page.mouse, page.keyboard)와 시스템 클립보드다. Mod = ControlOrMeta(macOS Cmd, 그 밖 Ctrl).
// (2)의 §6.3 표 가운데 Tab·Shift+Tab·Enter·Escape(테이블 안 수준) 행은 (3)의 순서로, Mod+C·Mod+V 행은 (4)로 확인한다.
// (1)·(2)는 포인터 클릭으로 선택하며 엔진 키보드 초점을 건드리지 않는다(초점은 키보드와 setFocus만 바꾼다). 그래서 (3)의 첫 Tab이 T1로 간다.

const ZOOM = 0.8;

const m = <T>(page: Page, fn: (slot: EditorSlot) => T, slot: EditorSlot = 'first') =>
  page.evaluate(fn as never, slot) as Promise<T>;
const selection = (page: Page, slot: EditorSlot = 'first') =>
  page.evaluate((s) => window.erdMulti.getSelection(s), slot);
const focusOf = (page: Page, slot: EditorSlot = 'first') =>
  page.evaluate((s) => window.erdMulti.getFocus(s), slot);
const tables = (page: Page, slot: EditorSlot = 'first') =>
  page.evaluate((s) => window.erdMulti.tableIds(s), slot);

async function clickHeader(page: Page, tableId: string): Promise<void> {
  const at = await page.evaluate((id) => window.erdMulti.headerPoint('first', id), tableId);
  await page.mouse.click(at.x, at.y);
}

test('AC-ENG-015: 컬럼 순서, 단축키, 2단계 키보드 이동, F6 비처리, 초점 설정, 클립보드', async ({
  harness: page,
}) => {
  test.setTimeout(120_000);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.evaluate(async (zoom) => {
    const h = window.erdMulti;
    await h.mount({ fixture: 'keyboard', editors: 2 });
    h.setViewport('first', { x: -10, y: -10, zoom });
    await h.settle('first');
  }, ZOOM);
  const initialJson = await m(page, (s) => window.erdMulti.modelJson(s));

  // ── (1) 컬럼 순서: c2 손잡이(왼쪽 가장자리 다음, 월드 22 = 화면 17.6px)를 끌어 c3 행에 놓기 → 실행 취소 한 번.
  // SPEC-REL-001 개정 A5: 순서 손잡이 구역이 옆면 안쪽 12~24 화면 px로 옮겨져 누르는 점을 월드 12 → 22로 바꿨다
  // 표기 개정(T-069): 놓을 자리는 끄는 컬럼이 속한 영역 안으로 제한된다(c1은 PK 영역이라 c3 행으로 못 간다) — 나머지 영역의 c2를 끈다
  const from = await page.evaluate(() => window.erdMulti.rowPoint('first', 'T1', 1, 22));
  const to = await page.evaluate(() => window.erdMulti.rowPoint('first', 'T1', 2, 22));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 4 });
  expect(await m(page, (s) => window.erdMulti.inputMode(s))).toBe('reordering');
  await page.mouse.up();
  const cols = () => page.evaluate(() => window.erdMulti.columnIds('first', 'T1'));
  expect(await cols()).toEqual(['c1', 'c3', 'c2']);
  await page.keyboard.press('ControlOrMeta+Z');
  expect(await cols()).toEqual(['c1', 'c2', 'c3']);
  expect(await m(page, (s) => window.erdMulti.canUndo(s))).toBe(false);
  console.log('[AC-ENG-015 (1)] reorder c2 → 2 then undo: ok');

  // ── (2) 단축키
  const log: string[] = [];
  await clickHeader(page, 'T3');
  expect(await selection(page)).toEqual(['T3']);
  await page.keyboard.press('Delete');
  expect(await tables(page)).toEqual(['T1', 'T2']);
  log.push('Delete');
  await page.keyboard.press('ControlOrMeta+Z');
  expect(await tables(page)).toEqual(['T1', 'T2', 'T3']);
  log.push('Mod+Z');
  await page.keyboard.press('ControlOrMeta+Shift+Z');
  expect(await tables(page)).toEqual(['T1', 'T2']);
  log.push('Mod+Shift+Z');
  await page.keyboard.press('ControlOrMeta+Z');
  await page.keyboard.press('Control+y');
  expect(await tables(page)).toEqual(['T1', 'T2']);
  log.push('Ctrl+Y');
  await page.keyboard.press('ControlOrMeta+Z');
  await clickHeader(page, 'T3');
  await page.keyboard.press('Backspace');
  expect(await tables(page)).toEqual(['T1', 'T2']);
  log.push('Backspace');
  await page.keyboard.press('ControlOrMeta+Z');
  await page.keyboard.press('ControlOrMeta+A');
  expect(await selection(page)).toEqual(['T1', 'T2', 'T3']);
  log.push('Mod+A');
  await clickHeader(page, 'T3');
  const p0 = await page.evaluate(() => window.erdMulti.modelPosition('first', 'T3'));
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+ArrowDown');
  const p1 = await page.evaluate(() => window.erdMulti.modelPosition('first', 'T3'));
  expect(p1).toEqual({ x: (p0?.x ?? 0) + 1, y: (p0?.y ?? 0) + 10 });
  log.push('Arrow +1px', 'Shift+Arrow +10px');
  // 누르고 있는 동안이 한 실행 취소 단위: 반복 keydown 5번 뒤 한 번 놓기 → 실행 취소 한 번으로 돌아온다
  await page.keyboard.down('ArrowLeft');
  for (let k = 0; k < 4; k++) await page.keyboard.down('ArrowLeft');
  await page.keyboard.up('ArrowLeft');
  const p2 = await page.evaluate(() => window.erdMulti.modelPosition('first', 'T3'));
  expect(p2).toEqual({ x: (p1?.x ?? 0) - 5, y: p1?.y });
  await page.keyboard.press('ControlOrMeta+Z');
  expect(await page.evaluate(() => window.erdMulti.modelPosition('first', 'T3'))).toEqual(p1);
  log.push('held Arrow = one undo');
  await page.keyboard.press('ControlOrMeta+Z');
  await page.keyboard.press('ControlOrMeta+Z');
  await page.keyboard.press('Escape');
  expect(await selection(page)).toEqual([]);
  log.push('Escape clears selection');
  expect(await m(page, (s) => window.erdMulti.modelJson(s))).toBe(initialJson);
  expect(await focusOf(page)).toBeNull();
  console.log(`[AC-ENG-015 (2)] shortcuts ok: ${log.join(', ')}`);

  // ── (3) 첫 에디터 컨테이너에 초점을 두고 Tab, Tab, Shift+Tab, Enter, Tab ×5, Shift+Tab, ArrowRight, Escape, Tab, Tab, Tab
  await page.evaluate(() => {
    window.erdMulti.focusContainer('first');
    window.erdMulti.clearFocusLog('first');
  });
  const seq: { key: string; expect: string }[] = [
    { key: 'Tab', expect: 'T1' },
    { key: 'Tab', expect: 'T2' },
    { key: 'Shift+Tab', expect: 'T1' },
    { key: 'Enter', expect: 'c1' },
    { key: 'Tab', expect: 'c2' },
    { key: 'Tab', expect: 'c3' },
    { key: 'Tab', expect: 'r1' },
    { key: 'Tab', expect: 'r2' },
    { key: 'Tab', expect: 'c1' },
    { key: 'Shift+Tab', expect: 'r2' },
  ];
  const observed: string[] = [];
  for (const step of seq) {
    await page.keyboard.press(step.key);
    const f = await focusOf(page);
    const sel = await selection(page);
    observed.push(`${step.key}→${f?.id}/${sel.join(',')}`);
    expect(f?.id).toBe(step.expect);
    expect(sel).toEqual([step.expect]);
  }
  await page.keyboard.press('Escape');
  expect(await focusOf(page)).toEqual({ kind: 'table', id: 'T1', level: 'table', tableId: null });
  const t1Before = await page.evaluate(() => window.erdMulti.modelPosition('first', 'T1'));
  await page.keyboard.press('ArrowRight');
  const t1After = await page.evaluate(() => window.erdMulti.modelPosition('first', 'T1'));
  expect(t1After).toEqual({ x: (t1Before?.x ?? 0) + 1, y: t1Before?.y });
  expect(await selection(page)).toEqual(['T1']);
  await page.keyboard.press('Tab');
  expect((await focusOf(page))?.id).toBe('T2');
  await page.keyboard.press('Tab');
  expect((await focusOf(page))?.id).toBe('T3');
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => window.erdMulti.activeElementId())).toBe('B');
  expect(await selection(page)).toEqual(['T3']);
  const focusLog = await m(page, (s) => window.erdMulti.focusLog(s));
  console.log(
    `[AC-ENG-015 (3)] ${observed.join(' ')} | focuschange=${focusLog.map((f) => f?.id).join(',')}`,
  );
  expect(focusLog.map((f) => f?.id)).toEqual([
    'T1',
    'T2',
    'T1',
    'c1',
    'c2',
    'c3',
    'r1',
    'r2',
    'c1',
    'r2',
    'T1',
    'T2',
    'T3',
  ]);

  // ── (4) 첫 에디터에서 테이블 하나(T3, 선택 그대로)를 복사해 둘째 에디터에 붙여 넣기
  await page.evaluate(() => window.erdMulti.focusContainer('first'));
  await page.keyboard.press('ControlOrMeta+C');
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  console.log(`[AC-ENG-015 (4)] clipboard text/plain=${JSON.stringify(copied.slice(0, 60))}…`);
  expect(copied.startsWith('erd 1')).toBe(true);
  expect(copied).toContain('t3');
  const secondBefore = await tables(page, 'second');
  await page.evaluate(() => window.erdMulti.focusContainer('second'));
  await page.keyboard.press('ControlOrMeta+V');
  const secondAfter = await tables(page, 'second');
  const added = secondAfter.filter((id) => !secondBefore.includes(id));
  console.log(`[AC-ENG-015 (4)] second editor new tables=${JSON.stringify(added)}`);
  expect(added).toHaveLength(1);
  expect(secondBefore).not.toContain(added[0]);

  // ── (5) P 안의 새 컨테이너에 같은 데이터로 셋째 에디터 → Tab(T1), Enter(c1), Tab(c2) → F6, Shift+F6
  await page.evaluate(async () => {
    await window.erdMulti.addThird();
    window.erdMulti.focusContainer('third');
  });
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  const c2: FocusLogEntry = { kind: 'column', id: 'c2', level: 'inner', tableId: 'T1' };
  expect(await focusOf(page, 'third')).toEqual(c2);
  await page.evaluate(() => {
    window.erdMulti.clearKeyLog();
    window.erdMulti.clearFocusLog('third');
  });
  await page.keyboard.press('F6');
  await page.keyboard.press('Shift+F6');
  // Shift+F6을 누르면 Shift 자체의 keydown도 L에 온다. 판정 대상은 F6 keydown이다
  const keys = await page.evaluate(() => window.erdMulti.keyLog());
  console.log(`[AC-ENG-015 (5)] listener L=${JSON.stringify(keys)}`);
  expect(keys.filter((k) => k.key === 'F6')).toEqual([
    { key: 'F6', shift: false, defaultPrevented: false },
    { key: 'F6', shift: true, defaultPrevented: false },
  ]);
  expect(await focusOf(page, 'third')).toEqual(c2);
  expect(await selection(page, 'third')).toEqual(['c2']);
  expect(await m(page, (s) => window.erdMulti.focusLog(s), 'third')).toEqual([]);

  // ── (6) v = getFocus(), 버튼 B로 초점, setFocus(T3), setFocus(v), 새 컨테이너에 초점, Tab
  const v = await focusOf(page, 'third');
  await page.focus('#B');
  await page.evaluate(() => window.erdMulti.setFocus('third', 'T3'));
  expect(await focusOf(page, 'third')).toEqual({
    kind: 'table',
    id: 'T3',
    level: 'table',
    tableId: null,
  });
  expect(await selection(page, 'third')).toEqual(['c2']);
  await page.evaluate((value) => window.erdMulti.setFocus('third', value as FocusLogEntry), v);
  expect(await focusOf(page, 'third')).toEqual(v);
  expect(await selection(page, 'third')).toEqual(['c2']);
  const setLog = await m(page, (s) => window.erdMulti.focusLog(s), 'third');
  expect(setLog).toEqual([{ kind: 'table', id: 'T3', level: 'table', tableId: null }, v]);
  await page.evaluate(() => window.erdMulti.focusContainer('third'));
  await page.keyboard.press('Tab');
  expect(await focusOf(page, 'third')).toEqual({ ...c2, id: 'c3' });
  expect(await selection(page, 'third')).toEqual(['c3']);
  console.log(`[AC-ENG-015 (6)] v=${JSON.stringify(v)} setFocus log=${setLog.length} final=c3`);
});
