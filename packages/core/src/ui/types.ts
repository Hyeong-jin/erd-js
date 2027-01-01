// 내장 UI 부품 계약의 타입 (SPEC-UI-001 design.md §2, REQ-UI-001).
import type { EditorEventName, EditorListener } from '../editor/events.js';
import type { ErdEditor } from '../editor/types.js';
import type { KeymapOverrides } from '../interaction/shortcuts.js';
import type { UiLabels } from './labels.js';

/** 호스트가 가진 실행 취소 기록(VS Code처럼 문서가 기록을 갖는 호스트). subscribe는 값이 바뀌면 부르고 끊는 함수를 돌려준다 */
export interface UiHistory {
  canUndo(): boolean;
  canRedo(): boolean;
  subscribe(listener: () => void): () => void;
}

/**
 * UI 부품 여덟 가지(spec.md 용어 "UI 부품"). 순서는 에디터 루트 안의 DOM 순서이자 탭 순서다(design.md §1):
 * 툴바 → 가져오기·내보내기 메뉴 → (캔버스 호스트) → 속성 패널 → 확대 버튼 → 미니맵 → 툴팁·인라인 편집기·캔버스 메뉴 층.
 * 캔버스 메뉴(contextMenu)는 오른쪽 클릭·Shift+F10 메뉴와 키보드 관계 테이블 목록을 함께 맡는다(SPEC-REL-001 M4 사용자 결정)
 */
export const UI_PART_NAMES = [
  'toolbar',
  'importExportMenu',
  'inspector',
  'zoomButtons',
  'minimap',
  'editTools',
  'tooltip',
  'inlineEditor',
  'contextMenu',
] as const;

export type UiPartName = (typeof UI_PART_NAMES)[number];

/**
 * 상태 구독 함수. 엔진 알림(design.md §8.1 일곱 가지)을 그대로 받는다. 돌려준 함수를 부르면 끊고,
 * UI를 떼면(UiHandle.destroy) 남은 구독도 모두 끊는다. 내장 부품과 호스트 부품이 같은 함수를 받는다(REQ-UI-001)
 */
export type UiSubscribe = <K extends EditorEventName>(
  type: K,
  listener: EditorListener<K>,
) => () => void;

/** 부품 생성 함수가 넷째 인자로 받는 맥락 */
export interface UiPartContext {
  /** 이 생성 함수가 맡은 부품 */
  readonly part: UiPartName;
  /**
   * createErd 옵션 readOnly. 읽기 전용이면 구조를 바꾸는 부품 동작만 숨기고 확대·검색·테마·보기 설정 전환(setView)은 둔다
   * (2026-11-12 결정 D2). 엔진에는 읽기 전용 조회 함수가 없으므로 이 값으로 안다
   */
  readonly readOnly: boolean;
}

/**
 * 부품 생성 함수(design.md §2): (자리 요소, 엔진 공개 API, 상태 구독 함수, 맥락)을 받아 자리 요소 안에 부품을 만들고
 * 해제 함수를 돌려준다. 내장 부품도 같은 모양이다. 부품은 엔진 공개 API만 쓴다(REQ-UI-003)
 */
export type UiPartFactory = (
  slot: HTMLElement,
  editor: ErdEditor,
  subscribe: UiSubscribe,
  context: UiPartContext,
) => () => void;

/** 부품마다 true(기본, 내장 부품) · false(붙이지 않음) · 생성 함수(호스트 부품으로 교체) */
export type UiPartOption = boolean | UiPartFactory;

/**
 * 자리 위치·크기 값(SPEC-UI-002 design.md §3.2). 키마다 CSS 변수 하나에 1:1로 대응한다. 값은 CSS px 숫자이고 zIndex만 단위 없는 정수다.
 * 같은 변수를 호스트 스타일시트(루트·조상·미디어 쿼리)로 줘도 된다. 변수가 없으면 괄호 안의 지금 값이 쓰인다
 */
