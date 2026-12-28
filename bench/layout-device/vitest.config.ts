import { defineConfig } from 'vitest/config';

// 측정 키트의 지표 계산만 시험한다. 측정 자체(1만 테이블, 워커 3회)는 pnpm bench:device로 사람이 실행한다.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/metrics.mjs'],
      reporter: ['text', 'json-summary'],
      thresholds: { lines: 85, functions: 85, branches: 85, statements: 85 },
    },
  },
});
