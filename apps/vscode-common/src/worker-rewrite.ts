// 자동 배치 워커를 웹뷰에서 blob: URL로 여는 빌드 때 식 바꾸기 (SPEC-VSCODE-001 REQ-VSC-015, design.md §4.2).
//
// core는 new WorkerCtor(new URL('./layout-worker.js', import.meta.url), { type: 'module' })로 워커를 연다.
// VS Code 웹뷰는 확장 폴더에서 워커를 직접 열 수 없고 blob:·data:만 허용하며, 워커 안에서 import·importScripts가 안 된다.
// 그래서 scripts/build.mjs가 워커 진입점(layout-worker-entry.ts)을 자체 완결 ESM 문자열로 따로 묶고, 이 함수가
// layout-client.ts의 그 식 한 줄만(번들 안에서) 그 문자열로 만든 blob: URL로 바꾼다. 패키지 파일은 건드리지 않는다(D7).
// 쇼케이스 Vite 플러그인(apps/showcase/vite-plugins/layout-worker.ts)과 같은 방식이다.
// 두 확장(ERD 편집기 웹뷰, 마크다운 미리보기 스크립트)의 브라우저 번들이 모두 이 바꾸기를 거친다(src/build.ts browserBundle).
// 이 모듈은 Node(빌드 스크립트, 형식 제거로 직접 import)와 vitest가 함께 부르므로 다른 모듈을 import하지 않는다.

// @MX:NOTE: [AUTO] core가 워커 여는 식을 바꾸면 이 함수가 예외를 던져 확장 빌드가 멈추는 것이 의도다(조용히 메인 스레드로 가지 않게).
// 쇼케이스 rewriteLayoutWorkerUrl과 같은 계약이다. 바꾼 뒤에도 { type: 'module' } 옵션은 그대로 남는다(모듈 워커, 스파이크 M1-4).
// @MX:SPEC: SPEC-VSCODE-001 REQ-VSC-015

/** core가 워커를 여는 식(소스 그대로) */
export const LAYOUT_WORKER_URL = "new URL('./layout-worker.js', import.meta.url)";
/** 그 식이 들어 있는 core 소스 파일 */
export const LAYOUT_CLIENT_SUFFIX = '/packages/core/src/render/layout-client.ts';

const REPLACEMENT =
  "new URL(URL.createObjectURL(new Blob([__erdLayoutWorkerSource], { type: 'text/javascript' })))";

/** 워커 소스가 다른 모듈을 부르는지(blob: 워커는 import·importScripts를 못 한다) */
const IMPORTING =
  /(^|[\n;])\s*(import(\s+[\w{*]|\s*['"(])|export\s+[^;\n]*\sfrom\s|importScripts\s*\()/;

/** 축약된 번들에서도 원래 워커 식을 찾는다(따옴표 종류·공백이 바뀌어도) */
const ORIGINAL_WORKER_URL = /new\s+URL\(\s*["'`]\.\/layout-worker\.js["'`]/;
/** 바꾼 식(blob: URL)의 흔적. 축약해도 함수 이름과 생성자는 남는다 */
const BLOB_WORKER_URL = /createObjectURL\(\s*new\s+Blob\(/;

/**
 * 빌드한 웹뷰 번들(dist/webview.js)을 검사한다(AC-VSC-015). 원래 워커 식(`new URL('./layout-worker.js'`)이나
 * `import.meta`(IIFE 스크립트에는 모듈 URL이 없다)가 남았거나 blob: 워커 식이 없으면 예외 — 빌드를 멈춘다.
 */
export function checkWebviewBundle(bundle: string): void {
  if (ORIGINAL_WORKER_URL.test(bundle)) {
    throw new Error("erd-js-vscode: dist/webview.js still opens new URL('./layout-worker.js')");
  }
  if (bundle.includes('import.meta')) {
    throw new Error('erd-js-vscode: dist/webview.js must not contain import.meta (IIFE bundle)');
  }
  if (!BLOB_WORKER_URL.test(bundle)) {
    throw new Error('erd-js-vscode: dist/webview.js has no blob: layout worker expression');
  }
}

/**
 * layout-client.ts면 워커 식을 blob: URL로 바꾼 코드, 다른 모듈이면 null.
 * 바꿀 식이 없거나(core가 워커 여는 방식을 바꿈) 워커 소스가 자체 완결이 아니면 예외.
 */
export function rewriteLayoutWorkerUrl(
  code: string,
  path: string,
  workerSource: string,
): string | null {
  const normalized = path.replace(/\\/g, '/');
  if (!normalized.endsWith(LAYOUT_CLIENT_SUFFIX)) return null;
  if (!code.includes(LAYOUT_WORKER_URL)) {
    throw new Error(
      `erd-js-vscode: ${LAYOUT_WORKER_URL} not found in ${normalized}; update src/logic/worker-rewrite.ts`,
    );
  }
  if (IMPORTING.test(workerSource)) {
    throw new Error('erd-js-vscode: the layout worker source must be self-contained (no import)');
  }
  const declaration = `const __erdLayoutWorkerSource = ${JSON.stringify(workerSource)};\n`;
  return declaration + code.replace(LAYOUT_WORKER_URL, REPLACEMENT);
}
