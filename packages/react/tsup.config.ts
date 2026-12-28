import { defineConfig } from 'tsup';

// @erd-js/react 배포 빌드(SPEC-UI-001 M5, design.md §5·§7). 진입점 하나, ESM 전용(core와 같다).
// peer(react, react-dom, @erd-js/core)는 묶지 않는다: package.json peerDependencies는 tsup이 자동으로 외부로 둔다.
export default defineConfig({
  entry: { index: 'src/index.ts' },
  format: ['esm'],
  platform: 'neutral',
  target: 'es2022',
  dts: true,
  sourcemap: true,
  clean: true,
  // treeshake(rollup 후처리)는 쓰지 않는다: rollup이 모듈 최상위 지시어 "use client"를 지운다(research.md U2, plan.md B-1,
  // M5 첫 빌드에서 'Module level directives cause errors when bundled, "use client" … was ignored' 확인).
  // esbuild는 진입 파일 첫 줄의 지시어를 결과물 첫 줄에 남긴다. scripts/check-dist.mjs가 결과물을 검사한다
  treeshake: false,
});
