// activate 반환값 조립 (SPEC-VSCODE-001 design.md §5.4 시험 모드 내보내기).
// 시험 도우미(ErdTestApi)는 시험 모드(vscode.ExtensionMode.Test = 3)에서만 만들어 돌려주고, 운영(1)·개발(2) 모드에서는 undefined다.
// 마크다운 미리보기(extendMarkdownIt)는 따로 나눈 확장(apps/vscode-markdown, erd-js-markdown)이 맡으므로 이 확장은 돌려주지 않는다.
// vscode를 import하지 않으므로(모드는 숫자) Node 단위 시험이 세 모드를 모두 판정한다. src/host/extension.ts는 이 함수를 부르기만 한다.

/** vscode.ExtensionMode.Test */
export const EXTENSION_MODE_TEST = 3;

/** 시험 모드면 testApi()를 불러 그 결과를, 아니면 undefined를 돌려준다(시험 도우미는 시험 모드에서만 만든다) */
export function testModeApi<T extends object>(mode: number, testApi: () => T): T | undefined {
  return mode === EXTENSION_MODE_TEST ? testApi() : undefined;
}
