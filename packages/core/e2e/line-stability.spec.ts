import type { CDPSession, Page } from '@playwright/test';
import type { Schema } from '../src/model/types.js';
import { TABLE_RADIUS } from '../src/render/pipelines/table-box.js';
import { DARK_THEME, LIGHT_THEME, type ThemeTokens } from '../src/render/theme.js';
import { edgeSchema } from '../test/support/edge-schema.js';
import { s0 } from '../test/support/style-schema.js';
import { expect, test } from './support/fixtures.js';
import { decodePng, type RgbaImage } from './support/png.js';

// 화면 배율(devicePixelRatio)이 에디터 수명 중에 바뀔 때 테두리·행 구분선 (2026-11-27 사용자 보고: VS Code 확장에서 오래 열어 둔 창만
// 패닝·확대 중 테이블 테두리와 행 구분선이 보였다 안 보였다 한다. 새로 연 창은 괜찮다).
// 원인: 에디터가 만들 때 한 번 읽은 픽셀 비율을 끝까지 써서, 창 확대·다른 배율 화면으로 옮김 뒤에도 드로잉 버퍼가 옛 배율이었다.
// 브라우저가 그 버퍼를 새 배율로 늘이거나 줄여 합성하면 1 CSS px 선이 위치에 따라 흐려지거나 사라진다.
// 배율은 Chromium CDP Emulation.setDeviceMetricsOverride로 페이지를 다시 읽지 않고 바꾼다.
// (가) 버퍼 크기 = round(CSS 크기 × 새 배율), (나) 합성된 화면(page.screenshot)에서 패닝 중 선이 모든 프레임에 제 색으로 있다.

type Rgb = readonly [number, number, number];
const to255 = (c: readonly number[]): Rgb => c.map((v) => Math.round(v * 255)) as unknown as Rgb;
const near = (a: Rgb, b: Rgb, tolerance = 3): boolean =>
  a.every((v, k) => Math.abs(v - (b[k] as number)) <= tolerance);

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
interface TableProbe {
  table: Rect;
  rows: Rect[];
  /** 행마다 PK 영역 끝인가(그 아래 선이 PK 영역 구분선) */
  areaEnd: boolean[];
}
type View = { x: number; y: number; zoom: number };

const WIDTH = 1280;
const HEIGHT = 800;
const TABLES: Record<string, string[]> = {
  member: ['member.member_id', 'member.email'],
  orders: ['orders.order_id', 'orders.memo', 'orders.member_id'],
};
/** 가로 훑기 행(표시 순서 번호): 키도 관계 끝도 아닌 행 — 관계선이 테이블 옆에 닿는 자리를 피한다 */
const PLAIN_ROW: Record<string, number> = { member: 1, orders: 1 };

async function mount(page: Page, theme: 'light' | 'dark', maxPixelRatio?: number): Promise<void> {
  await page.evaluate(
    async ({ text, theme, maxPixelRatio }) => {
      const h = window.erdHarness;
      await h.mount({
        tables: 0,
        schema: JSON.parse(text) as Schema,
        viewport: { x: -40, y: -40, zoom: 1 },
        glyphBudgetMs: Number.POSITIVE_INFINITY,
        preloadFont: true,
        ...(maxPixelRatio === undefined ? {} : { lowEnd: { maxPixelRatio } }),
      });
      await h.waitForFont();
      await h.waitForWebFont();
      h.setTheme(theme);
      await h.settle();
    },
    { text: JSON.stringify(s0()), theme, maxPixelRatio },
  );
}

/** 페이지를 다시 읽지 않고 장치 픽셀 비율을 바꾸고, 엔진이 다시 그릴 때까지 기다린다 */
async function setDpr(page: Page, cdp: CDPSession, dpr: number): Promise<void> {
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: WIDTH,
    height: HEIGHT,
    deviceScaleFactor: dpr,
    mobile: false,
  });
  await page.waitForFunction((d) => window.devicePixelRatio === d, dpr);
  await page.evaluate(async () => {
    await window.erdHarness.nextFrame();
    await window.erdHarness.settle();
  });
}

/** 화면 위치를 바꾸고 그려질 때까지 기다린 뒤 각 테이블·행의 CSS 사각형을 돌려준다 */
async function view(page: Page, v: View): Promise<Record<string, TableProbe>> {
  return page.evaluate(
    async ({ v, tables }) => {
      const h = window.erdHarness;
      h.setViewport(v);
      await h.nextFrame();
      await h.settle();
      const schema = h.modelSchema();
      const out: Record<string, TableProbe> = {};
      for (const [id, cols] of Object.entries(tables)) {
        const table = h.elementRect(id);
        if (!table) throw new Error(`no table ${id}`);
        const rows = cols.map((c) => {
          const r = h.elementRect(c);
          if (!r) throw new Error(`no row ${c}`);
          return r;
        });
        const t = schema.tables.find((x) => x.id === id);
        const pk = cols.map((c) => t?.columns.find((x) => x.id === c)?.primaryKey === true);
        out[id] = { table, rows, areaEnd: pk.map((p, j) => p && pk[j + 1] !== true) };
      }
      return out;
    },
    { v, tables: TABLES },
  );
}

/**
 * 합성된 화면을 지금 장치 픽셀로 찍는다. page.screenshot은 맥락을 만들 때의 배율로 늘이거나 줄여 찍으므로(CDP로 바꾼 배율을 모름)
 * CDP Page.captureScreenshot을 바로 쓴다. 찍힌 폭이 1280 × dpr인지도 본다
 */
async function frame(cdp: CDPSession, dpr: number): Promise<RgbaImage> {
  const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
  const img = decodePng(Buffer.from(shot.data, 'base64'));
  expect(img.width, 'captured width = 1280 × dpr').toBe(Math.round(WIDTH * dpr));
  return img;
}

const px = (img: RgbaImage, x: number, y: number): Rgb => {
  const i = (y * img.width + x) * 4;
  return [img.data[i] ?? 0, img.data[i + 1] ?? 0, img.data[i + 2] ?? 0];
};

/**
 * 경계 edge(CSS px) 둘레 장치 픽셀에서 선의 색 want를 센다. 1 CSS px 선은 경계 안쪽(inward 방향) 장치 픽셀 dpr개를 덮으므로
 * 픽셀 중심이 경계 안팎 [−0.5, 1.5] CSS 안에 드는 픽셀만 본다. 화면 밖이면 null
 */
function lineHits(
  img: RgbaImage,
  dpr: number,
  axis: 'x' | 'y',
  edge: number,
  inward: 1 | -1,
  across: number,
  want: Rgb,
): { hits: number; seen: string } | null {
  const lo = inward < 0 ? edge - 1.5 : edge - 0.5;
  const hi = inward < 0 ? edge + 0.5 : edge + 1.5;
  const a = Math.floor(across * dpr);
  const k0 = Math.ceil(lo * dpr - 0.5);
  const k1 = Math.floor(hi * dpr - 0.5);
  const along = axis === 'y' ? img.height : img.width;
  const cross = axis === 'y' ? img.width : img.height;
  if (k0 < 1 || k1 > along - 2 || a < 1 || a > cross - 2) return null;
  let hits = 0;
  const seen: string[] = [];
  for (let k = k0; k <= k1; k += 1) {
    const c = axis === 'y' ? px(img, a, k) : px(img, k, a);
    if (near(c, want)) hits += 1;
    seen.push(`${k}:${c.join(',')}`);
  }
  return {
    hits,
    seen: `edge=${(edge * dpr).toFixed(3)} want=${want.join(',')} [${seen.join(' ')}]`,
  };
}

interface Miss {
  view: string;
  table: string;
  line: string;
  seen: string;
}

