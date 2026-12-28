// 시험 페이지(harness-entry.ts)가 window에 거는 조작 객체의 타입. 시험 코드(*.spec.ts)의 page.evaluate 안에서 쓴다.
import type { Command } from '../../src/model/commands/types.js';
import type { LowEndOption } from '../../src/render/context.js';
import type { FrameRecord, LiveResources } from '../../src/render/instrumentation.js';
import type { Notation, Viewport } from '../../src/model/types.js';
import type { HitResult } from '../../src/render/spatial-index/hit-test.js';
import type { ViewRect } from '../../src/render/spatial-index/culling.js';
import type { GuideLine } from '../../src/interaction/guides.js';
import type { SelectedElement } from '../../src/interaction/selection.js';
import type { MarqueeMode } from '../../src/render/spatial-index/marquee.js';
import type { ThemeName } from '../../src/render/theme.js';
import type { EngineView, ViewPatch } from '../../src/render/view-settings.js';

/** 직렬화해 시험 쪽으로 넘기는 프레임 요약(호출 목록·그려진 테이블 목록 대신 개수만) */
export type FrameSummary = Omit<
  FrameRecord,
  'calls' | 'glyphsGenerated' | 'drawnTableIds' | 'drawnRowCounts' | 'rankUploads'
> & {
  readonly glyphsGenerated: number;
  /** 그려진 테이블 인스턴스 수 */
  readonly drawnTables: number;
};

/** 기호 인스턴스 기록(render-data/symbols.ts SymbolInstance와 같은 모양, 직렬화용) */
export interface SymbolSummary {
  readonly kind: string;
  readonly owner: string;
  readonly role: 'parent' | 'child' | 'column';
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly color: readonly number[];
  /** GPU에 올린 인스턴스의 UV [u0, v0, u1, v1](u0 > u1이면 좌우 뒤집기). 같은 사각형 인스턴스를 찾지 못하면 없음(T-083 AC-ENG-008 (9)) */
  readonly uv?: readonly [number, number, number, number];
}

/**
 * 끝 기호 선 부품 기록(M9 T-092·T-093, AC-ENG-008 (9)~(12)). 좌표는 월드. part: 'bar' | 'crow' | 'ring' | 'disc'(점·갈림점) |
 * 'diamond' | 'letter-P' | 'letter-Z' | 'letter-1' | 'junction'. 획 굵기는 관계선과 같은 유니폼이라 기록하지 않는다
 */
export interface MarkerPartSummary {
  readonly relationshipId: string;
  readonly role: 'parent' | 'child' | 'junction';
  readonly part: string;
  readonly shape:
    | {
        readonly type: 'line';
        readonly x0: number;
        readonly y0: number;
        readonly x1: number;
        readonly y1: number;
      }
    | {
        readonly type: 'ring' | 'disc';
        readonly cx: number;
        readonly cy: number;
        readonly r: number;
      }
    | { readonly type: 'diamond'; readonly points: readonly (readonly [number, number])[] };
}

/** 관계선 기하 기록(AC-ENG-008) */
export interface EdgeGeometry {
  readonly id: string;
  readonly identifying: boolean;
  /** 모양 비트의 점선 비트 */
  readonly dashed: boolean;
  /** 숨기지 않은 선분 [x0, y0, x1, y1] */
  readonly segments: readonly (readonly number[])[];
  /** 선분마다 경로 오프셋(부모 옆면에서 그 선분 시작점까지 선을 따라 잰 거리, T-072) */
  readonly along: readonly number[];
  /** 경로 전체 길이와 양 끝 실선 길이(관계선 인스턴스 기록, T-072) */
  readonly total: number;
  readonly solidHead: number;
  readonly solidTail: number;
  /** 줄기 열쇠(T-071) */
  readonly trunk: string;
  /** 옆면 공간 배정 기록(공간 키 `테이블|옆면`, 순번, 통로 거리 o, T-077). 그리지 않는 관계면 null */
  readonly lane: { readonly space: string; readonly rank: number; readonly offset: number } | null;
  readonly parent: {
    readonly tableId: string;
    readonly columnId: string;
    readonly x: number;
    readonly y: number;
  };
  readonly child: {
    readonly tableId: string;
    readonly columnId: string;
    readonly x: number;
    readonly y: number;
  };
}

export interface RendererInfo {
  readonly webgl2: boolean;
  readonly renderer: string;
  readonly vendor: string;
  readonly version: string;
  readonly userAgent: string;
}

/** 시험용 웹 글꼴 응답(AC-ENG-006): 지연(ms), 응답 실패(HTTP 404), 또는 웹 글꼴을 정하지 않음('none') */
export type FontServe = { readonly delayMs?: number; readonly fail?: boolean } | 'none';

