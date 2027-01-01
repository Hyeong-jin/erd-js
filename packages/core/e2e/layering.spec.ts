import type { Page } from '@playwright/test';
import { LAYER, LAYER_BENCH_ORIGIN, LAYER_CROSSING_REL } from '../test/support/layering-schema.js';
import type { SelectedElement } from '../src/interaction/selection.js';
import type { FocusValue } from '../src/interaction/focus.js';
import type { Schema } from '../src/model/types.js';
import { TABLE_RADIUS } from '../src/render/pipelines/table-box.js';

/** 화면 상태(모델 Viewport의 extra 없이 — 재귀 JSON 타입을 Playwright 인자 타입에 넣지 않는다) */
type Viewport = { x: number; y: number; zoom: number };
import { expect, test } from './support/fixtures.js';
import type { MountOptions, TableRect } from './support/harness-types.js';
import { decodePng, type RgbaImage } from './support/png.js';
import { CHANNEL_TOLERANCE, captureEngine } from './support/screenshot-compare.js';

// M9 층 판정 (SPEC-ENGINE-001 T-086 RED → T-089·T-090 GREEN, design.md §3.1·§3.3.3·§3.7·§6.1, D-24).
// AC-ENG-001 층 판정 (1)~(3): 겹친 L·U(처음 U가 위), M 아래로 지나는 관계선, 그림자 켬·끔.
// AC-ENG-013 쌓기 순서 (1)~(8): 클릭·드래그·그룹 상자로 올리기, 모델·실행 취소·직렬화 불변, 새 에디터는 모델 순서, 올리기 업로드,
//   선택 경로(영역·Enter·Tab·focusElement·읽기 전용·Mod+A), 새 테이블·교체·불러오기.
// 같은 실행 안 비교(acceptance.md §0.1): 비교 장면은 그 순간의 모델에서 테이블(또는 관계) 하나를 뺀 모델로 새 에디터를 만들어 같은 화면 위치·
// 같은 선택·같은 초점으로 찍는다. 판정 영역 안의 모든 픽셀이 RGBA 채널 차이 8/255 이내(다른 픽셀 0개)여야 같다.

const VIEW = { x: -60, y: -60 } as const;
const ZOOMS = { far: 4 / 12, middle: 5.5 / 12, near: 1 } as const;

interface SceneState {
  readonly viewport: Viewport;
  readonly selection: SelectedElement[];
  readonly focus: FocusValue | null;
  readonly domFocus: boolean;
  readonly schema: Schema;
}

/** 지금 장면의 상태(비교 장면을 만들 때 쓴다) */
// 모델은 문자열로 넘긴다(재귀 JSON 타입이 Playwright 직렬화 타입 계산을 너무 깊게 만든다)
const stateOf = async (page: Page): Promise<SceneState> => {
  const raw = await page.evaluate(() => {
    const h = window.erdHarness;
    return JSON.stringify({
      viewport: h.getViewport(),
      selection: h.selectionItems(),
      focus: h.getFocus(),
      domFocus: h.hasDomFocus(),
      schema: h.modelSchema(),
    });
  });
  return JSON.parse(raw) as SceneState;
};

/** 층 판정 장면 마운트 옵션(MountOptions의 일부. 모델 타입을 빼야 Playwright 인자 타입 계산이 얕다) */
type SceneOptions = Pick<MountOptions, 'lOnTop' | 'shadow' | 'readOnly'>;

/** 층 판정 데이터를 띄우고 settle까지 기다린다 */
async function mountScene(page: Page, options: SceneOptions, viewport: Viewport) {
  await page.evaluate(
    async ({ options, viewport }) => {
      const h = window.erdHarness;
      await h.mount({ tables: 0, fixture: 'layering', ...options });
      await h.waitForFont();
      h.setViewport(viewport);
      await h.settle();
    },
    { options, viewport },
  );
}

