import { defineConfig } from 'tsup';

// @erd-js/mermaid 배포 빌드(SPEC-MERMAID-001 M1, design.md §12.1). 진입점 하나, ESM 전용(@erd-js/ddl과 같다).
// peer(@erd-js/core와 그 서브패스 /model)는 묶지 않는다: package.json peerDependencies는 tsup이 자동으로 외부로 둔다.
export default defineConfig({
  entry: { index: 'src/index.ts' },
  format: ['esm'],
  platform: 'neutral',
  target: 'es2022',
  dts: true,
  sourcemap: true,
  clean: true,
  splitting: false,
  treeshake: true,
});
