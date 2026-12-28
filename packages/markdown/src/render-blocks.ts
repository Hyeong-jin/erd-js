// renderErdBlocks (SPEC-UI-001 design.md §6, REQ-UI-014·015·016·024, 결정 O8).
// 블록마다 원문(pre)을 숨기고 그 뒤에 에디터 자리(frame)를 둔다. 자리 안에는 엔진 층(붙어 있을 때)과 분리 표시 층(still)이 있다:
//   frame(position:relative, 폭 100%, 높이 고정)
//     ├ root(position:absolute, 꽉 채움) > host(캔버스 호스트)   ← 붙을 때 만들고 뗄 때 지운다. 내장 UI(erdUi)는 root 안에 붙는다
//     └ still(position:absolute, 꽉 채움)                           ← 정지 이미지(2D 캔버스) 또는 원문 코드 블록 사본. 붙어 있으면 숨긴다
// 언제 붙이고 뗄지는 엔진 풀(pool.ts)이 정하고, 이 모듈은 그 결정을 DOM과 엔진에 옮긴다.
// 원문과 오류 문구는 텍스트 노드로만 넣는다(innerHTML 없음, spec.md §4 입력 신뢰).
// 모듈 최상위에는 상수와 함수 정의만 둔다. 브라우저 전역(IntersectionObserver, requestAnimationFrame)은 renderErdBlocks 안에서만 쓴다.
import {
  createErd,
  erdAdapter,
  jsonAdapter,
  loadSchema,
  type CreateErdOptions,
  type ErdEditor,
  type Schema,
  type Viewport,
} from '@erd-js/core';
import { RENDERED_ATTR, findErdBlocks } from './find-blocks.js';
import { createClickController, type ClickController, type ErdBlocksLabels } from './activation.js';
import { createEnginePool, DEFAULT_MAX_ENGINES, type BlockState } from './pool.js';
import {
  cacheKey,
  decodeImage,
  drawDecoded,
  encodeCanvas,
  fitsFrame,
  safeStore,
  type DecodedImage,
  type SafeStore,
  type ErdImageStore,
} from './still-cache.js';

/** onChange 셋째 인자 */
export interface BlockChangeInfo {
  /** 자리표시 요소에서 온 블록이면 그 `data-erd-line`(숫자), 일반 코드 블록이면 undefined */
  readonly line: number | undefined;
}

/** 블록 편집 결과 전달(design.md §6.4): 블록 요소, 표준 모양 erd 텍스트, 줄 번호 */
export type BlockChangeHandler = (block: HTMLElement, text: string, info: BlockChangeInfo) => void;

export interface RenderErdBlocksOptions {
  /** 블록을 편집할 때마다(명령·실행 취소·다시 실행) 부른다. updateBlock이 일으킨 외부 교체는 부르지 않는다 */
  readonly onChange?: BlockChangeHandler;
  /** 동시 엔진 상한(기본 6, NC-07) */
  readonly maxEngines?: number;
  /** 복원 대기 시간 상한 ms(기본 5000, D-10) */
  readonly restoreTimeoutMs?: number;
  /** 에디터 자리 높이(CSS px). 없으면 원문 코드 블록 높이와 240 중 큰 값 */
  readonly height?: number;
  /** IntersectionObserver 여유 영역(기본 '100% 0px' = 위·아래로 한 화면, design.md §6.2) */
  readonly rootMargin?: string;
  /** 블록마다 createErd에 넘길 엔진 옵션(ui·theme·readOnly·formats …). schema는 블록 원문에서 만든다 */
  readonly editor?: Omit<CreateErdOptions, 'schema'>;
  /** 엔진 생성 함수(기본 createErd). 호스트가 엔진을 감싸거나 시험이 가짜 엔진을 넣을 때 쓴다 */
  readonly createEditor?: (container: HTMLElement, options: CreateErdOptions) => ErdEditor;
  /**
   * 활성화 방식(SPEC-MDVIEW-001 REQ-MDV-001·003). 기본 `'visible'`은 화면 근처 블록에 엔진을 자동으로 붙인다(상한 `maxEngines`).
   * `'click'`이면 비활성 블록은 이미지로 보이고, 읽는 사람이 누른 블록 하나에만 엔진이 붙는다. 첫 이미지는 엔진 하나가
   * 화면 가운데에 가까운 블록부터 하나씩 찍는다. 이 방식에서 엔진은 활성 1개와 캡처 1개를 넘지 않는다(`maxEngines`가 더 작으면 그 값)
   */
  readonly activation?: 'visible' | 'click';
  /** 클릭 방식의 활성 블록 설정(REQ-MDV-010). `'visible'`에서는 쓰지 않는다 */
  readonly active?: ErdBlocksActiveOptions;
  /** 클릭 방식이 그리는 버튼·대화 상자 이름(REQ-MDV-012). 주지 않은 항목은 한국어 기본 문구다 */
  readonly labels?: Partial<ErdBlocksLabels>;
  /**
   * 클릭 방식의 블록 이미지 캐시(REQ-MDV-014). 캡처 엔진을 만들기 전에 키로 저장소를 찾고, 적중하면 엔진 없이 그린다.
   * 키는 블록 원문·`editor` 테마·자리 CSS 폭과 높이·창 `devicePixelRatio`·`version`의 해시다. 엔진의 실제 픽셀 비율(`lowEnd` 등)이나
   * 그림을 바꾸는 호스트 엔진 옵션을 바꾸면 `version`도 바꿔야 한다. `'visible'`에서는 쓰지 않는다
   */
  readonly cache?: ErdBlocksCache;
}

