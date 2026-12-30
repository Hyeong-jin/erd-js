import type { Page, TestInfo } from '@playwright/test';
import { NOTATION } from '../src/render/notation.config.js';
import { HEADER_HEIGHT, OUTSIDE_GAP } from '../src/render/render-data/index.js';
import { DARK_THEME, LIGHT_THEME, type ThemeTokens } from '../src/render/theme.js';
import type { ViewPatch } from '../src/render/view-settings.js';
import {
  AREA_RELATIONSHIPS,
  AREA_TABLES,
  SELECTION_COLOR_TABLE as SELECTION_TABLE,
  WIDE_COLUMNS,
  WIDE_NAME,
  viewSchema,
} from '../test/support/view-schema.js';
import { expect, test } from './support/fixtures.js';
import { decodePng, type RgbaImage } from './support/png.js';
import { captureEngine, compareWithBaseline } from './support/screenshot-compare.js';

// AC-ENG-017 보기 옵션과 내용 맞춤 크기 (REQ-ENG-017, T-049~T-052).
// Given 주제 영역 하나(테이블 3개)와 그 밖의 테이블이 있고, 컬럼 60개에 이름 200자 컬럼이 든 테이블 W가 있는 데이터(test/support/view-schema.ts)
// When 이름 모드 세 가지, 항목 다섯 가지의 보이기·숨기기, 표기법 두 가지, 테이블 접기, 주제 영역 선택, 테마 두 가지, 컨테이너 크기 변경을
//      차례로 적용하고, W의 그려진 크기를 읽으면
// Then 각 적용 뒤 스크린숏이 §0.1 규칙으로 기준 이미지와 같다. 접힌 테이블은 헤더와 PK 행만 보인다. 주제 영역을 고르면 그 영역 테이블 3개와
//      그 사이 관계만 그려진다. 컨테이너 크기를 바꾸면 드로잉 버퍼가 새 크기에 맞고 화면 중심이 유지된다. W의 높이는 헤더 높이 + 60 × 행 높이와
//      같고, 너비는 가장 긴 행의 글자 폭 + 좌우 여백 이상이다. 이 옵션들은 모델의 테이블·컬럼·관계를 바꾸지 않는다(접기는 collapsed만).
// 촬영 조건(acceptance.md §0.1)은 playwright.config.ts와 같다. 화면은 가까이 단계(배율 1), 영역 테이블이 있는 왼쪽 위다.

// 헤더·행 높이는 표기 토큰 값(T-068: 헤더 30, 행 24 — 전에는 28·22)
const HEADER = 30;
const ROW = 24;
const VIEWPORT = { x: 0, y: 0, zoom: 1 };

interface Shot {
  readonly name: string;
  readonly diff: number;
  readonly same: boolean;
  readonly written: boolean;
}

async function settled(page: Page): Promise<void> {
  const bits = await page.evaluate(async () => {
    await window.erdHarness.settle();
    return window.erdHarness.schedulerBits();
  });
  expect(bits).toBe(0);
}

async function shoot(
  page: Page,
  testInfo: TestInfo,
  name: string,
  shots: Shot[],
  baseline: string = name,
): Promise<void> {
  await settled(page);
  const r = await compareWithBaseline(await captureEngine(page), 'AC-ENG-017', baseline, testInfo);
  shots.push({ name, diff: r.differentPixels, same: r.same, written: r.written });
  await expectNoCellOverlap(page, name);
  await expectLaneSpacing(page, name);
}

/** 옆면 공간별로 잰 이웃 줄기 수(로그용, 1차 검토의 주문 왼쪽 사례 확인) */
const laneLog: string[] = [];

/**
 * AC-ENG-017 (4) 통로 간격(T-083): 같은 옆면 공간의 순번이 이웃한 두 넓은 틈 줄기의 세로 통로가 8 월드 px 이상 떨어져 있다.
 * 넓은 틈 줄기 = 세로 통로가 기록의 기준 옆면 ± o에 있는 줄기(좁은 틈 줄기는 틈 안이라 빼고, 그 빈 자리는 건너뛰어 비교하지 않음)
 */
