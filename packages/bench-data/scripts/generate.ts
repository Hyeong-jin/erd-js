// 벤치마크 데이터를 파일로 쓴다 (SPEC-ENGINE-001도 같은 데이터를 쓴다).
// 사용: pnpm --filter @erd-js/bench-data generate -- --profile mixed --seed 20261105 [--out <경로>]
// 기본 출력: packages/bench-data/out/<profile>-<seed>.json (gitignore 대상)
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { BENCHMARK_PROFILES, DEFAULT_SEED, generateBenchmarkJson } from '../src/index.js';
import type { BenchmarkProfile } from '../src/index.js';

const { values } = parseArgs({
  options: {
    profile: { type: 'string', default: 'mixed' },
    seed: { type: 'string', default: String(DEFAULT_SEED) },
    out: { type: 'string' },
  },
});

const profile = values.profile as BenchmarkProfile;
if (!BENCHMARK_PROFILES.includes(profile)) {
  console.error(`unknown profile "${values.profile}" (expected ${BENCHMARK_PROFILES.join(', ')})`);
  process.exit(1);
}
const seed = Number(values.seed);
if (!Number.isInteger(seed)) {
  console.error(`seed must be an integer: ${values.seed}`);
  process.exit(1);
}

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(values.out ?? resolve(packageDir, 'out', `${profile}-${seed}.json`));
const started = performance.now();
const text = generateBenchmarkJson({ profile, seed });
const elapsed = performance.now() - started;
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, text);
const sha256 = createHash('sha256').update(text).digest('hex');
console.log(
  JSON.stringify({
    profile,
    seed,
    out,
    bytes: Buffer.byteLength(text),
    sha256,
    ms: Math.round(elapsed),
  }),
);
