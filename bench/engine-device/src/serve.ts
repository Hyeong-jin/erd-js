// 기준 기기 측정 키트 실행 명령 (SPEC-ENGINE-001 T-006·T-067). 사용법은 README.md.
//   pnpm bench:engine-device                          # M8 일괄 측정 → bench/engine-device/reports/M3·M5·M2·M6·M7·M8-<날짜>.md
//   pnpm --filter @erd-js/engine-device kit           # 위와 같음
//   pnpm bench:engine-device --milestone M4           # 마일스톤 하나의 기록만(같은 시나리오 전체를 재고 그 기록만 씀)
//   pnpm bench:engine-device --milestone M9           # M9 재판정(T-097) → bench/engine-device/reports/M9-<날짜>.md
//   pnpm bench:engine-device --dry-run --out <dir>    # 개발 기기 시험 실행(기준 기기 기록 아님)
import { parseArgs } from 'node:util';
import { EXECUTION_ORDER, SESSION_MILESTONES, type Milestone } from './metrics.js';
import { REPORTS_DIR, startKit } from './kit.js';

const { values } = parseArgs({
  options: {
    milestone: { type: 'string' },
    frames: { type: 'string', default: '600' },
    port: { type: 'string', default: '5178' },
    out: { type: 'string' },
    'dry-run': { type: 'boolean', default: false },
  },
});

const milestones: readonly Milestone[] =
  values.milestone === undefined ? SESSION_MILESTONES : [values.milestone as Milestone];
if (milestones.some((m) => !EXECUTION_ORDER.includes(m))) {
  console.error(`--milestone must be one of ${EXECUTION_ORDER.join(', ')}`);
  process.exit(2);
}
const dryRun = values['dry-run'];
if (dryRun && !values.out) {
  console.error(
    '--dry-run needs --out <dir> (dry-run records never go to bench/engine-device/reports)',
  );
  process.exit(2);
}

console.log('측정 페이지와 데이터(테이블 10,000개)를 준비하는 중…');
const kit = await startKit({
  milestones,
  frames: Number(values.frames),
  port: Number(values.port),
  outDir: values.out ?? REPORTS_DIR,
  dryRun,
});
console.log('');
console.log(`  만들 기록: ${milestones.join(', ')}`);
console.log(`  1. Google Chrome에서 이 주소를 엽니다: ${kit.url}`);
console.log('  2. 페이지가 GPU를 확인합니다. "거부"가 보이면 페이지 안내대로 통합 GPU로 바꿉니다.');
console.log(
  '  3. 창을 최대화하고 "측정 시작"을 누른 뒤, 기록 저장 화면이 나올 때까지 손대지 않고 기다립니다.',
);
console.log('  (그만두려면 Ctrl+C)');
const paths = await kit.recorded;
await kit.close();
console.log('');
console.log('기록을 저장했습니다:');
for (const p of paths) console.log(`  ${p}`);
console.log(
  'bench/engine-device/README.md 1절 17~19단계대로 이 파일들만 이름을 적어 커밋해 주세요.',
);
