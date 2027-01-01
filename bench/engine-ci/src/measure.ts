// CI 대리 지표 측정 (SPEC-ENGINE-001 T-065, design.md §9.2). collect.ts(기준선 갱신)와 check.ts(CI 비교)가 함께 쓴다.
// 엔진 시험 페이지(packages/core/e2e/support, 계측 래퍼 켬)를 버전 고정 Chromium + SwiftShader로 열고 두 묶음을 잰다.
//   1. 한 프레임 시나리오(M1~M6 기준선 그대로): 데이터 1,000·5,000·10,000개의 전체 보기·중간·컬럼·반복·드래그·편집 한 프레임씩.
//   2. M8 여러 프레임 시나리오(scenarios.ts): 전체 보기 패닝, 확대 상태 패닝, 확대·축소 반복, 테이블 드래그, 불러오기,
//      자동 배치 중 패닝. 측정 구간만 CDP CPU 4배 감속을 걸고 CPU 프레임 시간 p95와 불러오기 시간을 낸다.
// 결정적 지표는 여러 프레임 시나리오에서 측정 구간 프레임의 합이다(그리기 호출 +1 같은 회귀가 프레임 수만큼 드러난다).
import { cpus, arch, platform } from 'node:os';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium, type Page } from 'playwright-core';
import {
  CROSS_ORIGIN_ISOLATION,
  buildSite,
  serveStatic,
} from '../../../packages/core/e2e/support/site.js';
import type {
  BenchRegression,
  FrameSummary,
} from '../../../packages/core/e2e/support/harness-types.js';
import '../../../packages/core/e2e/support/harness-types.js';
import { percentile } from '../../engine-device/src/metrics.js';
import { toBaselineEntry, type BaselineEntry } from './baseline.js';
import { environmentKey, type RunResult, type TimingEntry } from './compare.js';
import { SCENARIOS, type ScenarioName, type ScenarioRaw } from './scenarios.js';

/** 한 프레임 시나리오의 데이터 크기(M1~M6 기준선) */
const SINGLE_FRAME_TABLES = [1_000, 5_000, 10_000] as const;
/** 한 프레임 시나리오 이름(데이터마다, 잰 차례). 그림자 켬(columnShadow)은 1,000개에서만 잰다(T-081, design.md §9.2) */
const SINGLE_FRAME_NAMES = ['fit', 'middle', 'column', 'columnRepeat', 'drag', 'edit'] as const;
const SHADOW_TABLES = 1_000;

/** 한 프레임 시나리오 이름 전체(기준선 항목 이름, 잰 차례) */
export function singleFrameScenarios(): string[] {
  return SINGLE_FRAME_TABLES.flatMap((n) =>
    SINGLE_FRAME_NAMES.flatMap((name) => [
      `tables-${n}/${name}`,
      ...(name === 'columnRepeat' && n === SHADOW_TABLES ? [`tables-${n}/columnShadow`] : []),
    ]),
  );
}
/** M8 여러 프레임 시나리오의 데이터 크기(기준 기기 측정과 같은 가장 큰 데이터) */
export const SCENARIO_TABLES = 10_000;
/**
 * 여러 프레임 시나리오의 측정 걸음 수(한 주기 = 기준 기기 키트의 한 주기 240). p95 = 정렬한 값의 228번째(위로 12개).
 * M8a 후속(2026-11-09, 사용자 결정 "측정 걸음 늘리기"): 60걸음에서는 p95 위로 값이 3개뿐이라 1 ms 남짓한 tableDrag의 p95가
 * +25% 띠를 넘나들었다. 허용 오차는 그대로 두고 표본을 늘린다. 이 값을 바꾸면 결정적 지표(구간 합)도 바뀌어 두 환경 기준선을 다시 잰다
 */
export const SCENARIO_FRAMES = 240;
/**
 * SPEC-PLUGIN-002 M3 장식 장면(design.md §6.4, AC-PLG2-014): 데이터 5,000·10,000개 × 장식 없음(plain)·열 번째 컬럼마다 장식(decorated).
 * 모두 panColumn 움직임 SCENARIO_FRAMES걸음이다. 같은 실행 안 비율(decorated p95 / plain p95)은 check.ts가 본다
 */
