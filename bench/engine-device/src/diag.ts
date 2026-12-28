// 기준 기기 측정 진단 묶음 (SPEC-ENGINE-001 T-067, M8). kit.ts가 개발 빌드 설정(__ERD_DEV__ = true)으로 따로 묶어 diag.js로 내준다.
// 판정 시나리오(page.ts, 배포 빌드)가 끝난 뒤 측정 페이지가 동적으로 불러온다. 엔진 내부 연결이 있어야 재는 두 가지만 둔다.
//  1. 멀리 단계 관계선 상한(design.md §3.3, 시작값 2,000을 M8 측정 뒤 5,000으로 정함, T-084): 내부 옵션 farEdgeCap으로 그린 상태·숨긴 상태를 만들고,
//     공간 인덱스로 화면과 겹친 멀리 선분 수를 센다. GL 계측 래퍼는 씌우지 않는다(프레임 시간을 바꾸지 않게).
//  2. AC-ENG-006 (a) 재판정: packages/core/e2e/glyph.spec.ts (a)와 같은 절차를 GL 계측 래퍼의 프레임 기록(글리프 생성 시간)으로 잰다.
//  3. 깊이 버퍼 비트 수(M9 T-097): GL 계측 기록의 읽은 DEPTH_BITS와 쓴 B_eff.
import type { Schema } from '@erd-js/core';
import {
  createErd,
  type EditorInternals,
  type InternalCreateErdOptions,
} from '../../../packages/core/src/editor/create-erd.js';
import { DEFAULT_FALLBACK_FONT } from '../../../packages/core/src/render/glyph-atlas/fonts.js';
import { createGLRecorder } from '../../../packages/core/src/render/instrumentation.js';
import { COLUMN_TEXT_PX, FAR_EDGE_CAP, LOD_BANDS } from '../../../packages/core/src/render/lod.js';
import {
  GLYPH_POSITION_COUNT,
  expectedGlyphChars,
  glyphPosition,
  glyphSchema,
} from '../../../packages/core/test/support/glyph-schema.js';
import { nextFrame, runFrames, waitFrames, type Viewport } from './frames.js';
import type { CapPoint, FarEdgeSweep, FrameStats, GlyphVisit } from './metrics.js';

export interface DiagOptions {
  readonly container: HTMLElement;
  readonly schema: Schema;
  /** 지점마다 잴 프레임 수와 앞에서 버리는 준비 프레임 수 */
  readonly frames: number;
  readonly warmup: number;
  /** 화면을 바꾼 뒤 기다리는 프레임 수 */
  readonly settle: number;
  /** 비교할 상한 후보 */
  readonly caps: readonly number[];
  /** 멀리 단계 배율 지점 수 */
  readonly zoomSteps: number;
  readonly progress: (label: string) => void;
}

/** 웹 글꼴 이름(측정 페이지 @font-face). 글리프 기록의 글꼴 문자열 = '"Pretendard", <대체 글꼴>' */
const WEB_FAMILY = 'Pretendard';
/** 프레임당 글리프 생성 예산(AC-ENG-006 (a)) */
export const GLYPH_LIMIT_MS = 4;
/** AC-ENG-006 브라우저 시험의 화면 크기(CSS px) */
const GLYPH_VIEW = { width: 1280, height: 800 } as const;

function mount(
  container: HTMLElement,
  options: InternalCreateErdOptions,
): { editor: ReturnType<typeof createErd>; internals: EditorInternals } {
  let internals: EditorInternals | undefined;
  const editor = createErd(container, {
    ...options,
    onInternals: (value) => {
      internals = value;
    },
  } as InternalCreateErdOptions);
  if (!internals) throw new Error('diag: onInternals was not called (dev build expected)');
  return { editor, internals };
}

/** 전체 보기 배율부터 멀리 단계 끝(컬럼 글자 5px 바로 아래)까지 로그 간격 배율 n개 */
export function farZoomLadder(fitZoom: number, steps: number): number[] {
  const top = (0.95 * LOD_BANDS.middleFromPx) / COLUMN_TEXT_PX;
  const low = Math.min(fitZoom, top);
  if (steps <= 1) return [low];
  return Array.from({ length: steps }, (_, i) => low * (top / low) ** (i / (steps - 1)));
}

/** 가운데 후보로 볼 테이블 간격(10,000개면 100개 후보) */
const CENTER_SAMPLE_STEP = 100;