/** state의 모델에서 tables·relationships를 뺀 모델로 새 에디터를 만들어 같은 화면·선택·초점으로 찍는다 */
async function comparisonShot(
  page: Page,
  state: SceneState,
  remove: { tables?: string[]; relationships?: string[] },
  extra: SceneOptions = {},
): Promise<RgbaImage> {
  await page.evaluate(
    async ({ stateJson, remove, extra }) => {
      const state = JSON.parse(stateJson) as SceneState;
      const h = window.erdHarness;
      const tables = new Set(remove.tables ?? []);
      const rels = new Set(remove.relationships ?? []);
      const schema = {
        ...state.schema,
        tables: state.schema.tables.filter((t) => !tables.has(t.id)),
        relationships: state.schema.relationships.filter(
          (r) => !rels.has(r.id) && !tables.has(r.parentTableId) && !tables.has(r.childTableId),
        ),
      };
      await h.mount({ tables: 0, schema: schema as NonNullable<MountOptions['schema']>, ...extra });
      await h.waitForFont();
      h.setViewport(state.viewport);
      const keep = state.selection.filter((e) =>
        e.kind === 'table'
          ? !tables.has(e.id)
          : e.kind === 'column'
            ? !tables.has(e.tableId)
            : true,
      );
      h.selectItems(keep);
      if (state.domFocus) h.focus();
      if (state.focus) h.setFocusTo(state.focus);
      await h.settle();
    },
    { stateJson: JSON.stringify(state), remove, extra },
  );
  return decodePng(await captureEngine(page));
}

const shot = async (page: Page): Promise<RgbaImage> => decodePng(await captureEngine(page));

const rectOf = (page: Page, id: string): Promise<TableRect> =>
  page.evaluate((t) => {
    const r = window.erdHarness.tableRect(t);
    if (!r) throw new Error(`no table ${t}`);
    return r;
  }, id);

const intersect = (a: TableRect, b: TableRect): TableRect => {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  return { x, y, w: Math.min(a.x + a.w, b.x + b.w) - x, h: Math.min(a.y + a.h, b.y + b.h) - y };
};

/**
 * 월드 사각형 안(픽셀 가운데 기준)의 다른 픽셀 수. 사각형 네 모서리의 정사각형(테이블 모서리 반지름 + 1 화면 px)은 뺀다:
 * L ∩ U의 모서리는 테이블 모서리라, 둥근 모서리(TABLE_RADIUS) 밖으로 아래 테이블이 보이는 것이 맞다
 */
function regionDiff(a: RgbaImage, b: RgbaImage, r: TableRect, v: Viewport): number {
  const x0 = (r.x - v.x) * v.zoom;
  const y0 = (r.y - v.y) * v.zoom;
  const x1 = x0 + r.w * v.zoom;
  const y1 = y0 + r.h * v.zoom;
  const corner = TABLE_RADIUS * v.zoom + 1;
  let diff = 0;
  for (let y = Math.max(0, Math.floor(y0)); y < Math.min(a.height, Math.ceil(y1)); y++) {
    if (y + 0.5 < y0 || y + 0.5 >= y1) continue;
    for (let x = Math.max(0, Math.floor(x0)); x < Math.min(a.width, Math.ceil(x1)); x++) {
      if (x + 0.5 < x0 || x + 0.5 >= x1) continue;
      const nearX = x + 0.5 - x0 < corner || x1 - (x + 0.5) < corner;
      const nearY = y + 0.5 - y0 < corner || y1 - (y + 0.5) < corner;
      if (nearX && nearY) continue;
      const at = (y * a.width + x) * 4;
      for (let c = 0; c < 4; c++) {
        if (Math.abs((a.data[at + c] as number) - (b.data[at + c] as number)) > CHANNEL_TOLERANCE) {
          diff++;
          break;
        }
      }
    }
  }
  return diff;
}

const pixel = (img: RgbaImage, wx: number, wy: number, v: Viewport): number[] => {
  const x = Math.floor((wx - v.x) * v.zoom);
  const y = Math.floor((wy - v.y) * v.zoom);
  const at = (y * img.width + x) * 4;
  return [img.data[at], img.data[at + 1], img.data[at + 2]] as number[];
};

const darker = (a: number[], b: number[]): boolean =>
  a.some((v, c) => (b[c] as number) - v > CHANNEL_TOLERANCE);

/** L의 겹치지 않은 헤더 왼쪽 끝(U는 L.x + 20부터) — 테이블 L 자체를 고른다(페이지 좌표) */
const lHeaderPoint = (page: Page): Promise<{ x: number; y: number }> =>
  page.evaluate(() => {
    const h = window.erdHarness;
    const r = h.tableRect('lay_L');
    if (!r) throw new Error('lay_L');
    return h.worldToClient(r.x + 10, r.y + 15);
  });

