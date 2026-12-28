// 편집기 동작 명령: VS Code 명령·단축키 ↔ 웹뷰 엔진 동작.
//
// 키 소유 결정(이중 처리 막기): VS Code 웹뷰는 웹뷰 안의 keydown이 window까지 올라오면 그 키를 워크벤치로 전달하고, 워크벤치는
// 그 키에 맞는 단축키 명령을 실행한다(webview pre/index.html handleInnerKeydown, defaultPrevented를 보지 않는다). 엔진은 처리한 키의
// 전파를 끊지 않으므로, 같은 키를 엔진과 VS Code 단축키가 둘 다 가지면 키 한 번에 두 번 실행된다. 그래서 아래 동작은 VS Code가 키를
// 가진다: package.json keybindings(사용자가 "바로 가기 키" 화면에서 바꾼다) → 명령 → 확장 호스트가 활성 패널에 action 메시지 →
// 웹뷰가 엔진 동작 실행. 웹뷰 엔진은 WEBVIEW_KEYMAP으로 이 동작들의 기본 키를 끈다.
// 엔진이 계속 가지는 키: 실행 취소·다시 실행(VS Code 문서 실행 취소로 가는 가로채기 경로 M, intercept.ts — 바꾸지 않는다),
// 방향키 이동(누르는 동안 실행 취소 한 단위로 묶으려면 keyup이 필요하다), Tab·Enter·Escape 초점 이동(초점이 컨테이너 밖으로 나갈 때는
// 기본 동작을 막지 않아야 한다), ContextMenu 키(VS Code 단축키 이름이 없다). 이 키들은 VS Code 명령이 없어 겹치지 않는다.
// 엔진 공개 API에 없는 동작(삭제·전체 선택·메뉴·관계 목록)은 "다리 키"로 실행한다: 엔진 키 지도에 사람이 누를 수 없는 조합
// (Ctrl+Alt+Shift+Meta+F21~F24)을 그 동작으로 걸고, 웹뷰가 그 키의 keydown을 엔진 컨테이너에 보낸다. 엔진 공개 API(닫힌 목록)를
// 늘리지 않으려고 고른 길이다.
// vscode를 import하지 않는다(REQ-VSC-024).
import type { KeymapOverrides } from '@erd-js/core';
import type { HostMessage } from './protocol.ts';

/** VS Code 명령(erdJs.<동작>)으로 등록하는 엔진 동작 */
export const EDITOR_ACTIONS = [
  'delete',
  'selectAll',
  'contextMenu',
  'connect',
  'zoomIn',
  'zoomOut',
  'fitAll',
  'fitSelection',
] as const;
export type EditorAction = (typeof EDITOR_ACTIONS)[number];

/** 다리 키로 실행하는 동작 */
type BridgeAction = Extract<EditorAction, 'delete' | 'selectAll' | 'contextMenu' | 'connect'>;

/** 다리 키: Ctrl·Alt·Shift·Meta를 모두 누른 기능 키. key와 물리 code */
export interface BridgeKey {
  readonly key: string;
  readonly code: string;
}

// @MX:NOTE: [AUTO] 다리 키 — 엔진 공개 API에 없는 동작을 웹뷰가 실행하는 길. WEBVIEW_KEYMAP과 짝이 맞아야 한다(actions.test.ts가 core 키 지도로 확인)
export const BRIDGE_KEYS: { readonly [A in BridgeAction]: BridgeKey } = {
  delete: { key: 'F21', code: 'F21' },
  selectAll: { key: 'F22', code: 'F22' },
  contextMenu: { key: 'F23', code: 'F23' },
  connect: { key: 'F24', code: 'F24' },
};

const bridge = (action: BridgeAction): string[] => [
  `Ctrl+Alt+Shift+Meta+${BRIDGE_KEYS[action].key}`,
];

/** 웹뷰 엔진 키 지도: VS Code가 키를 가진 동작은 기본 키를 끄고 다리 키만 남긴다 */
export const WEBVIEW_KEYMAP: KeymapOverrides = {
  delete: bridge('delete'),
  selectAll: bridge('selectAll'),
  contextMenu: ['ContextMenu', ...bridge('contextMenu')],
  connect: bridge('connect'),
  zoomIn: null,
  zoomOut: null,
  fitAll: null,
  fitSelection: null,
};