/**
 * 가장 나쁜 경우를 재려고, 표본 테이블 위치 가운데 그 배율에서 화면과 겹친 멀리 선분이 가장 많은 자리를 고른다
 * (전체 보기 가운데는 배치에 따라 빈 곳일 수 있다)
 */
function densestCenter(
  schema: Schema,
  zoom: number,
  count: (center: { x: number; y: number }, zoom: number) => number,
): { x: number; y: number } {
  let best = { x: 0, y: 0 };
  let most = -1;
  for (let i = 0; i < schema.tables.length; i += CENTER_SAMPLE_STEP) {
    const p = schema.tables[i]?.position;
    if (!p) continue;
    const n = count(p, zoom);
    if (n > most) {
      most = n;
      best = { x: p.x, y: p.y };
    }
  }
  return best;
}

/** 패닝 폭(화면 너비 비율). 선 수가 크게 오가지 않게 작게 둔다 */
const PAN_FRACTION = 0.05;

/** 멀리 단계 관계선 상한 조정 자료: 배율 지점마다 그린 상태(상한 없음)·숨긴 상태(상한 0) 패닝 */
export async function runFarEdgeSweep(o: DiagOptions): Promise<FarEdgeSweep> {
  const w = o.container.clientWidth;
  const h = o.container.clientHeight;
  const viewAt = (center: { x: number; y: number }, zoom: number, i: number): Viewport => {
    const dx = (w / zoom) * PAN_FRACTION * Math.sin((2 * Math.PI * i) / 240);
    return { x: center.x - w / 2 / zoom + dx, y: center.y - h / 2 / zoom, zoom };
  };
  /** 배율 지점들의 화면 가운데(두 상태가 같은 자리를 잰다). 처음 잴 때 관계선이 가장 빽빽한 자리로 정한다 */
  let center: { x: number; y: number } | null = null;
  const measure = async (cap: number, label: string, zooms: number[] | null) => {
    const { editor, internals } = mount(o.container, { schema: o.schema, farEdgeCap: cap });
    editor.fitAll();
    await waitFrames(o.settle);
    const fit = editor.getViewport();
    const ladder = zooms ?? farZoomLadder(fit.zoom, o.zoomSteps);
    /** 화면과 겹친 멀리 선분 수(렌더러와 같은 넓힘: 선 굵기 1px 절반) */
    const countAt = (v: Viewport): number => {
      const m = 0.5 / v.zoom;
      return internals.index.edges.lines.count(
        v.x - m,
        v.y - m,
        v.x + w / v.zoom + m,
        v.y + h / v.zoom + m,
        Number.MAX_SAFE_INTEGER,
      );
    };
    const c = (center ??= densestCenter(
      o.schema,
      ladder[Math.floor(ladder.length / 2)] ?? fit.zoom,
      (p, z) => countAt(viewAt(p, z, 0)),
    ));
    const out: { zoom: number; stats: FrameStats; min: number; max: number }[] = [];
    for (const [k, zoom] of ladder.entries()) {
      o.progress(`${label} — 배율 ${k + 1}/${ladder.length}`);
      // 패닝 한 주기의 여러 자리에서 센다
      let min = Number.POSITIVE_INFINITY;
      let max = 0;
      for (let i = 0; i < 240; i += 30) {
        const n = countAt(viewAt(c, zoom, i));
        min = Math.min(min, n);
        max = Math.max(max, n);
      }
      editor.setViewport(viewAt(c, zoom, 0));
      await waitFrames(o.settle);
      const stats = await runFrames(o.frames, o.warmup, (i) =>
        editor.setViewport(viewAt(c, zoom, i)),
      );
      out.push({ zoom, stats, min, max });
    }
    editor.release();
    return { ladder, out };
  };
  const drawn = await measure(Number.MAX_SAFE_INTEGER, '관계선 상한 — 그림', null);
  const hidden = await measure(0, '관계선 상한 — 숨김', drawn.ladder);
  const points: CapPoint[] = drawn.out.map((d, i) => ({
    zoom: d.zoom,
    edgesMin: d.min,
    edgesMax: d.max,
    drawn: d.stats,
    hidden: (hidden.out[i] as (typeof hidden.out)[number]).stats,
  }));
  return { currentCap: FAR_EDGE_CAP, caps: o.caps, points };
}