/** 테이블의 겹치지 않은 부분: L은 아래쪽 마지막 행 본문, U는 L 위로 나온 헤더(페이지 좌표) */
async function freePoint(page: Page, id: string): Promise<{ x: number; y: number }> {
  return page.evaluate((t) => {
    const h = window.erdHarness;
    const r = h.tableRect(t);
    if (!r) throw new Error(t);
    return t === 'lay_U'
      ? h.worldToClient(r.x + r.w / 2, r.y + 6)
      : h.worldToClient(r.x + r.w / 2, r.y + r.h - 6);
  }, id);
}

async function click(page: Page, at: { x: number; y: number }, shift = false) {
  if (shift) await page.keyboard.down('Shift');
  await page.mouse.click(at.x, at.y);
  if (shift) await page.keyboard.up('Shift');
}

const settle = (page: Page) => page.evaluate(() => window.erdHarness.settle());

// ---------------- AC-ENG-001 층 판정 ----------------

for (const shadow of [false, true]) {
  test(`AC-ENG-001 층 판정 (1)·(2)·(3) 그림자 ${shadow ? '켬' : '끔'}: 위 테이블이 아래 테이블을 모두 가리고 관계선은 테이블 아래`, async ({
    harness: page,
  }) => {
    test.setTimeout(240_000);
    const rows: string[] = [];
    for (const [band, zoom] of Object.entries(ZOOMS)) {
      const viewport = { ...VIEW, zoom };
      await mountScene(page, { shadow }, viewport);
      const l = await rectOf(page, LAYER.L);
      const u = await rectOf(page, LAYER.U);
      const lu = intersect(l, u);
      expect(lu.w > 20 && lu.h > 20, 'L ∩ U 장면').toBe(true);
      // 비교 장면을 만들기 전에(에디터가 바뀌기 전에) 이 장면의 M·B 사각형과 관계선 높이를 읽는다
      const m = await rectOf(page, LAYER.M);
      const b = await rectOf(page, LAYER.B);
      const lineY = await page.evaluate((rel) => {
        const g = window.erdHarness.edgeGeometry().find((e) => e.id === rel);
        return g ? g.child.y : NaN;
      }, LAYER_CROSSING_REL);
      const scene = await shot(page);
      const state = await stateOf(page);
      // (1) L ∩ U = L을 뺀 장면
      const withoutL = await comparisonShot(page, state, { tables: [LAYER.L] }, { shadow });
      const d1 = regionDiff(scene, withoutL, lu, viewport);
      rows.push(`${band}: (1) diff=${d1}`);
      expect(d1, `(1) ${band} L ∩ U different pixels`).toBe(0);
      if (band !== 'near') continue;
      // (2) M 안 = 그 관계를 뺀 장면, M 밖 관계선 위 한 픽셀은 캔버스 색과 다름
      const withoutRel = await comparisonShot(
        page,
        state,
        { relationships: [LAYER_CROSSING_REL] },
        { shadow },
      );
      const d2 = regionDiff(scene, withoutRel, m, viewport);
      rows.push(`(2) M diff=${d2}`);
      expect(d2, '(2) M different pixels').toBe(0);
      expect(Number.isFinite(lineY)).toBe(true);
      const outside = pixel(scene, (m.x + m.w + b.x) / 2, lineY, viewport);
      const canvas = pixel(withoutRel, (m.x + m.w + b.x) / 2, lineY, viewport);
      expect(
        darker(outside, canvas) || outside.some((v, c) => Math.abs(v - (canvas[c] as number)) > 8),
        '(2) line drawn',
      ).toBe(true);
      // (3) 그림자: U 아래 가장자리 3 월드 px 아래(L 안)는 켬이 끔보다 어둡고, U 안은 같다
      if (shadow) {
        const off = await comparisonShot(page, state, {}, { shadow: false });
        const probe = { x: lu.x + lu.w / 2, y: u.y + u.h + 3 };
        expect(
          darker(pixel(scene, probe.x, probe.y, viewport), pixel(off, probe.x, probe.y, viewport)),
          '(3) shadow on L',
        ).toBe(true);
        expect(regionDiff(scene, off, u, viewport), '(3) no shadow on own box').toBe(0);
      }
    }
    console.log(`[AC-ENG-001 층 판정 shadow=${shadow}] ${rows.join(' | ')}`);
  });
}

