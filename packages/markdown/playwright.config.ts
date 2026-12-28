import { defineConfig } from '@playwright/test';

// @erd-js/markdown 브라우저 시험(SPEC-UI-001 M2, AC-UI-014·015·016·025, plan.md B-2, 결정 O8). 엔진 시험(packages/core/playwright.config.ts)과
// 같은 고정 Chromium과 SwiftShader 소프트웨어 WebGL2를 쓴다. 전역 준비가 markdown-it와 어댑터로 시험 페이지 HTML을 Node에서 만든다.
// 실행: pnpm --filter @erd-js/markdown test:e2e (설치: pnpm --filter @erd-js/core exec playwright install chromium)
export default defineConfig({
  testDir: 'e2e',
  testMatch: '**/*.spec.ts',
  outputDir: 'e2e/out/test-results',
  globalSetup: './e2e/support/global-setup.ts',
  // 개발 기기 부하를 줄이려고 작업자를 하나로 둔다(엔진 시험과 같음). 컨텍스트 수 판정도 페이지 하나씩이라 겹치지 않는다
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 180_000,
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