async function expectLaneSpacing(page: Page, step: string): Promise<void> {
  const state = await page.evaluate((ids) => {
    const h = window.erdHarness;
    const rects: Record<string, { x: number; y: number; w: number; h: number }> = {};
    for (const id of ids) {
      const r = h.tableRect(id);
      if (r) rects[id] = r;
    }
    return { geometry: h.edgeGeometry(), rects };
  }, TABLE_IDS);
  const bySpace = new Map<string, Map<number, number>>();
  for (const g of state.geometry) {
    const lane = g.lane;
    const vertical = g.segments.find((q) => q[0] === q[2] && q[1] !== q[3]);
    if (!lane || !vertical) continue;
    const [tableId, sideKey] = lane.space.split('|') as [string, string];
    const t = state.rects[tableId];
    if (!t) continue;
    const ref = sideKey === '1' ? t.x + t.w : t.x;
    const x = vertical[0] as number;
    if (Math.abs(Math.abs(x - ref) - lane.offset) > 0.5) continue;
    const m = bySpace.get(lane.space) ?? new Map<number, number>();
    m.set(lane.rank, x);
    bySpace.set(lane.space, m);
  }
  let pairs = 0;
  for (const [space, m] of bySpace) {
    const ranks = [...m.keys()].sort((a, b) => a - b);
    for (let k = 1; k < ranks.length; k++) {
      const r = ranks[k] as number;
      if (r !== (ranks[k - 1] as number) + 1) continue;
      const gap = Math.abs((m.get(r) as number) - (m.get(r - 1) as number));
      expect(gap + 0.5, `${step} ${space} ranks ${r - 1}·${r}`).toBeGreaterThanOrEqual(8);
      pairs++;
      laneLog.push(`${step}:${space}#${r - 1}-${r}=${gap.toFixed(2)}`);
    }
  }
  if (step === 'names-both') expect(pairs, `${step} adjacent stems checked`).toBeGreaterThan(0);
}

const TABLE_IDS = viewSchema().tables.map((t) => t.id);

/**
 * AC-ENG-017 (4) 칸 겹침 없음(기하 검사, T-073): 그려진 모든 테이블의 모든 행에서 이름 칸 글자 오른쪽 끝 < 타입 칸 글자 시작,
 * 타입 글자 오른쪽 끝 < UQ 글자 왼쪽 끝, UQ 글자 오른쪽 끝 < NN 글자 왼쪽 끝이고, 모든 글자가 테이블 오른쪽 끝 안에 있다.
 * 한 테이블 안에서 UQ 글자들의 가로 가운데는 서로 0.5 월드 px 이내이고 NN 글자들도 그렇다
 */
