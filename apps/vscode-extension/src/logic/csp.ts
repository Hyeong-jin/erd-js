// 웹뷰 CSP와 HTML 틀 (SPEC-VSCODE-001 REQ-VSC-014, design.md §4.1).
// 확장 호스트(src/host/provider.ts)가 패널을 열 때마다 새 nonce와 webview.cspSource, 웹뷰 스크립트 주소를 넘겨 부른다.
// vscode를 import하지 않는다(REQ-VSC-024): 리소스 주소는 문자열로 받는다.

export interface WebviewHtmlInput {
  /** HTML을 만들 때마다 새로 만든 무작위 값 */
  readonly nonce: string;
  /** webview.cspSource(확장 리소스 출처) */
  readonly cspSource: string;
  /** dist/webview.js의 웹뷰 주소(webview.asWebviewUri) */
  readonly scriptUri: string;
}

// @MX:NOTE: [AUTO] style-src의 'unsafe-inline'은 내장 UI가 nonce 없는 <style data-erd-js-ui>를 넣고 style 속성을 쓰기 때문이다
// (packages/core/src/ui/mount.ts, design.md §4.1). 스크립트는 nonce만 허용한다. 후속 F-2(내장 UI <style> nonce 옵션)가 들어오면 지운다
// @MX:SPEC: SPEC-VSCODE-001 REQ-VSC-014
/** design.md §4.1의 여섯 지시어. 그 밖의 것은 default-src 'none'이 막는다(connect-src 없음: 워커 소스는 번들 안 문자열) */
export function contentSecurityPolicy(nonce: string, cspSource: string): string {
  return [
    "default-src 'none'",
    `script-src 'nonce-${nonce}'`,
    `style-src ${cspSource} 'unsafe-inline'`,
    `img-src ${cspSource} data:`,
    `font-src ${cspSource} data:`,
    'worker-src blob:',
  ].join('; ');
}

/** HTML 속성 값으로 넣을 글자를 바꾼다(따옴표를 닫고 요소를 더하지 못하게) */
function attribute(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

// 캔버스 호스트(#erd)는 위치 지정 요소가 아니어야 한다. 내장 UI의 툴바·가져오기/내보내기 자리는 DOM에서 호스트보다 앞에
// position:absolute(z-index 없음)로 들어가므로, 호스트를 위치 지정하면 그리기 순서상 캔버스가 그 자리를 덮는다(M5b 점검에서 찾음).
// 쇼케이스 계약(apps/showcase/src/styles.css .erd-canvas)과 같이 width·height 100%인 일반 블록으로 둔다.
// 루트(<body>)가 static이면 mountUi가 position:relative를 직접 준다(packages/core/src/ui/mount.ts)
// 편집 영역 전체의 초점 테두리는 그리지 않는다(다른 VS Code 편집기와 같게). 단추·입력 칸과 캔버스 안 요소의 초점 표시는 그대로다
/** 웹뷰 HTML: CSP meta, 캔버스 호스트(#erd), nonce를 가진 스크립트 하나. 인라인 스크립트는 없다 */
export function webviewHtml(input: WebviewHtmlInput): string {
  const nonce = attribute(input.nonce);
  return [
    '<!DOCTYPE html>',
    '<html lang="ko">',
    '<head>',
    '<meta charset="UTF-8">',
    `<meta http-equiv="Content-Security-Policy" content="${attribute(contentSecurityPolicy(input.nonce, input.cspSource))}">`,
    '<meta name="viewport" content="width=device-width, initial-scale=1.0">',
    '<style>html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden}#erd{width:100%;height:100%}#erd:focus{outline:none}</style>',
    '</head>',
    '<body>',
    '<div id="erd"></div>',
    `<script nonce="${nonce}" src="${attribute(input.scriptUri)}"></script>`,
    '</body>',
    '</html>',
  ].join('\n');
}