export interface UiLayout {
  /** 툴바 자리 위 거리 `--erd-ui-toolbar-top` (8) */
  readonly toolbarTop: number;
  /** 툴바 자리 왼쪽 거리 `--erd-ui-toolbar-left` (8) */
  readonly toolbarLeft: number;
  /** 툴바 자리 오른쪽 거리 `--erd-ui-toolbar-right` (324, 속성 패널 폭 + 여백) */
  readonly toolbarRight: number;
  /** 가져오기·내보내기 메뉴 자리 위 거리 `--erd-ui-menu-top` (48, 내장 메뉴는 열 때 버튼 아래로 옮긴다) */
  readonly menuTop: number;
  /** 메뉴 자리 왼쪽 거리 `--erd-ui-menu-left` (8) */
  readonly menuLeft: number;
  /** 속성 패널 자리 위 거리 `--erd-ui-inspector-top` (8) */
  readonly inspectorTop: number;
  /** 속성 패널 자리 오른쪽 거리 `--erd-ui-inspector-right` (8) */
  readonly inspectorRight: number;
  /** 속성 패널 자리 아래 거리 `--erd-ui-inspector-bottom` (256) */
  readonly inspectorBottom: number;
  /** 내장 속성 패널 폭 `--erd-ui-inspector-width` (300) */
  readonly inspectorWidth: number;
  /** 확대 버튼 자리 오른쪽 거리 `--erd-ui-zoom-right` (8) */
  readonly zoomRight: number;
  /** 확대 버튼 자리 아래 거리 `--erd-ui-zoom-bottom` (156, 미니맵 위) */
  readonly zoomBottom: number;
  /** 미니맵 자리 오른쪽 거리 `--erd-ui-minimap-right` (8) */
  readonly minimapRight: number;
  /** 미니맵 자리 아래 거리 `--erd-ui-minimap-bottom` (8) */
  readonly minimapBottom: number;
  /** 내장 미니맵 폭 `--erd-ui-minimap-width` (200) */
  readonly minimapWidth: number;
  /** 내장 미니맵 높이 `--erd-ui-minimap-height` (140) */
  readonly minimapHeight: number;
  /** 루트 안 자리와 겹침 층의 z-index `--erd-ui-z` (auto). 0 이상 정수 */
  readonly zIndex: number;
}

/**
 * mountUi·erdUi 옵션. 툴바를 끄면(false) 그 안의 가져오기·내보내기 메뉴도 붙지 않는다.
 * labels는 내장 부품 문구(화면 글자·aria-label) 중 바꿀 것만 준다. 주지 않은 키는 기본 한국어 문구다.
 *
 * 호스트 계약(SPEC-UI-002 design.md §5): 캔버스 호스트는 위치 지정 요소(`position`이 `static`이 아님)가 아니어야 한다.
 * 루트 안 툴바·메뉴 자리가 DOM에서 캔버스 호스트 앞이라 위치 지정 호스트가 그 자리를 덮는다. 꼭 위치 지정해야 하면 에디터 루트(또는 조상)에
 * `--erd-ui-z`를 양의 정수(예: 1)로 준다(`layout.zIndex`도 같다). 어기면 mount 때 console.warn을 한 번 낸다
 *
 * 숨김 속성(SPEC-UI-002 design.md §6.1): 아무 요소에 `data-erd-ui-hide="<부품 이름> …"`(공백 구분, UI_PART_NAMES)을 달면 그 요소 **안**의
 * 그 부품 자리가 그려지지 않는다(그 아래 모든 에디터와 그 아래에 둔 바깥 툴바 자리 포함, 밖의 자리는 그대로). 실행 중에 달고 떼면 다시 붙이지 않고
 * 바로 반영되고, 숨은 자리는 F6 구역 이동에서 건너뛴다. `minimap`이 들면 확대 버튼 자리를 미니맵 아래 거리(`--erd-ui-minimap-bottom`, 기본 8px)로
 * 내린다. `--erd-ui-zoom-bottom`을 주면 그 값이 이긴다. 모르는 이름은 효과가 없다
 */