// ---------------- AC-ENG-013 쌓기 순서 ----------------

const NEAR = { ...VIEW, zoom: 1 };

test('AC-ENG-013 쌓기 순서 (1)~(5): 클릭·드래그·그룹 상자 올리기, 모델 불변, 새 에디터는 모델 순서', async ({
  harness: page,
}) => {
  test.setTimeout(300_000);
  await mountScene(page, {}, NEAR);
  const l = await rectOf(page, LAYER.L);
  const u = await rectOf(page, LAYER.U);
  const lu = intersect(l, u);
  const before = await page.evaluate(() => {
    const h = window.erdHarness;
    return {
      erd: h.serialize('erd'),
      json: h.serialize('json'),
      changes: h.changeCount(),
      undo: h.canUndo(),
    };
  });
  // (1) L 클릭 → L ∩ U = U를 뺀 장면
  await click(page, await freePoint(page, LAYER.L));
  await settle(page);
  const s1 = await shot(page);
  const st1 = await stateOf(page);
  const after = await page.evaluate(() => {
    const h = window.erdHarness;
    return {
      erd: h.serialize('erd'),
      json: h.serialize('json'),
      changes: h.changeCount(),
      undo: h.canUndo(),
    };
  });
  // (4) 클릭은 실행 취소 기록·변경 알림·직렬화를 바꾸지 않는다
  expect(after).toEqual(before);
  expect(
    regionDiff(s1, await comparisonShot(page, st1, { tables: [LAYER.U] }), lu, NEAR),
    '(1)',
  ).toBe(0);

  // (2) U를 눌러 끌기 문턱을 넘긴 뒤 놓기 → L ∩ U = L을 뺀 장면
  await mountScene(page, {}, NEAR);
  await click(page, await freePoint(page, LAYER.L));
  await settle(page);
  const changes0 = await page.evaluate(() => window.erdHarness.changeCount());
  const uAt = await freePoint(page, LAYER.U);
  await page.mouse.move(uAt.x, uAt.y);
  await page.mouse.down();
  await page.mouse.move(uAt.x + 3, uAt.y);
  await page.mouse.move(uAt.x + 6, uAt.y);
  await page.mouse.up();
  await settle(page);
  const s2 = await shot(page);
  const st2 = await stateOf(page);
  const changes2 = await page.evaluate(() => window.erdHarness.changeCount());
  expect(changes2 - changes0, '(4) drag = one change, no extra for raise').toBe(1);
  const l2 = await rectOf(page, LAYER.L);
  const u2 = await rectOf(page, LAYER.U);
  expect(
    regionDiff(s2, await comparisonShot(page, st2, { tables: [LAYER.L] }), intersect(l2, u2), NEAR),
    '(2)',
  ).toBe(0);

  // (3) G의 그룹 상자를 눌러 오른쪽으로 10 월드 px 끌기 → P ∩ R = R을 뺀 장면, P ∩ Q = Q를 뺀 장면
  const gView = { x: 820, y: -60, zoom: 1 };
  await mountScene(page, {}, gView);
  const gAt = await page.evaluate(() => {
    const h = window.erdHarness;
    const g = h.groupRect('lay_G');
    if (!g) throw new Error('no group');
    return h.worldToClient(g.x + 3, g.y + 3);
  });
  await page.mouse.move(gAt.x, gAt.y);
  await page.mouse.down();
  await page.mouse.move(gAt.x + 5, gAt.y);
  await page.mouse.move(gAt.x + 10, gAt.y);
  await page.mouse.up();
  await settle(page);
  const s3 = await shot(page);
  const st3 = await stateOf(page);
  const [p, q, r] = await Promise.all([
    rectOf(page, LAYER.P),
    rectOf(page, LAYER.Q),
    rectOf(page, LAYER.R),
  ]);
  expect(intersect(p, r).w).toBeGreaterThanOrEqual(30);
  expect(intersect(p, q).w).toBeGreaterThanOrEqual(30);
  expect(
    regionDiff(s3, await comparisonShot(page, st3, { tables: [LAYER.R] }), intersect(p, r), gView),
    '(3) P over R',
  ).toBe(0);
  expect(
    regionDiff(s3, await comparisonShot(page, st3, { tables: [LAYER.Q] }), intersect(p, q), gView),
    '(3) P over Q',
  ).toBe(0);

  // (5) 새 에디터는 모델 순서(U가 L 위)
  await mountScene(page, {}, NEAR);
  const s5 = await shot(page);
  const st5 = await stateOf(page);
  expect(
    regionDiff(s5, await comparisonShot(page, st5, { tables: [LAYER.L] }), lu, NEAR),
    '(5)',
  ).toBe(0);
});

