// 설치 명령 글 (SPEC-SITE-003 design.md §6 "글을 두는 자리"). 페이지는 패키지 이름으로만 가져온다.
// 게시 뒤에 쓸 명령을 그대로 적는다. 게시 전에는 publish-state.ts가 "게시 예정" 표시를 붙인다.
import type { PackageId } from './publish-state';

export const INSTALL_COMMANDS: Readonly<Record<PackageId, string>> = {
  '@erd-js/core': 'pnpm add @erd-js/core',
  '@erd-js/ddl': 'pnpm add @erd-js/core @erd-js/ddl',
  '@erd-js/react': 'pnpm add @erd-js/core @erd-js/react',
  '@erd-js/markdown': 'pnpm add @erd-js/core @erd-js/markdown',
  '@erd-js/mermaid': 'pnpm add @erd-js/core @erd-js/mermaid',
  '@erd-js/cli': 'npx @erd-js/cli check schema.erd',
  'erd-js.erd-js-vscode': 'code --install-extension erd-js.erd-js-vscode',
  'erd-js.erd-js-markdown': 'code --install-extension erd-js.erd-js-markdown',
  'erd-js.erd-js-pack': 'code --install-extension erd-js.erd-js-pack',
};