/** 클릭 방식의 이미지 캐시 설정 */
export interface ErdBlocksCache {
  /** 이미지 저장소. 거부·예외는 "항목 없음"으로 다루고 손잡이마다 경고를 한 번 낸다 */
  readonly store: ErdImageStore;
  /** 호스트 엔진 버전 문자열(그림을 바꾸는 엔진·옵션이 바뀌면 바뀌어야 한다) */
  readonly version: string;
}

export type { ErdImageStore } from './still-cache.js';

/** 클릭 방식의 활성 블록 설정 */
export interface ErdBlocksActiveOptions {
  /**
   * 활성 엔진에만 `editor` 위에 합칠 엔진 옵션. 호스트가 내장 UI(`ui: erdUi({...})`)와 `readOnly: true`를 여기에 넣는다.
   * 첫 이미지를 찍는 엔진에는 들어가지 않으므로 UI·미니맵이 이미지에 들어가지 않는다
   */
  readonly editor?: Omit<CreateErdOptions, 'schema'>;
  /**
   * 줄 안(자리 높이 그대로)에서만 숨길 내장 UI 부품 이름(예: `'inspector'`, `'minimap'`). 줄 안 보기에서 블록 틀의 `data-erd-ui-hide` 값이 되어
   * core 내장 UI가 그 부품 자리를 숨기고, 크게 보기·비활성화에서는 속성을 뗀다(SPEC-UI-002 design.md §6.1). 미니맵을 숨기면 확대 버튼은 core가
   * 미니맵 아래 거리로 내린다. 영문자로 시작하고 영문자·숫자·`_`·`-`만 든 이름만 쓰고 나머지는 버린다. 기본 없음
   */
  readonly hideInline?: readonly string[];
  /** 활성 블록에 크게 보기 단추를 둘지(REQ-MDV-011). 기본 true */
  readonly expandable?: boolean;
}

export type { ErdBlocksLabels } from './activation.js';

/** 손잡이 `activate`의 옵션(design.md §2.2) */
export interface ErdBlocksActivateOptions {
  /** 활성화한 뒤 크게 보기를 연다 */
  readonly expanded?: boolean;
  /**
   * 엔진 컨테이너에 초점을 줄지(기본 true). false면 줄 안 활성화든, 크게 보기 열기든, 이미 활성인 블록이든 초점을 옮기지 않는다.
   * 미리보기 갱신 뒤 활성 블록을 되살릴 때처럼 읽는 사람의 초점을 그대로 두어야 할 때 쓴다(REQ-MDV-020)
   */
  readonly focus?: boolean;
}

