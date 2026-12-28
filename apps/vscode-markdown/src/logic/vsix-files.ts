// 이 확장 .vsix의 허용 목록 (SPEC-MDVIEW-001 REQ-MDV-023, AC-MDV-022). scripts/check-vsix.mjs가 Node 형식 제거로 import하고,
// 비교 규칙과 공통 항목(매니페스트, README, LICENSE, 아이콘)은 @erd-js/vscode-common/vsix-check에 있다. 확장 번들에는 들어가지 않는다.
import { vsixFileList } from '@erd-js/vscode-common/vsix-check';

/**
 * 공통 항목 + 확장 호스트와 미리보기 스크립트(빠지면 동작하지 않는다). 제3자 고지문은 선택이다: 지금 두 번들에는 node_modules 코드가
 * 없어 scripts/build.mjs가 쓰지 않지만, 생기면 빌드가 dist/ThirdPartyNotices.txt를 써서 함께 싣는다
 */
export const VSIX_FILES = vsixFileList({
  required: ['extension/dist/extension.js', 'extension/dist/preview.js'],
  optional: ['extension/dist/ThirdPartyNotices.txt'],
});