export interface MountOptions {
  /** 벤치마크 데이터 테이블 수(1,000 / 5,000 / 10,000) */
  readonly tables: number;
  readonly lowEnd?: LowEndOption;
  /** AC-ENG-007 대상 테이블(관계 5개)을 더한다(test/support/drag-subject.ts) */
  readonly dragSubject?: boolean;
  /**
   * 'edges'면 AC-ENG-008 데이터(test/support/edge-schema.ts), 'glyphs'면 AC-ENG-006 데이터(test/support/glyph-schema.ts),
   * 'selection'이면 AC-ENG-013 데이터(test/support/selection-schema.ts), 'view'면 AC-ENG-017 데이터(view-schema.ts),
   * 'lineage'면 AC-ENG-018 데이터(lineage-schema.ts), 'notation'이면 AC-ENG-005 (4)·(5) 표기 개정 데이터(notation-schema.ts, 테이블 Q)를
   * 벤치마크 대신 쓴다(tables는 무시)
   */
  readonly fixture?:
    'edges' | 'glyphs' | 'selection' | 'view' | 'lineage' | 'notation' | 'layering' | 'markers';
  /** M9 층 판정: 이 모델을 그대로 띄운다(비교 장면). fixture·tables보다 먼저 */
  readonly schema?: import('../../src/model/types.js').Schema;
  /** M9: 벤치마크 데이터에 층 판정 테이블을 더한다(test/support/layering-schema.ts withLayering) */
  readonly layeringBench?: boolean;
  /** M9 대조용: L을 모델 순서상 U 뒤에(처음부터 L이 위) */
  readonly lOnTop?: boolean;
  /** M9: 모델에서 뺄 테이블·관계(비교 장면) */
  readonly exclude?: {
    readonly tables?: readonly string[];
    readonly relationships?: readonly string[];
  };
  /** 모델 보기 설정의 그림자(tableShadow) */
  readonly shadow?: boolean;
  /** 읽기 전용 에디터(호스트 옵션) */
  readonly readOnly?: boolean;
  /** 영역 선택 방식(개발 빌드 내부 옵션). 없으면 엔진 기본 */
  readonly marqueeMode?: MarqueeMode;
  /** 드래그 정렬 보조선·붙이기(개발 빌드 내부 옵션). 없으면 켬 */
  readonly snap?: boolean;
  /** 빈 곳 드래그의 뜻(호스트 옵션) */
  readonly emptyAreaDrag?: 'marquee' | 'pan';
  /** 모델 보기 설정의 표기법 */
  readonly notation?: Notation;
  /** 웹 글꼴 응답. 기본은 저장소의 시험용 글꼴(Pretendard 부분집합)을 지연 없이 내준다(acceptance.md §0.1) */
  readonly font?: FontServe;
  /**
   * 엔진을 만들기 전에 시험용 웹 글꼴을 먼저 불러 둔다(대리 지표 측정용, T-083). 첫 프레임이 늘 웹 글꼴로 글자 폭을 재서,
   * 글꼴이 첫 프레임 앞에 왔는지 뒤에 왔는지(다시 재기 한 번 더)에 따라 렌더링 데이터 배치가 달라지지 않게 한다
   */
  readonly preloadFont?: boolean;
  /** 글리프 생성 프레임 예산(ms). 기본은 엔진 기본값(4). 대리 지표 수집은 Infinity(결정적) */
  readonly glyphBudgetMs?: number;
  /** 첫 프레임 전에 둘 화면 상태(없으면 전체 보기) */
  readonly viewport?: Viewport;
  /**
   * M8a 시험 변경(AC-ENG-023, 대리 지표 회귀 감시가 실패하는지 확인할 때만): 'extra-draw'는 프레임마다 그리기 호출 하나를 더 낸다
   * (계측된 컨텍스트로 실제 drawArrays, 파이프라인 이름 regression-extra-draw), 'full-upload'는 엔진 내부 옵션 fullUpload를 켠다
   */
  readonly regression?: BenchRegression;
  /**
   * SPEC-PLUGIN-002 M3 프레임 시간(AC-PLG2-014, design.md §6.4): 장면을 만든 뒤 열 번째 컬럼마다 강조+배지(token warning)를
   * 플러그인 곁길로 넣는다(플러그인 런타임 없이 지도만)
   */
  readonly decorate?: 'every-10th';
  /** M8a 자동 배치 중 패닝: 벤치마크 데이터의 위치를 모두 지운다(tables 데이터만) */
  readonly unpositioned?: boolean;
  /** M8a: 배치 워커 결과를 붙잡는다(시험 페이지의 layout-worker.js, held-worker.ts). 붙잡은 번호는 layoutHeld() */
  readonly layoutHold?: boolean;
}

/** M8a 시험 변경 두 개(AC-ENG-023) */
export type BenchRegression = 'extra-draw' | 'full-upload';

/** M8a CPU 프레임 시간: 엔진 프레임 함수(requestAnimationFrame 콜백) 앞뒤 performance.now() (design.md §9.2) */
export interface CpuFrame {
  /** 그 콜백이 남긴 계측 기록의 프레임 번호 */
  readonly index: number;
  readonly ms: number;
  /** 콜백이 끝난 시각(performance.now) */
  readonly end: number;
}

/** 프레임별 글리프 기록(AC-ENG-006): 마운트부터 잰 시각과 생성·대기·비우기 */
export interface GlyphFrameRecord {
  /** 마운트(createErd 호출)부터 프레임 시작까지(ms) */
  readonly t: number;
  readonly generated: number;
  /** 이 프레임에 만든 글리프의 생성 글꼴(중복 없음) */
  readonly fonts: readonly string[];
  readonly genMs: number;
  readonly pending: boolean | null;
  readonly cleared: number;
  readonly atlasFull: number;
}

/** 이번 마운트의 생성 글꼴 이름(계측 기록의 글꼴 이름과 같은 문자열) */
export interface MountFonts {
  readonly web: string | null;
  readonly fallback: string;
}

export interface AtlasStats {
  readonly pageSize: number;
  readonly pages: readonly { readonly glyphs: number; readonly usedHeight: number }[];
  readonly evictions: number;
  readonly count: number;
}

/** 이 프레임 글리프 요약(AC-ENG-005): 역할별 개수와 화면상 가장 작은 글자 크기(CSS px) */
export interface GlyphSummary {
  readonly count: number;
  readonly roles: Readonly<Record<string, number>>;
  readonly minScreenPx: number | null;
}