/** 한 프레임의 행 구분선과 아래·왼쪽·오른쪽 테두리를 본다(위 테두리는 머리와 같은 색이라 보이지 않는다). 빠지거나 흐린 선 목록 */
function check(
  img: RgbaImage,
  dpr: number,
  zoom: number,
  probes: Record<string, TableProbe>,
  theme: ThemeTokens,
  label: string,
  exact = false,
): Miss[] {
  const misses: Miss[] = [];
  const divider = to255(theme.rowDivider);
  const pkDivider = to255(theme.pkAreaDivider);
  const border = to255(theme.tableHeader);
  for (const [id, p] of Object.entries(probes)) {
    const t = p.table;
    const probe = (
      line: string,
      axis: 'x' | 'y',
      edge: number,
      inward: 1 | -1,
      across: number,
      want: Rgb,
    ) => {
      const r = lineHits(img, dpr, axis, edge, inward, across, want);
      // 1 CSS px 선 = 제 색 장치 픽셀 dpr개. 적으면 빠지거나 흐려진 것이다. exact면 굵어진 것(dpr개 초과)도 센다
      // (살피는 칸 2 CSS px 안에서 선 양옆은 바탕·몸통 색이라 제 굵기의 선은 정확히 dpr개)
      if (r && (r.hits < dpr || (exact && r.hits > dpr)))
        misses.push({ view: label, table: id, line, seen: `hits=${r.hits} ${r.seen}` });
    };
    // 세로 훑기: 왼쪽 테두리 안쪽 5.5 CSS px(행 바탕·구분선의 inset 2px 안, 글자·아이콘은 행 가운데라 경계에 닿지 않음)
    const sx = t.x + 5.5;
    p.rows.forEach((r, j) => {
      if (j < p.rows.length - 1)
        probe(`divider ${j}`, 'y', r.y + r.height, -1, sx, p.areaEnd[j] ? pkDivider : divider);
    });
    // 아래 테두리는 둥근 모서리(반지름 TABLE_RADIUS 월드 px) 밖에서 본다
    probe('bottom border', 'y', t.y + t.height, -1, t.x + TABLE_RADIUS * zoom + 4.5, border);
    // 가로 훑기: 키도 관계 끝도 아닌 행의 세로 가운데(몸통 색 위의 머리색 테두리)
    const row = p.rows[PLAIN_ROW[id] ?? 0] as Rect;
    const sy = row.y + row.height * 0.5;
    probe('left border', 'x', t.x, 1, sy, border);
    probe('right border', 'x', t.x + t.width, -1, sy, border);
  }
  return misses;
}

/**
 * 패닝: 배율 1·2에서 화면을 0.1 CSS px씩 0~0.9 옮긴다(가로·세로 함께). 0.5는 뺀다 — 정수 좌표 경계가 장치 픽셀 중심에 정확히 걸리는
 * 자리는 픽셀 비율 변화와 무관한 래스터화 동점 문제라 아래 "픽셀 중심 동점" 시험이 따로 본다
 */
const panViews = (): View[] => {
  const out: View[] = [];
  for (const zoom of [1, 2]) {
    for (let i = 0; i < 10; i += 1) {
      if (i === 5) continue;
      out.push({ x: -40 + i / 10 / zoom, y: -40 + i / 10 / zoom, zoom });
    }
  }
  return out;
};

async function panSweep(
  page: Page,
  cdp: CDPSession,
  dpr: number,
  themeName: 'light' | 'dark',
): Promise<Miss[]> {
  const theme = themeName === 'dark' ? DARK_THEME : LIGHT_THEME;
  const misses: Miss[] = [];
  for (const v of panViews()) {
    const probes = await view(page, v);
    const img = await frame(cdp, dpr);
    const label = `dpr=${dpr} ${themeName} x=${v.x.toFixed(3)} y=${v.y.toFixed(3)} zoom=${v.zoom}`;
    misses.push(...check(img, dpr, v.zoom, probes, theme, label));
  }
  return misses;
}

function report(misses: Miss[]): string {
  const views = new Set(misses.map((m) => m.view));
  const kinds = new Map<string, number>();
  for (const m of misses) {
    const kind = m.line.replace(/ \d+$/, '');
    kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
  }
  const tally = [...kinds].map(([k, n]) => `${k} ${n}`).join(', ');
  const lines = misses.slice(0, 30).map((m) => `${m.view} ${m.table} ${m.line} ${m.seen}`);
  return `missing lines: ${misses.length} in ${views.size} frames (${tally})\n${lines.join('\n')}`;
}

// 엔진이 건 resolution 미디어 질의 목록(만든 순서). headless Chromium은 CDP 배율 바꾸기에서 그 change 알림을 내지 않으므로
// (matches만 바뀜, 2026-11-27 확인) 시험이 브라우저 대신 엔진이 건 마지막 질의에 change를 보낸다
const RATIO_LISTS = '__erdRatioLists';
async function recordRatioQueries(page: Page): Promise<void> {
  await page.evaluate((key) => {
    const lists: MediaQueryList[] = [];
    const original = window.matchMedia.bind(window);
    window.matchMedia = (query: string) => {
      const list = original(query);
      if (query.startsWith('(resolution')) lists.push(list);
      return list;
    };
    (window as unknown as Record<string, unknown>)[key] = lists;
  }, RATIO_LISTS);
}
async function notifyRatioChange(page: Page): Promise<number> {
  return page.evaluate((key) => {
    const lists = (window as unknown as Record<string, MediaQueryList[]>)[key] ?? [];
    lists[lists.length - 1]?.dispatchEvent(new Event('change'));
    return lists.length;
  }, RATIO_LISTS);
}

test('화면 배율이 바뀌면 드로잉 버퍼가 새 배율을 따른다 (1 → 2 → 1.25 → 1, 화면 이동 없이)', async ({
  harness: page,
}) => {
  await recordRatioQueries(page);
  await mount(page, 'dark');
  const cdp = await page.context().newCDPSession(page);
  const seen: string[] = [];
  for (const dpr of [2, 1.25, 1]) {
    await setDpr(page, cdp, dpr);
    const armed = await notifyRatioChange(page);
    await page.evaluate(() => window.erdHarness.settle());
    const size = await page.evaluate(() => window.erdHarness.canvasSize());
    console.log(`dpr ${dpr}: resolution queries armed so far ${armed}`);
    const want = {
      width: Math.round(size.cssWidth * dpr),
      height: Math.round(size.cssHeight * dpr),
    };
    seen.push(`dpr ${dpr}: buffer ${size.width}x${size.height}, want ${want.width}x${want.height}`);
    console.log(seen[seen.length - 1]);
    expect({ width: size.width, height: size.height }, seen.join('\n')).toEqual(want);
  }
});

test('저사양 상한(lowEnd.maxPixelRatio 1.25)은 비율이 바뀐 뒤에도 지킨다 (1 → 2 → 1)', async ({
  harness: page,
}) => {
  await recordRatioQueries(page);
  await mount(page, 'dark', 1.25);
  const cdp = await page.context().newCDPSession(page);
  for (const [dpr, used] of [
    [2, 1.25],
    [1, 1],
  ] as const) {
    await setDpr(page, cdp, dpr);
    await notifyRatioChange(page);
    await page.evaluate(() => window.erdHarness.settle());
    const size = await page.evaluate(() => window.erdHarness.canvasSize());
    expect({ dpr, width: size.width, height: size.height }).toEqual({
      dpr,
      width: Math.round(size.cssWidth * used),
      height: Math.round(size.cssHeight * used),
    });
  }
});

// 대조: 배율이 바뀌지 않으면 같은 패닝에서 선이 늘 있다
for (const dpr of [1, 2] as const) {
  test.describe(`장치 픽셀 비율 ${dpr} 고정`, () => {
    test.use({ deviceScaleFactor: dpr });
    test(`배율 ${dpr} 고정, 패닝 중 행 구분선·테두리가 모든 프레임에 제 색으로 있다 (dark)`, async ({
      harness: page,
    }) => {
      test.setTimeout(240_000);
      await mount(page, 'dark');
      const cdp = await page.context().newCDPSession(page);
      // 같은 배율로 덮어쓴다(비율은 그대로) — 이 CDP 세션의 화면 찍기가 장치 픽셀 크기로 찍히게
      await setDpr(page, cdp, dpr);
      const misses = await panSweep(page, cdp, dpr, 'dark');
      console.log(report(misses));
      expect(misses, report(misses)).toEqual([]);
    });
  });
}

/**
 * 픽셀 중심 동점(2026-11-27, .local/verify/border-pixel-center): 배율을 바꾸지 않아도 테이블 경계가 장치 픽셀 중심(k + 0.5)에
 * 정확히 걸리면 그 경계 픽셀은 래스터화 동점 규칙으로 상자에서 빠질 수 있다. 그때 바로 안쪽 픽셀은 경계에서 정확히 1 CSS px라
 * "1 px 안" 띠 판정에서도 빠져, 1 CSS px 선이 배율 1에서는 사라지고 배율 2에서는 1 장치 px로 얇아졌다.
 * 배율(zoom) 1·1.37·2.02마다 가로 경계(왼쪽·오른쪽 테두리) 하나와 세로 경계(아래 테두리·행 구분선) 하나를 골라
 * 그 둘이 장치 픽셀 중심에 정확히 오도록 화면을 옮긴 프레임을 찍는다
 */