async function expectNoCellOverlap(page: Page, step: string): Promise<void> {
  const tables = await page.evaluate((ids) => {
    const h = window.erdHarness;
    return ids.map((id) => ({ id, rect: h.tableRect(id), pens: h.rowPens(id) }));
  }, TABLE_IDS);
  let rows = 0;
  for (const t of tables) {
    if (!t.rect || t.pens.length === 0) continue;
    const right = t.rect.x + t.rect.w;
    const byRow = new Map<number, typeof t.pens>();
    for (const p of t.pens) {
      // SPEC-AREA-001 design.md §5.1·§12.1: 영역 탭의 "바깥 관계 N" 표시 글자만 뺀다 — 테이블 글자 범위 안의 'label' 글자이고
      // 머리줄 가운데 줄에 있으며 상자 오른쪽 끝 + OUTSIDE_GAP부터 시작한다. 다른 글자(머리줄·칸·꼬리표)는 그대로 검사한다
      const outsideMarker =
        p.role === 'label' &&
        Math.abs(p.y - (t.rect.y + HEADER_HEIGHT / 2)) < 1 &&
        p.left >= right + OUTSIDE_GAP - 0.5;
      if (outsideMarker) continue;
      expect(p.right, `${step} ${t.id} ${p.role} inside`).toBeLessThanOrEqual(right + 0.5);
      if (p.role === 'header') continue;
      const key = Math.round(p.y);
      byRow.set(key, [...(byRow.get(key) ?? []), p]);
    }
    const centers: Record<'uq' | 'nn', number[]> = { uq: [], nn: [] };
    for (const [y, pens] of byRow) {
      rows++;
      // (4) 칸의 왼쪽 → 오른쪽 순서는 표기 설정 파일의 칸 순서 목록(columnOrder)과 같다(T-075·T-083)
      const order = [...pens]
        .sort((a, b) => a.left - b.left)
        .map((p) => NOTATION.columnOrder.indexOf(p.role as (typeof NOTATION.columnOrder)[number]));
      expect(
        order.every((i) => i >= 0),
        `${step} ${t.id} y=${y} roles`,
      ).toBe(true);
      expect(order, `${step} ${t.id} y=${y} column order`).toEqual(
        [...order].sort((a, b) => a - b),
      );
      const of = (...roles: string[]) => pens.filter((p) => roles.includes(p.role));
      const name = of('name', 'physical');
      const type = of('type');
      const uq = of('uq');
      const nn = of('nn');
      const maxRight = (list: typeof pens) => Math.max(...list.map((p) => p.right));
      const minLeft = (list: typeof pens) => Math.min(...list.map((p) => p.left));
      const label = `${step} ${t.id} y=${y}`;
      if (name.length && type.length) expect(maxRight(name), label).toBeLessThan(minLeft(type));
      if (type.length && uq.length) expect(maxRight(type), label).toBeLessThan(minLeft(uq));
      if (uq.length && nn.length) expect(maxRight(uq), label).toBeLessThan(minLeft(nn));
      for (const p of uq) centers.uq.push((p.left + p.right) / 2);
      for (const p of nn) centers.nn.push((p.left + p.right) / 2);
    }
    for (const role of ['uq', 'nn'] as const) {
      const c = centers[role];
      if (c.length > 1) {
        expect(
          Math.max(...c) - Math.min(...c),
          `${step} ${t.id} ${role} column`,
        ).toBeLessThanOrEqual(0.5);
      }
    }
  }
  expect(rows, `${step} rows checked`).toBeGreaterThan(0);
}

const view = (page: Page, patch: ViewPatch) =>
  page.evaluate((p) => window.erdHarness.setView(p), patch);

const glyphText = (page: Page, tableId: string) =>
  page.evaluate((id) => window.erdHarness.drawnGlyphText(id), tableId);

/** 모델의 테이블·컬럼·관계(접기 필드는 빼고) */
const modelShape = (page: Page) =>
  page.evaluate(() => {
    const m = JSON.parse(window.erdHarness.modelJson()) as {
      tables: { collapsed?: boolean }[];
      relationships: unknown[];
    };
    const tables = m.tables.map((t) => {
      const copy = { ...t };
      delete copy.collapsed;
      return copy;
    });
    return JSON.stringify([tables, m.relationships]);
  });