/** 동작 실행에 쓰는 엔진 공개 API 부분 */
export interface ActionEngine {
  zoomBy(factor: number): void;
  fitAll(): void;
  fitSelection(): void;
}

/** 지금 초점 요소의 판정에 쓰는 필드 */
export interface ElementLike {
  readonly tagName?: string;
  readonly isContentEditable?: boolean;
}

export interface ActionDeps {
  /** 지금 엔진. 없으면(미지원 상태) null */
  readonly engine: ActionEngine | null;
  /** 웹뷰 문서의 초점 요소(document.activeElement) */
  readonly activeElement: ElementLike | null;
  /** 엔진 컨테이너에 다리 키 keydown(Ctrl·Alt·Shift·Meta 모두 누름)을 보낸다 */
  readonly dispatchKey: (key: BridgeKey) => void;
}

/** 엔진과 같은 편집 가능 대상 판정(packages/core interaction/dom.ts isEditable) */
export function isEditable(el: ElementLike | null): boolean {
  const tag = el?.tagName?.toUpperCase();
  return (
    tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el?.isContentEditable === true
  );
}

/** 내장 UI 확대·축소 버튼과 같은 배율 */
const ZOOM_IN = 1.25;
const ZOOM_OUT = 0.8;

/**
 * action 메시지 하나를 실행한다. 입력칸에 초점이 있으면 실행하지 않는다: 그 키(Backspace, R, Shift+1의 !)는 입력칸의 글자이고
 * VS Code는 웹뷰 안의 초점을 모른 채 단축키를 실행하기 때문이다. 실행했으면 true
 */
export function runEditorAction(action: EditorAction, deps: ActionDeps): boolean {
  const { engine } = deps;
  if (!engine || isEditable(deps.activeElement)) return false;
  switch (action) {
    case 'zoomIn':
    case 'zoomOut':
      engine.zoomBy(action === 'zoomIn' ? ZOOM_IN : ZOOM_OUT);
      return true;
    case 'fitAll':
    case 'fitSelection':
      engine[action]();
      return true;
    default:
      deps.dispatchKey(BRIDGE_KEYS[action]);
      return true;
  }
}

/** keydown 판정에 쓰는 필드 */
export interface KeyEventLike {
  readonly key: string;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
}

/**
 * Mod+A인가. 엔진이 전체 선택 키를 VS Code에 넘겼으므로 웹뷰가 브라우저 기본 동작(문서 글자 전체 선택)만 막는다(전파는 그대로 둬
 * VS Code 단축키가 실행된다)
 */
export function isSelectAllKey(event: KeyEventLike, mac: boolean): boolean {
  const mod = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  return mod && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'a';
}

/** 패널 하나(확장 호스트 쪽). active는 VS Code WebviewPanel.active */
export interface ActionPanel {
  readonly active: boolean;
  post(message: HostMessage): unknown;
}

// @MX:NOTE: [AUTO] 명령 → 활성 패널 하나. 같은 문서를 두 패널에 열어도 보이는 활성 패널만 실행한다
/** 확장 호스트: 열린 패널을 알고 명령을 활성 패널에 보낸다 */
export class ActionRouter {
  private readonly panels = new Map<string, ActionPanel>();

  add(id: string, panel: ActionPanel): void {
    this.panels.set(id, panel);
  }

  remove(id: string): void {
    this.panels.delete(id);
  }

  /** 활성 패널에 action 메시지를 보낸다. 활성 패널이 없으면 false */
  run(action: EditorAction): boolean {
    return this.post({ type: 'action', action });
  }

  /** 활성 패널에 메시지 하나를 보낸다. 활성 패널이 없으면 false */
  post(message: HostMessage): boolean {
    for (const panel of this.panels.values()) {
      if (!panel.active) continue;
      panel.post(message);
      return true;
    }
    return false;
  }
}
