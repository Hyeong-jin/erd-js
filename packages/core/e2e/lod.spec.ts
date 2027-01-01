import { LIGHT_THEME } from '../src/render/theme.js';
import { expect, test } from './support/fixtures.js';
import { decodePng } from './support/png.js';
import { captureEngine, compareWithBaseline } from './support/screenshot-compare.js';

// AC-ENG-005 LOD 세 단계 (REQ-ENG-005, T-023).
// Given 컬럼 글자의 화면 크기가 4px, 5.5px, 12px이 되는 세 확대 비율(벤치마크 데이터 1,000개, 첫 테이블 왼쪽 위 기준)
// When 각 비율에서 그리기 명령 기록과 스크린숏을 얻으면
// Then 4px: 글리프 인스턴스 0, 헤더색 상자와 금색 키 띠. 5.5px: 글리프는 모두 헤더 이름이고 화면 9px 이상, 행은 막대.
//      12px: 키 표시·이름·타입·NN 글리프가 모두 있다. 세 스크린숏이 §0.1 규칙으로 기준 이미지와 같다.
//      단계가 바뀌는 프레임에 두 단계가 섞인 프레임이 없다.
// 촬영 조건(acceptance.md §0.1)은 playwright.config.ts(1280×800, DPR 1, reduced motion)와 같다. 글리프는 M4 SDF 아틀라스이고
// 글꼴은 저장소의 시험용 글꼴(Pretendard 부분집합, e2e/fonts)만 쓴다. 기준 이미지는 M4 T-032에서 SDF 글리프로 다시 만들었다.
// 촬영은 그리기 일정 상태 비트(glyphPending 포함)가 모두 꺼진 첫 프레임 뒤에 한다(settle).

const SCENARIOS = [
  { px: 4, band: 'far', name: 'column-4px' },
  { px: 5.5, band: 'middle', name: 'column-middle' },
  { px: 12, band: 'near', name: 'column-12px' },
] as const;

test('AC-ENG-005: 세 단계의 그리기 명령 기록과 스크린숏', async ({ harness }, testInfo) => {
  test.setTimeout(120_000);
  await harness.evaluate(async () => {
    await window.erdHarness.mount({ tables: 1_000 });
    await window.erdHarness.settle();
    await window.erdHarness.waitForFont();
  });
  const results = [];
  for (const s of SCENARIOS) {
    const record = await harness.evaluate(async (px) => {
      const h = window.erdHarness;
      h.columnZoom();
      const v = h.getViewport();
      h.setViewport({ x: v.x, y: v.y, zoom: px / 12 });
      await h.settle();
      return {
        frame: h.lastFrame(),
        glyphs: h.glyphSummary(),
        bits: h.schedulerBits(),
        glError: h.glError(),
      };
    }, s.px);
    // 촬영 시점: 그리기 일정 상태 비트가 모두 꺼진 프레임(glyphPending 포함, acceptance.md §0.1)
    expect(record.bits).toBe(0);
    const shot = await compareWithBaseline(
      await captureEngine(harness),
      'AC-ENG-005',
      s.name,
      testInfo,
    );
    results.push({ ...s, ...record, shot });
  }
  for (const r of results) {
    console.log(
      `[AC-ENG-005] ${r.name} lod=${r.frame.lod} pipelines=${JSON.stringify(r.frame.drawCallsByPipeline)} glyphs=${JSON.stringify(r.glyphs)} diff=${r.shot.differentPixels}/${r.shot.width * r.shot.height} (${(r.shot.ratio * 100).toFixed(4)}%) written=${r.shot.written}`,
    );
    expect(r.glError).toBe(0);
    expect(r.frame.lod).toBe(r.band);
    expect(r.shot.same).toBe(true);
  }
  const [far, middle, near] = results;
  if (!far || !middle || !near) throw new Error('missing scenario');
  // 4px: 상자(멀리 표현: 헤더색 + 키 띠)와 관계선, 글리프는 테이블 이름만(역할 header, 2026-11-20부터)
  expect(far.glyphs.count).toBeGreaterThan(0);
  expect(Object.keys(far.glyphs.roles)).toEqual(['header']);
  expect(far.frame.drawCallsByPipeline).toEqual({ 'table-box': 1, edge: 1, glyph: 1 });
  // 5.5px: 글리프는 모두 헤더 이름, 화면 9px 이상, 행 막대
  expect(Object.keys(middle.glyphs.roles)).toEqual(['header']);
  expect(middle.glyphs.minScreenPx ?? 0).toBeGreaterThanOrEqual(9);
  expect(middle.frame.drawCallsByPipeline.row).toBe(1);
  // 12px: 이름, 타입, NN(표기 개정 T-069: "PK"·"FK" 글자 없음 — PK는 PK 영역 자리, FK는 아이콘)
  expect(Object.keys(near.glyphs.roles).sort()).toEqual(['header', 'name', 'nn', 'type']);
});

