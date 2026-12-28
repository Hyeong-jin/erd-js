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
    // 전체 규모(테이블 1만 개) 데이터를 프로필마다 만드므로 기본 5초보다 넉넉히 둔다.
    testTimeout: 60_000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      reporter: ['text', 'json-summary'],
      // 커버리지 게이트 (plan.md §E.1 패키지별 85%). 이 생성기는 SPEC-ENGINE-001 벤치마크도 쓰므로 core와 같은 값이다.
      thresholds: { lines: 85, functions: 85, branches: 85, statements: 85 },
    },
  },
});
