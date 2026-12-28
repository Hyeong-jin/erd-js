import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const packageSource = (path: string): string =>
  fileURLToPath(new URL(`../../packages/${path}`, import.meta.url));

// erd-js 마크다운 ERD 미리보기 확장 단위 시험 설정. ERD 편집기(apps/vscode-extension)와 같은 방식이다:
// vscode를 import하지 않는 논리 모듈만 vitest로 시험하고, 실제 VS Code 시험은 smoke/(@vscode/test-cli)가 맡는다.
// 패키지 소스를 직접 가리킨다(tsconfig.json paths와 같은 대응).
export default defineConfig({
  resolve: {
    alias: [
      { find: /^@erd-js\/core$/, replacement: packageSource('core/src/index.ts') },
      { find: /^@erd-js\/core\/model$/, replacement: packageSource('core/src/model/index.ts') },
      { find: /^@erd-js\/core\/yaml$/, replacement: packageSource('core/src/yaml/index.ts') },
      { find: /^@erd-js\/core\/ui$/, replacement: packageSource('core/src/ui/index.ts') },
      {
        find: /^@erd-js\/core\/dialects$/,
        replacement: packageSource('core/src/dialects/index.ts'),
      },
      { find: /^@erd-js\/markdown$/, replacement: packageSource('markdown/src/index.ts') },
      {
        find: /^@erd-js\/markdown\/markdown-it$/,
        replacement: packageSource('markdown/src/markdown-it.ts'),
      },
      { find: /^@erd-js\/mermaid$/, replacement: packageSource('mermaid/src/index.ts') },
    ],
  },
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      // 커버리지 게이트 범위는 논리 모듈(src/logic/**)뿐이다. 네 지표 모두 85%(ERD 편집기와 같은 게이트, REQ-VSC-024).
      // 접착 모듈을 빼는 까닭: src/host/extension.ts는 확장 진입점이라 실제 VS Code 스모크 시험(smoke/markdown.test.ts)이 확인하고,
      // src/preview/**(main.ts·idb.ts)는 미리보기 DOM·IndexedDB·WebGL2에서 엔진을 시작하는 코드라 스모크가 안을 볼 수 없어
      // 수동 점검(SPEC-MDVIEW-001 acceptance.md P-1~P-6)이 맡는다. 판단은 모두 논리 모듈에 두고 접착 모듈은 그것을 잇기만 한다
      include: ['src/logic/**/*.ts'],
      reporter: ['text', 'json-summary'],
      thresholds: { lines: 85, functions: 85, branches: 85, statements: 85 },
    },
  },
});