export interface TableRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface ErdHarness {
  mount(options: MountOptions): Promise<void>;
  /** 예약된 프레임이 그려질 때까지(requestAnimationFrame 두 번) 기다린다 */
  nextFrame(): Promise<void>;
  /** 그리기 일정 상태 비트가 모두 꺼질 때까지(glyphPending 포함) 프레임을 기다린다. 기다린 프레임 수 */
  settle(maxFrames?: number): Promise<number>;
  /** 글꼴 흐름이 대기(waiting)를 벗어날 때까지 기다린다 */
  waitForFont(timeoutMs?: number): Promise<string>;
  /**
   * 웹 글꼴이 도착(상태 web)할 때까지 기다린다(T-082). waitForFont는 대기 상한(3초)에 대체 글꼴로 넘어가면 돌아오지만,
   * 그 뒤 웹 글꼴이 늦게 도착하면 그리기 일정을 다시 깨운다. 측정 준비는 이 끝 상태까지 기다린 뒤 settle한다
   */
  waitForWebFont(timeoutMs?: number): Promise<void>;
  /** 글꼴 흐름 상태 */
  fontState(): string;
  /** 이번 마운트의 웹·대체 글꼴 이름 */
  mountFonts(): MountFonts;
  /** 마운트 뒤 프레임별 글리프 기록. from: 이 프레임 번호부터 */
  glyphTimeline(from?: number): GlyphFrameRecord[];
  /** 지금 글리프 인스턴스의 글자(중복 없음) */
  glyphChars(): string[];
  /** 아틀라스 페이지별 글자 수·쓴 높이, LRU로 비운 페이지 수 */
  atlasStats(): AtlasStats;
  /** setTimeout으로 기다린다(requestAnimationFrame을 쓰지 않는다) */
  wait(ms: number): Promise<void>;
  frames(): FrameSummary[];
  lastFrame(): FrameSummary;
  /** 마운트 뒤 계측 기록에 남은 프레임 수 */
  frameCount(): number;
  /** M8a: 이번 마운트에서 엔진이 그린 프레임별 CPU 프레임 시간. from: 이 프레임 번호부터 */
  cpuFrames(from?: number): CpuFrame[];
  /** M8a: 이번 마운트의 createErd 호출 직전 시각(performance.now). 불러오기 시간 = 첫 CPU 프레임 end − 이 값 */
  mountedAt(): number;
  /** M8a: 붙잡은 배치 결과의 요청 번호(layoutHold일 때) */
  layoutHeld(): number[];
  getViewport(): Viewport;
  setViewport(viewport: Viewport): void;
  /** 컬럼 수준 확대: 배율 1, 첫 테이블 왼쪽 위 */
  columnZoom(): void;
  /** 컬럼 수준 확대: 배율 1, 지정한 테이블 왼쪽 위 */
  zoomToTable(tableId: string): void;
  /** 화면 가운데를 유지한 채 배율만 바꾼다 */
  setZoom(zoom: number): void;
  canvasSize(): { width: number; height: number; cssWidth: number; cssHeight: number };
  /** 공개 readFrame(드로잉 버퍼 readPixels, 위 줄부터). 화면 합성을 거치지 않은 버퍼 그대로(SPEC-VIEW-001 design.md §5.4) */
  readFrame(): FrameImage | null;
  /** 엔진 캔버스 컨텍스트의 getError() */
  glError(): number;
  rendererInfo(): RendererInfo;
  /** 렌더링 데이터의 테이블 이동 경로를 직접 구동한다(포인터 드래그는 M2). 움직인 테이블 수 */
  moveTable(tableId: string, x: number, y: number): number;
  tableRect(tableId: string): TableRect | null;
  /** AC-ENG-007 업로드 바이트 상한 B(끌린 테이블 1개 + 이웃 범위 관계, T-077 + 순위 텍스처 몫 4 B × raised, M9 T-094) */
  uploadBound(tableId: string, raised?: number): number;
  /** 지금 그 테이블 글리프 구간의 바이트(글리프 수 × 인스턴스 크기). 없는 테이블은 0(SPEC-LAYOUT-001 L20, AC-ENG-019 상한) */
  glyphRangeBytes(tableId: string): number;
  /** 이웃 범위: 테이블과 그 이웃 테이블에 한 끝이 붙은 관계 ID(design.md §3.4 "부분 갱신", T-077) */
  neighbourRange(tableId: string): string[];
  /** 마지막 호출 뒤 렌더링 데이터를 다시 쓴 관계 ID(AC-ENG-007 (1)) */
  drainRewritten(): string[];
  /** 저장소 명령 실행(속성 편집 등). 받아들였으면 true */
  execute(command: Command): boolean;
  /** 렌더링 데이터를 지우고, 그 전후 모델 직렬화가 같은지 돌려준다 */
  clearRenderDataKeepsModel(): boolean;
  /** 엔진의 그리기 일정 상태 비트 */
  schedulerBits(): number;
  /** 마지막 프레임에 그린 테이블 ID와 테이블별 행 수 */
  lastDrawn(): { ids: string[]; rows: number[] };
  /** 마지막으로 만든 기호 인스턴스 */
  symbols(): SymbolSummary[];
  /** 관계선 기하(숨기지 않은 선분과 양 끝) */
  edgeGeometry(): EdgeGeometry[];
  /** 마지막으로 만든 글리프 요약 */
  glyphSummary(): GlyphSummary;
  /** 월드 좌표의 맨 위 요소 */
  hitTest(x: number, y: number): HitResult;
  /** 영역 안의 테이블 ID */
  marquee(rect: ViewRect): string[];
  /** 이후 window.requestAnimationFrame 호출 수를 0부터 센다 */
  resetRafCount(): void;
  rafCount(): number;
  /** 월드 좌표 → 페이지(클라이언트) 좌표. 컨테이너는 페이지 왼쪽 위에 꽉 차 있다 */
  worldToClient(x: number, y: number): { x: number; y: number };
  /** 테이블 헤더 가운데의 페이지 좌표(포인터로 누를 자리) */
  headerPoint(tableId: string): { x: number; y: number };
  /** 모델의 테이블 위치 */
  modelPosition(tableId: string): { x: number; y: number } | null;
  /** 모델 직렬화(JSON 문자열) */
  modelJson(): string;
  /** 공개 API serialize(format)(T-083 AC-ENG-017 (7): @view 줄의 shadow=) */
  serialize(format: string): string;
  canUndo(): boolean;
  /** 저장소 실행 취소. 되돌렸으면 true */
  undo(): boolean;
  /** 공개 API getSelection */
  getSelection(): string[];
  /** 선택 요소(종류 포함) */
  selectionItems(): SelectedElement[];
  /** 지금 표시 중인 정렬 보조선 */
  guides(): GuideLine[];
  /** 지금 표시 중인 영역 선택 사각형(월드) */
  marqueeRect(): ViewRect | null;
  /** 입력 상태 기계의 상태 이름 */
  inputMode(): string;
  zoomBy(factor: number): void;
  fitAll(): void;
  fitSelection(): void;
  /** 선택을 직접 정한다(테이블 ID) */
  selectTables(ids: string[]): void;
  /** 엔진 컨테이너에 키보드 초점을 둔다 */
  focus(): void;
  /** 살아 있는 테이블 전체의 경계 상자(월드) */
  dataBounds(): TableRect | null;
  /** 공개 API getView·setView(받아들였으면 true)·getTheme·setTheme (M6a) */
  getView(): EngineView;
  setView(patch: ViewPatch): boolean;
  getTheme(): ThemeName;
  setTheme(name: ThemeName): void;
  /** 엔진 컨테이너 크기를 CSS px로 바꾼다(왼쪽 위 고정) */
  resizeContainer(width: number, height: number): void;
  /** 이번 마운트 글꼴(웹, 없으면 대체)로 잰 글자 폭(Canvas2D measureText, CSS px) */
  measureText(text: string, px: number): number;
  /** 테이블의 글리프 글자를 역할별로 이어 붙인 문자열 */
  drawnGlyphText(tableId: string): Record<string, string>;
  /**
   * SPEC-DB-001 M3: 테이블의 행마다 그린 타입 칸 글자(컬럼 ID → 글자, 계측 래퍼가 읽는 글리프 인스턴스). 빈 글리프(공백)는 인스턴스가
   * 없으므로 공백 없이 이어 붙인다. 그리지 않은 행은 빠진다
   */
  drawnTypes(tableId: string): Record<string, string>;
  /** SPEC-DB-001 M3: 타입 칸 너비(월드 px)와 그 테이블 행 컬럼 ID. 칸이 없으면 null */
  typeCell(tableId: string): { width: number; columns: string[] } | null;
  /** SPEC-DB-001 M3: 공개 API getHoverInfo, 그 값으로 만든 내장 툴팁 줄(tooltipLines), describeSelection */
  hoverInfo(id: string): import('../../src/editor/types.js').HoverInfo | null;
  tooltipLines(id: string): string[];
  describeSelection(): string;
  /** 저장소 다시 실행. 다시 했으면 true */
  redo(): boolean;
  /**
   * M6b 외부 교체(AC-ENG-019): 지금 모델에 SPEC-CORE-001 명령을 적용한 새 스키마를 만들어(엔진 밖 저장소) 형식 텍스트로 쓰고
   * 공개 API load({ format, text })로 넣는다. 명령이 거부되면 ok false
   */
  replaceVia(format: string, change: Command): { ok: boolean; changed: boolean; errors: number };
  /**
   * from 번째 프레임(frameCount 값)부터 지금까지의 업로드 합: 버퍼(bufferData·bufferSubData)와 아틀라스(tex*) 바이트, 순위 텍스처(rank) 바이트,
   * 만든 글자
   */
  uploadsSince(from: number): { buffers: number; atlas: number; rank: number; generated: string[] };
  /** M9: from 번째 프레임부터 순위 텍스처 업로드 바이트 합(AC-ENG-013 (6) 올리기 업로드) */
  rankBytesSince(from: number): number;
  /** M9: from 번째 프레임부터 프레임별로 올린 순위 텍스처 칸 값(테이블 ID → 순위). 올린 칸이 없는 프레임은 빈 객체 */
  rankUploadsSince(from: number): { index: number; ranks: Record<string, number> }[];
  /** M9: 지금 CPU 쌓기 순위(테이블 ID → 순위) */
  ranks(): Record<string, number>;
  /** M9: 계측 기록의 깊이 버퍼 비트 수(읽은 DEPTH_BITS, 쓴 B_eff). 읽지 않았으면 null */
  depthBits(): { read: number; effective: number } | null;
  /** 마운트 뒤 받은 change 알림 수 */
  changeCount(): number;
  /** 지금 모델(Schema 객체) */
  modelSchema(): import('../../src/model/types.js').Schema;
  /** 공개 API load({ format: 'json' })로 모델을 바꾼다. 받아들였으면 true */
  loadSchema(schema: import('../../src/model/types.js').Schema): boolean;
  /** 공개 API load({ format, text }). 받아들였으면 true */
  loadText(format: string, text: string): boolean;
  /** 공개 API copySelection의 text. 없으면 null */
  copySelection(): string | null;
  /** 공개 API paste(text, at) */
  paste(text: string, at: { x: number; y: number }): void;
  /** 공개 API focusElement */
  focusElement(id: string): boolean;
  /** 공개 API getFocus·setFocus */
  getFocus(): import('../../src/interaction/focus.js').FocusValue | null;
  setFocusTo(target: string | import('../../src/interaction/focus.js').FocusValue): void;
  /** 엔진 컨테이너가 DOM 초점을 가졌는가 */
  hasDomFocus(): boolean;
  /** SPEC-UI-003 M5: 이 프레임 엔진 겹침 그림 사각형들의 색(0~255, 초점 링 없음 판정 AC-TED-007 (11)) */
  overlayColors(): [number, number, number][];
  /** 선택을 요소 목록으로 정한다(엔진의 선택 경로 — 올리기 포함) */
  selectItems(items: SelectedElement[]): void;
  /** 그룹 상자 사각형(월드) */
  groupRect(groupId: string): TableRect | null;
  /** M9: 끝 기호 선 부품 기록(T-092·T-093이 채운다) */
  markerParts(): MarkerPartSummary[];
  /** 지금 테마의 캔버스·관계선 색(0~255) */
  themeRgb(): { canvasBg: [number, number, number]; relLine: [number, number, number] };
  /** 기호 아틀라스 칸 종류 목록 */
  symbolAtlasKinds(): string[];
  /** 공개 API drawOverview(캔버스 CSS px 사각형 또는 null) */
  drawOverview(rect: { x: number; y: number; width: number; height: number } | null): void;
  /** 공개 API getNameRect(캔버스 왼쪽 위 기준 CSS px) */
  nameRect(elementId: string): { x: number; y: number; width: number; height: number } | null;
  /** SPEC-UI-003: 표준 스키마 S0(ui-m3-harness.ts s0) */
  uiS0(): import('../../src/model/types.js').Schema;
  /** SPEC-UI-003: 공개 API getCellRect·getElementRect */
  cellRect(
    columnId: string,
    field: import('../../src/editor/types.js').CellField,
  ): import('../../src/editor/types.js').CellRect | null;
  elementRect(elementId: string): { x: number; y: number; width: number; height: number } | null;
  /** SPEC-UI-003: 이번 마운트에서 받은 editrequest 알림 */
  editRequests(): import('../../src/editor/types.js').EditRequest[];
  /** SPEC-UI-003: 그 행(표시 순서)의 역할별 첫 글리프 색(0~1, 자리표시 제외) */
  rowGlyphColors(tableId: string, row: number): Record<string, [number, number, number]>;
  /** SPEC-UI-003: 그 테이블의 자리표시 글리프 수 */
  placeholderCount(tableId: string): number;
  /**
   * 테이블 글리프 가운데 역할 role의 첫 줄(연속 글자 묶음) 펜 범위(캔버스 왼쪽 위 기준 CSS px):
   * left = 첫 글자 펜, right = 끝 글자 펜 + 진행 폭(아틀라스). 글리프가 없으면 null
   */
  penSpan(tableId: string, role: string): { left: number; right: number } | null;
  /** 테이블의 보이는 행(표시 순서 컬럼 ID, 행 종류 비트)과 PK 영역(월드). 없는 테이블이면 null (T-073, AC-ENG-005 (4)) */
  tableRows(tableId: string): {
    columns: string[];
    kinds: number[];
    pkArea: { x: number; y: number; w: number; h: number; dividerY: number } | null;
  } | null;
  /**
   * 테이블 글리프를 같은 역할·같은 줄의 연속 글자 묶음으로 나눈 펜 범위(월드): y = 줄 세로 가운데, left = 첫 글자 펜,
   * right = 끝 글자 펜 + 진행 폭(아틀라스) (T-073, AC-ENG-017 (4) 칸 겹침 없음)
   */
  rowPens(tableId: string): { role: string; y: number; left: number; right: number }[];
  /** 계보 조명 상태: 관계별 강조·흐림·보통, 강조 행 "테이블ID#컬럼ID" */
  lineageState(): {
    edges: Record<string, 'active' | 'dim' | 'plain'>;
    rows: string[];
  };
  /** M7a AC-ENG-011: 마운트 때 받아 둔 WEBGL_lose_context로 컨텍스트를 잃게 한다 */
  loseContext(): void;
  /** 같은 확장으로 복원한다(복원 이벤트는 브라우저가 나중에 보낸다) */
  restoreContext(): void;
  /** 엔진 알림 기록(contextlost·contextrestored, 마운트부터) */
  contextLog(): string[];
  /** 캔버스 손실 이벤트마다 엔진 처리 뒤 읽은 defaultPrevented */
  lostPrevented(): boolean[];
  /** 알림 기록이 count개가 될 때까지 기다린다 */
  waitForContextLog(count: number, timeoutMs?: number): Promise<string[]>;
  /** GL 계측 래퍼가 센 살아 있는 GPU 리소스 수 */
  liveResources(): LiveResources;
  /** 호스트 코드 감시자: 켜면 그때부터 하네스가 부른 공개 API 이름을 기록한다 */
  watchHostCalls(on: boolean): void;
  hostCalls(): string[];
  release(): void;
}