export const DECOR_SIZES = [5_000, 10_000] as const;
export const DECOR_SCENARIOS: readonly string[] = DECOR_SIZES.flatMap((n) => [
  `decor-${n}/plain`,
  `decor-${n}/decorated`,
]);
/** design.md §9.2 CDP CPU 감속 배수 */
export const CPU_THROTTLING_RATE = 4;

export interface MeasureOptions {
  /** 여러 프레임 시나리오를 몇 번 잴지(시간 지표는 그 중앙값) */
  readonly runs: number;
  /** false면 CPU 감속과 시간 지표 없이 결정적 지표만 잰다 */
  readonly timing: boolean;
  readonly regression?: BenchRegression;
  readonly log?: (line: string) => void;
}

export interface MeasureEnvironment {
  readonly chromium: string;
  readonly renderer: string;
  readonly platform: string;
  readonly arch: string;
  readonly cpu: string;
  readonly cpus: number;
  readonly node: string;
  readonly viewport: string;
  readonly cpuThrottlingRate: number;
  readonly scenarioTables: number;
  readonly scenarioFrames: number;
}

export interface Measurement {
  readonly environment: MeasureEnvironment;
  readonly envKey: string;
  /** 한 프레임 시나리오(첫 실행에서 한 번만 잰다) */
  readonly singleFrame: BaselineEntry[];
  /** 여러 프레임 시나리오, 실행별 */
  readonly runs: RunResult[];
}

const siteDir = fileURLToPath(new URL('../out/site/', import.meta.url));
const scenariosEntry = fileURLToPath(new URL('./scenarios.ts', import.meta.url));

const sum = (frames: readonly FrameSummary[], pick: (f: FrameSummary) => number): number =>
  frames.reduce((acc, f) => acc + pick(f), 0);

const sumMaps = (
  frames: readonly FrameSummary[],
  pick: (f: FrameSummary) => Readonly<Record<string, number>>,
): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const f of frames) for (const [k, v] of Object.entries(pick(f))) out[k] = (out[k] ?? 0) + v;
  return out;
};

/** 여러 프레임의 합을 기준선 항목으로 만든다 */
export function sumEntry(scenario: string, frames: readonly FrameSummary[]): BaselineEntry {
  const merged = toBaselineEntry(scenario, {
    drawCalls: sum(frames, (f) => f.drawCalls),
    instances: sum(frames, (f) => f.instances),
    uploadBytes: sum(frames, (f) => f.uploadBytes),
    glyphsGenerated: sum(frames, (f) => f.glyphsGenerated),
    drawCallsByPipeline: sumMaps(frames, (f) => f.drawCallsByPipeline),
    instancesByPipeline: sumMaps(frames, (f) => f.instancesByPipeline),
  });
  const { scenario: name, ...metrics } = merged;
  return { scenario: name, frames: frames.length, ...metrics };
}

