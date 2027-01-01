// 상호작용 연결 (SPEC-ENGINE-001 T-034~T-046, design.md §1 Interaction·§5·§6, REQ-ENG-012~016).
// 정규화한 포인터·휠·키·클립보드 입력 → 입력 상태 기계(state-machine.ts) → 효과를 선택·영역 선택·드래그·화면 이동에 반영한다.
// DOM을 모른다(이벤트 연결은 dom.ts). 모델은 SPEC-CORE-001 명령으로만 바꾼다(드래그·방향키 이동은 끝날 때 명령 하나, plan.md §D, B2).
// 터치 포인터는 상태 기계에 넣지 않고 터치 동작(touch.ts)으로만 처리한다: 이동·확대 말고는 아무것도 하지 않는다.
// M2b: 관계 만들기·컬럼 순서 드래그(구역 판정), 단축키, 2단계 키보드 초점, 클립보드, 거부 이유 기준점, 읽기 전용.
import { pasteClipboard, type ClipboardFragment, type ClipboardInput } from '../clipboard/index.js';
import type { PasteMemo } from '../clipboard/index.js';
import type { RelayoutTarget } from '../editor/types.js';
import type { ColumnPatch, Command, CommandResult, Store } from '../model/commands/types.js';
import type { Column, RelationshipRoute, Table, Viewport } from '../model/types.js';
import { foldCommand, isFoldedNow } from '../model/fold.js';
import { activeArea } from '../render/area-position.js';
import type { Rgb } from '../render/colors.js';
import { displayOrder, reorderTarget } from '../render/display-order.js';
import { hasRoutePins, withoutRoutePins } from '../model/route-pins.js';
import { crossPin, pinnedRoute, pinSide } from '../render/edges/pin.js';
import { isHidden } from '../render/render-data/field.js';
import { lodBand } from '../render/lod.js';
import { endDistance, laneBase } from '../render/notation.js';
import type { Segment } from '../render/render-data/edges.js';
import type { OverlayRect } from '../render/pipelines/overlay.js';
import { HEADER_HEIGHT, ROW_HEIGHT, type RenderData } from '../render/render-data/index.js';
import type { Rect } from '../render/render-data/tables.js';
import { hitTest, topTableAt, type HitResult } from '../render/spatial-index/hit-test.js';
import { viewRectOf, type SpatialIndex, type ViewRect } from '../render/spatial-index/index.js';
import { marqueeTables, type MarqueeMode } from '../render/spatial-index/marquee.js';
import { cellFieldAt } from '../render/table-size.js';
import { copyPayload } from './clipboard.js';
import type { ClipboardHooks } from '../editor/plugin-host.js';
import {
  CREATE_KIND,
  DEFAULT_SIZE,
  cleanLineStyle,
  dragRect,
  handleAt as objectHandleAt,
  DEFAULT_LINE_LENGTH,
  handleCursor,
  lineEndAt,
  lineEndHandles,
  lineOf,
  lineTargetObjectAt,
  newCanvasLine,
  newCanvasObject,
  objectAt,
  objectHandles,
  objectRect,
  resizedRect,
  visibleObjects,
  type HandleName,
  type LineHitContext,
  type LineStyle,
  type Tool,
} from './canvas-object.js';
import { addTableCommand, freeId } from '../model/new-names.js';
import { canvasLayerOf, isLineObject, lineEndRef, SHAPE_KINDS } from '../model/canvas-objects.js';
import type {
  CanvasBoxKind,
  CanvasLineEnd,
  CanvasLineObject,
  CanvasObject,
  CanvasObjectKind,
  ShapeKind,
} from '../model/types.js';
import type { TargetBox, TargetBoxOf } from '../render/canvas-geometry.js';
import { lineTargetBoxes } from '../render/line-targets.js';
import type { CanvasPreview, CanvasScene } from '../render/render-data/canvas-objects.js';
import {
  CONNECT_BAND_PX,
  CONNECT_HANDLE_PX,
  FAN_CHIP,
  FAN_DELAY_MS,
  FAN_RADIUS_PX,
  FAN_STEP_PX,
  fanOffsets,
  CONNECT_SNAP_PX,
  columnZone,
  CONNECT_PRESETS,
  DEFAULT_CONNECT_PRESET,
  connectCommand,
  connectCenterY,
  connectHandleRect,
  isConnectPreset,
  previewRoute,
  reconnectCommand,
  RECONNECT_HANDLE_PX,
  reconnectHandleRect,
  type ConnectDrop,
  type ConnectPlan,
  type ConnectPreset,
} from './connect.js';
import { shiftLineEnds, startDrag, type DragSession } from './drag.js';
import { elementRect } from './element-rect.js';
import { CELL_RING_TOP, CELL_RING_WIDTH, cellRingLeft } from './cell-ring.js';
import {
  arrowMove,
  cellFocus,
  cellRect,
  cellScope,
  enterMove,
  concealedFocus,
  escapeMove,
  objectFocus,
  resolveFocus,
  selectedOfFocus,
  tabMove,
  tabStops,
  tableFocus,
  type ArrowDirection,
  type CellField,
  type FocusValue,
} from './focus.js';
import { columnStyleTargets, toggleStyle, type StyleFlag } from './column-style.js';
import type { RejectionAnchor } from './rejection.js';
import { reorderCommand, reorderIndex } from './reorder.js';
import {
  MOVE_STEPS,
  compileKeymap,
  deleteCommands,
  matchAction,
  type KeyAction,
  type KeyInput,
  type KeymapOverrides,
} from './shortcuts.js';
import { GUIDE_SNAP_PX, computeSnap, stopOf, type GuideLine } from './guides.js';
import { dropTargetAt, groupAt, tablesToDrag } from './group-move.js';
import {
  applyClick,
  applyMarquee,
  applyPress,
  createSelection,
  elementOfTarget,
  type SelectedElement,
  type Selection,
} from './selection.js';
import {
  DRAG_THRESHOLD_PX,
  IDLE,
  transition,
  type InputEffect,
  type InputEvent,
  type InputState,
  type MachineOptions,
  type Point,
  type PointerTarget,
} from './state-machine.js';
import { createTouchTracker } from './touch.js';
import {
  isZoomWheel,
  panBy,
  screenToWorld,
  wheelPanDelta,
  wheelZoomFactor,
  zoomAt,
  type WheelInput,
} from './viewport.js';

export interface ControllerHost {
  readonly store: Store;
  readonly data: RenderData;
  readonly index: SpatialIndex;
  getViewport(): Viewport;
  /** 화면 상태를 바로 바꾸고 프레임을 깨운다(진행 중 애니메이션은 멈춘다) */
  setViewport(viewport: Viewport): void;
  /** 렌더링 데이터·선택 표시·오버레이가 바뀌었다(다음 프레임 하나) */
  invalidate(): void;
  /** 캔버스 CSS 크기 */
  size(): { readonly width: number; readonly height: number };
  /** 위아래 막대에 가리지 않는 세로 범위(CSS px). 없으면 캔버스 전체 */
  visibleBand?(): { readonly top: number; readonly bottom: number };
  /** 포인터·키보드로 시작한 명령이 거부됐다: 기준점 옆에 이유를 띄운다(design.md §6.5) */
  reject?(message: string, anchor: RejectionAnchor): void;
  /** 부채꼴에서 관계 종류를 골랐다(도구 막대가 맞춘다) */
  connectPresetPicked?(preset: ConnectPreset): void;
  /** 키보드 초점이 바뀌었다(focuschange 알림, design.md §6.3). 초점 요소가 지워지면 null */
  focusChanged?(focus: FocusValue | null): void;
  /** 선택이 바뀌었다(selectionchange 알림, M6b T-056): 선택한 요소 ID(선택한 순서). 바뀔 때마다 한 번 */
  selectionChanged?(ids: string[]): void;
  /** 마우스 아래 컬럼·관계가 바뀌었다(hover 알림, M6b T-056). 떠나면 null. 바뀔 때마다 한 번 */
  hoverChanged?(target: HoverTarget | null): void;
  /** 메뉴를 열 자리(contextmenu 알림, SPEC-REL-001 REQ-REL-016). 오른쪽 클릭·macOS Ctrl+클릭·Shift+F10·ContextMenu 키마다 한 번 */
  contextMenu?(request: ContextMenuRequest): void;
  /** 키보드 관계 만들기 목록 요청(connectrequest 알림, REQ-REL-017): 초점 테이블 ID. 읽기 전용이면 부르지 않는다 */
  connectRequest?(tableId: string): void;
  /** 칸 편집·컬럼 추가 요청(editrequest 알림, SPEC-UI-003 REQ-TED-004). 읽기 전용이면 부르지 않는다 */
  editRequest?(request: EditRequest): void;
  /** 보기 동작 단축키(확대·축소·전체 보기·선택 맞춤). 없으면 그 키를 처리하지 않는다 */
  viewAction?(action: ViewAction): void;
  /** 배치 단축키(SPEC-LAYOUT-001 REQ-LAY-032): 공개 API relayout(target)을 부른다 */
  arrange?(target: RelayoutTarget): void;
  /** 편집 도구가 바뀌었다(toolchange 알림, SPEC-CANVAS-001 K17). 바뀔 때마다 한 번 */
  toolChanged?(tool: Tool): void;
  /** 켜져 있는 도구의 키를 다시 눌렀다(막대가 종류를 다음으로 바꾼다) */
  toolAgain?(tool: Tool): void;
  /** 캔버스 커서를 바꾼다(손바닥 도구 grab·grabbing, 만들기 도구 crosshair, 손잡이 크기 커서). 빈 문자열 = 기본 */
  setCursor?(cursor: string): void;
  /** 캔버스 물건 장면(그리기와 같은 장면). 끌기·크기 바꾸기 미리보기와 글 편집 중 글 숨김에 쓴다. 없으면 미리보기 없음 */
  readonly canvas?: CanvasScene;
}

/** 호스트에 넘기는 보기 동작 */
export type ViewAction = Extract<KeyAction, 'zoomIn' | 'zoomOut' | 'fitAll' | 'fitSelection'>;

/** 메뉴 요청(SPEC-REL-001 design.md §11): 대상 요소 ID(없으면 null), 화면 점(캔버스 왼쪽 위 기준 CSS px), 입력 출처 */
export interface ContextMenuRequest {
  readonly id: string | null;
  readonly x: number;
  readonly y: number;
  readonly source: 'pointer' | 'keyboard';
}

/**
 * 편집 요청(SPEC-UI-003 design.md §3.1, editrequest 알림). 칸: 어느 칸을 열지와 친 글자(없으면 null), 입력 출처.
 * 컬럼 추가: 테이블과 addColumn 명령의 위치(모델 순서).
 * 꾸밈 팝업(SPEC-STYLE-001 design.md §6.7): 키 지도 동작 openColumnStyle이 낸다. columnId는 꾸밈 대상의 기준 컬럼
 */
export type EditRequest =
  | {
      readonly type: 'cell';
      readonly tableId: string;
      readonly columnId: string;
      readonly field: 'name' | 'physical' | 'type' | 'default' | 'comment';
      readonly seed: string | null;
      readonly source: 'keyboard' | 'pointer';
    }
  | { readonly type: 'addColumn'; readonly tableId: string; readonly index: number }
  | {
      readonly type: 'columnStyle';
      readonly tableId: string;
      readonly columnId: string;
      readonly source: 'keyboard';
    }
  /** 캔버스 물건(메모·도형·글자)의 글 편집 칸 요청(SPEC-CANVAS-001 design.md §4.4): 두 번 누름·Enter·만든 직후 */
  | {
      readonly type: 'canvasText';
      readonly objectId: string;
      readonly source: 'keyboard' | 'pointer';
    };

/** 마우스 올림 대상(design.md §8.1 getHoverInfo가 정보를 주는 요소). 컬럼은 소속 테이블 ID를 함께 준다 */
export type HoverTarget =
  | { readonly kind: 'column'; readonly id: string; readonly tableId: string }
  | { readonly kind: 'relationship'; readonly id: string };

const sameHover = (a: HoverTarget | null, b: HoverTarget | null): boolean =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.kind === b.kind &&
    a.id === b.id &&
    (a.kind !== 'column' || b.kind !== 'column' || a.tableId === b.tableId));

export interface ControllerOptions extends Partial<MachineOptions> {
  /** 영역 선택 방식(spatial-index/marquee.ts) */
  readonly marqueeMode: MarqueeMode;
  /** 정렬 보조선과 붙이기. 기본 true */
  readonly snap?: boolean;
  /** 읽기 전용: 보기·선택·초점 이동·복사만, 사용자 입력의 모델 변경 명령 0 (REQ-ENG-016). 기본 false */
  readonly readOnly?: boolean;
  /** macOS인가(Mod = Cmd). 기본 false(Mod = Ctrl) */
  readonly mac?: boolean;
  /** 단축키 덮어쓰기(shortcuts.ts DEFAULT_KEYMAP 위에 동작마다). 잘못된 값이면 만들 때 TypeError */
  readonly keymap?: KeymapOverrides;
  /** 플러그인 복사·붙여넣기 훅(SPEC-PLUGIN-001 design.md §5.3, 곁길 editor/plugin-host.ts). 부를 때마다 지금 훅을 읽는다 */
  readonly clipboardHooks?: () => ClipboardHooks | null;
}

/** 정규화한 포인터 입력. x·y는 캔버스 왼쪽 위 기준 CSS px */
export interface PointerInput {
  readonly id: number;
  readonly type: 'mouse' | 'pen' | 'touch';
  readonly x: number;
  readonly y: number;
  readonly button: number;
  readonly shift: boolean;
  /** Ctrl·Meta 누름(macOS Ctrl+주 버튼은 드래그를 시작하지 않는다, SPEC-REL-001 REQ-REL-016) */
  readonly ctrl?: boolean;
  readonly meta?: boolean;
  /**
   * 지금 눌린 버튼 비트(PointerEvent.buttons). 움직임에서 0이면 놓음을 받지 못한 것이다: 진행 중 누름·끌기를 마지막 점에서 끝낸다.
   * 없으면(합성 입력) 보지 않는다
   */
  readonly buttons?: number;
}

export interface ScreenWheel extends WheelInput {
  readonly x: number;
  readonly y: number;
}

export type { OverlayRect } from '../render/pipelines/overlay.js';

/** 그릴 연결 손잡이 하나: 호버 행의 한쪽 옆면(1 오른쪽, -1 왼쪽). rect는 판정 사각형(월드, 화면 24×24) */
export interface ConnectHandle {
  readonly tableId: string;
  readonly side: 1 | -1;
  readonly rect: Rect;
  /** 포인터가 올라가 있는가 */
  readonly hot: boolean;
}

/**
 * 그릴 재연결 손잡이 하나: 선택된 관계 하나의 한쪽 끝(SPEC-REL-001 REQ-REL-015), 또는 세로 선분 가운데의 통로 손잡이(end lane, REQ-REL-020).
 * rect는 판정 사각형(월드, 화면 24×24)
 */
export interface ReconnectHandle {
  readonly relationshipId: string;
  readonly end: 'parent' | 'child' | 'lane';
  /** 통로 손잡이의 구간(state-machine.ts PointerTarget와 같은 뜻) */
  readonly segment?: number;
  readonly rect: Rect;
}
/** 재연결 손잡이(양 끝)만 */
export type EndHandle = ReconnectHandle & { readonly end: 'parent' | 'child' };

/** 포인터를 올린 테이블의 접기·펴기 단추(화면 px): 가운데와 한 변 */
export interface FoldButton {
  readonly x: number;
  readonly y: number;
  readonly size: number;
  readonly collapsed: boolean;
  readonly hot: boolean;
}

/** 관계 종류 부채꼴(2026-12-23 사용자 결정) */
export interface ConnectFan {
  readonly preset: ConnectPreset;
  readonly side: 1 | -1;
  readonly chips: readonly {
    readonly preset: ConnectPreset;
    readonly x: number;
    readonly y: number;
    readonly hot: boolean;
  }[];
}

/** 연결 드래그의 지금 놓을 곳(columnId는 스냅한 행, 없으면 테이블)과 사전 검사 거부 이유 */
export interface ConnectDropInfo {
  readonly tableId: string;
  readonly columnId: string | null;
  readonly rejection: string | null;
}

