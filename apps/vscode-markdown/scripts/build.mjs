// erd-js 마크다운 ERD 미리보기 확장 빌드 (SPEC-MDVIEW-001 design.md §7.2).
//
// 세 번 묶는다(esbuild 설정과 검사는 @erd-js/vscode-common/build가 ERD 편집기 확장과 같게 둔다):
//   1. 워커 소스: core layout-worker-entry.ts를 자체 완결 ESM 문자열로(파일로 쓰지 않음)
//   2. 미리보기 스크립트: src/preview/main.ts → dist/preview.js (IIFE 고전 스크립트, REQ-MDV-023).
//      엄격한 미리보기 CSP는 blob: 워커를 막지만 엔진이 메인 스레드로 배치한다(스파이크 S2). 워커 식 바꾸기는 번들 안에서 정확히 1번이다.
//      엔진 버전 문자열(__ERD_PREVIEW_VERSION__, 이미지 캐시 키)은 쓰지 않는 빌드의 metafile로 얻은 저장소 소스 파일(워커 소스 포함)의
//      경로·내용 해시다(src/logic/engine-version.ts, 형식 `<확장 버전>+<16진 12자>`)
//   3. 확장 호스트: src/host/extension.ts → dist/extension.js (CJS 하나, vscode만 외부, extendMarkdownIt만 돌려줌)
// 그 뒤 번들 입력 중 node_modules 패키지가 있으면 그 라이선스 전문을 dist/ThirdPartyNotices.txt로 쓴다(지금은 없음 → 쓰지 않는다).
// 작업 공간 패키지(@erd-js/*)는 tsconfig.json paths와 package.json exports로 소스를 직접 묶는다(패키지 dist/가 없어도 빌드된다).
//
// 플래그: --spike  축약하지 않은 점검용 설치본(__ERD_SPIKE__)
//         --smoke  스모크 시험(smoke/*.test.ts)도 out/smoke/로 묶는다(@vscode/test-cli가 실행)
// 미리보기 스파이크(S1·S2·S4·S6) 확장은 scripts/build-preview-spike.mjs가 따로 묶는다.
import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import {
  BROWSER_TARGET,
  browserBundle,
  buildLayoutWorker,
  hostBundle,
  layoutWorkerPlugin,
  smokeBundle,
  writeThirdPartyNotices,
} from '@erd-js/vscode-common/build';
import {
  ENGINE_VERSION_PATTERN,
  engineVersion,
  isVersionSource,
} from '../src/logic/engine-version.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
const args = new Set(process.argv.slice(2));
const spike = args.has('--spike');
const smoke = args.has('--smoke');
const ctx = {
  label: 'erd-js-markdown',
  root,
  repoRoot,
  tsconfig: join(root, 'tsconfig.json'),
  define: { __ERD_DEV__: 'false', __ERD_SPIKE__: String(spike) },
  minify: !spike,
};
const manifest = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));

// dist/를 비우고 시작한다: 예전 빌드가 남긴 파일이 .vsix에 섞이지 않게 한다
await rm(join(root, 'dist'), { recursive: true, force: true });

// 1. 워커 소스. metafile은 엔진 버전 문자열의 입력이다
const worker = await buildLayoutWorker(ctx);

// 2. 미리보기 스크립트. 먼저 쓰지 않는 빌드로 입력 파일 목록을 얻어 엔진 버전 문자열을 정한다
const previewEntry = 'src/preview/main.ts';
const probe = await build({
  entryPoints: [join(root, previewEntry)],
  absWorkingDir: repoRoot,
  bundle: true,
  write: false,
  metafile: true,
  format: 'iife',
  platform: 'browser',
  target: BROWSER_TARGET,
  tsconfig: ctx.tsconfig,
  define: { ...ctx.define, __ERD_PREVIEW_VERSION__: '""' },
  plugins: [layoutWorkerPlugin(ctx.label, worker.source).plugin],
  logLevel: 'warning',
});
const inputPaths = [...new Set([...Object.keys(probe.metafile.inputs), ...worker.inputs])].filter(
  isVersionSource,
);
const previewVersion = engineVersion(
  manifest.version,
  await Promise.all(
    inputPaths.map(async (path) => ({ path, content: await readFile(join(repoRoot, path)) })),
  ),
);
if (!ENGINE_VERSION_PATTERN.test(previewVersion)) {
  throw new Error(`erd-js-markdown: bad preview engine version ${previewVersion}`);
}
const preview = await browserBundle(ctx, {
  entry: previewEntry,
  outfile: join(root, 'dist/preview.js'),
  workerSource: worker.source,
  define: { __ERD_PREVIEW_VERSION__: JSON.stringify(previewVersion) },
});
// 고전 스크립트여야 한다(문자열 previewScripts 항목은 module이 아니다, design.md §7.1)
if (/^\s*(import|export)\b/m.test(preview.code)) {
  throw new Error('erd-js-markdown: dist/preview.js has a top-level import or export');
}
if (!preview.code.includes(JSON.stringify(previewVersion))) {
  throw new Error('erd-js-markdown: dist/preview.js does not carry the engine version string');
}

// 3. 확장 호스트
const host = await hostBundle(ctx, {
  entry: 'src/host/extension.ts',
  outfile: join(root, 'dist/extension.js'),
});

const notices = await writeThirdPartyNotices(
  ctx,
  [...worker.inputs, ...preview.inputs, ...host],
  join(root, 'dist/ThirdPartyNotices.txt'),
);

const smokeFiles = smoke ? await smokeBundle(ctx) : 0;

console.log(
  `erd-js-markdown: built dist/extension.js, dist/preview.js (worker ${worker.source.length} B, ` +
    `preview ${Buffer.byteLength(preview.code)} B, engine version ${previewVersion} from ${inputPaths.length} sources, ` +
    `third-party ${notices.length === 0 ? 'none' : notices.join(' ')}` +
    `${spike ? ', spike' : ''}${smoke ? `, smoke ${smokeFiles} files` : ''})`,
);
