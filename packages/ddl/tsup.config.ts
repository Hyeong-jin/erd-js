import { defineConfig } from 'tsup';

// @erd-js/ddl 배포 빌드(SPEC-DB-001 M4, design.md §1.1·§9.2). ESM 전용(core·@erd-js/markdown과 같다).
// 진입점 둘: 루트 index(다섯 어댑터)와 extend(createDdlAdapter, SPEC-PLUGIN-001 design.md §8). splitting으로 생성기·해석기를
// 공유 청크 하나에 두어 두 진입점을 함께 쓰는 앱에 같은 코드가 두 번 들지 않게 한다.
// peer(@erd-js/core와 그 서브패스 /model·/dialects)는 묶지 않는다: package.json peerDependencies는 tsup이 자동으로 외부로 둔다.
export default defineConfig({
  entry: { index: 'src/index.ts', extend: 'src/extend.ts' },
  format: ['esm'],
  platform: 'neutral',
  target: 'es2022',
  dts: true,
  sourcemap: true,
  clean: true,
  splitting: true,
  treeshake: true,
});
