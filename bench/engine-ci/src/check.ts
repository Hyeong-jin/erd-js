// CI 대리 지표 회귀 감시 (SPEC-ENGINE-001 T-066·T-085, REQ-ENG-023, AC-ENG-023). CI 작업 "Engine proxy metrics"가 부른다.
//   pnpm --filter @erd-js/engine-ci check                                   # 결정적 지표 + 시간 지표(3회 중앙값) 비교, 시간은 경고 방식
//   pnpm --filter @erd-js/engine-ci check --timing strict                   # 시간 회귀·시간 기준선 없음도 실패(명시적으로 요청할 때만)
//   pnpm --filter @erd-js/engine-ci check --runs 1 --deterministic-only     # 결정적 지표만(CPU 감속 없음)
//   pnpm --filter @erd-js/engine-ci check --regression extra-draw           # 시험 변경: 그리기 호출 +1 → 반드시 실패
//   pnpm --filter @erd-js/engine-ci check --regression full-upload          # 시험 변경: 매 프레임 전체 업로드 → 반드시 실패
// 시간 비교 방식(design.md §9.2 "시간 비교 방식", D-23):
//   --timing warn(기본)   시간 회귀(기준선 × 1.25 초과), 시간 기준선 없음, 시간 시나리오 목록 차이는 WARN 줄과
//                         GitHub Actions 경고 주석(::warning::)으로만 남기고 종료 코드를 바꾸지 않는다
//   --timing strict       같은 것을 실패(종료 코드 1)로 막는다
//   --missing-timing fail|warn  예전 옵션. 별칭으로 받아 fail → strict, warn → warn으로 읽고 안내 줄을 낸다(--timing과 함께 주면 오류)
//   결정적 지표 차이(허용 오차 0, 줄어도 실패), 결정적 시나리오 목록 차이, 이 환경의 기준선 없음은 방식과 상관없이 실패다.
//   시간 비교 줄(중앙값·실행별 값·기준선·한도)은 늘 출력하고, 시험 변경이 아닌 시간 측정 실행에서는 시간 후보 값(JSON)을 늘 출력한다.
// 종료 코드: 0 = 기준선 안(경고 방식의 시간 경고 포함), 1 = 기준선을 벗어남(회귀), 2 = 측정 오류(결정적 지표가 실행마다 다름 등)·잘못된 옵션.
// 결과 전체는 bench/engine-ci/out/check.json에 남긴다(실행별 시간 값, 시간 비교 방식 포함).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import type { BenchRegression } from '../../../packages/core/e2e/support/harness-types.js';
import {
  DECOR_RATIO_LIMIT,
  aggregateRuns,
  compare,
  decorRatios,
  resolveTimingMode,
  timingLimit,
  type AggregatedRuns,
  type BaselineFile,
  type Finding,
  type TimingMetric,
} from './compare.js';
import { DECOR_SIZES, measure } from './measure.js';

const REGRESSIONS: readonly BenchRegression[] = ['extra-draw', 'full-upload'];

function fail(message: string): never {
  console.error(`check: ${message}`);
  process.exit(2);
}

const { values } = parseArgs({
  options: {
    runs: { type: 'string', default: '3' },
    'deterministic-only': { type: 'boolean', default: false },
    regression: { type: 'string' },
    timing: { type: 'string' },
    'missing-timing': { type: 'string' },
    baseline: { type: 'string' },
  },
});
const runs = Number(values.runs);
if (!Number.isInteger(runs) || runs < 1) fail('--runs must be a positive integer');
const regression = values.regression as BenchRegression | undefined;
if (regression !== undefined && !REGRESSIONS.includes(regression))
  fail(`--regression must be one of ${REGRESSIONS.join(', ')}`);
let timingMode: ReturnType<typeof resolveTimingMode>;
try {
  timingMode = resolveTimingMode({
    timing: values.timing,
    missingTiming: values['missing-timing'],
  });
} catch (error) {
  fail((error as Error).message);
}
const baselineFile = values.baseline ?? fileURLToPath(new URL('../baseline.json', import.meta.url));
const outDir = fileURLToPath(new URL('../out/', import.meta.url));

const describe = (f: Finding): string => {
  switch (f.kind) {
    case 'changed':
      return `${f.scenario} ${f.metric}: baseline ${f.baseline} → ${f.current} (deterministic, tolerance 0)`;
    case 'regression':
      return `${f.scenario} ${f.metric}: ${f.current?.toFixed(2)} ms > limit ${f.limit?.toFixed(2)} ms (baseline ${f.baseline?.toFixed(2)} ms +25%)`;
    case 'missing':
      return `${f.scenario} ${f.metric}: in baseline, not measured`;
    case 'unexpected':
      return `${f.scenario} ${f.metric}: measured, not in baseline (run baseline:update in the same commit)`;
    case 'no-baseline':
      return 'no baseline for this environment (record it with baseline:update on this platform)';
    case 'no-timing-baseline':
      return 'no timing baseline for this environment (candidate printed below)';
  }
};

