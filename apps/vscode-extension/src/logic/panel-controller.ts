// 웹뷰 패널 제어기 — 웹뷰 쪽 상태 기계 (SPEC-VSCODE-001 REQ-VSC-006·007·009·010·011·013·017·018, design.md §2.5·§2.6·§2.9·§4.4·§4.5).
//
// 상태: loading(시작) → editable(읽기 오류 없음) ↔ error(읽을 수 없거나 오류 있음, 읽기 전용, 편집을 보내지 않음).
//       loading → unsupported(init 때 WebGL2 없음: 엔진을 만들지 않고 안내와 "텍스트 편집기로 다시 열기"만 보임, 그 뒤 메시지는 무시).
//   - 테마: init.themeKind로 엔진을 만들고, theme 메시지마다 setTheme을 한 번 부른다(편집을 보내지 않음). 다시 만드는 엔진도 지금 테마로
//   - editable: 엔진 change(원인 replace·view 말고)마다 문서 형식으로 serialize해 edit{text, baseVersion}을 보낸다
//   - 탭(SPEC-AREA-001 A9): 첫 글은 파일의 탭, 그 뒤 다시 읽기는 제어기가 들고 있는 마지막 탭을 load에 넘긴다
//   - update: 줄바꿈 맞춘 비교로 lastText와 같으면 엔진을 건드리지 않는다(메아리 막기 두 번째 방어선은 엔진 load의 changed:false)
//   - 표준 모양 알림: 텍스트를 새로 불러올 때마다 serialize 결과와 견줘 다르면 보인다
//   - 화면 위치: viewportchange를 웹뷰 상태에 적고, 새로 만든 제어기의 첫 load 뒤 한 번 되살린다(숨김 뒤 다시 보임)
// 엔진(createErd)·웹뷰 상태(vscode.getState/setState)·화면(띠 DOM)은 주입받는다. vscode·웹뷰 전역을 모듈 최상위에서 쓰지 않는다(REQ-VSC-024).
// 엔진의 실행 취소 기록은 쓰지 않는다(D4): 이 모듈은 엔진 undo·redo를 부르지 않는다.
import { themeForKind, type EngineTheme } from '@erd-js/vscode-common/theme';
import { blockingIssues, sameIgnoringTab, sameText, type DocumentFormat } from './format.ts';
import type { HostMessage, WebviewMessage } from './protocol.ts';

/** 읽기 오류 하나. 줄 번호는 읽기 함수가 알려 줄 때만 있다(REQ-VSC-010) */
export interface EngineLoadIssue {
  readonly line?: number;
  readonly message: string;
  readonly detail?: readonly string[];
}

/** 엔진 load 결과 중 제어기가 쓰는 부분(@erd-js/core LoadResult와 모양이 맞는다) */
export type EngineLoadResult =
  | { readonly ok: true; readonly errors: readonly EngineLoadIssue[] }
  | { readonly ok: false; readonly reason: { readonly message: string } };

export interface ViewportValue {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
}

/** 엔진 load 입력. subjectAreaId가 있으면 파일의 `@view area=` 대신 그 탭(새 모델에 없으면 "전체", SPEC-AREA-001 A9) */
export interface EngineLoadInput {
  readonly format: string;
  readonly text: string;
  readonly subjectAreaId?: string | null;
}

/** 제어기가 쓰는 엔진 부분 인터페이스. 웹뷰 시작 코드가 ErdEditor를 감싸 만든다 */
export interface ControllerEngine {
  load(input: EngineLoadInput): EngineLoadResult;
  /** `previous`는 고칠 이전 글(Mermaid는 바뀐 곳만 고친다) */
  serialize(format: string, previous?: string): string;
  /** 지금 탭(활성 주제 영역 ID). 없으면 null(SPEC-AREA-001 design.md §3.1) */
  getSubjectAreaId(): string | null;
  /** 보기 설정(이름 표시, 관계선 방식 등). 뜻은 엔진만 안다: 받은 값을 그대로 돌려준다 */
  getViewOptions(): object;
  setViewOptions(options: object): void;
  /** 모델 변경 알림(원인: command·undo·redo·replace·view) */
  onChange(listener: (cause: string) => void): void;
  onViewportChange(listener: (viewport: ViewportValue) => void): void;
  getViewport(): ViewportValue;
  setViewport(viewport: ViewportValue): void;
  /** 전체 보기: 문서 전체를 여백을 두고 화면 가운데에 담는다 */
  fitAll(): void;
  /** 엔진 테마를 바꾼다(모델 변경 알림이 없다) */
  setTheme(theme: EngineTheme): void;
  release(): void;
}