test('AC-ENG-005: 3px→13px로 0.5px씩 확대하는 동안 단계가 섞인 프레임이 없다', async ({
  harness,
}) => {
  test.setTimeout(120_000);
  const frames = await harness.evaluate(async () => {
    const h = window.erdHarness;
    await h.mount({ tables: 1_000 });
    await h.settle();
    await h.waitForFont();
    h.columnZoom();
    const v = h.getViewport();
    const out = [];
    for (let px = 3; px <= 13; px += 0.5) {
      h.setViewport({ x: v.x, y: v.y, zoom: px / 12 });
      await h.settle();
      out.push({ px, frame: h.lastFrame(), roles: Object.keys(h.glyphSummary().roles).sort() });
    }
    return out;
  });
  const expectedBand = (px: number) => (px < 4.8 ? 'far' : px < 6 ? 'middle' : 'near');
  let changes = 0;
  for (let k = 0; k < frames.length; k++) {
    const f = frames[k];
    if (!f) continue;
    const band = expectedBand(f.px);
    expect(f.frame.lod, `px=${f.px}`).toBe(band);
    const pipes = f.frame.drawCallsByPipeline;
    if (band === 'far') {
      // 멀리 단계: 행·기호 없음. 글자는 테이블 이름만(역할 header, 2026-11-20부터 — 너무 작은 이름은 그리지 않음)
      expect(pipes.row).toBeUndefined();
      expect(pipes.symbol).toBeUndefined();
      expect(f.roles.every((r) => r === 'header')).toBe(true);
    } else {
      expect(pipes.row).toBe(1);
      expect(pipes.symbol).toBe(1);
      if (band === 'middle') expect(f.roles).toEqual(['header']);
      else expect(f.roles).toContain('name');
    }
    const prev = frames[k - 1];
    if (prev && expectedBand(prev.px) !== band) changes++;
  }
  console.log(`[AC-ENG-005] sweep frames=${frames.length} bandChanges=${changes} mixedFrames=0`);
  expect(changes).toBe(2);
});

// AC-ENG-005 (4)·(5) PK 영역과 아이콘(T-069·T-070, 브라우저 판정은 T-073).
// Given PK 컬럼이 모델 순서 중간에 있는 테이블 Q(모델 순서: 주문번호(PK이면서 FK), 상품번호(FK), 순번(PK), 수량)가 든 데이터
// (test/support/notation-schema.ts)를 컬럼 글자 12px(가까이)과 5.5px(중간)로 띄운 상태
// When 테이블별 행 배치 기록과 기호 인스턴스 기록을 읽고, 12px에서 Q의 표시 행마다 행 세로 가운데를 마우스 아래 요소 찾기로 짚으면
// Then (4) Q의 표시 행 순서는 [주문번호, 순번, 상품번호, 수량](5.5px 행 막대와 12px 행 모두), 모델 순서는 그대로, PK 영역 바탕은 표시 행 0~1,
//      구분선 y = 본문 시작 + 2 × 24(0.5 이내), PK 없는 테이블에는 PK 영역이 없다, 표시 행 k를 짚으면 표시 순서 k번째 컬럼.
//      (5) 순번은 열쇠 하나, 주문번호·상품번호는 사슬 하나씩, 수량은 아이콘 없음. 16 × 16이고 열쇠는 경계 상자 가운데
//      (docs/pk-icon.svg를 2/3로 줄인 열쇠: y (7.25 − 4.4 − 1.15) × 2/3 ~ (20.5 + 1.15) × 2/3, symbol-layout.ts KEY_TOP·KEY_BOTTOM),
//      사슬은 y 8이 행 세로 가운데와 0.5 이내.
const Q_DISPLAY = ['Q.order_no', 'Q.seq', 'Q.product_no', 'Q.qty'];
const Q_MODEL = ['Q.order_no', 'Q.product_no', 'Q.seq', 'Q.qty'];

