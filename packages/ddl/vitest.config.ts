import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

// @erd-js/ddl 단위 시험 설정(SPEC-DB-001 M4). core를 빌드하지 않고 소스로 시험한다(tsconfig.json paths와 같은 대응).
export default defineConfig({
  resolve: {
    alias: {
      '@erd-js/core/model': here('../core/src/model/index.ts'),
      '@erd-js/core/dialects': here('../core/src/dialects/index.ts'),
    },
  },
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      reporter: ['text', 'json-summary'],
      // 커버리지 게이트(acceptance.md §3: core와 @erd-js/ddl 라인 커버리지 85% 이상)
      thresholds: { lines: 85, functions: 85, branches: 85, statements: 85 },
    },
  },
});
