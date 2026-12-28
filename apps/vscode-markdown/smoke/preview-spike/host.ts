// 미리보기 스파이크 확장 진입점 (SPEC-MDVIEW-001 plan.md §F M3 S1·S2·S4·S6). 출하하지 않는다.
// scripts/build-preview-spike.mjs가 out/preview-spike/extension.js로 묶는다. 그 폴더의 package.json(빌드가 씀)이
// markdown.markdownItPlugins와 markdown.previewScripts를 기여한다. 실제 확장(src/host/extension.ts)과 매니페스트는 바꾸지 않는다.
// vscode를 import하지 않는다: 내장 마크다운 확장이 돌려받은 extendMarkdownIt만 부른다(design.md §7.1과 같은 모양).
import {
  markdownItErd,
  type MarkdownItLike,
} from '../../../../packages/markdown/src/markdown-it.ts';

export function activate(): { extendMarkdownIt(md: MarkdownItLike): MarkdownItLike } {
  return {
    extendMarkdownIt(md) {
      markdownItErd(md);
      return md;
    },
  };
}

export function deactivate(): void {
  // 정리할 것이 없다
}
