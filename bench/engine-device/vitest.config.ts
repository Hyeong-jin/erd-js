import { defineConfig } from 'vitest/config';

// 측정 키트의 계산부(통계, GPU·브라우저 판정, 합격선 적용, 기록 파일)만 시험한다.
// 측정 자체는 기준 기기에서 사람이 pnpm bench:engine-device로 실행한다(README.md).
export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/metrics.ts'],
      reporter: ['text', 'json-summary'],
      thresholds: { lines: 85, functions: 85, branches: 85, statements: 85 },
    },
  },
});
