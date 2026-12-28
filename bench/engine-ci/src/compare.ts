// CI 대리 지표 허용 오차 비교 (SPEC-ENGINE-001 T-066, REQ-ENG-023, AC-ENG-023, design.md §9.2).
// 순수 함수만 둔다. 측정(브라우저)은 collect.ts, 명령 진입점은 check.ts다.
import { DETERMINISTIC_METRICS, type BaselineEntry } from './baseline.js';

// @MX:ANCHOR: [AUTO] 허용 오차 — design.md §9.2·AC-ENG-023의 값을 그대로 옮긴 것이다. 넓히려면 SPEC 갱신(manager-spec)을 거친다
// @MX:REASON: 이 값이 CI 회귀 감시의 합격선이다. 여기서 바꾸면 SPEC과 어긋난 채로 회귀가 통과한다
export const TOLERANCE = { deterministic: 0, cpuP95Ms: 0.25, loadMs: 0.25 } as const;

export type TimingMetric = 'cpuP95Ms' | 'loadMs';
const TIMING_METRICS: readonly TimingMetric[] = ['cpuP95Ms', 'loadMs'];

/** 시나리오 하나의 시간 지표(ms). 패닝 같은 반복 시나리오는 cpuP95Ms, 불러오기는 loadMs */
export interface TimingEntry {
  readonly cpuP95Ms?: number;
  readonly loadMs?: number;
}

/** 한 환경에서 잰 시간 기준선 */
export interface TimingBaseline {
  /** 중앙값을 낸 실행 수 */
  readonly runs: number;
  readonly scenarios: Readonly<Record<string, TimingEntry>>;
}

/**
 * 한 환경(플랫폼-아키텍처)의 기준선. 결정적 지표도 플랫폼마다 조금 다르므로(글자 폭 측정 → 내용 맞춤 크기 → 보이는 요소 수)
 * 환경마다 따로 둔다. timing이 없으면 그 환경에서는 시간 기준선을 아직 재지 않은 것이다
 */
export interface EnvironmentBaseline {
  readonly environment: Readonly<Record<string, string | number>>;
  readonly entries: readonly BaselineEntry[];
  readonly timing?: TimingBaseline;
}

/** baseline.json에서 비교에 쓰는 부분: 환경 열쇠(environmentKey) → 그 환경의 기준선 */
export interface BaselineFile {
  readonly environments: Readonly<Record<string, EnvironmentBaseline>>;
}

/** 측정 한 번(또는 여러 번을 묶은 것). timing이 null이면 결정적 지표만 잰 것이다 */
export interface RunResult {
  readonly entries: readonly BaselineEntry[];
  readonly timing: Readonly<Record<string, TimingEntry>> | null;
}

export interface Finding {
  readonly scenario: string;
  readonly metric: string;
  readonly baseline: number | null;
  readonly current: number | null;
  /** 시간 지표의 상한(기준선 × 1.25) */
  readonly limit?: number;
  /**
   * changed: 결정적 지표가 기준선과 다름(허용 오차 0) · regression: 시간 지표가 상한을 넘음 · missing: 기준선에 있는데 측정에 없음 ·
   * unexpected: 측정에 있는데 기준선에 없음 · no-baseline: 이 환경의 기준선이 없음 · no-timing-baseline: 이 환경의 시간 기준선이 없음
   */
  readonly kind:
    'changed' | 'regression' | 'missing' | 'unexpected' | 'no-baseline' | 'no-timing-baseline';
}

export interface CompareResult {
  readonly ok: boolean;
  readonly failures: Finding[];
  readonly warnings: Finding[];
  /** 이 환경 기준선에 없어 건너뛴 장식 항목(decor-*, SPEC-PLUGIN-002 design.md §6.4). 실패가 아니다 */
  readonly skipped: string[];
}