/** 웹뷰 상태 저장소(acquireVsCodeApi()의 getState·setState) */
export interface WebviewStateStore {
  getState(): unknown;
  setState(state: unknown): void;
}

/** 오류 띠와 알림 띠. null이면 숨긴다 */
export interface ControllerView {
  showErrors(errors: readonly EngineLoadIssue[] | null): void;
  showNotice(text: string | null): void;
  /** WebGL2 미지원 안내와 "텍스트 편집기로 다시 열기" 동작을 보인다(REQ-VSC-017) */
  showUnsupported(): void;
}

export interface PanelControllerDeps {
  /** 엔진을 만든다. readOnly는 만들 때만 정할 수 있다(createErd 옵션). theme은 처음 테마 */
  createEngine(options: {
    readonly readOnly: boolean;
    readonly theme: EngineTheme;
  }): ControllerEngine;
  /** WebGL2를 쓸 수 있는가. init을 받을 때(엔진을 만들기 전) 한 번 부른다(design.md §4.4) */
  supportsWebgl2(): boolean;
  post(message: WebviewMessage): void;
  readonly state: WebviewStateStore;
  readonly view: ControllerView;
}

export type PanelState = 'loading' | 'editable' | 'error' | 'unsupported';

export const CANONICAL_NOTICE =
  '이 파일은 첫 편집 때 표준 모양으로 다시 쓰입니다(들여쓰기·키 순서·줄바꿈).';
export const YAML_COMMENT_NOTICE = 'YAML 주석은 사라집니다.';
/** `.erd` 글에서 Mermaid가 담지 못하는 줄: 주제 영역, 캔버스 물건, 인덱스, DB별 타입 */
const NOT_IN_MERMAID = /^(?:area|note|shape|text|line) |^ +index |^@dbtype /m;
export const MERMAID_NOTICE =
  '인덱스, 주제 영역, 메모와 도형은 Mermaid 글에 저장되지 않습니다. 남기려면 .erd로 내보내세요.';
export const UNKNOWN_FORMAT_MESSAGE =
  '파일 이름으로 형식을 정할 수 없습니다. .erd·.json·.yaml·.yml·.mmd 파일만 ERD 편집기로 열 수 있습니다.';
/** WebGL2 미지원 안내(design.md §4.4) */
export const UNSUPPORTED_MESSAGE = '이 환경에서는 ERD를 표시할 수 없습니다(WebGL2 미지원).';
export const UNSUPPORTED_REOPEN_LABEL = '텍스트 편집기로 다시 열기';

const isFields = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** 웹뷰 상태에 저장된 화면 위치. 모양이 맞지 않으면 null */
function savedViewport(state: unknown): ViewportValue | null {
  if (!isFields(state) || !isFields(state.viewport)) return null;
  const { x, y, zoom } = state.viewport;
  if (typeof x !== 'number' || typeof y !== 'number' || typeof zoom !== 'number') return null;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(zoom) || zoom <= 0) {
    return null;
  }
  return { x, y, zoom };
}

export class PanelController {
  private engine: ControllerEngine | null = null;
  private readOnly = false;
  private current: PanelState = 'loading';
  private format: DocumentFormat | null = null;
  /** 이 패널의 기준 버전: 마지막으로 받은 init·update·ack의 버전 */
  private version = 0;
  /** 마지막으로 불러오거나 만든 텍스트(design.md §2.5) */
  private last = '';
  /** init 때 웹뷰 상태에서 읽은 화면 위치(첫 load 뒤 한 번 되살린다) */
  private restore: ViewportValue | null = null;
  private restored = false;
  /** Mermaid 안내를 보였는가(파일을 연 동안 한 번) */
  private mermaidNoticed = false;
  /** Mermaid 글에는 보기 설정을 적을 곳이 없다: 고른 설정을 들고 있다가 글을 다시 읽은 뒤 되살린다 */
  private viewOptions: object | null = null;
  /** 엔진을 다시 만들 때 옮길 화면 위치 */
  private carried: ViewportValue | null = null;
  /** 지금 엔진 테마(init·theme 메시지로 정한다). 새로 만드는 엔진도 이 테마로 만든다 */
  private theme: EngineTheme = 'light';
  // @MX:NOTE: [AUTO] 마지막 탭 — 다시 읽기(update)의 load에 넘기는 subjectAreaId의 단일 출처(SPEC-AREA-001 design.md §3.1, A9, VSCODE-001 S2 개정 R2).
  // 글을 읽은 뒤와 그 엔진의 모든 change 뒤에 엔진에서 읽어 고친다. 읽을 수 없는 글로 빈 엔진을 둔 동안(tabEngine = null)은 고치지 않는다.
  // undefined = 아직 읽은 글이 없음: 그때 load는 필드 없이 불러 파일의 `@view area=`를 따른다(첫 열기)
  private tab: string | null | undefined = undefined;
  /** tab을 읽어도 되는 엔진(마지막으로 글을 읽은 엔진) */
  private tabEngine: ControllerEngine | null = null;

