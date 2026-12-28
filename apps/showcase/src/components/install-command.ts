// 설치 명령 조각 (SPEC-SITE-003 REQ-DOC-016, design.md §6). 게시 상태 표가 게시 전이라고 하면 제목줄에 "게시 예정" 표시를 단다.
import type { Translate } from '../i18n/i18n';
import { INSTALL_COMMANDS } from '../content/install-commands';
import { isPublished, type PackageId } from '../content/publish-state';
import { createCodeSnippet, type ClipboardLike } from './code-snippet';
import type { ViewerScope } from './code-viewer';

export interface InstallCommandOptions {
  readonly packageId: PackageId;
  /** 제목줄 글(없으면 조각 이름은 codeViewer.label) */
  readonly caption?: string;
  readonly t: Translate;
  readonly scope?: ViewerScope;
  /** 시험용 가짜 클립보드(createCodeSnippet과 같음) */
  readonly clipboard?: ClipboardLike | undefined;
}

export function createInstallCommand(options: InstallCommandOptions): HTMLElement {
  const { packageId, caption, t, scope } = options;
  const figure = createCodeSnippet({
    code: INSTALL_COMMANDS[packageId],
    ...(caption === undefined ? {} : { caption }),
    language: 'shell',
    t,
    ...(scope ? { scope } : {}),
    ...('clipboard' in options ? { clipboard: options.clipboard } : {}),
    ...(isPublished(packageId) ? {} : { badge: t('publish.notYet') }),
  });
  // 시험(AC-DOC-016 (5))과 사람이 어느 패키지의 명령인지 찾는 표시
  figure.dataset.installPackage = packageId;
  return figure;
}