type EdgeOf = [name: string, at: (p: Record<string, TableProbe>) => number];
const tableOf = (p: Record<string, TableProbe>, id: string): TableProbe => p[id] as TableProbe;
const rowEnd = (p: Record<string, TableProbe>, id: string, j: number): number => {
  const r = tableOf(p, id).rows[j] as Rect;
  return r.y + r.height;
};
const TIE_X: EdgeOf[] = [
  ['member left', (p) => tableOf(p, 'member').table.x],
  ['member right', (p) => tableOf(p, 'member').table.x + tableOf(p, 'member').table.width],
  ['orders left', (p) => tableOf(p, 'orders').table.x],
  ['orders right', (p) => tableOf(p, 'orders').table.x + tableOf(p, 'orders').table.width],
];
const TIE_Y: EdgeOf[] = [
  ['member bottom', (p) => tableOf(p, 'member').table.y + tableOf(p, 'member').table.height],
  ['member divider 0', (p) => rowEnd(p, 'member', 0)],
  ['orders bottom', (p) => tableOf(p, 'orders').table.y + tableOf(p, 'orders').table.height],
  ['orders divider 0', (p) => rowEnd(p, 'orders', 0)],
  ['orders divider 1', (p) => rowEnd(p, 'orders', 1)],
];

async function tieViews(page: Page, dpr: number): Promise<{ v: View; x: EdgeOf; y: EdgeOf }[]> {
  const out: { v: View; x: EdgeOf; y: EdgeOf }[] = [];
  // 경계 e(CSS)를 장치 픽셀 중심으로 옮기는 화면 이동(CSS): 화면 x가 d만큼 커지면 경계는 d × zoom만큼 왼쪽으로 간다
  const toCenter = (e: number): number => e - (Math.floor(e * dpr) + 0.5) / dpr;
  for (const zoom of [1, 1.37, 2.02]) {
    const base: View = { x: -40, y: -40, zoom };
    const p = await view(page, base);
    TIE_Y.forEach((y, i) => {
      const x = TIE_X[i % TIE_X.length] as EdgeOf;
      out.push({
        v: { x: base.x + toCenter(x[1](p)) / zoom, y: base.y + toCenter(y[1](p)) / zoom, zoom },
        x,
        y,
      });
    });
  }
  return out;
}

for (const dpr of [1, 2] as const) {
  test.describe(`장치 픽셀 비율 ${dpr} 고정 (픽셀 중심 동점)`, () => {
    test.use({ deviceScaleFactor: dpr });
    for (const themeName of ['light', 'dark'] as const) {
      test(`배율 ${dpr} 고정, 경계가 장치 픽셀 중심에 걸려도 테두리·행 구분선이 제 색·제 굵기로 있다 (${themeName})`, async ({
        harness: page,
      }) => {
        test.setTimeout(240_000);
        await mount(page, themeName);
        const cdp = await page.context().newCDPSession(page);
        await setDpr(page, cdp, dpr);
        const theme = themeName === 'dark' ? DARK_THEME : LIGHT_THEME;
        const misses: Miss[] = [];
        const aims: string[] = [];
        for (const { v, x, y } of await tieViews(page, dpr)) {
          const probes = await view(page, v);
          const img = await frame(cdp, dpr);
          // 겨눈 두 경계의 장치 좌표(소수부 .500이면 픽셀 중심 동점)
          const aim = `${x[0]}=${(x[1](probes) * dpr).toFixed(3)} ${y[0]}=${(y[1](probes) * dpr).toFixed(3)}`;
          aims.push(`zoom ${v.zoom} ${aim}`);
          const label = `dpr=${dpr} ${themeName} tie(${aim}) zoom=${v.zoom}`;
          misses.push(...check(img, dpr, v.zoom, probes, theme, label, true));
        }
        console.log(aims.join('\n'));
        console.log(report(misses));
        expect(misses, report(misses)).toEqual([]);
      });
    }
  });
}

for (const [from, to] of [
  [2, 1],
  [1, 2],
] as const) {
  test.describe(`장치 픽셀 비율 ${from}로 만든 에디터`, () => {
    test.use({ deviceScaleFactor: from });
    for (const themeName of ['dark', 'light'] as const) {
      test(`배율 ${from} → ${to} 뒤 패닝 중 행 구분선·테두리가 모든 프레임에 제 색으로 있다 (${themeName})`, async ({
        harness: page,
      }) => {
        test.setTimeout(240_000);
        await mount(page, themeName);
        const cdp = await page.context().newCDPSession(page);
        await setDpr(page, cdp, to);
        const misses = await panSweep(page, cdp, to, themeName);
        console.log(report(misses));
        expect(misses, report(misses)).toEqual([]);
      });
    }
  });
}

// ── SPEC-VIEW-001 M1: 선 규칙 판 (AC-VIEW-015, design.md §5.4) ─────────────────────────────────────────────
// 선 종류 7개(그룹 테두리, 테이블 외곽선, 행·PK 구분선, 관계선 직선 구간, 끝 기호 ‖ 막대·까마귀발, 노치, 연결점 원)가
// 장치 픽셀 정수 굵기·경계 맞춤 규칙을 지키는지 칸마다 읽는다. M1은 지금 렌더링 코드에서 실패하는 칸을 기록하고(RED), M2가 GREEN으로 만든다.
// (가) 가로·세로 직선: 선을 가로지르는 장치 픽셀 줄(선 자리 ± 3 CSS px)에서 선 색 픽셀이 1개 이상 이어져 있고, 섞인 픽셀
//     (선 색과 줄 끝 바탕 색 사이 값이며 두 색과 채널 범위의 20% = 51 넘게 다름)이 없다.
// (나) 안티에일리어싱 표시: 연결점 원이 지나는 관계선의 그려진 중심축 기준 대칭(채널마다 ±2), 원·까마귀발 자르기가 같은 배율의
//     이동 칸 넷 사이에서 같다(채널마다 ±2). 까마귀발 자르기의 기준점은 M1에서는 획 경계 상자 왼쪽 위의 가장 가까운 장치 픽셀이다.
// 점선의 가로·세로 굵기 차이(세로 점선이 더 굵어 보임, A4)는 칸마다 굵기를 모아 로그에 적는다.

type Pt = { x: number; y: number };
interface LineRow {
  rect: Rect;
  pk: boolean;
  docked: boolean;
}
interface LineTable {
  id: string;
  rect: Rect;
  rows: LineRow[];
}
/** 관계선 직선 구간(CSS px) */
interface LineSeg {
  id: string;
  dashed: boolean;
  a: Pt;
  b: Pt;
}
/** 끝 기호 선 부품(CSS px). line은 a·b, disc는 중심 c와 반지름 r */
interface LinePart {
  rel: string;
  role: string;
  part: string;
  kind: 'line' | 'disc' | 'other';
  a?: Pt;
  b?: Pt;
  c?: Pt;
  r?: number;
}
interface LineScene {
  view: View;
  buffer: { width: number; height: number; cssWidth: number; cssHeight: number };
  tables: LineTable[];
  group: Rect | null;
  segs: LineSeg[];
  parts: LinePart[];
  notches: { rect: Rect; color: readonly number[] }[];
}
/** 선을 가로지르는 장치 픽셀 줄. axis 'x'면 가로로 훑어 세로선(at = 선의 x)을, 'y'면 세로로 훑어 가로선을 본다 */
interface LineScan {
  kind: string;
  name: string;
  axis: 'x' | 'y';
  at: number;
  across: number;
  color: Rgb;
  /** 줄 반폭(CSS px). 없으면 3. ‖ 막대처럼 나란한 이웃 선이 가까우면 줄인다 */
  half?: number;
}

const LINE_GROUP = 'g_line';
const LINE_GROUP_HEX = '#2F6FD0';
const LINE_GROUP_RGB: Rgb = [0x2f, 0x6f, 0xd0];
/** 섞인 픽셀 문턱: 채널 범위(0~255)의 20% */
const MIXED = 51;
const RULE_ZOOMS = [0.5, 0.75, 1, 1.3, 2] as const;
const RULE_PANS = [0, 0.25, 0.5, 0.75] as const;
/** 행 구분선·노치·끝 기호·연결점 원까지 재는 배율(75% 이상). 50%에서도 그리지만 옆 표시가 재는 창에 들어와 따로 잴 수 없다 */
const isNear = (zoom: number): boolean => zoom * 12 >= 9;

/**
 * 판 스키마: AC-ENG-008 데이터에서 Q(식별·비식별 실선·점선 줄기)와 P(점선 셋, 갈림점 둘)만 골라 왼쪽 위로 옮기고
 * product를 그룹 하나에 넣는다. 선 종류 7개가 모두 든다
 */
