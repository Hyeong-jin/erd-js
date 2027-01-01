// createErd — 엔진 진입점 (SPEC-ENGINE-001 design.md §1·§8.1, REQ-ENG-002·003·009·024).
// 모듈 최상위에서는 브라우저 객체를 건드리지 않는다. 문서와 창은 마운트할 때 컨테이너의 ownerDocument·defaultView에서 얻는다.
// 구성(M3): Store(SPEC-CORE-001) → 변경 이벤트 구독 → 렌더링 데이터 부분 갱신 → 그리기 일정(상태 비트) → 본 렌더러.
// M4: SDF 글리프 아틀라스와 글꼴 흐름(웹 글꼴 대기 → 대체 글꼴 → 웹 글꼴 도착 뒤 재생성). 대기·생성 중이면 glyphPending.
// M2a: 입력 상태 기계·선택·드래그·보조선·그룹 이동·휠·핀치·이동·터치(interaction/), 화면 맞춤 애니메이션.
// M2b: 관계 만들기·컬럼 순서 드래그, 거부 이유 표시, 단축키, 2단계 키보드 초점, 시스템 클립보드, 읽기 전용.
// M6a: 보기 설정(이름·항목·표기법·주제 영역 필터), 접기와 내용 맞춤 크기, 테마·호스트 토큰, 컨테이너 크기 변화, 계보 조명.
// M6b: 외부 교체(load)·형식(listFormats·serialize), 알림(selectionchange·hover·viewportchange·change).
// M7a: WebGL2 미지원 안내(unsupported.ts), 컨텍스트 손실·복원(context-loss.ts, 렌더러 다시 만들기), 수명 주기(readFrame·release·
//      contextlost·contextrestored 알림).
// M7b: 자동 배치 워커 연동(layout-client.ts): 위치 없는 테이블은 첫 프레임 임시 격자 → 워커 결과를 자동 위치로(변경 이벤트 없음),
//      relayout(RelayoutTarget)은 명령 하나. 요청 번호 무효화와 옮긴 테이블 제외(design.md §7, D-9).
// SPEC-UI-001 M1: 옵션 ui(내장 UI 부착 함수)와 에디터 → 캔버스 호스트·readOnly 기록(ui-host.ts). UI 코드는 import하지 않는다.
// 공개 메서드는 design.md §8.1 닫힌 목록(types.ts)과 정확히 같다(test/editor/public-api-closed-list.test.ts).
import type { ConnectPreset } from '../interaction/connect.js';
import type { FormatAdapter } from '../formats/registry.js';
import { cellRect, type FocusValue } from '../interaction/focus.js';
import { createInteraction, type InteractionController } from '../interaction/controller.js';
import { selectionTableIds } from '../interaction/clipboard.js';
import { compileKeymap, DEFAULT_KEYMAP, type KeymapOverrides } from '../interaction/shortcuts.js';
import { attachDomInput, createRejectionView } from '../interaction/dom.js';
import {
  boundsOfRects,
  createViewportAnimation,
  screenToWorld,
  zoomAroundCenter,
  type ViewportAnimation,
} from '../interaction/viewport.js';
import { areaRelayoutCommand, relayoutCommand } from '../layout/store.js';
import { createStore, setActiveSubjectArea, setLineTargetBoxes } from '../model/store.js';
import { lineTargetBoxes } from '../render/line-targets.js';
import type { Command, CommandResult, Store } from '../model/commands/types.js';
import type { Schema, SubjectArea, Viewport } from '../model/types.js';
import { isFolded } from '../model/fold.js';
import { activeArea, visiblePosition } from '../render/area-position.js';
import { drawingBufferSize, resolvePixelRatio, type LowEndOption } from '../render/context.js';
import {
  DEFAULT_FALLBACK_FONT,
  DEFAULT_WEB_FONTS,
  createDocumentFontLoader,
  createFontFlow,
  quoteFamily,
  type FontState,
} from '../render/glyph-atlas/fonts.js';
import { createGlyphSystem, type GlyphSystem } from '../render/glyph-atlas/instances.js';
import { GLYPH_RASTER_PX, createCanvasRasterizer } from '../render/glyph-atlas/raster.js';
import { watchContextLoss } from '../render/context-loss.js';
import { instrumentGL, type GLRecorder } from '../render/instrumentation.js';
import {
  createLayoutCoordinator,
  createLayoutTransport,
  defaultLayoutWorkerFactory,
  type LayoutStats,
  type LayoutWorkerFactory,
  loadLayoutRunner,
  type LayoutTabContext,
} from '../render/layout-client.js';
import { moveTables, type TableMove } from '../render/move.js';
import { isHidden } from '../render/render-data/field.js';
import { createRenderData, type RenderData } from '../render/render-data/index.js';
import type { Rect } from '../render/render-data/tables.js';
import { computeLineage } from '../render/lineage.js';
import {
  deviceRectOf,
  overviewFit,
  type OverviewBounds,
  type OverviewRegion,
} from '../render/pipelines/overview.js';
import { createRenderer } from '../render/renderer.js';
import { createCanvasScene } from '../render/render-data/canvas-objects.js';
import { isTool, objectRect, visibleObjects, type Tool } from '../interaction/canvas-object.js';
import { canvasLayerOf, isLineObject } from '../model/canvas-objects.js';
import { elementRect } from '../interaction/element-rect.js';
import { resizeViewport } from '../render/resize.js';
import type { TextMeasure } from '../render/table-size.js';
import { resolveTheme, type ThemeName, type ThemeOverrides } from '../render/theme.js';
import {
  createWebGL2ContextSafe,
  mountUnsupportedNotice,
  supportsTableLayers,
} from '../render/unsupported.js';
import { viewCommand, viewOf, type EngineView, type ViewPatch } from '../render/view-settings.js';
import {
  createFrameScheduler,
  FRAME_BITS,
  type FrameBit,
  type FrameScheduler,
} from '../render/scheduler.js';
import { hitTest, type HitResult } from '../render/spatial-index/hit-test.js';
import {
  createSpatialIndex,
  type SpatialIndex,
  type ViewRect,
} from '../render/spatial-index/index.js';
import { marqueeTables, type MarqueeMode } from '../render/spatial-index/marquee.js';
import { syncStore } from '../render/store-sync.js';
import { clampZoom, fitBounds, mergeInsets } from '../render/view.js';
import { createApiPaster } from './api-clipboard.js';
import { createEditorFormats, serializeWith } from './api-formats.js';
import {
  describeSelectionText,
  hoverInfo,
  nameRectWorld,
  tableOrColumnRect,
  type HoverInfo,
  type ScreenRect,
} from './api-overlay.js';
import { focusObject, focusTarget, searchSchema } from './api-search.js';
import { createEditorEvents } from './events.js';
import {
  mergeDecorations,
  registerPluginHost,
  type ClipboardHooks,
  type Decoration,
  type MergedDecoration,
} from './plugin-host.js';
import { loadIntoStore } from './replace.js';
import type { EditTransaction, ErdEditor, ViewResult, WorldRect } from './types.js';
import {
  autoCommitHook,
  registerCanvasTools,
  type HandleView,
  registerEditingObject,
  registerEditorHost,
} from './ui-host.js';

export type {
  EditorEventMap,
  EditorEventName,
  EditorListener,
  EngineView,
  ErdEditor,
  FocusChangeListener,
  FocusLevel,
  FocusValue,
  HoverInfo,
  HoverTarget,
  LoadFailure,
  LoadInput,
  LoadResult,
  PasteApiResult,
  ScreenRect,
  SearchResult,
  ThemeName,
  ThemeOverrides,
  ThemeTokenName,
  ViewInsets,
  ViewPatch,
  ViewResult,
  WorldRect,
} from './types.js';

// 빌드 시점 상수. 배포 빌드(tsup define)는 false라 계측·내부 연결 코드가 지워지고, 시험 빌드(vitest·e2e)는 true다.
declare const __ERD_DEV__: boolean | undefined;

/** 글리프 글꼴 옵션 (design.md §4 글꼴 흐름, REQ-ENG-006) */
export interface FontOptions {
  /**
   * 기다릴 웹 글꼴 family 이름(호스트가 @font-face로 선언한 이름). 기본 design-direction.md §4의 웹 글꼴
   * ("Pretendard Variable", "Pretendard"). 빈 배열이면 기다리지 않고 대체 글꼴로 바로 만든다.
   */
  readonly webFonts?: readonly string[];
  /** 대체 글꼴 CSS font-family 목록. 기본 design-direction.md §4 목록의 시스템 글꼴 부분 */
  readonly fallback?: string;
  /** 글꼴 대기 시간 상한(ms, 마운트부터). 기본 3,000 */
  readonly timeoutMs?: number;
}