/** M2b 여러 에디터 페이지의 에디터 자리: 첫 에디터(부모 P 안), 둘째(버튼 B 뒤), 셋째(P 안, 첫 에디터 다음에 나중에 만듦) */
export type EditorSlot = 'first' | 'second' | 'third';

export interface PageRect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** 리스너 L(첫 에디터 컨테이너의 부모 P, 거품 단계)이 받은 keydown */
export interface KeyLogEntry {
  readonly key: string;
  readonly shift: boolean;
  readonly defaultPrevented: boolean;
}

export interface FocusLogEntry {
  readonly kind: string;
  readonly id: string;
  readonly level: string;
  readonly tableId: string | null;
}

/**
 * M2b 브라우저 시험 페이지(AC-ENG-014·015·016). 페이지 구조: [P: 첫 에디터 컨테이너 (셋째)] [버튼 B] [둘째 에디터 컨테이너].
 * 컨테이너는 화면보다 작아 캔버스 밖 포인터 위치가 있다. 모든 에디터는 내장 UI 없이 공개 API로만 다룬다(시험 확인용 내부 연결 제외).
 */
export interface ErdMultiHarness {
  /**
   * fixture: 'keyboard'(T1·T2·T3, AC-ENG-015), 'connect'(A·B·C, AC-ENG-014), SPEC-REL-001 M2 장면 'rel-s0'(S0)·'rel-013'·'rel-014'
   * (test/support/rel-m2.ts, 컨테이너 900×600). editors 2면 둘째 에디터도 만든다
   */
  mount(options: {
    readonly fixture: 'keyboard' | 'connect' | 'rel-s0' | 'rel-013' | 'rel-014';
    readonly editors?: 1 | 2;
    readonly readOnly?: boolean;
  }): Promise<void>;
  /** P 안, 첫 에디터 다음에 같은 데이터로 셋째 에디터를 만든다 */
  addThird(): Promise<void>;
  settle(slot: EditorSlot): Promise<void>;
  setViewport(slot: EditorSlot, viewport: Viewport): void;
  /** 컨테이너에 DOM 초점을 둔다 */
  focusContainer(slot: EditorSlot): void;
  /** document.activeElement의 id(컨테이너는 ed-first 등, 버튼은 B) */
  activeElementId(): string;
  getFocus(slot: EditorSlot): FocusLogEntry | null;
  setFocus(slot: EditorSlot, target: string | FocusLogEntry): void;
  getSelection(slot: EditorSlot): string[];
  /** 에디터별 focuschange 알림 기록(ID, 초점 없음은 null) */
  focusLog(slot: EditorSlot): (FocusLogEntry | null)[];
  clearFocusLog(slot: EditorSlot): void;
  keyLog(): KeyLogEntry[];
  clearKeyLog(): void;
  execute(slot: EditorSlot, command: Command): { ok: boolean; message: string };
  undo(slot: EditorSlot): boolean;
  modelJson(slot: EditorSlot): string;
  canUndo(slot: EditorSlot): boolean;
  canRedo(slot: EditorSlot): boolean;
  /** 저장소 변경 이벤트 수(마운트 뒤) */
  changeCount(slot: EditorSlot): number;
  tableIds(slot: EditorSlot): string[];
  columnIds(slot: EditorSlot, tableId: string): string[];
  modelPosition(slot: EditorSlot, tableId: string): { x: number; y: number } | null;
  /** 테이블 tableId의 row번째 컬럼 행에서 테이블 왼쪽 끝으로부터 dx(월드)인 점의 페이지 좌표 */
  rowPoint(slot: EditorSlot, tableId: string, row: number, dx: number): { x: number; y: number };
  /** 테이블 헤더 가운데의 페이지 좌표 */
  headerPoint(slot: EditorSlot, tableId: string): { x: number; y: number };
  /** 요소(테이블)의 화면 사각형(페이지 좌표) */
  tableClientRect(slot: EditorSlot, tableId: string): PageRect;
  canvasClientRect(slot: EditorSlot): PageRect;
  /** 거부 이유 문구 요소의 페이지 사각형. 없으면 null */
  rejectionRect(slot: EditorSlot): PageRect | null;
  rejectionText(slot: EditorSlot): string | null;
  inputMode(slot: EditorSlot): string;
  /** 그릴 연결 손잡이(판정 사각형은 페이지 좌표, SPEC-REL-001 REQ-REL-011) */
  connectHandles(slot: EditorSlot): { tableId: string; side: 1 | -1; rect: PageRect }[];
  /** 연결 미리보기 선분(월드)과 경로 계산 누적 횟수. 연결 드래그 중이 아니면 null */
  connectPreview(
    slot: EditorSlot,
  ): { segments: (readonly [number, number, number, number])[]; routeCount: number } | null;
  /** 테이블 칸 사각형(월드)과 행 세로 중심(월드) */
  worldRow(
    slot: EditorSlot,
    tableId: string,
    row: number,
  ): { x: number; y: number; w: number; h: number; rowY: number };
  getViewport(slot: EditorSlot): Viewport;
  /** 연결 드래그의 지금 놓을 곳과 사전 검사 거부 이유. 없으면 null */
  connectDrop(
    slot: EditorSlot,
  ): { tableId: string; columnId: string | null; rejection: string | null } | null;
  /** 렌더 데이터의 행 종류 값(SPEC-REL-001 REQ-REL-013 놓을 수 있음·없음 비트 확인) */
  rowKind(slot: EditorSlot, tableId: string, columnId: string): number;
  release(): void;
}

