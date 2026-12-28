// 확장 진입점 (SPEC-MDVIEW-001 REQ-MDV-018, design.md §7.1). 접착 모듈이다.
// 이 확장은 명령·출력 채널·편집기를 등록하지 않는다. package.json contributes의 markdown.markdownItPlugins로 내장 마크다운 확장이
// activate()를 불러 extendMarkdownIt를 받아 가고, markdown.previewScripts(dist/preview.js)가 미리보기 안에서 블록을 그린다.
// 활성화 사건은 0개다(package.json activationEvents: [], vsce가 main이 있으면 이 필드를 요구한다). 내장 마크다운 확장이 기여 확장을
// 직접 켠다(스파이크 S6). 조립은 logic/extension-api.ts
import { markdownExtensionApi, type MarkdownExtensionApi } from '../logic/extension-api';

export function activate(): MarkdownExtensionApi {
  return markdownExtensionApi();
}

export function deactivate(): void {
  // 정리할 것이 없다
}