export type UiOptions = { readonly [K in UiPartName]?: UiPartOption } & {
  readonly labels?: Partial<UiLabels>;
  /**
   * 툴바 실행 취소·다시 실행 단추의 켜짐을 정하는 기록. 없으면 엔진 기록을 본다. 실행 취소를 호스트가 대신하면(엔진 기록을 쓰지 않으면) 준다
   */
  readonly history?: UiHistory;
  /**
   * 메뉴·툴팁에 보일 단축키(키 지도와 같은 모양). 없는 동작은 엔진 키 지도의 키를 보인다. 호스트가 그 키를 대신 받아 엔진 키 지도에서 껐을 때만 준다.
   * 보이는 글자만 바뀌고 키 처리는 바뀌지 않는다
   */
  readonly shortcuts?: KeymapOverrides;
  /**
   * 자리 위치·크기(design.md §3.2·§3.3). 그 에디터 루트에 CSS 변수로 인라인으로 적고, 해제 때 mount 전 값으로 되돌린다.
   * 아는 키의 유한한 0 이상 숫자만 쓰고(zIndex는 정수) 나머지는 예외 없이 무시한다. 실행 중에 바꾸려면 같은 변수를 CSS로 준다
   */
  readonly layout?: Partial<UiLayout>;
  /**
   * 내장 UI 배치. `'docked'`(기본)는 도구 줄을 위, 속성 패널을 오른쪽, 주제 영역 탭과 확대 단추를 아래 가장자리에 붙인다. 캔버스 크기는 바뀌지
   * 않고 가려진 만큼은 화면 맞춤이 피한다. 오른쪽은 [속성 | 테이블 목록 | wingTabs] 날개이고 툴바 오른쪽 끝 단추로 여닫는다(폭이 1000px보다
   * 좁으면 닫힌 채 시작). 폭이 600px보다 좁으면 부품을 캔버스 위에 띄운다. 내장 툴바를 끄면 `'floating'`으로 본다. `'floating'`은 부품을 모두 캔버스 위에 띄운다.
   * 자리 변수(`layout`이나 같은 이름의 CSS 변수, zIndex 제외)를 하나라도 주면 `'floating'`으로 본다
   */
  readonly arrangement?: 'docked' | 'floating';
  /** 그리기 도구 막대의 처음 자리(기본 `'left'`). 붙박이 배치에서만 쓴다. 폭 600px·높이 480px보다 작으면 아래에 뜬다 */
  readonly toolPlacement?: UiToolPlacement;
  /** 사용자가 도구 막대의 자리를 바꿨다. 호스트가 저장했다가 다음에 `toolPlacement`로 준다 */
  readonly onToolPlacement?: (placement: UiToolPlacement) => void;
  /** 오른쪽 날개에 더할 탭(속성·테이블 목록 뒤). 붙박이 배치에서만 보인다. 여는 함수는 `showWingTab` */
  readonly wingTabs?: readonly UiWingTab[];
  /**
   * 툴바를 캔버스 밖에 둘 요소(design.md §4). 주면 툴바 자리(내장 툴바든 호스트 툴바 부품이든)를 이 요소의 맨 끝에 흐름 배치
   * (`position:relative`, z-index 2)로 넣고, 가져오기·내보내기 메뉴 자리는 그 툴바 자리 안에 둔다(메뉴가 버튼 아래에 열린다).
   * F6 구역 이동은 툴바가 루트 안일 때와 같은 순서다. 해제 때 넣은 자리만 지우고 이 요소와 다른 자식은 건드리지 않는다.
   * 요소가 아니거나 캔버스 호스트이거나 그 안이면 예외 없이 무시하고 툴바를 지금처럼 루트 안에 둔다.
   *
   * 호스트가 지킬 것: 이 요소는 `overflow`가 보이는(visible) 요소여야 "더 보기"·검색 결과·메뉴 팝업이 잘리지 않는다.
   * 탭 순서는 DOM 순서를 따르므로, 지금과 같은 "툴바 → 캔버스" 순서를 원하면 이 요소를 에디터 루트보다 DOM에서 앞에 둔다.
   * 에디터 루트에 `--erd-ui-z`를 2 이상으로 주면 툴바 팝업과 에디터 자리가 겹치는 곳에서 DOM 순서가 뒤인 쪽이 위에 그려진다
   */
  readonly toolbarContainer?: HTMLElement;
  /**
   * 선택이 없을 때의 내장 속성 패널(design.md §6.2). `'hide'`면 선택이 비어 있는 동안 패널을 숨기고(자리는 크기 0이고 포인터를 받지 않음),
   * 선택이 생긴 그 프레임에 내용과 함께 보인다. 패널이 숨을 때 그 안에 키보드 초점이 있으면 캔버스 호스트로 옮긴다(선택은 바꾸지 않음).
   * 숨은 동안에도 선택 알림(aria-live)은 계속하고, F6은 확대 버튼으로 들어간다. 기본값은 `'hide'`다(없거나 그 밖의 값도 `'hide'`).
   * `'show'`면 선택이 없어도 "선택 없음" 패널을 늘 보인다.
   * 내장 속성 패널에만 걸린다: 속성 패널을 끄거나 호스트 부품으로 바꾸면 효과가 없다
   */
  readonly inspectorWhenEmpty?: 'show' | 'hide';
  /**
   * 내장 툴바에서 뺄 묶음. 호스트가 같은 일을 다른 곳에서 할 때 쓴다(VS Code 확장은 `['history', 'edit']`).
   * 파일 단추는 `importExportMenu: false`로 뺀다
   */
  readonly toolbarHide?: readonly UiToolbarGroup[];
  /**
   * 공유 스타일 요소(`style[data-erd-js-ui]`, 문서마다 하나)에 달 CSP nonce(design.md §7.1). 페이지가 `style-src 'nonce-…'`만 허락하는
   * 엄격한 CSP(`'unsafe-inline'` 없음)이면 그 응답의 nonce를 그대로 준다: `erdUi({ styleNonce: nonce })`. 내장 UI는 style 내용 속성을 쓰지 않고
   * (위치·크기는 CSSOM으로 적음) 이 요소 하나로 스타일을 넣으므로 위반 없이 그려진다.
   * 요소가 없으면 nonce를 단 요소를 만들고, nonce 없이 먼저 만들어진 요소가 있으면 같은 글을 담은 nonce 요소로 같은 자리에서 바꾸며,
   * 이미 nonce가 있으면 그대로 둔다(먼저 있는 nonce 유지). 빈 문자열과 문자열이 아닌 값은 무시한다. 해제 뒤에도 요소는 남는다
   */
  readonly styleNonce?: string;
};

