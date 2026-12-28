// 실행 취소·클립보드 가로채기 (SPEC-VSCODE-001 REQ-VSC-012, REQ-VSC-019, design.md §3.2·§3.3·§4.6).
//
// 문서 실행 취소의 소유자는 VS Code 하나다(design.md §3.1). 엔진은 캔버스 호스트의 대상 단계 keydown에서 Mod+Z·Mod+Shift+Z·Ctrl+Y를
// 자기 실행 취소로 바꾸고, 내장 툴바 버튼은 엔진의 실행 취소·다시 실행 API를 부른다. 이 모듈은 window 캡처 단계에서 그 입력을 먼저 받아
// 전파를 끊고(stopPropagation) 기본 동작을 막은 뒤(preventDefault) 메시지 하나를 보낸다(경로 M, run M1-2 결정).
// 확장 호스트가 vscode.commands.executeCommand('undo' | 'redo')를 부른다.
// 클립보드도 같은 자리에서 가로채 VS Code 클립보드를 거친다: 복사 = copySelection → clipboardWrite, 붙여넣기 = clipboardRead →
// (clipboardText 응답) → paste. DOM copy·paste 사건은 막기만 해서 엔진이 같은 동작을 한 번 더 하지 않게 한다.
// 편집 가능한 대상(input·textarea·select·contenteditable) 안의 입력은 가로채지 않는다(design.md §3.3 한계).
// 꾸밈 키(SPEC-STYLE-001 REQ-STY-017, 그 SPEC design.md §8.2): 엔진이 처리해 preventDefault한 Mod+B·I·U·Shift+X는 문서 거품 단계에서
// 전파만 끊어 window의 워크벤치 넘김 듣개(actions.ts 머리말)에 닿지 않게 한다. 엔진은 그 키를 그대로 받는다.
// 키 판정은 엔진의 단축키 표(packages/core interaction/shortcuts.ts matchShortcut)와 같다. 툴바 버튼은 접근 이름(aria-label)을
// erdUi에 넘긴 문구와 비교한다. 엔진은 공개 API(copySelection·paste)만 쓰고 실행 취소·다시 실행은 부르지 않는다(AC-VSC-005 grep).
// vscode를 import하지 않는다(REQ-VSC-024).
import type { WebviewMessage } from './protocol.ts';

/** 가로채는 동작 */
export type InterceptAction = 'undo' | 'redo' | 'copy' | 'paste';

/** 키 판정에 쓰는 keydown 필드 */
export interface KeyLike {
  readonly key: string;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  /** 물리 키(KeyB 등). 한글 입력기처럼 key가 라틴 글자가 아닐 때 본다 */
  readonly code?: string;
}

/** 가로채기가 쓰는 엔진 공개 API 부분 */
export interface ClipboardEngine {
  copySelection(): { readonly text: string } | null;
  paste(text: string): unknown;
}

export interface InterceptDeps {
  /** macOS면 Cmd, 아니면 Ctrl이 Mod다(엔진과 같은 판정, isMacPlatform) */
  readonly mac: boolean;
  /** 툴바 버튼 문구(erdUi에 넘긴 값, 기본 UI_LABELS) */
  readonly labels: Readonly<Record<InterceptAction, string>>;
  /** 지금 엔진. 엔진이 없으면(미지원 상태) null */
  readonly engine: () => ClipboardEngine | null;
  readonly post: (message: WebviewMessage) => void;
  /** 진단 모드 기록 한 줄 */
  readonly log?: (line: string) => void;
}

export interface Intercept {
  /** clipboardRead 응답(clipboardText): 비어 있지 않으면 엔진에 붙여 넣는다 */
  clipboardText(text: string): void;
  /** 듣개를 모두 뗀다(여러 번 불러도 된다) */
  dispose(): void;
}

/** 엔진과 같은 플랫폼 판정(packages/core editor/create-erd.ts isMacPlatform, navigator.platform) */
export const isMacPlatform = (platform: string | undefined): boolean =>
  /Mac|iPhone|iPad|iPod/.test(platform ?? '');

/** keydown → 가로챌 동작. 아니면 null. 실행 취소 판정은 엔진 단축키 표와 같다 */
export function keyAction(event: KeyLike, mac: boolean): InterceptAction | null {
  if (event.altKey) return null;
  const { ctrlKey: ctrl, metaKey: meta, shiftKey: shift } = event;
  const mod = mac ? meta && !ctrl : ctrl && !meta;
  const key = event.key.toLowerCase();
  if (mod) {
    if (key === 'z') return shift ? 'redo' : 'undo';
    if (key === 'c' && !shift) return 'copy';
    if (key === 'v' && !shift) return 'paste';
  }
  // 엔진은 Ctrl+Y를 플랫폼과 상관없이 다시 실행으로 본다
  if (ctrl && !meta && !shift && key === 'y') return 'redo';
  return null;
}

/**
 * keydown이 꾸밈 기본 키(Mod+B·I·U, Mod+Shift+X)인가. Mod 판정은 keyAction과 같다.
 * key가 라틴 글자·숫자가 아니면(한글 입력기 'ㅠ') code(KeyB)로 본다 — 엔진 matchAction의 물리 키 대체와 같은 규칙
 */
