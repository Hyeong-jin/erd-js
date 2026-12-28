// 마크다운 시험 페이지 빌드와 정적 서버(SPEC-UI-001 M2).
//   1. fixtures.ts를 Node용으로 묶어 블록 원문(core serializeErd 표준 모양)을 만든다.
//   2. 장면마다 HTML을 Node에서 만든다: 자리표시 블록은 markdown-it + 어댑터(src/markdown-it.ts), 일반 블록은 어댑터 없는 markdown-it.
//      블록은 <section data-name="이름">에 하나씩 넣는다(시험이 이름으로 가리킨다).
//   3. 브라우저 스크립트(page.ts → page.js)와 엔진 배치 워커를 묶는다. @erd-js/core는 core 소스를 직접 묶는다(core 빌드 없이 돈다).
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build, type BuildOptions, type Plugin } from 'esbuild';
import MarkdownIt from 'markdown-it';
import { markdownItErd } from '../../src/markdown-it.js';

const supportDir = fileURLToPath(new URL('.', import.meta.url));
const packageDir = fileURLToPath(new URL('../../', import.meta.url));
const coreSrc = fileURLToPath(new URL('../../../core/src/', import.meta.url));
const tsconfig = join(packageDir, 'tsconfig.json');

const corePlugin: Plugin = {
  name: 'erd-core-src',
  setup(pluginBuild) {
    pluginBuild.onResolve({ filter: /^@erd-js\/core$/ }, () => ({
      path: join(coreSrc, 'index.ts'),
    }));
    // 클릭 방식 시험의 활성 블록 내장 UI(SPEC-MDVIEW-001 AC-MDV-013). 패키지 소스(src)는 /ui를 import하지 않는다
    pluginBuild.onResolve({ filter: /^@erd-js\/core\/ui$/ }, () => ({
      path: join(coreSrc, 'ui', 'index.ts'),
    }));
  },
};

/** 원문을 erd 펜스로 감싼 마크다운 */
const fence = (text: string): string => `\`\`\`erd\n${text}\`\`\`\n`;

const withAdapter = () => {
  const md = new MarkdownIt();
  md.use(markdownItErd);
  return md;
};

/** 블록 하나: 자리표시(어댑터) 또는 일반 코드 블록 */
const section = (name: string, text: string, kind: 'placeholder' | 'plain', style = ''): string =>
  `<section data-name="${name}" style="${style}">${(kind === 'placeholder' ? withAdapter() : new MarkdownIt()).render(fence(text))}</section>\n`;

const spacer = (px: number): string => `<div style="height:${px}px"></div>\n`;

const page = (title: string, body: string): string => `<!doctype html>
<html lang="ko">
<head><meta charset="utf-8"><title>erd-js markdown e2e — ${title}</title>
<style>html,body{margin:0;background:#F4F6F8;font:14px sans-serif}section{margin:0}pre{margin:0}</style></head>
<body>
${body}<script type="module" src="page.js"></script>
</body>
</html>
`;

/** 장면별 HTML. 블록 높이는 start({ height })로 정한다(장면 설명의 값) */
function scenes(fx: { blockText(name: string): string; previewText(): string }) {
  const out: Record<string, string> = {};
  // AC-UI-015: 블록 20개(높이 300, 간격 100), 자리표시 블록
  out['pool.html'] = page(
    'pool',
    Array.from({ length: 20 }, (_, i) => {
      const name = `b${String(i + 1).padStart(2, '0')}`;
      return section(name, fx.blockText(name), 'placeholder', 'margin-bottom:100px');
    }).join(''),
  );
  // AC-UI-016 (1)~(3): 위 여백 1000 뒤 Ba, Bb, Bc(높이 220, 간격 20), 아래 여백 2000
  out['loss.html'] = page(
    'loss',
    spacer(1000) +
      ['Ba', 'Bb', 'Bc']
        .map((n) => section(n, fx.blockText(n), 'placeholder', 'margin-bottom:20px'))
        .join('') +
      spacer(2000),
  );
  // AC-UI-016 (4)·(5): Y, X, Z(높이 380, 간격 40), 여백 3000 뒤 Be, 아래 여백 2000
  out['cap2.html'] = page(
    'cap2',
    ['Y', 'X', 'Z']
      .map((n) => section(n, fx.blockText(n), 'placeholder', 'margin-bottom:40px'))
      .join('') +
      spacer(3000) +
      section('Be', fx.blockText('Be'), 'placeholder') +
      spacer(2000),
  );
  // AC-UI-014: 일반 블록 B1, B2와 자리표시 블록 P1(원본 마크다운 42번째 줄에서 시작하는 펜스)
  const p1Markdown = [
    '# P1',
    ...Array.from({ length: 40 }, () => 'x'),
    fence(fx.blockText('P1')),
  ].join('\n');
  out['edit.html'] = page(
    'edit',
    section('B1', fx.blockText('B1'), 'plain', 'margin-bottom:10px') +
      section('B2', fx.blockText('B2'), 'plain', 'margin-bottom:10px') +
      `<section data-name="P1">${withAdapter().render(p1Markdown)}</section>\n`,
  );
  // AC-UI-025: 테이블 A, B, C가 있는 블록 하나
  out['preview.html'] = page('preview', section('PV', fx.previewText(), 'placeholder'));
  // plan.md B-2: 블록 하나(엔진 컨텍스트가 가장 오래된 컨텍스트가 된다)
  out['b2.html'] = page('b2', section('E1', fx.blockText('E1'), 'placeholder'));
  // 결정 O8: 블록 넷(높이 150, 간격 10)이 한 화면에 들어간다
  out['unsupported.html'] = page(
    'unsupported',
    ['U1', 'U2', 'U3', 'U4']
      .map((n) => section(n, fx.blockText(n), 'placeholder', 'margin-bottom:10px'))
      .join(''),
  );
  return out;
}

/** 시험 페이지를 outDir에 만든다 */
export async function buildSite(outDir: string): Promise<void> {
  mkdirSync(outDir, { recursive: true });
  const common: BuildOptions = {
    bundle: true,
    format: 'esm',
    target: 'es2022',
    tsconfig,
    define: { __ERD_DEV__: 'false' },
    logLevel: 'silent',
    plugins: [corePlugin],
  };
  const fixturesFile = join(outDir, 'fixtures.mjs');
  await build({
    ...common,
    entryPoints: [join(supportDir, 'fixtures.ts')],
    outfile: fixturesFile,
    platform: 'node',
  });
  const fx = (await import(pathToFileURL(fixturesFile).href)) as {
    blockText(name: string): string;
    previewText(): string;
  };
  for (const [file, html] of Object.entries(scenes(fx))) writeFileSync(join(outDir, file), html);
  await build({
    ...common,
    entryPoints: [join(supportDir, 'page.ts')],
    outfile: join(outDir, 'page.js'),
    platform: 'browser',
    sourcemap: true,
  });
  // 엔진 배치 워커(core 엔진 시험 페이지와 같은 방법): 엔진은 페이지 스크립트 기준 './layout-worker.js'로 연다
  await build({
    ...common,
    entryPoints: [join(coreSrc, 'render/layout-worker-entry.ts')],
    outfile: join(outDir, 'layout-worker.js'),
    platform: 'browser',
  });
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
