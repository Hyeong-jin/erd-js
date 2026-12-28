// 마크다운 시험 페이지가 window.erdMd로 여는 함수(page.ts)와 시험(markdown.spec.ts)이 함께 쓰는 타입.
// 페이지의 블록은 <section data-name="이름"> 안에 하나씩 있다. 함수는 블록을 그 이름으로 가리킨다.

export interface StartOptions {
  readonly maxEngines?: number;
  readonly restoreTimeoutMs?: number;
  readonly rootMargin?: string;
  readonly height?: number;
  /** 엔진이 만드는 webgl2 컨텍스트 중 처음 n개를 null로 돌려준다(WebGL2 미지원 흉내, 결정 O8) */
  readonly failWebgl2?: number;
  /** 활성화 방식(SPEC-MDVIEW-001). 주지 않으면 renderErdBlocks에 넘기지 않는다(기본 방식) */
  readonly activation?: 'visible' | 'click';
  /** 웹 글꼴 대기를 끈다(editor.fonts.webFonts = [], design.md §3.3 권장) */
  readonly noWebFonts?: boolean;
  /** 클릭 방식의 활성 옵션. ui면 실제 내장 UI(erdUi({ toolbar: false }))를 넣는다 */
  readonly active?: {
    readonly ui?: boolean;
    readonly readOnly?: boolean;
    readonly hideInline?: readonly string[];
    readonly expandable?: boolean;
  };
  /** 클릭 방식 문구(ErdBlocksLabels 일부) */
  readonly labels?: Readonly<Record<string, string>>;
  /**
   * 이미지 캐시(SPEC-MDVIEW-001 M2): 페이지 안 메모리 저장소(페이지 수명 동안 start를 다시 불러도 같은 저장소)와 이 버전 문자열을 넘긴다
   */
  readonly cache?: { readonly version: string };
}

/** 페이지 안 메모리 저장소의 호출 수와 항목 수 */
export interface StoreInfo {
  readonly gets: number;
  readonly sets: number;
  readonly keys: number;
  /** 저장된 값의 MIME 형식(겹치지 않게) */
  readonly types: readonly string[];
}

/** 부품 자리(data-erd-slot) 하나의 표시 상태와 사각형 */
export interface SlotInfo {
  readonly display: string;
  readonly rect: { x: number; y: number; width: number; height: number };
  /** 블록 자리(frame) 사각형 안에 있는가 */
  readonly insideFrame: boolean;
}

/** 클릭 방식 블록의 접근성 속성 */
export interface A11yInfo {
  readonly image: { role: string | null; tabindex: string | null; label: string | null };
  readonly expand: { tag: string; label: string | null } | null;
  readonly close: { tag: string; label: string | null } | null;
  readonly dialog: { role: string | null; modal: string | null; label: string | null };
}

/** 분리 표시 층의 모양: 숨김, 정지 이미지 캔버스, 원문 코드 블록 사본. 자리 자체가 없으면 none */
export type StillKind = 'hidden' | 'snapshot' | 'source' | 'none';

export interface EngineRecordInfo {
  readonly id: number;
  readonly block: string;
  readonly released: boolean;
  readonly createdAt: number;
  readonly releasedAt: number | null;
  readonly lostAt: number | null;
  readonly restoredAt: number | null;
  /** 이 엔진의 변경 알림 원인 */
  readonly causes: readonly string[];
}

export interface ChangeCall {
  readonly block: string;
  /** 첫 인자가 그 블록의 블록 요소(자리표시 요소 또는 일반 코드 블록의 pre)인가 */
  readonly isBlockElement: boolean;
  readonly text: string;
  readonly line: number | undefined;
  readonly hasLineKey: boolean;
}

export interface ViewportValue {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
}

