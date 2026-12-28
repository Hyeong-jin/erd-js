import { copyFile } from 'node:fs/promises';
import { defineConfig } from 'tsup';

// @erd-js/plugin-domain 빌드(SPEC-PLUGIN-001 REQ-PLG-003·023, plan.md §F.7). 결과물 폴더 dist/가 곧 플러그인 폴더다:
// 선언 파일 erd-plugin.json과 부분 파일 core.mjs·web.mjs(SPEC-PLUGIN-002 M5, design.md §9). 부분 파일은 각각 묶음 하나이고
// 아무것도 import하지 않는다(src는 타입만 import하므로 지워진다. test/self-contained.test.ts·web-self-contained.test.ts가
// esbuild 메타파일로 확인한다). splitting이 꺼져 있어 두 진입점이 청크를 나눠 갖지 않는다.
export default defineConfig({
  entry: { core: 'src/core.ts', web: 'src/web.ts' },
  format: ['esm'],
  outExtension: () => ({ js: '.mjs' }),
  platform: 'neutral',
  target: 'es2022',
  dts: false,
  sourcemap: false,
  clean: true,
  splitting: false,
  treeshake: true,
  // 바깥으로 남길 것이 없다: 모든 import를 묶음 안에 넣는다(타입 import는 지워진다)
  noExternal: [/.*/],
  async onSuccess() {
    await copyFile('erd-plugin.json', 'dist/erd-plugin.json');
  },
});
