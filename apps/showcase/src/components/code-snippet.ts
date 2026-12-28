// 복사 버튼이 달린 코드 조각 (SPEC-SITE-001 REQ-SITE-016, AC-SITE-014). M2 이후 모든 데모 페이지가 쓴다.
// 코드는 읽기 전용 코드 뷰어(CM6, 구문 색·줄 번호)로 보인다(SPEC-SITE-003 REQ-DOC-001·003·004). CM6은 뷰어가 늦게 불러온다.
import type { Translate } from '../i18n/i18n';
import { createCodeViewer, type LanguageName, type ViewerScope } from './code-viewer';

export type CopyResult = 'copied' | 'failed';

/** navigator.clipboard 가운데 쓰는 부분. 보안 출처(https·localhost)가 아니면 navigator.clipboard가 없다. */
export interface ClipboardLike {
  writeText(text: string): Promise<void>;
}

export async function copyText(
  text: string,
  clipboard: ClipboardLike | undefined,
): Promise<CopyResult> {
  if (!clipboard) return 'failed';
  try {
    await clipboard.writeText(text);
    return 'copied';
  } catch {
    return 'failed';
  }
}

export interface CodeSnippetOptions {
  /** 화면에 그대로 보일 코드(HTML로 해석하지 않는다) */
  readonly code: string;
  /** 코드 위에 붙는 짧은 이름(파일 이름, "설치" 등) */
  readonly caption?: string;
  /** 코드의 언어(구문 색). 모든 호출 자리가 적는다(REQ-DOC-004) */
  readonly language: LanguageName;
  readonly t: Translate;
  /** 생략하면 브라우저의 navigator.clipboard. 시험은 가짜를 넘긴다. */
  readonly clipboard?: ClipboardLike | undefined;
  /** 페이지 정리 때 뷰어를 없앨 모음(design.md §3.3). 없으면 문서에서 떨어진 조각은 올리지 않는 안전망만 있다 */
  readonly scope?: ViewerScope;
  /** 제목줄에 달 짧은 표시 글(설치 명령의 "게시 예정", SPEC-SITE-003 REQ-DOC-016). 코드 이름과 함께 읽힌다(aria-describedby) */
  readonly badge?: string;
}

/** "복사됨" 표시를 원래 버튼 문구로 되돌리기까지의 시간 */
const COPIED_RESET_MS = 2000;

/** 한 문서 안에서 표시 요소 id가 겹치지 않게 하는 번호 */
let badgeCount = 0;

export function createCodeSnippet(options: CodeSnippetOptions): HTMLElement {
  const { code, caption, language, t, scope, badge } = options;
  const clipboard = 'clipboard' in options ? options.clipboard : globalThis.navigator?.clipboard;

  const figure = document.createElement('figure');
  figure.className = 'snippet';
  // 조각 언어를 DOM에도 남긴다: 페이지 시험(SPEC-SITE-003 AC-DOC-015 (3))과 실제 브라우저 확인이 읽는다
  figure.dataset.language = language;

  const bar = document.createElement('div');
  bar.className = 'snippet-bar';
  if (caption) {
    const label = document.createElement('figcaption');
    label.className = 'snippet-caption';
    label.textContent = caption;
    bar.append(label);
  }
  let badgeId: string | undefined;
  if (badge) {
    const mark = document.createElement('span');
    mark.className = 'publish-badge';
    badgeCount += 1;
    badgeId = `snippet-badge-${badgeCount}`;
    mark.id = badgeId;
    mark.textContent = badge;
    bar.append(mark);
  }
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'snippet-copy';
  button.textContent = t('snippet.copy');
  bar.append(button);

  const viewer = createCodeViewer({
    doc: code,
    language,
    readOnly: true,
    wrap: true,
    ariaLabel: caption ?? t('codeViewer.label'),
    ...(badgeId ? { describedBy: badgeId } : {}),
  });
  scope?.track(viewer);

  const status = document.createElement('p');
  status.className = 'snippet-status';
  status.setAttribute('role', 'status');

  let resetTimer: ReturnType<typeof setTimeout> | undefined;

  button.addEventListener('click', () => {
    void copyText(code, clipboard).then((result) => {
      clearTimeout(resetTimer);
      if (result === 'copied') {
        button.textContent = t('snippet.copied');
        status.textContent = t('snippet.copied');
        resetTimer = setTimeout(() => {
          button.textContent = t('snippet.copy');
          status.textContent = '';
        }, COPIED_RESET_MS);
        return;
      }
      // 직접 복사하도록 코드를 선택해 두고 방법을 알린다(뷰어 글 전체 = 원래 코드, 줄 번호는 문서가 아님)
      status.textContent = t('snippet.copyFailed');
      viewer.selectAll();
    });
  });

  figure.append(bar, viewer.root, status);
  return figure;
}
