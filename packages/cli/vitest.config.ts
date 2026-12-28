import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import type { Plugin } from 'vitest/config';

const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

// @MX:NOTE: [AUTO] 시험이 빌드와 같은 문자열을 보게 하는 장치(SPEC-AGENT-001 design.md D-a, plan.md R1). vite는 `.txt`
// 가져오기를 자산 주소('/erd-syntax.txt')로 바꾸므로, 그보다 먼저(enforce: 'pre') 파일 글 전체를 기본 내보내기 문자열로 준다.
// 빌드(tsup/esbuild)는 `.txt`에 text 로더를 기본으로 쓴다. 이 플러그인을 빼면 syntax-summary.test.ts의 R1 시험이 실패한다.
const textFiles = (): Plugin => ({
  name: 'erd-cli-text-files',
  enforce: 'pre',
  load(id) {
    const path = id.split('?')[0] ?? id;
    if (!path.endsWith('.txt')) return null;
    return `export default ${JSON.stringify(readFileSync(path, 'utf8'))};`;
  },
});

// @erd-js/cli 단위 시험 설정(SPEC-CLI-001 M2). core를 빌드하지 않고 소스로 시험한다(tsconfig.json paths와 같은 대응).
// 시험 범위는 test/**/*.test.ts뿐이다(평가 자료 eval/은 들지 않는다, design.md §8.1).
export default defineConfig({
  plugins: [textFiles()],
  resolve: {
    alias: {
      '@erd-js/core/model': here('../core/src/model/index.ts'),
      '@erd-js/core/yaml': here('../core/src/yaml/index.ts'),
      '@erd-js/core/dialects': here('../core/src/dialects/index.ts'),
      '@erd-js/core/layout': here('../core/src/layout/index.ts'),
    },
  },
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    // 자식 프로세스 시험(usage.test.ts)이 쓰는 dist/cli.js를 시험 전에 한 번 빌드한다.
    globalSetup: ['test/global-setup.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      // 실행 진입점은 process 처리만 하는 얇은 껍데기라 자식 프로세스에서만 돈다.
      // 커버리지는 run(argv, io)에서 재고, cli.ts는 test:node(scripts/node-smoke.mjs)와 usage.test.ts가 본다(plan.md §B R8).
      exclude: ['src/cli.ts'],
      reporter: ['text', 'json-summary'],
      // 커버리지 게이트(REQ-CLI-023, AC-CLI-024): 네 지표 모두 85% 이상
      thresholds: { lines: 85, functions: 85, branches: 85, statements: 85 },
    },
  },
});
