import { defineConfig } from 'vitest/config';

// erd-js VS Code 확장 공용 모듈 단위 시험 설정. 두 확장(apps/vscode-extension, apps/vscode-markdown)과 같은 85% 게이트를 둔다.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      // src/build.ts는 뺀다: esbuild를 실제로 돌려 dist/에 쓰는 빌드 접착 코드라, 두 확장의 build 단계(번들 검사 포함)와
      // 실제 VS Code 스모크 시험이 확인한다. 그 안의 판단(워커 식 바꾸기, 번들 검사, 제3자 고지문)은 아래 모듈에 있고 여기서 시험한다
      include: ['src/**/*.ts'],
      exclude: ['src/build.ts'],
      reporter: ['text', 'json-summary'],
      thresholds: { lines: 85, functions: 85, branches: 85, statements: 85 },
    },
  },
});