test('AC-ENG-005 (4)·(5): PK 영역·표시 순서·마우스 아래 컬럼·아이콘(테이블 Q)', async ({
  harness,
}) => {
  const shot = await harness.evaluate(async () => {
    const h = window.erdHarness;
    await h.mount({ tables: 0, fixture: 'notation' });
    h.setViewport({ x: 0, y: 0, zoom: 1 });
    await h.waitForFont();
    await h.settle();
    const q = h.tableRect('Q');
    const area = h.tableRows('Q')?.pkArea;
    if (!q || !area) throw new Error('no Q');
    // 구분선 띠를 재는 점: Q 오른쪽 끝에서 5 안쪽(NN 글자 오른쪽, 테두리·행 안쪽 여백 밖)
    return {
      at: h.worldToClient(q.x + q.w - 5, area.dividerY),
      zoom: h.getViewport().zoom,
      bits: h.schedulerBits(),
    };
  });
  // (4) 구분선 측정(T-083): 행 배치 기록의 구분선 y(띠의 아래 끝)에서 위로 1 화면 px가 pkArea.divider 색이고,
  // 그 위 픽셀은 PK 영역 바탕(pkArea.fill), 아래(다음 행) 픽셀은 구분선 색이 아니다 — 띠가 마지막 PK 행 사각형 안 맨 아래 1 화면 px
  expect(shot.bits).toBe(0);
  expect(shot.zoom).toBe(1);
  const image = decodePng(await captureEngine(harness));
  const px = (x: number, y: number) => {
    const k = (y * image.width + x) * 4;
    return [image.data[k], image.data[k + 1], image.data[k + 2]] as number[];
  };
  const to255 = (rgb: readonly number[]) => rgb.map((v) => Math.round(v * 255));
  const near8 = (a: readonly number[], b: readonly number[]) =>
    a.every((v, i) => Math.abs(v - (b[i] as number)) <= 8);
  const col = Math.floor(shot.at.x);
  const band = Math.round(shot.at.y) - 1;
  const divider = to255(LIGHT_THEME.pkAreaDivider);
  console.log(
    `[AC-ENG-005] divider y=${shot.at.y} band row=${band} pixels above/band/below=${JSON.stringify([px(col, band - 1), px(col, band), px(col, band + 1)])}`,
  );
  expect(Number.isInteger(shot.at.y)).toBe(true);
  expect(near8(px(col, band), divider), 'divider band').toBe(true);
  expect(near8(px(col, band - 1), to255(LIGHT_THEME.pkAreaFill)), 'pk fill above').toBe(true);
  expect(near8(px(col, band + 1), divider), 'next row is not divider').toBe(false);

  const state = await harness.evaluate(async () => {
    const h = window.erdHarness;
    const q = h.tableRect('Q');
    if (!q) throw new Error('no Q');
    const near = h.tableRows('Q');
    const log = h.tableRows('log');
    const hits = [0, 1, 2, 3].map((k) => h.hitTest(q.x + 40, q.y + 30 + k * 24 + 12));
    const icons = h.symbols().filter((s) => s.role === 'column' && s.owner.startsWith('Q.'));
    const model = (
      JSON.parse(h.modelJson()) as { tables: { id: string; columns: { id: string }[] }[] }
    ).tables
      .find((t) => t.id === 'Q')
      ?.columns.map((c) => c.id);
    const lod12 = h.lastFrame().lod;
    h.setViewport({ x: 0, y: 0, zoom: 5.5 / 12 });
    await h.settle();
    return {
      q,
      near,
      log,
      hits,
      icons,
      model,
      lod12,
      lodMiddle: h.lastFrame().lod,
      middle: h.tableRows('Q'),
      bits: h.schedulerBits(),
      glError: h.glError(),
    };
  });
  expect(state.bits).toBe(0);
  expect(state.glError).toBe(0);
  expect([state.lod12, state.lodMiddle]).toEqual(['near', 'middle']);
  // (4) 표시 순서·모델 순서
  expect(state.near?.columns).toEqual(Q_DISPLAY);
  expect(state.middle?.columns).toEqual(Q_DISPLAY);
  expect(state.model).toEqual(Q_MODEL);
  // (4) PK 영역: 바탕이 표시 행 0~1, 구분선 y = 본문 시작 + 2 × 24
  const body = state.q.y + 30;
  expect(state.near?.pkArea?.y).toBe(body);
  expect(state.near?.pkArea?.h).toBe(2 * 24);
  expect(Math.abs((state.near?.pkArea?.dividerY ?? NaN) - (body + 2 * 24))).toBeLessThanOrEqual(
    0.5,
  );
  expect(state.log?.pkArea).toBeNull();
  // (4) 표시 행 k를 짚으면 표시 순서 k번째 컬럼
  expect(state.hits).toEqual(
    Q_DISPLAY.map((columnId) => ({ kind: 'column', tableId: 'Q', columnId })),
  );
  // (5) 아이콘
  const iconsOf = (id: string) => state.icons.filter((s) => s.owner === id);
  expect(iconsOf('Q.seq').map((s) => s.kind)).toEqual(['key']);
  expect(iconsOf('Q.order_no').map((s) => s.kind)).toEqual(['chain']);
  expect(iconsOf('Q.product_no').map((s) => s.kind)).toEqual(['chain']);
  expect(iconsOf('Q.qty')).toHaveLength(0);
  for (const s of state.icons) {
    expect([s.w, s.h]).toEqual([16, 16]);
    const row = Q_DISPLAY.indexOf(s.owner);
    const center = body + row * 24 + 12;
    const anchor = s.kind === 'key' ? ((7.25 - 4.4 - 1.15 + (20.5 + 1.15)) * 2) / 3 / 2 : 8;
    expect(Math.abs(s.y + anchor - center), `${s.owner} ${s.kind}`).toBeLessThanOrEqual(0.5);
  }
  console.log(
    `[AC-ENG-005] Q rows=${state.near?.columns.join(',')} pkArea=${JSON.stringify(state.near?.pkArea)} icons=${state.icons.map((s) => `${s.owner}:${s.kind}`).join(',')}`,
  );
});