export interface CreateErdOptions {
  /** 처음 그릴 모델 */
  readonly schema?: Schema;
  /** 저사양 옵션: 장치 픽셀 비율 상한 (REQ-ENG-009) */
  readonly lowEnd?: LowEndOption;
  /** 글리프 글꼴: 웹 글꼴 대기, 대체 글꼴, 대기 시간 상한 (REQ-ENG-006) */
  readonly fonts?: FontOptions;
  /** 빈 곳 왼쪽 드래그의 뜻. 기본 'marquee'(영역 선택), 'pan'이면 화면 이동 (design.md §6.1, D-5) */
  readonly emptyAreaDrag?: 'marquee' | 'pan';
  /**
   * 단축키 덮어쓰기: 동작 이름 → 키 문자열 목록("Mod+Z", "Shift+F10", "Delete"; Mod는 macOS Cmd, 그 밖 Ctrl).
   * 적은 동작만 바뀌고 null·빈 배열이면 그 동작의 키를 끈다. 기본값은 DEFAULT_KEYMAP.
   * 컬럼 꾸밈(SPEC-STYLE-001): toggleBold Mod+B, toggleItalic Mod+I, toggleUnderline Mod+U, toggleStrike Mod+Shift+X, openColumnStyle
   * 기본 키 없음(키를 주면 editrequest `columnStyle`을 낸다). 대상은 초점 컬럼이 선택에 있으면 고른 컬럼 모두, 없으면 초점 컬럼 하나.
   * 모르는 동작·읽을 수 없는 키는 TypeError(에디터를 만들지 않는다)
   */
  readonly keymap?: KeymapOverrides;
  /**
   * 읽기 전용: 보기·선택·키보드 초점 이동·복사만 허용하고 사용자 입력으로는 모델을 바꾸지 않는다(REQ-ENG-016).
   * 공개 API execute·undo·redo(호스트 호출)는 그대로 실행된다. 기본 false
   */
  readonly readOnly?: boolean;
  /** 처음 테마. 기본 'light' (design.md §3.5, T-052) */
  readonly theme?: ThemeName;
  /** 테마별 토큰 덮어쓰기(토큰 이름 → '#RRGGBB'). 모르는 이름·형식이 다른 값은 무시한다 */
  readonly themeTokens?: { readonly light?: ThemeOverrides; readonly dark?: ThemeOverrides };
  /**
   * 기본 형식(json·erd)에 더할 형식 어댑터(예: `@erd-js/core/yaml`의 yamlAdapter). listFormats·load·serialize가 쓴다.
   * 이름이 겹치면 SPEC-CORE-001 등록부가 오류를 던진다(design.md §8.1 형식)
   */
  readonly formats?: readonly FormatAdapter[];
  /**
   * 내장 UI 부착 함수(SPEC-UI-001 D6). `@erd-js/core/ui`의 `erdUi(옵션)`이 만든 값을 넘긴다. 엔진은 UI 코드를 import하지 않고
   * 받은 함수를 에디터를 만든 직후 한 번 부르며, 돌려받은 해제 함수는 release() 때 엔진보다 먼저 부른다.
   * 없으면 UI를 붙이지 않는다(UI를 import하지 않는 호스트 번들에는 UI 코드가 없다, REQ-UI-002)
   */
  readonly ui?: ErdUiAttach;
}

/** 내장 UI 부착 함수: 에디터를 받아 UI를 붙이고 해제 함수를 돌려준다(SPEC-UI-001 design.md §2) */
export type ErdUiAttach = (editor: ErdEditor) => () => void;

/**
 * 개발·시험 빌드 전용 내부 연결. 공개 API가 아니다(design.md §8.1, §9.1).
 * M3에서는 포인터 드래그(M2)가 없으므로 시험이 이동 경로와 저장소를 직접 구동한다(plan.md M3).
 */
export interface EditorInternals {
  readonly store: Store;
  readonly renderData: RenderData;
  readonly scheduler: FrameScheduler;
  /** 화면 밖 생략·마우스 아래 요소 찾기·영역 선택이 함께 쓰는 공간 인덱스(REQ-ENG-004) */
  readonly index: SpatialIndex;
  /** 렌더링 데이터의 테이블 이동 경로(드래그 중 경로). 모델은 바꾸지 않는다 */
  moveTables(moves: readonly TableMove[]): number;
  /** 월드 좌표의 맨 위 요소(현재 배율 기준). 포인터 입력 연결은 M2(T-034) */
  hitTest(x: number, y: number): HitResult;
  /** 영역 안의 테이블 ID. 선택 연결은 M2(T-037) */
  marquee(rect: ViewRect, mode?: MarqueeMode): string[];
  /** 글리프 생성 묶음(아틀라스·글꼴 흐름, M4) */
  readonly glyphs: GlyphSystem;
  /** 글꼴 흐름 상태(waiting·web·fallback) */
  fontState(): FontState;
  /** 상호작용 연결(선택·입력 상태·보조선·영역 선택 사각형, M2) */
  readonly interaction: InteractionController;
  /** 이 에디터가 건 requestAnimationFrame 수(마운트부터, AC-ENG-025 해제 뒤 0 판정) */
  frameRequests(): number;
  /** 자동 배치 연동 상태: 요청·적용·버린 결과 수, 기다리는 요청 수, 워커·메인 스레드 (M7b, AC-ENG-020) */
  layoutStats(): LayoutStats;
}

/** 개발·시험 빌드 전용 옵션. 공개 API가 아니다 (design.md §9.1) */
export interface InternalCreateErdOptions extends CreateErdOptions {
  readonly instrumentation?: GLRecorder;
  readonly onInternals?: (internals: EditorInternals) => void;
  /** 글리프 생성 프레임 예산(ms). 대리 지표 수집처럼 결정적 결과가 필요할 때 Infinity. 기본 4 */
  readonly glyphBudgetMs?: number;
  /** 영역 선택 방식. 기본은 DEFAULT_MARQUEE_MODE(겹치면 선택). 시험이 두 방식을 비교할 때만 바꾼다 */
  readonly marqueeMode?: MarqueeMode;
  /** 드래그 정렬 보조선·붙이기. 기본 true. 부분 갱신 바이트만 따로 보는 시험(AC-ENG-007)이 끈다 */
  readonly snap?: boolean;
  /**
   * 배치 워커 공장. 기본은 창의 Worker로 모듈 워커(layout-worker.js)를 연다. 시험이 결과 전달 시점을 붙잡는 래퍼(T-061)나
   * 가짜 워커로 바꾼다. null을 돌려주면 메인 스레드 대체 실행
   */
  readonly layoutWorker?: LayoutWorkerFactory;
  /** 시험 변경(M8a T-066, AC-ENG-023): 프레임마다 모든 필드 버퍼를 전체 올린다. 회귀 감시가 실패하는지 확인할 때만 켠다 */
  readonly fullUpload?: boolean;
  /** 멀리 단계 관계선 수 상한(design.md §3.3). 기본 FAR_EDGE_CAP. 기준 기기 측정 키트가 상한 후보마다 비용을 잴 때만 바꾼다(M8 T-067) */
  readonly farEdgeCap?: number;
}

const EMPTY_SCHEMA: Schema = {
  version: 1,
  tables: [],
  relationships: [],
  groups: [],
  subjectAreas: [],
};

/** 한 프레임에 할 우회 계산량(render-data settleRoutes). 테이블 200개 안팎까지는 대개 한두 프레임이다 */
const ROUTE_BUDGET = 1000;
/** 테이블이 이만큼까지면 우회를 프레임마다 끝까지 계산하고, 테이블을 끄는 동안에도 한다(95%가 1 ms 안) */
const LIVE_ROUTE_TABLES = 50;

/** 되풀이 정리를 하는 테이블 수의 상한: 자리를 하나씩 대 보므로 많으면 오래 걸린다 */
const REFINE_MAX_TABLES = 20;
const REFINED_MESSAGE = '더 정리할 곳이 없습니다';

const copyViewport = (v: Viewport): Viewport => ({ x: v.x, y: v.y, zoom: v.zoom });
/** drawOverview 둘째 인자 검사: 모두 유한하고 폭·높이 > 0이면 {x, y, w, h}, 아니면 null(내용 범위로 돌아감) */
const validBounds = (b: WorldRect | undefined): OverviewBounds | null =>
  b && [b.x, b.y, b.width, b.height].every(Number.isFinite) && b.width > 0 && b.height > 0
    ? { x: b.x, y: b.y, w: b.width, h: b.height }
    : null;

/** 화면 값을 2^-10 px 격자에 맞춘다: 이웃 칸의 `a.x + a.width === b.x`가 부동소수 오차 없이 성립한다(SPEC-UI-003 design.md §3.1) */
const snapPx = (n: number): number => Math.round(n * 1024) / 1024;
const snappedRect = (r: Rect, v: Viewport): ScreenRect => {
  const x = snapPx((r.x - v.x) * v.zoom);
  const y = snapPx((r.y - v.y) * v.zoom);
  return {
    x,
    y,
    width: snapPx((r.x + r.w - v.x) * v.zoom) - x,
    height: snapPx((r.y + r.h - v.y) * v.zoom) - y,
  };
};

// @MX:NOTE: [AUTO] 영역 선택 기본 방식 = 겹치면 선택(intersect): 영역과 넓이 있게 겹친 테이블을 모두 고른다.
// 사용자 결정 2026-11-09(progress.md §E.2 M2a 차단 보고에 대한 답). design.md §6.1 문장 반영은 manager-spec 몫이다
export const DEFAULT_MARQUEE_MODE: MarqueeMode = 'intersect';

/** macOS·iOS 계열이면 Mod = Cmd (design.md §6.3) */
const isMacPlatform = (platform: string | undefined): boolean =>
  /Mac|iPhone|iPad|iPod/.test(platform ?? '');