export function isStyleKey(event: KeyLike, mac: boolean): boolean {
  const { ctrlKey: ctrl, metaKey: meta, shiftKey: shift } = event;
  if (event.altKey || !(mac ? meta && !ctrl : ctrl && !meta)) return false;
  const key = event.key.toLowerCase();
  const letter = /^[a-z0-9]$/.test(key)
    ? key
    : (/^Key([A-Z])$/.exec(event.code ?? '')?.[1]?.toLowerCase() ?? '');
  return shift ? letter === 'x' : letter === 'b' || letter === 'i' || letter === 'u';
}

/** 엔진과 같은 편집 가능 대상 판정(packages/core interaction/dom.ts isEditable) */
function isEditable(target: EventTarget | null): boolean {
  const t = target as { tagName?: unknown; isContentEditable?: unknown } | null;
  if (!t) return false;
  const tag = typeof t.tagName === 'string' ? t.tagName.toUpperCase() : '';
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable === true;
}

/** 눌린 버튼의 접근 이름이 문구 가운데 하나면 그 동작 */
function buttonAction(
  target: EventTarget | null,
  labels: InterceptDeps['labels'],
): InterceptAction | null {
  const closest = (target as { closest?: unknown } | null)?.closest;
  if (typeof closest !== 'function') return null;
  const button = (target as Element).closest('button');
  const label = button?.getAttribute('aria-label');
  if (!label) return null;
  for (const action of ['undo', 'redo', 'copy', 'paste'] as const) {
    if (labels[action] === label) return action;
  }
  return null;
}

// @MX:WARN: [AUTO] window 캡처 단계 듣개 — 엔진의 대상 단계 듣개(캔버스 호스트 keydown·copy·paste, 툴바 버튼 click)보다 먼저 돌아야 한다
// @MX:REASON: 대상·거품 단계로 옮기거나 stopPropagation을 빼면 엔진 실행 취소와 VS Code 실행 취소가 함께 돌아 키 한 번에 두 번 되돌린다.
// 실행 취소는 경로 M만 쓴다(design.md §3.2, run M1-2): 메시지 없이 전파만 끊는 경로 N은 VS Code가 키를 받지 못해 아무 일도 없다
/** window에 캡처 단계 듣개를, 그 문서에 꾸밈 키 거품 단계 듣개 하나를 단다 */
export function installIntercept(target: Window, deps: InterceptDeps): Intercept {
  const log = (line: string): void => deps.log?.(`intercept ${line}`);

  /** 동작 하나를 메시지로 바꾼다. 기록용 결과 문구를 돌려준다 */
  const perform = (action: InterceptAction): string => {
    if (action === 'undo' || action === 'redo') {
      deps.post({ type: action });
      return 'message';
    }
    const engine = deps.engine();
    if (!engine) return 'no engine';
    if (action === 'paste') {
      deps.post({ type: 'clipboardRead' });
      return 'clipboardRead';
    }
    const fragment = engine.copySelection();
    if (!fragment) return 'nothing selected';
    deps.post({ type: 'clipboardWrite', text: fragment.text });
    return 'clipboardWrite';
  };

  const block = (event: Event): void => {
    event.stopPropagation();
    event.preventDefault();
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (isEditable(event.target)) return;
    const action = keyAction(event, deps.mac);
    if (!action) return;
    block(event);
    log(`key ${action} → ${perform(action)}`);
  };
  const onClick = (event: MouseEvent): void => {
    const action = buttonAction(event.target, deps.labels);
    if (!action) return;
    block(event);
    log(`toolbar ${action} → ${perform(action)}`);
  };
  const onClipboardEvent = (event: Event): void => {
    if (isEditable(event.target)) return;
    block(event);
    log(`${event.type} event blocked`);
  };

  const listeners: [string, EventListener][] = [
    ['keydown', onKeyDown as EventListener],
    ['click', onClick as EventListener],
    ['copy', onClipboardEvent],
    ['paste', onClipboardEvent],
  ];
  for (const [type, listener] of listeners) target.addEventListener(type, listener, true);

  // @MX:WARN: [AUTO] 문서 거품 단계 듣개 — 엔진 컨테이너 듣개(거품 단계, preventDefault) 뒤, window 워크벤치 넘김 듣개(거품 단계) 앞에 돌아야 한다
  // @MX:REASON: 캡처 단계로 옮기면 엔진이 키를 받지 못하고, 빼면 VS Code 옆창·인라인 채팅·확장 보기가 꾸밈과 함께 바뀐다.
  // 네 키 판정(isStyleKey)은 엔진 기본 키와 WEBVIEW_KEYMAP에 맞춘 고정 판정이라, 웹뷰 키 지도가 네 꾸밈 동작의 키를 바꾸면 함께 고쳐야 한다
  const onStyleKeyDown = (event: KeyboardEvent): void => {
    if (isEditable(event.target) || !event.defaultPrevented || !isStyleKey(event, deps.mac)) return;
    event.stopPropagation();
  };
  const doc = target.document;
  doc.addEventListener('keydown', onStyleKeyDown);

  return {
    clipboardText(text) {
      const engine = deps.engine();
      if (!engine || text === '') return;
      engine.paste(text);
      log('paste (from VS Code clipboard)');
    },
    dispose() {
      for (const [type, listener] of listeners.splice(0)) {
        target.removeEventListener(type, listener, true);
      }
      doc.removeEventListener('keydown', onStyleKeyDown);
    },
  };
}
