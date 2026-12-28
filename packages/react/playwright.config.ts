import { defineConfig } from '@playwright/test';

// @erd-js/react 브라우저 시험(SPEC-UI-001 M5, AC-UI-013). 엔진 시험(packages/core/playwright.config.ts)과 같은 고정 Chromium과
// SwiftShader 소프트웨어 WebGL2를 쓴다. 전역 준비가 React 18·19 시험 페이지와 각 버전의 서버 HTML을 만든다.
// 실행: pnpm --filter @erd-js/react test:e2e (설치: pnpm --filter @erd-js/core exec playwright install chromium)
export default defineConfig({
  testDir: 'e2e',
  testMatch: '**/*.spec.ts',
  outputDir: 'e2e/out/test-results',
  globalSetup: './e2e/support/global-setup.ts',
  // 개발 기기 부하를 줄이려고 작업자를 하나로 둔다(엔진 시험과 같음)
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