function lineSchema(): Schema {
  const tables = ['q_cat', 'q_item', 'product', 'cart', 'wish'];
  const rels = ['rel_p_cart', 'rel_p_cart_gift', 'rel_p_wish', 'rel_q_ident', 'rel_q_non'];
  const s = structuredClone(edgeSchema);
  return {
    ...s,
    tables: s.tables
      .filter((t) => tables.includes(t.id))
      .map((t) => ({
        ...t,
        position: { x: (t.position?.x ?? 0) - 260, y: (t.position?.y ?? 0) - 220 },
        ...(t.id === 'product' ? { groupId: LINE_GROUP } : {}),
      })),
    relationships: s.relationships.filter((r) => rels.includes(r.id)),
    groups: [{ id: LINE_GROUP, name: 'G', color: LINE_GROUP_HEX }],
    subjectAreas: [],
  };
}

/** 판 배율마다 처음 화면(월드 왼쪽 위). 배율 2는 P와 그룹 쪽을 본다 */
const boardBase = (zoom: number): View =>
  zoom >= 2 ? { x: 0, y: 280, zoom } : { x: 0, y: 40, zoom };

/** CDP로 배율과 화면 크기를 다시 적는다(같은 값). 이 CDP 세션의 화면 찍기가 장치 픽셀 크기가 되게 한다 */
async function cdpMetrics(cdp: CDPSession, dpr: number, w: number, h: number): Promise<void> {
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: w,
    height: h,
    deviceScaleFactor: dpr,
    mobile: false,
  });
}

async function captureFrame(cdp: CDPSession): Promise<RgbaImage> {
  const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
  return decodePng(Buffer.from(shot.data, 'base64'));
}

/**
 * 드로잉 버퍼를 readPixels로 읽는다(공개 readFrame, design.md §5.4). 화면 찍기는 브라우저 합성을 거친 그림이라, 버퍼(1502)와
 * 캔버스 CSS 상자의 장치 크기(1001 × 1.5 = 1501.5)가 다른 캔버스에서는 합성기가 다시 표본화해 선 가장자리가 섞인다
 */
async function bufferFrame(page: Page): Promise<RgbaImage> {
  const f = await page.evaluate(() => window.erdHarness.readFrame());
  if (!f) throw new Error('readFrame returned null');
  return {
    width: f.width,
    height: f.height,
    data: new Uint8Array(Buffer.from(f.rgbaBase64, 'base64')),
  };
}

/** 엔진 하네스로 판 장면을 띄운다(밝은 테마) */
async function mountBoard(page: Page, viewport: View): Promise<void> {
  await page.evaluate(
    async ({ text, viewport }) => {
      const h = window.erdHarness;
      await h.mount({
        tables: 0,
        schema: JSON.parse(text) as Schema,
        viewport,
        glyphBudgetMs: Number.POSITIVE_INFINITY,
        preloadFont: true,
      });
      await h.waitForFont();
      await h.waitForWebFont();
      h.setTheme('light');
      await h.settle();
    },
    { text: JSON.stringify(lineSchema()), viewport },
  );
}

/** 화면을 v로 옮기고(setViewport) 그려진 뒤 선 자리(CSS px)를 읽는다 */
async function boardScene(page: Page, v: View): Promise<LineScene> {
  return page.evaluate(
    async ({ v, group }) => {
      const h = window.erdHarness;
      h.setViewport(v);
      await h.nextFrame();
      await h.settle();
      const css = (x: number, y: number) => ({ x: (x - v.x) * v.zoom, y: (y - v.y) * v.zoom });
      const box = (r: { x: number; y: number; w: number; h: number }) => ({
        ...css(r.x, r.y),
        width: r.w * v.zoom,
        height: r.h * v.zoom,
      });
      const edges = h.edgeGeometry();
      const docked = new Set(edges.flatMap((e) => [e.parent.columnId, e.child.columnId]));
      const tables = h.modelSchema().tables.map((t) => {
        const rect = h.elementRect(t.id);
        if (!rect) throw new Error(`no table ${t.id}`);
        const rows = t.columns
          .flatMap((c) => {
            const r = h.elementRect(c.id);
            return r ? [{ rect: r, pk: c.primaryKey, docked: docked.has(c.id) }] : [];
          })
          .sort((a, b) => a.rect.y - b.rect.y);
        return { id: t.id, rect, rows };
      });
      const g = h.groupRect(group);
      const parts = h.markerParts().map((p) => {
        const s = p.shape;
        const base = { rel: p.relationshipId, role: p.role, part: p.part };
        if (s.type === 'line')
          return { ...base, kind: 'line' as const, a: css(s.x0, s.y0), b: css(s.x1, s.y1) };
        if (s.type === 'disc' || s.type === 'ring')
          return { ...base, kind: 'disc' as const, c: css(s.cx, s.cy), r: s.r * v.zoom };
        return { ...base, kind: 'other' as const };
      });
      return {
        view: v,
        buffer: h.canvasSize(),
        tables,
        group: g ? box(g) : null,
        segs: edges.flatMap((e) =>
          e.segments.map((s) => ({
            id: e.id,
            dashed: e.dashed,
            a: css(s[0] as number, s[1] as number),
            b: css(s[2] as number, s[3] as number),
          })),
        ),
        parts,
        notches: h
          .symbols()
          .filter((s) => s.kind === 'notch')
          .map((s) => ({ rect: box(s), color: s.color })),
      };
    },
    { v, group: LINE_GROUP },
  );
}

const colorDist = (a: Rgb, b: Rgb): number =>
  Math.max(...a.map((v, k) => Math.abs(v - (b[k] as number))));
const between = (c: Rgb, a: Rgb, b: Rgb): boolean =>
  c.every(
    (v, k) =>
      v >= Math.min(a[k] as number, b[k] as number) - 2 &&
      v <= Math.max(a[k] as number, b[k] as number) + 2,
  );
/** 0~1 색이면 0~255로 */
const rgb255 = (c: readonly number[]): Rgb =>
  c.slice(0, 3).every((v) => v <= 1) ? to255(c.slice(0, 3)) : (c.slice(0, 3) as unknown as Rgb);

interface ScanResult {
  painted: number;
  mixed: number;
  split: boolean;
  seen: string;
}

/** 줄 하나를 읽는다: 선 색 픽셀 수, 섞인 픽셀 수, 선 색 픽셀이 끊겼는가. 줄이 프레임 밖이면 null */
function measureScan(img: RgbaImage, rx: number, ry: number, s: LineScan): ScanResult | null {
  const r = s.axis === 'x' ? rx : ry;
  const ro = s.axis === 'x' ? ry : rx;
  const half = s.half ?? 3;
  const k0 = Math.floor((s.at - half) * r);
  const k1 = Math.ceil((s.at + half) * r);
  const a = Math.floor(s.across * ro);
  const along = s.axis === 'x' ? img.width : img.height;
  const cross = s.axis === 'x' ? img.height : img.width;
  if (k0 < 0 || k1 > along - 1 || a < 0 || a > cross - 1) return null;
  const pix: Rgb[] = [];
  for (let k = k0; k <= k1; k += 1) pix.push(s.axis === 'x' ? px(img, k, a) : px(img, a, k));
  const A = pix[0] as Rgb;
  const B = pix[pix.length - 1] as Rgb;
  const L = s.color;
  // 선 색 판정 폭: 선과 바탕 대비의 25%(낮은 대비 선에서 바탕을 선으로 세지 않게), 3~51
  const tol = Math.min(MIXED, Math.max(3, Math.max(colorDist(L, A), colorDist(L, B)) * 0.25));
  const painted: number[] = [];
  let mixed = 0;
  pix.forEach((c, i) => {
    const dl = colorDist(c, L);
    if (dl <= tol) painted.push(i);
    else if (
      dl > MIXED &&
      ((between(c, L, A) && colorDist(c, A) > MIXED) ||
        (between(c, L, B) && colorDist(c, B) > MIXED))
    )
      mixed += 1;
  });
  const first = painted[0] ?? 0;
  const last = painted[painted.length - 1] ?? 0;
  return {
    painted: painted.length,
    mixed,
    split: painted.length > 0 && last - first + 1 !== painted.length,
    seen: `${s.axis}@${(s.at * r).toFixed(2)} across ${(s.across * ro).toFixed(2)} want=${L.join(',')} [${pix.map((c) => c.join(',')).join(' ')}]`,
  };
}

