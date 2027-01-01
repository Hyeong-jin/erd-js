// 내장 부품끼리의 연결 (SPEC-UI-001 design.md §4). 부품은 서로를 import하지 않고 에디터마다 하나인 이 연결점에 자기 동작을 등록한다.
// 등록한 부품이 꺼졌거나 호스트 부품으로 바뀌었으면 그 동작이 없다(호출하는 쪽은 없을 때의 대체 동작을 가진다).
// 엔진 공개 API가 아니다. 호스트 부품은 공개 API와 상태 구독 함수만 받는다(REQ-UI-001).
import type { CellField, EditTransaction, ErdEditor } from '../editor/types.js';
import type { KeymapOverrides } from '../interaction/shortcuts.js';
import type { IconName } from './icons.js';
import { LABELS, type UiLabels } from './labels.js';
import type { UiHistory, UiToolbarGroup, UiToolPlacement, UiWingTab } from './types.js';

export interface InlineEditorOpen {
  /** 닫힐 때(Enter·Escape) DOM 초점을 돌려줄 요소를 고른다. 없거나 문서에서 빠졌으면 돌려주지 않는다 */
  readonly returnFocus?: () => HTMLElement | null;
}

/** 칸 편집기 열기 옵션(SPEC-UI-003 design.md §6.1·§6.5) */
export interface CellEditorOpen extends InlineEditorOpen {
  /** 처음 글자(친 글자 하나). 없으면 그 칸 값 */
  readonly seed?: string | null;
  /**
   * 방금 더한 컬럼의 편집 묶음(SPEC-EDIT-001 design.md §5.3): column_N을 고른 채 열고, Enter·Tab·초점 이탈은 이름과 함께 묶음 확정,
   * Escape나 빈 이름은 묶음 취소(컬럼이 사라지고 기록 없음)
   */
  readonly tx?: EditTransaction;
}

/**
 * 관계 테이블 목록을 여는 요청(SPEC-REL-001 REQ-REL-017, design.md §9.5): 만들기(초점 테이블이 부모) 또는 관계 한쪽 끝의 재연결
 * (메뉴의 부모 바꾸기·자식 바꾸기). returnFocus가 없으면 닫을 때 DOM 초점을 캔버스 호스트로 돌린다
 */
export type ConnectListRequest =
  | { readonly mode: 'create'; readonly tableId: string }
  | { readonly mode: 'parent' | 'child'; readonly relationshipId: string };

