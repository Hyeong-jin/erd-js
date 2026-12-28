// 기준 기기 측정 키트 — 제품 배치 코드 (NC-13, design.md §12 "M7도 기준 기기에서 다시 잰다").
// mixed 프로필을 제품 @erd-js/core 배치 진입점(layoutSchema)으로 3번 배치하고 붙여 넣을 마크다운을 출력한다.
// 사용(저장소 루트): pnpm bench:device
// 판정(AC-CORE-022 기준 기기 항목): 중앙값 전체 시간 ≤ 10,000 ms, 3회 모두 겹침 0.
//
// 측정 대상: core 소스(src/model, src/layout)를 tsup.config.ts와 같은 JS 옵션(ESM, neutral, es2022, 청크 분할)으로
// esbuild 빌드한 out/core/*.js. tsup 9는 Node 20.19 미만에서 돌지 않으므로(require(esm) 필요) 키트가 직접 빌드한다.
// packages/core/dist가 있으면 두 결과의 layout 단독 번들 해시를 비교해 "배포 dist와 같은 코드"인지 출력한다.
//
// 메인 스레드만 tsx로 돈다(벤치마크 생성기가 TypeScript 소스다). 워커는 .mjs라 TypeScript 로더가 필요 없고,
// execArgv를 비워 메인 스레드의 tsx 로더가 워커로 넘어가지 않게 한다(Windows·Node 20 워커 문제 회피, b1da499).
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cpus, arch, platform, release, totalmem, type, version } from 'node:os';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { build } from 'esbuild';
import { DEFAULT_SEED, generateBenchmarkJson } from '@erd-js/bench-data';
import { judge } from './metrics.mjs';

/** 개발 기기에서 만든 같은 데이터의 해시(M2 키트와 같은 값). 다르면 데이터가 달라 비교할 수 없다 */
const EXPECTED_MIXED_SHA256 = 'b9faa87f2eb5cf896a1c21c60e139ab8afa42223bfc431dae018ffa69ecc0d61';
const TARGET_MS = 10_000;
const RUNS = 3;
const TIMEOUT_MS = 120_000;
const MB = 2 ** 20;

interface WorkerResult {
  type: 'result';
  totalMs: number;
  prepareMs: number;
  splitMs: number;
  adjacencyMs: number;
  packMs: number;
  stages: { layer: number; crossing: number; coordinate: number; grid: number };
  paths: { A: number; B: number; C: number };
  budgetExceeded: number;
  components: number;
  overlaps: number;
  lengthRatio: number;
}

type Outcome =
  | ({ status: 'ok'; peakRssMb: number } & WorkerResult)
  | { status: 'timeout' | 'error'; message: string; peakRssMb: number };

const repo = fileURLToPath(new URL('../../../', import.meta.url));
const outDir = fileURLToPath(new URL('../out/', import.meta.url));
const coreDir = join(outDir, 'core');
const sha = (bytes: Uint8Array | string): string =>
  createHash('sha256').update(bytes).digest('hex');

/** core 소스를 tsup.config.ts의 JS 옵션 그대로 빌드한다(타입 선언 생성만 뺀다) */
async function buildCore(): Promise<void> {
  rmSync(coreDir, { recursive: true, force: true });
  await build({
    entryPoints: {
      model: join(repo, 'packages/core/src/model/index.ts'),
      layout: join(repo, 'packages/core/src/layout/index.ts'),
    },
    outdir: coreDir,
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    target: 'es2022',
    splitting: true,
    treeShaking: true,
    logLevel: 'warning',
  });
}

/**
 * 진입점 하나의 단독 번들 해시. 공백·구문은 줄이고 이름은 줄이지 않는다.
 * esbuild의 이름 줄이기는 입력 모듈 순서에 따라 짧은 이름을 달리 나눠 주므로(tsup 청크와 키트 청크의 모듈 순서가 다름),
 * 이름까지 줄이면 같은 코드도 해시가 달라진다(M8b 확인: 이름을 줄이지 않으면 17,279 B로 두 결과가 같다).
 */
async function bundleHash(entry: string): Promise<string> {
  const result = await build({
    entryPoints: [entry],
    bundle: true,
    minifyWhitespace: true,
    minifySyntax: true,
    format: 'esm',
    platform: 'neutral',
    mainFields: ['module', 'main'],
    write: false,
    logLevel: 'silent',
  });
  return sha((result.outputFiles[0] as { contents: Uint8Array }).contents);
}