test('AC-ENG-017: 보기 옵션 차례 적용 — 스크린숏, 접기, 주제 영역, 크기 변화, W 크기, 모델 불변', async ({
  harness: page,
}, testInfo) => {
  test.setTimeout(180_000);
  await page.evaluate(async (v) => {
    const h = window.erdHarness;
    await h.mount({ tables: 0, fixture: 'view', viewport: v });
    await h.waitForFont();
    await h.settle();
  }, VIEWPORT);
  const shots: Shot[] = [];
  const initialModel = await modelShape(page);

  // 이름 모드 세 가지(항목 다섯 가지 모두 보임)
  await shoot(page, testInfo, 'names-logical', shots);
  // (4) UQ 글자: member.email(긴 타입 + UQ + NN)
  expect((await glyphText(page, 'member')).uq).toBe('UQ');
  const pkShape = () =>
    page.evaluate(() => {
      const r = window.erdHarness.tableRows('order_item');
      const a = r?.pkArea;
      return { columns: r?.columns, pk: a ? [a.y, a.h, a.dividerY] : null };
    });
  const pkBefore = await pkShape();
  expect(pkBefore.pk).not.toBeNull();
  expect((await glyphText(page, 'orders')).name).toContain('회원번호');
  expect(await view(page, { names: 'physical' })).toBe(true);
  await shoot(page, testInfo, 'names-physical', shots);
  const physical = await glyphText(page, 'orders');
  expect(physical.name).toContain('member_id');
  expect(physical.name).not.toContain('회원번호');
  expect(await view(page, { names: 'both' })).toBe(true);
  await shoot(page, testInfo, 'names-both', shots);
  const both = await glyphText(page, 'orders');
  expect(both.name).toContain('회원번호');
  expect(both.physical).toContain('member_id');

  // 항목 다섯 가지를 하나씩 숨긴다
  expect(await view(page, { names: 'logical' })).toBe(true);
  const order = ['type', 'pk', 'nn', 'default', 'comment'] as const;
  // 표기 개정(T-069·T-070): 키 표시 항목(pk)은 "PK"·"FK" 글자가 아니라 아이콘 기호(와 UQ 글자)다. 이 데이터의 orders에는 UQ 컬럼이 없어
  // 아이콘 기호로 판정한다
  const roleOf = { type: 'type', nn: 'nn', default: 'default', comment: 'comment' } as const;
  const present = async (field: (typeof order)[number]): Promise<boolean> =>
    field === 'pk'
      ? (await page.evaluate(() => window.erdHarness.symbols())).some(
          (s) => s.role === 'column' && s.owner.startsWith('orders.'),
        )
      : (await glyphText(page, 'orders'))[roleOf[field]] !== undefined;
  const shown = new Set<string>(order);
  for (const field of order) {
    expect(await present(field)).toBe(true);
    shown.delete(field);
    expect(await view(page, { visibleFields: [...shown] })).toBe(true);
    await shoot(page, testInfo, `hide-${field}`, shots);
    expect(await present(field)).toBe(false);
    // (4) pk 항목을 숨기면 아이콘과 UQ가 함께 사라진다(UQ는 키 표시 항목을 따름, 2026-11-10 사용자 확인)
    if (field === 'pk') expect((await glyphText(page, 'member')).uq).toBeUndefined();
    // (4) pk·nn 항목을 숨겨도 PK 영역의 행 순서·바탕·구분선은 그대로
    if (field === 'pk' || field === 'nn')
      expect(await pkShape(), `hide-${field} pk area`).toEqual(pkBefore);
  }
  // 다시 모두 보이면 처음 화면과 같다
  expect(await view(page, { visibleFields: [...order] })).toBe(true);
  await shoot(page, testInfo, 'fields-shown-again', shots, 'names-logical');

  // 표기법 두 가지(IE는 처음 화면)
  expect(await view(page, { notation: 'idef1x' })).toBe(true);
  await shoot(page, testInfo, 'notation-idef1x', shots);
  expect(await view(page, { notation: 'ie' })).toBe(true);
  await shoot(page, testInfo, 'notation-ie', shots, 'names-logical');

  // 테이블 접기: 헤더와 PK 행만
  const collapsed = await page.evaluate(async () => {
    const h = window.erdHarness;
    const ok = h.execute({ type: 'updateTable', tableId: 'order_item', set: { collapsed: true } });
    await h.settle();
    const drawn = h.lastDrawn();
    return {
      ok,
      rows: drawn.rows[drawn.ids.indexOf('order_item')],
      rect: h.tableRect('order_item'),
    };
  });
  expect(collapsed.ok).toBe(true);
  expect(collapsed.rows).toBe(2); // PK 두 개(order_id, seq)
  expect(collapsed.rect?.h).toBe(HEADER + 2 * ROW);
  await shoot(page, testInfo, 'collapsed', shots);
  expect(
    await page.evaluate(() =>
      window.erdHarness.execute({
        type: 'updateTable',
        tableId: 'order_item',
        set: { collapsed: false },
      }),
    ),
  ).toBe(true);

  // 주제 영역 선택: 영역 테이블 3개와 그 사이 관계만
  expect(await view(page, { subjectAreaId: 'sa_order' })).toBe(true);
  await settled(page);
  const area = await page.evaluate(() => {
    const h = window.erdHarness;
    return {
      drawn: h.lastDrawn().ids,
      edges: h.edgeGeometry().map((e) => e.id),
      bounds: h.dataBounds(),
    };
  });
  expect([...area.drawn].sort()).toEqual([...AREA_TABLES].sort());
  expect([...area.edges].sort()).toEqual([...AREA_RELATIONSHIPS].sort());
  await shoot(page, testInfo, 'subject-area', shots);
  expect(await view(page, { subjectAreaId: null })).toBe(true);

  // 테마 두 가지(밝은 테마는 처음 화면)
  await page.evaluate(() => window.erdHarness.setTheme('dark'));
  expect(await page.evaluate(() => window.erdHarness.getTheme())).toBe('dark');
  await shoot(page, testInfo, 'theme-dark', shots);
  await page.evaluate(() => window.erdHarness.setTheme('light'));
  await shoot(page, testInfo, 'theme-light', shots, 'names-logical');

  // 컨테이너 크기 변경: 드로잉 버퍼가 새 크기, 화면 중심 유지
  const before = await page.evaluate(() => window.erdHarness.getViewport());
  await page.evaluate(() => window.erdHarness.resizeContainer(960, 600));
  await page.evaluate(() => window.erdHarness.nextFrame());
  await settled(page);
  const resized = await page.evaluate(() => ({
    size: window.erdHarness.canvasSize(),
    viewport: window.erdHarness.getViewport(),
  }));
  expect(resized.size).toEqual({ width: 960, height: 600, cssWidth: 960, cssHeight: 600 });
  const center = (v: { x: number; y: number; zoom: number }, w: number, h: number) => [
    v.x + w / 2 / v.zoom,
    v.y + h / 2 / v.zoom,
  ];
  const [bx, by] = center(before, 1280, 800);
  const [ax, ay] = center(resized.viewport, 960, 600);
  expect(Math.abs((ax ?? 0) - (bx ?? 0))).toBeLessThan(1e-6);
  expect(Math.abs((ay ?? 0) - (by ?? 0))).toBeLessThan(1e-6);
  expect(resized.viewport.zoom).toBe(before.zoom);
  await shoot(page, testInfo, 'resized', shots);

  // W의 그려진 크기
  const wide = await page.evaluate(
    ({ name }) => {
      const h = window.erdHarness;
      return {
        rect: h.tableRect('W'),
        name: h.measureText(name, 12),
        type: h.measureText('VARCHAR(200)', 11),
      };
    },
    { name: WIDE_NAME },
  );
  expect(wide.rect?.h).toBe(HEADER + WIDE_COLUMNS * ROW);
  // 가장 긴 행 = 이름 200자(12px) + 타입(11px). 좌우 여백 = 이름 시작 16 + 오른쪽 8
  expect(wide.rect?.w ?? 0).toBeGreaterThanOrEqual(16 + wide.name + wide.type + 8);

  // 모델의 테이블·컬럼·관계는 그대로(접기는 collapsed 필드만 바꿨고 되돌렸다)
  expect(await modelShape(page)).toBe(initialModel);

  for (const s of shots) {
    console.log(
      `[AC-ENG-017] ${s.name} diff=${s.diff}/1024000 same=${s.same} written=${s.written}`,
    );
  }
  console.log(`[AC-ENG-017] lanes ${laneLog.filter((l) => l.startsWith('names-')).join(' ')}`);
  // 1차 검토의 주문 왼쪽 사례: orders 왼쪽 옆면 공간의 이웃 줄기(순번 0·1)를 이름 세 모드 모두에서 쟀다
  for (const mode of ['names-logical', 'names-physical', 'names-both'])
    expect(
      laneLog.some((l) => l.startsWith(`${mode}:orders|-1#0-1=`)),
      mode,
    ).toBe(true);
  console.log(
    `[AC-ENG-017] W h=${wide.rect?.h} w=${wide.rect?.w} longestRow=${(16 + wide.name + wide.type + 8).toFixed(1)}`,
  );
  for (const s of shots) expect(s.same, s.name).toBe(true);
});