try {
  const baseline = JSON.parse(readFileSync(baselineFile, 'utf8')) as BaselineFile;
  const timing = !values['deterministic-only'];
  const m = await measure({
    runs,
    timing,
    ...(regression ? { regression } : {}),
    log: (line) => console.log(line),
  });
  let merged: AggregatedRuns;
  try {
    merged = aggregateRuns(m.runs);
  } catch (error) {
    fail((error as Error).message);
  }
  const current = { entries: [...m.singleFrame, ...merged.entries], timing: merged.timing };
  const result = compare(baseline, current, m.envKey, { timing: timingMode.mode });
  mkdirSync(outDir, { recursive: true });
  writeFileSync(
    `${outDir}check.json`,
    `${JSON.stringify({ regression: regression ?? null, timingMode: timingMode.mode, environment: m.environment, envKey: m.envKey, current, samples: merged.samples, result }, null, 2)}\n`,
  );

  const env = baseline.environments[m.envKey];
  const base = env?.timing;
  console.log(
    `environment ${m.envKey} (${m.environment.cpu}, ${m.environment.cpus} cpus), chromium ${m.environment.chromium}` +
      (regression ? `, TEST REGRESSION ${regression}` : '') +
      (timing ? `, timing comparison ${timingMode.mode}` : ''),
  );
  console.log(
    `deterministic: ${current.entries.length} scenarios measured, ${env?.entries.length ?? 0} in baseline`,
  );
  if (current.timing) {
    for (const [scenario, entry] of Object.entries(current.timing)) {
      const [metric, value] = Object.entries(entry)[0] as [string, number];
      const b = base?.scenarios[scenario]?.[metric as TimingMetric];
      const samples = merged.samples?.[scenario]?.[metric as TimingMetric] ?? [];
      console.log(
        `timing ${scenario} ${metric}: median ${value.toFixed(2)} ms [runs ${samples.map((v) => v.toFixed(2)).join(', ')}]` +
          (b === undefined
            ? ' (no baseline)'
            : ` baseline ${b.toFixed(2)} ms, limit ${timingLimit(b, metric as TimingMetric).toFixed(2)} ms`),
      );
    }
  }
  // SPEC-PLUGIN-002 M3(design.md §6.4): 이 환경 칸에 없는 장식 항목은 건너뛴다(실패 아님)
  for (const scenario of result.skipped) console.log(`기준선 없음: ${m.envKey} ${scenario}`);
  // 같은 실행 안 장식 비용: decorated p95 / plain p95를 실행마다 내고 가운데 값이 1.25 이하인지 본다(시간을 잰 실행만)
  const ratios = merged.samples ? decorRatios(merged.samples, DECOR_SIZES) : [];
  for (const r of ratios)
    console.log(
      `decor ratio ${r.size}: runs [${r.ratios.map((v) => v.toFixed(3)).join(', ')}] median ${r.median.toFixed(3)} (limit ${DECOR_RATIO_LIMIT})${r.ok ? '' : ' FAIL'}`,
    );
  const decorFailed = ratios.some((r) => !r.ok);
  const annotate = process.env.GITHUB_ACTIONS === 'true';
  if (timingMode.notice) {
    console.log(`WARN ${timingMode.notice}`);
    if (annotate) console.log(`::warning title=Engine proxy metrics::${timingMode.notice}`);
  }
  for (const w of result.warnings) {
    console.log(`WARN ${describe(w)}`);
    if (annotate) console.log(`::warning title=Engine proxy metrics::${describe(w)}`);
  }
  for (const f of result.failures) {
    console.log(`FAIL ${describe(f)}`);
    if (annotate) console.log(`::error title=Engine proxy metrics::${describe(f)}`);
  }
  if (env && current.timing && regression === undefined) {
    // 시험 변경이 아닌 시간 측정 실행에서는 늘 이 실행의 시간 후보 값을 보여 준다(경고 방식의 참고값, 시간 기준선이 없는 환경의
    // 부트스트랩). baseline.json environments["<환경>"].timing에 옮길 수 있는 것은 결정적 지표가 기준선과 같을 때뿐이다
    console.log(
      `timing baseline candidate for environments["${m.envKey}"].timing (measured in this run, median of ${runs}; copy only when deterministic metrics match the baseline):`,
    );
    console.log(JSON.stringify({ runs, scenarios: current.timing }, null, 2));
  }
  const warned = result.warnings.length > 0 ? ` (${result.warnings.length} timing warnings)` : '';
  const ok = result.ok && !decorFailed;
  console.log(
    ok
      ? `check: PASS${warned}`
      : `check: FAIL (${result.failures.length} findings${decorFailed ? ', decor ratio over limit' : ''})${warned}`,
  );
  process.exitCode = ok ? 0 : 1;
} catch (error) {
  fail((error as Error).stack ?? String(error));
}