export interface MdPageApi {
  start(options?: StartOptions): string[];
  /** 블록 이름 → 상태(pool) */
  states(): Record<string, string | null>;
  /** 해제되지 않은 엔진 수 */
  engineCount(): number;
  /** 엔진이 만든, 잃지 않은 WebGL 컨텍스트 수(B-2 시험의 따로 만든 컨텍스트는 빼고 센다) */
  liveContexts(): number;
  records(): EngineRecordInfo[];
  /** 지금 블록에 붙은 엔진의 기록 id. 없으면 null */
  currentRecord(name: string): number | null;
  stillKind(name: string): StillKind;
  /** 원문 코드 블록(숨긴 원래 pre)이 보이는가, 블록 안에 에디터 자리가 있는가, 미지원 안내 문구가 있는가 */
  sourceState(name: string): { visible: boolean; hasFrame: boolean; hasNotice: boolean };
  /** 블록 자리의 화면 사각형이 뷰포트와 겹치는가 */
  onScreen(name: string): boolean;
  /**
   * 분리 표시 정지 이미지와, 그 블록에서 마지막으로 해제된 엔진이 해제 직전 읽은 프레임을 비교한다(SPEC-ENGINE-001 acceptance.md §0.1:
   * 채널 차이 8/255 초과 픽셀 비율). 비교할 것이 없으면 null
   */
  compareSnapshot(name: string): {
    ratio: number;
    width: number;
    height: number;
    colors: number;
  } | null;
  /** 블록 캔버스의 WEBGL_lose_context로 컨텍스트를 잃게 한다. 부른 시각(performance.now) */
  lose(name: string): number;
  restore(name: string): void;
  now(): number;
  /** 지금 붙은 엔진의 직렬화(기본 json) */
  serialize(name: string, format?: 'json' | 'erd'): string | null;
  getViewport(name: string): ViewportValue | null;
  setViewport(name: string, viewport: ViewportValue): void;
  execute(name: string, command: unknown): boolean;
  undo(name: string): boolean | null;
  selection(name: string): string[] | null;
  /** 테이블 이름의 페이지 좌표(가운데) */
  namePoint(name: string, tableId: string): { x: number; y: number } | null;
  changes(): ChangeCall[];
  source(name: string): string;
  /** 지금 모델(JSON)에서 removeTable을 지우고 columnId 타입을 바꾼 표준 모양 erd 텍스트 */
  editedText(name: string, removeTable: string, columnId: string, dataType: string): string;
  update(name: string, text: string): boolean;
  /** 엔진과 상관없는 webgl2 컨텍스트를 n개 만든다(B-2). 만든 수 */
  makeRawContexts(n: number): number;
  freeRawContexts(): number;
  release(): void;
  // ── 클릭 방식(SPEC-MDVIEW-001 M1). 기능 표면 [F-xx] 시험은 부르지 않는다 ──
  /** 손잡이의 활성 블록 이름. 없으면 null */
  activeBlock(): string | null;
  isExpanded(): boolean;
  /** 손잡이 activate(블록, { expanded }) */
  activate(name: string, expanded?: boolean): boolean;
  /** 블록 이미지 버튼(자리 still)에 초점을 준다 */
  focusImage(name: string): void;
  /** document.activeElement가 무엇인가: 'container:이름'(엔진 컨테이너), 'image:이름'(이미지 버튼), 그 밖 태그 이름 */
  focused(): string;
  /** 그 블록 엔진 기록의 drawOverview 호출 인자(null 또는 사각형 넓이) */
  overviewCalls(name: string): (number | null)[];
  slot(name: string, part: string): SlotInfo | null;
  a11y(name: string): A11yInfo;
  /** 자리(frame) 사각형 */
  frameRect(name: string): { x: number; y: number; width: number; height: number };
  /** 엔진 캔버스 CSS 폭 */
  canvasWidth(name: string): number | null;
  /** 이미지 버튼(still) 가운데의 페이지 좌표 */
  imagePoint(name: string): { x: number; y: number };
  /** 모든 정지 이미지 캔버스의 계산된 touch-action */
  stillTouchActions(): string[];
  /** 툴팁 부품이 보이면 그 글자, 아니면 null */
  tooltipText(name: string): string | null;
  /** 속성 패널 글자와, 입력이 모두 readonly이거나 disabled인가 */
  inspector(name: string): { text: string; inputs: number; allReadOnly: boolean } | null;
  // ── 이미지 캐시(SPEC-MDVIEW-001 M2). 기능 표면 [F-xx] 시험은 부르지 않는다 ──
  /** 페이지 안 메모리 저장소 상태(start({ cache })로 넘긴 저장소) */
  storeInfo(): StoreInfo;
  /** 정지 이미지 표시 캔버스의 픽셀 크기(캔버스 width·height). 캔버스가 없으면 null */
  stillPixelSize(name: string): { width: number; height: number } | null;
}

declare global {
  interface Window {
    erdMd: MdPageApi;
  }
}