/**
 * 깊이 버퍼 비트 수(M9 T-097, design.md §3.7): GL 계측 래퍼를 씌운 에디터를 잠깐 붙여, 렌더러가 초기화 때 한 번 읽은
 * DEPTH_BITS와 깊이 계산에 쓴 B_eff를 계측 기록에서 읽는다. 판정 묶음(배포 빌드)에는 계측 래퍼가 없어 여기서 잰다
 */
export async function readDepthBits(
  o: Pick<DiagOptions, 'container' | 'schema'>,
): Promise<{ read: number; effective: number }> {
  const recorder = createGLRecorder({ maxFrames: 16, now: () => performance.now() });
  const { editor } = mount(o.container, { schema: o.schema, instrumentation: recorder });
  try {
    await waitFrames(2);
    const bits = recorder.depthBits;
    if (!bits) throw new Error('depth bits were not recorded (renderer did not initialise)');
    return { read: bits.read, effective: bits.effective };
  } finally {
    editor.release();
  }
}

/** scheduler 상태 비트가 꺼질 때까지 프레임을 돈다(글리프 생성이 끝남). 끝나지 않으면 오류 */
async function settleBits(internals: EditorInternals, maxFrames = 3_000): Promise<void> {
  let frames = 0;
  while (internals.scheduler.bits !== 0 && frames < maxFrames) {
    await nextFrame();
    frames++;
  }
  await nextFrame();
  if (internals.scheduler.bits !== 0)
    throw new Error(`glyph visit did not settle in ${frames} frames`);
}

/** AC-ENG-006 (a): P1~P6을 차례로 방문해 프레임마다 글리프 생성 시간·생성 수·글꼴과 그린 글자 집합을 모은다 */
export async function runGlyphBudget(
  o: Pick<DiagOptions, 'container' | 'progress'>,
): Promise<{ limitMs: number; visits: GlyphVisit[] }> {
  // 브라우저 시험(packages/core playwright.config.ts)과 같은 1280×800 CSS px 캔버스. 한 위치의 묶음이 화면에 다 들어가야 누락 판정이 맞다
  const box = document.createElement('div');
  box.style.cssText = `position:fixed;left:0;top:0;width:${GLYPH_VIEW.width}px;height:${GLYPH_VIEW.height}px`;
  o.container.appendChild(box);
  const recorder = createGLRecorder({ maxFrames: 20_000, now: () => performance.now() });
  const { editor, internals } = mount(box, {
    schema: glyphSchema(),
    instrumentation: recorder,
    fonts: { webFonts: [WEB_FAMILY] },
  });
  const webFont = `"${WEB_FAMILY}", ${DEFAULT_FALLBACK_FONT}`;
  const start = performance.now();
  while (internals.fontState() !== 'web') {
    if (performance.now() - start > 20_000)
      throw new Error(`web font not loaded (${internals.fontState()})`);
    await new Promise((r) => setTimeout(r, 10));
  }
  await settleBits(internals);
  const visits: GlyphVisit[] = [];
  for (let k = 1; k <= GLYPH_POSITION_COUNT; k++) {
    o.progress(`AC-ENG-006 (a) — P${k}/${GLYPH_POSITION_COUNT}`);
    const from = (recorder.frames.at(-1)?.index ?? 0) + 1;
    editor.setViewport(glyphPosition(k));
    await settleBits(internals);
    const timeline = recorder.frames.filter((f) => f.index >= from);
    const drawnChars = new Set<string>();
    const g = internals.renderData.glyphs;
    for (let i = 0; i < g.count; i++) if (!g.blankAt(i)) drawnChars.add(g.charAt(i));
    const expected = expectedGlyphChars(k);
    let missing = 0;
    for (const ch of expected) if (!drawnChars.has(ch)) missing++;
    visits.push({
      position: k,
      visible: expected.size,
      drawn: drawnChars.size,
      missing,
      generated: timeline.reduce((n, f) => n + f.glyphsGenerated.length, 0),
      genFrames: timeline.filter((f) => f.glyphsGenerated.length > 0).length,
      maxGenMs: Math.max(0, ...timeline.map((f) => f.glyphGenMs)),
      overBudgetFrames: timeline.filter((f) => f.glyphGenMs > GLYPH_LIMIT_MS).length,
      nonWebFontGlyphs: timeline.reduce(
        (n, f) => n + f.glyphsGenerated.filter((x) => x.font !== webFont).length,
        0,
      ),
    });
  }
  editor.release();
  box.remove();
  return { limitMs: GLYPH_LIMIT_MS, visits };
}