/** renderErdBlocks가 돌려주는 손잡이 */
export interface ErdBlocks {
  /** 이번 호출이 바꾼 블록 요소(문서 순서) */
  readonly blocks: readonly HTMLElement[];
  /** 블록 상태. 이 손잡이의 블록이 아니면(또는 해제 뒤) null */
  stateOf(block: HTMLElement): BlockState | null;
  /** 블록에 지금 붙어 있는 엔진(복원 대기 포함). 없으면 null */
  editorOf(block: HTMLElement): ErdEditor | null;
  /**
   * 실시간 미리보기(REQ-UI-024): 블록에 새 원문을 넘긴다. 붙어 있으면 외부 교체 경로(load)로 반영해 화면 위치와 남은 요소의 선택을
   * 지키고, 아니면 보관한 원문을 바꿔 다음 부착에 쓴다. 이 손잡이의 블록이 아니거나 읽을 수 없는 텍스트면 false
   */
  updateBlock(block: HTMLElement, text: string): boolean;
  /** 엔진·관찰자·이벤트를 모두 정리하고 원문 코드 블록을 되돌린다. 여러 번 불러도 된다 */
  release(): void;
  /**
   * 클릭 방식(REQ-MDV-004): 블록을 활성화한다(이미지를 누른 것과 같은 경로). 다른 활성 블록을 먼저 비활성화하고, 엔진을 붙여
   * 보관한 화면 위치를 되살린 뒤 엔진 컨테이너에 초점을 준다(`focus: false`면 주지 않는다). 클릭 방식이 아니거나, 이 손잡이의 블록이
   * 아니거나, 미지원이면 false
   */
  activate(block: HTMLElement, options?: ErdBlocksActivateOptions): boolean;
  /** 클릭 방식(REQ-MDV-007의 효과): 활성 블록을 비활성화한다. 초점은 옮기지 않는다. 활성 블록이 없거나 클릭 방식이 아니면 아무것도 하지 않는다 */
  deactivate(): void;
  /** 클릭 방식에서 지금 활성 블록 요소. 없으면(또는 클릭 방식이 아니면) null */
  activeBlock(): HTMLElement | null;
  /** 활성 블록을 크게 보기로 보이는 중인가(REQ-MDV-011) */
  isExpanded(): boolean;
}

/** 원문 높이가 이보다 작으면 이 높이로 둔다(코드 몇 줄 높이의 에디터는 쓸 수 없다) */
const MIN_HEIGHT = 240;
const DEFAULT_ROOT_MARGIN = '100% 0px';

/** 오류 목록 한 줄(줄·열이 있으면 앞에 붙인다) */
interface Issue {
  readonly line?: number;
  readonly column?: number;
  readonly message: string;
}

interface Block {
  readonly element: HTMLElement;
  readonly source: HTMLElement;
  readonly line: number | undefined;
  /** 원문 코드 블록의 원래 display(되돌릴 때) */
  readonly sourceDisplay: string;
  readonly frame: HTMLElement;
  readonly still: HTMLElement;
  /** 지금 원문(편집·updateBlock이 바꾼다). 정지 이미지가 없을 때 보이는 글자 */
  text: string;
  /** 다음 부착에 쓸 모델 텍스트와 형식(처음은 원문 erd, 떼고 나면 엔진이 쓴 json) */
  saved: { readonly format: 'erd' | 'json'; readonly text: string };
  viewport: Viewport | null;
  /** 정지 이미지 원시 픽셀. 클릭 방식에서는 압축 이미지(image)로 인코딩한 뒤 버린다(REQ-MDV-015) */
  snapshot: ImageData | null;
  /** 클릭 방식의 압축 이미지(PNG). 표시 캔버스를 비웠다가 다시 그릴 때 쓴다(design.md §6.3) */
  image: Blob | null;
  /** 저장소에 첫 이미지를 쓸 키. 저장소가 없거나 위치 없는 테이블이 있으면 null(REQ-MDV-017) */
  key: string | null;
  /** 지금 붙은 엔진이 캡처 엔진인가(떼어 읽은 이미지가 첫 이미지인가) */
  capture: boolean;
  /** 관찰 여유 영역 안인가(밖이면 표시 캔버스를 비운다) */
  inMargin: boolean;
  /** 표시 캔버스를 바꿀 때마다 늘린다(늦게 끝난 해독이 새 그림을 덮지 않게) */
  paints: number;
  editor: ErdEditor | null;
  root: HTMLElement | null;
  errors: HTMLElement | null;
  off: (() => void)[];
}

// @MX:NOTE: [AUTO] 시험 전용 통로 — 단위 시험(still-cache.test.ts)만 읽는다. index.ts가 다시 내보내지 않으므로 공개 API가 아니다.
// 손잡이마다 WeakMap 항목 하나라 손잡이와 함께 사라진다(sync-audit F6: 시험 구조를 바꾸지 않고 남긴다)
/** 시험이 블록 기록(원시 픽셀·압축 이미지)을 읽는 곳(AC-MDV-015 (가)). index.ts는 내보내지 않는다 */
export const blockRecords = new WeakMap<
  ErdBlocks,
  (
    element: HTMLElement,
  ) => { readonly snapshot: ImageData | null; readonly image: Blob | null } | undefined
