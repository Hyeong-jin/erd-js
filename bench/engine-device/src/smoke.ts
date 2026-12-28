// 측정 키트 자체 확인(개발 기기): 시험 실행(--dry-run)을 버전 고정 Chromium(SwiftShader)으로 끝까지 돌린다.
// 기준 기기 기록을 만들지 않는다. 결과는 out/dry-run/에 "시험 실행" 표시와 함께 남는다.
//   pnpm --filter @erd-js/engine-device smoke                          # M8 일괄 측정 흐름 전체(기록 6개)
//   SMOKE_GPU=metal pnpm --filter @erd-js/engine-device smoke          # macOS 개발 기기의 실제 GPU(참고값, 기준 기기 아님)
//   SMOKE_MILESTONE=M4 pnpm --filter @erd-js/engine-device smoke       # 마일스톤 하나의 기록만
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { KIT_DIR, startKit } from './kit.js';
import { EXECUTION_ORDER, SESSION_MILESTONES, type Milestone } from './metrics.js';

const gpu = process.env.SMOKE_GPU;
const one = process.env.SMOKE_MILESTONE as Milestone | undefined;
if (one !== undefined && !EXECUTION_ORDER.includes(one)) throw new Error(`SMOKE_MILESTONE: ${one}`);
const kit = await startKit({
  milestones: one === undefined ? SESSION_MILESTONES : [one],
  frames: gpu ? 300 : 10,
  warmup: gpu ? 30 : 3,
  settle: gpu ? 60 : 5,
  diagFrames: gpu ? 120 : 10,
  zoomSteps: gpu ? 6 : 3,
  port: 0,
  outDir: join(KIT_DIR, 'out/dry-run'),
  dryRun: true,
});
const browser = await chromium.launch({
  headless: true,
  args: gpu
    ? [`--use-angle=${gpu}`, '--enable-gpu', '--ignore-gpu-blocklist']
    : ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
});
try {
  // 장치 픽셀 비율 2: 저사양 상한 1 비교 실행 경로까지 지나가게 한다(SwiftShader라 화면은 작게)
  const page = await browser.newPage(
    gpu
      ? { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 }
      : { viewport: { width: 640, height: 400 }, deviceScaleFactor: 2 },
  );
  page.on('pageerror', (e) => console.error(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning')
      console.error(`console.${m.type()}: ${m.text()}`);
  });
  await page.goto(kit.url);
  await page.click('#start', { timeout: 60_000 });
  const paths = await kit.recorded;
  for (const p of paths) console.log(`smoke: dry-run record written: ${p}`);
  await page.getByText('기록 저장 완료').waitFor({ timeout: 30_000 });
  const items = await page.locator('li').allTextContents();
  console.log(`smoke: page list: ${JSON.stringify(items)}`);
} finally {
  await browser.close();
  await kit.close();
}
