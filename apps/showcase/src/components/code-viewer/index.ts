// 코드 뷰어의 동기 겉면 (SPEC-SITE-003 REQ-DOC-001~010, design.md §2·§3.3). 페이지가 부르는 유일한 입구.
// 처음에는 대체 요소(pre>code 또는 textarea)를 그리고, CM6을 늦게 불러와 같은 자리(root 안)에서 바꾼다.
// 이 파일은 CM6을 정적으로 가져오지 않는다(REQ-DOC-007): cm.ts와 언어 모듈은 load.ts의 동적 import로만 들어온다.
import { normalizeLanguage, type LanguageName } from './languages';
import { loadViewer, registerViewForTests } from './load';
import type { MountedView } from './cm';

export type { LanguageName } from './languages';

export interface CodeViewerOptions {
  readonly doc: string;
  /** 모르는 이름은 plain(REQ-DOC-004) */
  readonly language: LanguageName | (string & {});
  readonly readOnly: boolean;
  /** 코드 조각: 제목줄 글 또는 codeViewer.label(REQ-DOC-009) */
  readonly ariaLabel?: string;
  /** 입력칸: <label>의 id → aria-labelledby(이름이 지금 label 글을 따라감, spec §1.5 결정 17) */
  readonly labelledBy?: string;
  /** 코드 조각 true(긴 줄 접기), 입력칸 false(가로로 밂) */
  readonly wrap: boolean;
  /** 대체 textarea 높이(줄 수) */
  readonly rows?: number;
  /** 입력칸: <label for>가 가리키는 id. 주면 대체 요소가 textarea(입력칸)이고, 올린 뒤에는 CM 내용 요소가 같은 id를 갖는다 */
  readonly id?: string;
  /** 데이터 형식 오류 상자 id */
  readonly describedBy?: string;
  /** 빈 문서일 때 보일 글(DDL 출력) */
  readonly placeholder?: string;
  /** 사용자가 글을 바꿀 때만(setText로는 부르지 않음) */
  readonly onChange?: (text: string) => void;
}

export interface CodeViewer {
  /** 페이지에 붙일 요소(자리는 바뀌지 않음) */
  readonly root: HTMLElement;
  getText(): string;
  setText(text: string): void;
  /** 복사 실패 길: 글 전체를 고른다 */
  selectAll(): void;
  /** aria-invalid(데이터 형식 오류) */
  setInvalid(invalid: boolean): void;
  destroy(): void;
  /** 올렸으면 true, 실패·정리면 false */
  readonly ready: Promise<boolean>;
}

const DEFAULT_ROWS = 12;

/** 대체 요소: 읽기 전용 조각은 pre[tabindex=0]>code, 입력칸(id 있음)은 textarea.code-area */
function createFallback(options: CodeViewerOptions): {
  readonly element: HTMLElement;
  readonly read: () => string;
  readonly write: (text: string) => void;
  readonly select: () => void;
  readonly area: HTMLTextAreaElement | null;
} {
  if (options.id === undefined) {
    const pre = document.createElement('pre');
    const code = document.createElement('code');
    code.textContent = options.doc;
    pre.append(code);
    // 가로로 넘치는 코드를 키보드로 스크롤할 수 있게 한다
    pre.tabIndex = 0;
    // 설치 명령의 "게시 예정" 표시를 올리기 전에도 함께 읽는다(SPEC-SITE-003 REQ-DOC-016)
    if (options.describedBy) pre.setAttribute('aria-describedby', options.describedBy);
    return {
      element: pre,
      read: () => code.textContent ?? '',
      write: (text) => {
        code.textContent = text;
      },
      select: () => {
        const selection = window.getSelection();
        const range = document.createRange();
        range.selectNodeContents(code);
        selection?.removeAllRanges();
        selection?.addRange(range);
      },
      area: null,
    };
  }
  const area = document.createElement('textarea');
  area.id = options.id;
  area.className = 'code-area';
  area.rows = options.rows ?? DEFAULT_ROWS;
  area.readOnly = options.readOnly;
  area.spellcheck = false;
  area.autocomplete = 'off';
  area.setAttribute('autocapitalize', 'off');
  if (options.labelledBy) area.setAttribute('aria-labelledby', options.labelledBy);
  if (options.describedBy) area.setAttribute('aria-describedby', options.describedBy);
  if (options.placeholder) area.placeholder = options.placeholder;
  area.value = options.doc;
  if (options.onChange) {
    const onChange = options.onChange;
    area.addEventListener('input', () => onChange(area.value));
  }
  return {
    element: area,
    read: () => area.value,
    write: (text) => {
      area.value = text;
    },
    select: () => area.select(),
    area,
  };
}

/** 내용 요소에 달 이름·id 속성(design.md §2.3) */
function contentAttributes(options: CodeViewerOptions): Record<string, string> {
  const attributes: Record<string, string> = {};
  if (options.ariaLabel) attributes['aria-label'] = options.ariaLabel;
  if (options.labelledBy) attributes['aria-labelledby'] = options.labelledBy;
  if (options.id) attributes['id'] = options.id;
  if (options.describedBy) attributes['aria-describedby'] = options.describedBy;
  return attributes;
}