export interface UiBus {
  /** 캔버스 호스트(createErd가 받은 요소). mountUi가 넣는다. 부품은 DOM 이벤트(두 번 누름, 포인터 위치)와 크기만 읽는다 */
  canvasHost: HTMLElement | null;
  /** 인라인 편집기(design.md §4.3): 요소 이름에 입력칸을 연다. 열지 못하면(getNameRect null, 읽기 전용) false */
  openInlineEditor: ((elementId: string, options?: InlineEditorOpen) => boolean) | null;
  /**
   * 칸 편집기(SPEC-UI-003 design.md §6.1): 컬럼 칸(getCellRect 사각형)에 입력칸을 연다. 열지 못하면(칸 사각형 없음, 읽기 전용,
   * 인라인 편집기 자리가 그려지지 않음) false
   */
  openCellEditor:
    ((columnId: string, field: CellField, options?: CellEditorOpen) => boolean) | null;
  /** 가져오기·내보내기 메뉴를 열거나 닫는다. anchor는 메뉴를 연 버튼 */
  toggleMenu: ((anchor: HTMLElement) => void) | null;
  /** 가져오기·내보내기 메뉴를 닫기만 한다(열려 있지 않으면 아무것도 안 함). 툴바가 다른 패널을 열 때 부른다(SPEC-UI-003 design.md §8.2) */
  closeMenu: (() => void) | null;
  /** 관계 테이블 목록을 연다(SPEC-REL-001 REQ-REL-017). 메뉴가 부르고 connectrequest 알림에도 열린다 */
  openConnectList: ((request: ConnectListRequest) => void) | null;
  /** 캔버스 메뉴를 그 요소에 연다(x·y는 캔버스 호스트 안 점). 메뉴가 없거나 읽기 전용이면 null */
  openContextMenu: ((id: string | null, x: number, y: number) => void) | null;
  /** 주제 영역 띠: 지금 탭의 테이블 목록(넣기·빼기)을 연다. 캔버스 빈 곳 메뉴가 부르고, 닫으면 DOM 초점이 캔버스 호스트로 간다 */
  openAreaTables: (() => void) | null;
  /**
   * 내장 속성 패널: 패널 요소와 구역 진입 대상(design.md §4.6.1 — 선택이 하나면 첫 입력칸, 아니면 패널 틀).
   * target은 걸려 있는 프레임 반영을 먼저 끝내 지금 선택의 입력칸을 돌려준다
   */
  inspectorEntry: { readonly panel: HTMLElement; readonly target: () => HTMLElement } | null;
  /**
   * 테마를 바꿨다. mountUi가 엔진 알림 themechange(SPEC-UI-003 개정 E10)마다 부르고, 툴바 테마 단추도 부른다(WebGL2가 없는 에디터는
   * 알림이 없다). mountUi의 테마 적기 한 곳(모든 자리의 부품·팝업·호스트 메뉴 자리)도 여기에 든다
   */
  readonly themeListeners: Set<() => void>;
  /** 내장 부품 문구(기본 한국어 + 호스트 덮어쓰기). mountUi가 부품을 만들기 전에 넣는다 */
  labels: UiLabels;
  /** 호스트 실행 취소 기록(옵션 history). 없으면 null이고 툴바가 엔진 기록을 본다 */
  history: UiHistory | null;
  /** 화면에 보일 단축키 덮어쓰기(옵션 shortcuts, keys.ts) */
  shortcuts: KeymapOverrides;
  /**
   * 가져오기·내보내기 메뉴가 내장 부품인가(옵션이 없거나 true). mountUi가 부품을 만들기 전에 넣는다. false면(메뉴를 끄거나 호스트 부품)
   * 내장 툴바가 여닫을 메뉴가 없으므로 가져오기·내보내기 버튼을 만들지 않는다(SPEC-UI-002 DD7, REQ-UIH-011)
   */
  menuBuiltin: boolean;
  /**
   * 가져오기·내보내기 메뉴가 호스트 부품인가(옵션이 생성 함수). mountUi가 부품을 만들기 전에 넣는다. 그러면 내장 툴바가 "파일" 단추를 만들고
   * 메뉴 자리 자신이 그 팝업이 된다(SPEC-UI-003 개정 W4, design.md §16.5)
   */
  menuHost: boolean;
  /**
   * 내장 속성 패널이 선택이 없을 때 숨는가(옵션 inspectorWhenEmpty가 'show'가 아니면, 기본 숨김). mountUi가 부품을 만들기 전에 넣는다. 내장 속성 패널만 읽으므로
   * 호스트 부품에는 닿지 않는다(SPEC-UI-002 DD8, REQ-UIH-012·015)
   */
  hideEmptyInspector: boolean;
  /**
   * 좁은 배치(SPEC-EDIT-001 REQ-EDIT-018·019): 루트가 좁은가(mountUi가 부품을 만들기 전에 넣고 루트 폭이 바뀔 때 고친다). 바뀌면 narrowListeners를 부른다
   */
  narrow: boolean;
  /** 붙박이 배치(옵션 arrangement): 도구 줄·속성 패널·아래 줄이 가장자리에 붙는다. mountUi가 부품을 만들기 전에 정하고 그 뒤로 바꾸지 않는다 */
  docked: boolean;
  /** 호스트가 뺀 툴바 묶음(옵션 toolbarHide) */
  toolbarHide: readonly UiToolbarGroup[];
  /** 오른쪽 날개(wing.ts). 붙박이 배치이고 속성 패널 자리가 있을 때만 있다 */
  wing: {
    readonly show: (id: string) => boolean;
    readonly toggle: () => void;
    /** 탭을 더하고 떼는 함수를 돌려준다. mark를 주면 툴바에도 여닫는 단추를 둔다 */
    readonly add: (tab: UiWingTab, mark?: IconName) => () => void;
  } | null;
  /** 날개를 여닫는 툴바 단추 */
  wingToggle: HTMLElement | null;
  /** 그리기 도구 막대의 자리(tool-dock.ts). 붙박이 배치이고 내장 막대가 있을 때만 있다 */
  tools: {
    readonly get: () => UiToolPlacement;
    readonly set: (placement: UiToolPlacement) => void;
  } | null;
  /** 도구 막대의 자리가 바뀌었다(화면 맞춤 여백과 보기 카드가 다시 잰다) */
  readonly toolListeners: Set<() => void>;
  readonly narrowListeners: Set<() => void>;
  /**
   * 보기 카드 접기(SPEC-VIEW-001 design.md §3.4). 지도와 줄이 함께 붙어 손잡이 막대가 있을 때 mountUi가 넣고 뗄 때 비운다.
   * 없으면 접기 토글은 아무 일도 하지 않는다
   */
  viewFold: { readonly folded: () => boolean; readonly toggle: () => void } | null;
  /** 보기 카드 모양이 바뀌었다(접기·펴기). 줄(aria-expanded)과 미니맵(등록 풀기·다시 등록)이 듣는다 */
  readonly viewListeners: Set<() => void>;
}

