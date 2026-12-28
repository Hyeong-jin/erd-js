// React 시험 페이지 빌드와 정적 서버(SPEC-UI-001 M5). React 18·19마다
//   1. 서버 렌더 모듈(ssr-<v>.mjs)을 Node용으로 묶어 부르고 그 HTML을 페이지(react<v>.html)의 #app에 넣는다,
//   2. 하이드레이션 스크립트(react<v>.js)를 브라우저용으로 묶는다.
// react·react-dom은 버전마다 다른 설치에서 푼다: 19는 이 패키지의 devDependency, 18은 test-react18 설치.
// react-dom은 묶을 때 자기 실제 경로에서 react를 풀므로 pnpm이 맞춘 같은 버전이 들어간다.
// @erd-js/core·@erd-js/core/ui는 core 소스를 직접 묶는다(core 빌드 없이 돌고, 엔진 시험 페이지와 같다).
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build, type Plugin } from 'esbuild';

export const REACT_VERSIONS = ['18', '19'] as const;
export type ReactMajor = (typeof REACT_VERSIONS)[number];

const supportDir = fileURLToPath(new URL('.', import.meta.url));
const packageDir = fileURLToPath(new URL('../../', import.meta.url));
const coreSrc = fileURLToPath(new URL('../../../core/src/', import.meta.url));
const tsconfig = join(packageDir, 'tsconfig.json');

/** react·react-dom을 찾기 시작할 폴더(그 아래 node_modules에 해당 버전이 있다) */
const REACT_ROOTS: Readonly<Record<ReactMajor, string>> = {
  '18': join(packageDir, 'test-react18'),
  '19': packageDir,
};

/** 버전별 react 해석과 core 소스 대응 */
function resolvePlugin(major: ReactMajor): Plugin {
  return {
    name: `erd-react-${major}`,
    setup(pluginBuild) {
      pluginBuild.onResolve({ filter: /^@erd-js\/core(\/ui)?$/ }, (args) => ({
        path: join(coreSrc, args.path.endsWith('/ui') ? 'ui/index.ts' : 'index.ts'),
      }));
      pluginBuild.onResolve({ filter: /^react(-dom)?(\/.*)?$/ }, async (args) => {
        if (args.pluginData === 'react-root') return undefined;
        const result = await pluginBuild.resolve(args.path, {
          kind: args.kind,
          resolveDir: REACT_ROOTS[major],
          pluginData: 'react-root',
        });
        return result.errors.length > 0 ? { errors: result.errors } : { path: result.path };
      });
    },
  };
}

const page = (major: ReactMajor, serverHtml: string) => `<!doctype html>
<html lang="ko">
<head><meta charset="utf-8"><title>erd-js react ${major} e2e</title>
<style>html,body{margin:0;background:#F4F6F8}</style></head>
<body><div id="app">${serverHtml}</div><script type="module" src="react${major}.js"></script></body>
</html>
`;

/** 시험 페이지를 outDir에 만든다. 돌려주는 값은 버전별 서버 HTML(#app 안) */
export async function buildSite(outDir: string): Promise<Record<ReactMajor, string>> {
  mkdirSync(outDir, { recursive: true });
  const common = {
    bundle: true,
    format: 'esm',
    target: 'es2022',
    tsconfig,
    jsx: 'automatic',
    define: { __ERD_DEV__: 'false', 'process.env.NODE_ENV': '"development"' },
    logLevel: 'silent',
  } as const;
  const html = {} as Record<ReactMajor, string>;
  for (const major of REACT_VERSIONS) {
    const ssrFile = join(outDir, `ssr-${major}.mjs`);
    await build({
      ...common,
      entryPoints: [join(supportDir, 'ssr.tsx')],
      outfile: ssrFile,
      platform: 'node',
      plugins: [resolvePlugin(major)],
    });
    const ssr = (await import(pathToFileURL(ssrFile).href)) as { renderApp(): string };
    html[major] = ssr.renderApp();
    await build({
      ...common,
      entryPoints: [join(supportDir, 'client.tsx')],
      outfile: join(outDir, `react${major}.js`),
      platform: 'browser',
      sourcemap: true,
      plugins: [resolvePlugin(major)],
    });
    writeFileSync(join(outDir, `react${major}.html`), page(major, html[major]));
  }
  // 엔진 배치 워커(core 엔진 시험 페이지와 같은 방법): 엔진은 페이지 스크립트 기준 './layout-worker.js'로 연다
  await build({
    ...common,
    entryPoints: [join(coreSrc, 'render/layout-worker-entry.ts')],
    outfile: join(outDir, 'layout-worker.js'),
    platform: 'browser',
  });
  return html;
}

const TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.map': 'application/json',
};

/** outDir를 내주는 정적 서버(127.0.0.1 빈 포트). 다 쓰면 close()로 닫는다 */
export function serveStatic(outDir: string): Promise<{ server: Server; url: string }> {
  const root = normalize(outDir.endsWith(sep) ? outDir : outDir + sep);
  const server = createServer((req, res) => {
    const path = normalize(
      join(root, decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname)),
    );
    const type = TYPES[extname(path)];
    if (!path.startsWith(root) || !type) {
      res.writeHead(404).end();
      return;
    }
    readFile(path).then(
      (body) => res.writeHead(200, { 'content-type': type }).end(body),
      () => res.writeHead(404).end(),
    );
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      resolve({ server, url: `http://127.0.0.1:${port}/` });
    });
  });
}