async function singleFrameEntries(
  page: Page,
  regression: BenchRegression | undefined,
): Promise<BaselineEntry[]> {
  const entries: BaselineEntry[] = [];
  for (const tables of SINGLE_FRAME_TABLES) {
    const frames = await page
      .evaluate(
        async ({ n, regression: r, shadow }) => {
          const SUBJECT = 'ac007_subject';
          const h = window.erdHarness;
          const budget = Number.POSITIVE_INFINITY;
          const extra = r ? { regression: r } : {};
          await h.mount({ tables: n, glyphBudgetMs: budget, preloadFont: true, ...extra });
          await h.waitForFont();
          await h.waitForWebFont(); // T-082: 끝 상태(web)까지 — 늦은 글꼴 도착이 settle 뒤에 깨우지 않게
          await h.settle();
          // fit = 마운트 첫 프레임(멀리 단계라 글자가 없다). 글꼴 도착 알림이 깨운 뒤 프레임은 업로드가 없어 쓰지 않는다
          const fit = h.frames()[0] as FrameSummary;
          h.setZoom(5.5 / 12);
          await h.nextFrame();
          const middle = h.lastFrame();
          h.columnZoom();
          await h.nextFrame();
          const column = h.lastFrame();
          h.setViewport(h.getViewport());
          await h.nextFrame();
          const columnRepeat = h.lastFrame();
          // T-081: 같은 컬럼 수준 확대에서 그림자를 켠 한 프레임(그림자 켬 경로 감시, 1,000개만)
          let columnShadow: FrameSummary | undefined;
          if (shadow) {
            if (!h.setView({ tableShadow: true })) throw new Error('setView tableShadow rejected');
            await h.nextFrame();
            columnShadow = h.lastFrame();
          }
          // M3: 드래그 한 프레임(이동 경로 직접 구동, AC-ENG-007 대상 테이블)과 속성 편집 한 프레임
          await h.mount({
            tables: n,
            dragSubject: true,
            glyphBudgetMs: budget,
            preloadFont: true,
            ...extra,
          });
          await h.waitForFont();
          await h.waitForWebFont(); // T-082: 끝 상태(web)까지 — 늦은 글꼴 도착이 settle 뒤에 깨우지 않게
          await h.settle();
          h.zoomToTable(SUBJECT);
          await h.nextFrame();
          const rect = h.tableRect(SUBJECT);
          if (!rect) throw new Error('no drag subject');
          h.moveTable(SUBJECT, rect.x + 10, rect.y + 4);
          await h.nextFrame();
          const drag = h.lastFrame();
          h.execute({
            type: 'updateColumn',
            tableId: SUBJECT,
            columnId: `${SUBJECT}.fk_1`,
            set: { logicalName: '편집' },
          });
          await h.nextFrame();
          const edit = h.lastFrame();
          h.release();
          return {
            fit,
            middle,
            column,
            columnRepeat,
            ...(columnShadow ? { columnShadow } : {}),
            drag,
            edit,
          } as Record<string, FrameSummary>;
        },
        { n: tables, regression, shadow: tables === SHADOW_TABLES },
      )
      .catch((error: unknown) => {
        // 진단(T-082): 어느 데이터의 한 프레임 시나리오에서 멈췄는지 알린다
        throw new Error(`single-frame tables-${tables}: ${(error as Error).message}`);
      });
    for (const [name, frame] of Object.entries(frames))
      entries.push(toBaselineEntry(`tables-${tables}/${name}`, frame));
  }
  return entries;
}

async function scenarioRun(
  page: Page,
  setRate: (rate: number) => Promise<void>,
  options: MeasureOptions,
): Promise<RunResult> {
  const entries: BaselineEntry[] = [];
  const timing: Record<string, TimingEntry> = {};
  const one = async (
    scenario: string,
    name: ScenarioName,
    tables: number,
    decorate: boolean,
  ): Promise<void> => {
    const frames = name === 'load' ? 1 : SCENARIO_FRAMES;
    await page
      .evaluate(({ name: s, opts }) => window.erdBench.prepare(s, opts), {
        name,
        opts: {
          tables,
          frames,
          ...(options.regression ? { regression: options.regression } : {}),
          ...(decorate ? { decorate: 'every-10th' as const } : {}),
        },
      })
      .catch((error: unknown) => {
        // 진단(T-082): 어느 시나리오 준비에서 멈췄는지 알린다
        throw new Error(`${scenario} prepare: ${(error as Error).message}`);
      });
    if (options.timing) await setRate(CPU_THROTTLING_RATE);
    let raw: ScenarioRaw;
    try {
      raw = await page
        .evaluate((s: ScenarioName) => window.erdBench.run(s), name)
        .catch((error: unknown) => {
          throw new Error(`${scenario} run: ${(error as Error).message}`);
        });
    } finally {
      if (options.timing) await setRate(1);
    }
    entries.push(sumEntry(scenario, raw.frames));
    if (options.timing)
      timing[scenario] =
        raw.loadMs === undefined ? { cpuP95Ms: percentile(raw.cpuMs, 95) } : { loadMs: raw.loadMs };
    options.log?.(
      `  ${scenario}: ${raw.frames.length} frames` +
        (options.timing
          ? raw.loadMs === undefined
            ? `, cpu p95 ${percentile(raw.cpuMs, 95).toFixed(2)} ms`
            : `, load ${raw.loadMs.toFixed(1)} ms`
          : ''),
    );
  };
  for (const name of SCENARIOS)
    await one(`tables-${SCENARIO_TABLES}/${name}`, name, SCENARIO_TABLES, false);
  // SPEC-PLUGIN-002 M3(design.md §6.4): 장식 장면 — 기존 항목 뒤에, panColumn 움직임으로 장식 없음·있음을 크기마다 잰다
  for (const item of DECOR_SCENARIOS) {
    const [size, variant] = item.slice('decor-'.length).split('/') as [string, string];
    await one(item, 'panColumn', Number(size), variant === 'decorated');
  }
  await page.evaluate(() => window.erdHarness.release());
  return { entries, timing: options.timing ? timing : null };
}

