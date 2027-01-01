// 에디터 객체 → 캔버스 호스트·읽기 전용 기록 (SPEC-UI-001 D6, design.md §2).
// 내장 UI(@erd-js/core/ui)의 mountUi(editor)는 공개 API에 없는 두 값(호스트가 createErd에 넘긴 요소, readOnly 옵션)을 여기서 읽는다.
// 엔진 쪽은 이 기록만 남기고 UI 코드를 import하지 않는다(REQ-UI-002). 공개 메서드 목록(design.md §8.1)은 바뀌지 않는다.
// 모듈 최상위에는 WeakMap 하나만 있다(DOM 전역 접근 없음, REQ-ENG-024).
import type { LineStyle, Tool } from '../interaction/canvas-object.js';
import type { ConnectPreset } from '../interaction/connect.js';
import type { ConnectFan, FoldButton } from '../interaction/controller.js';
import type { KeyAction } from '../interaction/shortcuts.js';
import type { FontOptions } from './create-erd.js';
import type { ThemeName, ThemeOverrides } from '../render/theme.js';

/** createErd가 에디터마다 남기는 값 */
export interface EditorHost {
  /** createErd가 받은 컨테이너(캔버스 호스트). 부모 요소가 에디터 루트다(design.md §1) */
  readonly canvasHost: HTMLElement;
  /** createErd 옵션 readOnly. 엔진에는 읽기 전용 조회 함수가 없으므로 UI는 이 값으로 안다(D2) */
  readonly readOnly: boolean;
  /** createErd 옵션 themeTokens에서 그 테마의 재정의(없으면 undefined). 캔버스 글 편집 칸이 그리기와 같은 글 색을 쓰려고 읽는다 */
  readonly themeOverrides?: (name: ThemeName) => ThemeOverrides | undefined;
  /** createErd 옵션 fonts. PNG 내보내기가 화면과 같은 글꼴로 그리려고 읽는다 */
  readonly fonts?: FontOptions | undefined;
  /** 그룹 제목 크기의 배수를 정한다. PNG 내보내기가 그림 배율만큼 키운다(제목은 화면 크기가 고정이라 그대로 두면 그림에서 작아진다) */
  readonly setTitleScale?: (scale: number) => void;
}

const hosts = new WeakMap<object, EditorHost>();

export function registerEditorHost(editor: object, host: EditorHost): void {
  hosts.set(editor, host);
}

/** createErd로 만든 에디터가 아니면 undefined */
export function editorHost(editor: object): EditorHost | undefined {
  return hosts.get(editor);
}

const beforeAutoCommit = new WeakMap<object, () => void>();

// @MX:NOTE: [AUTO] 자동 확정 직전 내부 알림(SPEC-EDIT-001 design.md §5.4, U16). 공개하지 않는다(src/index.ts에서 내보내지 않음).
// 엔진은 손잡이 밖 모델 변경으로 열린 편집 묶음을 자동 확정하기 직전에 한 번 부르고, 내장 UI는 새 컬럼 편집기를 열 때 등록·닫을 때 지운다
/** 자동 확정 직전 알림을 등록한다. null이면 지운다 */
export function setBeforeAutoCommit(editor: object, fn: (() => void) | null): void {
  if (fn) beforeAutoCommit.set(editor, fn);
  else beforeAutoCommit.delete(editor);
}

const editingObject = new WeakMap<object, (objectId: string | null) => void>();

// @MX:NOTE: [AUTO] 글 편집 칸이 덮은 캔버스 물건(SPEC-CANVAS-001 §4.4). 공개 API 닫힌 목록(design.md §8.1)을 늘리지 않으려고 캔버스 호스트를 열쇠로 둔
// 내부 통로다. 엔진은 마운트 때 등록하고, 내장 UI의 글 편집 칸이 열고 닫을 때 부른다(그 물건 글을 캔버스에 그리지 않는다)
/** 캔버스 호스트에 글 편집 물건 통로를 등록한다 */
export function registerEditingObject(
  canvasHost: object,
  fn: (objectId: string | null) => void,
): void {
  editingObject.set(canvasHost, fn);
}