/**
 * 환경마다 따로 채우는 항목(SPEC-PLUGIN-002 design.md §6.4): 그 환경 기준선에 없으면 비교를 건너뛰고 "기준선 없음" 줄만 남긴다.
 * 기준선에 있으면 다른 항목과 같은 규칙(늘어도 줄어도 실패)이다
 */
export const isOptionalScenario = (scenario: string): boolean => scenario.startsWith('decor-');

/** 같은 실행 안 장식 비용 상한(design.md §6.4, plan.md R4): decorated p95 ≤ plain p95 × 1.25 */
export const DECOR_RATIO_LIMIT = 1.25;

export interface DecorRatio {
  readonly size: number;
  /** 실행별 decorated p95 / plain p95 */
  readonly ratios: number[];
  readonly median: number;
  readonly ok: boolean;
}

/**
 * 실행별 시간 값에서 크기마다 장식 비율을 낸다. 판정은 세 번(실행 수) 잰 비율의 가운데 값이다(한 번 튄 값으로 실패하지 않게).
 * 그 크기의 두 항목이 다 없으면 그 크기는 뺀다
 */
export function decorRatios(
  samples: Readonly<Record<string, Partial<Record<TimingMetric, number[]>>>>,
  sizes: readonly number[],
): DecorRatio[] {
  const out: DecorRatio[] = [];
  for (const size of sizes) {
    const plain = samples[`decor-${size}/plain`]?.cpuP95Ms;
    const decorated = samples[`decor-${size}/decorated`]?.cpuP95Ms;
    if (!plain || !decorated) continue;
    const ratios = decorated.map((d, k) => d / (plain[k] as number));
    const m = median(ratios);
    out.push({ size, ratios, median: m, ok: m <= DECOR_RATIO_LIMIT });
  }
  return out;
}

/**
 * 시간 비교 방식(design.md §9.2 "시간 비교 방식", D-23, T-085). warn(기본): 시간 회귀·시간 기준선 없음·시간 시나리오 목록 차이를
 * 경고로만 남긴다(종료 코드 그대로). strict: 같은 것을 실패로 막는다(명시적으로 요청할 때만).
 * 결정적 지표 판정과 이 환경의 기준선 없음은 방식과 상관없이 실패다
 */
export type TimingMode = 'warn' | 'strict';

export interface CompareOptions {
  /** 시간 비교 방식. 주지 않으면 warn */
  readonly timing?: TimingMode;
}

/**
 * check.ts 옵션에서 시간 비교 방식을 정한다. 예전 `--missing-timing`은 별칭으로 받는다(fail → strict, warn → warn):
 * 예전 기본(`fail`)은 시간 회귀와 시간 기준선 없음을 모두 실패로 막았으므로 strict와 같다. 예전 `warn`은 시간 기준선 없음만
 * 경고였으나 이제 시간 회귀도 경고다(새 기본과 같음). 두 옵션을 함께 주면 어느 쪽을 따를지 모호하므로 오류다
 */
export function resolveTimingMode(options: {
  timing?: string | undefined;
  missingTiming?: string | undefined;
}): {
  mode: TimingMode;
  notice?: string;
} {
  const { timing, missingTiming } = options;
  if (timing !== undefined && missingTiming !== undefined)
    throw new Error('--timing and --missing-timing given together; use --timing only');
  if (missingTiming !== undefined) {
    if (missingTiming !== 'fail' && missingTiming !== 'warn')
      throw new Error('--missing-timing must be fail or warn');
    const mode: TimingMode = missingTiming === 'fail' ? 'strict' : 'warn';
    return {
      mode,
      notice: `--missing-timing is deprecated; treated as --timing ${mode} (timing regressions and a missing timing baseline are ${mode === 'strict' ? 'failures' : 'warnings'})`,
    };
  }
  if (timing === undefined) return { mode: 'warn' };
  if (timing !== 'warn' && timing !== 'strict') throw new Error('--timing must be warn or strict');
  return { mode: timing };
}

