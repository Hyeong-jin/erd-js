// 코드 칸의 글을 복사하는 단추와 결과 문구. 복사하지 못하면 글을 골라 두어 직접 복사하게 한다.
import type { CodeViewer } from './code-viewer';
import { copyText } from './code-snippet';
import { createButton } from './controls';
import type { PageContext } from '../page';

export interface CopyViewer {
  readonly button: HTMLButtonElement;
  readonly status: HTMLElement;
}

export function createCopyViewer(
  viewer: Pick<CodeViewer, 'getText' | 'selectAll'>,
  t: PageContext['t'],
): CopyViewer {
  const status = document.createElement('p');
  status.className = 'snippet-status';
  status.setAttribute('role', 'status');
  const button = createButton(t('snippet.copy'), () => {
    void copyText(viewer.getText(), globalThis.navigator?.clipboard).then((result) => {
      if (result !== 'copied') viewer.selectAll();
      status.textContent = t(result === 'copied' ? 'snippet.copied' : 'snippet.copyFailed');
    });
  });
  return { button, status };
}
