import { defineConfig } from 'vitest/config';

// vscode를 import하지 않는 논리 모듈만 시험한다(apps/vscode-extension과 같은 방식).
// 접착 모듈(src/host)은 진짜 VS Code 창에서 가짜 로그인 서버로 확인한다
export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/logic/**/*.ts'],
      reporter: ['text', 'json-summary'],
      thresholds: { lines: 85, functions: 85, branches: 85, statements: 85 },
    },
  },
});
