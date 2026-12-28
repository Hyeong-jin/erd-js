import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

// @erd-js/plugin-domain 시험 설정(SPEC-PLUGIN-001 M6). 다른 패키지는 빌드하지 않고 소스로 시험한다(tsconfig.json paths와 같은 대응).
// '@erd-js/ddl'은 하위 경로 '@erd-js/ddl/extend'를 가로채지 않게 정확히 맞춘다.
// 자기 완결 검사(test/self-contained.test.ts)와 폴더 검사만 빌드된 dist/를 읽는다(pnpm build 뒤)
export default defineConfig({
  // 복사·붙여넣기 시험이 띄우는 편집기의 내부 손잡이(onInternals)는 개발 빌드에서만 열린다(core vitest.config.ts와 같음)
  define: { __ERD_DEV__: 'true' },
  resolve: {
    alias: [
      { find: /^@erd-js\/core\/model$/, replacement: here('../core/src/model/index.ts') },
      { find: /^@erd-js\/core\/dialects$/, replacement: here('../core/src/dialects/index.ts') },
      { find: /^@erd-js\/core\/plugins$/, replacement: here('../core/src/plugins/index.ts') },
      { find: /^@erd-js\/ddl$/, replacement: here('../ddl/src/index.ts') },
      { find: /^@erd-js\/ddl\/extend$/, replacement: here('../ddl/src/extend.ts') },
    ],
  },
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      reporter: ['text', 'json-summary'],
      // 커버리지 게이트(plan.md §E E3): 네 지표 85% 이상
      thresholds: { lines: 85, functions: 85, branches: 85, statements: 85 },
    },
  },
});