>();

/**
 * 그리는 테이블이 모두 정해진 자리를 가졌는가(이미지 저장 조건, SPEC-AREA-001 R8, design.md §3.1).
 * 탭(`@view area=`)이 있으면 그 영역 소속만 그리고, 소속은 탭 자리나 바탕 자리 하나만 있으면 된다. 탭이 없으면 모든 테이블의 바탕 자리
 */
function hasFixedPositions(schema: Schema): boolean {
  const area = schema.subjectAreas.find((a) => a.id === schema.view?.subjectAreaId);
  if (area === undefined) return schema.tables.every((t) => t.position);
  const members = new Set(area.tableIds);
  const positions = area.positions ?? {};
  // 탭 자리는 자기 속성만 본다(테이블 이름이 constructor 같은 상속 속성이어도, SPEC-AREA-001 감사 F1)
  return schema.tables.every(
    (t) => !members.has(t.id) || Object.hasOwn(positions, t.id) || t.position !== undefined,
  );
}

const styled = <E extends HTMLElement>(el: E, css: Partial<CSSStyleDeclaration>): E => {
  Object.assign(el.style, css);
  return el;
};

// @MX:ANCHOR: [AUTO] renderErdBlocks — 마크다운 연동의 공개 진입점(블록 찾기·엔진 풀·정지 이미지·손실 덮개·편집 결과 전달·실시간 미리보기)
// @MX:REASON: 호스트 페이지·React 밖의 문서 사이트·E2E가 모두 이 함수 하나로 들어온다. 옵션 이름과 onChange 인자 순서는 design.md §6.4 계약이다
export function renderErdBlocks(root: ParentNode, options: RenderErdBlocksOptions = {}): ErdBlocks {
  const doc = (root as Node).ownerDocument ?? (root as Document);
  const createEditor = options.createEditor ?? createErd;
  const blocks: Block[] = [];
  const byElement = new Map<HTMLElement, Block>();
  const byFrame = new Map<Element, Block>();
  let released = false;
  /** 클릭 방식 상태 기계(activation: 'click'일 때만). 블록 등록 뒤에 만든다 */
  let click: ClickController<Block> | null = null;

  /** 정지 이미지 표시 캔버스(2D) */
  const imageCanvas = (): HTMLCanvasElement => {
    const canvas = styled(doc.createElement('canvas'), {
      display: 'block',
      width: '100%',
      height: '100%',
    });
    // 클릭 방식의 이미지 이름은 버튼(자리 still)이 가진다(design.md §4.4)
    if (clickMode) canvas.setAttribute('aria-hidden', 'true');
    return canvas;
  };
  const stillCanvas = (b: Block): HTMLCanvasElement | null => b.still.querySelector('canvas');
  /** 해독한 압축 이미지를 표시 캔버스로 보인다 */
  const putDecoded = (b: Block, image: DecodedImage): void => {
    const canvas = imageCanvas();
    drawDecoded(canvas, image);
    b.still.replaceChildren(canvas);
  };
  /** 압축 이미지를 해독해 다시 그린다(비운 표시 캔버스를 여유 영역에 돌아왔을 때) */
  const paint = (b: Block, image: Blob): void => {
    const seq = ++b.paints;
    void decodeImage(image).then((decoded) => {
      if (decoded && !released && seq === b.paints) putDecoded(b, decoded);
    });
  };
  // @MX:NOTE: [AUTO] 메모리 정책(design.md §6.3, R5) — 압축 이미지만 있는 블록이 관찰 여유 영역 밖이면 표시 캔버스 크기를 0으로 줄여 해독 픽셀을 놓는다.
  // 자리 높이는 그대로라 문서 높이가 변하지 않는다. 원시 픽셀(인코딩 전·실패)만 있는 블록은 다시 그릴 곳이 없으므로 줄이지 않는다
  const shrink = (b: Block): void => {
    const canvas = stillCanvas(b);
    if (!b.image || b.snapshot || !canvas) return;
    b.paints++;
    canvas.width = 0;
    canvas.height = 0;
  };
  /** 관찰 여유 영역 안팎 변화(클릭 방식) */
  const margin = (b: Block, inside: boolean): void => {
    b.inMargin = inside;
    if (!inside) shrink(b);
    else if (b.image && stillCanvas(b)?.width === 0) paint(b, b.image);
  };

  /** 분리 표시: 정지 이미지가 있으면 그 이미지, 없으면 원문 코드 블록 사본 */
  const showStill = (b: Block): void => {
    b.paints++;
    if (b.snapshot) {
      const canvas = imageCanvas();
      canvas.width = b.snapshot.width;
      canvas.height = b.snapshot.height;
      canvas.getContext('2d')?.putImageData(b.snapshot, 0, 0);
      b.still.replaceChildren(canvas);
    } else if (b.image) {
      // 압축 이미지만 있다(클릭 방식): 표시 캔버스가 있으면 그대로 두고, 비웠으면 다시 그린다
      if (b.inMargin && stillCanvas(b)?.width === 0) paint(b, b.image);
    } else {
      const pre = styled(doc.createElement('pre'), { margin: '0' });
      // 사본도 pre > code.language-erd라 처리한 블록 표시를 남긴다(renderErdBlocks를 다시 불러도 블록으로 보지 않게)
      pre.setAttribute(RENDERED_ATTR, '');
      const code = doc.createElement('code');
      code.className = 'language-erd';
      code.textContent = b.text;
      pre.append(code);
      b.still.replaceChildren(pre);
    }
    b.still.style.display = 'block';
  };
  const hideStill = (b: Block): void => {
    b.still.style.display = 'none';
  };

  /** 블록 위(원문 코드 블록 앞)에 오류 목록을 보인다. 없으면 지운다 */
  const showErrors = (b: Block, issues: readonly Issue[]): void => {
    if (issues.length === 0) {
      b.errors?.remove();
      b.errors = null;
      return;
    }
    if (!b.errors) {
      b.errors = doc.createElement('ul');
      b.errors.className = 'erd-js-errors';
      b.errors.setAttribute('role', 'status');
    }
    b.errors.replaceChildren(
      ...issues.map((issue) => {
        const li = doc.createElement('li');
        const at = issue.line === undefined ? '' : `${issue.line}:${issue.column ?? 1} `;
        li.textContent = `${at}${issue.message}`;
        return li;
      }),
    );
    b.source.before(b.errors);
  };

  /** 엔진을 쓸 수 없는 블록(O8): 에디터 자리를 지우고 원문 코드 블록을 그대로 보인다 */
  const restoreSource = (b: Block): void => {
    observer?.unobserve(b.frame);
    b.frame.remove();
    b.source.style.display = b.sourceDisplay;
  };

  /** 엔진을 뗀다. keep이면 다시 붙일 때 쓸 정지 이미지·화면 위치·모델을 먼저 보관한다(release는 보관하지 않는다) */
  const detachEngine = (b: Block, keep: boolean): void => {
    const editor = b.editor;
    if (!editor) return;
    if (keep) {
      // 떼기 직전 프레임 읽기(D-4, preserveDrawingBuffer 없음). 컨텍스트를 잃은 동안은 null이라 앞 정지 이미지를 둔다
      const frame = editor.readFrame();
      if (frame) b.snapshot = frame;
      // 복원 대기 중이어도 CPU 쪽 상태(모델·화면 위치)는 남아 있다(design.md §6.2 전이표)
      b.viewport = editor.getViewport();
      b.saved = { format: 'json', text: editor.serialize('json') };
    }
    for (const off of b.off) off();
    b.off = [];
    editor.release();
    b.root?.remove();
    b.editor = null;
    b.root = null;
  };

  // @MX:WARN: [AUTO] 부착 — 엔진 생성 직후 캔버스가 없으면 WebGL2 미지원 안내 경로다(SPEC-ENGINE-001 REQ-ENG-010). 엔진을 해제하고 원문으로 되돌린다
  // @MX:REASON: 미지원 엔진은 readFrame null·손실 알림 없음이라 상한 자리를 영원히 차지한다(결정 O8: 원문 유지, 상한 계산 제외). 공개 API에 지원 여부가 없어 캔버스 유무로 판정한다
  const attach = (b: Block): boolean => {
    const holder = styled(doc.createElement('div'), { position: 'absolute', inset: '0' });
    const host = styled(doc.createElement('div'), { width: '100%', height: '100%' });
    holder.append(host);
    b.frame.insertBefore(holder, b.still);
    let editor: ErdEditor;
    try {
      const read = loadSchema(b.saved.text, b.saved.format === 'erd' ? erdAdapter : jsonAdapter);
      showErrors(b, read.errors);
      // 클릭 방식의 활성 엔진만 활성 옵션을 합친다(REQ-MDV-010). 캡처 엔진과 기본 방식은 editor 옵션만이다
      const role = click?.roleOf(b);
      const extra = role === 'active' ? options.active?.editor : undefined;
      b.capture = role === 'capture';
      editor = createEditor(host, { ...options.editor, ...extra, schema: read.schema });
    } catch (error) {
      holder.remove();
      showErrors(b, [{ message: error instanceof Error ? error.message : String(error) }]);
      restoreSource(b);
      return false;
    }
    if (host.querySelector('canvas') === null) {
      editor.release();
      holder.remove();
      restoreSource(b);
      return false;
    }
    if (b.viewport) editor.setViewport(b.viewport);
    b.editor = editor;
    b.root = holder;
    b.off = [
      editor.on('change', (event) => {
        if (event.cause === 'replace') return;
        const text = editor.serialize('erd');
        b.text = text;
        // 편집 확정 때 정지 이미지를 다시 만든다(design.md §6.3)
        const frame = editor.readFrame();
        if (frame) b.snapshot = frame;
        options.onChange?.(b.element, text, { line: b.line });
      }),
      editor.on('contextlost', () => pool.contextLost(b)),
      editor.on('contextrestored', () => pool.contextRestored(b)),
    ];
    // 캡처 엔진은 보이지 않게 붙인다: 찍는 동안에도 블록은 원문 사본이나 앞 이미지를 보인다(design.md §3.1)
    if (click?.roleOf(b) === 'capture') {
      Object.assign(holder.style, { opacity: '0', pointerEvents: 'none' });
    } else {
      hideStill(b);
    }
    return true;
  };

  const clickMode = options.activation === 'click';
  const cache = clickMode ? options.cache : undefined;
  const store = cache ? safeStore(cache.store) : null;

  // @MX:WARN: [AUTO] 저장 대상 — 저장소에 쓰는 것은 캡처 엔진의 첫 이미지뿐이다(REQ-MDV-015·017). 활성 엔진에서 읽은 비활성화 이미지와
  // 위치 없는 테이블이 있는 블록의 이미지(key가 null)는 메모리에만 둔다
  // @MX:REASON: 비활성화 이미지는 선택 강조·바뀐 화면 위치·활성 옵션 테마를 담고, 위치 없는 블록은 배치 전 임시 격자일 수 있다(S3 7/10). 키에 쓰면 다른 모습이 영구히 남는다
  /** 클릭 방식: 표시 캔버스를 무손실 압축 이미지로 바꾸고 원시 픽셀을 버린다. first(캡처 엔진의 이미지)면 저장소에 쓴다 */
  const encode = (b: Block, first: boolean): void => {
    const frame = b.snapshot;
    // 컨텍스트를 잃어 새 프레임을 읽지 못했으면(원시 픽셀 없음) 앞 압축 이미지를 그대로 둔다
    if (!frame) return;
    // showStill이 방금 원시 픽셀로 그린 표시 캔버스
    void encodeCanvas(stillCanvas(b) as HTMLCanvasElement).then((image) => {
      // 그 사이 새 이미지가 왔거나 해제되었으면 버린다. 실패하면 원시 픽셀을 그대로 둔다
      if (!image || released || b.snapshot !== frame) return;
      b.snapshot = null;
      b.image = image;
      if (first && b.key) store?.set(b.key, image);
      if (!b.inMargin) shrink(b);
    });
  };

  /** 저장소 찾기(REQ-MDV-014): 키를 만들고, 맞는 크기의 이미지가 있으면 그것을 그리는 함수를 돌려준다 */
  const lookup = async (
    b: Block,
    images: SafeStore,
    version: string,
  ): Promise<(() => void) | null> => {
    const r = b.frame.getBoundingClientRect();
    const width = Math.round(r.width);
    const height = Math.round(r.height);
    const key = cacheKey({
      text: b.text,
      theme: options.editor?.theme === 'dark' ? 'dark' : 'light',
      width,
      height,
      pixelRatio: doc.defaultView?.devicePixelRatio ?? 1,
      version,
    });
    // 그리는 테이블 가운데 자리 없는 것이 있으면 이 블록의 이미지는 저장하지 않는다(design.md §6.5)
    b.key = hasFixedPositions(loadSchema(b.text, erdAdapter).schema) ? key : null;
    const found = await images.get(key);
    const decoded = found && !released ? await decodeImage(found) : null;
    // 가로세로 비가 자리와 맞지 않으면 버리고 다시 찍는다(spec.md §4.3 입력 신뢰). 버리는 해독 이미지는 놓는다(sync-audit F3)
    if (!found || !decoded) return null;
    if (!fitsFrame(decoded.width, decoded.height, width, height)) {
      if ('close' in decoded.source) decoded.source.close();
      return null;
    }
    return () => {
      b.snapshot = null;
      b.image = found;
      b.paints++;
      putDecoded(b, decoded);
      if (!b.inMargin) shrink(b);
    };
  };
  // 클릭 방식은 활성 1 + 캡처 1이 상한이다(design.md §3.2). maxEngines가 더 작으면 그 값
  const maxEngines = clickMode
    ? Math.min(options.maxEngines ?? DEFAULT_MAX_ENGINES, 2)
    : options.maxEngines;
  const pool = createEnginePool<Block>({
    ...(maxEngines === undefined ? {} : { maxEngines }),
    ...(options.restoreTimeoutMs === undefined
      ? {}
      : { restoreTimeoutMs: options.restoreTimeoutMs }),
    driver: {
      attach,
      detach: (b) => {
        // 캡처 엔진은 안정 판정으로 끝났을 때만 떼기 직전 프레임을 읽어 첫 이미지로 쓴다. 그만둔 캡처는 읽지도 보이지도 저장하지도 않고
        // 앞 표시(원문 사본·앞 이미지)를 그대로 둔다(REQ-MDV-005·006·015, sync-audit F2)
        const capture = b.capture;
        const first = capture && click?.settled(b) === true;
        const read = !capture || first;
        b.capture = false;
        detachEngine(b, read);
        showStill(b);
        click?.detached(b);
        if (clickMode && read) encode(b, first);
      },
      cover: showStill,
      // 캡처 엔진은 보이지 않게 붙어 있으므로 덮개를 걷어도 블록 표시(원문·앞 이미지)를 그대로 둔다
      uncover: (b) => {
        if (click?.roleOf(b) !== 'capture') hideStill(b);
      },
    },
  });

  /** 화면 가운데에서 블록 가운데까지 거리(상한 순위) */
  const distance = (b: Block): number => {
    const r = b.frame.getBoundingClientRect();
    const dx = r.left + r.width / 2 - (globalThis.innerWidth ?? 0) / 2;
    const dy = r.top + r.height / 2 - (globalThis.innerHeight ?? 0) / 2;
    return Math.hypot(dx, dy);
  };

  // @MX:WARN: [AUTO] 순위 갱신 예약 — IntersectionObserver 콜백·스크롤·창 크기 변화가 몰려도 프레임마다 한 번, 붙이기는 한 프레임에 하나(design.md §10)
  // @MX:REASON: 스크롤 중 엔진 여러 개를 한 프레임에 만들면 프레임이 끊긴다. 남은 붙이기는 다음 프레임으로 넘긴다
  let frameHandle: number | null = null;
  const schedule = (): void => {
    // 클릭 방식의 순위는 상태 기계가 정한다(스크롤·창 크기 변화로 엔진을 붙이지 않는다)
    if (released || frameHandle !== null || click) return;
    frameHandle = globalThis.requestAnimationFrame(() => {
      frameHandle = null;
      if (pool.rank(distance, 1)) schedule();
    });
  };

  const IO = globalThis.IntersectionObserver;
  const observer =
    typeof IO === 'function'
      ? new IO(
          (entries) => {
            // 클릭 방식은 보이는 것만으로 엔진을 붙이지 않는다(REQ-MDV-008). 캡처 대기열만 깨운다
            if (click) {
              for (const entry of entries) {
                const b = byFrame.get(entry.target);
                if (b) margin(b, entry.isIntersecting);
              }
              click.kick();
              return;
            }
            for (const entry of entries) {
              const b = byFrame.get(entry.target);
              if (b) pool.setVisible(b, entry.isIntersecting);
            }
            schedule();
          },
          { rootMargin: options.rootMargin ?? DEFAULT_ROOT_MARGIN },
        )
      : null;

  for (const found of findErdBlocks(root)) {
    const height =
      options.height ??
      Math.max(MIN_HEIGHT, Math.round(found.source.getBoundingClientRect().height));
    const frame = styled(doc.createElement('div'), {
      position: 'relative',
      width: '100%',
      height: `${height}px`,
      overflow: 'hidden',
    });
    frame.className = 'erd-js-frame';
    const still = styled(doc.createElement('div'), {
      position: 'absolute',
      inset: '0',
      overflow: 'auto',
    });
    still.className = 'erd-js-still';
    frame.append(still);
    const b: Block = {
      element: found.element,
      source: found.source,
      line: found.line,
      sourceDisplay: found.source.style.display,
      frame,
      still,
      text: found.text,
      saved: { format: 'erd', text: found.text },
      viewport: null,
      snapshot: null,
      image: null,
      key: null,
      capture: false,
      inMargin: true,
      paints: 0,
      editor: null,
      root: null,
      errors: null,
      off: [],
    };
    found.element.setAttribute(RENDERED_ATTR, '');
    found.source.after(frame);
    found.source.style.display = 'none';
    showStill(b);
    blocks.push(b);
    byElement.set(b.element, b);
    byFrame.set(frame, b);
    pool.add(b);
    if (observer) observer.observe(frame);
    else if (!clickMode) pool.setVisible(b, true);
  }

  click = clickMode
    ? createClickController<Block>({
        doc,
        pool,
        blocks,
        maxEngines: maxEngines ?? DEFAULT_MAX_ENGINES,
        centerDistance: distance,
        ...(options.active?.hideInline ? { hideInline: options.active.hideInline } : {}),
        ...(options.active?.expandable === undefined
          ? {}
          : { expandable: options.active.expandable }),
        ...(options.labels ? { labels: options.labels } : {}),
        ...(store && cache ? { lookup: (b: Block) => lookup(b, store, cache.version) } : {}),
      })
    : null;
  click?.kick();

  const win = doc.defaultView;
  win?.addEventListener('scroll', schedule, { capture: true, passive: true });
  win?.addEventListener('resize', schedule, { passive: true });
  if (!observer && blocks.length > 0 && !click) schedule();

  const handle: ErdBlocks = {
    blocks: blocks.map((b) => b.element),
    stateOf: (el) => {
      const b = byElement.get(el);
      return b ? (pool.state(b) ?? null) : null;
    },
    editorOf: (el) => byElement.get(el)?.editor ?? null,
    updateBlock(el, text) {
      const b = byElement.get(el);
      if (!b) return false;
      b.text = text;
      if (b.editor) {
        const result = b.editor.load({ format: 'erd', text });
        showErrors(b, result.ok ? result.errors : [{ message: result.reason.message }]);
        return result.ok;
      }
      b.saved = { format: 'erd', text };
      if (pool.state(b) === 'unsupported') {
        (b.source.querySelector('code') ?? b.source).textContent = text;
        return true;
      }
      // 클릭 방식: 새 이미지가 나올 때까지 앞 이미지를 그대로 보이고 대기열에 다시 넣는다(REQ-MDV-005)
      if (click) {
        if (!b.snapshot && !b.image) showStill(b);
        click.requeue(b);
        return true;
      }
      // 낡은 정지 이미지 대신 새 원문을 보인다
      b.snapshot = null;
      showStill(b);
      return true;
    },
    release() {
      if (released) return;
      released = true;
      if (frameHandle !== null) globalThis.cancelAnimationFrame(frameHandle);
      frameHandle = null;
      click?.dispose();
      observer?.disconnect();
      win?.removeEventListener('scroll', schedule, { capture: true });
      win?.removeEventListener('resize', schedule);
      pool.dispose();
      for (const b of blocks) {
        detachEngine(b, false);
        b.errors?.remove();
        b.frame.remove();
        b.source.style.display = b.sourceDisplay;
        b.element.removeAttribute(RENDERED_ATTR);
      }
      byElement.clear();
      byFrame.clear();
    },
    activate(el, how) {
      const b = byElement.get(el);
      return b && click ? click.activate(b, how) : false;
    },
    deactivate: () => click?.deactivate(),
    activeBlock: () => click?.activeBlock()?.element ?? null,
    isExpanded: () => click?.isExpanded() ?? false,
  };
  blockRecords.set(handle, (el) => byElement.get(el));
  return handle;
}
