// CI 대리 지표 기준선 갱신 (SPEC-ENGINE-001 T-007 첫 기준선, M8a T-065·T-066 완성, design.md §9.2).
//   pnpm --filter @erd-js/engine-ci baseline:update                       # 이 환경의 기준선 다시 쓰기(결정적 지표 + 시간 3회 중앙값)
//   pnpm --filter @erd-js/engine-ci baseline:update --runs 5              # 시간 지표 중앙값을 낼 실행 수
//   pnpm --filter @erd-js/engine-ci baseline:update --deterministic-only  # 결정적 지표만(CPU 감속 없음, 시간 기준선은 아래 규칙)
//   pnpm --filter @erd-js/engine-ci baseline:update --print               # 쓰지 않고 출력만
// 기준선 파일 위치: bench/engine-ci/baseline.json(M8a 확정, design.md §9.2 "위치는 M8에서 정함").
// 파일은 환경(플랫폼-아키텍처, 예: darwin-arm64·linux-x64)별 항목을 담는다. 이 명령은 실행한 환경의 항목만 바꾸고 다른 환경은 그대로 둔다.
// 결정적 지표도 플랫폼마다 조금 다르므로(글자 폭 측정 차이), 의도한 화면 변화로 값이 바뀌면 CI 러너 환경(linux-x64) 항목도
// 그 환경에서 다시 재야 한다(리눅스 컨테이너에서 --deterministic-only로, 시간 기준선은 CI 실행 기록에서 — progress.md M8a 참고).
// --deterministic-only: 결정적 지표가 이전과 같으면 그 환경의 시간 기준선을 그대로 두고, 다르면 지운다(옛 화면의 시간 값을 남기지 않는다).
// 의도한 변화는 같은 커밋에서 이 명령으로 기준선을 고치고 커밋 메시지에 이유를 남긴다(design.md §9.2).
// 이력: M1 첫 기준선(한 프레임 시나리오), M3 드래그·편집, M5·M4·M6 다시 잼, M8a 여러 프레임 시나리오·CPU 4배 감속 시간 기준선·환경별 항목.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { aggregateRuns, compare, type BaselineFile, type EnvironmentBaseline } from './compare.js';
import { measure } from './measure.js';

const { values } = parseArgs({
  options: {
    print: { type: 'boolean', default: false },
    runs: { type: 'string', default: '3' },
    'deterministic-only': { type: 'boolean', default: false },
  },
});
const runs = Number(values.runs);
if (!Number.isInteger(runs) || runs < 1) throw new Error(`--runs must be a positive integer`);
const baselineFile = fileURLToPath(new URL('../baseline.json', import.meta.url));
// 환경별 항목이 없는 옛 형식(M1~M6b, M8a 첫 갱신 전)은 이어받지 않는다
const read = existsSync(baselineFile)
  ? (JSON.parse(readFileSync(baselineFile, 'utf8')) as Partial<BaselineFile>)
  : {};
const previous: BaselineFile = { environments: read.environments ?? {} };
const timing = !values['deterministic-only'];

const m = await measure({ runs: timing ? runs : 1, timing, log: (line) => console.log(line) });
const merged = aggregateRuns(m.runs);
const entries = [...m.singleFrame, ...merged.entries];
const before = previous.environments[m.envKey];
let envTiming: EnvironmentBaseline['timing'];
if (timing) envTiming = { runs, scenarios: merged.timing ?? {} };
else if (before?.timing && compare(previous, { entries, timing: null }, m.envKey).ok)
  envTiming = before.timing;
const envBaseline: EnvironmentBaseline = {
  environment: { ...m.environment },
  entries,
  ...(envTiming ? { timing: envTiming } : {}),
};
const baseline = {
  spec: 'SPEC-ENGINE-001',
  milestone: 'M8a',
  note:
    'M8a 대리 지표 기준선(AC-ENG-023). environments: 환경(플랫폼-아키텍처)별 항목 — 결정적 지표도 플랫폼마다 조금 다르다. ' +
    'entries: 결정적 지표(허용 오차 0) — 한 프레임 시나리오(M1~M6, 데이터 1,000·5,000·10,000개)와 M8 여러 프레임 시나리오' +
    '(데이터 10,000개, frames = 그린 프레임 수, 값은 그 프레임들의 합). darwin-arm64의 한 프레임 시나리오 값은 M6b와 같다. ' +
    'timing: 측정 구간만 CDP CPU 4배 감속, cpuP95Ms = 엔진 프레임 함수 CPU 시간 p95, loadMs = createErd 호출부터 첫 프레임 함수 끝까지, ' +
    'runs번 잰 값의 중앙값. 허용 오차 +25%. 비교: pnpm --filter @erd-js/engine-ci check. ' +
    '갱신: pnpm --filter @erd-js/engine-ci baseline:update(같은 커밋에 이유).',
  environments: { ...previous.environments, [m.envKey]: envBaseline },
};
if (merged.samples) {
  console.log('timing samples (per run):');
  for (const [scenario, metrics] of Object.entries(merged.samples))
    for (const [metric, samples] of Object.entries(metrics))
      console.log(`  ${scenario} ${metric}: ${samples.map((v) => v.toFixed(2)).join(', ')}`);
}
const text = `${JSON.stringify(baseline, null, 2)}\n`;
if (values.print) console.log(text);
else {
  writeFileSync(baselineFile, text);
  console.log(
    `baseline:update: wrote environments["${m.envKey}"]: ${entries.length} entries, timing ${envTiming ? 'yes' : 'none'} to ${baselineFile}`,
  );
}
