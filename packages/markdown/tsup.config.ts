import { defineConfig } from 'tsup';

// @erd-js/markdown 배포 빌드(SPEC-UI-001 M2, design.md §6·§7). 진입점 셋, ESM 전용(core와 같다).
// 어댑터 둘(markdown-it, remark)은 런타임 import가 없는 독립 파일이다(REQ-UI-017). 공유 청크를 만들지 않도록 splitting을 끈다.
// peer(@erd-js/core, 마크다운 도구)는 묶지 않는다: package.json peerDependencies는 tsup이 자동으로 외부로 둔다.
export default defineConfig({
  entry: {
    index: 'src/index.ts',
    'markdown-it': 'src/markdown-it.ts',
    remark: 'src/remark.ts',
  },
  format: ['esm'],
  platform: 'neutral',
  target: 'es2022',
  dts: true,
  sourcemap: true,
  clean: true,
  splitting: false,
  treeshake: true,
});
