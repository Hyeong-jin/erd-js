import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    // core를 빌드하지 않고도 테스트가 돌도록 core 소스를 직접 가리킨다 (tsconfig.json paths와 같은 대응).
    alias: {
      '@erd-js/core/model': fileURLToPath(new URL('../core/src/model/index.ts', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      reporter: ['text', 'json-summary'],
      thresholds: { lines: 85, functions: 85, branches: 85, statements: 85 },
    },
  },
});