export function createErd(container: HTMLElement, options: CreateErdOptions = {}): ErdEditor {
  // 옵션 검사는 캔버스·WebGL을 만들기 전에 한다
  if (options.keymap !== undefined) compileKeymap(options.keymap, false);
  // getSchema는 mountEngine이 저장소를 만든 뒤 채운다(createErd가 돌려주기 전, 동기)
  const clip = {
    hooks: null,
    lists: new Map(),
    decor: new Map(),
    redraw() {},
    setTitleScale() {},
  } as unknown as PluginLink;
  const editor = mountEngine(container, options, clip);
  registerEditorHost(editor, {
    canvasHost: container,
    readOnly: options.readOnly === true,
    themeOverrides: (name) => options.themeTokens?.[name],
    fonts: options.fonts,
    setTitleScale: (scale) => clip.setTitleScale(scale),
  });
  // 플러그인 곁길(SPEC-PLUGIN-001 design.md §5.2): 스냅숏과 복사·붙여넣기 훅 자리. 공개 API는 늘지 않는다
  registerPluginHost(editor, {
    getSchema: () => clip.getSchema(),
    setClipboardHooks: (hooks) => {
      clip.hooks = hooks;
    },
    setDecorations: (pluginId, list) => {
      if (list.length > 0) clip.lists.set(pluginId, list);
      else clip.lists.delete(pluginId);
      clip.decor = mergeDecorations(clip.lists);
      clip.redraw();
    },
    decorations: () => clip.decor,
  });
  if (!options.ui) return editor;
  let detachUi: (() => void) | null;
  try {
    detachUi = options.ui(editor);
  } catch (error) {
    // 반쯤 만든 에디터를 남기지 않는다
    editor.release();
    throw error;
  }
  const releaseEngine = editor.release;
  // 공개 메서드 이름은 그대로 두고 release만 감싼다: UI를 먼저 떼어 해제 뒤 알림·DOM이 남지 않게 한다
  editor.release = () => {
    const detach = detachUi;
    detachUi = null;
    try {
      detach?.();
    } catch {
      // 해제는 예외를 내지 않는다(REQ-ENG-025). 엔진 해제는 그대로 이어 간다
    }
    releaseEngine();
  };
  return editor;
}

/** 엔진과 플러그인 곁길 사이의 칸: 지금 훅과 저장소 스키마 읽기(mountEngine이 채운다) */
interface PluginLink {
  hooks: ClipboardHooks | null;
  getSchema: () => Schema;
  /** 플러그인별 장식 목록과 합친 지도(design.md §6.1) */
  lists: Map<string, readonly Decoration[]>;
  decor: Map<string, MergedDecoration>;
  /** 지도가 바뀐 뒤 렌더링 데이터에 반영하고 다시 그리기를 요청한다(WebGL 경로가 채운다) */
  redraw: () => void;
  /** 그룹 제목 크기의 배수(ui-host.ts setTitleScale) */
  setTitleScale: (scale: number) => void;
}

