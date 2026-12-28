// 시험 페이지 빌드와 정적 서버 (SPEC-ENGINE-001 T-002). Playwright 전역 준비와 대리 지표 수집 도구가 함께 쓴다.
// 서버는 127.0.0.1의 빈 포트에서만 듣고, 시험 프레임워크의 전역 정리 단계에서 닫는다.
// M4: 시험용 글꼴 서버(/font/test.woff2?delay=<ms>&fail=1) — AC-ENG-006의 웹 글꼴 응답 지연과 응답 실패(HTTP 404)를 정한다.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { squeezeGlslPlugin } from '../../scripts/squeeze-glsl.js';

const supportDir = fileURLToPath(new URL('.', import.meta.url));
/**
 * 저장소에 둔 시험용 글꼴(acceptance.md §0.1): design-direction.md §4 기본 글꼴 Pretendard의 공식 배포 부분집합 파일
 * (Pretendard 1.3.9 web/static/woff2-subset/Pretendard-Regular.subset.woff2, SIL OFL 1.1, 원본 그대로). 라이선스는 같은 폴더 OFL.txt
 */
export const TEST_FONT_FILE = fileURLToPath(
  new URL('../fonts/Pretendard-Regular.subset.woff2', import.meta.url),
);
/** 시험 페이지에서 시험용 글꼴을 내주는 경로 */
export const TEST_FONT_PATH = 'font/test.woff2';
const tsconfig = fileURLToPath(new URL('../../tsconfig.json', import.meta.url));

const INDEX_HTML = `<!doctype html>
<html lang="ko">
<head><meta charset="utf-8"><title>erd-js engine e2e</title>
<style>html,body{margin:0;height:100%;background:#F4F6F8}</style></head>
<body><script type="module" src="harness.js"></script></body>
</html>
`;

/** 엄격한 CSP 시험 페이지(csp.html)의 nonce. 페이지 자신의 <style>도 이 값을 단다(SPEC-UI-002 design.md §7.3) */
export const CSP_NONCE = 'erd-e2e-csp-nonce';

// SPEC-UI-002 엄격한 CSP 페이지: 'unsafe-inline' 없이 nonce를 단 스타일 요소만 받는다. style 속성은 늘 막힌다.
// 진입점(csp.js = csp-entry.ts)은 기존 하네스 번들과 따로 묶는다(design.md §7.3)
const CSP_HTML = `<!doctype html>
<html lang="ko">
<head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'nonce-${CSP_NONCE}'; img-src 'self' data: blob:; font-src 'self'; worker-src 'self'">
<title>erd-js ui csp e2e</title>
<style nonce="${CSP_NONCE}">html,body{margin:0;height:100%;background:#F4F6F8}</style></head>
<body><script type="module" src="csp.js"></script></body>
</html>
`;

/** 시험 페이지(harness.js, index.html)와 벤치마크 데이터(schema-<n>.json)를 outDir에 만든다 */
export async function buildSite(outDir: string): Promise<void> {
  mkdirSync(outDir, { recursive: true });
  await build({
    entryPoints: [join(supportDir, 'harness-entry.ts')],
    outfile: join(outDir, 'harness.js'),
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    sourcemap: true,
    tsconfig,
    define: { __ERD_DEV__: 'true' },
    plugins: [squeezeGlslPlugin],
    logLevel: 'silent',
  });
  // 자동 배치 모듈 워커(M7b T-060): esbuild는 new URL(…, import.meta.url) 워커를 따로 내보내지 않으므로 엔진 배포 청크와 같은
  // 진입 소스를 시험 페이지 옆(layout-worker.js)에 따로 묶는다. 엔진은 harness.js 기준 './layout-worker.js'로 연다
  await build({
    entryPoints: [join(supportDir, '../../src/render/layout-worker-entry.ts')],
    outfile: join(outDir, 'layout-worker.js'),
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    sourcemap: true,
    tsconfig,
    logLevel: 'silent',
  });
  await build({
    entryPoints: [join(supportDir, 'csp-entry.ts')],
    outfile: join(outDir, 'csp.js'),
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    sourcemap: true,
    tsconfig,
    define: { __ERD_DEV__: 'true' },
    plugins: [squeezeGlslPlugin],
    logLevel: 'silent',
  });
  writeFileSync(join(outDir, 'index.html'), INDEX_HTML);
  writeFileSync(join(outDir, 'csp.html'), CSP_HTML);
  mkdirSync(join(outDir, 'font'), { recursive: true });
  copyFileSync(TEST_FONT_FILE, join(outDir, TEST_FONT_PATH));
  const dataScript = join(outDir, 'bench-data.mjs');
  await build({
    entryPoints: [join(supportDir, 'bench-data-entry.ts')],
    outfile: dataScript,
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node20',
    tsconfig,
    logLevel: 'silent',
  });
  const mod = (await import(pathToFileURL(dataScript).href)) as {
    writeBenchSchemas(dir: string): string[];
  };
  mod.writeBenchSchemas(outDir);
}

const TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.map': 'application/json',
  '.woff2': 'font/woff2',
};

/** 글꼴 응답: delay(ms) 뒤에 내주거나, fail이면 HTTP 404. 캐시하지 않는다(마운트마다 새 요청) */
function serveFont(
  root: string,
  url: URL,
  res: import('node:http').ServerResponse,
  headers: Readonly<Record<string, string>>,
): void {
  const delay = Math.max(0, Number(url.searchParams.get('delay') ?? 0) || 0);
  const fail = url.searchParams.get('fail') === '1';
  setTimeout(() => {
    if (res.destroyed) return;
    if (fail) {
      res.writeHead(404, { 'cache-control': 'no-store' }).end();
      return;
    }
    res.writeHead(200, { ...headers, 'content-type': 'font/woff2', 'cache-control': 'no-store' });
    res.end(readFileSync(join(root, TEST_FONT_PATH)));
  }, delay);
}

/**
 * 교차 출처 격리 헤더(M8a 대리 지표): 격리된 페이지는 performance.now() 해상도가 100 µs가 아니라 5 µs라
 * 짧은 CPU 프레임 시간(1~5 ms)을 잴 수 있다. 시험 페이지의 자원은 모두 같은 출처라 막히는 것이 없다
 */
export const CROSS_ORIGIN_ISOLATION: Readonly<Record<string, string>> = {
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-embedder-policy': 'require-corp',
};

/** outDir를 내주는 정적 서버. 다 쓰면 close()로 닫는다. headers는 성공 응답마다 붙인다(기본 없음) */
export function serveStatic(
  outDir: string,
  options: { readonly headers?: Readonly<Record<string, string>> } = {},
): Promise<{ server: Server; url: string }> {
  const headers = options.headers ?? {};
  const root = normalize(outDir + sep);
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const path = url.pathname;
    if (path === `/${TEST_FONT_PATH}`) {
      serveFont(root, url, res, headers);
      return;
    }
    const file = normalize(join(root, path === '/' ? 'index.html' : decodeURIComponent(path)));
    if (!file.startsWith(root)) {
      res.writeHead(403).end();
      return;
    }
    try {
      const body = readFileSync(file);
      res.writeHead(200, {
        ...headers,
        'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
      });
      res.end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      resolve({ server, url: `http://127.0.0.1:${port}/` });
    });
  });
}