test('AC-ENG-013 쌓기 순서 (6): 올리기 업로드 4 B·4 B·8 B, 테이블 1,000·10,000개에서 같음', async ({
  harness: page,
}) => {
  test.setTimeout(400_000);
  const view = { x: LAYER_BENCH_ORIGIN.ox - 60, y: LAYER_BENCH_ORIGIN.oy - 60, zoom: 1 };
  const gView = { x: LAYER_BENCH_ORIGIN.ox + 820, y: LAYER_BENCH_ORIGIN.oy - 60, zoom: 1 };
  const results: string[] = [];
  for (const tables of [1_000, 10_000]) {
    const measure = async (lOnTop: boolean) => {
      await page.evaluate(
        async ({ tables, lOnTop, view }) => {
          const h = window.erdHarness;
          await h.mount({ tables, layeringBench: true, lOnTop });
          await h.waitForFont();
          h.setViewport(view);
          await h.settle();
        },
        { tables, lOnTop, view },
      );
      const from = await page.evaluate(() => window.erdHarness.frameCount());
      await click(page, await freePoint(page, LAYER.L));
      await settle(page);
      return page.evaluate((f) => {
        const h = window.erdHarness;
        const up = h.uploadsSince(f);
        return { rank: h.rankBytesSince(f), total: up.buffers + up.atlas + up.rank };
      }, from);
    };
    const raised = await measure(false);
    const control = await measure(true);
    expect(raised.rank, '(6) click rank bytes').toBe(4);
    expect(control.rank).toBe(0);
    expect(raised.total - control.total, '(6) total difference').toBe(4);
    // (2) U를 누르고 끌기: 4 B(누를 때 오르고 드래그 시작에는 변화 없음)
    const uAt = await freePoint(page, LAYER.U);
    const from2 = await page.evaluate(() => window.erdHarness.frameCount());
    await page.mouse.move(uAt.x, uAt.y);
    await page.mouse.down();
    await page.mouse.move(uAt.x + 3, uAt.y);
    await page.mouse.move(uAt.x + 6, uAt.y);
    await page.mouse.up();
    await settle(page);
    // 대조 데이터에서 L이 이미 위였으므로 U를 누르면 U가 오른다(4 B)
    expect(
      await page.evaluate((f) => window.erdHarness.rankBytesSince(f), from2),
      '(6) drag rank bytes',
    ).toBe(4);
    // (3) 그룹 상자: P·Q = 8 B
    await page.evaluate(async (v) => {
      window.erdHarness.setViewport(v);
      await window.erdHarness.settle();
    }, gView);
    const gAt = await page.evaluate(() => {
      const h = window.erdHarness;
      const g = h.groupRect('lay_G');
      if (!g) throw new Error('no group');
      return h.worldToClient(g.x + 3, g.y + 3);
    });
    const from3 = await page.evaluate(() => window.erdHarness.frameCount());
    await page.mouse.move(gAt.x, gAt.y);
    await page.mouse.down();
    await page.mouse.move(gAt.x + 5, gAt.y);
    await page.mouse.move(gAt.x + 10, gAt.y);
    await page.mouse.up();
    await settle(page);
    expect(
      await page.evaluate((f) => window.erdHarness.rankBytesSince(f), from3),
      '(6) group rank bytes',
    ).toBe(8);
    results.push(`tables=${tables} click=${raised.rank} diff=${raised.total - control.total}`);
  }
  console.log(`[AC-ENG-013 (6)] ${results.join(' | ')}`);
});