/** 글 편집 칸이 덮은 물건을 엔진에 알린다(null이면 지움). 등록이 없으면 아무것도 하지 않는다 */
export function setEditingObject(canvasHost: object | null, objectId: string | null): void {
  if (canvasHost) editingObject.get(canvasHost)?.(objectId);
}

/** 테이블에 올렸을 때 뜨는 그림에 필요한 것 전부: 연결 손잡이 상자들, 펼친 관계 종류 부채꼴, 접기·펴기 단추 */
export interface HandleView {
  readonly boxes: readonly HandleBox[];
  readonly fan: ConnectFan;
  readonly fold: FoldButton | null;
}

/** 연결 손잡이 상자 하나(캔버스 왼쪽 위 기준 CSS px) */
export interface HandleBox {
  readonly side: 1 | -1;
  readonly x: number;
  readonly y: number;
  readonly hot: boolean;
}

/** 편집 도구 막대가 엔진에 묻고 알리는 것(SPEC-CANVAS-001 §13.4) */
export interface CanvasToolChannel {
  /** 프레임마다 지금 보이는 연결 손잡이를 받을 함수(그리는 쪽이 등록). null이면 끊고 엔진이 네모로 그린다 */
  onConnectHandles(listener: ((view: HandleView) => void) | null): void;
  /** 부채꼴에서 관계 종류를 고르면 부를 함수(막대가 단추를 맞춘다). null이면 끊는다 */
  onConnectPreset(listener: ((preset: ConnectPreset) => void) | null): void;
  /** 도형 도구가 만들 모양(막대 도형 ▾에서 고른 것) */
  setShapeKind(kind: string): void;
  /** 선 도구가 만들 선의 값(막대 선 ▾에서 고른 종류, K30) */
  setLineStyle(style: LineStyle): void;
  /** 관계 잇기가 만들 관계의 종류(막대 관계 ▾에서 고른 것, K31) */
  setConnectPreset(preset: string): void;
  /** 켜져 있는 도구의 키를 다시 눌렀을 때 부를 함수(막대가 종류를 다음으로 바꾼다). null이면 끊는다 */
  onToolAgain(listener: ((tool: Tool) => void) | null): void;
  /** 캔버스 아래에 붙은 막대(탭 띠, 편집 도구 막대)가 덮는 높이(CSS px). 보기 카드까지 피한 맞춤 여백과 따로 둔다 */
  setBarBottom(px: number): void;
  /** 위아래 막대에 가리지 않는 캔버스의 세로 범위(CSS px) */
  visibleBand(): { readonly top: number; readonly bottom: number };
  /** macOS 계열인가(단축키 표기) */
  readonly mac: boolean;
  /** 그 동작에 걸린 키 문자열들(메뉴·툴팁의 단축키 표시). 호스트가 끄면 빈 목록 */
  actionKeys(action: KeyAction): readonly string[];
  /** 키 지도 동작 하나를 한다(그 키를 누른 것과 같다) */
  run(action: KeyAction): boolean;
  /** 그 테이블들만 고른다(화면은 옮기지 않음) */
  selectTables(ids: readonly string[]): void;
  /** 엔진에 되돌릴 것·다시 실행할 것이 있는가(툴바 단추 켜짐) */
  canUndo(): boolean;
  canRedo(): boolean;
}

const canvasTools = new WeakMap<object, CanvasToolChannel>();

// @MX:NOTE: [AUTO] 편집 도구 막대 통로(SPEC-CANVAS-001 §13.4). 공개 API 닫힌 목록을 늘리지 않으려고 캔버스 호스트를 열쇠로 둔 내부 통로다
/** 캔버스 호스트에 편집 도구 통로를 등록한다 */
export function registerCanvasTools(canvasHost: object, channel: CanvasToolChannel): void {
  canvasTools.set(canvasHost, channel);
}

/** 등록된 편집 도구 통로(없으면 undefined) */
export function canvasToolChannel(canvasHost: object | null): CanvasToolChannel | undefined {
  return canvasHost ? canvasTools.get(canvasHost) : undefined;
}

/** 등록된 자동 확정 직전 알림(없으면 undefined) */
export function autoCommitHook(editor: object): (() => void) | undefined {
  return beforeAutoCommit.get(editor);
}