// AC-ENG-017 (6)·(7) 테이블 테두리·선택, 그림자(T-079·T-081, 브라우저 판정 T-083).
// 픽셀 판정은 §0.1 채널 차이 8/255. 배율 1·DPR 1이라 월드 px = CSS px = 화면 px다.
// 사각형 [a, b)의 안쪽 1px 띠는 화면 픽셀 가운데(k + 0.5)가 그 띠 안인 픽셀: 왼쪽·위는 floor(a + 0.5), 오른쪽·아래는 ceil(b − 1.5)

const to255 = (rgb: readonly number[]) => rgb.map((v) => Math.round(v * 255));
const hexRgb = (hex: string) => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));
const within8 = (a: readonly number[], b: readonly number[]) =>
  a.every((v, i) => Math.abs(v - (b[i] as number)) <= 8);
const pixelOf = (image: RgbaImage, x: number, y: number) => {
  const k = (y * image.width + x) * 4;
  return [image.data[k], image.data[k + 1], image.data[k + 2]] as number[];
};

interface TableState {
  readonly id: string;
  readonly rect: { x: number; y: number; w: number; h: number };
  readonly color: string | null;
}

async function tablesOnScreen(page: Page): Promise<TableState[]> {
  return page.evaluate((ids) => {
    const h = window.erdHarness;
    const drawn = new Set(h.lastDrawn().ids);
    const model = JSON.parse(h.modelJson()) as { tables: { id: string; color?: string }[] };
    const out: {
      id: string;
      rect: { x: number; y: number; w: number; h: number };
      color: string | null;
    }[] = [];
    for (const id of ids) {
      const r = h.tableRect(id);
      if (!r || !drawn.has(id)) continue;
      // 화면 안에 다 든 테이블만(아래 그림자 표본 3 px 포함)
      if (r.x < 1 || r.y < 1 || r.x + r.w > 1279 || r.y + r.h + 4 > 799) continue;
      out.push({ id, rect: r, color: model.tables.find((t) => t.id === id)?.color ?? null });
    }
    return out;
  }, TABLE_IDS);
}