/** 그리기 도구 막대의 자리: 변에 붙이기(`'left'`) 또는 그 변 가까이 띄우기(`'left-float'`) */
export type UiToolPlacement =
  'left' | 'right' | 'top' | 'bottom' | 'left-float' | 'right-float' | 'top-float' | 'bottom-float';

/** 내장 툴바의 묶음: 실행 취소·다시 실행, 편집, 배치, 보기, 검색, 대상 DB */
export type UiToolbarGroup = 'history' | 'edit' | 'layout' | 'view' | 'search' | 'target';

/** 오른쪽 날개의 탭 하나. 내용은 호스트 요소이고 해제 때 문서에서 빼기만 한다(다시 만든 에디터에 그대로 넘길 수 있다) */
export interface UiWingTab {
  readonly id: string;
  readonly title: string;
  readonly content: HTMLElement | null;
  /** 탭이 보이게 된 뒤 불린다(다른 탭에서 옮겨 왔거나 닫힌 날개를 열었을 때) */
  readonly onShow?: () => void;
}

export interface UiHandle {
  /** 에디터 루트: 캔버스 호스트(createErd가 받은 요소)의 부모 요소 */
  readonly root: HTMLElement;
  /** 붙어 있는 부품의 자리 요소. 끈 부품이거나 해제 뒤면 null */
  slot(part: UiPartName): HTMLElement | null;
  /** 부품 해제 함수를 모두 부르고 구독을 끊고 자리를 지운다. 여러 번 불러도 된다 */
  destroy(): void;
}