/** M7a 수명 주기 페이지(lifecycle-harness.ts)의 에디터 자리: a = 화면 전체(1280×800), b = 화면 밖 아래쪽의 작은 에디터 */
export type LifecycleSlot = 'a' | 'b';

/** readFrame 결과(RGBA, 위 줄부터)를 base64로 옮긴 것 */
export interface FrameImage {
  readonly width: number;
  readonly height: number;
  readonly rgbaBase64: string;
}

/** AC-ENG-010: WebGL2를 만들 수 없게 한 환경에서 에디터를 만든 결과 */
export interface UnsupportedResult {
  /** createErd를 감싼 호스트 try 블록이 예외를 잡았는가 */
  readonly threw: boolean;
  /** 컨테이너 안 글자 */
  readonly containerText: string;
  readonly canvasCount: number;
  /** 문구가 보이는가(크기가 있는 요소) */
  readonly noticeVisible: boolean;
  /** headless: 명령 실행 결과, 변경 알림 수, 직렬화 결과에 바꾼 이름이 있는가, JSON 직렬화가 되는가, 실행 취소 */
  readonly executeOk: boolean;
  readonly changeEvents: number;
  readonly serializedHasChange: boolean;
  readonly jsonOk: boolean;
  readonly undoOk: boolean;
  readonly readFrameNull: boolean;
  /** release를 두 번 불러도 예외가 없었는가 */
  readonly releaseOk: boolean;
}

