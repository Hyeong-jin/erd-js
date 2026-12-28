// 이 확장 .vsix의 허용 목록 (SPEC-VSCODE-001 AC-VSC-025 (2), design.md §1.1·§7.3). scripts/check-vsix.mjs가 Node 형식 제거로
// import하고, 비교 규칙과 공통 항목(매니페스트, README, LICENSE, 아이콘)은 @erd-js/vscode-common/vsix-check에 있다.
// 확장 번들에는 들어가지 않는다.
import { vsixFileList } from '@erd-js/vscode-common/vsix-check';

/**
 * 공통 항목 + 두 번들(확장 호스트, 웹뷰) + 제3자 고지문. 고지문은 필수다: 두 번들이 @erd-js/core를 거쳐 js-yaml(MIT)을 싣는다
 * (scripts/build.mjs가 esbuild metafile에서 찾아 dist/ThirdPartyNotices.txt로 쓴다)
 */
export const VSIX_FILES = vsixFileList({
  required: [
    'extension/dist/extension.js',
    'extension/dist/webview.js',
    'extension/dist/ThirdPartyNotices.txt',
  ],
});
