import { fileURLToPath } from 'node:url';
import { defineConfig, type Alias } from 'vite';
import { erdLayoutWorker } from './vite-plugins/layout-worker.ts';

const packageSource = (path: string): string =>
  fileURLToPath(new URL(`../../packages/${path}`, import.meta.url));

/**
 * @erd-js/* import를 각 패키지 소스로 돌린다(tsconfig.json paths와 같은 대응).
 * 루트 `pnpm build`가 패키지와 이 앱을 함께 빌드하므로, 패키지 dist/가 아직 없어도 사이트가 빌드되게 한다.
 * 정규식 끝(`$`)으로 고정해 `@erd-js/core`가 `@erd-js/core/model`을 가로채지 않게 한다.
 */
export const sourceAliases: Alias[] = [
  { find: /^@erd-js\/core$/, replacement: packageSource('core/src/index.ts') },
  { find: /^@erd-js\/core\/model$/, replacement: packageSource('core/src/model/index.ts') },
  { find: /^@erd-js\/core\/yaml$/, replacement: packageSource('core/src/yaml/index.ts') },
  { find: /^@erd-js\/core\/ui$/, replacement: packageSource('core/src/ui/index.ts') },
  { find: /^@erd-js\/core\/image$/, replacement: packageSource('core/src/image/index.ts') },
  { find: /^@erd-js\/core\/dialects$/, replacement: packageSource('core/src/dialects/index.ts') },
  // 성능 페이지(src/perf/dataset.ts)만 쓴다: 브라우저에서 벤치마크 데이터를 만들고 위치를 채운다
  { find: /^@erd-js\/core\/layout$/, replacement: packageSource('core/src/layout/index.ts') },
  { find: /^@erd-js\/bench-data$/, replacement: packageSource('bench-data/src/index.ts') },
  { find: /^@erd-js\/ddl$/, replacement: packageSource('ddl/src/index.ts') },
  { find: /^@erd-js\/react$/, replacement: packageSource('react/src/index.ts') },
  { find: /^@erd-js\/markdown$/, replacement: packageSource('markdown/src/index.ts') },
  {
    find: /^@erd-js\/markdown\/markdown-it$/,
    replacement: packageSource('markdown/src/markdown-it.ts'),
  },
  // Mermaid 페이지(SPEC-SITE-003 /mermaid)만 쓴다: 브라우저에서 erDiagram 글을 스키마로 바꾼다
  { find: /^@erd-js\/mermaid$/, replacement: packageSource('mermaid/src/index.ts') },
  // 플러그인 페이지(SPEC-PLUGIN-002 M6 /plugins)만 쓴다: 런타임 진입점과 도메인 플러그인. 도메인 플러그인은 exports 없이 dist/를
  // 배포하므로 페이지는 배포 파일 경로(dist/core.mjs·web.mjs·erd-plugin.json)로 가져오고, 여기서 소스로 돌린다(빌드 없이 돈다)
  { find: /^@erd-js\/core\/plugins$/, replacement: packageSource('core/src/plugins/index.ts') },
  {
    find: /^@erd-js\/plugin-domain\/dist\/core\.mjs$/,
    replacement: packageSource('plugin-domain/src/core.ts'),
  },
  {
    find: /^@erd-js\/plugin-domain\/dist\/web\.mjs$/,
    replacement: packageSource('plugin-domain/src/web.ts'),
  },
  {
    find: /^@erd-js\/plugin-domain\/dist\/erd-plugin\.json$/,
    replacement: packageSource('plugin-domain/erd-plugin.json'),
  },
];

export default defineConfig({
  // core 배포 빌드(tsup.config.ts)와 같은 값: GL 계측 래퍼 연결 코드를 지운다
  define: { __ERD_DEV__: 'false' },
  resolve: { alias: sourceAliases },
  // 자동 배치 워커를 개발 서버와 빌드 모두에서 진짜 워커로 연다(vite-plugins/layout-worker.ts)
  plugins: [erdLayoutWorker()],
  // core는 워커를 { type: 'module' }로 연다
  worker: { format: 'es' },
  build: {
    outDir: 'dist',
    target: 'es2022',
  },
});
