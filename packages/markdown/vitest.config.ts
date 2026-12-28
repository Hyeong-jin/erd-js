import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

// @erd-js/markdown 단위 시험 설정(SPEC-UI-001 M2). 순수 로직(블록 찾기, 엔진 풀 상태 기계, 어댑터, 이스케이프)과
// happy-dom으로 돌리는 DOM 연결 시험이다. 브라우저 동작(실제 WebGL2, IntersectionObserver, 컨텍스트 손실)은 e2e(Playwright)가 본다.
export default defineConfig({
  // core 소스 시험 빌드와 같은 값(core vitest.config.ts)
  define: { __ERD_DEV__: 'true' },
  resolve: {
    alias: [
      // core를 빌드하지 않고 소스로 시험한다(tsconfig.json paths와 같은 대응)
      { find: /^@erd-js\/core$/, replacement: here('../core/src/index.ts') },
    ],
  },
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      reporter: ['text', 'json-summary'],
      // 커버리지 게이트(spec.md §4 테스트: 마크다운 패키지 85% 이상)
      thresholds: { lines: 85, functions: 85, branches: 85, statements: 85 },
    },
  },
});