export interface ErdLifecycleHarness {
  /** 에디터를 만든다(벤치마크 데이터 tables개, 웹 글꼴 없이 대체 글꼴) */
  mount(slot: LifecycleSlot, tables: number): Promise<void>;
  settle(slot: LifecycleSlot): Promise<void>;
  setViewport(slot: LifecycleSlot, viewport: Viewport): void;
  readFrame(slot: LifecycleSlot): FrameImage | null;
  /** 알림 구독을 시작한다(contextlost·contextrestored를 기록) */
  subscribe(slot: LifecycleSlot): void;
  events(slot: LifecycleSlot): string[];
  waitForEvents(slot: LifecycleSlot, count: number, timeoutMs?: number): Promise<string[]>;
  loseContext(slot: LifecycleSlot): void;
  restoreContext(slot: LifecycleSlot): void;
  isContextLost(slot: LifecycleSlot): boolean;
  /** 그 에디터가 건 requestAnimationFrame 수(마운트부터) */
  frameRequests(slot: LifecycleSlot): number;
  /** 그 에디터가 그린 프레임 수(계측 기록) */
  frameCount(slot: LifecycleSlot): number;
  /** release를 부른다. 예외가 났으면 메시지, 아니면 null */
  release(slot: LifecycleSlot): string | null;
  /** WebGL2를 만들 수 없게 한 환경(getContext null 또는 예외)에서 에디터를 만들고 headless 기능을 써 본다 */
  mountUnsupported(mode: 'null' | 'throw' | 'browser'): UnsupportedResult;
  releaseAll(): void;
}

