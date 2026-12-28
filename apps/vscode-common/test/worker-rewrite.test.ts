// 워커 식 바꾸기 시험 (SPEC-VSCODE-001 AC-VSC-015 단위 부분, design.md §4.2).
// 웹뷰는 확장 폴더에서 워커를 열 수 없어 blob: URL로만 연다. 빌드 때 core layout-client.ts의 워커 식 한 줄만 바꾼다.
import { describe, expect, it } from 'vitest';
import {
  LAYOUT_CLIENT_SUFFIX,
  LAYOUT_WORKER_URL,
  checkWebviewBundle,
  rewriteLayoutWorkerUrl,
} from '../src/worker-rewrite.ts';

const CLIENT_PATH = `/repo${LAYOUT_CLIENT_SUFFIX}`;
const CLIENT_CODE = [
  'export function defaultLayoutWorkerFactory(win) {',
  "  return () => new win.Worker(new URL('./layout-worker.js', import.meta.url), { type: 'module' });",
  '}',
].join('\n');
const WORKER_SOURCE = 'self.onmessage = (e) => { self.postMessage(`a "quoted" ${e.data}`); };\n';

describe('rewriteLayoutWorkerUrl (layout worker through a blob: URL in the webview)', () => {
  it('rewrites the core worker expression into a blob: URL built from the bundled worker source', () => {
    const out = rewriteLayoutWorkerUrl(CLIENT_CODE, CLIENT_PATH, WORKER_SOURCE);
    expect(out).not.toBe(null);
    expect(out).not.toContain(LAYOUT_WORKER_URL);
    expect(out).not.toContain('import.meta.url');
    expect(out).toContain('URL.createObjectURL(new Blob(');
    // 나머지 코드(모듈 워커 옵션)는 그대로다
    expect(out).toContain("{ type: 'module' }");
  });

  it('embeds the worker source as a string literal that evaluates back to the same text', () => {
    const out = rewriteLayoutWorkerUrl(CLIENT_CODE, CLIENT_PATH, WORKER_SOURCE) ?? '';
    const declaration = /const __erdLayoutWorkerSource = (.*);\n/.exec(out);
    expect(declaration).not.toBe(null);
    expect(JSON.parse(declaration?.[1] ?? '""')).toBe(WORKER_SOURCE);
  });

  it('leaves every module other than the core layout client alone', () => {
    expect(
      rewriteLayoutWorkerUrl(
        CLIENT_CODE,
        '/repo/packages/core/src/render/renderer.ts',
        WORKER_SOURCE,
      ),
    ).toBe(null);
    expect(
      rewriteLayoutWorkerUrl(
        CLIENT_CODE,
        '/repo/apps/vscode-extension/src/webview/main.ts',
        WORKER_SOURCE,
      ),
    ).toBe(null);
  });

  it('matches Windows paths', () => {
    const windowsPath = 'C:\\repo\\packages\\core\\src\\render\\layout-client.ts';
    expect(rewriteLayoutWorkerUrl(CLIENT_CODE, windowsPath, WORKER_SOURCE)).toContain(
      '__erdLayoutWorkerSource',
    );
  });

  it('fails the build when core no longer contains the expected worker expression', () => {
    expect(() => rewriteLayoutWorkerUrl('export const x = 1;', CLIENT_PATH, WORKER_SOURCE)).toThrow(
      /layout-worker\.js/,
    );
  });

  it('refuses a worker source that still imports other modules (a blob: worker cannot import)', () => {
    expect(() =>
      rewriteLayoutWorkerUrl(CLIENT_CODE, CLIENT_PATH, "import { a } from './chunk.js';\na();\n"),
    ).toThrow(/self-contained/);
    expect(() =>
      rewriteLayoutWorkerUrl(CLIENT_CODE, CLIENT_PATH, "importScripts('x.js');\n"),
    ).toThrow(/self-contained/);
  });
});

// 빌드가 끝난 dist/webview.js(축약본)를 scripts/build.mjs가 이 함수로 검사한다(AC-VSC-015 번들 부분)
describe('checkWebviewBundle (built webview bundle, AC-VSC-015)', () => {
  const GOOD =
    'var nb="self.onmessage=()=>{}";function f(w){return new w.Worker(new URL(URL.createObjectURL(new Blob([nb],{type:"text/javascript"}))),{type:"module"})}';

  it('accepts a bundle that opens the worker from a blob: URL', () => {
    expect(() => checkWebviewBundle(GOOD)).not.toThrow();
  });

  it('rejects a bundle that still opens ./layout-worker.js in any quoting', () => {
    for (const quote of ["'", '"', '`']) {
      const bad = `${GOOD};new Worker(new URL(${quote}./layout-worker.js${quote},import.meta.url))`;
      expect(() => checkWebviewBundle(bad)).toThrow(/layout-worker\.js/);
    }
    expect(() => checkWebviewBundle(`${GOOD};new URL( "./layout-worker.js", x)`)).toThrow(
      /layout-worker\.js/,
    );
  });

  it('rejects a bundle with import.meta (an IIFE webview script has no module URL)', () => {
    expect(() => checkWebviewBundle(`${GOOD};console.log(import.meta.url)`)).toThrow(
      /import\.meta/,
    );
  });

  it('rejects a bundle without the blob: worker expression (rewrite silently lost)', () => {
    expect(() => checkWebviewBundle('var a=1;')).toThrow(/blob/);
  });
});