function mountEngine(
  container: HTMLElement,
  options: CreateErdOptions,
  clip: PluginLink,
): ErdEditor {
  const doc = container.ownerDocument;
  const win = doc.defaultView;
  const raw: Store = createStore(options.schema ?? EMPTY_SCHEMA);
  /** 만든 에디터 객체(보기 단축키가 공개 API를 부른다, 자동 확정 직전 알림의 등록 열쇠) */
  let api: ErdEditor | null = null;
  /** 공개 beginTransaction으로 연 편집 묶음(SPEC-EDIT-001 design.md §5). 닫혔거나 없으면 null */
  let editTx: ReturnType<Store['beginTransaction']> | null = null;
  /** 열린 편집 묶음이 모델을 바꿨는가. 확정은 알림이 없으므로(REQ-EDIT-017) 툴바 단추는 이 값으로 미리 켠다 */
  let editTxChanged = false;
  const pendingEdit = (): boolean => editTxChanged && editTx?.open === true;
  // @MX:WARN: [AUTO] 편집 묶음 자동 확정 — 손잡이 밖의 모든 모델 변경(공개 execute·undo·redo·paste·load·setView, 캔버스 입력,
  // 배치 결과, 새 beginTransaction)은 아래 store를 거쳐 먼저 열린 묶음을 확정한다. 내장 UI 알림은 손잡이가 열린 채로 한 번 부른다
  // @MX:REASON: 렌더러·상호작용·붙여 넣기·외부 교체에 raw를 넘기면 묶음이 바깥 변경과 섞이고 U16 알림이 빠진다(REQ-EDIT-016·017)
  const autoCommit = (): void => {
    const t = editTx;
    editTx = null;
    if (!t?.open) return;
    if (api) autoCommitHook(api)?.();
    t.commit();
  };
  const guard =
    <A extends unknown[], R>(fn: (...args: A) => R) =>
    (...args: A): R => {
      autoCommit();
      return fn(...args);
    };
  const store: Store = {
    ...raw,
    execute: guard(raw.execute),
    undo: guard(raw.undo),
    redo: guard(raw.redo),
    setSchema: guard(raw.setSchema),
    beginTransaction: guard(raw.beginTransaction),
  };
  clip.getSchema = store.getSchema;
  /** 공개 API 명령: 결과만 돌려주고 캔버스에는 표시하지 않는다(design.md §6.5 둘째 문장) */
  const execute = (command: Command): CommandResult => store.execute(command);
  const undo = (): boolean => store.undo() !== null;
  const redo = (): boolean => store.redo() !== null;
  // @MX:ANCHOR: [AUTO] 공개 편집 묶음(SPEC-EDIT-001 REQ-EDIT-017) — 내장 UI 새 컬럼 흐름과 호스트가 함께 쓰는 손잡이
  // @MX:REASON: 손잡이 키(open·execute·commit·cancel)와 알림·기록 규칙(design.md §5.2)은 닫힌 목록·AC-EDIT-017 계약이다. 바꾸면 내장 UI 연속 추가와 호스트가 함께 깨진다
  const beginTransaction = (): EditTransaction => {
    autoCommit();
    const t = raw.beginTransaction(true);
    editTx = t;
    editTxChanged = false;
    let changed = false;
    return {
      get open() {
        return t.open;
      },
      execute(command) {
        if (!t.open) {
          return {
            ok: false,
            reason: { code: 'INVALID_VALUE', message: 'The transaction is already closed' },
          };
        }
        const result = t.execute(command);
        if (result.ok && result.event) {
          changed = true;
          editTxChanged = true;
        }
        return result;
      },
      commit: () => t.commit() !== null,
      cancel() {
        if (!t.open) return false;
        t.cancel();
        return changed;
      },
    };
  };
  // 테마(design.md §3.5): 처음 테마와 테마별 호스트 토큰 덮어쓰기(T-052)
  let themeName: ThemeName = options.theme === 'dark' ? 'dark' : 'light';
  const themeOf = (name: ThemeName) => resolveTheme(name, options.themeTokens?.[name]);
  /**
   * 공개 API setView: 탭(subjectAreaId) 밖의 키는 SPEC-CORE-001 setView 명령 하나(T-049, 기록 한 단계)로,
   * 탭은 그 뒤에 기록 없이 바꾼다(SPEC-AREA-001 design.md §3.1). 둘 다 바뀌면 알림은 'command' 다음 'view'
   */
  const setViewApi = (patch: ViewPatch): ViewResult => {
    const schema = store.getSchema();
    const checked = viewCommand(schema, patch);
    if (!checked.ok) return { ok: false, reason: checked.reason };
    const { subjectAreaId: area, ...rest } = patch;
    if (typeof area === 'string' && !schema.subjectAreas.some((a) => a.id === area)) {
      return {
        ok: false,
        reason: { code: 'NOT_FOUND', message: `Subject area "${area}" does not exist` },
      };
    }
    const r = viewCommand(schema, rest);
    if (r.ok && r.command !== null) {
      const result = store.execute(r.command);
      if (!result.ok) return { ok: false, reason: result.reason };
    }
    if (area !== undefined) {
      autoCommit();
      setActiveSubjectArea(raw, area ?? undefined);
    }
    return { ok: true };
  };
  const getView = (): EngineView => viewOf(store.getSchema());
  // 형식(T-055)과 외부 교체(T-054): 에디터마다 따로 둔 등록부
  const formats = createEditorFormats(options.formats);
  const clipboardHooks = (): ClipboardHooks | null => clip.hooks;
  const paster = createApiPaster(store, clipboardHooks);
  const formatApi = {
    listFormats: () => formats.list(),
    serialize: (format: string, previous?: string) =>
      serializeWith(formats, format, store.getSchema(), previous),
    search: (query: string) => searchSchema(store.getSchema(), query),
    // 장식 글은 컬럼 꼴에만, 글이 있을 때만 notes로 더한다(design.md §6.3). hoverInfo 순수 함수는 그대로다
    getHoverInfo: (id: string): HoverInfo | null => {
      const info = hoverInfo(store.getSchema(), id);
      const notes = clip.decor.get(id)?.notes;
      return info?.kind === 'column' && notes ? { ...info, notes } : info;
    },
  };
  const notesOf = (id: string): readonly string[] => clip.decor.get(id)?.notes ?? [];
  // 공개 알림(design.md §8.1). 모델 변경 알림은 렌더링 데이터 반영(syncStore, 아래) 뒤에 낸다
  const events = createEditorEvents();
  const unsubscribeChange = (): (() => void) =>
    store.subscribe((event) => events.emit('change', event));
  let cssWidth = container.clientWidth;
  let cssHeight = container.clientHeight;
  // @MX:WARN: [AUTO] 픽셀 비율은 에디터 수명 중에 바뀐다(창 확대·축소, 배율이 다른 화면으로 옮김). 바뀌면 onResize가 다시 읽는다
  // @MX:REASON: 만들 때 읽은 값을 계속 쓰면 드로잉 버퍼가 옛 배율이라 브라우저가 늘이거나 줄여 합성하고, 1 CSS px 테두리·행 구분선이
  // 패닝·확대 중 흐려지거나 사라진다(2026-11-27 깜빡임, e2e/line-stability.spec.ts). 버퍼 크기·프레임·drawOverview가 같은 값을 써야 한다
  const readPixelRatio = (): number =>
    resolvePixelRatio(win?.devicePixelRatio ?? 1, options.lowEnd);
  let pixelRatio = readPixelRatio();
  let released = false;
  /** 보기 여백(SPEC-UI-005 REQ-FIT-002): 화면 맞춤이 피하는 캔버스 네 변의 띠(CSS px). 처음 값 모두 0 */
  const insets = { top: 0, right: 0, bottom: 0, left: 0 };

  const canvas = doc.createElement('canvas');
  Object.assign(canvas.style, { display: 'block', width: '100%', height: '100%' });
  const buffer = drawingBufferSize(cssWidth, cssHeight, pixelRatio);
  canvas.width = buffer.width;
  canvas.height = buffer.height;
  container.appendChild(canvas);

  const madeGl = createWebGL2ContextSafe(canvas);
  // 깊이 버퍼가 16비트 미만이면 층을 지킬 수 없으므로 WebGL2를 만들 수 없는 환경과 같은 경로(M9 design.md §3.7)
  const rawGl = madeGl !== null && supportsTableLayers(madeGl) ? madeGl : null;
  if (madeGl !== null && rawGl === null) madeGl.getExtension('WEBGL_lose_context')?.loseContext();
  if (rawGl === null) {
    // WebGL2 미지원(null이든 예외든, 깊이 비트 부족): 예외 없이 안내 문구만 둔다 (REQ-ENG-010, T-057)
    container.removeChild(canvas);
    const notice = mountUnsupportedNotice(container);
    // 글자를 그리지 않으므로 크기는 추정 글자 폭으로 정한다
    const data = createRenderData(store.getSchema(), { theme: themeOf(themeName) });
    let viewport = fitBounds(data.bounds(), cssWidth, cssHeight);
    const stopChange = unsubscribeChange();
    // headless 기능(명령·실행 취소·편집 묶음·보기 설정·형식·외부 교체·변경 알림)은 그대로 쓸 수 있다. 상호작용이 없으므로 키보드 초점은 없다
    return (api = {
      execute,
      undo,
      redo,
      beginTransaction,
      ...formatApi,
      load: (input) => loadIntoStore(store, formats, input),
      copySelection: () => null,
      paste: (text, at) =>
        paster.paste(text, at ?? screenToWorld(viewport, cssWidth / 2, cssHeight / 2)),
      focusElement: () => false,
      // 그릴 화면도 선택도 없으므로 다시 배치하지 않는다(위치 없는 테이블의 자동 배치도 하지 않는다)
      relayout() {},
      getNameRect: () => null,
      getCellRect: () => null,
      getElementRect: () => null,
      // 그린 줄도 포인터 상호작용도 없으므로 순서 끌기를 시작하지 않는다(SPEC-UI-003 개정 E11)
      startColumnReorder: () => false,
      drawOverview: () => null,
      describeSelection: () => describeSelectionText(store.getSchema(), [], notesOf),
      // 포인터 상호작용이 없으므로 도구는 늘 고르기다(SPEC-CANVAS-001 K17)
      getTool: () => 'select',
      setTool: () => false,
      getView,
      setView: setViewApi,
      getTheme: () => themeName,
      setTheme(name) {
        if (name === 'light' || name === 'dark') themeName = name;
      },
      getFocus: () => null,
      setFocus() {},
      on: (type, listener) => (type === 'change' ? events.on(type, listener) : () => {}),
      getViewport: () => copyViewport(viewport),
      setViewport(v) {
        viewport = { x: v.x, y: v.y, zoom: clampZoom(v.zoom) };
      },
      zoomBy(factor) {
        viewport = zoomAroundCenter(viewport, factor, cssWidth, cssHeight);
      },
      fitAll() {
        viewport = fitBounds(data.bounds(), cssWidth, cssHeight, insets);
      },
      fitSelection() {},
      // 그린 내용이 없고(렌더링 데이터는 모델 변경과 맞추지 않음) 그리지 않으므로 자동으로 다시 맞추지 않는다(SPEC-UI-005 REQ-FIT-006)
      getContentBounds: () => null,
      setViewInsets(next) {
        if (!released) mergeInsets(insets, next);
      },
      getViewInsets: () => ({ ...insets }),
      getSelection: () => [],
      clearSelection() {},
      // 그리지 않으므로 읽을 프레임이 없다. 손실·복원 알림도 나오지 않는다(on은 change만 연결)
      readFrame: () => null,
      release() {
        if (released) return;
        released = true;
        // 열린 편집 묶음은 알림 없이 닫는다(SPEC-EDIT-001 design.md §5.2)
        editTx?.commit();
        stopChange();
        events.dispose();
        notice.remove();
      },
    });
  }

  const internal =
    typeof __ERD_DEV__ !== 'undefined' && __ERD_DEV__
      ? (options as InternalCreateErdOptions)
      : undefined;
  const recorder = internal?.instrumentation;
  const gl = recorder ? instrumentGL(rawGl, recorder) : rawGl;
  // 해제 때 컨텍스트를 내놓는 확장. 잃은 컨텍스트에서는 getExtension이 null이라 마운트 때 받아 둔다(손실 중 해제, REQ-ENG-025)
  const loseExtension = rawGl.getExtension('WEBGL_lose_context');
  // 글꼴 흐름(design.md §4): 마운트 시점부터 대기 시간을 잰다. 웹 글꼴이 늦게 오면 다음 프레임을 깨운다
  const now = (): number => win?.performance?.now() ?? Date.now();
  const fontOptions = options.fonts ?? {};
  const webFonts = fontOptions.webFonts ?? DEFAULT_WEB_FONTS;
  const fallbackFont = fontOptions.fallback ?? DEFAULT_FALLBACK_FONT;
  const rasterizer = createCanvasRasterizer(doc);
  const webFont =
    webFonts.length === 0 ? null : `${webFonts.map(quoteFamily).join(', ')}, ${fallbackFont}`;
  // 내용 맞춤 크기의 글자 폭(T-050): 글리프 아틀라스와 같은 Canvas2D 진행 폭(같은 글꼴·같은 래스터 크기)이라 그린 글자가 잘리지 않는다.
  // 글꼴을 기다리는 동안은 웹 글꼴 목록으로 잰다(아직 오지 않았으면 브라우저가 대체 글꼴로 잼). 글꼴 흐름 상태나 쓰는 글꼴이 바뀌면
  // 프레임 시작에 다시 잰다 — 웹 글꼴이 도착해도 글꼴 이름(CSS 목록)은 같으므로 이름만 보면 대체 글꼴 폭이 남는다
  let measureFont = webFont ?? fallbackFont;
  let measureKey = '';
  const advances = new Map<string, number>();
  const measure: TextMeasure = (text, size) => {
    const scale = size / rasterizer.fontPx;
    let w = 0;
    for (const ch of text) {
      let a = advances.get(ch);
      if (a === undefined) {
        a = rasterizer.advance?.(ch, measureFont) ?? rasterizer.fontPx * 0.6;
        advances.set(ch, a);
      }
      w += a * scale;
    }
    return w;
  };
  const data = createRenderData(store.getSchema(), { measure, theme: themeOf(themeName) });
  // 장식(SPEC-PLUGIN-002 design.md §6.1): 지도가 바뀔 때만 행 종류·글리프를 고치고 다음 프레임을 건다. 프레임은 플러그인 함수를 부르지 않는다
  clip.redraw = () => {
    if (data.setDecorations(clip.decor)) scheduler.invalidate('dataDirty');
  };
  clip.setTitleScale = (scale) => {
    data.titleScale = scale;
    scheduler.invalidate('dataDirty');
  };
  // 선 끝을 자유 끝으로 바꾸는 명령 연쇄가 지금 그린 대상 외곽을 쓰게 한다(M6). 다른 탭의 선은 모델 값으로 어림한다
  setLineTargetBoxes(raw, (id, area) =>
    (area ?? null) === data.view.subjectAreaId ? lineTargetBoxes(data)(id) : null,
  );
  let viewport = fitBounds(data.bounds(), cssWidth, cssHeight);
  let wake = (): void => {};
  const fonts = createFontFlow({
    webFont,
    fallbackFont,
    ...(fontOptions.timeoutMs === undefined ? {} : { timeoutMs: fontOptions.timeoutMs }),
    now,
    load: createDocumentFontLoader(doc, webFonts, GLYPH_RASTER_PX),
    onChange: () => {
      // 웹 글꼴 첫 사용 비용(글꼴 해석·첫 픽셀 읽기)은 이 알림(프레임 밖)에서 치르고 프레임을 깨운다
      if (webFont !== null) rasterizer.warm?.(webFont);
      wake();
    },
  });
  // 대체 글꼴과 캔버스 첫 사용 비용은 마운트 때 치른다(첫 글리프 프레임이 예산 4 ms를 넘지 않게, design.md §4)
  rasterizer.warm?.(fallbackFont);
  const glyphs = createGlyphSystem({
    rasterizer,
    fonts,
    now,
    recorder,
    ...(internal?.glyphBudgetMs === undefined ? {} : { budgetMs: internal.glyphBudgetMs }),
  });
  const index = createSpatialIndex(
    data,
    internal?.farEdgeCap === undefined ? {} : { farEdgeCap: internal.farEdgeCap },
  );
  /** 켜져 있는 도구의 키를 다시 눌렀을 때 부를 막대 함수(내부 통로 onToolAgain) */
  let onToolAgain: ((tool: Tool) => void) | null = null;
  let interaction: InteractionController | null = null;
  /** drawOverview로 등록한 축소 그림 영역(캔버스 CSS px, T-056) */
  // SPEC-VIEW-001 REQ-VIEW-007: bounds = drawOverview 둘째 인자로 받은 맞출 범위(없거나 잘못되면 null = 내용 범위)
  let overviewRegion: OverviewRegion | null = null;
  // 캔버스 물건 장면(SPEC-CANVAS-001): 렌더러와 상호작용이 같은 장면을 쓴다(끌기·크기 바꾸기 미리보기, 글 편집 중 글 숨김).
  // 컨텍스트 복원 때 새 렌더러도 같은 장면을 받는다(장면은 GL 자원이 아니다)
  const canvasScene = createCanvasScene();
  // 렌더러(셰이더·VAO·버퍼·기호 아틀라스·글리프 페이지 텍스처)는 컨텍스트 복원 때 통째로 다시 만든다(T-058)
  const makeRenderer = () =>
    createRenderer(gl, {
      data,
      canvas: canvasScene,
      glyphs,
      recorder,
      index,
      overlay: (zoom) => interaction?.overlay(zoom) ?? [],
      overview: () => overviewRegion,
      fullUpload: internal?.fullUpload,
      // 저사양 옵션이면 끝 기호 선 가장자리 안티에일리어싱을 끈다(design.md §3.1)
      lowEnd: !!options.lowEnd,
      // 그림자 불투명도는 테마별(design.md §3.5 표기 설정 shadow.opacity). 복원 때 새 렌더러도 같은 테마 이름을 읽는다
      themeName: () => themeName,
    });
  let renderer = makeRenderer();
  /** 진행 중 화면 맞춤 애니메이션(design.md §6.2) */
  let animation: ViewportAnimation | null = null;
  /** 화면 상태 알림(viewportchange): 마지막으로 알린 값과 다를 때만 한 번 낸다 */
  let notifiedViewport = copyViewport(viewport);
  const viewportChanged = (): void => {
    if (released) return;
    const v = viewport;
    if (
      v.x === notifiedViewport.x &&
      v.y === notifiedViewport.y &&
      v.zoom === notifiedViewport.zoom
    )
      return;
    notifiedViewport = copyViewport(v);
    // 칸은 가까운 단계에서만 있다: 배율이 바뀌면 칸 초점을 먼저 맞춘다(SPEC-UI-003 design.md §2.2)
    interaction?.refreshFocus();
    events.emit('viewportchange', copyViewport(v));
  };
  // 계보 조명(T-053): 선택이나 모델이 바뀐 프레임에 다시 계산한다(드래그 프레임은 둘 다 그대로라 계산하지 않는다)
  let lineageSelection = -1;
  let lineageSchema: Schema | null = null;
  const refreshLineage = (): void => {
    const ui = interaction;
    if (!ui) return;
    const schema = store.getSchema();
    if (ui.selection.version === lineageSelection && schema === lineageSchema) return;
    lineageSelection = ui.selection.version;
    lineageSchema = schema;
    data.setLineage(computeLineage(schema, ui.selection.items()));
  };

  // 필요할 때만 그린다: 상태 비트가 켜졌을 때만 다음 프레임 하나를 건다 (REQ-ENG-003, design.md §3.2)
  let frameRequests = 0;
  /** 복원 뒤 첫 프레임을 그리면 contextrestored를 낸다 */
  let restoredPending = false;
  /** 연결 손잡이를 그리는 쪽(내장 UI, ui-host.ts) */
  let onHandles: ((view: HandleView) => void) | null = null;
  let onPreset: ((preset: ConnectPreset) => void) | null = null;
  const liveRoutes = (): boolean => data.tables.count <= LIVE_ROUTE_TABLES;
  /** 큰 도면에서 테이블을 옮기는 중이라 우회 계산을 쉬는가 */
  const routesHeld = (): boolean => interaction?.movingTables() === true && !liveRoutes();
  const scheduler = createFrameScheduler({
    request: (cb) => {
      frameRequests++;
      return win ? win.requestAnimationFrame(cb) : 0;
    },
    cancel: (id) => win?.cancelAnimationFrame(id),
    frame(bits) {
      // 큰 도면의 우회 계산은 여러 프레임에 나눠 한다. 계산만 남은 프레임은 바뀐 것이 없으므로 그리지 않는다
      if (bits === FRAME_BITS.routes) {
        // 테이블을 잡고 있으면 쉰다. 놓는 프레임이 다시 건다
        if (routesHeld()) return [];
        const changed = data.settleRoutes(2 * ROUTE_BUDGET);
        if (data.routesPending) return ['routes'];
        // 다 찾았는데 바뀐 선이 없으면 그릴 것도 없다
        if (!changed) return [];
      }
      let animating = false;
      if (animation) {
        const step = animation.at(now());
        viewport = step.viewport;
        animating = !step.done;
        if (step.done) animation = null;
        viewportChanged();
      }
      // 글리프를 만드는 글꼴이 바뀌었으면(웹 글꼴 도착 등) 그 글꼴로 글자 폭을 다시 재고 테이블 크기를 다시 맞춘다(T-050)
      const font = fonts.font() ?? webFont ?? fallbackFont;
      const key = `${fonts.state}|${font}`;
      if (key !== measureKey) {
        const first = measureKey === '' && font === measureFont;
        measureKey = key;
        measureFont = font;
        if (!first) {
          advances.clear();
          data.setMeasure(measure);
        }
      }
      // 연결 드래그 자동 패닝(SPEC-REL-001 REQ-REL-012): 포인터가 가장자리 띠에 있으면 프레임마다 보기를 옮기고 다음 프레임을 건다
      if (interaction?.autoPan(now())) animating = true;
      // 연결 손잡이에 머물면 관계 종류를 펼친다
      if (interaction?.fanTick(now())) animating = true;
      refreshLineage();
      // 가려진 관계선을 우회시킨다. 큰 도면은 테이블을 옮기는 동안 쉰다(SPEC-REL-001 design.md §10.6)
      // 나눠 하던 계산이 남았으면 그리는 프레임에서는 쉰다(화면을 움직이는 동안 느려지지 않게)
      // 네 변에 나눠 붙인 선의 교차 줄이기는 테이블을 옮기는 동안 미루고, 놓으면 여러 프레임에 나눠 한다
      const moving = interaction?.movingTables() === true;
      if (liveRoutes() && (moving || !data.routesPending)) data.settleRoutes(Infinity, false);
      if (!moving && !data.routesPending) data.settleRoutes(ROUTE_BUDGET);
      // 비율 변화 알림(아래 watchRatio)을 놓쳤어도 그리기 전에 버퍼를 지금 비율로 맞춘다
      if (readPixelRatio() !== pixelRatio) onResize();
      renderer.frame({ viewport, cssWidth, cssHeight, pixelRatio });
      if (interaction) {
        onHandles?.({
          boxes: interaction.connectHandles().map(({ side, rect, hot }) => ({
            side,
            x: (rect.x - viewport.x) * viewport.zoom,
            y: (rect.y - viewport.y) * viewport.zoom,
            hot,
          })),
          fan: interaction.connectFan(),
          fold: interaction.foldButton(),
        });
      }
      if (restoredPending && !released) {
        restoredPending = false;
        events.emit('contextrestored', undefined);
      }
      // 글꼴 대기·예산으로 못 만든 글자가 남았거나 화면 멈춤 확인이 필요하면 다음 프레임을 건다(REQ-ENG-003·006).
      // 애니메이션이 끝나지 않았으면 다음 프레임을 건다(animating)
      const keep: FrameBit[] = [];
      if (renderer.glyphPending) keep.push('glyphPending');
      if (animating) keep.push('animating');
      if (data.routesPending && !routesHeld()) keep.push('routes');
      return keep;
    },
  });
  wake = () => scheduler.invalidate('glyphPending');

  // 컨텍스트 손실·복원(design.md §8, REQ-ENG-011): 손실 이벤트에서 복원을 요청하고(preventDefault) 그리기를 멈춘다.
  // 복원 이벤트에서 GPU 리소스를 CPU 쪽 데이터(렌더링 데이터·글리프 생성기·기호 아틀라스)에서 다시 만들고 전체를 한 번 올린 뒤 그린다.
  // 호스트가 할 일은 없다. 모델·화면 상태·선택은 CPU에만 있으므로 그대로다
  // @MX:WARN: [AUTO] 복원 때 새 렌더러를 만든다 — GPU 리소스를 만드는 모든 코드는 렌더러 생성 안(또는 렌더러가 처음 쓸 때)에 있어야 한다
  // @MX:REASON: 렌더러 밖에서 만든 GPU 리소스는 복원 뒤 다시 만들어지지 않아 빈 화면이 되고, 복원마다 따로 만들면 누수가 된다(AC-ENG-011 살아 있는 리소스 수)
  const lossWatch = watchContextLoss(canvas, {
    onLost() {
      if (released) return;
      scheduler.suspend();
      restoredPending = false;
      events.emit('contextlost', undefined);
    },
    onRestored() {
      if (released) return;
      // 글리프 아틀라스는 보이는 글자부터 다시 만든다(design.md §8): 아틀라스를 비우면 새 글리프 층이 예산 안에서 다시 만든다
      glyphs.atlas.clear();
      recorder?.recordAtlasClear();
      renderer = makeRenderer();
      restoredPending = true;
      scheduler.invalidate('dataDirty');
      scheduler.resume();
    },
  });

  // @MX:WARN: [AUTO] "움직임" 표시는 setView·moveTo 두 곳에서만 세운다. 크기·픽셀 비율 변화(onResize)는 일부러 빠진다
  // @MX:REASON: 처음 맞춤 뒤 화면이 그대로일 때만 첫 여백 변경이 한 번 다시 맞춘다(SPEC-UI-005 REQ-FIT-004·005). 새 카메라 이동 길을 만들면
  // 이 둘 중 하나를 거쳐야 다시 맞춤이 사용자·호스트가 옮긴 화면을 덮지 않는다. 다시 맞춤 자신도 setView를 거쳐 한 번을 쓴다
  // @MX:SPEC: SPEC-UI-005
  let moved = false;
  /**
   * 위치 없는 테이블이 임시 격자에 있는 동안 전체에 맞춘 화면인가. 배치 결과가 오면 새 자리에 다시 맞춘다.
   * 그 사이에 화면이 다른 까닭으로 움직이면(setView·moveTo) 풀린다
   */
  let refitOnPlaced = false;
  const awaitPlaced = (): void => {
    refitOnPlaced = store.getSchema().tables.some((t) => t.position === undefined);
  };
  awaitPlaced();
  /** 즉시 이동. 사용자 입력·API가 부르며 진행 중 애니메이션을 멈춘다 */
  const setView = (v: Viewport): void => {
    if (released) return;
    moved = true;
    refitOnPlaced = false;
    animation = null;
    viewport = { x: v.x, y: v.y, zoom: clampZoom(v.zoom) };
    scheduler.invalidate('viewDirty');
    viewportChanged();
  };
  /** 화면 맞춤 이동: prefers-reduced-motion이거나 알 수 없으면 즉시, 아니면 짧은 애니메이션(design.md §6.2) */
  const moveTo = (target: Viewport): void => {
    if (released) return;
    moved = true;
    refitOnPlaced = false;
    const reduced = win?.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? true;
    if (reduced) {
      setView(target);
      return;
    }
    animation = createViewportAnimation(viewport, target, now(), cssWidth, cssHeight);
    scheduler.invalidate('animating');
  };

  /** 애니메이션 없는 전체 맞춤 */
  const fitNow = (): void => {
    setView(fitBounds(data.bounds(), cssWidth, cssHeight, insets));
    awaitPlaced();
  };

  const size = () => ({ width: cssWidth, height: cssHeight });
  // 초점이 보여야 할 세로 범위. 아래 여백에는 한쪽 구석의 보기 카드가 들어 있을 수 있어, 폭을 가로지르는 막대까지만 뺀다
  let barBottom = Infinity;
  const visibleBand = () => ({
    top: insets.top,
    bottom: cssHeight - Math.min(insets.bottom, barBottom),
  });
  // 컨테이너 크기·픽셀 비율 변화(T-052): 드로잉 버퍼를 새 크기·비율에 맞추고 화면 중심(월드)과 배율을 유지한다.
  // 비율만 바뀌면 화면 위치는 그대로라 위치 변경을 알리지 않는다
  const onResize = (): void => {
    if (released) return;
    const width = container.clientWidth;
    const height = container.clientHeight;
    const ratio = readPixelRatio();
    const sized = width !== cssWidth || height !== cssHeight;
    if (!sized && ratio === pixelRatio) return;
    if (sized) {
      viewport = resizeViewport(viewport, cssWidth, cssHeight, width, height);
      animation = null;
      cssWidth = width;
      cssHeight = height;
    }
    pixelRatio = ratio;
    const next = drawingBufferSize(cssWidth, cssHeight, pixelRatio);
    canvas.width = next.width;
    canvas.height = next.height;
    scheduler.invalidate('viewDirty');
    if (sized) viewportChanged();
  };
  const ResizeObserverCtor = (win as (Window & typeof globalThis) | null)?.ResizeObserver;
  const resizeObserver = ResizeObserverCtor ? new ResizeObserverCtor(onResize) : null;
  resizeObserver?.observe(container);
  // 픽셀 비율 변화는 크기 관찰로 오지 않는다(CSS 크기 그대로): 지금 비율의 resolution 미디어 질의가 풀리면 다시 읽고 새 비율로 다시 건다.
  // addEventListener가 없는 질의 객체(옛 Safari, 시험 대역)에서는 걸지 않는다 — 그때는 다음 프레임 직전 확인이 맞춘다
  let ratioQuery: Partial<MediaQueryList> | null = null;
  const watchRatio = (): void => {
    ratioQuery = win?.matchMedia?.(`(resolution: ${win.devicePixelRatio}dppx)`) ?? null;
    ratioQuery?.addEventListener?.('change', onRatio, { once: true });
  };
  const onRatio = (): void => {
    if (released) return;
    watchRatio();
    onResize();
  };
  watchRatio();
  // 거부 이유 문구(design.md §6.5)와 초점 변경 알림(design.md §6.3)
  const rejection = createRejectionView(canvas, container, size);
  const copyFocus = (f: FocusValue | null): FocusValue | null => (f ? { ...f } : null);
  interaction = createInteraction(
    {
      store,
      data,
      index,
      getViewport: () => viewport,
      setViewport: setView,
      invalidate: () => {
        if (!released) scheduler.invalidate('dataDirty');
      },
      size,
      visibleBand,
      reject: (message, anchor) => {
        if (!released) rejection.show(message, anchor);
      },
      connectPresetPicked: (preset) => onPreset?.(preset),
      focusChanged: (focus) => {
        if (!released) events.emit('focuschange', copyFocus(focus));
      },
      selectionChanged: (ids) => events.emit('selectionchange', [...ids]),
      hoverChanged: (target) => events.emit('hover', target ? { ...target } : null),
      // SPEC-REL-001 M3: 메뉴·키보드 목록 요청(REQ-REL-016·017)
      contextMenu: (request) => events.emit('contextmenu', { ...request }),
      connectRequest: (tableId) => events.emit('connectrequest', tableId),
      // SPEC-UI-003 REQ-TED-004: 칸 편집·컬럼 추가 요청
      editRequest: (request) => events.emit('editrequest', { ...request }),
      // 보기 단축키: 공개 API와 같은 동작(확대·축소 배율은 내장 UI 확대 버튼과 같다)
      viewAction: (action) => {
        if (!api) return;
        if (action === 'zoomIn' || action === 'zoomOut')
          api.zoomBy(action === 'zoomIn' ? 1.25 : 0.8);
        else api[action]();
      },
      // 배치 단축키(SPEC-LAYOUT-001 REQ-LAY-032): 공개 API와 같은 동작
      arrange: (target) => api?.relayout(target),
      // SPEC-CANVAS-001 M3: 편집 도구 알림, 캔버스 커서, 물건 미리보기 장면
      toolChanged: (tool) => {
        if (!released) events.emit('toolchange', tool);
      },
      toolAgain: (tool) => onToolAgain?.(tool),
      setCursor: (cursor) => {
        canvas.style.cursor = cursor;
      },
      canvas: canvasScene,
    },
    {
      marqueeMode: internal?.marqueeMode ?? DEFAULT_MARQUEE_MODE,
      mac: isMacPlatform(win?.navigator?.platform),
      ...(options.readOnly === undefined ? {} : { readOnly: options.readOnly }),
      ...(options.emptyAreaDrag === undefined ? {} : { emptyAreaDrag: options.emptyAreaDrag }),
      ...(options.keymap === undefined ? {} : { keymap: options.keymap }),
      ...(internal?.snap === undefined ? {} : { snap: internal.snap }),
      clipboardHooks,
    },
  );
  const ui = interaction;
  // 글 편집 칸이 덮은 물건(내부 통로, ui-host.ts): 그 물건 글을 그리지 않는다
  registerEditingObject(container, (objectId) => {
    if (!released) ui.setEditingObject(typeof objectId === 'string' ? objectId : null);
  });
  // 편집 도구 막대 통로(내부, ui-host.ts): 도형 모양, 동작에 걸린 키(단축키 표시), 실행 취소 가능 여부
  registerCanvasTools(container, {
    setShapeKind: (kind) => {
      if (!released) ui.setShapeKind(kind);
    },
    setLineStyle: (style) => {
      if (!released) ui.setLineStyle(style);
    },
    setConnectPreset: (preset) => {
      if (!released) ui.setConnectPreset(preset);
    },
    onConnectHandles: (listener) => {
      onHandles = listener;
      if (!released) ui.setHandlesPainted(listener !== null);
    },
    onConnectPreset: (listener) => {
      onPreset = listener;
    },
    onToolAgain: (listener) => {
      onToolAgain = listener;
    },
    setBarBottom: (px) => {
      barBottom = px;
    },
    visibleBand,
    mac: isMacPlatform(win?.navigator?.platform),
    actionKeys: (action) => {
      const given = options.keymap?.[action];
      return (given === undefined ? DEFAULT_KEYMAP[action] : given) ?? [];
    },
    run: (action) => !released && ui.runAction(action),
    selectTables: (ids) => {
      if (!released) ui.select(ids.map((id) => ({ kind: 'table', id })));
    },
    canUndo: () => !released && (pendingEdit() || store.canUndo()),
    canRedo: () => !released && !pendingEdit() && store.canRedo(),
  });
  const unsubscribe = syncStore(store, data, () => {
    // 지운 요소를 선택에서 뺀다(실행 취소·외부 교체 포함)
    ui.pruneSelection();
    scheduler.invalidate('dataDirty');
  });
  const stopChange = unsubscribeChange();
  scheduler.invalidate('dataDirty');

  // 선택 배치의 탭 문맥(SPEC-LAYOUT-001 design.md §13.3): 지금 탭의 상자 물건(선 제외)과 그룹 접힘·접힌 제목 상자
  const contextOf = (schema: Schema, area: SubjectArea | undefined): LayoutTabContext => {
    const boxes = visibleObjects(schema, area?.id ?? null).filter((o) => !isLineObject(o));
    const obstacles = new Float64Array(4 * boxes.length);
    const obstacleBack = new Uint8Array(boxes.length);
    boxes.forEach((o, k) => {
      const r = objectRect(o, data.textWidth);
      obstacles.set([r.x, r.y, r.w, r.h], 4 * k);
      obstacleBack[k] = canvasLayerOf(o) === 'back' ? 1 : 0;
    });
    const groupCollapsed = Uint8Array.from(schema.groups, (g) =>
      isFolded('group', g, area) ? 1 : 0,
    );
    const groupTitle = new Float64Array(4 * schema.groups.length).fill(NaN);
    schema.groups.forEach((group, k) => {
      if (!isFolded('group', group, area)) return;
      const g = data.groups.indexOf(group.id);
      if (g < 0) return;
      const r = data.groups.rect(g);
      groupTitle.set([r.x, r.y, r.w, r.h], 4 * k);
    });
    return { obstacles, obstacleBack, groupCollapsed, groupTitle };
  };
  // 자동 배치 되풀이 정리(render/refine.ts): 마지막으로 배치한 자리 그대로 다시 누르면 처음부터 배치하지 않고 조금씩 정리한다
  let arrangedAt: string | null = null;
  let refining = false;
  const placement = (): string => {
    const schema = store.getSchema();
    const area = activeArea(schema);
    const at = schema.tables.map((t) => [t.id, visiblePosition(t, area)]);
    return JSON.stringify([area?.id, at]);
  };
  const refine = (): void => {
    const schema = store.getSchema();
    const area = activeArea(schema);
    if (refining || (area?.tableIds ?? schema.tables).length > REFINE_MAX_TABLES) return;
    refining = true;
    const current = (): boolean => !released && store.getSchema() === schema;
    const { obstacles, obstacleBack } = contextOf(schema, area);
    const objects = Array.from(obstacleBack, (back, k) => {
      const [x, y, w, h] = obstacles.subarray(4 * k) as unknown as [number, number, number, number];
      return { back, x, y, w, h };
    });
    void loadLayoutRunner()
      .then((runner) =>
        runner.refineLayout(createRenderData(schema, { measure }), schema, {
          blocked: objects.filter((o) => o.back === 0),
          frames: objects.filter((o) => o.back === 1),
          pause: () => new Promise((next) => setTimeout(() => next(current()))),
        }),
      )
      .then((moves) => {
        if (!moves || !current()) return;
        if (moves.size === 0) {
          rejection.show(REFINED_MESSAGE, { kind: 'center' });
          return;
        }
        const ids = [...moves.keys()];
        const positions = [...moves.values()].flatMap(({ x, y }) => [x, y]);
        const all = ids.map((_, k) => k);
        store.execute(
          area
            ? areaRelayoutCommand({ ids }, positions, all, area)
            : relayoutCommand({ ids }, positions),
        );
        arrangedAt = placement();
      })
      .catch((error: unknown) => console.warn('erd-js: layout refinement failed', error))
      .finally(() => {
        refining = false;
      });
  };
  // 자동 배치 워커 연동(design.md §7, REQ-ENG-020). 저장소 구독 순서: 렌더링 데이터 반영(syncStore) 뒤에 배치 조정이 이벤트를 받는다.
  // 그래서 tableOf(렌더링 데이터의 모델 객체)는 이벤트 시점의 모델과 같다
  const layout = createLayoutCoordinator({
    store,
    transport: createLayoutTransport({
      createWorker: internal?.layoutWorker ?? defaultLayoutWorkerFactory(win),
      setTimeout: (fn, ms) => (win ?? globalThis).setTimeout(fn, ms) as unknown as number,
      clearTimeout: (id) => (win ?? globalThis).clearTimeout(id),
      warn: (message) => console.warn(message),
    }),
    sizeOf(tableId) {
      const i = data.tables.indexOf(tableId);
      if (i < 0) return undefined;
      const r = data.tables.rect(i);
      return { width: r.w, height: r.h };
    },
    tableOf(tableId) {
      const i = data.tables.indexOf(tableId);
      return i < 0 ? undefined : data.tableAt(i);
    },
    contextOf,
    arranged(changed) {
      arrangedAt = placement();
      // 이미 자동 배치 그대로였으면 바로 정리한다
      if (!changed) refine();
    },
    // @MX:WARN: [AUTO] 자동 위치는 저장소 변경 이벤트가 없으므로 렌더링 데이터를 여기서 직접 맞춘다
    // @MX:REASON: syncStore를 거치지 않는 유일한 모델 변경 경로다. setSchema·syncTable이 data.version을 올려야 글리프·공간 인덱스가 새 위치를 안다
    autoApplied(tableIds) {
      if (released) return;
      const schema = store.getSchema();
      data.setSchema(schema);
      const wanted = new Set(tableIds);
      for (const table of schema.tables) if (wanted.has(table.id)) data.syncTable(table);
      scheduler.invalidate('dataDirty');
      if (refitOnPlaced) {
        // 사용자·호스트의 움직임이 아니므로 첫 여백 변경의 다시 맞춤은 그대로 남겨 둔다
        const before = moved;
        fitNow();
        moved = before;
      }
    },
  });
  // 위치 없는 테이블: 첫 프레임은 임시 격자(렌더링 데이터), 결과는 다음 작업 이후에 온다
  layout.placePending();

  // 입력 연결: 캔버스 포인터·휠, 컨테이너 키. 컨테이너가 초점을 받을 수 있어야 키(스페이스 등)를 받는다(design.md §6.3)
  canvas.style.touchAction = 'none';
  if (!container.hasAttribute('tabindex')) container.tabIndex = 0;
  // 키·포인터 누르기·휠이 오면 열린 거부 이유 문구를 닫는다(design.md §6.5 "다음 입력에서 닫는다")
  const detachInput = attachDomInput(canvas, container, ui, rejection.hide);

  /** 선택한 요소가 놓인 테이블들의 경계 상자(컬럼은 그 테이블, 그룹은 그룹 상자, 관계는 두 끝 테이블) */
  const selectionBounds = (): Rect | null => {
    const rects: Rect[] = [];
    const tableRect = (id: string): void => {
      const i = data.tables.indexOf(id);
      if (i >= 0) rects.push(data.tables.rect(i));
    };
    const relationships = new Map(store.getSchema().relationships.map((r) => [r.id, r]));
    for (const e of ui.selection.items()) {
      if (e.kind === 'table') tableRect(e.id);
      else if (e.kind === 'column') tableRect(e.tableId);
      else if (e.kind === 'group') {
        const g = data.groups.indexOf(e.id);
        if (g >= 0) rects.push(data.groups.rect(g));
      } else {
        const rel = relationships.get(e.id);
        if (rel) {
          tableRect(rel.parentTableId);
          tableRect(rel.childTableId);
        }
      }
    }
    return boundsOfRects(rects);
  };

  internal?.onInternals?.({
    store,
    renderData: data,
    scheduler,
    index,
    hitTest: (x, y) => hitTest(index, x, y, viewport.zoom),
    marquee: (rect, mode) => marqueeTables(index, rect, mode),
    glyphs,
    fontState: () => fonts.state,
    interaction: ui,
    frameRequests: () => frameRequests,
    layoutStats: () => layout.stats(),
    moveTables(moves) {
      const moved = released ? 0 : moveTables(data, moves);
      if (moved > 0) scheduler.invalidate('dataDirty');
      return moved;
    },
  });

  /** 공개 getCellRect 본체. startColumnReorder의 "줄이 그려짐" 판정도 같은 값을 쓴다(SPEC-UI-003 design.md §16.3) */
  const cellRectApi: ErdEditor['getCellRect'] = (columnId, field) => {
    const owner = store.getSchema().tables.find((t) => t.columns.some((c) => c.id === columnId));
    const r =
      owner && cellRect(data, viewport.zoom, owner.id, columnId, field, options.readOnly === true);
    return r ? { ...snappedRect(r, viewport), virtual: r.virtual } : null;
  };

  return (api = {
    execute,
    undo,
    redo,
    beginTransaction,
    getView,
    setView: setViewApi,
    getTheme: () => themeName,
    setTheme(name) {
      if (released || (name !== 'light' && name !== 'dark') || name === themeName) return;
      themeName = name;
      data.setTheme(themeOf(name));
      scheduler.invalidate('dataDirty');
      // 테마가 실제로 바뀔 때만 한 번(SPEC-UI-003 개정 E10). 내장 UI가 이 알림으로 부품 테마를 다시 적는다
      events.emit('themechange', name);
    },
    getFocus: () => copyFocus(ui.focus),
    setFocus(target) {
      if (!released) ui.setFocus(target);
    },
    on: (type, listener) => events.on(type, listener),
    ...formatApi,
    load: (input) => loadIntoStore(store, formats, input),
    copySelection: () => ui.copy(),
    getNameRect(id) {
      const r = nameRectWorld(data, measure, viewport.zoom, id, index);
      if (!r) return null;
      const { x, y, zoom } = viewport;
      return { x: (r.x - x) * zoom, y: (r.y - y) * zoom, width: r.w * zoom, height: r.h * zoom };
    },
    // @MX:ANCHOR: [AUTO] 칸 화면 사각형의 공개 입구 — 내장 UI의 칸 편집기 덮기(U-55), 가상 칸의 떠 있는 칸, 컬럼 옆 도구의 보임 판정과 startColumnReorder의 시작 조건이 이 값에 기댄다
    // @MX:REASON: SPEC-ENGINE-001 §8.1 공개 API 닫힌 목록 항목이다(개정 E3). 분할(빈틈없는 진짜 칸, 가상 칸 = 행 오른쪽 끝 + 16)이나 null 조건을 바꾸면 AC-TED-009 (2)와 UI 부품 자리가 함께 깨진다
    getCellRect: cellRectApi,
    getElementRect(id) {
      // 캔버스 물건이면 그 사각형(지금 탭에 보일 때만, SPEC-CANVAS-001 §4.4 글 편집 칸 자리)
      const r =
        tableOrColumnRect(data, viewport.zoom, id) ??
        (data.schema.canvasObjects?.some((o) => o.id === id)
          ? elementRect(data, { kind: 'canvasObject', id })
          : null);
      return r && snappedRect(r, viewport);
    },
    getTool: () => ui.tool,
    setTool: (tool) => !released && isTool(tool) && ui.setTool(tool),
    // @MX:ANCHOR: [AUTO] 호스트 요소 누름에서 컬럼 순서 끌기를 여는 공개 입구 — 내장 UI의 순서 손잡이(ui/column-tools.ts)와 호스트 손잡이가 부른다
    // @MX:REASON: SPEC-ENGINE-001 §8.1 공개 API 닫힌 목록 항목이다(개정 E11). 캔버스 안 순서 구역과 같은 reordering 상태·표시선·moveColumn 명령을 써야 한다 — 따로 끌기를 만들면 두 경로가 어긋난다
    startColumnReorder(columnId, event) {
      // 주 버튼이고 그 줄이 그려질 때만(getCellRect 이름 칸과 같은 판정). 읽기 전용·진행 중인 끌기·모르는 컬럼은 상호작용이 거른다
      if (released || event.button !== 0 || !cellRectApi(columnId, 'name')) return false;
      const box = canvas.getBoundingClientRect();
      const at = { x: event.clientX - box.left, y: event.clientY - box.top };
      return ui.startReorder(columnId, at, () => {
        // 활성 포인터가 아니면(합성 이벤트 등) 캡처가 예외를 낸다: 시작하지 않는다(design.md §16.3 계약)
        try {
          canvas.setPointerCapture(event.pointerId);
        } catch {
          return false;
        }
        // 캔버스 누름과 같다: 컨테이너가 초점을 가져야 Escape를 엔진이 받는다
        container.focus({ preventScroll: true });
        return true;
      });
    },
    drawOverview(rect, bounds) {
      if (released) return null;
      overviewRegion =
        rect === null || typeof rect !== 'object'
          ? null
          : {
              x: rect.x,
              y: rect.y,
              width: rect.width,
              height: rect.height,
              bounds: validBounds(bounds),
            };
      scheduler.invalidate('viewDirty');
      // 결정 D1(SPEC-UI-001): 그리기와 같은 자르기(deviceRectOf)·맞춤(overviewFit)으로 영역 전체의 월드 범위를 돌려준다
      if (!overviewRegion) return null;
      const device = deviceRectOf(
        overviewRegion,
        pixelRatio,
        Math.max(1, Math.round(cssWidth * pixelRatio)),
        Math.max(1, Math.round(cssHeight * pixelRatio)),
      );
      if (!device) return null;
      const width = device.width / pixelRatio;
      const height = device.height / pixelRatio;
      const fit = overviewFit(overviewRegion.bounds ?? data.bounds(), width, height);
      return fit && { x: fit.x, y: fit.y, width: width / fit.zoom, height: height / fit.zoom };
    },
    describeSelection: () =>
      describeSelectionText(store.getSchema(), ui.selection.items(), notesOf),
    paste: (text, at) =>
      paster.paste(text, at ?? screenToWorld(viewport, cssWidth / 2, cssHeight / 2)),
    focusElement(id) {
      if (released) return false;
      const schema = store.getSchema();
      const target = focusTarget(schema, id);
      // 그룹 ID, 또는 접힌 그룹에 숨은 테이블·그 컬럼·자식 끝이 숨은 관계면 그 그룹(SPEC-EDIT-001 REQ-EDIT-011). collapsed는 바꾸지 않는다
      const gid = schema.groups.some((g) => g.id === id)
        ? id
        : target && data.collapsedGroupOf(target.tableId);
      if (gid) {
        const g = data.groups.indexOf(gid);
        if (g < 0 || isHidden(data.groups.flags.array[g] as number)) return false;
        ui.select([{ kind: 'group', id: gid }]);
        ui.keyboardFocus(gid);
        moveTo(fitBounds(data.groups.rect(g), cssWidth, cssHeight, insets));
        return true;
      }
      // 캔버스 물건(SPEC-CANVAS-001 REQ-CAN-021): 지금 탭에 보이면 고르고 초점을 주고 그 물건 가운데로(배율 그대로)
      const object = target ? null : focusObject(schema, id);
      if (object) {
        ui.select([{ kind: 'canvasObject', id: object.id }]);
        ui.keyboardFocus(object.id);
        const r = objectRect(object, data.textWidth, undefined, lineTargetBoxes(data));
        const zoom = viewport.zoom;
        moveTo({
          x: r.x + r.w / 2 - cssWidth / 2 / zoom,
          y: r.y + r.h / 2 - cssHeight / 2 / zoom,
          zoom,
        });
        return true;
      }
      const i = target ? data.tables.indexOf(target.tableId) : -1;
      if (!target || i < 0) return false;
      ui.select([target.element]);
      // 키보드 초점도 그 요소로(SPEC-VIEW-001 DV9, design.md §7.4): 키보드 방식이 켜져 포커스 모양이 보인다
      ui.keyboardFocus(id);
      const r = data.tables.rect(i);
      const zoom = viewport.zoom;
      moveTo({
        x: r.x + r.w / 2 - cssWidth / 2 / zoom,
        y: r.y + r.h / 2 - cssHeight / 2 / zoom,
        zoom,
      });
      return true;
    },
    getViewport: () => copyViewport(viewport),
    setViewport: setView,
    zoomBy(factor) {
      setView(zoomAroundCenter(viewport, factor, cssWidth, cssHeight));
    },
    fitAll() {
      moveTo(fitBounds(data.bounds(), cssWidth, cssHeight, insets));
      awaitPlaced();
    },
    fitSelection() {
      const bounds = selectionBounds();
      if (bounds) moveTo(fitBounds(bounds, cssWidth, cssHeight, insets));
    },
    getContentBounds() {
      const b = released ? null : data.bounds();
      return b && { x: b.x, y: b.y, width: b.w, height: b.h };
    },
    setViewInsets(next) {
      // 저장된 여백을 실제로 바꾼 첫 호출이 움직이지 않은 화면에서 오면 애니메이션 없이 그때의 fitAll 화면으로(SPEC-UI-005 REQ-FIT-004)
      if (!released && mergeInsets(insets, next) && !moved) fitNow();
    },
    getViewInsets: () => ({ ...insets }),
    getSelection: () => ui.selection.ids(),
    clearSelection() {
      if (!released) ui.select([]);
    },
    relayout(target) {
      if (released) return;
      if (target === 'all') {
        if (arrangedAt === placement()) refine();
        else layout.relayout(null);
      } else if (target === 'selection') {
        layout.relayout(selectionTableIds(store.getSchema(), ui.selection.items()));
      } else if (target === 'overlaps') {
        // 선택이 있으면 그 가운데 겹친 표만, 없으면 지금 탭의 겹친 표 모두(SPEC-LAYOUT-001 REQ-LAY-030)
        const items = ui.selection.items();
        layout.fixOverlaps(items.length === 0 ? null : selectionTableIds(store.getSchema(), items));
      }
    },
    readFrame() {
      // 손실 중·해제 뒤에는 읽을 드로잉 버퍼가 없다
      if (released || lossWatch.lost || rawGl.isContextLost()) return null;
      // 같은 작업 안에서 그리고 바로 읽는다: preserveDrawingBuffer 없이도 합성 전이라 버퍼가 남아 있다(design.md §8)
      if (!routesHeld()) data.settleRoutes();
      if (!scheduler.drawNow()) return null;
      const width = rawGl.drawingBufferWidth;
      const height = rawGl.drawingBufferHeight;
      const pixels = new Uint8Array(width * height * 4);
      rawGl.readPixels(0, 0, width, height, rawGl.RGBA, rawGl.UNSIGNED_BYTE, pixels);
      // GL은 아래 줄부터 돌려준다. 이미지는 위 줄부터
      const out = new Uint8ClampedArray(pixels.length);
      const stride = width * 4;
      for (let row = 0; row < height; row++) {
        out.set(pixels.subarray(row * stride, (row + 1) * stride), (height - 1 - row) * stride);
      }
      const ImageDataCtor = (win as (Window & typeof globalThis) | null)?.ImageData;
      return ImageDataCtor
        ? new ImageDataCtor(out, width, height)
        : ({ data: out, width, height, colorSpace: 'srgb' } as ImageData);
    },
    release() {
      if (released) return;
      released = true;
      // 열린 편집 묶음은 알림 없이 닫는다(SPEC-EDIT-001 design.md §5.2)
      editTx?.commit();
      // 이벤트 연결을 먼저 끊는다: 아래 loseContext가 일으키는 손실 이벤트를 알리지 않고 복원도 요청하지 않는다.
      // 손실 중이었으면 복원 대기를 그만둔다(REQ-ENG-025)
      lossWatch.detach();
      layout.dispose();
      ui.cancel();
      rejection.hide();
      events.dispose();
      detachInput();
      resizeObserver?.disconnect();
      ratioQuery?.removeEventListener?.('change', onRatio);
      scheduler.dispose();
      fonts.dispose();
      unsubscribe();
      stopChange();
      if (!rawGl.isContextLost()) loseExtension?.loseContext();
      try {
        container.removeChild(canvas);
      } catch {
        // 호스트가 이미 떼어 냈다. 해제는 예외를 내지 않는다
      }
    },
  });
}