/** M7b 첫 프레임 임시 격자 판정(위치 없는 테이블의 렌더링 데이터 사각형) */
export interface LayoutGridCheck {
  readonly unplaced: number;
  /** 한 줄에 놓인 가장 많은 테이블 수 */
  readonly cols: number;
  /** ⌈√k⌉ */
  readonly expectedCols: number;
  readonly rows: number;
  readonly expectedRows: number;
  /** 같은 줄 안에서도 줄 사이에서도 겹치지 않는다 */
  readonly overlapFree: boolean;
}

/** M7b 첫 프레임(엔진이 마운트 때 건 프레임) 직후의 상태 */
export interface LayoutFirstFrame {
  readonly framesDrawn: number;
  readonly drawnTables: number;
  readonly appliedAtFirstFrame: number;
  readonly requestsAtFirstFrame: number;
  readonly allUnplaced: boolean;
  readonly grid: LayoutGridCheck;
}

/** 배치 결과 위치와 지금 모델 위치 비교 */
export interface LayoutCheck {
  readonly checked: number;
  readonly matched: number;
  readonly mismatches: string[];
}

export type PositionSnapshot = [string, { x: number; y: number } | null][];

/** M7b 자동 배치 워커 연동 시험 페이지 (layout-harness.ts) */
export interface ErdLayoutHarness {
  mount(options: {
    tables: number;
    positioned: boolean;
    hold: boolean;
    worker: 'real' | 'none';
  }): Promise<{ tables: number; ids: string[] }>;
  firstFrame(): LayoutFirstFrame | null;
  stats(): {
    requests: number;
    applied: number;
    discarded: number;
    inFlight: number;
    mode: 'worker' | 'main' | null;
  };
  /** 받은 change 알림의 원인(차례대로) */
  changes(): string[];
  posted(): { id: number; kind: string }[];
  waitHeld(count: number, timeoutMs?: number): Promise<number[]>;
  /** id를 주면 붙잡은 그 결과를 엔진에 전한다. 없으면 에디터를 해제한다 */
  release(id?: number): boolean;
  waitApplied(
    count: number,
    options: { pan: boolean; timeoutMs?: number },
  ): Promise<{ ms: number; frames: number; changesDuring: number }>;
  settle(frames?: number): Promise<void>;
  tableIds(): string[];
  /** 없는 테이블이면 undefined, 위치가 없으면 null */
  position(id: string): { x: number; y: number } | null | undefined;
  select(ids: string[]): void;
  relayout(target: 'all' | 'selection'): void;
  execute(command: Command): boolean;
  undo(): boolean;
  serializeJson(): string;
  load(text: string): boolean;
  snapshot(): PositionSnapshot;
  compare(
    snapshot: PositionSnapshot,
    exclude?: string[],
  ): { checked: number; mismatches: string[]; mismatchCount: number };
  checkResult(requestId: number, exclude?: string[]): LayoutCheck;
  /**
   * 선택 배치 판정(SPEC-ENGINE-001 0.8.10 개정, SPEC-LAYOUT-001 M7): 위치가 바뀐 선택 밖 테이블 수, 그 가운데 마지막 자리의
   * 다른 테이블과 간격 40 미만인 수, 선택·선택 밖 사이 겹침 쌍 수(그린 크기 기준)
   */
  pushCheck(
    snapshot: PositionSnapshot,
    selected: string[],
  ): { pushed: number; closePushed: number; crossOverlaps: number };
  /** 테이블 헤더를 화면 가운데(배율 1)로 옮기고 그 점의 페이지 좌표를 돌려준다 */
  dragPoint(id: string): { x: number; y: number };
}

/** M7b 공개 API 행별 확인 페이지(api-harness.ts)가 마운트 때부터 기록한 알림 */
export interface ApiEventLog {
  selectionchange: string[][];
  /** 마우스 아래 요소 ID(떠나면 null) */
  hover: (string | null)[];
  /** 초점 요소 ID(없어지면 null) */
  focuschange: (string | null)[];
  viewportchange: Viewport[];
  /** change 알림 원인 */
  change: string[];
}

/** M7b 공개 API 행별 동작 확인(AC-ENG-021) */
export interface ErdApiHarness {
  mount(): void;
  editor(): import('../../src/editor/create-erd.js').ErdEditor;
  events(): ApiEventLog;
  /** 편집할 수 있는 이름(getNameRect) 가운데의 페이지 좌표 */
  pagePoint(elementId: string): { x: number; y: number } | null;
  /** 테이블의 그린 사각형(캔버스 CSS px, 판정용 측정) */
  tableScreenRect(tableId: string): { x: number; y: number; width: number; height: number } | null;
  release(): void;
}

/** SPEC-UI-001 M1 UI 부품 계약 시험 구성: 기본(여덟 부품), 모두 끔, 툴바·속성 패널 교체 */
export type UiHarnessConfig = 'default' | 'none' | 'replace';