export interface InteractionController {
  readonly selection: Selection;
  readonly state: InputState;
  /** 지금 표시 중인 보조선(드래그 중) */
  readonly guides: readonly GuideLine[];
  /** 지금 표시 중인 영역 선택 사각형(월드). 없으면 null */
  readonly marqueeRect: ViewRect | null;
  pointerDown(input: PointerInput): void;
  pointerMove(input: PointerInput): void;
  pointerUp(input: PointerInput): void;
  pointerCancel(input: PointerInput): void;
  /**
   * 포인터 흐름을 잃었다(포인터 캡처 잃음·창 초점 잃음·UI 위 누름): 진행 중 누름·끌기·만들기를 마지막으로 본 점에서 놓은 것으로
   * 끝낸다(보통 놓음과 같은 실행 취소 한 단계, 문턱 아래면 누름 그대로). 진행 중인 것이 없으면 아무것도 하지 않는다
   */
  pointerLost(): void;
  /** 진행 중인 마우스·펜 누름(끌기·영역 선택·만들기 포함)이 있는가 */
  readonly pointerBusy: boolean;
  wheel(input: ScreenWheel): void;
  /** 포인터가 캔버스를 떠났다(거부 이유 기준점이 포인터에서 선택·가운데로 바뀐다) */
  pointerLeave(): void;
  /**
   * 캔버스의 contextmenu(오른쪽 클릭·macOS Ctrl+클릭, 화면 점): 점 아래 요소가 선택에 없으면 그 요소만 고르고 메뉴 요청을 낸다.
   * 빈 곳이면 선택을 그대로 두고 대상 없음으로 낸다. 드래그 중이면 아무것도 하지 않는다
   */
  contextMenu(point: Point): void;
  /** 키를 눌렀다. 처리했으면 true(호출하는 쪽이 기본 동작을 막는다). 문자열은 수식 키 없는 키 */
  keyDown(key: string | KeyInput): boolean;
  keyUp(key: string): void;
  /** 컨테이너가 DOM 초점을 얻었다: 키보드 방식이면 포커스 표시를 다시 보인다(SPEC-VIEW-001 design.md §7.1) */
  focusIn(): void;
  /**
   * 컨테이너가 DOM 초점을 잃었다: 스페이스 누름을 풀고 방향키 이동을 확정하고 포커스 표시를 숨긴다.
   * 엔진 초점 값과 키보드 방식 상태는 지우지 않는다
   */
  focusOut(): void;
  /** 진행 중 동작 취소(드래그는 제자리로) */
  cancel(): void;
  /** 모델에서 지워진 요소를 선택·초점에서 뺀다(저장소 변경 뒤) */
  pruneSelection(): void;
  /** 칸 초점을 지금 보기·배율에 맞춘다: 칸이 사라지면 이름 칸, 칸을 그리지 않는 단계면 줄 수준(SPEC-UI-003 design.md §2.2) */
  refreshFocus(): void;
  /** 이 프레임에 그릴 오버레이(월드). zoom은 선 굵기를 화면 1px로 맞추는 데 쓴다 */
  overlay(zoom: number): OverlayRect[];
  /** 키보드 초점 값. 없으면 null */
  readonly focus: FocusValue | null;
  /** 키보드 초점만 바꾼다(선택 불변, 알림 한 번, 화면 밖이면 화면 안으로). 맞지 않는 대상이면 false */
  setFocus(target: string | FocusValue): boolean;
  /**
   * 공개 API focusElement의 초점 옮기기: 초점을 그 요소로 바꾸고 키보드 방식을 켠다(선택·화면 그대로, 같은 값이면 알리지 않음).
   * 맞지 않는 대상이면 false
   */
  keyboardFocus(target: string): boolean;
  /** 선택을 elements로 바꾼다(공개 API focusElement). 선택 표시·알림은 사용자 선택과 같다 */
  select(elements: readonly SelectedElement[]): void;
  /** 선택의 클립보드 조각(읽기 전용에서도 동작). 복사할 테이블이 없으면 null */
  copy(): ClipboardFragment | null;
  /** 사용자 붙여넣기: 포인터 위치(캔버스 안) 또는 화면 가운데에. 실패하면 거부 이유를 띄운다. 읽기 전용이면 아무것도 하지 않는다 */
  paste(input: ClipboardInput): void;
  /** 지금 그릴 연결 손잡이(호버 행 양 옆면, SPEC-REL-001 REQ-REL-011). 가까이 단계·쉬는 상태·읽기 전용 아님일 때만 */
  connectHandles(): ConnectHandle[];
  /** 테이블을 끌거나 방향키로 옮기는 중인가(관계선 우회를 멈춘다) */
  movingTables(): boolean;
  /** 손잡이에 머문 시간을 잰다(프레임마다). 다음 프레임이 더 필요하면 true */
  fanTick(now: number): boolean;
  /** 지금 고른 관계 종류와 펼친 부채꼴의 아이콘 중심(화면 px). 접혀 있으면 chips가 비었다 */
  connectFan(): ConnectFan;
  /** 지금 그릴 테이블 접기·펴기 단추. 없으면 null */
  foldButton(): FoldButton | null;
  /** 내장 UI가 연결 손잡이를 그리기 시작·끝냈다 */
  setHandlesPainted(on: boolean): void;
  /**
   * 지금 그릴 재연결 손잡이(선택된 관계 하나의 양 끝, SPEC-REL-001 REQ-REL-015). 관계 하나만 선택, 가까이 단계, 쉬는 상태,
   * 읽기 전용 아님, 두 끝 테이블이 보일 때만
   */
  reconnectHandles(): EndHandle[];
  /** 지금 그릴 통로 손잡이(선택된 관계 하나의 세로 선분 가운데, 재연결 손잡이와 같은 조건, 세로 선분이 없으면 없음) */
  laneHandles(): ReconnectHandle[];
  /** 캔버스 두 번 누름(화면 점): 통로 손잡이 위면 그 관계의 경로 고정값을 지운다(SPEC-REL-001 REQ-REL-020) */
  doubleClick(point: Point): void;
  /** 연결 드래그의 지금 놓을 곳. 연결 드래그 중이 아니거나 놓을 테이블이 없으면 null */
  readonly connectDrop: ConnectDropInfo | null;
  /**
   * 연결 미리보기(월드 선분, SPEC-REL-001 REQ-REL-012)와 이 엔진이 미리보기 경로를 계산한 누적 횟수(계측).
   * 문턱을 넘은 연결 드래그 중이 아니면 null
   */
  readonly connectPreview: {
    readonly segments: readonly Segment[];
    readonly routeCount: number;
  } | null;
  /**
   * 자동 패닝 한 단계(프레임마다 부른다, now는 ms): 연결 드래그 중 포인터가 캔버스 가장자리 띠 안이면 그 방향으로 보기를 옮기고 true.
   * 컬럼 순서 끌기 중에는 위·아래 띠에서만 세로로 옮기고, 끄는 테이블의 그쪽 끝이 캔버스 안이면 멈춘다(SPEC-UI-003 개정 E12).
   * true면 다음 프레임도 부르게 한다
   */
  autoPan(now: number): boolean;
  /**
   * 호스트 요소의 누름에서 컬럼 순서 끌기를 시작한다(공개 함수 startColumnReorder, SPEC-UI-003 개정 E11). 캔버스 안 순서 구역 누름과
   * 같은 reordering 상태로 들어가고 끌기 문턱은 없다(선택·초점 그대로). 읽기 전용, 진행 중인 끌기, 모르는 컬럼이면 false.
   * grab은 시작 조건을 모두 통과한 뒤 한 번 부르며(포인터 캡처·컨테이너 초점), false를 돌려주면 시작하지 않는다
   */
  startReorder(columnId: string, at: Point, grab: () => boolean): boolean;
  /** 지금 편집 도구(SPEC-CANVAS-001 K17). 기본 'select' */
  readonly tool: Tool;
  /** 편집 도구를 바꾼다. 읽기 전용이면 false(바뀌었으면 toolChanged 한 번) */
  setTool(tool: Tool): boolean;
  /** 도형 도구가 만들 모양(모르는 이름은 무시) */
  setShapeKind(kind: string): void;
  /** 선 도구가 만들 선의 값(K30 선 종류: 모양·화살촉·점선, 모르는 값은 뺀다) */
  setLineStyle(style: LineStyle): void;
  /** 관계 잇기(도구·연결 드래그)가 만들 관계의 종류(K31, 모르는 이름은 무시) */
  setConnectPreset(preset: string): void;
  /** 키 지도 동작 하나를 한다(툴바 편집 메뉴의 모두 선택·선택 삭제) */
  runAction(action: KeyAction): boolean;
  /** 글 편집 칸이 덮은 물건(그 물건 글을 캔버스에 그리지 않는다). null이면 지운다 */
  setEditingObject(objectId: string | null): void;
}

/** 연결·재연결 드래그 세션(SPEC-REL-001 design.md §9.1·§9.4): 고정된 끝, 끄는 끝, 원본 테이블을 벗어났는가, 지금 놓을 곳과 그 뜻 */
interface ConnectSession {
  /** 새 관계 만들기(create), 재연결하는 끝(parent·child, SPEC-REL-001 REQ-REL-015), 통로 끌기(lane, REQ-REL-020) */
  readonly mode: 'create' | 'parent' | 'child' | 'lane';
  /** 재연결하는 관계. 만들기면 null */
  readonly relationshipId: string | null;
  /** 고정된 끝의 테이블(만들기: 원본 = 부모, 재연결: 끌지 않는 끝)과 미리보기 시작점의 월드 세로 위치·옆면 */
  readonly tableId: string;
  readonly anchorY: number;
  readonly side: 1 | -1;
  /** 고정된 끝의 월드 가로 위치. 만들기면 null(옆면에서 나간다) */
  readonly anchorX: number | null;
  /** 끄는 끝의 지금 테이블(재연결). 여기에 놓으면 명령이 없고 표시도 없다. 만들기면 null */
  readonly movingTableId: string | null;
  /** 통로 끌기의 구간(0이면 세로 선분이 하나인 경로) */
  readonly segment: number;
  left: boolean;
  drop: ConnectDrop | null;
  plan: ConnectPlan;
  /** 미리보기 경로를 계산한 스냅 대상(행 키). 스냅 대상이 없으면 null(움직일 때마다 다시 계산) */
  previewKey: string | null;
  /** 미리보기 선분(월드). 문턱을 넘기 전에는 null */
  segments: Segment[] | null;
  /** 끝을 지금 테이블의 테두리를 따라 옮기는 중(네 변에 나눠 붙이기). 미리보기는 그 뜻과 함께 정해졌다 */
  sliding?: boolean;
  /** 놓기 표시를 정한 대상(테이블과 벗어났음). 바뀔 때만 다시 정한다 */
  marksKey: string | null;
  /** 거부 이유를 띄운 놓을 곳. 놓을 곳이 바뀔 때만 다시 띄운다 */
  reasonKey: string | null;
}

const rgba = (rgb: Rgb, a: number): [number, number, number, number] => [rgb[0], rgb[1], rgb[2], a];
/** 모르는 필드만 남긴 경로. 세로 선분이 하나인 경로로 고칠 때 맞지 않게 된 옛 고정값(꺾임 넷)을 버린다 */
const withoutPins = ({ extra, sides }: RelationshipRoute): RelationshipRoute => ({
  ...(extra && { extra }),
  ...(sides && { sides }),
});
/** 오버레이 색(지금 테마, T-052): 영역 선택 채움 18%, 선택 선 */
const marqueeFill = (data: RenderData) => rgba(data.theme.selectionGlow, 0.18);
const selectionLine = (data: RenderData) => rgba(data.theme.selectionLine, 1);
/** 키보드 포커스 고리 색(SPEC-VIEW-001: 칸 고리·행 고리·관계 빈 네모) */
const focusLine = (data: RenderData) => rgba(data.theme.focus, 1);
/** 끝을 끌 때 붙는 자리를 옮기는 띠: 테이블 바깥으로 이만큼(화면 px) */
const SLIDE_BAND_PX = 44;
/** 관계 포커스 빈 네모 한 변(화면 px, SPEC-VIEW-001 design.md §7.2) */
const FOCUS_SQUARE_PX = 12;
/** 순서 변경 표시선 굵기(화면 px). 선택 테두리(2px 주황)와 헷갈리지 않게 더 굵고 focus 색이다 */
const REORDER_LINE_PX = 4;
/** 줄기 순환: 직전 누름과 이 거리(CSS px) 안이면 같은 점으로 본다(SPEC-REL-001 design.md §10.2) */
const TRUNK_CYCLE_PX = 4;
/** 자동 패닝 띠 폭(캔버스 가장자리에서 CSS px, SPEC-REL-001 design.md §9.3) */
const AUTO_PAN_BAND_PX = 24;
/** 자동 패닝 속도(CSS px/ms)와 한 단계 시간 상한(ms, 프레임이 늦어도 크게 튀지 않게) */
const AUTO_PAN_PX_PER_MS = 0.6;
const AUTO_PAN_MAX_STEP_MS = 50;
/** 연결 손잡이 표시 크기(화면 px, SPEC-REL-001 design.md §9.2 지름 8) */
const HANDLE_DOT_PX = 8;
/** 초점 요소를 화면 안으로 옮길 때 남기는 여백(화면 px) */
const SCROLL_MARGIN_PX = 16;

const rectOf = (a: { x: number; y: number }, b: { x: number; y: number }): ViewRect => ({
  minX: Math.min(a.x, b.x),
  minY: Math.min(a.y, b.y),
  maxX: Math.max(a.x, b.x),
  maxY: Math.max(a.y, b.y),
});

const keyInput = (key: string | KeyInput): KeyInput => (typeof key === 'string' ? { key } : key);
/** 누르고 있는 이동 키 이름(글자 키는 Shift와 상관없게 소문자) */
const heldKey = (key: string): string => (key.length === 1 ? key.toLowerCase() : key);

const sameFocus = (a: FocusValue | null, b: FocusValue | null): boolean =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.kind === b.kind &&
    a.id === b.id &&
    a.level === b.level &&
    a.tableId === b.tableId &&
    a.field === b.field);

/** 방향키 동작 → 테이블 안 이동 방향(Shift+방향키는 테이블 안에서 처리하지 않는다) */
const ARROWS: { readonly [A in KeyAction]?: ArrowDirection } = {
  moveUp: 'up',
  moveDown: 'down',
  moveLeft: 'left',
  moveRight: 'right',
};

/** 도구 키 동작 → 편집 도구(SPEC-CANVAS-001 §4.7) */
const TOOL_OF: { readonly [A in KeyAction]?: Tool } = {
  toolSelect: 'select',
  toolHand: 'hand',
  toolTable: 'table',
  toolRelationship: 'relationship',
  toolNote: 'note',
  toolShape: 'shape',
  toolText: 'text',
  toolLine: 'line',
};

/** 사각형을 화면 안에 담는 축 하나의 새 원점(이미 담겨 있으면 그대로) */
function scrollAxis(lo: number, size: number, view: number, span: number, margin: number): number {
  if (lo >= view && lo + size <= view + span) return view;
  if (size + 2 * margin >= span || lo < view) return lo - margin;
  return lo + size - span + margin;
}

/** 테이블 접기·펴기 단추의 한 변과, 이보다 작아지면 두지 않는 크기(화면 px). 커서 이름은 올라간 표시(hotHandle)로도 쓴다 */
const FOLD_PX = 20;
const FOLD_MIN_PX = 12;
const FOLD_CURSOR = 'pointer';