/** 테이블 하나의 테두리 표본: 왼쪽·오른쪽·아래 띠와 그 안쪽 픽셀, 머리 위쪽 띠 */
function borderSamples(image: RgbaImage, r: TableState['rect']) {
  const left = Math.floor(r.x + 0.5);
  const right = Math.ceil(r.x + r.w - 1.5);
  const top = Math.floor(r.y + 0.5);
  const bottom = Math.ceil(r.y + r.h - 1.5);
  // 본문 첫 행 위쪽 4 px(도킹 노치·관계선이 붙는 행 가운데 ± 3을 피함), 아래는 둥근 모서리(반지름 6)를 지난 왼쪽에서 8 px 안
  const bodyY = Math.floor(r.y + 30 + 4);
  const bottomX = Math.floor(r.x + 8);
  const headerX = Math.floor(r.x + r.w / 2);
  return {
    left: [0, 1, 2].map((d) => pixelOf(image, left + d, bodyY)),
    right: [0, 1, 2].map((d) => pixelOf(image, right - d, bodyY)),
    bottom: [0, 1, 2].map((d) => pixelOf(image, bottomX, bottom - d)),
    top: [0, 1, 2].map((d) => pixelOf(image, headerX, top + d)),
  };
}

test('AC-ENG-017 (6)·(7): 머리색 테두리·선택 테두리 픽셀, 그림자 켜기·끄기', async ({
  harness: page,
}, testInfo) => {
  test.setTimeout(180_000);
  await page.evaluate(async (v) => {
    const h = window.erdHarness;
    await h.mount({ tables: 0, fixture: 'view', viewport: v });
    await h.waitForFont();
    await h.settle();
  }, VIEWPORT);
  await settled(page);

  // (7) 그림자: 끈 처음 상태(엔진 기본값은 켬이라 시험 도구가 shadow=off로 연다, 기본값은 AC-ENG-021이 본다), 상자 호출 1회
  const start = await page.evaluate(() => ({
    view: window.erdHarness.getView().tableShadow,
    frame: window.erdHarness.lastFrame(),
    line: window.erdHarness
      .serialize('erd')
      .split('\n')
      .find((l) => l.startsWith('@view')),
  }));
  expect(start.view).toBe(false);
  expect(start.line).toMatch(/ shadow=off$/);
  expect(start.frame.lod).toBe('near');
  expect(start.frame.drawCallsByPipeline['table-box']).toBe(1);
  const tables = await tablesOnScreen(page);
  expect(tables.length).toBeGreaterThanOrEqual(5);
  const canvas = to255(LIGHT_THEME.canvasBg);
  /** 테이블 아래 가장자리에서 3 월드 px 아래 가운데(화면 px) */
  const below = (r: TableState['rect']) => ({
    x: Math.floor(r.x + r.w / 2),
    y: Math.floor(r.y + r.h + 3),
  });
  const hits = (list: TableState[]) =>
    page.evaluate(
      (pts) => pts.map((p) => window.erdHarness.hitTest(p.x + 0.5, p.y + 0.5)),
      list.map((t) => below(t.rect)),
    );
  const offImage = decodePng(await captureEngine(page));
  const offHits = await hits(tables);
  for (const t of tables) {
    const p = below(t.rect);
    expect(within8(pixelOf(offImage, p.x, p.y), canvas), `${t.id} off below`).toBe(true);
  }
  const frameBefore = await page.evaluate(() => window.erdHarness.frameCount());
  expect(await view(page, { tableShadow: true })).toBe(true);
  await settled(page);
  const on = await page.evaluate((from) => {
    const h = window.erdHarness;
    return {
      view: h.getView().tableShadow,
      frames: h.frames().slice(from),
      line: h
        .serialize('erd')
        .split('\n')
        .find((l) => l.startsWith('@view')),
    };
  }, frameBefore);
  expect(on.view).toBe(true);
  expect(on.line).toMatch(/ shadow=on$/);
  const first = on.frames[0];
  if (!first) throw new Error('no frame after setView');
  expect(first.drawCallsByPipeline['table-box']).toBe(2);
  expect(first.drawCalls).toBeLessThanOrEqual(12);
  expect(first.uploadBytes).toBe(0);
  // 기준 이미지 비교는 맨 끝에서(기준 이미지가 없어도 앞 판정을 다 돌리게)
  const onPng = await captureEngine(page);
  const onImage = decodePng(onPng);
  const onHits = await hits(tables);
  const shadowLog: string[] = [];
  for (const t of tables) {
    const p = below(t.rect);
    const c = pixelOf(onImage, p.x, p.y);
    const diffs = c.map((v, i) => (canvas[i] as number) - v);
    shadowLog.push(`${t.id}:${c.join('/')}`);
    // 캔버스 색보다 어둡다: 모든 채널이 캔버스 이하(8 허용)이고 가장 큰 차이가 8 초과
    expect(Math.min(...diffs), `${t.id} on below darker`).toBeGreaterThanOrEqual(-8);
    expect(Math.max(...diffs), `${t.id} on below darker`).toBeGreaterThan(8);
  }
  // 그림자는 마우스 아래 요소 찾기를 바꾸지 않는다(그 점은 켬·끔 모두 빈 곳)
  expect(onHits).toEqual(offHits);
  expect(offHits.every((h) => h === null)).toBe(true);
  // 실행 취소 한 번으로 처음의 끔(shadow=off)으로 돌아간다
  const undone = await page.evaluate(async () => {
    const h = window.erdHarness;
    const ok = h.undo();
    await h.settle();
    return {
      ok,
      view: h.getView().tableShadow,
      frame: h.lastFrame(),
      line: h
        .serialize('erd')
        .split('\n')
        .find((l) => l.startsWith('@view')),
    };
  });
  expect(undone.ok).toBe(true);
  expect(undone.view).toBe(false);
  expect(undone.frame.drawCallsByPipeline['table-box']).toBe(1);
  expect(undone.line).toMatch(/ shadow=off$/);
  console.log(`[AC-ENG-017] shadow below=${shadowLog.join(' ')} canvas=${canvas.join('/')}`);

  // (6) 테이블 테두리와 선택(가까이 단계, 밝은·어두운 테마)
  const borderLog: string[] = [];
  for (const [themeName, theme] of [
    ['light', LIGHT_THEME],
    ['dark', DARK_THEME],
  ] as const) {
    await page.evaluate((name) => window.erdHarness.setTheme(name), themeName);
    await settled(page);
    const tokens = theme as ThemeTokens;
    const body = to255(tokens.tableBody);
    const pkFill = to255(tokens.pkAreaFill);
    const selection = to255(tokens.selectionLine);
    const insideOk = (c: readonly number[]) => within8(c, body) || within8(c, pkFill);
    const headerOf = (t: TableState) => (t.color ? hexRgb(t.color) : to255(tokens.tableHeader));
    const image = decodePng(await captureEngine(page));
    for (const t of tables) {
      const s = borderSamples(image, t.rect);
      const head = headerOf(t);
      const label = `${themeName} ${t.id}`;
      borderLog.push(
        `${label}:L${s.left[0]?.join('/')} R${s.right[0]?.join('/')} B${s.bottom[0]?.join('/')}`,
      );
      for (const side of ['left', 'right', 'bottom'] as const) {
        const [edge, inner] = s[side];
        expect(within8(edge as number[], head), `${label} ${side} border = header color`).toBe(
          true,
        );
        expect(insideOk(inner as number[]), `${label} ${side} inner = body or pk fill`).toBe(true);
      }
      expect(within8(s.top[0] as number[], head), `${label} top = header color`).toBe(true);
    }
    // 선택: 머리 위쪽 가장자리와 본문 둘레 안쪽 2 CSS px가 selection 선 색. 머리색이 선택 선 색과 같은 coupon도 굵기 1 → 2
    for (const id of ['member', SELECTION_TABLE]) {
      const t = tables.find((x) => x.id === id);
      if (!t) throw new Error(`${id} not on screen`);
      await page.evaluate((x) => window.erdHarness.selectTables([x]), id);
      await settled(page);
      const sel = borderSamples(decodePng(await captureEngine(page)), t.rect);
      const label = `${themeName} ${id} selected`;
      borderLog.push(
        `${label}:L${sel.left.map((c) => c.join('/')).join(',')} B${sel.bottom.map((c) => c.join('/')).join(',')} T${sel.top.map((c) => c.join('/')).join(',')}`,
      );
      for (const side of ['left', 'right', 'bottom'] as const) {
        const [a, b, c] = sel[side];
        expect(within8(a as number[], selection), `${label} ${side} px1`).toBe(true);
        expect(within8(b as number[], selection), `${label} ${side} px2`).toBe(true);
        // 셋째 픽셀은 선택 선이 아니다(굵기 2). 선택한 테이블의 도킹 행은 계보 조명 띠(rel.active)일 수 있다
        expect(within8(c as number[], selection), `${label} ${side} px3 not selection`).toBe(false);
      }
      expect(within8(sel.top[0] as number[], selection), `${label} top px1`).toBe(true);
      expect(within8(sel.top[1] as number[], selection), `${label} top px2`).toBe(true);
      await page.evaluate(() => window.erdHarness.selectTables([]));
      await settled(page);
    }
  }
  console.log(`[AC-ENG-017] borders ${borderLog.join(' ')}`);
  await page.evaluate(() => window.erdHarness.setTheme('light'));
  const onShot = await compareWithBaseline(onPng, 'AC-ENG-017', 'shadow-on', testInfo);
  console.log(
    `[AC-ENG-017] shadow-on diff=${onShot.differentPixels}/1024000 same=${onShot.same} written=${onShot.written}`,
  );
  expect(onShot.same, 'shadow-on').toBe(true);
});