/** SPEC-UI-002 자리 기하 시험 구성(mountLayout). 값은 모두 직렬화할 수 있어야 한다(page.evaluate 인자) */
export interface UiLayoutMountConfig {
  /** 에디터 루트 크기(CSS px). 루트는 창 왼쪽 위 고정 위치이고 부모 요소 #wrap 안에 있다 */
  readonly width: number;
  readonly height: number;
  /** mountUi 옵션 가운데 직렬화할 수 있는 것: 부품 끄기(false)와 layout */
  readonly ui?: { readonly [K in import('../../src/ui/types.js').UiPartName]?: false } & {
    readonly layout?: Partial<import('../../src/ui/types.js').UiLayout>;
    /** SPEC-UI-002 M3: 속성 패널 비었을 때 숨김 */
    readonly inspectorWhenEmpty?: 'show' | 'hide';
  };
  /** 캔버스 호스트의 CSS position(예: 'relative'). 없으면 위치 지정 안 함 */
  readonly hostPosition?: string;
  /** mount 전에 루트에 인라인으로 적는 CSS 사용자 정의 속성(이름 → 값) */
  readonly rootVars?: Readonly<Record<string, string>>;
  /** SPEC-EDIT-001 M5: mount 전에 루트의 부모 요소(#wrap)에 인라인으로 적는 CSS 사용자 정의 속성(이름 → 값) */
  readonly parentVars?: Readonly<Record<string, string>>;
  /** 처음 화면 위치(setViewport). 기본 { x: -250, y: -250, zoom: 1 } */
  readonly viewport?: { readonly x: number; readonly y: number; readonly zoom: number };
  /**
   * SPEC-VIEW-001 M1: 처음 불러올 모델(불러오기)의 JSON 글. 없으면 uiSchema(). 글로 받는 것은 Schema 타입을 넣으면
   * page.evaluate 인자 직렬화 타입 계산이 너무 깊어져서다(TS2589)
   */
  readonly schemaJson?: string;
  /**
   * SPEC-UI-002 M2: 툴바 컨테이너 div#bar(호스트의 다른 자식 빈 span#mine 하나)를 만들어 toolbarContainer로 넘긴다.
   * 'before'는 #wrap 안 루트 앞(창 왼쪽 위 고정, 폭 width·높이 height)이고 루트는 그 바로 아래(top = height)다. 'inside'는 루트의 첫 자식
   */
  readonly toolbarContainer?: {
    readonly place: 'before' | 'inside';
    readonly width: number;
    readonly height: number;
  };
}

/** 경계 상자(에디터 루트 기준 정수 CSS px) */
export interface UiLayoutRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly right: number;
  readonly bottom: number;
}

/** 자리(data-erd-slot)·부품(data-erd-part) 이름 → 경계 상자, 겹침 층 경계 상자 */
export interface UiLayoutRects {
  slots: Record<string, UiLayoutRect | null>;
  parts: Record<string, UiLayoutRect | null>;
  layer: UiLayoutRect | null;
}

export interface ErdUiHarness {
  /** 에디터 루트(1000×700) 안의 캔버스 호스트에 엔진을 만들고 createErd 옵션 ui로 부품을 붙인다 */
  mount(config: UiHarnessConfig): void;
  /**
   * SPEC-UI-002: 주어진 크기의 에디터 루트(부모 #wrap) 안 캔버스 호스트에 엔진을 만들고 drawOverview 관찰을 단 뒤 mountUi로 붙인다.
   * mount 동안 받은 console.warn 글을 모은다
   */
  mountLayout(config: UiLayoutMountConfig): void;
  /**
   * SPEC-UI-005 AC-FIT-007 (5): 에디터 루트 1200×700(창 왼쪽 위 고정) 안 캔버스 호스트에 `createErd(host, { schema, ui: erdUi() })`로
   * 만든다. setViewport를 부르지 않는다(처음 한 번 다시 맞춤을 보려고). [F-xx] 시험에는 쓰지 않는다
   */
  mountWithUi(): void;
  /** 캔버스 호스트(createErd가 받은 요소) */
  host(): HTMLElement;
  /** 자리·부품·겹침 층의 경계 상자(에디터 루트 기준, 읽기) */
  rects(): UiLayoutRects;
  /** 미니맵이 마지막으로 drawOverview에 넘긴 영역(캔버스 기준 CSS px). mountLayout으로 붙인 경우만 */
  overview(): { x: number; y: number; width: number; height: number } | null;
  /** mountLayout의 mount 동안 받은 console.warn 글 */
  warnings(): string[];
  /**
   * SPEC-UI-002 M3: mountLayout 뒤 두 번째 에디터(루트 div#root2 600×400, 고정 위치)를 붙인다. inWrap이면 #wrap 안, 아니면 본문의 새 div#wrap2 안.
   * toolbarContainer면 루트 앞에 컨테이너 div#bar2(흐름 블록 600×48)를 두고 toolbarContainer로 넘긴다. release가 함께 정리한다
   */
  mountSecond(config: { readonly inWrap: boolean; readonly toolbarContainer?: boolean }): void;
  editor(): import('../../src/editor/create-erd.js').ErdEditor;
  /** 에디터 루트(캔버스 호스트의 부모) */
  root(): HTMLElement;
  /** 편집할 수 있는 이름(getNameRect) 가운데의 페이지 좌표 */
  namePoint(elementId: string): { x: number; y: number } | null;
  /** 마운트 뒤 받은 hover 알림의 요소 ID(떠나면 null) */
  hovered(): (string | null)[];
  /** 모델의 테이블 ID(모델 순서, serialize('json')) */
  tableIds(): string[];
  release(): void;
}

declare global {
  interface Window {
    erdUi: ErdUiHarness;
    erdUiMap: typeof import('./ui-m3-harness.js').uiMapHarness;
    erdUiParts: typeof import('./ui-m3-harness.js').uiPartsHarness;
    erdPlugins: typeof import('./plugin-harness.js').pluginHarness;
    erdApi: ErdApiHarness;
    erdHarness: ErdHarness;
    erdMulti: ErdMultiHarness;
    erdLifecycle: ErdLifecycleHarness;
    erdLayout: ErdLayoutHarness;
  }
}
