// erd-js VS Code 확장(ERD 편집기) 빌드 (SPEC-VSCODE-001 design.md §1.2, §4.2, plan.md M1).
//
// 세 번 묶는다(esbuild 설정과 검사는 @erd-js/vscode-common/build가 두 확장에 같게 둔다):
//   1. 워커 소스: core layout-worker-entry.ts를 자체 완결 ESM 문자열로(파일로 쓰지 않음)
//   2. 웹뷰: src/webview/main.ts → dist/webview.js (IIFE, 브라우저). core layout-client.ts의 워커 식은 번들 안에서만 1의 문자열로 만든
//      blob: URL로 바꾼다(@erd-js/vscode-common/worker-rewrite, 패키지 파일은 그대로). 모듈 워커({ type: 'module' })를 blob: URL로 연다(스파이크 M1-4).
//      묶은 뒤 dist/webview.js를 검사한다: 원래 워커 식·import.meta가 남거나 blob: 워커 식이 없으면 빌드를 멈춘다(AC-VSC-015)
//   3. 확장 호스트: src/host/extension.ts → dist/extension.js (CJS 하나, vscode만 외부)
// 그 뒤 세 번들의 입력 중 node_modules 패키지(js-yaml)의 라이선스 전문을 dist/ThirdPartyNotices.txt로 쓴다.
// 마크다운 미리보기 스크립트(dist/preview.js)는 erd-js-markdown 확장(apps/vscode-markdown)이 따로 묶는다.
// 작업 공간 패키지(@erd-js/*)는 tsconfig.json paths와 package.json exports로 소스를 직접 묶는다(패키지 dist/가 없어도 빌드된다).
//
// 플래그: --spike  수동·합성 입력 점검용 설치본(웹뷰 진단 보고와 출력 채널 관찰 기록을 Production 모드에서도 켬, __ERD_SPIKE__).
//                  M1 스파이크 띠(경로 바꾸기)는 M3b에서 없앴다. 가로채기는 늘 경로 M이다
//         --smoke  스모크 시험(smoke/*.test.ts)도 out/smoke/로 묶는다(@vscode/test-cli가 실행)
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  browserBundle,
  buildLayoutWorker,
  hostBundle,
  smokeBundle,
  writeThirdPartyNotices,
} from '@erd-js/vscode-common/build';

const root = fileURLToPath(new URL('..', import.meta.url));
const args = new Set(process.argv.slice(2));
const spike = args.has('--spike');
const smoke = args.has('--smoke');
const ctx = {
  label: 'erd-js-vscode',
  root,
  repoRoot: fileURLToPath(new URL('../../..', import.meta.url)),
  tsconfig: join(root, 'tsconfig.json'),
  define: { __ERD_DEV__: 'false', __ERD_SPIKE__: String(spike) },
  minify: !spike,
};

// dist/를 비우고 시작한다: 예전 빌드가 남긴 파일(나누기 전의 dist/preview.js 등)이 .vsix에 섞이지 않게 한다
await rm(join(root, 'dist'), { recursive: true, force: true });

// 1. 워커 소스
const worker = await buildLayoutWorker(ctx);

// 2. 웹뷰
const webview = await browserBundle(ctx, {
  entry: 'src/webview/main.ts',
  outfile: join(root, 'dist/webview.js'),
  workerSource: worker.source,
});

// 3. 확장 호스트
const host = await hostBundle(ctx, {
  entry: 'src/host/extension.ts',
  outfile: join(root, 'dist/extension.js'),
});

const notices = await writeThirdPartyNotices(
  ctx,
  [...worker.inputs, ...webview.inputs, ...host],
  join(root, 'dist/ThirdPartyNotices.txt'),
);
if (notices.length === 0) {
  // .vsix 허용 목록(src/logic/vsix-files.ts)은 고지문을 필수로 둔다. 제3자 코드가 빠졌으면 그 목록도 함께 고친다
  throw new Error('erd-js-vscode: expected third-party code (js-yaml) in the bundles');
}

const smokeFiles = smoke ? await smokeBundle(ctx) : 0;

console.log(
  `erd-js-vscode: built dist/extension.js, dist/webview.js, dist/ThirdPartyNotices.txt (worker ${worker.source.length} B, ` +
    `webview ${Buffer.byteLength(webview.code)} B, third-party ${notices.join(' ')}` +
    `${spike ? ', spike' : ''}${smoke ? `, smoke ${smokeFiles} files` : ''})`,
);
