import { defineConfig } from 'tsup';

// @erd-js/cli 실행 파일 빌드(SPEC-CLI-001 design.md DD8·§9). 진입점 하나(src/cli.ts), Node용 ESM.
// src/cli.ts 첫 줄의 `#!/usr/bin/env node`는 결과물 첫 줄로 옮겨지고, tsup은 `#!`로 시작하는 결과물에 실행 권한(0755)을 준다.
// @erd-js/core는 peer가 아니라 런타임 dependencies다(DD7): 실행 파일은 혼자 설치되어 돌아야 하고,
// 힌트 목록이 core의 오류 코드에 묶이므로 같은 판의 core가 필요하다. tsup은 dependencies를 묶지 않고 외부로 둔다.
// 프로그램용 API를 내지 않으므로 타입 선언은 만들지 않는다.
export default defineConfig({
  entry: { cli: 'src/cli.ts' },
  format: ['esm'],
  platform: 'node',
  target: 'node20',
  dts: false,
  sourcemap: true,
  clean: true,
  splitting: false,
  treeshake: true,
});