  constructor(private readonly deps: PanelControllerDeps) {}

  get state(): PanelState {
    return this.current;
  }

  get lastText(): string {
    return this.last;
  }

  /** 스크립트가 받을 준비가 됨을 알린다(design.md §2.5 loading) */
  start(): void {
    this.deps.post({ type: 'ready' });
  }

  handle(message: HostMessage): void {
    switch (message.type) {
      case 'init':
        if (this.engine !== null || this.current === 'unsupported') return;
        this.theme = themeForKind(message.themeKind);
        if (!this.deps.supportsWebgl2()) {
          // 엔진을 만들지 않는다(REQ-VSC-017). 엔진 자신의 미지원 안내에는 다시 열기 동작이 없어 확장이 먼저 판정한다
          this.current = 'unsupported';
          this.deps.view.showUnsupported();
          return;
        }
        this.format = message.format;
        this.version = message.version;
        this.restore = savedViewport(this.deps.state.getState());
        this.show(message.text);
        return;
      case 'theme':
        // 같은 값이어도 부른다: 툴바 테마 전환은 그 패널에만 잠깐 적용되고 다음 VS Code 테마 변경이 덮는다(design.md §4.5)
        this.theme = themeForKind(message.themeKind);
        this.engine?.setTheme(this.theme);
        return;
      case 'update':
        if (this.engine === null) return;
        this.version = message.version;
        if (sameText(message.text, this.last)) return;
        this.show(message.text);
        return;
      case 'ack':
        if (this.engine === null) return;
        // 늦게 온 낡은 ack가 기준 버전을 되돌리지 않게 한다
        this.version = Math.max(this.version, message.version);
        return;
      default:
        // clipboardText는 웹뷰 시작 코드가 다룬다
        return;
    }
  }

  /** 오류 띠·미지원 안내의 "텍스트로 다시 열기" */
  reopenAsText(): void {
    this.deps.post({ type: 'runCommand', command: 'erdJs.reopenAsText' });
  }

  dispose(): void {
    this.engine?.release();
    this.engine = null;
  }

  /** 텍스트를 불러와 상태(editable·error)를 정한다 */
  private show(text: string): void {
    this.last = text;
    const format = this.format;
    if (format === null) {
      if (this.engine === null || !this.readOnly) this.replaceEngine(true);
      this.tabEngine = null;
      this.enterError([{ message: UNKNOWN_FORMAT_MESSAGE }]);
      return;
    }
    // 첫 글은 필드 없이(파일의 탭), 그 뒤 모든 다시 읽기는 들고 있는 탭을 넘긴다(SPEC-AREA-001 A9)
    const input: EngineLoadInput =
      this.tab === undefined ? { format, text } : { format, text, subjectAreaId: this.tab };
    const result = (this.engine ?? this.replaceEngine(false)).load(input);
    if (result.ok && blockingIssues(result.errors).length === 0) {
      if (this.readOnly) this.replaceEngine(false).load(input);
      this.holdTab();
      this.current = 'editable';
      if (this.viewOptions !== null) this.engine?.setViewOptions(this.viewOptions);
      this.deps.view.showErrors(null);
      this.finishLoad();
      this.deps.view.showNotice(this.noticeFor(format, text));
      return;
    }
    if (result.ok) {
      // 읽을 수 있는 부분을 읽기 전용 엔진으로 보인다
      if (!this.readOnly) this.replaceEngine(true).load(input);
      this.holdTab();
      this.enterError(blockingIssues(result.errors));
      return;
    }
    // 읽을 수 없다: 엔진에는 이전 모델이 남아 있으므로 빈 읽기 전용 엔진을 새로 만든다. 탭은 들고 있던 값을 그대로 둔다
    this.replaceEngine(true);
    this.tabEngine = null;
    this.enterError([{ message: result.reason.message }]);
  }

