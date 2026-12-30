import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const packageSource = (path: string): string =>
  fileURLToPath(new URL(`../../packages/${path}`, import.meta.url));

// erd-js VS Code 확장 단위 시험 설정(SPEC-VSCODE-001 design.md §7.1). vscode를 import하지 않는 논리 모듈만 vitest로 시험한다.
// 패키지 소스를 직접 가리킨다(tsconfig.json paths와 같은 대응). 실제 VS Code 시험은 smoke/(@vscode/test-cli)가 맡는다.
export default defineConfig({
  resolve: {
    alias: [
      { find: /^@erd-js\/core$/, replacement: packageSource('core/src/index.ts') },
      { find: /^@erd-js\/core\/model$/, replacement: packageSource('core/src/model/index.ts') },
      { find: /^@erd-js\/core\/yaml$/, replacement: packageSource('core/src/yaml/index.ts') },
      { find: /^@erd-js\/core\/layout$/, replacement: packageSource('core/src/layout/index.ts') },
      { find: /^@erd-js\/core\/ui$/, replacement: packageSource('core/src/ui/index.ts') },
      {
        find: /^@erd-js\/core\/dialects$/,
        replacement: packageSource('core/src/dialects/index.ts'),
      },
      { find: /^@erd-js\/ddl$/, replacement: packageSource('ddl/src/index.ts') },
      { find: /^@erd-js\/mermaid$/, replacement: packageSource('mermaid/src/index.ts') },
      // @erd-js/vscode-common은 package.json exports가 .ts 소스를 가리키므로 별칭이 필요 없다
    ],
  },
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      // 커버리지 게이트 범위는 논리 모듈(src/logic/**)뿐이다(REQ-VSC-024, AC-VSC-024, design.md §1.4). 네 지표 모두 85%.
      // 접착 모듈을 빼는 까닭: src/host/**(extension.ts·provider.ts·commands.ts)는 vscode API를 부르므로 Node의 vitest에서
      // 불러올 수 없고 실제 VS Code 스모크 시험(smoke/)이 확인한다. src/webview/main.ts는 acquireVsCodeApi·WebGL2·웹뷰 DOM으로
      // 엔진을 시작하는 코드라 스모크 시험이 안을 볼 수 없어 수동 점검(acceptance.md §2 V-1~V-7)이 맡는다.
      // 판단은 모두 논리 모듈에 두고 접착 모듈은 그것을 잇기만 한다(vscode import 금지는 eslint.config.js 규칙이 막는다)
      include: ['src/logic/**/*.ts'],
      reporter: ['text', 'json-summary'],
      thresholds: { lines: 85, functions: 85, branches: 85, statements: 85 },
    },
  },
});