// @MX:NOTE: [AUTO] 측정 순서: 한 프레임 시나리오(감속 없음, 한 번) → 여러 프레임 시나리오 × runs(측정 구간만 CPU 4배 감속).
// 결정적 지표가 실행마다 다르면 compare.ts aggregateRuns가 오류로 멈춘다(결정적이지 않은 시나리오는 기준선이 될 수 없다).
/** 버전 고정 Chromium + SwiftShader로 대리 지표를 잰다 */
export async function measure(options: MeasureOptions): Promise<Measurement> {
  await buildSite(siteDir);
  await build({
    entryPoints: [scenariosEntry],
    outfile: `${siteDir}bench.js`,
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: 'es2022',
    logLevel: 'silent',
  });
  const { server, url } = await serveStatic(siteDir, { headers: CROSS_ORIGIN_ISOLATION });
  const browser = await chromium.launch({
    headless: true,
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'],
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 1,
    });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url);
    await page.waitForFunction(() => 'erdHarness' in window);
    await page.addScriptTag({ url: 'bench.js' });
    await page.waitForFunction(() => 'erdBench' in window);
    // CPU 프레임 시간은 5 µs 해상도 타이머가 있어야 1~5 ms 프레임을 가른다(격리되지 않으면 100 µs로 뭉개진다)
    if (!(await page.evaluate(() => window.crossOriginIsolated)))
      throw new Error(
        'bench page is not cross-origin isolated (performance.now() would be coarsened)',
      );
    const cdp = await page.context().newCDPSession(page);
    const setRate = async (rate: number): Promise<void> => {
      await cdp.send('Emulation.setCPUThrottlingRate', { rate });
    };
    options.log?.('single-frame scenarios (1,000 / 5,000 / 10,000 tables)');
    const singleFrame = await singleFrameEntries(page, options.regression);
    const names = singleFrame.map((e) => e.scenario).join(', ');
    if (names !== singleFrameScenarios().join(', '))
      throw new Error(`single-frame scenarios measured [${names}] differ from the list`);
    const runs: RunResult[] = [];
    for (let r = 1; r <= options.runs; r++) {
      options.log?.(
        `run ${r}/${options.runs}: ${SCENARIOS.length} scenarios, ${SCENARIO_TABLES} tables` +
          (options.timing ? `, CPU throttling x${CPU_THROTTLING_RATE}` : ', deterministic only'),
      );
      runs.push(await scenarioRun(page, setRate, options));
    }
    if (errors.length > 0) throw new Error(`page errors: ${errors.join(' | ')}`);
    const info = await page.evaluate(() => window.erdHarness.rendererInfo());
    const cpu = cpus();
    return {
      environment: {
        chromium: browser.version(),
        renderer: info.renderer,
        platform: platform(),
        arch: arch(),
        cpu: cpu[0]?.model.trim() ?? 'unknown',
        cpus: cpu.length,
        node: process.version,
        viewport: '1280x800@1',
        cpuThrottlingRate: CPU_THROTTLING_RATE,
        scenarioTables: SCENARIO_TABLES,
        scenarioFrames: SCENARIO_FRAMES,
      },
      envKey: environmentKey(platform(), arch()),
      singleFrame,
      runs,
    };
  } finally {
    await browser.close();
    await new Promise<void>((r) => server.close(() => r()));
  }
}
