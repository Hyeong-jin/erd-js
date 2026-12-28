import { defineConfig } from 'tsup';
import { squeezeGlslPlugin } from './scripts/squeeze-glsl.js';

// 진입점마다 따로 빌드한다 (design.md §2). 출력 이름이 package.json의 exports 경로와 맞아야 한다.
export default defineConfig({
  entry: {
    index: 'src/index.ts',
    model: 'src/model/index.ts',
    yaml: 'src/yaml/index.ts',
    layout: 'src/layout/index.ts',
    // 내장 UI(SPEC-UI-001 M1, design.md §1): 엔진 진입점(index)이 import하지 않는 별도 진입점이다(REQ-UI-002)
    ui: 'src/ui/index.ts',
    // 다섯 DB 기본 대응표와 물리 타입 글자 유도(SPEC-DB-001 M1, design.md §1.1). /model과 따로 둬 /model 번들을 키우지 않는다(D-7)
    dialects: 'src/dialects/index.ts',
    // 플러그인 런타임(SPEC-PLUGIN-001 design.md S-12, D-4): 루트·/model·/ui가 import하지 않는 별도 진입점이다.
    // 플러그인을 쓰지 않는 앱 번들에는 0바이트(scripts/bundle-size.mjs plugins-separation 검사)
    plugins: 'src/plugins/index.ts',
    // PNG 만들기(2026-12-24): 루트가 import하지 않는 별도 진입점. 내장 UI의 파일 메뉴는 누를 때 import('./image.js')로 싣는다
    image: 'src/image/index.ts',
    // 자동 배치 모듈 워커(SPEC-ENGINE-001 T-060, design.md §7): createErd가 new URL('./layout-worker.js', import.meta.url)로 연다.
    // package.json exports에는 넣지 않는다(공개 진입점이 아니라 같은 폴더의 별도 청크)
    'layout-worker': 'src/render/layout-worker-entry.ts',
    // 배치 요청 실행기(SPEC-LAYOUT-001 design.md §14.1): 메인 스레드 대체가 await import('./layout-runner.js')로 싣는 지연 청크.
    // 진입점으로 둬 파일 이름을 고정한다(해시 청크가 아님). package.json exports에는 넣지 않는다
    'layout-runner': 'src/render/layout-runner.ts',
  },
  // ESM 전용. 이유는 M8a 보고(progress.md §E.2 M8a) 참고.
  format: ['esm'],
  // 브라우저, Node, Web Worker 어디서나 import하므로 특정 플랫폼 내장 모듈을 가정하지 않는다.
  platform: 'neutral',
  target: 'es2022',
  dts: true,
  sourcemap: true,
  clean: true,
  // 루트 진입점이 model·layout을 다시 내보내므로 공유 코드는 청크로 나눠 중복을 막는다.
  splitting: true,
  treeshake: true,
  // 배포 빌드는 GL 계측 래퍼 연결 코드를 지운다 (SPEC-ENGINE-001 design.md §9.1). 시험 빌드는 vitest.config.ts에서 true.
  define: { __ERD_DEV__: 'false' },
  esbuildPlugins: [squeezeGlslPlugin],
});
