import { defineConfig } from '@playwright/test';

// Next.js 예제 브라우저 시험(SPEC-UI-001 M6, AC-UI-019). 먼저 `next build`가 끝나 있어야 한다(루트 pnpm build가 이 예제도 빌드한다).
// 시험 서버는 `next start`이고 서버 출력은 .next/e2e-server.log에 남긴다(시험이 window·document 오류가 없는지 읽는다).
// 엔진 시험과 같은 고정 Chromium + SwiftShader 소프트웨어 WebGL2.
// 실행: pnpm --filter @erd-js/example-nextjs test:e2e (설치: pnpm --filter @erd-js/core exec playwright install chromium)
const PORT = 3123;

export default defineConfig({
  testDir: 'e2e',
  testMatch: '**/*.spec.ts',
  outputDir: 'e2e/out/test-results',
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 120_000,
  reporter: [['list']],
  webServer: {
    command: `next start -p ${PORT} > .next/e2e-server.log 2>&1`,
    url: `http://127.0.0.1:${PORT}/`,
    reuseExistingServer: false,
    timeout: 60_000,
    env: { NEXT_TELEMETRY_DISABLED: '1' },
  },
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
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