  /** 글을 읽은 엔진의 탭을 들고, 그 엔진의 change마다 다시 읽게 한다 */
  private holdTab(): void {
    const engine = this.engine;
    if (engine === null) return;
    this.tabEngine = engine;
    this.tab = engine.getSubjectAreaId();
  }

  private enterError(errors: readonly EngineLoadIssue[]): void {
    this.current = 'error';
    // 엔진 오류의 열·코드 같은 다른 필드는 띠에 쓰지 않는다
    this.deps.view.showErrors(
      errors.map((e) =>
        e.line === undefined ? { message: e.message } : { line: e.line, message: e.message },
      ),
    );
    this.deps.view.showNotice(null);
    this.finishLoad();
  }

  /** load 뒤 화면 위치: 처음 한 번은 저장된 위치, 그 뒤 엔진을 다시 만들었으면 옮긴 위치 */
  private finishLoad(): void {
    const engine = this.engine;
    if (engine === null) return;
    if (!this.restored) {
      this.restored = true;
      if (this.restore !== null) {
        engine.setViewport(this.restore);
        this.carried = null;
        return;
      }
      // 저장된 위치가 없으면(처음 연 문서) 전체 보기로 가운데에 담는다. 빈 엔진에서 load하면 화면이 (0, 0)에 남아
      // 다이어그램이 왼쪽 위에 붙어 보였다
      this.carried = null;
      engine.fitAll();
      return;
    }
    if (this.carried !== null) {
      engine.setViewport(this.carried);
      this.carried = null;
    }
  }

  // @MX:WARN: [AUTO] editable ↔ error 전환은 엔진을 해제한 뒤 새로 만든다(readOnly는 만들 때만 정할 수 있다)
  // @MX:REASON: 새 엔진을 먼저 만들고 옛 엔진을 나중에 해제하면 잠깐 WebGL 컨텍스트 둘을 잡는다. 페이지당 상한(6)에 가까운 환경에서 컨텍스트를 잃을 수 있고, release를 빠뜨리면 컨텍스트가 샌다
  private replaceEngine(readOnly: boolean): ControllerEngine {
    const old = this.engine;
    if (old !== null) {
      this.carried = old.getViewport();
      this.engine = null;
      old.release();
    }
    const engine = this.deps.createEngine({ readOnly, theme: this.theme });
    this.engine = engine;
    this.readOnly = readOnly;
    engine.onChange((cause) => this.engineChanged(engine, cause));
    engine.onViewportChange((viewport) => {
      if (this.engine === engine) this.saveViewport(viewport);
    });
    return engine;
  }

  // @MX:NOTE: [AUTO] 'view'(탭 바꾸기)는 편집이 아니다(SPEC-AREA-001 R2, VSCODE-001 S2 개정). 문서를 고쳐짐으로 만들지 않고
  // 다음 저장에 다른 편집과 함께 남는다(A2). 탭은 모든 change 뒤 엔진에서 읽어 든다(design.md §3.1)
  private engineChanged(engine: ControllerEngine, cause: string): void {
    if (engine !== this.engine) return;
    if (engine === this.tabEngine) this.tab = engine.getSubjectAreaId();
    // 외부 교체(load)는 보내지 않는다. 오류 상태(읽기 전용)에서는 어떤 변경도 보내지 않는다(REQ-VSC-010)
    if (this.current !== 'editable' || cause === 'replace') return;
    const format = this.format;
    if (format === null) return;
    if (format === 'mermaid') this.viewOptions = engine.getViewOptions();
    const text = engine.serialize(format, this.last);
    if (cause === 'view') {
      // 편집은 보내지 않고 엔진 글만 기억한다: 호스트 실행 취소로 탭을 바꾸기 전 글이 와도 다시 읽어 탭을 넘긴다(AC-AREA-022 (5e))
      this.last = text;
      return;
    }
    if (sameText(text, this.last)) {
      this.warnUnsaved(engine, format);
      return;
    }
    this.last = text;
    this.deps.post({ type: 'edit', text, baseVersion: this.version });
  }

  /** 글에 남지 않는 편집을 처음 했을 때 한 번 알린다. 옮긴 자리는 알리지 않는다 */
  private warnUnsaved(engine: ControllerEngine, format: DocumentFormat): void {
    if (format !== 'mermaid' || this.mermaidNoticed) return;
    if (!NOT_IN_MERMAID.test(engine.serialize('erd'))) return;
    this.mermaidNoticed = true;
    this.deps.view.showNotice(MERMAID_NOTICE);
  }

