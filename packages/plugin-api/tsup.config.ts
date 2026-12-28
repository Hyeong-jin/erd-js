import { defineConfig } from 'tsup';

// @erd-js/plugin-api 빌드(SPEC-PLUGIN-001 REQ-PLG-004). 타입 선언(dist/index.d.ts)이 목적이고,
// src가 타입만 내보내므로 dist/index.js는 빈 모듈이다(AC-PLG-004가 확인). peer @erd-js/core는 묶지 않는다.
export default defineConfig({
  entry: { index: 'src/index.ts' },
  format: ['esm'],
  platform: 'neutral',
  target: 'es2022',
  dts: true,
  clean: true,
  splitting: false,
  treeshake: true,
});