/** 두 사각형(CSS px)이 겹치는가 */
const overlaps = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const grow = (r: Rect, d: number): Rect => ({
  x: r.x - d,
  y: r.y - d,
  width: r.width + 2 * d,
  height: r.height + 2 * d,
});
const segBox = (a: Pt, b: Pt): Rect => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  width: Math.abs(a.x - b.x),
  height: Math.abs(a.y - b.y),
});
/** 줄이 읽는 영역(CSS px) */
const scanBox = (s: LineScan): Rect => {
  const half = s.half ?? 3;
  return s.axis === 'x'
    ? { x: s.at - half, y: s.across - 1, width: 2 * half, height: 2 }
    : { x: s.across - 1, y: s.at - half, width: 2, height: 2 * half };
};

/** 판 한 칸에서 (가) 줄 목록. 다른 선·표시가 3 CSS px 안에 들어오는 줄은 뺀다 */
function boardScans(scene: LineScene, theme: ThemeTokens): LineScan[] {
  const zoom = scene.view.zoom;
  const near = isNear(zoom);
  const lines = scene.segs.map((s) => grow(segBox(s.a, s.b), 3));
  const marks = scene.parts.flatMap((p) =>
    p.kind === 'line' && p.a && p.b
      ? [grow(segBox(p.a, p.b), 3)]
      : p.kind === 'disc' && p.c && p.r !== undefined
        ? [grow({ x: p.c.x - p.r, y: p.c.y - p.r, width: 2 * p.r, height: 2 * p.r }, 3)]
        : [],
  );
  const tableBoxes = scene.tables.map((t) => grow(t.rect, 3));
  const clear = (s: LineScan, obstacles: Rect[]): boolean =>
    obstacles.every((o) => !overlaps(scanBox(s), o));
  const out: LineScan[] = [];
  const push = (s: LineScan, obstacles: Rect[]) => {
    if (clear(s, obstacles)) out.push(s);
  };
  const border = to255(theme.tableHeader);
  if (scene.group) {
    const g = scene.group;
    const obs = [...lines, ...marks, ...tableBoxes];
    const c = LINE_GROUP_RGB;
    push(
      { kind: 'group', name: 'left', axis: 'x', at: g.x, across: g.y + g.height * 0.6, color: c },
      obs,
    );
    push(
      {
        kind: 'group',
        name: 'right',
        axis: 'x',
        at: g.x + g.width,
        across: g.y + g.height * 0.85,
        color: c,
      },
      obs,
    );
    push(
      {
        kind: 'group',
        name: 'bottom',
        axis: 'y',
        at: g.y + g.height,
        across: g.x + g.width * 0.3,
        color: c,
      },
      obs,
    );
  }
  for (const t of scene.tables) {
    const obs = [...lines, ...marks];
    const r = t.rect;
    const free = t.rows.find((row) => !row.docked && !row.pk) ?? t.rows.find((row) => !row.docked);
    if (free) {
      const y = free.rect.y + free.rect.height / 2;
      push(
        { kind: 'table', name: `${t.id} left`, axis: 'x', at: r.x, across: y, color: border },
        obs,
      );
      push(
        {
          kind: 'table',
          name: `${t.id} right`,
          axis: 'x',
          at: r.x + r.width,
          across: y,
          color: border,
        },
        obs,
      );
    }
    push(
      {
        kind: 'table',
        name: `${t.id} bottom`,
        axis: 'y',
        at: r.y + r.height,
        across: r.x + TABLE_RADIUS * zoom + 4.5,
        color: border,
      },
      obs,
    );
    if (!near) continue;
    t.rows.forEach((row, j) => {
      if (j === t.rows.length - 1) return;
      const areaEnd = row.pk && t.rows[j + 1]?.pk !== true;
      push(
        {
          kind: 'row',
          name: `${t.id} divider ${j}`,
          axis: 'y',
          at: row.rect.y + row.rect.height,
          across: r.x + 5.5,
          color: to255(areaEnd ? theme.pkAreaDivider : theme.rowDivider),
        },
        obs,
      );
    });
  }
  const rel = to255(theme.relLine);
  scene.segs.forEach((s, i) => {
    const vertical = Math.abs(s.a.x - s.b.x) < 0.01;
    const len = vertical ? Math.abs(s.a.y - s.b.y) : Math.abs(s.a.x - s.b.x);
    if (len < 16) return;
    // 다른 선·표시·테이블만 피한다(그룹 상자 안을 지나는 구간은 그룹 바탕 위에서 읽는다)
    const obs = [...lines.filter((_, k) => k !== i), ...marks, ...tableBoxes];
    // 실선은 다섯 곳, 점선은 대시에 걸리도록 가운데 60%를 2 CSS px마다
    const ts = s.dashed
      ? Array.from({ length: Math.floor((len * 0.6) / 2) + 1 }, (_, k) => 0.2 + (k * 2) / len)
      : [0.3, 0.4, 0.5, 0.6, 0.7];
    for (const t of ts) {
      const x = s.a.x + (s.b.x - s.a.x) * t;
      const y = s.a.y + (s.b.y - s.a.y) * t;
      const kind = s.dashed ? 'dash' : 'edge';
      const scan: LineScan = vertical
        ? { kind, name: `${s.id}#${i} v`, axis: 'x', at: x, across: y, color: rel }
        : { kind, name: `${s.id}#${i} h`, axis: 'y', at: y, across: x, color: rel };
      push(scan, obs);
    }
  });
  if (near) {
    for (const p of scene.parts) {
      if (p.part !== 'bar' || p.kind !== 'line' || !p.a || !p.b) continue;
      const vertical = Math.abs(p.a.x - p.b.x) < 0.01;
      const len = vertical ? Math.abs(p.a.y - p.b.y) : Math.abs(p.a.x - p.b.x);
      if (len < 4) continue;
      const x = p.a.x + (p.b.x - p.a.x) * 0.2;
      const y = p.a.y + (p.b.y - p.a.y) * 0.2;
      // 줄이 이 막대만 읽게 반폭을 이웃 표시까지 거리의 절반으로: 줄이 지나는 나란한 획(‖의 다른 막대 — 줄기를 함께 쓰는 다른 관계의
      // 막대 포함)과 줄이 가로지르는 고리·원판의 가장자리(M2: 같은 끝 자리를 쓰는 다른 관계의 고리가 창에 들던 것)
      const at = vertical ? p.a.x : p.a.y;
      const across = vertical ? y : x;
      const gaps = scene.parts
        .filter((q) => q !== p && (q.kind === 'line' || q.kind === 'disc'))
        .flatMap((q) => {
          if (q.kind === 'disc' && q.c && q.r !== undefined) {
            const [cAt, cAcross] = vertical ? [q.c.x, q.c.y] : [q.c.y, q.c.x];
            const off = Math.abs(cAcross - across);
            if (off >= q.r + 1) return [];
            return [Math.max(0, Math.abs(cAt - at) - q.r - 1)];
          }
          const qa = q.a as Pt;
          const qb = q.b as Pt;
          const [qAt0, qAt1, qAc0, qAc1] = vertical
            ? [qa.x, qb.x, qa.y, qb.y]
            : [qa.y, qb.y, qa.x, qb.x];
          if (Math.abs(qAt0 - qAt1) >= 0.01) return [];
          if (across < Math.min(qAc0, qAc1) - 1 || across > Math.max(qAc0, qAc1) + 1) return [];
          const d = Math.abs(qAt0 - at);
          return d < 0.01 ? [] : [d];
        });
      const half = Math.min(3, ...gaps.map((g) => g / 2));
      const name = `${p.rel} ${p.role} bar@${at.toFixed(2)}`;
      out.push(
        vertical
          ? { kind: 'bar', name, axis: 'x', at: x, across: y, color: rel, half }
          : { kind: 'bar', name, axis: 'y', at: y, across: x, color: rel, half },
      );
    }
    scene.notches.forEach((n, i) => {
      out.push({
        kind: 'notch',
        name: `notch ${i}`,
        axis: 'x',
        at: n.rect.x + n.rect.width / 2,
        across: n.rect.y + n.rect.height / 2,
        color: rgb255(n.color),
      });
    });
  }
  return out;
}

interface CellOutcome {
  failures: string[];
  scans: number;
  /** 점선 굵기(장치 px): 가로선(세로 방향 굵기)·세로선(가로 방향 굵기) */
  dash: { h: number[]; v: number[] };
  /** 캔버스 아래쪽(CSS y ≥ 700)의 가로선 줄 수 */
  lowHorizontal: number;
}

