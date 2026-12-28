// AC-ENG-021 공개 API 닫힌 목록 — 행별 동작 확인 (SPEC-ENGINE-001 T-062, design.md §8.1, REQ-ENG-021).
// 이름 목록 비교(남는 것 0, 빠진 것 0)는 test/editor/public-api-closed-list.test.ts, SPEC-UI-001 §3 부분 집합은
// scripts/check-ui-api-subset.mjs가 맡는다. 여기서는 내장 UI 없이 만든 에디터에서 표의 각 행을 호출하고 결과를 읽는다.
// 이름 사각형(1px 이내)과 축소 그림(영역 밖 픽셀 변화 0)은 e2e/api-overlay.spec.ts, relayout은 e2e/layout.spec.ts(AC-ENG-020)가 본다.
import type { Page } from '@playwright/test';
import { expect, test } from './support/fixtures.js';

const frames = (page: Page, n = 3) =>
  page.evaluate(async (count) => {
    for (let k = 0; k < count; k++) await new Promise((r) => requestAnimationFrame(() => r(null)));
  }, n);

test('AC-ENG-021: 검색·이동, 마우스 올림 정보, 선택 설명, 초점, 선택 순서, 알림 한 번씩, 테마·배율·선택 확대·형식', async ({
  harness: page,
}) => {
  await page.evaluate(() => window.erdApi.mount());
  await frames(page);

  // 검색은 논리명과 물리명 모두로 결과를 돌려주고, 결과로 이동한 뒤 결과 테이블 중심이 화면 중심에서 2px 이내, 선택은 그 요소 하나
  const search = await page.evaluate(() => {
    const e = window.erdApi.editor();
    return {
      logical: e.search('회원').map((r) => `${r.kind}:${r.id}`),
      physical: e.search('member').map((r) => `${r.kind}:${r.id}`),
    };
  });
  expect(search.logical).toEqual(expect.arrayContaining(['table:member', 'column:member.id']));
  expect(search.physical).toEqual(
    expect.arrayContaining(['table:member', 'column:member.id', 'column:orders.member_id']),
  );
  const focus = [] as {
    id: string;
    ok: boolean;
    center: { dx: number; dy: number };
    selection: string[];
    zoom: number;
  }[];
  for (const id of ['member', 'member.email', 'r_orders']) {
    await page.evaluate(() => window.erdApi.editor().setViewport({ x: 5000, y: 5000, zoom: 0.8 }));
    const ok = await page.evaluate((x) => window.erdApi.editor().focusElement(x), id);
    await frames(page);
    focus.push(
      await page.evaluate(
        ({ id, ok }) => {
          const e = window.erdApi.editor();
          const table = id === 'r_orders' ? 'orders' : 'member';
          const r = window.erdApi.tableScreenRect(table);
          return {
            id,
            ok,
            center: {
              dx: (r ? r.x + r.width / 2 : NaN) - 640,
              dy: (r ? r.y + r.height / 2 : NaN) - 400,
            },
            selection: e.getSelection(),
            zoom: e.getViewport().zoom,
          };
        },
        { id, ok },
      ),
    );
  }
  console.log(`[AC-ENG-021 search/focusElement] ${JSON.stringify({ search, focus })}`);
  for (const f of focus) {
    expect(f.ok).toBe(true);
    expect(Math.abs(f.center.dx)).toBeLessThanOrEqual(2);
    expect(Math.abs(f.center.dy)).toBeLessThanOrEqual(2);
    expect(f.selection).toEqual([f.id]);
    expect(f.zoom).toBe(0.8);
  }

  // 마우스 올림 정보: 컬럼은 설명·타입·NULL 여부, 관계는 이름·부모와 자식 카디널리티·식별 여부
  const hoverInfo = await page.evaluate(() => {
    const e = window.erdApi.editor();
    return { column: e.getHoverInfo('member.email'), relationship: e.getHoverInfo('r_orders') };
  });
  console.log(`[AC-ENG-021 getHoverInfo] ${JSON.stringify(hoverInfo)}`);
  expect(hoverInfo.column).toMatchObject({
    kind: 'column',
    comment: '로그인 이메일',
    dataType: 'VARCHAR(255)',
    nullable: false,
  });
  expect(hoverInfo.relationship).toMatchObject({
    kind: 'relationship',
    name: '주문자',
    parentCardinality: 'zeroOrOne',
    childCardinality: 'oneOrMany',
    identifying: false,
  });

  // 선택 설명 문구
  const described = await page.evaluate(() => {
    const e = window.erdApi.editor();
    e.focusElement('member');
    return e.describeSelection();
  });
  console.log(`[AC-ENG-021 describeSelection] ${described}`);
  expect(described).toBe('회원(member) 테이블, 컬럼 12개, 관계 3개');

  // 키보드 초점 설정 뒤 초점 조회 결과와 초점 변경 알림의 ID가 같다(선택은 그대로)
  const focusRow = await page.evaluate(() => {
    const h = window.erdApi;
    const before = h.events().focuschange.length;
    h.editor().setFocus('orders');
    return {
      getFocus: h.editor().getFocus()?.id ?? null,
      notified: h.events().focuschange.slice(before),
      selection: h.editor().getSelection(),
    };
  });
  console.log(`[AC-ENG-021 setFocus] ${JSON.stringify(focusRow)}`);
  expect(focusRow.notified).toEqual(['orders']);
  expect(focusRow.getFocus).toBe('orders');
  expect(focusRow.selection).toEqual(['member']);

  // 선택 조회는 클릭, Shift 클릭으로 고른 요소 ID를 고른 순서대로. 선택 알림은 바뀔 때마다 한 번
  await page.evaluate(() => window.erdApi.editor().setViewport({ x: -450, y: -60, zoom: 1 }));
  await frames(page);
  const before = await page.evaluate(() => window.erdApi.events().selectionchange.length);
  const empty = { x: 1200, y: 30 };
  await page.mouse.click(empty.x, empty.y);
  const pReview = await page.evaluate(() => window.erdApi.pagePoint('review'));
  const pMember = await page.evaluate(() => window.erdApi.pagePoint('member'));
  if (!pReview || !pMember) throw new Error('name rects not drawn');
  await page.mouse.click(pReview.x, pReview.y);
  await page.keyboard.down('Shift');
  await page.mouse.click(pMember.x, pMember.y);
  await page.keyboard.up('Shift');
  await frames(page);
  const order = await page.evaluate(
    (b) => ({
      selection: window.erdApi.editor().getSelection(),
      notified: window.erdApi.events().selectionchange.slice(b),
    }),
    before,
  );
  console.log(`[AC-ENG-021 getSelection order] ${JSON.stringify(order)}`);
  expect(order.selection).toEqual(['review', 'member']);
  expect(order.notified).toEqual([[], ['review'], ['review', 'member']]);

  // 마우스 올림 알림: 컬럼에 올리면 한 번, 같은 행 안에서 움직이면 없음, 떠나면 null 한 번
  const hoverBefore = await page.evaluate(() => window.erdApi.events().hover.length);
  const pEmail = await page.evaluate(() => window.erdApi.pagePoint('member.email'));
  if (!pEmail) throw new Error('column name rect not drawn');
  await page.mouse.move(pEmail.x, pEmail.y);
  await frames(page, 2);
  await page.mouse.move(pEmail.x + 2, pEmail.y);
  await frames(page, 2);
  await page.mouse.move(empty.x, empty.y);
  await frames(page, 2);
  const hovers = await page.evaluate((b) => window.erdApi.events().hover.slice(b), hoverBefore);
  console.log(`[AC-ENG-021 hover] ${JSON.stringify(hovers)}`);
  expect(hovers).toEqual(['member.email', null]);

  // 화면·모델 변경 알림: 바뀔 때마다 한 번(같은 값이면 없음)
  const notes = await page.evaluate(() => {
    const h = window.erdApi;
    const e = h.editor();
    const v0 = h.events().viewportchange.length;
    const c0 = h.events().change.length;
    e.setViewport({ x: 10, y: 20, zoom: 1.5 });
    e.setViewport({ x: 10, y: 20, zoom: 1.5 });
    e.execute({ type: 'updateTable', tableId: 'coupon', set: { logicalName: '쿠폰2' } });
    e.undo();
    return {
      viewport: h.events().viewportchange.slice(v0),
      change: h.events().change.slice(c0),
    };
  });
  console.log(`[AC-ENG-021 viewportchange/change] ${JSON.stringify(notes)}`);
  expect(notes.viewport).toEqual([{ x: 10, y: 20, zoom: 1.5 }]);
  expect(notes.change).toEqual(['command', 'undo']);

  // 테마 전환: 이름과 그린 바탕이 바뀐다(readFrame 왼쪽 위 픽셀)
  const theme = await page.evaluate(() => {
    const e = window.erdApi.editor();
    e.setViewport({ x: 100_000, y: 100_000, zoom: 1 });
    const pixel = () => Array.from(e.readFrame()?.data.subarray(0, 4) ?? []);
    const light = { name: e.getTheme(), pixel: pixel() };
    e.setTheme('dark');
    const dark = { name: e.getTheme(), pixel: pixel() };
    e.setTheme('light');
    return { light, dark, back: e.getTheme() };
  });
  console.log(`[AC-ENG-021 theme] ${JSON.stringify(theme)}`);
  expect(theme.light.name).toBe('light');
  expect(theme.dark.name).toBe('dark');
  expect(theme.dark.pixel).not.toEqual(theme.light.pixel);
  expect(theme.back).toBe('light');

  // 배율 배수 확대(화면 가운데 고정), 선택 영역 확대(선택 테이블이 화면 안)
  const zoom = await page.evaluate(() => {
    const e = window.erdApi.editor();
    e.setViewport({ x: 0, y: 0, zoom: 1 });
    const center = (v: { x: number; y: number; zoom: number }) => ({
      x: v.x + 640 / v.zoom,
      y: v.y + 400 / v.zoom,
    });
    const c0 = center(e.getViewport());
    e.zoomBy(1.25);
    const v1 = e.getViewport();
    const c1 = center(v1);
    return { zoom: v1.zoom, dx: c1.x - c0.x, dy: c1.y - c0.y };
  });
  expect(zoom.zoom).toBeCloseTo(1.25, 10);
  expect(Math.abs(zoom.dx)).toBeLessThan(1e-6);
  expect(Math.abs(zoom.dy)).toBeLessThan(1e-6);
  await page.evaluate(() => {
    const e = window.erdApi.editor();
    e.focusElement('review');
    e.setViewport({ x: 9000, y: 9000, zoom: 3 });
    e.fitSelection();
  });
  await frames(page);
  const fitted = await page.evaluate(() => window.erdApi.tableScreenRect('review'));
  console.log(`[AC-ENG-021 zoomBy/fitSelection] ${JSON.stringify({ zoom, fitted })}`);
  expect(fitted).not.toBeNull();
  expect(fitted?.x).toBeGreaterThanOrEqual(0);
  expect(fitted?.y).toBeGreaterThanOrEqual(0);
  expect((fitted?.x ?? 0) + (fitted?.width ?? 0)).toBeLessThanOrEqual(1280);
  expect((fitted?.y ?? 0) + (fitted?.height ?? 0)).toBeLessThanOrEqual(800);

  // 보기 설정의 tableShadow(T-081, design.md §8.2): 켜기·끄기·지우기(null), 잘못된 값의 INVALID_VALUE, 실행 취소 한 번
  const shadow = await page.evaluate(() => {
    const e = window.erdApi.editor();
    const viewLine = () =>
      e
        .serialize('erd')
        .split('\n')
        .find((l) => l.startsWith('@view')) ?? '';
    const start = { value: e.getView().tableShadow, line: viewLine() };
    const on = e.setView({ tableShadow: true });
    const afterOn = { value: e.getView().tableShadow, line: viewLine() };
    const off = e.setView({ tableShadow: false });
    const afterOff = { value: e.getView().tableShadow, line: viewLine() };
    const cleared = e.setView({ tableShadow: null });
    const afterClear = { value: e.getView().tableShadow, line: viewLine() };
    const bad = e.setView({ tableShadow: 'on' as never });
    const afterBad = viewLine();
    e.setView({ tableShadow: true });
    const undone = e.undo();
    return {
      start,
      on,
      afterOn,
      off,
      afterOff,
      cleared,
      afterClear,
      bad: bad.ok ? 'ok' : bad.reason.code,
      afterBad,
      undone,
      afterUndo: { value: e.getView().tableShadow, line: viewLine() },
    };
  });
  console.log(`[AC-ENG-021 tableShadow] ${JSON.stringify(shadow)}`);
  // 키 없음 = 엔진 기본값 켬(2026-11-20 변경)
  expect(shadow.start.value).toBe(true);
  expect(shadow.start.line).not.toContain('shadow=');
  expect([shadow.on, shadow.off, shadow.cleared]).toEqual([
    { ok: true },
    { ok: true },
    { ok: true },
  ]);
  expect(shadow.afterOn.value).toBe(true);
  expect(shadow.afterOn.line).toMatch(/ shadow=on$/);
  expect(shadow.afterOff.value).toBe(false);
  expect(shadow.afterOff.line).toMatch(/ shadow=off$/);
  expect(shadow.afterClear.value).toBe(true);
  expect(shadow.afterClear.line).not.toContain('shadow=');
  expect(shadow.bad).toBe('INVALID_VALUE');
  expect(shadow.afterBad).toBe(shadow.afterClear.line);
  expect(shadow.undone).toBe(true);
  expect(shadow.afterUndo).toEqual(shadow.afterClear);

  // 형식 목록·불러오기·직렬화
  const formats = await page.evaluate(() => {
    const e = window.erdApi.editor();
    const list = e.listFormats();
    const text = e.serialize('erd');
    const same = e.load({ format: 'erd', text });
    const roundTrip = e.serialize('erd') === text;
    const json = JSON.parse(e.serialize('json')) as { tables: unknown[] };
    json.tables.push({ id: 'product', physicalName: 'product', columns: [] });
    const added = e.load({ format: 'json', text: JSON.stringify(json) });
    const bad = e.load({ format: 'nope', text: '' });
    return {
      list,
      same: same.ok,
      roundTrip,
      added: added.ok,
      hasProduct: e.serialize('erd').includes('product'),
      bad: bad.ok,
      changes: window.erdApi.events().change.slice(-1),
    };
  });
  console.log(`[AC-ENG-021 formats] ${JSON.stringify(formats)}`);
  expect(formats).toEqual({
    list: ['json', 'erd'],
    same: true,
    roundTrip: true,
    added: true,
    hasProduct: true,
    bad: false,
    changes: ['replace'],
  });
});
