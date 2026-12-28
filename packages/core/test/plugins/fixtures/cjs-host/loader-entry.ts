// VS Code 확장 호스트 모양의 싣기 스크립트(SPEC-PLUGIN-001 AC-PLG-020 (c), plan.md R2).
// cjs-host.test.ts가 esbuild `format: 'cjs'`, `platform: 'node'`, `target: 'node16'`로 묶어 자식 Node에 표준 입력으로 준다.
// 첫 인자는 플러그인 폴더다. 모듈 불러오기는 파일 URL의 `import()`다(묶인 글에 `import(`가 남아야 한다).
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { createPluginRuntime } from '../../../../src/plugins/index.js';

async function main(): Promise<void> {
  const folder = process.argv[2];
  if (folder === undefined) throw new Error('missing plugin folder argument');
  const runtime = await createPluginRuntime({
    plugins: [{ folder }],
    host: {
      readText: (path) => readFile(path, 'utf8'),
      importModule: (path) => import(pathToFileURL(path).href),
    },
  });
  const exported = runtime.exportsOf('local-ok')?.['contributeOk'];
  if (typeof exported !== 'function') {
    throw new Error(`plugin not loaded: ${JSON.stringify(runtime.rejected)}`);
  }
  process.stdout.write('contribute ok\n');
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