test('AC-ENG-013 쌓기 순서 (6) 대조: L이 처음부터 위인 데이터에서 같은 클릭은 그림이 같다', async ({
  harness: page,
}) => {
  await mountScene(page, { lOnTop: true }, NEAR);
  const l = await rectOf(page, LAYER.L);
  const u = await rectOf(page, LAYER.U);
  await click(page, await freePoint(page, LAYER.L));
  await settle(page);
  const s = await shot(page);
  const st = await stateOf(page);
  expect(
    regionDiff(s, await comparisonShot(page, st, { tables: [LAYER.U] }), intersect(l, u), NEAR),
  ).toBe(0);
});

/** 선택 경로 한 단계. L이 선택되는 입력 직전의 프레임 번호를 돌려주면 그때부터 올리기 업로드를 잰다 */
type PathStep = (page: Page) => Promise<unknown>;

const selectionPaths: [string, SceneOptions, PathStep][] = [
  [
    '(7a) 영역 드래그',
    {},
    async (page) => {
      const l = await rectOf(page, LAYER.L);
      const from = await page.evaluate(
        (r) => window.erdHarness.worldToClient(r.x - 30, r.y + r.h - 20),
        l,
      );
      const to = await page.evaluate(
        (r) => window.erdHarness.worldToClient(r.x + 10, r.y + r.h + 20),
        l,
      );
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2);
      await page.mouse.move(to.x, to.y);
      await page.mouse.up();
    },
  ],
  [
    '(7b) Enter',
    {},
    async (page) => {
      await page.evaluate(() => window.erdHarness.focus());
      await page.keyboard.press('Enter');
    },
  ],
  [
    '(7c) Tab',
    {},
    async (page) => {
      await page.evaluate(() => window.erdHarness.focus());
      for (let k = 0; k < 20; k++) {
        // 마지막 Tab(L이 선택되는 입력) 하나의 올리기 업로드를 잰다(앞 Tab은 다른 테이블을 고르고 올린다)
        const before = await page.evaluate(() => window.erdHarness.frameCount());
        await page.keyboard.press('Tab');
        await page.evaluate(() => window.erdHarness.settle());
        const sel = await page.evaluate(() => window.erdHarness.getSelection());
        if (sel[0] === 'lay_L') return before;
      }
      throw new Error('Tab never reached L');
    },
  ],
  [
    '(7d) focusElement',
    {},
    async (page) => void (await page.evaluate(() => window.erdHarness.focusElement('lay_L'))),
  ],
  [
    '(7e) 읽기 전용 클릭',
    { readOnly: true },
    async (page) => click(page, await freePoint(page, LAYER.L)),
  ],
];

for (const [name, mount, step] of selectionPaths) {
  test(`AC-ENG-013 쌓기 순서 ${name}: L이 오르고 올리기 업로드 4 B`, async ({ harness: page }) => {
    test.setTimeout(120_000);
    await mountScene(page, mount, NEAR);
    const l = await rectOf(page, LAYER.L);
    const u = await rectOf(page, LAYER.U);
    const changes0 = await page.evaluate(() => window.erdHarness.changeCount());
    if (name.startsWith('(7b)')) {
      // setFocus(L)만 한 뒤: 올리기 0 B, U가 여전히 위
      await page.evaluate(() => window.erdHarness.focus());
      const f0 = await page.evaluate(() => window.erdHarness.frameCount());
      await page.evaluate(() => window.erdHarness.setFocusTo('lay_L'));
      await settle(page);
      expect(
        await page.evaluate((f) => window.erdHarness.rankBytesSince(f), f0),
        '(7b) setFocus rank bytes',
      ).toBe(0);
      const sf = await shot(page);
      const stf = await stateOf(page);
      expect(
        regionDiff(
          sf,
          await comparisonShot(page, stf, { tables: [LAYER.L] }),
          intersect(l, u),
          NEAR,
        ),
      ).toBe(0);
      await mountScene(page, mount, NEAR);
      await page.evaluate(() => window.erdHarness.focus());
      await page.evaluate(() => window.erdHarness.setFocusTo('lay_L'));
      await settle(page);
    }
    const start = await page.evaluate(() => window.erdHarness.frameCount());
    const stepped = await step(page);
    const from = typeof stepped === 'number' ? stepped : start;
    await settle(page);
    expect(
      await page.evaluate((f) => window.erdHarness.rankBytesSince(f), from),
      `${name} rank bytes`,
    ).toBe(4);
    const s = await shot(page);
    const st = await stateOf(page);
    expect(
      regionDiff(
        s,
        await comparisonShot(page, st, { tables: [LAYER.U] }, mount),
        intersect(l, u),
        st.viewport,
      ),
      name,
    ).toBe(0);
    if (name.startsWith('(7e)')) {
      expect(await page.evaluate(() => window.erdHarness.changeCount())).toBe(changes0);
      expect(await page.evaluate(() => window.erdHarness.canUndo())).toBe(false);
    }
  });
}

