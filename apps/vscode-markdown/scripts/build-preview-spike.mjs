// 미리보기 스파이크 빌드 (SPEC-MDVIEW-001 plan.md §F M3 S1·S2·S4·S6). 출하하는 확장과 따로 묶는다.
//
// 결과(모두 out/ 아래, gitignore·.vscodeignore 대상이라 .vsix에 들지 않는다):
//   out/preview-spike/package.json   스파이크 확장 매니페스트(markdown.markdownItPlugins, markdown.previewScripts). 여기서 쓴다
//   out/preview-spike/extension.js   smoke/preview-spike/host.ts (CJS, extendMarkdownIt만 돌려줌)
//   out/preview-spike/preview.js     smoke/preview-spike/preview.ts (고전 IIFE, 실제 renderErdBlocks + 관찰 상자)
//   out/preview-spike-smoke/*.js     smoke/preview-spike/*.test.ts (S6 스모크, smoke/preview-spike/vscode-test.mjs가 돌림)
// 미리보기 번들은 실제 웹뷰 빌드와 같은 방식(IIFE, chrome102, 워커 식 blob: 바꾸기, checkWebviewBundle)이다(design.md §7.2).
// 실제 확장의 package.json·dist/·scripts/build.mjs는 바꾸지 않는다. 워커 식 바꾸기·번들 검사는 @erd-js/vscode-common/worker-rewrite를 쓴다.
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { checkWebviewBundle, rewriteLayoutWorkerUrl } from '@erd-js/vscode-common/worker-rewrite';

const root = fileURLToPath(new URL('..', import.meta.url));
const spikeSrc = join(root, 'smoke/preview-spike');
const outDir = join(root, 'out/preview-spike');
const smokeOut = join(root, 'out/preview-spike-smoke');
const tsconfig = join(root, 'tsconfig.json');
const define = { __ERD_DEV__: 'false', __ERD_SPIKE__: 'true' };

const worker = await build({
  entryPoints: [join(root, '../../packages/core/src/render/layout-worker-entry.ts')],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'browser',
  target: 'chrome102',
  minify: true,
  tsconfig,
  define,
  logLevel: 'warning',
});
const workerSource = worker.outputFiles[0].text;

let rewritten = 0;
const layoutWorkerPlugin = {
  name: 'erd-js-preview-spike:layout-worker',
  setup(pluginBuild) {
    pluginBuild.onLoad({ filter: /layout-client\.ts$/ }, async ({ path }) => {
      const code = await readFile(path, 'utf8');
      const contents = rewriteLayoutWorkerUrl(code, path, workerSource);
      if (contents === null) return undefined;
      rewritten += 1;
      return { contents, loader: 'ts' };
    });
  },
};

await mkdir(outDir, { recursive: true });
const preview = await build({
  entryPoints: [join(spikeSrc, 'preview.ts')],
  outfile: join(outDir, 'preview.js'),
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'chrome102',
  minify: false,
  tsconfig,
  define,
  plugins: [layoutWorkerPlugin],
  logLevel: 'warning',
});
if (rewritten !== 1) {
  throw new Error(
    `erd-js-preview-spike: layout worker rewrite applied ${rewritten} times (expected 1)`,
  );
}
if (preview.warnings.length > 0)
  throw new Error('erd-js-preview-spike: preview build has warnings');
const previewCode = await readFile(join(outDir, 'preview.js'), 'utf8');
checkWebviewBundle(previewCode);

await build({
  entryPoints: [join(spikeSrc, 'host.ts')],
  outfile: join(outDir, 'extension.js'),
  bundle: true,
  format: 'cjs',
  platform: 'node',
  target: 'node16',
  external: ['vscode'],
  tsconfig,
  define,
  logLevel: 'warning',
});

const manifest = {
  name: 'erd-js-preview-spike',
  displayName: 'erd-js preview spike (SPEC-MDVIEW-001 M3, not shipped)',
  version: '0.0.0',
  private: true,
  publisher: 'erd-js',
  license: 'UNLICENSED',
  engines: { vscode: '^1.74.0' },
  main: './extension.js',
  activationEvents: [],
  contributes: {
    'markdown.markdownItPlugins': true,
    'markdown.previewScripts': ['./preview.js'],
  },
};
await writeFile(join(outDir, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);

const tests = (await readdir(spikeSrc)).filter((f) => f.endsWith('.test.ts'));
await build({
  entryPoints: tests.map((f) => join(spikeSrc, f)),
  outdir: smokeOut,
  bundle: true,
  format: 'cjs',
  platform: 'node',
  target: 'node20',
  external: ['vscode', 'mocha'],
  tsconfig,
  define,
  logLevel: 'warning',
});

console.log(
  `erd-js-preview-spike: built out/preview-spike/{package.json,extension.js,preview.js} (preview ${previewCode.length} B, ` +
    `worker ${workerSource.length} B) and out/preview-spike-smoke/ (${tests.length} test file)`,
);