export const environmentKey = (platform: string, arch: string): string => `${platform}-${arch}`;

/** 시간 지표 상한: 기준선 × (1 + 허용 오차). 두 지표 모두 25% */
export const timingLimit = (base: number, metric: TimingMetric = 'cpuP95Ms'): number =>
  base * (1 + TOLERANCE[metric]);

const SCALARS = ['frames', ...DETERMINISTIC_METRICS] as const;
const MAPS = ['drawCallsByPipeline', 'instancesByPipeline'] as const;

/** 두 결정적 항목의 차이(허용 오차 0). 차이마다 Finding 하나 */
function entryDiffs(base: BaselineEntry, cur: BaselineEntry): Finding[] {
  const out: Finding[] = [];
  const push = (metric: string, b: number | undefined, c: number | undefined): void => {
    if (b !== c)
      out.push({
        scenario: base.scenario,
        metric,
        baseline: b ?? null,
        current: c ?? null,
        kind: 'changed',
      });
  };
  for (const metric of SCALARS) push(metric, base[metric], cur[metric]);
  for (const map of MAPS) {
    const keys = [...new Set([...Object.keys(base[map]), ...Object.keys(cur[map])])].sort();
    for (const k of keys) push(`${map}.${k}`, base[map][k], cur[map][k]);
  }
  return out;
}

function deterministicFindings(
  base: readonly BaselineEntry[],
  cur: readonly BaselineEntry[],
  skipped?: string[],
): Finding[] {
  const out: Finding[] = [];
  const current = new Map(cur.map((e) => [e.scenario, e]));
  const known = new Set(base.map((e) => e.scenario));
  for (const b of base) {
    const c = current.get(b.scenario);
    if (!c)
      out.push({
        scenario: b.scenario,
        metric: '*',
        baseline: null,
        current: null,
        kind: 'missing',
      });
    else out.push(...entryDiffs(b, c));
  }
  const seen = new Set<string>();
  for (const c of cur) {
    // 같은 이름이 두 번이면 Map이 한쪽만 남겨 다른 쪽 값을 가린다(M8a에서 한 프레임 drag와 여러 프레임 drag가 겹쳤던 경우)
    if (seen.has(c.scenario))
      out.push({
        scenario: c.scenario,
        metric: 'duplicate',
        baseline: null,
        current: null,
        kind: 'unexpected',
      });
    seen.add(c.scenario);
    if (!known.has(c.scenario) && skipped && isOptionalScenario(c.scenario))
      skipped.push(c.scenario);
    else if (!known.has(c.scenario))
      out.push({
        scenario: c.scenario,
        metric: '*',
        baseline: null,
        current: null,
        kind: 'unexpected',
      });
  }
  return out;
}

function timingFindings(
  base: TimingBaseline,
  cur: Readonly<Record<string, TimingEntry>>,
): Finding[] {
  const out: Finding[] = [];
  for (const [scenario, entry] of Object.entries(base.scenarios)) {
    for (const metric of TIMING_METRICS) {
      const b = entry[metric];
      if (b === undefined) continue;
      const c = cur[scenario]?.[metric];
      if (c === undefined) {
        out.push({ scenario, metric, baseline: b, current: null, kind: 'missing' });
        continue;
      }
      const limit = timingLimit(b, metric);
      if (c > limit)
        out.push({ scenario, metric, baseline: b, current: c, limit, kind: 'regression' });
    }
  }
  for (const scenario of Object.keys(cur))
    if (!(scenario in base.scenarios) && !isOptionalScenario(scenario))
      out.push({ scenario, metric: 'timing', baseline: null, current: null, kind: 'unexpected' });
  return out;
}