test('AC-ENG-013 쌓기 순서 (7f): L을 올린 뒤 Mod+A는 업로드 0 B, 그림 그대로', async ({
  harness: page,
}) => {
  await mountScene(page, {}, NEAR);
  const lu = intersect(await rectOf(page, LAYER.L), await rectOf(page, LAYER.U));
  // 테이블 L을 골라(헤더) 올린다: Mod+A 뒤에도 L의 선택 테두리가 그대로라 그림을 앞뒤로 비교할 수 있다
  await click(page, await lHeaderPoint(page));
  await settle(page);
  const s0 = await shot(page);
  const st0 = await stateOf(page);
  // 비교 장면이 에디터를 바꾸므로 Mod+A 앞 그림의 판정(L이 위)은 같은 장면을 다시 띄워 한다
  expect(
    regionDiff(s0, await comparisonShot(page, st0, { tables: [LAYER.U] }), lu, NEAR),
    '(7f) L on top before Mod+A',
  ).toBe(0);
  await mountScene(page, {}, NEAR);
  await click(page, await lHeaderPoint(page));
  await settle(page);
  await page.evaluate(() => window.erdHarness.focus());
  const from = await page.evaluate(() => window.erdHarness.frameCount());
  await page.keyboard.press('ControlOrMeta+a');
  await settle(page);
  expect(await page.evaluate(() => window.erdHarness.getSelection().length)).toBeGreaterThan(5);
  expect(await page.evaluate((f) => window.erdHarness.rankBytesSince(f), from)).toBe(0);
  const s1 = await shot(page);
  const st1 = await stateOf(page);
  // 구현 해석 O3(progress.md): Mod+A는 모든 테이블을 골라 계보 조명(REQ-ENG-018)이 L의 FK 행(L ∩ U 안)을 강조하므로
  // L ∩ U 픽셀이 Mod+A 앞과 글자 그대로 같을 수는 없다. 쌓기 순서가 같다는 판정은 앞뒤 모두 "U를 뺀 장면과 같음(L이 위)"과 업로드 0 B로 한다
  expect(
    regionDiff(s1, await comparisonShot(page, st1, { tables: [LAYER.U] }), lu, NEAR),
    '(7f) L on top',
  ).toBe(0);
});