  private saveViewport(viewport: ViewportValue): void {
    const state = this.deps.state.getState();
    this.deps.state.setState({
      ...(isFields(state) ? state : {}),
      viewport: { x: viewport.x, y: viewport.y, zoom: viewport.zoom },
    });
  }

  /** 표준 모양 알림 문구. 불러온 텍스트가 표준 직렬화와 같으면(줄바꿈 맞춤, 탭 값 차이 무시 — SPEC-AREA-001 §3.1) null */
  private noticeFor(format: DocumentFormat, text: string): string | null {
    // Mermaid는 원문을 지키므로 표준 모양으로 다시 쓰이지 않는다
    if (format === 'mermaid') return null;
    const engine = this.engine;
    if (engine === null || sameIgnoringTab(engine.serialize(format), text, format)) return null;
    return format === 'yaml' ? `${CANONICAL_NOTICE} ${YAML_COMMENT_NOTICE}` : CANONICAL_NOTICE;
  }
}

/**
 * 오류 띠와 닫을 수 있는 알림 띠를 root 안에 만든다. 문구는 텍스트 노드로만 넣는다(웹뷰 사용자 문자열, plan.md §D).
 * root.ownerDocument로 요소를 만들므로 웹뷰 전역에 기대지 않는다.
 */
export function createDomView(root: HTMLElement, onReopen: () => void): ControllerView {
  const doc = root.ownerDocument;
  const band = (attribute: string, role: string, colors: string): HTMLElement => {
    const element = doc.createElement('div');
    element.setAttribute(attribute, '');
    element.setAttribute('role', role);
    element.hidden = true;
    element.style.cssText =
      'position:relative;z-index:2147483646;margin:0;padding:8px 12px;' +
      'font:13px/1.5 var(--vscode-font-family, sans-serif);' +
      colors;
    return element;
  };

  const errors = band(
    'data-erd-errors',
    'alert',
    'background:var(--vscode-inputValidation-errorBackground, #5a1d1d);' +
      'color:var(--vscode-foreground, #fff);' +
      'border-bottom:1px solid var(--vscode-inputValidation-errorBorder, #be1100)',
  );
  const errorTitle = doc.createElement('p');
  errorTitle.style.margin = '0 0 4px';
  errorTitle.textContent = '이 파일을 읽는 중 오류가 있어 읽기 전용으로 보입니다.';
  const errorList = doc.createElement('ul');
  errorList.style.margin = '0 0 6px';
  const reopen = doc.createElement('button');
  reopen.type = 'button';
  reopen.textContent = '텍스트로 다시 열기';
  reopen.addEventListener('click', () => onReopen());
  errors.append(errorTitle, errorList, reopen);

  const notice = band(
    'data-erd-notice',
    'status',
    'background:var(--vscode-inputValidation-infoBackground, #063b49);' +
      'color:var(--vscode-foreground, #fff);' +
      'border-bottom:1px solid var(--vscode-inputValidation-infoBorder, #007acc)',
  );
  const noticeText = doc.createElement('span');
  const close = doc.createElement('button');
  close.type = 'button';
  close.textContent = '닫기';
  close.style.marginLeft = '8px';
  close.addEventListener('click', () => {
    notice.hidden = true;
  });
  notice.append(noticeText, close);

  const unsupported = band(
    'data-erd-unsupported',
    'alert',
    'background:var(--vscode-editor-background, #1e1e1e);' +
      'color:var(--vscode-foreground, #ccc);padding:16px',
  );
  const unsupportedText = doc.createElement('p');
  unsupportedText.style.margin = '0 0 8px';
  unsupportedText.textContent = UNSUPPORTED_MESSAGE;
  const reopenText = doc.createElement('button');
  reopenText.type = 'button';
  reopenText.textContent = UNSUPPORTED_REOPEN_LABEL;
  reopenText.addEventListener('click', () => onReopen());
  unsupported.append(unsupportedText, reopenText);

  root.append(errors, notice, unsupported);
  return {
    showUnsupported() {
      unsupported.hidden = false;
    },
    showErrors(list) {
      if (list === null) {
        errorList.replaceChildren();
        errors.hidden = true;
        return;
      }
      errorList.replaceChildren(
        ...list.map((issue) => {
          const item = doc.createElement('li');
          item.textContent =
            issue.line === undefined ? issue.message : `${issue.line}행: ${issue.message}`;
          return item;
        }),
      );
      errors.hidden = false;
    },
    showNotice(text) {
      if (text === null) {
        notice.hidden = true;
        return;
      }
      noticeText.textContent = text;
      notice.hidden = false;
    },
  };
}