// @MX:ANCHOR: [AUTO] 모든 코드 조각(createCodeSnippet)과 코드 입력칸이 이 함수로 만든다(호출 30곳 이상).
// @MX:REASON: 대체 → 올리기 → 정리 규칙이 페이지 동기 계약(page.ts:24)을 지킨다 — mount는 동기로 대체 요소를 그리고,
// 정리 뒤(destroyed) 또는 문서에서 떨어진 뒤(isConnected false) 도착한 불러오기 결과는 버린다(REQ-DOC-007·008).
// @MX:SPEC: SPEC-SITE-003
export function createCodeViewer(options: CodeViewerOptions): CodeViewer {
  const root = document.createElement('div');
  root.className = 'code-viewer';
  if (options.id !== undefined) {
    // 입력칸: 대체 textarea와 같은 줄 수만큼의 높이(styles.css .code-viewer--pane)
    root.classList.add('code-viewer--pane');
    if (options.readOnly) root.classList.add('code-viewer--readonly');
    root.style.setProperty('--code-viewer-rows', String(options.rows ?? DEFAULT_ROWS));
  }
  const fallback = createFallback(options);
  root.append(fallback.element);

  let mounted: MountedView | null = null;
  let destroyed = false;
  let invalid = false;
  /** 라벨을 누르면 편집기에 초점(대체 textarea는 브라우저가 <label for>로 해 준다) */
  let labelClick: (() => void) | null = null;

  const language = normalizeLanguage(options.language);
  // 정리하면 불러오기를 기다리지 않고 바로 false로 끝낸다(약속은 한 번만 끝나므로 늦게 온 결과는 무시된다)
  let finish!: (upgraded: boolean) => void;
  const ready = new Promise<boolean>((resolve) => {
    finish = resolve;
  });
  void loadViewer(language)
    .then(
      ({ cm, language: support }) => {
        if (destroyed || !root.isConnected) return false;
        const area = fallback.area;
        const hadFocus = area !== null && document.activeElement === area;
        const cursor = area?.selectionStart ?? 0;
        // 올리기 전에 친 글도 옮긴다: CM6 문서는 이 순간의 대체 요소 값으로 시작한다
        const doc = fallback.read();
        fallback.element.remove();
        mounted = cm.createView({
          parent: root,
          doc,
          language: support,
          readOnly: options.readOnly,
          wrap: options.wrap,
          attributes: contentAttributes(options),
          placeholder: options.placeholder,
          onUserChange: options.onChange,
        });
        if (invalid) mounted.setInvalid(true);
        if (hadFocus) mounted.focus(cursor);
        const label = options.labelledBy ? document.getElementById(options.labelledBy) : null;
        if (label) {
          const view = mounted.view;
          labelClick = () => view.focus();
          label.addEventListener('click', labelClick);
        }
        return true;
      },
      // 불러오기 실패: 대체 요소가 그대로 동작한다(화면 문구 없음, plan.md §I.2 8번)
      () => false,
    )
    .then(finish);

  const viewer: CodeViewer = {
    root,
    ready,
    getText: () => mounted?.getText() ?? fallback.read(),
    // @MX:WARN: [AUTO] 조합(IME) 중에 문서를 바꾸면 한국어 입력이 깨진다.
    // @MX:REASON: REQ-DOC-010 — cm.ts setText는 view.composing이면 글을 미뤘다가 조합이 끝난 갱신 뒤에 쓴다. 이 보호를 지우지 않는다.
    setText(text) {
      if (mounted) mounted.setText(text);
      else fallback.write(text);
    },
    selectAll() {
      if (mounted) mounted.selectAll();
      else fallback.select();
    },
    setInvalid(on) {
      invalid = on;
      root.classList.toggle('code-viewer--invalid', on);
      if (fallback.area) {
        if (on) fallback.area.setAttribute('aria-invalid', 'true');
        else fallback.area.removeAttribute('aria-invalid');
      }
      mounted?.setInvalid(on);
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      finish(mounted !== null);
      if (labelClick && options.labelledBy)
        document.getElementById(options.labelledBy)?.removeEventListener('click', labelClick);
      mounted?.destroy();
      mounted = null;
    },
  };
  registerViewForTests(viewer, () => mounted?.view ?? null);
  return viewer;
}

/** 페이지 단위 모음: 페이지가 만든 뷰어를 정리 때 한꺼번에 없앤다(design.md §3.3) */
export interface ViewerScope {
  track(viewer: CodeViewer): CodeViewer;
  destroyAll(): void;
}

export function createViewerScope(): ViewerScope {
  const viewers = new Set<CodeViewer>();
  return {
    track(viewer) {
      viewers.add(viewer);
      return viewer;
    },
    destroyAll() {
      for (const viewer of viewers) viewer.destroy();
      viewers.clear();
    },
  };
}