test('AC-ENG-013 쌓기 순서 (8): 삭제 취소·새 테이블·붙여넣기는 맨 위, 다시 불러오기는 순위 유지, 새 ID는 모델 순서', async ({
  harness: page,
}) => {
  test.setTimeout(300_000);
  await mountScene(page, {}, NEAR);
  const l = await rectOf(page, LAYER.L);
  const u = await rectOf(page, LAYER.U);
  const lu = intersect(l, u);
  const changes0 = await page.evaluate(() => window.erdHarness.changeCount());
  // (8a) L 지우기 → 실행 취소: 되살아난 L이 맨 위
  await page.evaluate(() => {
    const h = window.erdHarness;
    h.execute({ type: 'removeTable', tableId: 'lay_L' });
    h.undo();
  });
  await settle(page);
  const s8a = await shot(page);
  const st8a = await stateOf(page);
  expect(await page.evaluate(() => window.erdHarness.changeCount())).toBe(changes0 + 2);
  expect(
    regionDiff(s8a, await comparisonShot(page, st8a, { tables: [LAYER.U] }), lu, NEAR),
    '(8a)',
  ).toBe(0);
  // 같은 모델로 다시 띄워 (8b)·(8c)를 잇는다(비교 장면이 에디터를 바꾸므로 8a 모델로 다시 만들고 같은 조작을 반복)
  await mountScene(page, {}, NEAR);
  await page.evaluate(() => {
    const h = window.erdHarness;
    h.execute({ type: 'removeTable', tableId: 'lay_L' });
    h.undo();
  });
  // (8b) L과 겹치지 않고 U와 겹치는 새 테이블 N
  const nPos = { x: l.x + l.w + 12, y: u.y + 30 };
  await page.evaluate((pos) => {
    window.erdHarness.execute({
      type: 'addTable',
      table: {
        id: 'lay_N',
        physicalName: 'lay_N',
        position: pos,
        columns: [
          {
            id: 'lay_N.id',
            physicalName: 'id',
            dataType: 'BIGINT',
            nullable: false,
            primaryKey: true,
          },
        ],
      },
    });
  }, nPos);
  await settle(page);
  const n = await rectOf(page, 'lay_N');
  const nu = intersect(n, u);
  expect(nu.w > 0 && nu.h > 0 && intersect(n, l).w <= 0, '(8b) N overlaps U only').toBe(true);
  const s8b = await shot(page);
  const st8b = await stateOf(page);
  // (8c) L을 선택해 복사하고 U와 겹치는 위치에 붙여넣기
  const pasteAt = { x: l.x + l.w + 12, y: u.y - 150 };
  const pasted = await page.evaluate((at) => {
    const h = window.erdHarness;
    h.selectItems([{ kind: 'table', id: 'lay_L' }]);
    const before = new Set(h.modelSchema().tables.map((t) => t.id));
    const text = h.copySelection();
    if (text === null) throw new Error('copy failed');
    h.paste(text, at);
    return h.modelSchema().tables.find((t) => !before.has(t.id))?.id ?? null;
  }, pasteAt);
  expect(pasted).not.toBeNull();
  await settle(page);
  const pr = await rectOf(page, pasted as string);
  const pu = intersect(pr, u);
  const s8c = await shot(page);
  const st8c = await stateOf(page);
  expect(
    regionDiff(s8b, await comparisonShot(page, st8b, { tables: [LAYER.U] }), nu, NEAR),
    '(8b)',
  ).toBe(0);
  if (pu.w > 0 && pu.h > 0) {
    expect(
      regionDiff(s8c, await comparisonShot(page, st8c, { tables: [LAYER.U] }), pu, NEAR),
      '(8c)',
    ).toBe(0);
  } else {
    throw new Error(`(8c) pasted table does not overlap U: ${JSON.stringify(pr)}`);
  }
  // (8d) L 클릭 뒤 serialize('erd') → load: 남은 ID는 순위 유지
  await mountScene(page, {}, NEAR);
  await click(page, await freePoint(page, LAYER.L));
  await settle(page);
  await page.evaluate(() => {
    const h = window.erdHarness;
    if (!h.loadText('erd', h.serialize('erd'))) throw new Error('load failed');
  });
  await settle(page);
  const s8d = await shot(page);
  const st8d = await stateOf(page);
  expect(
    regionDiff(s8d, await comparisonShot(page, st8d, { tables: [LAYER.U] }), lu, NEAR),
    '(8d)',
  ).toBe(0);
  // (8e) 내용이 같고 ID가 모두 새것이며 L이 U보다 앞인 스키마를 load: 새 U가 위(모델 순서)
  await mountScene(page, {}, NEAR);
  await click(page, await freePoint(page, LAYER.L));
  await settle(page);
  await page.evaluate(() => {
    const h = window.erdHarness;
    const s = h.modelSchema();
    const keep = s.tables.filter((t) => t.id === 'lay_L' || t.id === 'lay_U');
    const renamed = {
      ...s,
      tables: keep.map((t) => ({
        ...t,
        id: `${t.id}2`,
        physicalName: `${t.physicalName}2`,
        columns: t.columns.map((c) => ({ ...c, id: `${c.id}2` })),
      })),
      relationships: [],
      groups: [],
    };
    if (!h.loadSchema(renamed)) throw new Error('load failed');
  });
  await settle(page);
  const s8e = await shot(page);
  const st8e = await stateOf(page);
  const l2 = await rectOf(page, 'lay_L2');
  const u2 = await rectOf(page, 'lay_U2');
  expect(
    regionDiff(
      s8e,
      await comparisonShot(page, st8e, { tables: ['lay_L2'] }),
      intersect(l2, u2),
      NEAR,
    ),
    '(8e)',
  ).toBe(0);
});