// @MX:ANCHOR: [AUTO] CI 회귀 감시 판정 — check.ts(CI 작업), 단위 시험, 기준선 갱신 확인이 모두 이 함수로 판정한다
// @MX:REASON: REQ-ENG-023 "허용 오차를 넘게 나빠지면 벤치마크 작업이 실패한다"의 판정 규칙이 여기에 모여 있다
/**
 * 이 환경(envKey)의 기준선과 측정을 비교한다. 결정적 지표는 같아야 하고(늘어도 줄어도 실패, 방식과 상관없음), 시간 지표가
 * 기준선 +25%를 넘으면 시간 회귀다. 시간 쪽 차이(회귀·시간 기준선 없음·시간 시나리오 목록 차이)는 warn이면 warnings,
 * strict면 failures에 넣는다. ok는 failures가 비었는지만 본다
 */
export function compare(
  baseline: BaselineFile,
  current: RunResult,
  envKey: string,
  options: CompareOptions = {},
): CompareResult {
  const env = baseline.environments[envKey];
  if (!env) {
    // 비교할 기준선이 없는 감시는 통과가 아니다(시간 비교 방식과 무관)
    const none: Finding = {
      scenario: '*',
      metric: '*',
      baseline: null,
      current: null,
      kind: 'no-baseline',
    };
    return { ok: false, failures: [none], warnings: [], skipped: [] };
  }
  const skipped: string[] = [];
  const failures = deterministicFindings(env.entries, current.entries, skipped);
  const warnings: Finding[] = [];
  if (current.timing !== null) {
    const base = env.timing;
    const timing: Finding[] = base
      ? timingFindings(base, current.timing)
      : [
          {
            scenario: '*',
            metric: 'timing',
            baseline: null,
            current: null,
            kind: 'no-timing-baseline',
          },
        ];
    (options.timing === 'strict' ? failures : warnings).push(...timing);
  }
  return { ok: failures.length === 0, failures, warnings, skipped };
}

const median = (values: readonly number[]): number => {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1
    ? (s[mid] as number)
    : ((s[mid - 1] as number) + (s[mid] as number)) / 2;
};

export interface AggregatedRuns extends RunResult {
  /** 시나리오 → 지표 → 실행별 값(실행 순서). 시간을 재지 않았으면 null */
  readonly samples: Readonly<Record<string, Partial<Record<TimingMetric, number[]>>>> | null;
}

/**
 * 같은 조건으로 여러 번 잰 결과를 묶는다. 결정적 지표는 실행마다 같아야 하고(다르면 오류 — 결정적이지 않은 시나리오다),
 * 시간 지표는 실행별 값의 중앙값이다(허용 오차를 넓히지 않고 잡음을 줄이는 방법).
 */
export function aggregateRuns(runs: readonly RunResult[]): AggregatedRuns {
  const first = runs[0];
  if (!first) throw new Error('aggregateRuns: no runs');
  for (const [i, run] of runs.entries()) {
    const diffs = deterministicFindings(first.entries, run.entries);
    if (diffs.length > 0) {
      const lines = diffs.map((d) => `${d.scenario} ${d.metric}: ${d.baseline} → ${d.current}`);
      throw new Error(
        `deterministic metrics differ between run 1 and run ${i + 1}: ${lines.join('; ')}`,
      );
    }
  }
  if (first.timing === null) return { entries: first.entries, timing: null, samples: null };
  const samples: Record<string, Partial<Record<TimingMetric, number[]>>> = {};
  for (const run of runs)
    for (const [scenario, entry] of Object.entries(run.timing ?? {}))
      for (const metric of TIMING_METRICS) {
        const v = entry[metric];
        if (v === undefined) continue;
        const slot = (samples[scenario] ??= {});
        (slot[metric] ??= []).push(v);
      }
  const timing: Record<string, TimingEntry> = {};
  for (const [scenario, metrics] of Object.entries(samples))
    timing[scenario] = Object.fromEntries(
      Object.entries(metrics).map(([m, vs]) => [m, median(vs)]),
    ) as TimingEntry;
  return { entries: first.entries, timing, samples };
}