const buses = new WeakMap<object, UiBus>();

// @MX:ANCHOR: [AUTO] 부품 테마 표시의 한 곳 — data-erd-theme 값이 style.ts의 CSS 변수 선택자와 맞아야 밝은·어두운 토큰이 바뀐다
// @MX:REASON: 내장 부품 여덟 개(툴바·가져오기·내보내기 메뉴·속성 패널·확대 버튼·미니맵·툴팁·캔버스 메뉴·관계 목록)와 mountUi의 테마 적기 한 곳(모든 부품·팝업·호스트 메뉴 자리, SPEC-UI-003 M5)이 부른다. 속성 이름이나 값을 바꾸면 style.ts의 [data-erd-theme="dark"] 규칙이 맞지 않아 AC-UI-022·AC-TED-021 (5) 어두운 테마 판정이 깨진다
/** 부품 요소에 엔진의 지금 테마를 적는다(CSS 변수가 data-erd-theme으로 밝은·어두운 토큰을 고른다) */
export function applyTheme(el: HTMLElement, editor: ErdEditor): void {
  el.dataset.erdTheme = editor.getTheme();
}

// @MX:ANCHOR: [AUTO] 에디터마다 하나인 부품 연결점 — 부품은 서로를 import하지 않고 여기에 자기 동작을 등록한다(없으면 호출하는 쪽이 대체 동작)
// @MX:REASON: mountUi와 내장 부품·구역 이동 모듈 여덟 곳이 같은 객체를 읽고 쓴다. WeakMap 키가 에디터라 해제 뒤 정리를 따로 하지 않는다. 엔진 공개 API가 아니므로 호스트 부품에 넘기면 안 된다(REQ-UI-001)
export function busOf(editor: ErdEditor): UiBus {
  let bus = buses.get(editor);
  if (!bus) {
    bus = {
      canvasHost: null,
      openInlineEditor: null,
      openCellEditor: null,
      toggleMenu: null,
      closeMenu: null,
      openConnectList: null,
      openContextMenu: null,
      openAreaTables: null,
      inspectorEntry: null,
      themeListeners: new Set(),
      labels: LABELS,
      history: null,
      shortcuts: {},
      menuBuiltin: true,
      menuHost: false,
      hideEmptyInspector: false,
      narrow: false,
      docked: false,
      toolbarHide: [],
      wing: null,
      wingToggle: null,
      tools: null,
      toolListeners: new Set(),
      narrowListeners: new Set(),
      viewFold: null,
      viewListeners: new Set(),
    };
    buses.set(editor, bus);
  }
  return bus;
}
