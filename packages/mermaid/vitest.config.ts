import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

// @erd-js/mermaid 단위 시험 설정(SPEC-MERMAID-001 M1). core를 빌드하지 않고 소스로 시험한다(tsconfig.json paths와 같은 대응).
export default defineConfig({
  resolve: {
    alias: {
      '@erd-js/core/model': here('../core/src/model/index.ts'),
    },
  },
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      reporter: ['text', 'json-summary'],
      // 커버리지 게이트(spec.md §4.4: packages/mermaid 네 지표 85%, @erd-js/ddl과 같음)
      thresholds: { lines: 85, functions: 85, branches: 85, statements: 85 },
    },
  },
});