/** (가) 판정: 줄마다 선 색 픽셀 1개 이상·끊김 없음·섞인 픽셀 없음. 점선은 틈에 걸린 줄을 빼고 구간마다 한 줄 이상 맞아야 한다 */
function judgeStraight(img: RgbaImage, rx: number, ry: number, scans: LineScan[]): CellOutcome {
  const failures: string[] = [];
  const dash = { h: [] as number[], v: [] as number[] };
  const dashHit = new Map<string, boolean>();
  let measured = 0;
  let lowHorizontal = 0;
  for (const s of scans) {
    const r = measureScan(img, rx, ry, s);
    if (!r) continue;
    measured += 1;
    if (s.axis === 'y' && s.at >= 700) lowHorizontal += 1;
    if (s.kind === 'dash') {
      if (!dashHit.has(s.name)) dashHit.set(s.name, false);
      if (r.painted === 0 && r.mixed === 0) continue; // 점선 틈
      dashHit.set(s.name, true);
      if (r.mixed === 0 && !r.split) (s.axis === 'x' ? dash.v : dash.h).push(r.painted);
    }
    const why =
      r.painted === 0 ? 'missing' : r.mixed > 0 ? `mixed ${r.mixed}` : r.split ? 'split' : '';
    if (why) failures.push(`${s.kind} ${s.name} ${why} painted=${r.painted} ${r.seen}`);
  }
  for (const [name, hit] of dashHit)
    if (!hit) failures.push(`dash ${name} missing (no sample hit a dash)`);
  return { failures, scans: measured, dash, lowHorizontal };
}

/** 장치 픽셀 사각형 자르기(RGB). 프레임 밖이면 null */
function cropDevice(img: RgbaImage, x0: number, y0: number, w: number, h: number): number[] | null {
  if (x0 < 0 || y0 < 0 || x0 + w > img.width || y0 + h > img.height) return null;
  const out: number[] = [];
  for (let y = y0; y < y0 + h; y += 1)
    for (let x = x0; x < x0 + w; x += 1) out.push(...px(img, x, y));
  return out;
}

/** 줄 위 선 색 덩어리(장치 px 첫·끝). 선 색이 바탕(줄 첫 픽셀)보다 가까운 픽셀 */
function runOn(img: RgbaImage, axis: 'x' | 'y', fixed: number, from: number, to: number, L: Rgb) {
  const get = (k: number) => (axis === 'x' ? px(img, k, fixed) : px(img, fixed, k));
  if (from < 0 || fixed < 0 || to >= (axis === 'x' ? img.width : img.height)) return null;
  if (fixed >= (axis === 'x' ? img.height : img.width)) return null;
  const bg = get(from);
  let first = -1;
  let last = -1;
  for (let k = from; k <= to; k += 1) {
    const c = get(k);
    if (colorDist(c, L) < colorDist(c, bg)) {
      if (first < 0) first = k;
      last = k;
    }
  }
  return first < 0 ? null : { first, last };
}

interface JunctionRead {
  key: string;
  note: string;
  asym: number;
  crop: number[] | null;
}

/**
 * (나) 연결점 원: 원 밖에서 읽은 세로 줄기·가로 가지 덩어리의 가운데가 두 축이다(AC-VIEW-018 (나)의 방법). 두 축 교점을 가운데로
 * (지름 + 4) 정사각형을 잘라 가로 가지가 덮는 줄을 뺀 줄의 좌우 대칭, 세로 줄기가 덮는 열을 뺀 열의 위아래 대칭을 센다
 */
function readJunctions(
  img: RgbaImage,
  rx: number,
  ry: number,
  scene: LineScene,
  rel: Rgb,
): JunctionRead[] {
  const out: JunctionRead[] = [];
  scene.parts.forEach((p, i) => {
    if (p.part !== 'junction' || p.kind !== 'disc' || !p.c || p.r === undefined) return;
    const c = p.c;
    const key = `${p.rel}#${i}`;
    // 원 가운데는 관계선의 그려진 중심에 맞춰져(선 규칙) 기하 꺾은선에서 1 장치 px 안쪽으로 비켜 있을 수 있다
    const tx = 1 / rx + 0.05;
    const ty = 1 / ry + 0.05;
    const trunk = scene.segs.find(
      (s) =>
        Math.abs(s.a.x - s.b.x) < 0.01 &&
        Math.abs(s.a.x - c.x) < tx &&
        Math.min(s.a.y, s.b.y) - ty <= c.y &&
        c.y <= Math.max(s.a.y, s.b.y) + ty,
    );
    const branch = scene.segs.find(
      (s) =>
        Math.abs(s.a.y - s.b.y) < 0.01 &&
        Math.abs(s.a.y - c.y) < ty &&
        Math.min(s.a.x, s.b.x) - tx <= c.x &&
        c.x <= Math.max(s.a.x, s.b.x) + tx,
    );
    if (!trunk || !branch) {
      out.push({ key, note: 'no trunk/branch', asym: 0, crop: null });
      return;
    }
    const jx = c.x * rx;
    const jy = c.y * ry;
    const d = 2 * p.r * rx;
    const half = Math.ceil(d / 2) + 2;
    // 세로 줄기: 원 위·아래(줄기가 있는 쪽)의 가로 줄을 원에서 멀어지며 대시에 걸릴 때까지 찾는다
    const ty0 = Math.min(trunk.a.y, trunk.b.y) * ry;
    const ty1 = Math.max(trunk.a.y, trunk.b.y) * ry;
    // 가로 가지: 가지가 나가는 쪽의 세로 줄을 같은 방법으로
    const far = Math.abs(branch.a.x - c.x) > Math.abs(branch.b.x - c.x) ? branch.a.x : branch.b.x;
    const side = Math.sign(far - c.x);
    let vRun: { first: number; last: number } | null = null;
    let hRun: { first: number; last: number } | null = null;
    for (let o = half + 1; o <= half + 16 && (!vRun || !hRun); o += 1) {
      if (!vRun) {
        for (const vy of [Math.round(jy - o), Math.round(jy + o)]) {
          if (vRun || vy <= ty0 || vy >= ty1) continue;
          vRun = runOn(img, 'x', vy, Math.round(jx) - 10, Math.round(jx) + 10, rel);
        }
      }
      if (!hRun && Math.abs(far - c.x) * rx > o)
        hRun = runOn(
          img,
          'y',
          Math.round(jx + side * o),
          Math.round(jy) - 10,
          Math.round(jy) + 10,
          rel,
        );
    }
    if (!vRun || !hRun) {
      out.push({ key, note: 'no axis run', asym: 0, crop: null });
      return;
    }
    const ax = (vRun.first + vRun.last + 1) / 2;
    const ay = (hRun.first + hRun.last + 1) / 2;
    // 축이 정수면 픽셀 경계(짝 a-1-k, a+k), .5면 픽셀 가운데(짝 c-1-k, c+1+k)
    const pairs = (axis: number, k: number): [number, number] =>
      Number.isInteger(axis)
        ? [axis - 1 - k, axis + k]
        : [Math.floor(axis) - 1 - k, Math.floor(axis) + 1 + k];
    let asym = 0;
    const cx0 = Math.floor(ax);
    const cy0 = Math.floor(ay);
    for (let y = cy0 - half; y < cy0 + half; y += 1) {
      if (y >= hRun.first && y <= hRun.last) continue;
      for (let k = 0; k < half; k += 1) {
        const [l, r] = pairs(ax, k);
        if (l < 0 || r >= img.width || y < 0 || y >= img.height) continue;
        if (colorDist(px(img, l, y), px(img, r, y)) > 2) asym += 1;
      }
    }
    for (let x = cx0 - half; x < cx0 + half; x += 1) {
      if (x >= vRun.first && x <= vRun.last) continue;
      for (let k = 0; k < half; k += 1) {
        const [t, b] = pairs(ay, k);
        if (t < 0 || b >= img.height || x < 0 || x >= img.width) continue;
        if (colorDist(px(img, x, t), px(img, x, b)) > 2) asym += 1;
      }
    }
    // 이동 칸 사이 비교는 원(표시)만 본다: 원 안쪽(반지름 − 1)이 아니면서 세로 줄기 열·가로 가지 줄에 든 픽셀은 0으로 가린다. 점선 줄기의 대시 위상은
    // 구간 시작 끝에 맞춰져 원(구간 가운데·끝)과의 서로 자리가 1 장치 px 달라질 수 있고, 그 선은 (가) 줄 판정과 AC-VIEW-017이 본다
    const crop = cropDevice(img, cx0 - half, cy0 - half, 2 * half, 2 * half);
    if (crop) {
      for (let y = 0; y < 2 * half; y += 1)
        for (let x = 0; x < 2 * half; x += 1) {
          const gx = cx0 - half + x;
          const gy = cy0 - half + y;
          const onLine =
            (gx >= vRun.first && gx <= vRun.last) || (gy >= hRun.first && gy <= hRun.last);
          // 원 가장자리 섞임 띠(반지름 − 1 밖)도 가린다: 그 픽셀은 원이 밑의 선(대시 켜짐·꺼짐) 위에 섞인 값이다
          if (onLine && Math.hypot(gx + 0.5 - ax, gy + 0.5 - ay) > d / 2 - 1)
            crop.fill(0, (y * 2 * half + x) * 3, (y * 2 * half + x) * 3 + 3);
        }
    }
    out.push({
      key,
      note: `axis=(${ax},${ay}) d≈${d.toFixed(2)} trunk=${vRun.last - vRun.first + 1} branch=${hRun.last - hRun.first + 1}`,
      asym,
      crop,
    });
  });
  return out;
}