// @MX:ANCHOR: [AUTO] 상호작용 연결 — createErd(DOM 입력·공개 API getSelection·fitSelection·getFocus·setFocus), 시험, 단축키·초점·연결·순서 변경·클립보드가 이 객체를 거친다
// @MX:REASON: 선택 표시·드래그 확정 명령·공간 인덱스 붙잡기(hold)·읽기 전용 차단·거부 이유 기준점이 여기서 한 번에 맞물린다. 드래그 경로는 render/move.ts만 써야 REQ-ENG-007 부분 갱신이 지켜진다
// @MX:WARN: [AUTO] 사용자 입력의 모델 변경은 모두 run()·deleteSelection()·드래그 세션 commit·붙여넣기를 지난다. 새 변경 경로를 더하면 readOnly 검사를 함께 둬야 한다
// @MX:REASON: REQ-ENG-016 읽기 전용은 "사용자 입력의 모델 변경 명령 0"이다. 검사가 빠진 경로 하나가 AC-ENG-016을 깬다
export function createInteraction(
  host: ControllerHost,
  options: ControllerOptions,
): InteractionController {
  const { store, data, index } = host;
  const machine: MachineOptions = { emptyAreaDrag: options.emptyAreaDrag ?? 'marquee' };
  const snapEnabled = options.snap ?? true;
  const readOnly = options.readOnly ?? false;
  const mac = options.mac ?? false;
  const keymap = compileKeymap(options.keymap, mac);
  const selection = createSelection();
  const touch = createTouchTracker();
  let state: InputState = IDLE;
  let space = false;
  /** 스페이스를 누른 뒤 포인터 누름이 없었다: 떼면 칸 켜고 끄기(SPEC-UI-003 design.md §2.4) */
  let spaceTap = false;
  /** 추가 자리에 들어오기 전의 칸(줄 수준이었으면 null). ↑로 돌아갈 때 쓴다 */
  let addRowFrom: CellField | null = null;
  /** 문턱을 넘지 않은 지금 왼쪽 누름의 점과 수식 키 없는 누름인가(문턱 전 놓음 = 칸 누름, SPEC-UI-003 design.md §5) */
  let pressed: (Point & { plain: boolean }) | null = null;
  let addedOnPress = false;
  /** 끌기 세션. fromTable = 테이블(컬럼)에서 시작한 끌기, drop = 지금 놓으면 들어갈 그룹(SPEC-EDIT-001 REQ-EDIT-006) */
  let drag: {
    session: DragSession;
    start: { x: number; y: number };
    moving: Set<number>;
    fromTable: boolean;
    drop: string | null;
  } | null = null;
  let guides: readonly GuideLine[] = [];
  let marquee: ViewRect | null = null;
  /** 터치 포인터 ID(상태 기계에 넣지 않는다) */
  const touches = new Set<number>();
  /** 키보드 초점(엔진 상태). 표시는 keyboardMode ∧ domFocus일 때만(SPEC-VIEW-001 design.md §7.1) */
  let focus: FocusValue | null = null;
  // @MX:NOTE: [AUTO] 키보드 방식 상태(SPEC-VIEW-001 design.md §7.1): 키 지도의 키·setFocus·focusElement가 켜고 캔버스 포인터 누름만 끈다.
  // 테이블 바깥 고리·컬럼 행 고리·관계 빈 네모는 "키보드 방식 ∧ 캔버스 DOM 초점"일 때만 그린다. 예외는 칸 고리(cell 수준) —
  // 포인터로 누른 칸도 편집 자리라 늘 보인다(색만 focus). DOM 초점을 잃으면 표시만 숨기고 상태는 남긴다
  let keyboardMode = false;
  /** 캔버스 호스트가 DOM 초점을 가졌다(focusIn·focusOut) */
  let domFocus = false;
  /** 캔버스 안의 마지막 포인터 위치(화면). 밖이면 null */
  let pointer: Point | null = null;
  /** 직전 붙여넣기 기록(같은 조각을 같은 곳에 다시 붙이면 비켜 놓는다) */
  let pasteMemo: PasteMemo | null = null;
  /** 방향키 이동: 누르는 동안 한 실행 취소 단위 */
  let keyMove: { session: DragSession; dx: number; dy: number; held: Set<string> } | null = null;

  const world = (p: Point): { x: number; y: number } => screenToWorld(host.getViewport(), p.x, p.y);
  /** 칸 수준 계산이 읽는 범위. 칸은 가까운 단계에서만 있다 */
  const scope = cellScope(data, readOnly, () => lodBand(host.getViewport().zoom) === 'near');

  const toScreen = (r: Rect): Rect => {
    const v = host.getViewport();
    return { x: (r.x - v.x) * v.zoom, y: (r.y - v.y) * v.zoom, w: r.w * v.zoom, h: r.h * v.zoom };
  };

  /** 마지막으로 그리기에 반영한 선택 판 */
  let syncedSelection = -1;
  /** 마지막으로 알린 선택 판(처음 판은 알리지 않는다) */
  let notifiedSelection = selection.version;
  /** 지금 마우스 아래 컬럼·관계(hover 알림) */
  let hover: HoverTarget | null = null;
  /** 관계 강조(선택·호버 비트와 양 끝 행, SPEC-REL-001 REQ-REL-014)를 지금 선택·호버에 맞춘다. 바뀌었으면 true */
  const syncEmphasis = (): boolean => {
    const rels: string[] = [];
    for (const e of selection.items()) if (e.kind === 'relationship') rels.push(e.id);
    return data.setEmphasis(rels, hover?.kind === 'relationship' ? hover.id : null);
  };
  const setHover = (next: HoverTarget | null): void => {
    if (sameHover(hover, next)) return;
    hover = next;
    host.hoverChanged?.(next);
    if (syncEmphasis()) host.invalidate();
  };
  /** 고른 줄·칸 위치 줄·자리표시를 지금 선택과 초점에 맞춘다(SPEC-UI-003 design.md §4). 바뀌었으면 true */
  const syncRowMarks = (): boolean => {
    const rows = new Set<string>();
    const marked = new Set<string>();
    for (const e of selection.items()) {
      if (e.kind !== 'column') continue;
      rows.add(`${e.tableId}#${e.id}`);
      marked.add(e.tableId);
    }
    if (focus && focus.level !== 'table' && focus.tableId !== null) marked.add(focus.tableId);
    const key = focus?.level === 'cell' ? `${focus.tableId as string}#${focus.id}` : null;
    return data.setRowMarks(
      rows,
      key !== null && rows.has(key) ? key : null,
      readOnly ? new Set() : marked,
      lodBand(host.getViewport().zoom) === 'near',
    );
  };
  const syncSelection = (): void => {
    const tables = new Set<string>();
    const groups: string[] = [];
    for (const e of selection.items()) {
      if (e.kind === 'table') tables.add(e.id);
      // 고른 컬럼의 테이블도 선택 테두리를 그린다. 공개 선택(getSelection)은 컬럼 그대로다(SPEC-UI-003 design.md §4.2)
      else if (e.kind === 'column') tables.add(e.tableId);
      else if (e.kind === 'group') groups.push(e.id);
    }
    const emphasis = syncEmphasis();
    const marks = syncRowMarks();
    const boxes = data.setSelected(tables, groups) || emphasis || marks;
    // 계보 조명(M6a T-053)은 컬럼 선택에도 달라지므로, 상자 선택 비트가 그대로여도 선택이 바뀌었으면 다음 프레임을 건다
    const changed = selection.version !== syncedSelection;
    syncedSelection = selection.version;
    // 고른 선은 장면이 강조 색·굵게 그린다(M6, 선은 테두리 고리 대신)
    const all = store.getSchema().canvasObjects;
    if (host.canvas && all && all.length > 0) {
      const lines = new Set<string>();
      for (const e of selection.items()) {
        if (e.kind === 'canvasObject' && all.find((o) => o.id === e.id)?.kind === 'line')
          lines.add(e.id);
      }
      host.canvas.setSelectedLines(lines);
      host.invalidate();
    }
    if (boxes || changed) host.invalidate();
    if (selection.version !== notifiedSelection) {
      notifiedSelection = selection.version;
      host.selectionChanged?.(selection.ids());
    }
  };

  /** 포커스 표시를 보이는가(키보드 방식 ∧ DOM 초점) */
  const focusShown = (): boolean => keyboardMode && domFocus;
  /** 테이블 상자 포커스 비트를 지금 초점·표시에 맞춘다(테이블 수준 초점만 상자 고리) */
  const syncFocusMark = (): void => {
    // 그룹 초점 F(g)도 상자 고리(그룹 상자 셰이더, SPEC-EDIT-001 REQ-EDIT-010)
    const on = focusShown() && (focus?.kind === 'table' || focus?.kind === 'group');
    if (data.setFocused(on ? focus : null)) host.invalidate();
    syncRaise();
  };

  /**
   * 그릴 때만 맨 위로 올릴 물건(2026-12-09 사용자 요청): 초점 물건, 없으면 크기를 바꾸거나 글을 고치는 물건.
   * 모델 차례·층은 그대로다. 누르기 판정(objectAt)도 같은 물건을 맨 위로 본다
   */
  const raisedObject = (): string | null =>
    (focus?.kind === 'canvasObject' ? focus.id : null) ?? resizing?.id ?? editingObject;
  const syncRaise = (): void => {
    const scene = host.canvas;
    if (!scene) return;
    const next = raisedObject();
    if (scene.raised === next) return;
    scene.setRaised(next);
    host.invalidate();
  };

  /** 쉬는 상태의 포인터 아래 컬럼·관계(드래그·영역 선택·이동 중이면 없음) */
  const hoverAt = (p: Point): HoverTarget | null => {
    if (state.mode !== 'idle') return null;
    const v = host.getViewport();
    const w = screenToWorld(v, p.x, p.y);
    const hit = elementAt(w, v.zoom);
    if (hit?.kind === 'column') return { kind: 'column', id: hit.columnId, tableId: hit.tableId };
    if (hit?.kind === 'relationship') return { kind: 'relationship', id: hit.relationshipId };
    return null;
  };

  /** 거부 이유 기준점(design.md §6.5): 캔버스 안 포인터 → 선택 순서가 가장 이른 요소 → 캔버스 가운데 */
  const anchor = (): RejectionAnchor => {
    if (pointer) return { kind: 'pointer', x: pointer.x, y: pointer.y };
    const first = selection.items()[0];
    const r = first ? elementRect(data, first) : null;
    return r ? { kind: 'element', rect: toScreen(r) } : { kind: 'center' };
  };
  const reject = (message: string): void => host.reject?.(message, anchor());
  /**
   * 올리기(M9 design.md §6.1, §3.7): 요소들이 놓인 테이블(컬럼은 그 테이블, 그룹은 그 그룹의 테이블)을 상대 순서를 지켜 쌓기 순서 맨 위로.
   * 모델 명령이 아니다(실행 취소 기록·변경 알림 없음). 순위가 바뀌었으면 다음 프레임을 건다(순위 텍스처 업로드)
   */
  const raise = (elements: readonly SelectedElement[]): void => {
    if (data.raiseTables(tablesToDrag(store.getSchema(), elements))) host.invalidate();
  };
  /** 포인터·키보드로 시작한 명령: 거부되면 이유를 띄운다(모델은 명령 계층이 그대로 둔다) */
  const run = (command: Command): CommandResult => {
    const result = store.execute(command);
    if (!result.ok) reject(result.reason.message);
    return result;
  };

  const trackPointer = (input: Point): void => {
    const { width, height } = host.size();
    const inside = input.x >= 0 && input.y >= 0 && input.x < width && input.y < height;
    pointer = inside ? { x: input.x, y: input.y } : null;
  };

  /** 컬럼 행의 순서 손잡이 구역. 읽기 전용·멀리 단계에서는 없다. 테이블 안이면 관계선보다 먼저 본다 */
  const zoneTarget = (w: { x: number; y: number }, zoom: number): PointerTarget | null => {
    if (readOnly || lodBand(zoom) === 'far') return null;
    const i = topTableAt(index, w.x, w.y);
    const table = i < 0 ? undefined : data.tableAt(i);
    if (!table) return null;
    const rect = data.tables.rect(i);
    const row = Math.floor((w.y - rect.y - HEADER_HEIGHT) / ROW_HEIGHT);
    const column = row >= 0 ? data.rowColumns(i)[row] : undefined;
    if (!column) return null;
    const zone = columnZone(rect, w.x, zoom);
    if (zone === 'body') return null;
    // 접은 테이블은 보이는 행(PK만)과 모델 순서가 달라 놓을 자리를 정할 수 없다: 순서 변경 손잡이가 없다(M6a T-050)
    if (table.collapsed === true) return null;
    return { kind: 'column', tableId: data.tables.idAt(i) as string, columnId: column.id, zone };
  };

  /** 주제 영역 필터로 숨기지 않은 테이블 칸인가 */
  const shown = (i: number): boolean => !isHidden(data.tables.flags.array[i] as number);

  /** 내장 UI가 연결 손잡이를 그리는가(아니면 엔진이 네모로 그린다) */
  let paintedHandles = false;
  /** 손잡이를 띄운 테이블(포인터가 테이블이나 그 옆 띠에 있는 동안). 없으면 null */
  let handleTable: string | null = null;
  /** 포인터가 올라간 손잡이 "테이블 ID와 옆면" */
  let hotHandle: string | null = null;
  const handleKey = (h: { tableId: string; side: 1 | -1 }): string => `${h.tableId}\u0000${h.side}`;
  /** 머물러 있는 손잡이의 부채꼴. since는 머물기 시작한 프레임 시각, open이면 펼쳤다 */
  let fan: { key: string; tableId: string; since: number | null; open: boolean } | null = null;
  /** 손잡이가 보이는 상태: 쉬는 중이거나, 손잡이를 누르고 아직 끌지 않았다 */
  const resting = (): boolean =>
    state.mode === 'idle' || (state.mode === 'connecting' && !state.started);

  /** 펼친 부채꼴(화면 px): 중심과 아이콘 자리. 캔버스 밖으로 나가면 통째로 안쪽으로 민다 */
  const fanLayout = (): {
    side: 1 | -1;
    x: number;
    y: number;
    chips: { preset: ConnectPreset; x: number; y: number }[];
  } | null => {
    const h = fan?.open ? handles().find((x) => handleKey(x) === fan?.key) : undefined;
    if (!h) return null;
    const { width, height } = host.size();
    const r = toScreen(h.rect);
    const reach = FAN_RADIUS_PX + FAN_CHIP.w / 2;
    const tall = FAN_STEP_PX * 3 + FAN_CHIP.h / 2;
    const cx = r.x + r.w / 2;
    const x = h.side === 1 ? Math.min(cx, width - reach) : Math.max(cx, reach);
    const y = Math.max(tall, Math.min(r.y + r.h / 2, height - tall));
    const chips = fanOffsets().map((o) => ({
      preset: o.preset,
      x: x + h.side * o.x,
      y: y + o.y,
    }));
    return { side: h.side, x, y, chips };
  };
  /** 화면 점이 펼친 부채꼴 안이면 그 자리의 종류(아이콘 사이면 null). 밖이거나 펼치지 않았으면 undefined */
  const fanAt = (p: Point): ConnectPreset | null | undefined => {
    const f = fanLayout();
    if (!f) return undefined;
    const chip = f.chips.find(
      (c) => Math.abs(p.x - c.x) <= FAN_CHIP.w / 2 && Math.abs(p.y - c.y) <= FAN_CHIP.h / 2,
    );
    if (chip) return chip.preset;
    const inside =
      (p.x - f.x) * f.side >= -CONNECT_HANDLE_PX / 2 &&
      Math.hypot(p.x - f.x, p.y - f.y) <= FAN_RADIUS_PX + FAN_CHIP.w / 2 + 8;
    return inside ? null : undefined;
  };

  /** 지금 있는 연결 손잡이: 포인터가 올라간 테이블의 양 옆면(고르기만 해서는 없다, 2026-12-23 사용자 결정). 쉬는 상태이고 멀리 단계·읽기 전용이 아닐 때만 */
  const handles = (): ConnectHandle[] => {
    if (!resting() || readOnly || tool !== 'select') return [];
    const v = host.getViewport();
    if (lodBand(v.zoom) === 'far') return [];
    const bottom = v.y + host.size().height / v.zoom;
    const out: ConnectHandle[] = [];
    // 떠 있는 빈 칸(가상 칸)과 겹치는 손잡이는 숨긴다
    const cell =
      focus?.level === 'cell' && focus.tableId && focus.field
        ? cellRect(data, v.zoom, focus.tableId, focus.id, focus.field, readOnly)
        : null;
    const covered = (r: Rect): boolean =>
      cell?.virtual === true &&
      r.x < cell.x + cell.w &&
      r.x + r.w > cell.x &&
      r.y < cell.y + cell.h &&
      r.y + r.h > cell.y;
    const tableId = handleTable;
    const i = tableId === null ? -1 : data.tables.indexOf(tableId);
    if (tableId === null || i < 0 || !data.tableAt(i) || !shown(i)) return out;
    const r = data.tables.rect(i);
    const y = connectCenterY(r.y, r.y + r.h, v.y, bottom);
    for (const side of [-1, 1] as const) {
      const h = { tableId, side, rect: connectHandleRect(r, y, side, v.zoom) };
      if (!covered(h.rect)) out.push({ ...h, hot: handleKey(h) === hotHandle });
    }
    return out;
  };

  /**
   * 테이블 접기·펴기 단추(2026-12-28 사용자 요청): 포인터를 올린 테이블의 머리 오른쪽 끝. 내장 UI가 그릴 때만 있다(그리지 않는 단추를
   * 누르게 하지 않으려고). 조건은 연결 손잡이와 같고, 접어도 숨길 컬럼이 없는 테이블(모두 PK)에는 두지 않는다
   */
  const foldButton = (): (FoldButton & { tableId: string }) | null => {
    const tableId = handles()[0]?.tableId;
    if (!paintedHandles || tableId === undefined) return null;
    const i = data.tables.indexOf(tableId);
    const table = data.tableAt(i);
    const collapsed = table?.collapsed === true;
    if (!collapsed && table?.columns.every((c) => c.primaryKey)) return null;
    const r = toScreen(data.tables.rect(i));
    const head = HEADER_HEIGHT * host.getViewport().zoom;
    const size = Math.min(FOLD_PX, head - 2);
    if (size < FOLD_MIN_PX) return null;
    const hot = hotHandle === FOLD_CURSOR;
    return {
      tableId,
      x: r.x + r.w - 10 - size / 2,
      y: r.y + head / 2,
      size,
      collapsed,
      hot,
    };
  };
  /** 화면 점이 접기·펴기 단추 안이면 그 단추 */
  const foldAt = (p: Point): ReturnType<typeof foldButton> => {
    const b = foldButton();
    return b && Math.max(Math.abs(p.x - b.x), Math.abs(p.y - b.y)) <= b.size / 2 ? b : null;
  };

  /** 점 아래 연결 손잡이(보이는 상자만). 테이블·행·관계선보다 먼저 본다 */
  const handleAt = (w: { x: number; y: number }): ConnectHandle | null =>
    handles().find(
      ({ rect: r }) => w.x >= r.x && w.x <= r.x + r.w && w.y >= r.y && w.y <= r.y + r.h,
    ) ?? null;

  // @MX:NOTE: [AUTO] 재연결 손잡이(SPEC-REL-001 design.md §9.2): 관계 하나만 선택했을 때 양 끝 기호 바깥(옆면에서 끝 기호 끝 거리 + 4)에 둔다.
  // 조건은 연결 손잡이와 같고(가까이 단계·읽기 전용 아님, REQ-REL-019) 쉬는 상태·두 끝 테이블이 보일 때만이다. 판정은 다른 모든 판정보다 먼저다
  /** 지금 그릴 재연결 손잡이 */
  const reconnectHandles = (): EndHandle[] => {
    if (readOnly || state.mode !== 'idle') return [];
    const items = selection.items();
    const only = items.length === 1 ? items[0] : undefined;
    if (only?.kind !== 'relationship') return [];
    if (lodBand(host.getViewport().zoom) !== 'near') return [];
    return endHandles(only.id);
  };
  /** 관계 양 끝의 손잡이 사각형(조건 없이 자리만). 두 끝 테이블이 보이지 않거나 끝이 없으면 [] */
  const endHandles = (id: string): EndHandle[] => {
    const v = host.getViewport();
    const rel = store.getSchema().relationships.find((r) => r.id === id);
    const ends = rel ? data.edgeEnds(data.edges.slotOf(rel.id)) : undefined;
    if (!rel || !ends) return [];
    const pi = data.tables.indexOf(rel.parentTableId);
    const ci = data.tables.indexOf(rel.childTableId);
    if (pi < 0 || ci < 0 || !shown(pi) || !shown(ci)) return [];
    const notation = data.view.notation;
    return (['parent', 'child'] as const).map((end) => {
      const at = ends[end];
      const cardinality = end === 'parent' ? rel.parentCardinality : rel.childCardinality;
      const distance = endDistance(notation, end, cardinality);
      return {
        relationshipId: rel.id,
        end,
        rect: reconnectHandleRect(at.x, at.y, at.side, distance, v.zoom),
      };
    });
  };

  /** 관계의 그려진 선분(월드) */
  const drawnSegments = (id: string): Segment[] => {
    const e = data.edges;
    const at = e.slotOf(id) * 5;
    return [0, 1, 2, 3, 4]
      .map((k) => at + k)
      .filter((k) => !isHidden(e.style.array[k] as number))
      .map((k) => [e.x0, e.y0, e.x1, e.y1].map((f) => f.array[k]) as unknown as Segment);
  };

  // @MX:NOTE: [AUTO] 통로 손잡이(SPEC-REL-001 design.md §9.2·§10.3): 재연결 손잡이와 같은 조건에서 그 관계의 세로 선분 가운데에 둔다.
  // 꺾임이 넷인 선(5선분)이면 가운데 세 구간에 하나씩이다. 끌면 놓을 때 updateRelationship { route } 하나(드래그 중에는 미리보기만),
  // 두 번 누르면 route 지우기
  /** 지금 그릴 통로 손잡이(0개, 1개 또는 3개) */
  const laneHandles = (): ReconnectHandle[] => {
    const id = reconnectHandles()[0]?.relationshipId;
    if (id === undefined) return [];
    const half = RECONNECT_HANDLE_PX / 2 / host.getViewport().zoom;
    const drawn = drawnSegments(id);
    const handle = (s: Segment, segment: number): ReconnectHandle => ({
      relationshipId: id,
      end: 'lane',
      segment,
      rect: {
        x: (s[0] + s[2]) / 2 - half,
        y: (s[1] + s[3]) / 2 - half,
        w: 2 * half,
        h: 2 * half,
      },
    });
    // 네 변에 나눠 붙인 선은 두 끝 구간을 뺀 모든 구간을 옮길 수 있다
    if (data.view.relationshipSides) return drawn.slice(1, -1).map((s, k) => handle(s, k + 1));
    if (drawn.length === 5) return drawn.slice(1, 4).map((s, k) => handle(s, k + 1));
    const lane = drawn.find((s) => s[0] === s[2] && s[1] !== s[3]);
    return lane ? [handle(lane, 0)] : [];
  };

  /** 점 아래 재연결·통로 손잡이(월드). 겹치면 자식 끝, 부모 끝, 가운데가 가까운 통로 순이다 */
  const reconnectHandleAt = (w: { x: number; y: number }): ReconnectHandle | null => {
    const far = ({ x, y, w: size }: Rect): number =>
      Math.max(Math.abs(w.x - x - size / 2), Math.abs(w.y - y - size / 2));
    const near = (list: ReconnectHandle[]): ReconnectHandle[] =>
      list.filter((h) => far(h.rect) <= h.rect.w / 2);
    const ends = near(reconnectHandles());
    const lanes = near(laneHandles()).sort((a, b) => far(a.rect) - far(b.rect));
    return ends.find((h) => h.end === 'child') ?? ends[0] ?? lanes[0] ?? null;
  };

  // 판정 순서(design.md §9.2): 선택된 관계의 재연결 손잡이 → 연결 손잡이 → 테이블·행 구역 → 관계선 → 빈 곳.
  // 재연결 손잡이 아래 요소(under)는 끌지 않은 누름의 클릭 대상이다(줄기 순환을 포함해 손잡이가 없을 때와 같은 대상)
  const targetAt = (p: Point): PointerTarget => {
    // 캔버스 물건(SPEC-CANVAS-001 design.md §4.2): 고른 물건의 손잡이 → 앞 층 물건이 기존 판정보다 먼저다
    const preset = fanAt(p);
    const [tableId, side] = fan?.key.split('\u0000') ?? [];
    if (preset && tableId !== undefined) {
      return { kind: 'connect', tableId, side: side === '1' ? 1 : -1, preset };
    }
    const front = frontObjectTarget(p);
    if (front) return front;
    const reconnect = reconnectHandleAt(screenToWorld(host.getViewport(), p.x, p.y));
    if (!reconnect) return targetBelow(p);
    // 통로 손잡이를 끌지 않고 놓으면 그 관계를 누른 것이다(줄기 순환으로 다른 관계로 넘어가지 않게)
    const below: PointerTarget =
      reconnect.end === 'lane' ? { kind: 'empty' } : cycleTrunk(targetBelow(p), p);
    const { relationshipId, end, segment } = reconnect;
    // 손잡이 아래가 빈 곳이면 손잡이의 관계를 누른 것으로 본다(끌지 않은 누름이 선택을 풀지 않게)
    const under: PointerTarget =
      below.kind === 'empty' ? { kind: 'relationship', relationshipId } : below;
    return { kind: 'reconnect', relationshipId, end, segment, under };
  };

  /** 점 아래 테이블·컬럼·관계. 접힌 그룹 상자는 관계선 위에 그리므로 그 아래 선은 고르지 않는다 */
  const elementAt = (w: Point, zoom: number): HitResult => {
    const hit = hitTest(index, w.x, w.y, zoom);
    const group = hit?.kind === 'relationship' ? groupAt(data, w.x, w.y, zoom) : null;
    return group !== null && data.isFolded(data.groups.indexOf(group)) ? null : hit;
  };

  /** 재연결 손잡이를 뺀 판정 */
  const targetBelow = (p: Point): PointerTarget => {
    const v = host.getViewport();
    const w = screenToWorld(v, p.x, p.y);
    const handle = handleAt(w);
    if (handle) return { kind: 'connect', tableId: handle.tableId, side: handle.side };
    const zoned = zoneTarget(w, v.zoom);
    if (zoned) return zoned;
    const hit = elementAt(w, v.zoom);
    if (hit?.kind === 'table') return { kind: 'table', tableId: hit.tableId };
    if (hit?.kind === 'column') {
      return { kind: 'column', tableId: hit.tableId, columnId: hit.columnId, zone: 'body' };
    }
    if (hit?.kind === 'relationship')
      return { kind: 'relationship', relationshipId: hit.relationshipId };
    const group = groupAt(data, w.x, w.y, v.zoom);
    if (group !== null) return { kind: 'group', groupId: group };
    return backObjectTarget(p) ?? { kind: 'empty' };
  };

  /**
   * 연결 드래그 세션(SPEC-REL-001 design.md §9.1·§9.4): 원본 행, 누른 옆면, 원본 테이블(손잡이 띠 포함)을 벗어났는가,
   * 지금 놓을 곳과 그 뜻. 연결 상태에 들어갈 때 만들고 나가면 지운다
   */
  let connect: ConnectSession | null = null;
  /** 미리보기 경로 계산 누적 횟수(계측, AC-REL-012) */
  let previewRoutes = 0;
  /** 자동 패닝 앞 단계 시각(ms). 띠 밖이거나 연결 드래그가 아니면 null */
  let panClock: number | null = null;

  /** 점 아래 놓을 곳: 맨 위 테이블 안에서만(가려진 행은 고르지 않음). 헤더·접힌 테이블은 테이블, 본문은 스냅 거리 안의 가장 가까운 행 */
  const dropAt = (p: Point): ConnectDrop | null => {
    const v = host.getViewport();
    const w = screenToWorld(v, p.x, p.y);
    const i = topTableAt(index, w.x, w.y);
    const table = i < 0 ? undefined : data.tableAt(i);
    if (!table || !shown(i)) return null;
    const tableId = data.tables.idAt(i) as string;
    const bodyTop = data.tables.rect(i).y + HEADER_HEIGHT;
    const rows = data.rowColumns(i);
    if (table.collapsed === true || w.y < bodyTop || rows.length === 0) {
      return { kind: 'table', tableId };
    }
    const k = Math.min(rows.length - 1, Math.floor((w.y - bodyTop) / ROW_HEIGHT));
    const center = bodyTop + k * ROW_HEIGHT + ROW_HEIGHT / 2;
    if (Math.abs(w.y - center) > CONNECT_SNAP_PX / v.zoom) return { kind: 'table', tableId };
    return { kind: 'row', tableId, columnId: (rows[k] as Column).id };
  };

  /** 연결 드래그에 포인터 p를 반영한다: 벗어났음을 기록하고 놓을 곳과 그 뜻을 다시 정한다 */
  const updateConnect = (p: Point): void => {
    if (!connect) return;
    if (connect.mode === 'lane') {
      connect.plan = data.view.relationshipSides
        ? sidePlan(connect, connect.segment, p)
        : lanePlan(connect, p);
      return;
    }
    const v = host.getViewport();
    if (!connect.left) {
      const w = screenToWorld(v, p.x, p.y);
      const r = data.tables.rect(data.tables.indexOf(connect.tableId));
      const band = CONNECT_BAND_PX / v.zoom;
      connect.left =
        w.x < r.x - band || w.x > r.x + r.w + band || w.y < r.y - band || w.y > r.y + r.h + band;
    }
    connect.drop = dropAt(p);
    connect.plan = planFor(connect.drop);
    // 네 변에 나눠 붙인 선의 끝: 지금 테이블의 테두리를 따라 끌면 붙는 자리를 옮긴다. 다른 테이블 위면 다시 잇기가 먼저다
    connect.sliding = false;
    if (!data.view.relationshipSides || connect.mode === 'create') return;
    if (connect.drop && connect.drop.tableId !== connect.movingTableId) return;
    const w = world(p);
    const r = data.tables.rect(data.tables.indexOf(connect.movingTableId as string));
    const band = SLIDE_BAND_PX / v.zoom;
    if (w.x < r.x - band || w.x > r.x + r.w + band || w.y < r.y - band || w.y > r.y + r.h + band) {
      return;
    }
    connect.sliding = true;
    connect.previewKey = null;
    connect.plan = sidePlan(connect, connect.mode, p);
  };

  /** 네 변에 나눠 붙인 선의 구간이나 끝을 포인터 p로 옮길 때의 뜻과 미리보기. 옮길 수 없는 자리면 둘 다 없다 */
  const sidePlan = (
    session: ConnectSession,
    part: number | 'parent' | 'child',
    p: Point,
  ): ConnectPlan => {
    const id = session.relationshipId as string;
    const moved = data.moveSideLine(id, { part, ...world(p) });
    session.segments = moved && [...moved.segments];
    const rel = store.getSchema().relationships.find((r) => r.id === id);
    if (!rel || !moved) return { command: null, rejection: null };
    const route = { ...rel.route, sides: { ...rel.route?.sides, ...moved.pins } };
    return {
      command: { type: 'updateRelationship', relationshipId: id, set: { route } },
      rejection: null,
    };
  };

  /**
   * 통로 끌기를 포인터 p에 놓았을 때의 뜻과 미리보기(SPEC-REL-001 design.md §10.3): laneOffset = 적용 옆면에서 포인터까지(바깥쪽 양수, 정수).
   * 그 값이 지금 배치에서 적용되지 않으면(틈 밖, 테이블 안쪽 등) 명령도 미리보기도 없다
   */
  const lanePlan = (session: ConnectSession, p: Point): ConnectPlan => {
    session.segments = null;
    const id = session.relationshipId as string;
    const rel = store.getSchema().relationships.find((r) => r.id === id);
    const ends = data.edgeEnds(data.edges.slotOf(id));
    if (!rel || !ends) return { command: null, rejection: null };
    const rect = (t: string) => data.tables.rect(data.tables.indexOf(t));
    const input = {
      p: rect(rel.parentTableId),
      c: rect(rel.childTableId),
      parentY: ends.parent.y,
      childY: ends.child.y,
      self: rel.parentTableId === rel.childTableId,
      route: rel.route,
    };
    // 우회한 선은 나가는 쪽이 다를 수 있으므로 거리는 고정값이 적용될 옆면에서 잰다
    const side = pinSide(input);
    const edge = side === 1 ? input.p.x + input.p.w : input.p.x;
    const route = {
      ...(session.segment === 0 && rel.route?.crossOffset !== undefined
        ? withoutPins(rel.route)
        : rel.route),
      ...(session.segment > 0
        ? crossPin(drawnSegments(id), session.segment, world(p))
        : { laneOffset: Math.round(side * (world(p).x - edge)) }),
    };
    const pin = pinnedRoute({ ...input, route });
    if (!pin) return { command: null, rejection: null };
    session.segments = pin.segments;
    return {
      command: { type: 'updateRelationship', relationshipId: id, set: { route } },
      rejection: null,
    };
  };

  /** 지금 연결·재연결 드래그를 drop에 놓았을 때의 뜻(놓기 전 표시와 놓기가 같은 함수를 쓴다) */
  const planFor = (drop: ConnectDrop | null): ConnectPlan => {
    if (!connect) return { command: null, rejection: null };
    const schema = store.getSchema();
    if (connect.mode === 'create') {
      return connectCommand(
        schema,
        connect.tableId,
        drop,
        connect.left,
        CONNECT_PRESETS[connectPreset],
      );
    }
    if (connect.mode === 'lane') return { command: null, rejection: null };
    return reconnectCommand(schema, connect.relationshipId as string, connect.mode, drop);
  };

  /** 테이블 칸 i에서 컬럼 columnId가 보이는 행의 세로 중심(월드). 보이지 않으면 헤더 가운데 */
  const rowCenter = (i: number, columnId: string): number => {
    const r = data.tables.rect(i);
    const k = data.rowColumns(i).findIndex((c) => c.id === columnId);
    return k < 0 ? r.y + HEADER_HEIGHT / 2 : r.y + HEADER_HEIGHT + k * ROW_HEIGHT + ROW_HEIGHT / 2;
  };

  // @MX:NOTE: [AUTO] 미리보기는 스냅 대상(행)이 바뀔 때만 경로를 다시 계산한다(스냅 대상이 없으면 움직일 때마다 ㄱ자). 시작점은 원본 행의
  // 월드 도킹 점이라 확대·이동해도 원본 행에 붙어 있다. 렌더 데이터·줄기 묶기를 건드리지 않는다(SPEC-REL-001 REQ-REL-012, AC-REL-012)
  /** 연결 미리보기를 포인터 p(화면)에 맞춘다 */
  const refreshPreview = (p: Point): void => {
    if (!connect || connect.mode === 'lane' || connect.sliding) return;
    const drop = connect.drop;
    const key = drop?.kind === 'row' ? `${drop.tableId}\u0000${drop.columnId}` : null;
    if (key !== null && key === connect.previewKey && connect.segments) return;
    const p0 = data.tables.rect(data.tables.indexOf(connect.tableId));
    const y0 = connect.anchorY;
    if (drop?.kind === 'row') {
      const ci = data.tables.indexOf(drop.tableId);
      const c0 = data.tables.rect(ci);
      const cy = rowCenter(ci, drop.columnId);
      const base = laneBase(data.view.notation);
      // 부모 끝 재연결은 놓을 테이블이 부모, 고정된 끝이 자식이다
      connect.segments =
        connect.mode === 'parent'
          ? previewRoute(c0, p0, cy, y0, base)
          : previewRoute(p0, c0, y0, cy, base);
    } else {
      const w = world(p);
      const x0 = connect.anchorX ?? (connect.side === 1 ? p0.x + p0.w : p0.x);
      connect.segments = [
        [x0, y0, w.x, y0],
        [w.x, y0, w.x, w.y],
      ];
    }
    connect.previewKey = key;
    previewRoutes++;
  };

  /**
   * 놓기 표시(SPEC-REL-001 design.md §9.4): 포인터 아래 맨 위 테이블의 보이는 행마다 놓을 수 있음·없음. 판정은 놓을 때와 같은
   * connectCommand(같은 사전 검사)다. 원본 테이블은 벗어난 뒤에만, 접힌 테이블은 규칙이라 모두 놓을 수 있음. 대상이 바뀔 때만 다시 정한다
   */
  const refreshMarks = (): void => {
    if (!connect || connect.mode === 'lane') return;
    const tableId = connect.drop?.tableId ?? null;
    // 만들기: 원본 테이블은 벗어난 뒤에만. 재연결: 끄는 끝의 지금 테이블은 표시하지 않는다
    const active =
      tableId !== null &&
      (connect.mode === 'create'
        ? tableId !== connect.tableId || connect.left
        : tableId !== connect.movingTableId);
    const key = active ? `${tableId}\u0000${connect.left}` : null;
    if (key === connect.marksKey) return;
    connect.marksKey = key;
    if (!active || tableId === null) {
      if (data.setDropMarks(null)) host.invalidate();
      return;
    }
    const i = data.tables.indexOf(tableId);
    const marks = new Map<string, 'ok' | 'no'>();
    // 접힌 테이블과 부모 끝 재연결은 테이블 단위다(행마다 같은 표시)
    const whole = data.tableAt(i)?.collapsed === true || connect.mode === 'parent';
    for (const column of data.rowColumns(i)) {
      const plan = planFor(
        whole ? { kind: 'table', tableId } : { kind: 'row', tableId, columnId: column.id },
      );
      marks.set(`${tableId}#${column.id}`, plan.command ? 'ok' : 'no');
    }
    if (data.setDropMarks(marks)) host.invalidate();
  };

  /** 놓을 곳이 바뀌었고 사전 검사가 거부하면 포인터 옆에 이유를 띄운다(REQ-ENG-014 거부 문구 위치·모양 그대로) */
  const showReason = (): void => {
    if (!connect) return;
    const drop = connect.drop;
    const key = drop ? `${drop.tableId}\u0000${drop.kind === 'row' ? drop.columnId : ''}` : null;
    if (key === connect.reasonKey) return;
    connect.reasonKey = key;
    const rejection = connect.plan.rejection;
    if (rejection) reject(rejection.message);
  };

  /** 연결 드래그에 포인터 p를 반영한다: 놓을 곳·미리보기·놓기 표시·거부 이유 */
  const trackConnect = (p: Point): void => {
    updateConnect(p);
    refreshPreview(p);
    refreshMarks();
    showReason();
  };

  /** 손잡이를 띄울 테이블과 진하게 할 손잡이를 포인터에 맞춘다. 바뀌면 다음 프레임을 건다 */
  const refreshHandles = (): void => {
    // 누르고 있는 동안은 그대로 둔다(끌지 않고 놓아도 손잡이가 남게)
    if (pointer && state.mode !== 'idle') return;
    let table: string | null = null;
    let hot: string | null = null;
    /** 통로 손잡이 위면 끌 수 있는 방향의 커서, 접기 단추 위면 손가락 커서 */
    let lane: string | null = null;
    if (pointer && !readOnly) {
      const v = host.getViewport();
      const w = screenToWorld(v, pointer.x, pointer.y);
      // 재연결 손잡이가 겹치면 누름은 재연결이 먼저다
      const grip = reconnectHandleAt(w);
      const over = grip ? null : handleAt(w);
      if (grip?.end === 'lane') {
        const s = data.view.relationshipSides
          ? drawnSegments(grip.relationshipId)[grip.segment ?? 0]
          : undefined;
        lane = (s ? s[1] === s[3] : grip.segment === 2) ? 'ns-resize' : 'ew-resize';
      }
      const top = topTableAt(index, w.x, w.y);
      const chip = fanAt(pointer);
      if (over) {
        table = over.tableId;
        hot = handleKey(over);
        if (fan?.key !== hot) fan = { key: hot, tableId: table, since: null, open: false };
      } else if (fan && chip !== undefined) {
        // 펼친 부채꼴 안에서는 아이콘 사이를 지나도 접지 않는다
        table = fan.tableId;
        hot = chip === null ? null : `${fan.key}\u0000${chip}`;
      } else if (top >= 0 && shown(top)) table = data.tables.idAt(top) as string;
      else if (handleTable !== null && data.tables.indexOf(handleTable) >= 0) {
        // 테이블에서 손잡이로 가는 사이: 손잡이 높이의 옆 띠 안이면 그대로 둔다
        const r = data.tables.rect(data.tables.indexOf(handleTable));
        const band = CONNECT_BAND_PX / v.zoom;
        const y = connectCenterY(r.y, r.y + r.h, v.y, v.y + host.size().height / v.zoom);
        if (w.x >= r.x - band && w.x <= r.x + r.w + band && Math.abs(w.y - y) <= band) {
          table = handleTable;
        }
      }
    }
    const folded = fan !== null && hot === null && (!pointer || fanAt(pointer) === undefined);
    if (folded) fan = null;
    const moved = table !== handleTable;
    handleTable = table;
    if (pointer && hot === null && lane === null && foldAt(pointer)) lane = FOLD_CURSOR;
    if (lane !== null) hot = lane;
    if (!moved && hot === hotHandle && !folded) return;
    if (hot !== hotHandle) {
      hotHandle = hot;
      setCursor(lane ?? (hot === null ? toolCursor() : 'crosshair'));
    }
    host.invalidate();
  };

  /** 직전 주 버튼 누름의 화면 점(줄기 순환 판정) */
  let lastPress: Point | null = null;

  // @MX:NOTE: [AUTO] 줄기 순환(SPEC-REL-001 design.md §10.2): 줄기 공유 선분에서 고른 관계가 지금 선택(관계 하나)과 같은 줄기이고
  // 직전 누름과 4 CSS px 안이면 그 줄기 구성원 가운데 관계 배열 순서로 다음 관계를 고른다. 마지막 다음은 처음이다
  /** 관계선 누름을 줄기 순환으로 바꾼다. 해당하지 않으면 target 그대로 */
  const cycleTrunk = (target: PointerTarget, p: Point): PointerTarget => {
    if (target.kind !== 'relationship' || !lastPress) return target;
    if (Math.hypot(p.x - lastPress.x, p.y - lastPress.y) > TRUNK_CYCLE_PX) return target;
    const items = selection.items();
    const only = items.length === 1 ? items[0] : undefined;
    const trunk = data.trunkOf(target.relationshipId);
    if (only?.kind !== 'relationship' || trunk === undefined || data.trunkOf(only.id) !== trunk) {
      return target;
    }
    const members = store
      .getSchema()
      .relationships.filter((r) => data.trunkOf(r.id) === trunk)
      .map((r) => r.id);
    const at = members.indexOf(only.id);
    if (at < 0 || members.length < 2) return target;
    return { kind: 'relationship', relationshipId: members[(at + 1) % members.length] as string };
  };

  /** 드래그 위치: 시작 월드 점에서 지금 월드 점까지 + 보조선 붙이기 */
  const moveDrag = (p: Point): void => {
    if (!drag) return;
    const v = host.getViewport();
    const w = screenToWorld(v, p.x, p.y);
    let dx = w.x - drag.start.x;
    let dy = w.y - drag.start.y;
    const bounds = drag.session.startBounds;
    let next: readonly GuideLine[] = [];
    if (snapEnabled && bounds) {
      const { width, height } = host.size();
      const others = [];
      for (const i of index.visibleTables(viewRectOf(v, width, height))) {
        if (!drag.moving.has(i)) others.push(data.tables.rect(i));
      }
      const snap = computeSnap(
        { x: bounds.x + dx, y: bounds.y + dy, w: bounds.w, h: bounds.h },
        others,
        GUIDE_SNAP_PX / v.zoom,
      );
      // 붙인 축은 시작 상자의 기준선에서 맞춘 좌표까지로 다시 잰다: 가장자리 맞춤이 부동소수 오차 없이 정확해진다
      dx = snap.x ? snap.x.at - stopOf(bounds, 'x', snap.x.stop) : dx;
      dy = snap.y ? snap.y.at - stopOf(bounds, 'y', snap.y.stop) : dy;
      next = snap.guides;
    }
    const moved = drag.session.moveBy(dx, dy);
    const guidesChanged = next.length > 0 || guides.length > 0;
    guides = next;
    // 놓기 강조: 포인터가 든 다른 그룹 상자(테이블에서 시작한 끌기만). 움직일 때마다 다시 골라 다음 프레임에 보인다(REQ-EDIT-007)
    if (drag.fromTable) {
      drag.drop = dropTargetAt(store.getSchema(), data, drag.session.tableIds, w.x, w.y);
    }
    const dropChanged = data.setDropTarget(drag.drop);
    if (moved > 0 || guidesChanged || dropChanged) host.invalidate();
  };

  const endDrag = (commit: boolean): void => {
    if (!drag) return;
    const result = commit ? drag.session.commit(drag.drop ?? undefined) : null;
    if (!commit) drag.session.cancel();
    data.setDropTarget(null);
    drag = null;
    index.hold(false);
    guides = [];
    host.invalidate();
    if (result && !result.ok) reject(result.reason.message);
  };

  /** 방향키 이동을 확정한다(움직였으면 위치 명령 하나) */
  const finishKeyMove = (): void => {
    if (!keyMove) return;
    const result = keyMove.session.commit();
    keyMove = null;
    index.hold(false);
    host.invalidate();
    if (result && !result.ok) reject(result.reason.message);
  };

  // @MX:ANCHOR: [AUTO] 방향키의 테이블 이동 입구 — keyDown은 초점이 테이블 수준(또는 없음)일 때만 여기로 오고, 테이블 안이면 칸 이동(arrowInside)이다
  // @MX:REASON: 방향키는 테이블 수준에서만 테이블을 옮긴다(SPEC-ENGINE-001 개정 E2, SPEC-UI-003 사용자 결정 5). 이 갈래를 넓히면 컬럼을 고른 채 테이블이 움직여 AC-TED-002·AC-ENG-015가 깨진다
  /** 방향키(테이블 수준): 선택한 테이블(드래그와 같은 규칙)을 옮긴다. 옮길 것이 없으면 false */
  const keyMoveBy = (key: string, dx: number, dy: number): boolean => {
    if (readOnly) return false;
    if (!keyMove) {
      const ids = tablesToDrag(store.getSchema(), selection.items());
      const session = startDrag(store, data, ids, objectStarts(), onDragPreview);
      if (session.tableIds.length === 0 && session.objectIds.length === 0) return false;
      index.hold(true);
      keyMove = { session, dx: 0, dy: 0, held: new Set() };
    }
    keyMove.held.add(key);
    keyMove.dx += dx;
    keyMove.dy += dy;
    if (keyMove.session.moveBy(keyMove.dx, keyMove.dy) > 0) host.invalidate();
    return true;
  };

  /** 선택 삭제: 트랜잭션 하나(실행 취소 한 번). 앞 명령의 연쇄로 이미 지워진 요소(NOT_FOUND)는 건너뛴다 */
  const deleteSelection = (): boolean => {
    // 영역 탭이면 테이블은 그 탭에서만 뺀다(SPEC-AREA-001 REQ-AREA-010)
    const commands = deleteCommands(selection.items(), activeArea(store.getSchema()));
    if (commands.length === 0) return false;
    const tx = store.beginTransaction();
    for (const command of commands) {
      const result = tx.execute(command);
      if (result.ok || result.reason.code === 'NOT_FOUND') continue;
      tx.cancel();
      reject(result.reason.message);
      return true;
    }
    tx.commit();
    return true;
  };

  // ---- 캔버스 물건과 편집 도구(SPEC-CANVAS-001 M3, design.md §4) ----
  // @MX:NOTE: [AUTO] 물건이 없는 문서는 아래 판정이 모두 canvasObjects 길이 0에서 바로 끝나 지금과 같다. 끄는 동안 물건은 모델을 바꾸지 않고
  // 장면 미리보기(setPreview)로만 움직이고, 놓을 때 테이블 자리와 같은 batch 명령 하나(실행 취소 한 단계)가 된다
  let tool: Tool = 'select';
  /** 도형 도구가 만들 모양(막대 도형 ▾, SPEC-CANVAS-001 §13.4). 처음 rect */
  let shapeKind: ShapeKind = 'rect';
  /** 선 도구가 만들 선의 값(K30, 막대 선 ▾에서 고른 종류). 빈 값 = 직선·끝 화살촉·실선 */
  let lineStyle: LineStyle = {};
  /** 관계 잇기가 만들 관계의 종류(K31, 막대 관계 ▾에서 고른 것). 관계 도구의 두 번 고르기와 연결 드래그가 같이 쓴다 */
  let connectPreset: ConnectPreset = DEFAULT_CONNECT_PRESET;
  /** 관계 도구가 첫 누름으로 고른 부모 테이블과 그때의 탭. 없으면 null */
  let relParent: string | null = null;
  let relArea: string | null = null;
  /** 만들기 도구 끌기: 누른 화면 점, 시작·지금 월드 점, 문턱을 넘었는가 */
  let creating: {
    origin: Point;
    start: { x: number; y: number };
    current: { x: number; y: number };
    moved: boolean;
  } | null = null;
  /** 손잡이 크기 바꾸기: 시작 사각형과 지금 사각형(월드) */
  let resizing: {
    id: string;
    kind: CanvasObjectKind;
    handle: HandleName;
    start: Rect;
    origin: { x: number; y: number };
    rect: Rect;
  } | null = null;
  /** 끄는 물건의 미리보기 자리 */
  let dragMoves: Map<string, { x: number; y: number }> | null = null;
  /** 글 편집 칸이 덮은 물건 */
  let editingObject: string | null = null;
  let cursor = '';
  /** 선 도구(M6): 누른 점의 시작 끝. 선 끝 손잡이 끌기: 선·끝·지금 끝 값. 둘 다 놓을 대상(붙일 테이블·물건)을 snap에 둔다 */
  let lineFrom: CanvasLineEnd | null = null;
  let lineEndDrag: { id: string; end: 'from' | 'to'; value: CanvasLineEnd } | null = null;
  let snap: string | null = null;

  const areaId = (): string | null => data.view.subjectAreaId;
  const objectById = (id: string): CanvasObject | undefined =>
    store.getSchema().canvasObjects?.find((o) => o.id === id);
  const hasObjects = (): boolean => (store.getSchema().canvasObjects?.length ?? 0) > 0;

  /** 지금 미리보기를 입힌 메모·도형 외곽(끌기·크기 바꾸기 중). 없으면 undefined(모델 값) */
  const previewBox = (id: string): TargetBox | undefined => {
    if (!dragMoves?.has(id) && resizing?.id !== id) return undefined;
    const o = objectById(id);
    if (!o || (o.kind !== 'note' && o.kind !== 'shape')) return undefined;
    const r =
      resizing?.id === id ? resizing.rect : objectRect(o, data.textWidth, dragMoves?.get(id));
    return { ...r, shape: o.kind === 'shape' ? (o.shape ?? 'rect') : 'rect' };
  };
  /** 선 끝 대상 외곽(그린 테이블 + 이 탭 메모·도형, 끌기 미리보기 반영) */
  const lineBoxes = (): TargetBoxOf => lineTargetBoxes(data, previewBox);
  const lineHit = (): LineHitContext => ({ boxOf: lineBoxes(), zoom: host.getViewport().zoom });
  /** 선의 지금 미리보기(끌기 이동·끝 손잡이 끌기) */
  const linePreview = (o: CanvasLineObject): CanvasPreview | undefined => {
    const move = dragMoves?.get(o.id);
    let ends: { from: CanvasLineEnd; to: CanvasLineEnd } | null = move
      ? shiftLineEnds(o, move.x, move.y)
      : null;
    const e = lineEndDrag;
    if (e?.id === o.id) ends = { ...(ends ?? { from: o.from, to: o.to }), [e.end]: e.value };
    return ends ?? undefined;
  };
  /** 월드 점 아래 선 끝 대상 ID(이 탭 메모·도형 → 그린 테이블). 없으면 null */
  const lineTargetAt = (w: { x: number; y: number }): string | null => {
    const o = lineTargetObjectAt(store.getSchema(), areaId(), w.x, w.y, data.textWidth);
    if (o) return o.id;
    const hit = hitTest(index, w.x, w.y, host.getViewport().zoom);
    return hit?.kind === 'table' || hit?.kind === 'column' ? hit.tableId : null;
  };
  /** 월드 점의 선 끝: 대상 위면 붙은 끝, 아니면 자유 끝(정수 자리) */
  const lineEndAtPoint = (w: { x: number; y: number }, target: string | null): CanvasLineEnd =>
    target !== null ? { ref: target } : { x: Math.round(w.x), y: Math.round(w.y) };

  const setCursor = (next: string): void => {
    if (next === cursor) return;
    cursor = next;
    host.setCursor?.(next);
  };
  /** 지금 도구의 커서: 손바닥 grab(끄는 중 grabbing), 그 밖 도구 crosshair, 고르기는 기본 */
  const toolCursor = (): string =>
    tool === 'hand'
      ? state.mode === 'panning'
        ? 'grabbing'
        : 'grab'
      : tool === 'select'
        ? ''
        : 'crosshair';

  /** 장면 미리보기를 지금 끌기·크기 바꾸기·글 편집에 맞춘다 */
  const syncPreview = (): void => {
    const scene = host.canvas;
    if (!scene) return;
    const map = new Map<string, CanvasPreview>();
    if (dragMoves) {
      for (const [id, p] of dragMoves) {
        const o = objectById(id);
        map.set(id, o && isLineObject(o) ? (linePreview(o) ?? {}) : { x: p.x, y: p.y });
      }
    }
    if (lineEndDrag) {
      const o = objectById(lineEndDrag.id);
      if (o && isLineObject(o)) map.set(o.id, linePreview(o) ?? {});
    }
    // 선 도구 끌기 미리보기: 모델에 없는 선 하나를 장면에 더한다(M6)
    scene.setGhost(
      creating?.moved && tool === 'line' && lineFrom
        ? newCanvasLine(
            '#line-draft',
            lineFrom,
            lineEndAtPoint(creating.current, snap),
            areaId(),
            lineStyle,
          )
        : null,
    );
    if (resizing) {
      const { x, y, w, h } = resizing.rect;
      map.set(resizing.id, resizing.kind === 'text' ? { x, w } : { x, y, w, h });
    }
    if (editingObject !== null) {
      map.set(editingObject, { ...map.get(editingObject), hideText: true });
    }
    scene.setPreview(map.size > 0 ? map : null);
    syncRaise();
    host.invalidate();
  };
  const onDragPreview = (moves: Map<string, { x: number; y: number }> | null): void => {
    dragMoves = moves;
    syncPreview();
  };

  /** 고른 물건 가운데 지금 탭에 보이는 것(잠긴 것 포함, 배열 차례) */
  const selectedObjects = (): CanvasObject[] => {
    const ids = new Set(
      selection
        .items()
        .filter((e) => e.kind === 'canvasObject')
        .map((e) => e.id),
    );
    return ids.size === 0
      ? []
      : visibleObjects(store.getSchema(), areaId()).filter((o) => ids.has(o.id));
  };
  /** 끌기·방향키로 함께 옮길 물건(잠긴 물건은 빠진다, design.md §4.5) */
  const objectStarts = () =>
    readOnly
      ? []
      : selectedObjects()
          .filter((o) => !o.locked)
          .map((o) =>
            isLineObject(o)
              ? { id: o.id, x: 0, y: 0, ends: { from: o.from, to: o.to } }
              : { id: o.id, x: o.x, y: o.y },
          );
  /** 그릴 사각형(끌기·크기 바꾸기 미리보기 반영). 선은 그린 토막의 경계 상자 */
  const shownRect = (o: CanvasObject): Rect => {
    if (isLineObject(o)) return objectRect(o, data.textWidth, linePreview(o), lineBoxes());
    if (resizing?.id === o.id) {
      const r = resizing.rect;
      return o.kind === 'text' ? objectRect(o, data.textWidth, { x: r.x, w: r.w }) : r;
    }
    return objectRect(o, data.textWidth, dragMoves?.get(o.id));
  };

  /** 판정 1·2(design.md §4.2): 고른 물건의 손잡이 → 앞 층 물건(배열 역순). 물건 없는 문서는 바로 null */
  const frontObjectTarget = (p: Point): PointerTarget | null => {
    if (!hasObjects()) return null;
    const v = host.getViewport();
    const w = screenToWorld(v, p.x, p.y);
    if (!readOnly && tool === 'select') {
      for (const o of selectedObjects()) {
        if (isLineObject(o)) {
          // 고른 선의 끝 손잡이(M6): 끌면 그 끝을 다른 대상에 붙이거나 떼어 자유 끝으로
          const s = lineOf(o, lineBoxes());
          const end = s && lineEndAt(o, s, v.zoom, w.x, w.y);
          if (end) return { kind: 'canvasHandle', objectId: o.id, handle: end };
          continue;
        }
        const h = objectHandleAt(o, objectRect(o, data.textWidth), v.zoom, w.x, w.y);
        if (h) return { kind: 'canvasHandle', objectId: o.id, handle: h };
      }
    }
    const hit = objectAt(
      store.getSchema(),
      areaId(),
      'front',
      w.x,
      w.y,
      data.textWidth,
      raisedObject(),
      lineHit(),
    );
    return hit ? { kind: 'canvasObject', objectId: hit.id } : null;
  };
  /** 판정 4: 뒤 층 물건(그룹 상자 다음, 빈 곳 앞) */
  const backObjectTarget = (p: Point): PointerTarget | null => {
    if (!hasObjects()) return null;
    const w = world(p);
    const hit = objectAt(
      store.getSchema(),
      areaId(),
      'back',
      w.x,
      w.y,
      data.textWidth,
      raisedObject(),
      lineHit(),
    );
    return hit ? { kind: 'canvasObject', objectId: hit.id } : null;
  };

  /** 편집 도구를 바꾼다(읽기 전용은 늘 고르기). 진행 중인 만들기·관계 고르기는 버린다 */
  const setTool = (next: Tool): boolean => {
    if (readOnly) return false;
    if (next === tool) return true;
    tool = next;
    relParent = null;
    if (creating) {
      creating = null;
      lineFrom = null;
      snap = null;
      syncPreview();
    }
    setCursor(toolCursor());
    host.toolChanged?.(next);
    host.invalidate();
    return true;
  };

  /** 글 편집 칸 요청(읽기 전용이면 없음) */
  const editObject = (id: string, source: 'keyboard' | 'pointer'): boolean => {
    const o = objectById(id);
    // 선에는 글이 없다(M6)
    if (readOnly || !o || isLineObject(o)) return false;
    host.editRequest?.({ type: 'canvasText', objectId: id, source });
    return true;
  };

  /** 만든 요소를 고르고 초점을 준다(키보드 초점 표시는 켜지 않는다) */
  const selectCreated = (id: string): void => {
    const next = resolveFocus(store.getSchema(), id);
    if (next) moveFocus(next, true, false);
  };

  /** 만들기 도구로 물건 하나(design.md §4.1): 명령 하나 → 고르기 도구로 → 고르고 초점 → 글 편집 칸 */
  const createObject = (kind: CanvasBoxKind, r: Rect): void => {
    const id = freeId(store.getSchema(), kind);
    const result = run({
      type: 'addCanvasObject',
      object: newCanvasObject(kind, id, r, areaId(), shapeKind),
    });
    setTool('select');
    if (!result.ok) return;
    selectCreated(id);
    editObject(id, 'pointer');
  };

  /** 테이블 도구: 누른 점이 새 테이블의 왼쪽 위(addTableCommand의 at = 왼쪽 위 + (100, 40)) */
  const createTable = (at: { x: number; y: number }): void => {
    const result = run(
      addTableCommand(store.getSchema(), { x: at.x + 100, y: at.y + 40 }, areaId()),
    );
    setTool('select');
    const id = result.ok ? result.event?.tables.added[0] : undefined;
    if (id !== undefined) selectCreated(id);
  };

  /** 관계 도구의 테이블 고르기(design.md §4.4): 첫 번째는 부모, 두 번째에서 관계 하나(같은 테이블이면 자기 참조) */
  const pickRelTable = (tableId: string): void => {
    if (relParent === null || relArea !== areaId() || !tableRectOf(relParent)) {
      relParent = tableId;
      relArea = areaId();
      host.invalidate();
      return;
    }
    const parent = relParent;
    relParent = null;
    host.invalidate();
    const plan = connectCommand(
      store.getSchema(),
      parent,
      { kind: 'table', tableId },
      true,
      CONNECT_PRESETS[connectPreset],
    );
    if (!plan.command) {
      if (plan.rejection) reject(plan.rejection.message);
      return;
    }
    const result = run(plan.command);
    setTool('select');
    const id = result.ok ? result.event?.relationships.added[0] : undefined;
    if (id !== undefined) selectCreated(id);
  };

  /** 도구 누름(만들기·테이블·관계·선). 처리했으면 true */
  const toolPress = (p: Point): boolean => {
    if (readOnly || tool === 'select' || tool === 'hand') return false;
    if (tool === 'relationship') {
      // 빈 곳·물건 누름은 아무것도 하지 않는다
      const w = world(p);
      const hit = hitTest(index, w.x, w.y, host.getViewport().zoom);
      const tableId = hit?.kind === 'table' || hit?.kind === 'column' ? hit.tableId : null;
      if (tableId !== null) pickRelTable(tableId);
      return true;
    }
    const w = world(p);
    creating = { origin: p, start: w, current: w, moved: false };
    // 선 도구(M6): 누른 점이 시작 끝(대상 위면 붙은 끝)
    if (tool === 'line') {
      lineFrom = lineEndAtPoint(w, lineTargetAt(w));
      snap = null;
    }
    return true;
  };
  /** 선 도구 끌기 중: 놓을 대상(붙임 강조)과 미리보기 선 */
  const moveLineDraft = (): void => {
    if (!creating || tool !== 'line') return;
    const target = lineTargetAt(creating.current);
    snap = target !== null && target !== lineEndRef(lineFrom ?? { x: 0, y: 0 }) ? target : null;
    syncPreview();
  };
  /** 선 도구 놓음(M6): 끌었으면 놓은 점(대상 위면 붙은 끝), 끌지 않았으면 오른쪽으로 기본 길이. 명령 하나 → 고르기 도구로 → 고르고 초점 */
  const createLine = (c: NonNullable<typeof creating>): void => {
    const from = lineFrom;
    lineFrom = null;
    const target = snap;
    snap = null;
    syncPreview();
    if (!from) return;
    const to: CanvasLineEnd = c.moved
      ? lineEndAtPoint(c.current, target)
      : { x: Math.round(c.start.x) + DEFAULT_LINE_LENGTH, y: Math.round(c.start.y) };
    const id = freeId(store.getSchema(), 'line');
    const result = run({
      type: 'addCanvasObject',
      object: newCanvasLine(id, from, to, areaId(), lineStyle),
    });
    setTool('select');
    if (result.ok) selectCreated(id);
  };
  const finishCreate = (): void => {
    const c = creating;
    creating = null;
    host.invalidate();
    if (c && tool === 'line' && !readOnly) {
      createLine(c);
      return;
    }
    if (!c || readOnly) return;
    if (tool === 'table') {
      createTable(c.moved ? dragRect(c.start, c.current) : c.start);
      return;
    }
    const kind = CREATE_KIND[tool];
    if (!kind) return;
    const size = DEFAULT_SIZE[kind];
    const r = c.moved
      ? dragRect(c.start, c.current)
      : { x: Math.round(c.start.x), y: Math.round(c.start.y), w: size.w, h: size.h };
    createObject(kind, r);
  };

  /** 손잡이 크기 바꾸기 시작(잠긴 물건은 손잡이가 없다) */
  const startResize = (objectId: string, handle: HandleName, origin: Point): void => {
    const o = objectById(objectId);
    if (!o || o.locked || readOnly) return;
    const start = objectRect(o, data.textWidth);
    resizing = { id: o.id, kind: o.kind, handle, start, origin: world(origin), rect: start };
    syncPreview();
  };
  const moveResize = (p: Point): void => {
    if (!resizing) return;
    const w = world(p);
    const { start, handle, origin } = resizing;
    resizing.rect = resizedRect(start, handle, w.x - origin.x, w.y - origin.y);
    syncPreview();
  };
  /** 크기 바꾸기 끝: 바뀌었으면 updateCanvasObject 하나(글자는 x·폭만) */
  const endResize = (commit: boolean): void => {
    const r = resizing;
    resizing = null;
    syncPreview();
    if (!r || !commit) return;
    const { start: s, rect: n } = r;
    if (n.x === s.x && n.y === s.y && n.w === s.w && n.h === s.h) return;
    run({
      type: 'updateCanvasObject',
      objectId: r.id,
      set: r.kind === 'text' ? { x: n.x, w: n.w } : { x: n.x, y: n.y, w: n.w, h: n.h },
    });
  };

  /** 선 끝 손잡이 끌기 시작(M6, 잠긴 선은 손잡이가 없다) */
  const startEndDrag = (objectId: string, end: 'from' | 'to'): void => {
    const o = objectById(objectId);
    if (!o || !isLineObject(o) || o.locked || readOnly) return;
    lineEndDrag = { id: o.id, end, value: o[end] };
    snap = null;
    syncPreview();
  };
  /** 끝을 지금 점으로: 대상 위면 붙은 끝(다른 끝과 같은 대상은 붙이지 않는다), 아니면 자유 끝 */
  const moveEndDrag = (p: Point): void => {
    const d = lineEndDrag;
    const o = d && objectById(d.id);
    if (!d || !o || !isLineObject(o)) return;
    const w = world(p);
    const target = lineTargetAt(w);
    const other = lineEndRef(o[d.end === 'from' ? 'to' : 'from']);
    snap = target !== null && target !== other ? target : null;
    d.value = lineEndAtPoint(w, snap);
    syncPreview();
  };
  /** 끝 손잡이 끌기 끝: 바뀌었으면 updateCanvasObject 하나 */
  const finishEndDrag = (commit: boolean): void => {
    const d = lineEndDrag;
    lineEndDrag = null;
    snap = null;
    syncPreview();
    const o = d && objectById(d.id);
    if (!commit || !d || !o || !isLineObject(o)) return;
    const before = o[d.end];
    const same =
      'ref' in before && 'ref' in d.value
        ? before.ref === d.value.ref
        : 'x' in before && 'x' in d.value && before.x === d.value.x && before.y === d.value.y;
    if (same) return;
    run({ type: 'updateCanvasObject', objectId: o.id, set: { [d.end]: d.value } });
  };

  /** Tab 순서의 물건 정지점: 기존 정지점 뒤, 뒤 층 → 앞 층, 배열 차례(design.md §4.6) */
  const objectStops = (): FocusValue[] => {
    if (!hasObjects()) return [];
    const list = visibleObjects(store.getSchema(), areaId());
    return [
      ...list.filter((o) => canvasLayerOf(o) === 'back'),
      ...list.filter((o) => canvasLayerOf(o) === 'front'),
    ].map((o) => objectFocus(o.id));
  };

  /** 영역 선택 안의 물건(잠긴 물건 제외, 테이블과 같은 겹침·포함 규칙) */
  const marqueeObjects = (rect: ViewRect): SelectedElement[] => {
    if (!hasObjects()) return [];
    const contain = options.marqueeMode === 'contain';
    const out: SelectedElement[] = [];
    const boxOf = lineBoxes();
    for (const o of visibleObjects(store.getSchema(), areaId())) {
      if (o.locked) continue;
      const r = objectRect(o, data.textWidth, undefined, boxOf);
      const hit = contain
        ? r.x >= rect.minX && r.y >= rect.minY && r.x + r.w <= rect.maxX && r.y + r.h <= rect.maxY
        : r.x <= rect.maxX && r.y <= rect.maxY && r.x + r.w >= rect.minX && r.y + r.h >= rect.minY;
      if (hit) out.push({ kind: 'canvasObject', id: o.id });
    }
    return out;
  };

  /** 사각형 r 안쪽 굵기 t의 고리(색 지정) */
  const outline = (r: Rect, t: number, color: [number, number, number, number]): OverlayRect[] => [
    { x: r.x, y: r.y, w: r.w, h: t, color },
    { x: r.x, y: r.y + r.h - t, w: r.w, h: t, color },
    { x: r.x, y: r.y + t, w: t, h: r.h - 2 * t, color },
    { x: r.x + r.w - t, y: r.y + t, w: t, h: r.h - 2 * t, color },
  ];

  /** 물건 겹침 사각형: 선택 테두리·손잡이, 키보드 초점 고리, 만들기 미리보기, 관계 도구의 부모 강조 */
  const objectOverlay = (px: number): OverlayRect[] => {
    const out: OverlayRect[] = [];
    const line = selectionLine(data);
    const zoom = 1 / px;
    for (const o of selectedObjects()) {
      if (isLineObject(o)) {
        // 고른 선(M6): 선 자체는 장면이 강조해 그리고, 여기서는 두 끝 손잡이만 그린다
        const s = readOnly || tool !== 'select' ? null : lineOf(o, lineBoxes(), linePreview(o));
        if (s)
          for (const { rect } of lineEndHandles(o, s, zoom)) out.push({ ...rect, color: line });
        continue;
      }
      const r = shownRect(o);
      out.push(...outline(r, px, line));
      if (readOnly || tool !== 'select') continue;
      for (const { rect } of objectHandles(o, r, zoom)) out.push({ ...rect, color: line });
    }
    // 선 끝을 붙일 대상 강조(선 도구 끌기·끝 손잡이 끌기)
    if (snap !== null) {
      const b = lineBoxes()(snap);
      if (b) out.push(...outline(b, 2 * px, line));
    }
    if (focusShown() && focus?.kind === 'canvasObject') {
      const o = objectById(focus.id);
      const r = o && (o.area ?? null) === areaId() ? shownRect(o) : null;
      if (r) {
        const g = 3 * px;
        out.push(
          ...outline(
            { x: r.x - g, y: r.y - g, w: r.w + 2 * g, h: r.h + 2 * g },
            2 * px,
            focusLine(data),
          ),
        );
      }
    }
    if (creating?.moved && tool !== 'line') {
      const r = dragRect(creating.start, creating.current);
      out.push(...outline(r, px, line));
    }
    if (relParent !== null) {
      const r = relArea === areaId() ? tableRectOf(relParent) : null;
      if (r) out.push(...outline(r, 2 * px, line));
    }
    return out;
  };

  /** 그리는 테이블의 사각형. 주제 영역 필터로 숨긴 테이블은 없음(Tab 순서에서 빠짐, M6a T-051) */
  const tableRectOf = (id: string): Rect | null => {
    const i = data.tables.indexOf(id);
    if (i < 0 || isHidden(data.tables.flags.array[i] as number)) return null;
    return data.tables.rect(i);
  };

  /** 그려진 그룹 상자 사각형(숨긴 그룹이면 null) */
  const groupRectOf = (id: string): Rect | null => {
    const g = data.groups.indexOf(id);
    if (g < 0 || isHidden(data.groups.flags.array[g] as number)) return null;
    return data.groups.rect(g);
  };
  /**
   * 화면 점이 그 그룹 접기 표시의 누름 자리(표시 가운데에서 사방 12, 표시와 같은 비율) 안인가. 제목을 그리지 않는 배율이면 누름 자리가 없다
   * (SPEC-EDIT-001 design.md §2.1)
   */
  const triangleAt = (groupId: string, p: Point): boolean => {
    const r = groupRectOf(groupId);
    const v = host.getViewport();
    const at = r && data.titleLayout(data.groups.indexOf(groupId), v.zoom);
    if (!r || !at) return false;
    const w = screenToWorld(v, p.x, p.y);
    const reach = 12 * at.scale;
    return Math.abs(w.x - r.x - at.chevronX) < reach && Math.abs(w.y - r.y - at.centerY) < reach;
  };

  /** 초점 요소가 화면 밖이면 화면 안으로 옮긴다(design.md §6.3) */
  const scrollIntoView = (f: FocusValue): void => {
    const v = host.getViewport();
    // 칸 수준은 칸 사각형(가상 칸이면 테이블 밖의 그 자리)이 보이게 옮긴다(SPEC-UI-003 design.md §2.1·§3.1)
    const r =
      (f.level === 'cell' && f.field !== undefined
        ? cellRect(data, v.zoom, f.tableId as string, f.id, f.field, readOnly)
        : null) ?? elementRect(data, selectedOfFocus(f));
    if (!r) return;
    const { width, height } = host.size();
    const { top, bottom } = host.visibleBand?.() ?? { top: 0, bottom: height };
    const margin = SCROLL_MARGIN_PX / v.zoom;
    const x = scrollAxis(r.x, r.w, v.x, width / v.zoom, margin);
    // 마지막 컬럼이면 그 아래 "컬럼 추가" 줄까지 보이게 한다(이어서 더할 때)
    const table = !readOnly && f.kind === 'column' ? tableRectOf(f.tableId as string) : null;
    const last = table !== null && table.y + table.h - (r.y + r.h) < ROW_HEIGHT;
    const h = last ? r.h + ROW_HEIGHT : r.h;
    const inset = top / v.zoom;
    const y = scrollAxis(r.y, h, v.y + inset, (bottom - top) / v.zoom, margin) - inset;
    if (x !== v.x || y !== v.y) host.setViewport({ x, y, zoom: v.zoom });
  };

  /** 초점을 옮긴다. select면 선택도 그 요소로(키보드), notifyAlways면 같은 값이어도 알린다(setFocus) */
  const moveFocus = (next: FocusValue, select: boolean, notifyAlways: boolean): void => {
    const changed = !sameFocus(focus, next);
    focus = next;
    if (select) {
      selection.replace([selectedOfFocus(next)]);
      syncSelection();
      // 키보드로 선택된 테이블(Tab·Enter·Escape)을 올린다. setFocus(선택 없음)는 올리지 않는다
      raise(selection.items());
    } else syncRowMarks();
    syncFocusMark();
    if (changed || notifyAlways) host.focusChanged?.(next);
    scrollIntoView(next);
    host.invalidate();
  };

  /** 키보드 초점 이동: 초점 요소를 단독 선택한다. 이미 고른 같은 컬럼 안의 이동은 선택을 바꾸지 않는다(SPEC-UI-003 design.md §2.3) */
  const keyFocus = (next: FocusValue): void => {
    keyboardMode = true;
    const sameColumn = next.kind === 'column' && focus?.kind === 'column' && next.id === focus.id;
    moveFocus(next, !(sameColumn && selection.has(selectedOfFocus(next))), false);
  };

  /** 테이블 안 방향키. 움직일 곳이 없어도 컬럼·칸에서는 처리한 키다(화면 스크롤을 막는다). 관계·추가 자리의 ←/→는 처리하지 않는다 */
  const arrowInside = (action: KeyAction): boolean => {
    const direction = ARROWS[action];
    const at = focus as FocusValue;
    if (!direction || at.kind === 'relationship') return false;
    if (at.kind === 'addRow' && (direction === 'left' || direction === 'right')) return false;
    const next = arrowMove(at, direction, scope, addRowFrom);
    if (next.type === 'move') {
      if (next.focus.kind === 'addRow') addRowFrom = at.field ?? null;
      keyFocus(next.focus);
    }
    return true;
  };

  /** 초점 컬럼의 테이블과 컬럼 */
  const ownerOf = (at: FocusValue): { table: Table; column: Column } | null => {
    const table = store.getSchema().tables.find((t) => t.id === at.tableId);
    const column = table?.columns.find((c) => c.id === at.id);
    return table && column ? { table, column } : null;
  };
  const setColumn = (at: FocusValue, set: ColumnPatch): void => {
    run({ type: 'updateColumn', tableId: at.tableId as string, columnId: at.id, set });
  };

  /** 포인터로 정한 초점: 화면을 옮기지 않는다(SPEC-UI-003 design.md §5) */
  const pointerFocus = (next: FocusValue): void => replaceFocus(next);
  /** 초점 값만 바꾼다(선택·화면 그대로). 바뀌었을 때만 알린다 */
  const replaceFocus = (next: FocusValue | null): void => {
    if (sameFocus(focus, next)) return;
    focus = next;
    syncRowMarks();
    syncFocusMark();
    host.focusChanged?.(next);
    host.invalidate();
  };

  // @MX:NOTE: [AUTO] 포인터 판정 순서(SPEC-UI-003 design.md §5): 재연결 손잡이 → 연결·순서 구역 → 칸. 연결·순서 구역을 문턱 전에 놓으면
  // 구역 동작 없이 칸 누름이라(pointerUp) 여기서 칸 초점이 정해진다. 구역 동작은 문턱을 넘은 뒤에만 시작한다. startColumnReorder로 시작한 끌기는 칸 누름이 아니다
  /**
   * 문턱 전에 놓은 왼쪽 누름의 초점(design.md §5): 컬럼 칸이면 그 칸, 머리·빈 곳이면 테이블 안 초점을 테이블 수준으로.
   * Shift·Ctrl·Cmd 누름과 그 밖의 대상은 초점을 바꾸지 않는다
   */
  const focusAfterClick = (target: PointerTarget, at: Point): void => {
    if (target.kind === 'column') {
      const i = data.tables.indexOf(target.tableId);
      const layout = i < 0 ? undefined : data.layoutAt(i);
      const field = layout ? cellFieldAt(layout, world(at).x - data.tables.rect(i).x) : null;
      if (field !== null && scope.cellsOf(target.tableId, target.columnId).includes(field)) {
        pointerFocus(cellFocus(target.columnId, target.tableId, field));
      }
    } else if ((target.kind === 'table' || target.kind === 'empty') && focus?.tableId) {
      pointerFocus(tableFocus(focus.tableId));
    } else if (target.kind === 'canvasObject' || target.kind === 'canvasHandle') {
      // 누른 물건에 초점(Enter 편집·Delete의 대상, SPEC-CANVAS-001 §4.6)
      pointerFocus(objectFocus(target.objectId));
    } else if (focus?.kind === 'canvasObject') replaceFocus(null);
  };

  /**
   * 칸 켜고 끄기(키·NN): updateColumn 하나. PK를 켤 때는 같은 명령에 NOT NULL을 넣고, 끌 때는 primaryKey만 바꾼다
   * (SPEC-UI-003 design.md §2.4, 사용자 결정 2026-11-24). FK 카디널리티 동기화는 모델 규칙을 따른다
   */
  const toggleCell = (at: FocusValue): void => {
    const column = ownerOf(at)?.column;
    if (column) {
      setColumn(
        at,
        at.field !== 'key'
          ? { nullable: !column.nullable }
          : column.primaryKey
            ? { primaryKey: false }
            : { primaryKey: true, nullable: false },
      );
    }
  };

  /** 칸 실행(Enter·F2·글자·두 번 누름): 키·NN은 켜고 끄기, 그 밖은 편집 요청 하나. 읽기 전용이면 처리하지 않는다 */
  const activateCell = (
    at: FocusValue,
    seed: string | null,
    source: 'keyboard' | 'pointer',
  ): boolean => {
    if (readOnly) return false;
    const { field } = at;
    if (field === 'key' || field === 'nn') toggleCell(at);
    else if (field !== undefined) {
      host.editRequest?.({
        type: 'cell',
        tableId: at.tableId as string,
        columnId: at.id,
        field,
        seed,
        source,
      });
    }
    return true;
  };

  /** Mod+Enter의 새 컬럼 위치(SPEC-UI-003 design.md §3.3): 초점 컬럼 바로 아래. 키 컬럼이면 키 영역 바로 아래 */
  const insertIndex = (at: FocusValue): number | null => {
    const owner = ownerOf(at);
    if (!owner) return null;
    const { table, column } = owner;
    if (!column.primaryKey) return table.columns.indexOf(column) + 1;
    const below = displayOrder(table).find((c) => !c.primaryKey);
    return below ? table.columns.indexOf(below) : table.columns.length;
  };

  /** Alt+↑/↓: 같은 영역 안에서 한 칸. 영역 끝이면 명령이 없다 */
  const moveColumnBy = (at: FocusValue, delta: number): void => {
    const table = ownerOf(at)?.table;
    if (!table) return;
    const command = reorderCommand(
      store.getSchema(),
      { kind: 'column', tableId: table.id, columnId: at.id, zone: 'body' },
      displayOrder(table).findIndex((c) => c.id === at.id) + delta,
    );
    if (command) run(command);
  };

  /** 칸 수준의 Delete: 기본값·설명 칸은 값 지우기, 그 밖의 칸은 아무것도 하지 않는다 */
  const clearCell = (at: FocusValue): void => {
    const key = at.field === 'default' ? 'defaultValue' : at.field === 'comment' ? 'comment' : null;
    if (key !== null && ownerOf(at)?.column[key] !== undefined) setColumn(at, { [key]: undefined });
  };

  /** 줄·칸 수준의 컬럼 초점 */
  const columnFocus = (): FocusValue | null =>
    focus?.kind === 'column' && focus.level !== 'table' ? focus : null;

  // @MX:NOTE: [AUTO] 칸 초점 정리 규칙(SPEC-UI-003 design.md §2.2): 보기 변경으로 칸이 사라지면 이름 칸, 칸을 그리지 않는 단계면 줄 수준. 알림은 바뀔 때 한 번
  const refreshFocus = (): void => {
    if (!focus) return;
    let next = resolveFocus(store.getSchema(), focus, scope);
    if (
      next?.level === 'inner' &&
      focus.level === 'cell' &&
      scope.cellsOf(next.tableId as string, next.id).includes('name')
    ) {
      next = cellFocus(next.id, next.tableId as string, 'name');
    }
    // 접혀 숨은 요소에 있던 초점은 그 접힌 그룹으로 간다(SPEC-EDIT-001 REQ-EDIT-003)
    replaceFocus(concealedFocus(next, data.collapsedGroupOf));
  };

  /** 키보드 메뉴 요청: 초점 요소(선택 불변)와 그 사각형 가운데(화면). 초점이 없거나 사각형이 없으면 캔버스 가운데 */
  const keyboardMenu = (): void => {
    const r = focus ? elementRect(data, selectedOfFocus(focus)) : null;
    const { width, height } = host.size();
    const at = r ? toScreen(r) : null;
    const x = at ? at.x + at.w / 2 : width / 2;
    const y = at ? at.y + at.h / 2 : height / 2;
    host.contextMenu?.({ id: focus?.id ?? null, x, y, source: 'keyboard' });
  };

  /** 이동이 아닌 키 지도 동작 하나. 처리했으면 true(호출하는 쪽이 기본 동작을 막는다) */
  const runAction = (action: KeyAction): boolean => {
    const schema = store.getSchema();
    switch (action) {
      // 메뉴·키보드 목록(SPEC-REL-001 REQ-REL-016·017, design.md §9.5)
      case 'contextMenu':
        keyboardMenu();
        return true;
      case 'connect': {
        // 고른 테이블 하나(마우스로 고르면 초점이 따라오지 않는다), 없으면 테이블 수준 초점. 읽기 전용이면 목록을 열지 않는다(REQ-REL-019)
        const items = selection.items();
        const only = items.length === 1 ? items[0] : undefined;
        const at = only?.kind === 'table' ? only : focus;
        if (readOnly || at?.kind !== 'table') return false;
        host.connectRequest?.(at.id);
        return true;
      }
      case 'delete':
        if (readOnly) return false;
        // 추가 자리의 선택은 테이블이지만 지우지 않는다. 칸 수준은 그 칸의 값만 지운다(SPEC-UI-003 design.md §2.3)
        if (focus?.kind === 'addRow') return true;
        if (focus?.level === 'cell') {
          clearCell(focus);
          return true;
        }
        return deleteSelection();
      case 'editCell':
        return focus?.level === 'cell' && activateCell(focus, null, 'keyboard');
      case 'insertColumn': {
        const at = columnFocus();
        const index = at && !readOnly ? insertIndex(at) : null;
        if (!at || index === null) return false;
        host.editRequest?.({ type: 'addColumn', tableId: at.tableId as string, index });
        return true;
      }
      case 'moveColumnUp':
      case 'moveColumnDown': {
        const at = columnFocus();
        if (!at || readOnly) return false;
        moveColumnBy(at, action === 'moveColumnUp' ? -1 : 1);
        return true;
      }
      case 'undo':
        if (readOnly) return false;
        store.undo();
        return true;
      case 'redo':
        if (readOnly) return false;
        store.redo();
        return true;
      case 'selectAll':
        // 사용자 결정(2026-11-09) "보이는 것만 선택": 주제 영역 필터로 숨긴 테이블은 고르지 않는다(모델 순서)
        // 접힌 그룹의 숨은 소속 대신 그려진 접힌 그룹 상자를 고른다(SPEC-EDIT-001 REQ-EDIT-003)
        selection.replace([
          ...schema.tables
            .filter((t) => tableRectOf(t.id) !== null)
            .map((t) => ({ kind: 'table' as const, id: t.id })),
          ...schema.groups
            .filter((g) => isFoldedNow(schema, 'group', g) && groupRectOf(g.id) !== null)
            .map((g) => ({ kind: 'group' as const, id: g.id })),
          // 지금 탭에 보이는 잠기지 않은 물건(SPEC-CANVAS-001 §4.5)
          ...(hasObjects() ? visibleObjects(schema, areaId()) : [])
            .filter((o) => !o.locked)
            .map((o) => ({ kind: 'canvasObject' as const, id: o.id })),
        ]);
        syncSelection();
        // 모든 테이블을 지금 순서대로 올리므로 보이는 쌓기 순서는 그대로다(업로드 0)
        raise(selection.items());
        return true;
      case 'focusNext':
      case 'focusPrevious': {
        const next = tabMove(
          schema,
          [...tabStops(schema, tableRectOf, groupRectOf), ...objectStops()],
          focus,
          action === 'focusPrevious',
          (id) => data.collapsedGroupOf(id) === null,
        );
        // 밖으로: 기본 동작을 막지 않아 초점이 브라우저 탭 순서상 컨테이너 밖으로 나간다(선택·엔진 초점 유지)
        if (next.type === 'exit') return false;
        if (next.type === 'move') keyFocus(next.focus);
        return true;
      }
      case 'enter': {
        if (focus?.level === 'cell') return activateCell(focus, null, 'keyboard');
        // 관계 도구: 테이블 수준 초점에서 Enter는 부모·자식 고르기(키보드 경로 C, Tab, Enter, Tab, Enter)
        if (tool === 'relationship' && focus?.kind === 'table') {
          pickRelTable(focus.id);
          return true;
        }
        if (focus?.kind === 'canvasObject') return editObject(focus.id, 'keyboard');
        if (focus?.kind === 'addRow') {
          if (readOnly) return false;
          const count = schema.tables.find((t) => t.id === focus?.id)?.columns.length ?? 0;
          host.editRequest?.({ type: 'addColumn', tableId: focus.id, index: count });
          return true;
        }
        const next = enterMove(schema, focus, scope);
        if (next.type !== 'move') return false;
        addRowFrom = null;
        keyFocus(next.focus);
        return true;
      }
      case 'escape': {
        // 도구가 켜져 있으면 Esc는 도구 먼저: 관계 도구는 고른 부모를 먼저 버리고, 다음 Esc에 고르기 도구로
        if (tool !== 'select') {
          if (tool === 'relationship' && relParent !== null) {
            relParent = null;
            host.invalidate();
          } else setTool('select');
          return true;
        }
        const next = escapeMove(schema, focus);
        if (next.type === 'move') {
          keyFocus(next.focus);
          return true;
        }
        if (!selection.clear()) return false;
        syncSelection();
        return true;
      }
      case 'zoomIn':
      case 'zoomOut':
      case 'fitAll':
      case 'fitSelection':
        if (!host.viewAction) return false;
        host.viewAction(action);
        return true;
      // 컬럼 꾸밈(SPEC-STYLE-001 design.md §6.1·§6.7): 대상은 내장 UI 팝업과 같은 규칙. 읽기 전용·대상 없음이면 처리하지 않는다
      case 'toggleBold':
      case 'toggleItalic':
      case 'toggleUnderline':
      case 'toggleStrike':
      case 'openColumnStyle': {
        const picked = readOnly
          ? null
          : columnStyleTargets(
              schema,
              focus,
              selection.items().filter((e) => e.kind === 'column'),
            );
        if (!picked) return false;
        if (action !== 'openColumnStyle') {
          const command = toggleStyle(picked.targets, action.slice(6).toLowerCase() as StyleFlag);
          if (command) run(command);
          return true;
        }
        const { tableId, column } = picked.anchor;
        // 기준 컬럼의 이름 칸이 그려지지 않으면(중간·멀리 단계, 숨긴 테이블) 팝업 자리가 없다
        if (!cellRect(data, host.getViewport().zoom, tableId, column.id, 'name', readOnly)) {
          return false;
        }
        host.editRequest?.({
          type: 'columnStyle',
          tableId,
          columnId: column.id,
          source: 'keyboard',
        });
        return true;
      }
      // 편집 도구 글자 키(SPEC-CANVAS-001 §4.7): 테이블 수준 초점이나 초점 없음에서만. 읽기 전용이면 처리하지 않는다
      case 'toolSelect':
      case 'toolHand':
      case 'toolTable':
      case 'toolRelationship':
      case 'toolNote':
      case 'toolShape':
      case 'toolText':
      case 'toolLine':
        if (readOnly || (focus !== null && focus.level !== 'table')) return false;
        return setTool(TOOL_OF[action] as Tool);
      // 배치 키 셋(SPEC-LAYOUT-001 REQ-LAY-032): 공개 API relayout과 같은 동작. 읽기 전용이면 처리하지 않는다
      case 'layoutAll':
      case 'layoutSelection':
      case 'fixOverlaps':
        if (readOnly || !host.arrange) return false;
        host.arrange(
          action === 'layoutAll' ? 'all' : action === 'layoutSelection' ? 'selection' : 'overlaps',
        );
        return true;
      default:
        // 이동 동작은 keyDown이 keyMoveBy로 먼저 처리한다
        return false;
    }
  };

  /** 순서 변경 대상 위치의 명령(같은 위치면 null) */
  const reorderAt = (target: PointerTarget, p: Point): Command | null => {
    if (target.kind !== 'column') return null;
    const i = data.tables.indexOf(target.tableId);
    const table = i < 0 ? undefined : data.tableAt(i);
    if (!table) return null;
    const at = reorderIndex(data.tables.rect(i), data.rowColumns(i).length, world(p).y);
    return reorderCommand(store.getSchema(), target, at);
  };

  const apply = (effect: InputEffect): void => {
    switch (effect.type) {
      case 'press': {
        const element = elementOfTarget(effect.target);
        const wasSelected = element !== null && selection.has(element);
        addedOnPress = element !== null && applyPress(selection, element, effect.shift);
        syncSelection();
        // 누를 때 고른 테이블(컬럼이면 그 테이블, 그룹 상자면 그 그룹의 테이블)을 올린다(design.md §6.1).
        // Shift로 이미 선택한 요소를 누르면 놓을 때 빼므로 올리지 않는다. 관계는 올릴 테이블이 없다
        if (element !== null && !(effect.shift && wasSelected)) raise([element]);
        return;
      }
      case 'click':
        applyClick(selection, elementOfTarget(effect.target), effect.shift, addedOnPress);
        syncSelection();
        if (pressed?.plain) focusAfterClick(effect.target, pressed);
        return;
      case 'marquee':
        marquee = rectOf(world(effect.origin), world(effect.current));
        host.invalidate();
        return;
      case 'marqueeEnd': {
        const rect = rectOf(world(effect.origin), world(effect.current));
        marquee = null;
        applyMarquee(selection, marqueeTables(index, rect, options.marqueeMode), effect.additive);
        const objects = marqueeObjects(rect);
        if (objects.length > 0) selection.add(objects);
        syncSelection();
        raise(selection.items());
        host.invalidate();
        return;
      }
      case 'marqueeCancel':
        marquee = null;
        host.invalidate();
        return;
      case 'dragStart': {
        if (readOnly) return;
        // 물건 손잡이 끌기는 크기 바꾸기다(SPEC-CANVAS-001 §4.3)
        if (effect.target.kind === 'canvasHandle') {
          const { handle } = effect.target;
          if (handle === 'from' || handle === 'to') startEndDrag(effect.target.objectId, handle);
          else startResize(effect.target.objectId, handle, effect.origin);
          return;
        }
        const ids = tablesToDrag(store.getSchema(), selection.items());
        // 끌기 시작: 끄는 테이블 전체를 상대 순서대로 올린다(누를 때 이미 올랐으면 바뀌는 것이 없다, design.md §6.1)
        if (data.raiseTables(ids)) host.invalidate();
        const session = startDrag(store, data, ids, objectStarts(), onDragPreview);
        const moving = new Set(session.tableIds.map((id) => data.tables.indexOf(id)));
        index.hold(true);
        const fromTable = effect.target.kind === 'table' || effect.target.kind === 'column';
        drag = { session, start: world(effect.origin), moving, fromTable, drop: null };
        return;
      }
      case 'dragMove':
        if (lineEndDrag) moveEndDrag(effect.current);
        else if (resizing) moveResize(effect.current);
        else moveDrag(effect.current);
        return;
      case 'dragEnd':
        if (lineEndDrag) {
          moveEndDrag(effect.current);
          finishEndDrag(true);
          return;
        }
        if (resizing) {
          moveResize(effect.current);
          endResize(true);
          return;
        }
        moveDrag(effect.current);
        endDrag(true);
        return;
      case 'dragCancel':
        if (lineEndDrag) finishEndDrag(false);
        else if (resizing) endResize(false);
        else endDrag(false);
        return;
      case 'pan':
        host.setViewport(panBy(host.getViewport(), effect.dx, effect.dy));
        return;
      case 'connectEnd': {
        if (readOnly || !connect) return;
        updateConnect(effect.current);
        const { command } = connect.plan;
        if (!command) return;
        const result = run(command);
        // 재연결은 같은 관계 레코드를 고치므로 선택·초점이 그대로다(REQ-REL-015)
        if (connect.mode !== 'create') return;
        // 만든 뒤: 새 관계를 선택하고 키보드 초점을 그 관계로(SPEC-REL-001 REQ-REL-013, design.md §9.4)
        const id = result.ok ? result.event?.relationships.added[0] : undefined;
        const next = id === undefined ? null : resolveFocus(store.getSchema(), id);
        if (next) moveFocus(next, true, false);
        return;
      }
      case 'reorderEnd': {
        const command = readOnly ? null : reorderAt(effect.target, effect.current);
        if (command) run(command);
        return;
      }
    }
  };

  /** 연결 드래그 세션을 연다: 연결 손잡이면 만들기, 재연결 손잡이면 그 끝의 재연결 */
  const openConnect = (target: PointerTarget): ConnectSession | null => {
    const fresh = {
      left: false,
      drop: null,
      plan: { command: null, rejection: null },
      previewKey: null,
      segments: null,
      marksKey: null,
      reasonKey: null,
    };
    if (target.kind === 'connect') {
      if (target.preset !== undefined && isConnectPreset(target.preset)) {
        connectPreset = target.preset;
        host.connectPresetPicked?.(connectPreset);
        host.invalidate();
      }
      const i = data.tables.indexOf(target.tableId);
      return {
        mode: 'create',
        relationshipId: null,
        tableId: target.tableId,
        // 미리보기는 실제로 이어질 PK 행에서 나간다(PK가 없으면 헤더)
        anchorY: rowCenter(i, data.rowColumns(i).find((c) => c.primaryKey)?.id ?? ''),
        side: target.side,
        anchorX: null,
        movingTableId: null,
        segment: 0,
        ...fresh,
      };
    }
    if (target.kind !== 'reconnect') return null;
    const rel = store.getSchema().relationships.find((r) => r.id === target.relationshipId);
    const ends = rel ? data.edgeEnds(data.edges.slotOf(rel.id)) : undefined;
    if (!rel || !ends) return null;
    // 미리보기 시작점은 끌지 않는 끝이다: 자식 끝을 끌면 부모 끝, 부모 끝을 끌면 자식 끝
    const child = target.end === 'child';
    const fixed = child ? ends.parent : ends.child;
    return {
      mode: target.end,
      relationshipId: rel.id,
      tableId: child ? rel.parentTableId : rel.childTableId,
      anchorY: fixed.y,
      side: fixed.side > 0 ? 1 : -1,
      anchorX: fixed.x,
      movingTableId: child ? rel.childTableId : rel.parentTableId,
      segment: target.segment ?? 0,
      ...fresh,
    };
  };

  const feed = (event: InputEvent): void => {
    const before = state.mode;
    const out = transition(state, event, machine);
    state = out.state;
    const entered = before === 'idle';
    if (state.mode === 'connecting' && entered) connect = openConnect(state.target);
    // 문턱을 넘은 뒤의 움직임만 벗어났음·놓을 곳에 반영한다(문턱 안의 흔들림은 무시, U-B1)
    if (state.mode === 'connecting' && state.started) trackConnect(state.current);
    for (const effect of out.effects) apply(effect);
    if (state.mode !== 'connecting' && connect) {
      connect = null;
      if (data.setDropMarks(null)) host.invalidate();
    }
    // 연결 미리보기·순서 변경 표시선은 상태에서 그리므로 그 상태를 지나면 다시 그린다
    const preview = (mode: InputState['mode']): boolean =>
      mode === 'connecting' || mode === 'reordering';
    // 연결 손잡이와 접기 단추는 쉬는 동안에만 보이므로, 누름이 끝나 쉬는 상태로 돌아오면 다시 그린다
    const rested = handleTable !== null && !entered && state.mode === 'idle';
    if (preview(before) || preview(state.mode) || rested) host.invalidate();
  };

  // @MX:NOTE: [AUTO] 놓음을 잃은 누름 정리(SPEC-CANVAS-001 M5 보강). 웹뷰(VS Code)에서 pointerup이 오지 않으면 상태가 dragging에 남아
  // 버튼 없는 움직임이 물건·테이블을 끌고 다음 누름 자리에 놓았다. 버튼 없는 움직임·캡처 잃음·마우스 pointercancel·창 초점 잃음·새 누름은
  // 모두 마지막으로 본 점의 놓음으로 끝낸다(웹뷰가 놓음 대신 이것들을 보내 끌기가 제자리로 튀었다). 되돌리기는 Escape와 터치 취소만
  /** 진행 중인 마우스·펜 누름(만들기 포함)이 있는가 */
  const busy = (): boolean => creating !== null || state.mode !== 'idle';
  /** 받지 못한 놓음을 마지막으로 본 점에서 놓은 것으로 처리한다(버튼 없는 움직임이 온 점은 쓰지 않는다) */
  const releaseStale = (): void => {
    if (creating) {
      finishCreate();
      return;
    }
    if (state.mode === 'idle') return;
    feed({ type: 'up', point: state.current });
    pressed = null;
    if (tool === 'hand') setCursor(toolCursor());
  };
  /** 진행 중 누름을 취소한다(끌기는 제자리로, 만들기 미리보기는 지운다) */
  const loseStream = (): void => {
    if (creating) {
      creating = null;
      lineFrom = null;
      snap = null;
      syncPreview();
      host.invalidate();
    }
    feed({ type: 'cancel' });
    pressed = null;
    if (tool === 'hand') setCursor(toolCursor());
  };

  const touchOp = (input: PointerInput): void => {
    const op = touch.move(input.id, input.x, input.y);
    if (!op) return;
    let v = panBy(host.getViewport(), op.dx, op.dy);
    if (op.type === 'zoom') v = zoomAt(v, op.factor, op.cx, op.cy);
    host.setViewport(v);
  };

  /** 이 프레임의 연결 미리보기(월드 선분, 3선분 이하)·순서 변경 표시선 */
  const previewRects = (px: number): OverlayRect[] => {
    if (state.mode === 'connecting') {
      // 직교 선분이라 사각형 하나씩이다. 길이 0인 선분은 그리지 않는다
      return (connect?.segments ?? [])
        .filter((s) => s[0] !== s[2] || s[1] !== s[3])
        .map(([x0, y0, x1, y1]) => ({
          x: Math.min(x0, x1) - (y0 === y1 ? 0 : px / 2),
          y: Math.min(y0, y1) - (y0 === y1 ? px / 2 : 0),
          w: y0 === y1 ? Math.abs(x1 - x0) : px,
          h: y0 === y1 ? px : Math.abs(y1 - y0),
          color: selectionLine(data),
        }));
    }
    if (state.mode !== 'reordering' || state.target.kind !== 'column') return [];
    const target = state.target;
    const i = data.tables.indexOf(target.tableId);
    const table = i < 0 ? undefined : data.tableAt(i);
    if (!table) return [];
    const r = data.tables.rect(i);
    // 놓을 자리는 표시 순서로 정하고 끄는 컬럼이 속한 영역 안으로 제한한다(design.md §6.1)
    const move = reorderTarget(
      table,
      target.columnId,
      reorderIndex(r, data.rowColumns(i).length, world(state.current).y),
    );
    if (!move) return [];
    const { from, to } = move;
    const line = REORDER_LINE_PX * px;
    // 놓을 행의 안쪽에 그린다. 가장자리에 걸치면 맨 아래에서 선택 테두리와 겹쳐 보이지 않는다
    const top = r.y + HEADER_HEIGHT + to * ROW_HEIGHT;
    const y = to > from ? top + ROW_HEIGHT - line : top;
    return [{ x: r.x, y, w: r.w, h: line, color: focusLine(data) }];
  };

  /**
   * 연결·재연결 손잡이 표시: 판정 사각형 가운데에 HANDLE_DOT_PX 정사각형(오버레이는 모서리를 둥글리지 않는다).
   * 내장 UI가 연결 손잡이를 상자로 그리면(paintedHandles) 여기서는 재연결 손잡이만 그린다(2026-12-22)
   */
  const handleDots = (px: number): OverlayRect[] =>
    [...(paintedHandles ? [] : handles()), ...reconnectHandles(), ...laneHandles()].map(
      ({ rect }) => ({
        x: rect.x + rect.w / 2 - (HANDLE_DOT_PX * px) / 2,
        y: rect.y + rect.h / 2 - (HANDLE_DOT_PX * px) / 2,
        w: HANDLE_DOT_PX * px,
        h: HANDLE_DOT_PX * px,
        color: selectionLine(data),
      }),
    );

  /** 사각형 r 안쪽 굵기 t의 focus 색 고리(겹침 사각형 4개, 모서리 각짐) */
  const ringRects = (r: Rect, t: number): OverlayRect[] => {
    const color = focusLine(data);
    return [
      { x: r.x, y: r.y, w: r.w, h: t, color },
      { x: r.x, y: r.y + r.h - t, w: r.w, h: t, color },
      { x: r.x, y: r.y + t, w: t, h: r.h - 2 * t, color },
      { x: r.x + r.w - t, y: r.y + t, w: t, h: r.h - 2 * t, color },
    ];
  };

  /**
   * 칸 테두리(SPEC-UI-003 design.md §4.3): 고른 컬럼의 진짜 칸을 조금 넓힌 2 CSS px 고리(cell-ring.ts, 칸 편집기와 같은 자리). 없으면 사각형이 없어 그리기 호출도 늘지 않는다.
   * 색은 focus(SPEC-VIEW-001 design.md §7.2, 주황에서 바꿈)이고 포인터로 누른 칸도 보인다
   */
  const cellRing = (px: number): OverlayRect[] => {
    if (focus?.level !== 'cell' || !selection.has(selectedOfFocus(focus))) return [];
    const r = cellRect(
      data,
      host.getViewport().zoom,
      focus.tableId as string,
      focus.id,
      focus.field as CellField,
      readOnly,
    );
    if (!r || r.virtual) return [];
    const left = cellRingLeft(focus.field as CellField) * px;
    const top = CELL_RING_TOP * px;
    return ringRects(
      { x: r.x - left, y: r.y - top, w: r.w + left, h: r.h + top },
      CELL_RING_WIDTH * px,
    );
  };

  /**
   * 키보드 포커스 겹침 사각형(SPEC-VIEW-001 design.md §7.2): 컬럼 행(inner)은 행 둘레 2 CSS px 고리 4개,
   * 관계(inner)는 양 끝 손잡이와 같은 중심의 12 CSS px 빈 네모 두 개(8개). 테이블 고리는 상자 셰이더가 그린다(포커스 비트)
   */
  const focusRects = (px: number): OverlayRect[] => {
    if (!focusShown() || focus?.level !== 'inner') return [];
    if (focus.kind === 'relationship') {
      const half = FOCUS_SQUARE_PX / 2;
      return endHandles(focus.id).flatMap(({ rect: h }) =>
        ringRects(
          {
            x: h.x + h.w / 2 - half * px,
            y: h.y + h.h / 2 - half * px,
            w: FOCUS_SQUARE_PX * px,
            h: FOCUS_SQUARE_PX * px,
          },
          2 * px,
        ),
      );
    }
    if (focus.kind !== 'column') return [];
    const i = data.tables.indexOf(focus.tableId as string);
    const id = focus.id;
    const k = i < 0 || !shown(i) ? -1 : data.rowColumns(i).findIndex((c) => c.id === id);
    if (k < 0) return [];
    const r = data.tables.rect(i);
    return ringRects(
      { x: r.x, y: r.y + HEADER_HEIGHT + k * ROW_HEIGHT, w: r.w, h: ROW_HEIGHT },
      2 * px,
    );
  };

  return {
    selection,
    get state() {
      return state;
    },
    get guides() {
      return guides;
    },
    get marqueeRect() {
      return marquee;
    },
    get focus() {
      return focus;
    },
    get connectDrop() {
      if (!connect?.drop) return null;
      const { drop, plan } = connect;
      return {
        tableId: drop.tableId,
        columnId: drop.kind === 'row' ? drop.columnId : null,
        rejection: plan.rejection?.message ?? null,
      };
    },
    connectHandles: handles,
    foldButton,
    movingTables: () => drag !== null || keyMove !== null,
    fanTick(now) {
      if (!fan || fan.open || !paintedHandles || state.mode !== 'idle') return false;
      fan.since ??= now;
      fan.open = now - fan.since >= FAN_DELAY_MS;
      return !fan.open;
    },
    connectFan: () => ({
      preset: connectPreset,
      side: fanLayout()?.side ?? 1,
      chips: (fanLayout()?.chips ?? []).map((c) => ({
        ...c,
        hot: hotHandle === `${fan?.key}\u0000${c.preset}`,
      })),
    }),
    setHandlesPainted(on) {
      paintedHandles = on;
      host.invalidate();
    },
    reconnectHandles,
    laneHandles,
    doubleClick(point) {
      // 캔버스 물건 두 번 누름: 글 편집 칸(SPEC-CANVAS-001 §4.4). 판정 차례는 누름과 같다
      if (tool === 'select' && hasObjects()) {
        const t = targetAt(point);
        if (t.kind === 'canvasObject' || t.kind === 'canvasHandle') {
          editObject(t.objectId, 'pointer');
          return;
        }
      }
      const w = world(point);
      const h = reconnectHandleAt(w);
      const sides = data.view.relationshipSides;
      if (h && (h.end === 'lane' || sides)) {
        const rel = store.getSchema().relationships.find((r) => r.id === h.relationshipId);
        if (rel && hasRoutePins(rel.route, sides)) {
          const route = withoutRoutePins(rel.route, sides);
          run({ type: 'updateRelationship', relationshipId: rel.id, set: { route } });
        }
        return;
      }
      // 컬럼 칸 두 번 누름(SPEC-UI-003 design.md §2.4): 글자·타입 칸은 편집 요청, 키·NN은 켜고 끄기
      const zoom = host.getViewport().zoom;
      const hit = lodBand(zoom) === 'near' ? hitTest(index, w.x, w.y, zoom) : null;
      if (hit?.kind !== 'column') return;
      const i = data.tables.indexOf(hit.tableId);
      const layout = data.layoutAt(i);
      const field = layout ? cellFieldAt(layout, w.x - data.tables.rect(i).x) : null;
      if (field === null) return;
      activateCell(cellFocus(hit.columnId, hit.tableId, field), null, 'pointer');
    },
    get connectPreview() {
      const segments = connect?.segments;
      return segments ? { segments, routeCount: previewRoutes } : null;
    },
    pointerDown(input) {
      // 캔버스 포인터 누름은 키보드 방식을 끈다(SPEC-VIEW-001 design.md §7.1). 다음 키보드 초점 변화에서 다시 켜진다
      keyboardMode = false;
      syncFocusMark();
      if (input.type === 'touch') {
        touches.add(input.id);
        touch.down(input.id, input.x, input.y);
        return;
      }
      // 앞 누름이 아직 진행 중이면 놓음을 받지 못한 것이다: 앞 동작을 마지막 점에서 놓고 새 누름을 받는다(끌기가 붙어 다니지 않게)
      if (busy()) releaseStale();
      finishKeyMove();
      spaceTap = false;
      trackPointer(input);
      // macOS Ctrl+주 버튼은 메뉴 관례다: 드래그를 시작하지 않고 뒤따르는 contextmenu가 메뉴를 연다(SPEC-REL-001 REQ-REL-016)
      if (mac && input.button === 0 && input.ctrl === true) return;
      // 만들기·테이블·관계·선 도구의 주 버튼 누름은 고르기·끌기 대신 도구 동작이다(SPEC-CANVAS-001 §4.1·§4.4)
      if (input.button === 0 && state.mode === 'idle' && toolPress(input)) {
        pressed = null;
        return;
      }
      const target = cycleTrunk(targetAt(input), input);
      if (input.button === 0) lastPress = { x: input.x, y: input.y };
      // 그룹 제목의 삼각형 단추: 접기·펴기 명령 하나, 선택·끌기 없음(SPEC-EDIT-001 REQ-EDIT-004). 읽기 전용이면 보통 그룹 누름
      if (input.button === 0 && !readOnly && target.kind === 'group') {
        const id = target.groupId;
        if (triangleAt(id, input)) {
          pressed = null;
          // 지금 탭에 그려진 접힘을 뒤집는다(모델 그룹의 collapsed는 "전체" 탭의 값이다)
          run(foldCommand(store.getSchema(), 'group', id, !data.isFolded(data.groups.indexOf(id))));
          return;
        }
      }
      // 테이블 머리의 접기·펴기 단추: 명령 하나, 선택·끌기 없음(그룹의 접기 표시와 같다)
      const fold = target.kind === 'table' || target.kind === 'column' ? foldAt(input) : null;
      if (input.button === 0 && fold) {
        pressed = null;
        run(foldCommand(store.getSchema(), 'table', fold.tableId, !fold.collapsed));
        // 접거나 펴면 폭이 바뀐다: 포인터가 테이블을 벗어났으면 단추와 손잡이가 바로 사라진다
        refreshHandles();
        return;
      }
      // 재연결 손잡이를 끌지 않고 놓는 경로는 지금 그대로다(design.md §5 판정 순서 1)
      pressed =
        input.button === 0 && target.kind !== 'reconnect'
          ? { x: input.x, y: input.y, plain: !input.shift && !input.ctrl && !input.meta }
          : null;
      feed({
        type: 'down',
        point: { x: input.x, y: input.y },
        button: input.button,
        target,
        shift: input.shift,
        // 손바닥 도구: 주 버튼 끌기가 화면 이동이고 끌지 않고 놓아도 고르지 않는다(스페이스 누름과 같은 갈래)
        space: space || tool === 'hand',
      });
      if (tool === 'hand') setCursor(toolCursor());
      refreshHandles();
    },
    pointerMove(input) {
      if (touches.has(input.id)) {
        touchOp(input);
        return;
      }
      // 버튼이 하나도 눌리지 않은 움직임: 놓음(pointerup)을 받지 못했다. 마지막 점에서 놓은 것으로 끝낸다
      if (input.buttons === 0 && busy()) releaseStale();
      trackPointer(input);
      if (creating) {
        const c = creating;
        c.current = world(input);
        if (
          !c.moved &&
          Math.hypot(input.x - c.origin.x, input.y - c.origin.y) > DRAG_THRESHOLD_PX
        ) {
          c.moved = true;
        }
        if (c.moved) {
          moveLineDraft();
          host.invalidate();
        }
        return;
      }
      // 고른 물건의 손잡이 위면 크기 커서(물건 없는 문서는 판정하지 않는다)
      if (state.mode === 'idle' && hotHandle === null && (cursor !== '' || hasObjects())) {
        const t = tool === 'select' ? frontObjectTarget(input) : null;
        setCursor(
          t?.kind !== 'canvasHandle'
            ? toolCursor()
            : t.handle === 'from' || t.handle === 'to'
              ? 'move'
              : handleCursor(t.handle),
        );
      }
      if (pressed && Math.hypot(input.x - pressed.x, input.y - pressed.y) > DRAG_THRESHOLD_PX) {
        pressed = null;
      }
      feed({ type: 'move', point: { x: input.x, y: input.y } });
      refreshHandles();
      setHover(pointer && hotHandle === null ? hoverAt(pointer) : null);
    },
    pointerUp(input) {
      if (touches.delete(input.id)) {
        touch.up(input.id);
        return;
      }
      trackPointer(input);
      if (creating) {
        creating.current = world(input);
        finishCreate();
        return;
      }
      const s = state;
      if (pressed && s.mode === 'reordering' && s.target.kind === 'column') {
        // 순서 구역을 문턱 전에 놓으면 구역 동작 없이 칸 누름이다(SPEC-UI-003 design.md §5)
        const target: PointerTarget = { ...s.target, zone: 'body' };
        feed({ type: 'cancel' });
        apply({ type: 'press', target, shift: input.shift });
        apply({ type: 'click', target, shift: input.shift });
      } else feed({ type: 'up', point: { x: input.x, y: input.y } });
      pressed = null;
      if (tool === 'hand') setCursor(toolCursor());
      refreshHandles();
    },
    pointerCancel(input) {
      if (touches.delete(input.id)) {
        touch.up(input.id);
        return;
      }
      // 마우스·펜의 pointercancel은 웹뷰가 놓음 대신 보내기도 한다: 마지막 점에서 놓는다. 터치만 되돌린다
      if (input.type === 'touch') loseStream();
      else if (busy()) releaseStale();
    },
    pointerLost() {
      if (busy()) releaseStale();
    },
    get pointerBusy() {
      return busy();
    },
    pointerLeave() {
      pointer = null;
      setHover(null);
      refreshHandles();
    },
    contextMenu(p) {
      if (state.mode !== 'idle') return;
      // 손잡이·가장자리 구역은 끌기 판정이라 보지 않는다: 보이는 요소(테이블·컬럼·관계선·그룹 상자)만 본다
      const v = host.getViewport();
      const w = screenToWorld(v, p.x, p.y);
      const front = frontObjectTarget(p);
      const hit = front ? null : elementAt(w, v.zoom);
      const group = front || hit ? null : groupAt(data, w.x, w.y, v.zoom);
      const back = front || hit || group !== null ? null : backObjectTarget(p);
      const object = front ?? back;
      const element: SelectedElement | null =
        object?.kind === 'canvasObject' || object?.kind === 'canvasHandle'
          ? { kind: 'canvasObject', id: object.objectId }
          : hit?.kind === 'table'
            ? { kind: 'table', id: hit.tableId }
            : hit?.kind === 'column'
              ? { kind: 'column', id: hit.columnId, tableId: hit.tableId }
              : hit?.kind === 'relationship'
                ? { kind: 'relationship', id: hit.relationshipId }
                : group === null
                  ? null
                  : { kind: 'group', id: group };
      if (element !== null && !selection.has(element)) {
        selection.replace([element]);
        syncSelection();
        raise([element]);
      }
      host.contextMenu?.({ id: element?.id ?? null, x: p.x, y: p.y, source: 'pointer' });
    },
    wheel(input) {
      // 휠·두 손가락 스크롤은 화면 이동, Ctrl(핀치)·Cmd+휠은 포인터 기준 확대·축소(VS Code·Figma와 같은 방식)
      if (isZoomWheel(input)) {
        const factor = wheelZoomFactor(input, host.size().height);
        if (factor === 1) return;
        host.setViewport(zoomAt(host.getViewport(), factor, input.x, input.y));
      } else {
        const { dx, dy } = wheelPanDelta(input, host.size().height);
        if (dx === 0 && dy === 0) return;
        host.setViewport(panBy(host.getViewport(), dx, dy));
      }
      // 연결 드래그 중이면 포인터의 월드 위치가 바뀌었다: 놓을 곳과 미리보기를 맞춘다(시작점은 월드라 그대로)
      if (connect && state.mode === 'connecting' && state.started && pointer) {
        trackConnect(pointer);
      }
    },
    autoPan(now) {
      const p = pointer;
      // @MX:NOTE: [AUTO] 컬럼 순서 끌기도 연결 드래그와 같은 띠·속도로 옮기되 세로로만 옮기고, 끄는 컬럼의 테이블 그쪽 끝이 캔버스 안이면 멈춘다
      // (SPEC-UI-003 개정 E12, 사용자 답 Q5 B). 놓을 자리는 세로 위치와 그 테이블의 첫 줄~마지막 줄로만 정해져 더 옮겨도 자리가 바뀌지 않기 때문이다.
      // 연결 드래그 갈래(가로·세로, 멈춤 없음)는 그대로다
      const reorder = state.mode === 'reordering' ? state.target : null;
      if (!p || (!reorder && (!connect || state.mode !== 'connecting' || !state.started))) {
        panClock = null;
        return false;
      }
      const { width, height } = host.size();
      const band = AUTO_PAN_BAND_PX;
      const dx = reorder ? 0 : p.x < band ? -1 : p.x > width - band ? 1 : 0;
      let dy = p.y < band ? -1 : p.y > height - band ? 1 : 0;
      if (reorder?.kind === 'column' && dy !== 0) {
        const i = data.tables.indexOf(reorder.tableId);
        const r = i < 0 ? null : data.tables.rect(i);
        const v = host.getViewport();
        if (!r || (dy < 0 ? (r.y - v.y) * v.zoom >= 0 : (r.y + r.h - v.y) * v.zoom <= height))
          dy = 0;
      }
      if (dx === 0 && dy === 0) {
        panClock = null;
        return false;
      }
      const dt =
        panClock === null ? 0 : Math.min(AUTO_PAN_MAX_STEP_MS, Math.max(0, now - panClock));
      panClock = now;
      if (dt > 0) {
        const step = AUTO_PAN_PX_PER_MS * dt;
        // 보기를 가장자리 쪽으로 옮긴다(내용은 반대로 움직인다). 시작점이 월드라 미리보기는 원본 행에 붙어 있다
        host.setViewport(panBy(host.getViewport(), -dx * step, -dy * step));
        // 순서 끌기의 표시선·놓을 자리는 그릴 때 world(state.current)로 다시 정하므로 다시 그리기만 요청한다
        if (reorder) host.invalidate();
        else trackConnect(p);
      }
      return true;
    },
    // @MX:NOTE: [AUTO] startColumnReorder의 엔진 입구(SPEC-UI-003 개정 E11). false: 읽기 전용, 진행 중인 끌기(idle 아님), 터치 중, 모르는 컬럼, grab 실패(포인터 캡처 예외).
    // 시작하면 순서 구역 누름과 같은 reordering 상태로 들어가며 그 전이는 효과가 없어(state-machine.ts) 선택·초점을 바꾸지 않는다
    startReorder(columnId, at, grab) {
      if (readOnly || state.mode !== 'idle' || touches.size > 0) return false;
      const table = store.getSchema().tables.find((t) => t.columns.some((c) => c.id === columnId));
      if (!table || !grab()) return false;
      // 캔버스 안 순서 구역 누름과 같은 상태. 문턱 전 놓음을 칸 누름으로 보지 않도록 누름 기록은 두지 않는다(design.md §16.3)
      pressed = null;
      trackPointer(at);
      feed({
        type: 'down',
        point: at,
        button: 0,
        target: { kind: 'column', tableId: table.id, columnId, zone: 'handle' },
        shift: false,
        space: false,
      });
      return true;
    },
    keyDown(raw) {
      const input = keyInput(raw);
      if (input.key === ' ') {
        if (input.repeat !== true) spaceTap = true;
        space = true;
        return true;
      }
      const action = matchAction(input, keymap);
      const step = action === null ? undefined : MOVE_STEPS[action];
      // 이동 키가 아닌 키를 누르면 방향키 이동(실행 취소 한 단위)을 확정한다
      if (keyMove && !step && !keyMove.held.has(heldKey(input.key))) finishKeyMove();
      if (input.key === 'Escape' && state.mode !== 'idle') {
        feed({ type: 'cancel' });
        return true;
      }
      // 만들기 끌기 중 Esc: 만들지 않고 고르기 도구로
      if (input.key === 'Escape' && creating) {
        creating = null;
        lineFrom = null;
        snap = null;
        syncPreview();
        setTool('select');
        return true;
      }
      // 글자·타입 칸의 인쇄 글자와 입력기 키는 단축키(R, Shift+1·2)보다 앞서는 편집 요청이다(SPEC-UI-003 design.md §2.4)
      const ime = input.key === 'Process' || input.composing === true;
      if (
        (ime || (input.key.length === 1 && !input.ctrl && !input.meta && !input.alt)) &&
        !readOnly &&
        focus?.level === 'cell' &&
        focus.field !== 'key' &&
        focus.field !== 'nn'
      ) {
        return activateCell(focus, ime ? null : input.key, 'keyboard');
      }
      if (action === null) return false;
      // 키 지도에 있는 키는 포커스가 그대로여도 키보드 방식을 켠다(DOM :focus-visible과 같은 규칙, SPEC-VIEW-001 DV8·AC-VIEW-021)
      keyboardMode = true;
      syncFocusMark();
      if (step) {
        if (focus !== null && focus.level !== 'table') return arrowInside(action);
        return keyMoveBy(heldKey(input.key), step[0], step[1]);
      }
      // 켜져 있는 도구의 키를 다시 누르면 막대가 종류(도형·선·관계)를 다음으로 바꾼다. 누르고 있는 반복 입력은 세지 않는다
      if (!readOnly && TOOL_OF[action] === tool && (focus === null || focus.level === 'table')) {
        if (input.repeat !== true) host.toolAgain?.(tool);
        return true;
      }
      return runAction(action);
    },
    keyUp(key) {
      if (key === ' ') {
        space = false;
        // 누르고 떼는 사이에 포인터 누름이 없었으면 키·NN 칸을 켜고 끈다
        if (spaceTap && !readOnly && (focus?.field === 'key' || focus?.field === 'nn')) {
          toggleCell(focus);
        }
        spaceTap = false;
      }
      if (keyMove?.held.delete(heldKey(key)) === true && keyMove.held.size === 0) finishKeyMove();
    },
    focusIn() {
      domFocus = true;
      syncFocusMark();
      host.invalidate();
    },
    focusOut() {
      domFocus = false;
      syncFocusMark();
      space = false;
      spaceTap = false;
      finishKeyMove();
      host.invalidate();
    },
    cancel() {
      feed({ type: 'cancel' });
    },
    pruneSelection() {
      const schema = store.getSchema();
      const tables = new Map(schema.tables.map((t) => [t.id, t]));
      const rels = new Set(schema.relationships.map((r) => r.id));
      const groups = new Set(schema.groups.map((g) => g.id));
      // 접힌 그룹의 숨은 소속과 그 컬럼, 숨은 끝이 있는 관계도 뺀다(SPEC-EDIT-001 REQ-EDIT-003, 선택 알림 한 번)
      // 영역 탭에서 뺀 테이블(SPEC-AREA-001 REQ-AREA-010)도 보이지 않으므로 뺀다
      const inTab = data.view.areaTables;
      const shown = (tableId: string): boolean =>
        (inTab === null || inTab.has(tableId)) && data.collapsedGroupOf(tableId) === null;
      const relOf = new Map(schema.relationships.map((r) => [r.id, r]));
      const changed = selection.retain((e) => {
        if (e.kind === 'table') return tables.has(e.id) && shown(e.id);
        if (e.kind === 'column')
          return (
            shown(e.tableId) && (tables.get(e.tableId)?.columns.some((c) => c.id === e.id) ?? false)
          );
        if (e.kind === 'relationship') {
          const r = relOf.get(e.id);
          return r !== undefined && shown(r.parentTableId) && shown(r.childTableId);
        }
        // 캔버스 물건: 있고 지금 탭에 보일 때만
        if (e.kind === 'canvasObject') {
          const o = objectById(e.id);
          return o !== undefined && (o.area ?? null) === areaId();
        }
        return groups.has(e.id);
      });
      // 관계 도구의 부모는 탭을 바꾸거나 테이블이 사라지면 버린다(SPEC-CANVAS-001 §4.4)
      if (relParent !== null && (relArea !== areaId() || !tableRectOf(relParent))) {
        relParent = null;
        host.invalidate();
      }
      if (editingObject !== null && !objectById(editingObject)) {
        editingObject = null;
        syncPreview();
      }
      if (focus?.kind === 'canvasObject') {
        const o = objectById(focus.id);
        if (!o || (o.area ?? null) !== areaId()) replaceFocus(null);
      }
      if (changed) syncSelection();
      if (hover) {
        const h = hover;
        const alive =
          h.kind === 'relationship'
            ? rels.has(h.id)
            : (tables.get(h.tableId)?.columns.some((c) => c.id === h.id) ?? false);
        if (!alive) setHover(null);
      }
      refreshFocus();
    },
    refreshFocus,
    overlay(zoom) {
      const px = 1 / zoom;
      const out: OverlayRect[] = [];
      if (marquee) {
        const { minX, minY, maxX, maxY } = marquee;
        const w = maxX - minX;
        const h = maxY - minY;
        out.push(
          { x: minX, y: minY, w, h, color: marqueeFill(data) },
          { x: minX, y: minY, w, h: px, color: selectionLine(data) },
          { x: minX, y: maxY - px, w, h: px, color: selectionLine(data) },
          { x: minX, y: minY, w: px, h, color: selectionLine(data) },
          { x: maxX - px, y: minY, w: px, h, color: selectionLine(data) },
        );
      }
      for (const g of guides) {
        out.push(
          g.axis === 'x'
            ? { x: g.at - px / 2, y: g.from, w: px, h: g.to - g.from, color: selectionLine(data) }
            : { x: g.from, y: g.at - px / 2, w: g.to - g.from, h: px, color: selectionLine(data) },
        );
      }
      // SPEC-VIEW-001 M5(design.md §7, §6.2 예산 최악 13 ≤ 16)가 SPEC-UI-003 개정 E8을 바꿨다: 키보드 방식일 때 컬럼 행 고리·관계 빈 네모를
      // 여기서 그리고(테이블 고리는 상자 셰이더), 칸 고리는 focus 색이다. 포인터로 끄는 동안은 키보드 방식이 꺼져 포커스 사각형이 없다
      out.push(...focusRects(px), ...previewRects(px), ...handleDots(px), ...cellRing(px));
      out.push(...objectOverlay(px));
      return out;
    },
    get tool() {
      return tool;
    },
    setTool,
    setShapeKind(kind) {
      if ((SHAPE_KINDS as readonly string[]).includes(kind)) shapeKind = kind as ShapeKind;
    },
    setLineStyle(style) {
      lineStyle = cleanLineStyle(style);
    },
    runAction,
    setConnectPreset(preset) {
      if (isConnectPreset(preset)) connectPreset = preset;
    },
    setEditingObject(objectId) {
      if (objectId === editingObject) return;
      editingObject = objectId;
      syncPreview();
    },
    setFocus(target) {
      const next = resolveFocus(store.getSchema(), target, scope);
      if (!next) return false;
      addRowFrom = null;
      keyboardMode = true;
      moveFocus(next, false, true);
      return true;
    },
    keyboardFocus(target) {
      const next = resolveFocus(store.getSchema(), target, scope);
      if (!next) return false;
      addRowFrom = null;
      keyboardMode = true;
      syncFocusMark();
      replaceFocus(next);
      return true;
    },
    select(elements) {
      selection.replace(elements);
      syncSelection();
      // focusElement 경로: 선택한 테이블을 올린다
      raise(elements);
    },
    copy() {
      return copyPayload(
        store.getSchema(),
        selection.items(),
        (id, area) => ((area ?? null) === areaId() ? lineBoxes()(id) : null),
        options.clipboardHooks?.(),
      );
    },
    paste(input) {
      if (readOnly) return;
      const v = host.getViewport();
      const { width, height } = host.size();
      const at = pointer
        ? screenToWorld(v, pointer.x, pointer.y)
        : screenToWorld(v, width / 2, height / 2);
      const extend = options.clipboardHooks?.()?.paste;
      const result = pasteClipboard(store, input, {
        at,
        previous: pasteMemo,
        ...(extend ? { extend } : {}),
      });
      if (result.ok) pasteMemo = result.memo;
      else reject(result.reason.message);
    },
  };
}
