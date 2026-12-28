import { defineConfig } from 'vitest/config';

// 대리 지표 도구의 계산부(기준선 항목, 허용 오차 비교)만 시험한다. 측정 자체는 check·baseline:update(브라우저 실행).
export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/baseline.ts', 'src/compare.ts'],
      reporter: ['text', 'json-summary'],
      thresholds: { lines: 85, functions: 85, branches: 85, statements: 85 },
    },
  },
});