/** (나) 까마귀발: 관계 끝마다 획 경계 상자를 장치 px로 잘라 이동 칸 사이에서 비교한다 */
function readCrows(
  img: RgbaImage,
  rx: number,
  ry: number,
  scene: LineScene,
): Map<string, number[] | null> {
  const boxes = new Map<string, { x0: number; y0: number; x1: number; y1: number }>();
  for (const p of scene.parts) {
    if (p.part !== 'crow' || p.kind !== 'line' || !p.a || !p.b) continue;
    const key = `${p.rel}|${p.role}`;
    const b = boxes.get(key) ?? { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    boxes.set(key, {
      x0: Math.min(b.x0, p.a.x * rx, p.b.x * rx),
      y0: Math.min(b.y0, p.a.y * ry, p.b.y * ry),
      x1: Math.max(b.x1, p.a.x * rx, p.b.x * rx),
      y1: Math.max(b.y1, p.a.y * ry, p.b.y * ry),
    });
  }
  const out = new Map<string, number[] | null>();
  // 자르기 기준은 끝 기호 기준점(끝점을 보통 굵기 선의 그려진 중심에 맞춘 자리)에서 정해진 거리라 이동 칸마다 정수 px만큼만 옮는다.
  // 그 값이 .5에 걸리면 반올림이 부동소수 잡음으로 뒤집히므로 1/64 격자에 맞춘 뒤 내린다
  const snap = (v: number) => Math.floor(Math.round(v * 64) / 64);
  // 테이블 쪽(끝 기호 기준점이 놓인 옆면)으로는 여백을 두지 않는다: 테두리·노치·테이블 모서리는 따로 격자에 맞춰지는 다른 선이라
  // 기준점과의 서로 자리가 이동 칸마다 1 장치 px 달라질 수 있다(각 선의 규칙은 (가) 줄 판정이 본다)
  const near = (css: number, dev: number) => Math.abs(css * rx - dev) < 2;
  for (const [key, b] of boxes) {
    const right = scene.tables.some((t) => near(t.rect.x, b.x1));
    const left = scene.tables.some((t) => near(t.rect.x + t.rect.width, b.x0));
    // 기준점(보통 굵기 세로선의 그려진 중심)과 테두리 픽셀의 거리는 홀짝에 따라 0 또는 1 장치 px라, 기준점에서 반 픽셀 안쪽까지만 자른다
    const x0 = left ? -snap(-(b.x0 + 0.5)) : snap(b.x0) - 2;
    const x1 = right ? snap(b.x1 - 0.5) : snap(b.x1) + 3;
    const y0 = snap(b.y0) - 2;
    out.set(key, cropDevice(img, x0, y0, x1 - x0, snap(b.y1) - snap(b.y0) + 5));
  }
  return out;
}

/** 두 자르기에서 채널 차가 2를 넘는 픽셀 수(크기가 다르면 -1) */
function cropDiff(a: number[], b: number[]): number {
  if (a.length !== b.length) return -1;
  let n = 0;
  for (let i = 0; i < a.length; i += 3) {
    if (
      Math.abs((a[i] as number) - (b[i] as number)) > 2 ||
      Math.abs((a[i + 1] as number) - (b[i + 1] as number)) > 2 ||
      Math.abs((a[i + 2] as number) - (b[i + 2] as number)) > 2
    )
      n += 1;
  }
  return n;
}

/**
 * 판 한 벌: 배율마다 이동 넷을 읽어 칸별 결과 줄과 실패 목록을 돌려준다. 화면은 base에서 이동 p CSS px만큼 내용이 오른쪽 아래로 가게 옮긴다
 */
async function runBoard(
  page: Page,
  cdp: CDPSession,
  label: string,
  zooms: readonly number[],
  base: (zoom: number) => View,
  source: 'buffer' | 'screen' = 'buffer',
): Promise<{ lines: string[]; failures: string[]; lowHorizontal: number }> {
  const theme = LIGHT_THEME;
  const rel = to255(theme.relLine);
  const lines: string[] = [];
  const failures: string[] = [];
  let lowHorizontal = 0;
  for (const zoom of zooms) {
    const junctionCrops = new Map<string, (number[] | null)[]>();
    const crowCrops = new Map<string, (number[] | null)[]>();
    for (const p of RULE_PANS) {
      const b = base(zoom);
      const v: View = { x: b.x - p / zoom, y: b.y - p / zoom, zoom };
      const scene = await boardScene(page, v);
      const img = source === 'buffer' ? await bufferFrame(page) : await captureFrame(cdp);
      const cell = `${label} zoom=${zoom} pan=${p}`;
      const rx = scene.buffer.width / scene.buffer.cssWidth;
      const ry = scene.buffer.height / scene.buffer.cssHeight;
      const cellFail: string[] = [];
      if (img.width !== scene.buffer.width || img.height !== scene.buffer.height)
        cellFail.push(
          `frame ${img.width}x${img.height} != buffer ${scene.buffer.width}x${scene.buffer.height}`,
        );
      const straight = judgeStraight(img, rx, ry, boardScans(scene, theme));
      lowHorizontal += straight.lowHorizontal;
      cellFail.push(...straight.failures);
      if (isNear(zoom)) {
        for (const j of readJunctions(img, rx, ry, scene, rel)) {
          if (j.crop === null) cellFail.push(`junction ${j.key} unreadable ${j.note}`);
          else if (j.asym > 0) cellFail.push(`junction ${j.key} asym ${j.asym} ${j.note}`);
          junctionCrops.set(j.key, [...(junctionCrops.get(j.key) ?? []), j.crop]);
        }
        for (const [key, crop] of readCrows(img, rx, ry, scene))
          crowCrops.set(key, [...(crowCrops.get(key) ?? []), crop]);
      }
      const kinds = new Map<string, number>();
      for (const f of cellFail) {
        const k = f.split(' ')[0] as string;
        kinds.set(k, (kinds.get(k) ?? 0) + 1);
      }
      lines.push(
        `${cell} rx=${rx.toFixed(4)} ry=${ry.toFixed(4)} scans=${straight.scans} fail=${cellFail.length}` +
          (kinds.size ? ` (${[...kinds].map(([k, n]) => `${k} ${n}`).join(', ')})` : '') +
          ` dashH=[${straight.dash.h.join(',')}] dashV=[${straight.dash.v.join(',')}]`,
      );
      failures.push(...cellFail.map((f) => `${cell} ${f}`));
    }
    // 이동 칸 넷 사이 자르기 비교
    for (const [kind, crops] of [
      ['junction', junctionCrops],
      ['crow', crowCrops],
    ] as const) {
      for (const [key, list] of crops) {
        const first = list[0];
        list.slice(1).forEach((c, i) => {
          if (!first || !c) return;
          const diff = cropDiff(first, c);
          if (diff !== 0)
            failures.push(
              `${label} zoom=${zoom} pan=${RULE_PANS[i + 1]} ${kind} ${key} crop differs from pan=0 (${diff} px) at(index:R pan0>R) ${Array.from(
                { length: first.length / 3 },
                (_, q) => q,
              )
                .filter((q) =>
                  [0, 1, 2].some(
                    (o) => Math.abs((first[q * 3 + o] as number) - (c[q * 3 + o] as number)) > 2,
                  ),
                )
                .slice(0, 12)
                .map((q) => `${q}:${first[q * 3]}>${c[q * 3]}`)
                .join(' ')}`,
            );
        });
      }
    }
  }
  return { lines, failures, lowHorizontal };
}

/** 칸별 결과 줄과 실패 앞부분(종류마다 칸당 2개)을 로그 글로 */
function boardReport(lines: string[], failures: string[]): string {
  const seen = new Map<string, number>();
  const sample = failures.filter((f) => {
    const key = f.replace(/ (group|table|row|edge|dash|bar|notch|junction|crow|frame) .*$/, ' $1');
    const n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    return n < 2;
  });
  return `${lines.join('\n')}\nfailures: ${failures.length}\n${sample.join('\n')}`;
}

// 장치 픽셀 비율마다 캔버스 1280×800 판. 판은 setViewport로 화면 이동을 만드므로 [F-xx] 꼬리표를 달지 않는다(design.md §9.2)
for (const dpr of [1, 1.25, 1.5, 2] as const) {
  test.describe(`선 규칙 판 DPR ${dpr}`, () => {
    test.use({ deviceScaleFactor: dpr });
    test(`AC-VIEW-015 선 규칙 판 (DPR ${dpr}, 1280×800)`, async ({ harness: page }) => {
      test.setTimeout(600_000);
      await mountBoard(page, boardBase(1));
      const cdp = await page.context().newCDPSession(page);
      await cdpMetrics(cdp, dpr, WIDTH, HEIGHT);
      await page.evaluate(() => window.erdHarness.settle());
      const { lines, failures } = await runBoard(
        page,
        cdp,
        `dpr=${dpr} 1280x800`,
        RULE_ZOOMS,
        boardBase,
      );
      const text = boardReport(lines, failures);
      console.log(text);
      expect(failures, text).toEqual([]);
    });
  });
}

// 버퍼 폭·높이가 따로 반올림되는 캔버스 1001×801, DPR 1.5(1501.5 → 1502, 1201.5 → 1202). 아래쪽(CSS y ≥ 700)에 가로선이 오게 띄운다
test.describe('선 규칙 판 1001×801', () => {
  test.use({ deviceScaleFactor: 1.5, viewport: { width: 1001, height: 801 } });
  test('AC-VIEW-015 선 규칙 판 (DPR 1.5, 1001×801)', async ({ harness: page }) => {
    test.setTimeout(300_000);
    const base = (zoom: number): View => ({ x: 0, y: -210, zoom });
    await mountBoard(page, base(1));
    const cdp = await page.context().newCDPSession(page);
    await cdpMetrics(cdp, 1.5, 1001, 801);
    await page.evaluate(() => window.erdHarness.settle());
    const { lines, failures, lowHorizontal } = await runBoard(
      page,
      cdp,
      'dpr=1.5 1001x801',
      [1],
      base,
    );
    // 같은 칸을 화면 찍기로도 읽어 로그에 남긴다(판정 밖): 버퍼는 통과하는데 화면 찍기만 실패하는 줄은 합성기 재표본화 탓이다
    const screen = await runBoard(page, cdp, 'screen dpr=1.5 1001x801', [1], base, 'screen');
    const text = `${boardReport(lines, failures)}\nhorizontal scans at CSS y >= 700: ${lowHorizontal}\n--- screen capture (log only)\n${boardReport(screen.lines, screen.failures)}`;
    console.log(text);
    expect(lowHorizontal, 'horizontal lines read at CSS y >= 700').toBeGreaterThan(0);
    expect(failures, text).toEqual([]);
  });
});

// 사용자 입력만으로 화면을 옮기는 판(F-50): 시작 상태는 erdUi.mountLayout(불러오기: 루트 크기·스키마·처음 화면)로만 만들고,
// 화면 이동은 휠 입력(이 에디터의 이동 경로, 일반 휠 = 화면 이동)으로 1 CSS px씩 12번 한다. 선 자리는 공개 읽기(getElementRect)로 본다.
// 관계선·끝 기호·노치·연결점 원의 자리는 공개 읽기로 얻을 수 없어 이 시험은 사각형 선(그룹·테이블 외곽선·행 구분선)만 본다
const F50_PARTS_OFF = {
  toolbar: false,
  inspector: false,
  minimap: false,
  zoomButtons: false,
  inlineEditor: false,
  tooltip: false,
  importExportMenu: false,
  contextMenu: false,
} as const;

/** 브라우저가 두 번 그릴 때까지 기다린다(DOM rAF) */
async function twoFrames(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
}

/** 공개 읽기로 사각형 선 자리를 읽는다(그룹 사각형은 읽을 수 있을 때만) */
async function publicScene(page: Page, schema: Schema): Promise<LineScene> {
  const docked = new Set(
    schema.relationships.flatMap((r) => [...r.parentColumnIds, ...r.childColumnIds]),
  );
  const tables = schema.tables.map((t) => ({
    id: t.id,
    cols: t.columns.map((c) => ({ id: c.id, pk: c.primaryKey, docked: docked.has(c.id) })),
  }));
  return page.evaluate(
    ({ tables, group }) => {
      const e = window.erdUi.editor();
      const canvas = window.erdUi.host().querySelector('canvas');
      if (!canvas) throw new Error('no canvas');
      const v = e.getViewport();
      const rectOf = (id: string) => {
        const r = e.getElementRect(id);
        return r ? { x: r.x, y: r.y, width: r.width, height: r.height } : null;
      };
      return {
        view: { x: v.x, y: v.y, zoom: v.zoom },
        buffer: {
          width: canvas.width,
          height: canvas.height,
          cssWidth: canvas.clientWidth,
          cssHeight: canvas.clientHeight,
        },
        tables: tables.map((t) => {
          const rect = rectOf(t.id);
          if (!rect) throw new Error(`no table ${t.id}`);
          const rows = t.cols
            .flatMap((c) => {
              const r = rectOf(c.id);
              return r ? [{ rect: r, pk: c.pk, docked: c.docked }] : [];
            })
            .sort((a, b) => a.rect.y - b.rect.y);
          return { id: t.id, rect, rows };
        }),
        group: rectOf(group),
        segs: [],
        parts: [],
        notches: [],
      };
    },
    { tables, group: LINE_GROUP },
  );
}

test.describe('선 규칙 사용자 이동 DPR 1.5', () => {
  test.use({ deviceScaleFactor: 1.5 });
  test('AC-VIEW-015 [F-50] 끌어 옮기며 선 규칙', async ({ harness: page }) => {
    test.setTimeout(240_000);
    const schema = lineSchema();
    await page.evaluate(
      ({ text, parts }) => {
        window.erdUi.mountLayout({
          width: 1280,
          height: 800,
          schemaJson: text,
          viewport: { x: 0, y: 40, zoom: 1.3 },
          ui: parts,
        });
      },
      { text: JSON.stringify(schema), parts: F50_PARTS_OFF },
    );
    const cdp = await page.context().newCDPSession(page);
    await cdpMetrics(cdp, 1.5, WIDTH, HEIGHT);
    await twoFrames(page);
    await twoFrames(page);
    await page.mouse.move(1200, 760);
    const lines: string[] = [];
    const failures: string[] = [];
    let prev: View | null = null;
    for (let step = 0; step <= 12; step += 1) {
      if (step > 0) {
        // CDP 휠 델타 1이 이 화면에서 1/DPR CSS px만큼 옮겨져(M1 첫 실행에서 0.667 관찰) DPR 1.5에서 1 CSS px이 되게 1.5를 보낸다
        await page.mouse.wheel(1.5, 1.5);
        await twoFrames(page);
        await twoFrames(page);
      }
      const scene = await publicScene(page, schema);
      const img = await captureFrame(cdp);
      const rx = scene.buffer.width / scene.buffer.cssWidth;
      const ry = scene.buffer.height / scene.buffer.cssHeight;
      const v = scene.view;
      const mx = prev ? (prev.x - v.x) * v.zoom : 0;
      const my = prev ? (prev.y - v.y) * v.zoom : 0;
      const moved = prev ? `moved=(${mx.toFixed(3)},${my.toFixed(3)}) CSS px` : 'start';
      if (prev && (Math.abs(Math.abs(mx) - 1) > 0.01 || Math.abs(Math.abs(my) - 1) > 0.01))
        failures.push(`F-50 step=${step} pan step is not 1 CSS px: ${moved}`);
      prev = v;
      const straight = judgeStraight(img, rx, ry, boardScans(scene, LIGHT_THEME));
      const cell = `F-50 step=${step} zoom=${v.zoom} ${moved}`;
      lines.push(`${cell} scans=${straight.scans} fail=${straight.failures.length}`);
      failures.push(...straight.failures.map((f) => `${cell} ${f}`));
    }
    const text = boardReport(lines, failures);
    console.log(text);
    expect(failures, text).toEqual([]);
  });
});