// @MX:WARN: [AUTO] 워커 스레드를 띄운다. 시간 제한·오류·정상 종료 어느 경로든 finally에서 terminate하고 타이머를 지운다.
// @MX:REASON: 배치가 끝나지 않거나 메모리가 넘치면 측정 스크립트가 끝나지 않고 기기에 부하가 남는다(검증 부하 사고 기록).
async function runInWorker(dataPath: string): Promise<Outcome> {
  let peakRss = process.memoryUsage().rss;
  const worker = new Worker(new URL('./worker.mjs', import.meta.url), {
    workerData: { dataPath, coreDir },
    execArgv: [],
    resourceLimits: { maxOldGenerationSizeMb: 6144 },
  });
  const sampler = setInterval(() => {
    peakRss = Math.max(peakRss, process.memoryUsage().rss);
  }, 20);
  let timer: NodeJS.Timeout | undefined;
  try {
    const outcome = await new Promise<
      ({ status: 'ok' } & WorkerResult) | { status: 'timeout' | 'error'; message: string }
    >((resolve) => {
      timer = setTimeout(
        () => resolve({ status: 'timeout', message: `exceeded ${TIMEOUT_MS} ms` }),
        TIMEOUT_MS,
      );
      worker.on('message', (message: { type: string }) => {
        if (message.type === 'result') resolve({ status: 'ok', ...(message as WorkerResult) });
      });
      worker.on('error', (error) => resolve({ status: 'error', message: String(error) }));
      worker.on('exit', (code) => resolve({ status: 'error', message: `worker exited ${code}` }));
    });
    peakRss = Math.max(peakRss, process.memoryUsage().rss);
    return { ...outcome, peakRssMb: peakRss / MB };
  } finally {
    clearTimeout(timer);
    clearInterval(sampler);
    await worker.terminate();
  }
}

mkdirSync(outDir, { recursive: true });
await buildCore();
const kitLayoutHash = await bundleHash(join(coreDir, 'layout.js'));
const distLayout = join(repo, 'packages/core/dist/layout.js');
const provenance = existsSync(distLayout)
  ? (await bundleHash(distLayout)) === kitLayoutHash
    ? '배포 dist(packages/core/dist/layout.js)와 같은 코드'
    : '배포 dist와 단독 번들 해시가 다름 — dist가 오래됐거나 빌드 설정이 달라짐'
  : 'packages/core/dist 없음 — 비교 생략';

const dataPath = join(outDir, `mixed-${DEFAULT_SEED}.json`);
const text = generateBenchmarkJson({ profile: 'mixed', seed: DEFAULT_SEED });
writeFileSync(dataPath, text);
const sha256 = sha(text);

const outcomes: Outcome[] = [];
for (let i = 0; i < RUNS; i++) {
  const outcome = await runInWorker(dataPath);
  outcomes.push(outcome);
  console.error(`# run ${i + 1}/${RUNS}: ${outcome.status}`);
}

const { pass, medianMs } = judge(outcomes, RUNS, TARGET_MS);
const list = cpus();
const f0 = (v: number): string => v.toFixed(0);
const lines = [
  `### 기준 기기 측정 결과 — 제품 배치 코드 @erd-js/core/layout (${new Date().toISOString().slice(0, 10)})`,
  '',
  `- CPU: ${list[0]?.model ?? 'unknown'} (${list.length}코어)`,
  `- 메모리: ${Math.round((totalmem() / 2 ** 30) * 10) / 10} GB`,
  `- OS: ${type()} ${release()} (${platform()} ${arch()}; ${version()})`,
  `- Node: ${process.version}`,
  `- 데이터: mixed, 시드 ${DEFAULT_SEED}, sha256 ${sha256} (${sha256 === EXPECTED_MIXED_SHA256 ? '개발 기기와 같음' : '개발 기기와 다름 — 비교 불가'})`,
  `- 방법: core 소스를 JS로 빌드한 layout.js의 layoutSchema, 기본 예산, Node worker_threads(TypeScript 로더 없음), ${RUNS}회`,
  `- 빌드 확인: layout 단독 번들 sha256 ${kitLayoutHash.slice(0, 12)} — ${provenance}`,
  '',
  '| 실행 | 상태 | 전체 ms | 준비 | 묶음 분리 | 인접 목록 | 층 배정 | 교차 줄이기 | 좌표 배정 | 패킹 | 겹침 | 길이 비 | 경로 A/C (예산 초과) | 최대 RSS MB |',
  '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ...outcomes.map((o, i) =>
    o.status === 'ok'
      ? `| ${i + 1} | ok | ${f0(o.totalMs)} | ${f0(o.prepareMs)} | ${f0(o.splitMs)} | ${f0(o.adjacencyMs)} | ${f0(o.stages.layer)} | ${f0(o.stages.crossing)} | ${f0(o.stages.coordinate)} | ${f0(o.packMs)} | ${o.overlaps} | ${o.lengthRatio.toFixed(3)} | ${o.paths.A}/${o.paths.C} (${o.budgetExceeded}) | ${f0(o.peakRssMb)} |`
      : `| ${i + 1} | ${o.status} (${o.message}) | — | — | — | — | — | — | — | — | — | — | — | ${f0(o.peakRssMb)} |`,
  ),
  '',
  `- 판정: 중앙값 ${medianMs === null ? '없음' : `${f0(medianMs)} ms`} / 목표 ${TARGET_MS} ms, 겹침 0 → **${pass ? 'PASS' : 'FAIL'}**`,
];
console.log(lines.join('\n'));
process.exitCode = pass ? 0 : 1;
