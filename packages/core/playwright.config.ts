import { defineConfig } from '@playwright/test';

// 엔진 브라우저 시험 (SPEC-ENGINE-001 T-002, plan.md §A·§B-6, acceptance.md 공통 조건).
// 버전 고정 Chromium: @playwright/test 1.64.1이 고정한 Chromium 156.0.8078.4(headless shell, 리비전 1248).
// SwiftShader 자동 대체가 없어져 --enable-unsafe-swiftshader로 소프트웨어 WebGL2를 켠다.
// GPU 성능 판정은 계측 래퍼 기록으로만 한다. SwiftShader 프레임 속도는 합격 근거가 아니다(plan.md §G).
// 실행: pnpm --filter @erd-js/core test:e2e (설치: pnpm --filter @erd-js/core exec playwright install chromium)
// CI 연결은 M8(T-066)이다. M1에서는 로컬에서 돌린다.
export default defineConfig({
  testDir: 'e2e',
  testMatch: '**/*.spec.ts',
  outputDir: 'e2e/out/test-results',
  globalSetup: './e2e/support/global-setup.ts',
  // 계측 기록은 한 페이지 안에서 결정적이다. 개발 기기 부하를 줄이려고 작업자를 하나로 둔다.
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 120_000,
  reporter: [['list']],
  use: {
    browserName: 'chromium',
    headless: true,
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1,
    reducedMotion: 'reduce',
    launchOptions: {
      args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'],
    },
  },
});
