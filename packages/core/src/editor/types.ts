// 에디터 객체의 공개 타입 (SPEC-ENGINE-001 design.md §8.1, REQ-ENG-021). 이름은 가칭이다.
// §8.1 표가 공개 API의 닫힌 목록이다. 이 파일에는 지금까지 만든 마일스톤 몫만 있다:
// M2 — 명령(execute·undo·redo), 화면(getViewport·setViewport·zoomBy·fitAll·fitSelection), 선택(getSelection),
//      키보드 초점(getFocus·setFocus), 알림(on('focuschange')), 수명 주기 일부(release).
// M6a — 보기 설정(getView·setView), 테마(getTheme·setTheme).
// M6b — 외부 교체·형식(load·listFormats·serialize), 클립보드(copySelection·paste), 검색과 이동(search·focusElement),
//       오버레이 지원(getNameRect·getHoverInfo·drawOverview·describeSelection), 알림(selectionchange·hover·viewportchange·change).
// M7a — 수명 주기(readFrame·release), 알림(contextlost·contextrestored).
// M7b — 배치(relayout). 이로써 §8.1 표 전체다(test/editor/public-api-closed-list.test.ts가 표와 비교한다).
import type { CellField, FocusValue } from '../interaction/focus.js';
import type { Tool } from '../interaction/canvas-object.js';
import type { ClipboardFragment, ClipboardInput, PastePoint } from '../clipboard/index.js';
import type { Command, CommandRejection, CommandResult } from '../model/commands/types.js';
import type { Viewport } from '../model/types.js';
import type { ThemeName } from '../render/theme.js';
import type { EngineView, ViewPatch } from '../render/view-settings.js';
import type { PasteApiResult } from './api-clipboard.js';
import type { CellRect, HoverInfo, ScreenRect, WorldRect } from './api-overlay.js';
import type { SearchResult } from './api-search.js';
import type { EditorListener, EditorEventName } from './events.js';
import type { LoadInput, LoadResult } from './replace.js';

export type {
  ContextMenuRequest,
  EditorEventMap,
  EditorEventName,
  EditorListener,
  EditRequest,
  HoverTarget,
} from './events.js';
export type { LoadFailure, LoadInput, LoadResult } from './replace.js';
export type { PasteApiResult } from './api-clipboard.js';
export type { CellRect, HoverInfo, ScreenRect, WorldRect } from './api-overlay.js';
export type { SearchResult } from './api-search.js';
export type { ClipboardFragment, ClipboardInput, PastePoint } from '../clipboard/index.js';
export type { CellField, FocusLevel, FocusValue } from '../interaction/focus.js';
export type { ThemeName, ThemeOverrides, ThemeTokenName } from '../render/theme.js';
export type { EngineView, ViewPatch } from '../render/view-settings.js';

/** 다시 배치 대상(relayout): 전체, 선택, 겹침 풀기(SPEC-LAYOUT-001 REQ-LAY-030). 단축키·툴바·캔버스 메뉴·배치 요청이 같이 쓴다 */
export type RelayoutTarget = 'all' | 'selection' | 'overlaps';

/** setView 결과. 거부되면 이유를 돌려주고 모델은 그대로다 */
export type ViewResult =
  { readonly ok: true } | { readonly ok: false; readonly reason: CommandRejection };

/**
 * 보기 여백: 캔버스 네 변에서 안쪽으로 가려진 띠의 두께(CSS px). 화면 맞춤(fitAll·fitSelection)이 이 띠를 피한다
 * (SPEC-UI-005 REQ-FIT-002·003). 내장 UI는 루트 안 내장 툴바가 덮는 위쪽만 알린다
 */
export interface ViewInsets {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

/**
 * 편집 묶음 손잡이(SPEC-EDIT-001 design.md §5.1·§5.2). 손잡이로 실행한 명령은 바로 모델을 바꾸고 change를 내지만 기록은 commit 때
 * 한 단계로 남는다. 열린 동안 손잡이 밖의 모델 변경이나 새 beginTransaction이 오면 먼저 commit된다
 */
export interface EditTransaction {
  /** 열린 동안 true. commit·cancel·release 뒤 false */
  readonly open: boolean;
  /** execute와 같은 결과. 닫힌 손잡이면 실행하지 않고 `{ ok: false, reason: { code: 'INVALID_VALUE', … } }` */
  execute(command: Command): CommandResult;
  /** 묶음 안 명령을 기록 한 단계로. 기록했으면 true(명령이 없거나 닫혔으면 false). change는 내지 않는다 */
  commit(): boolean;
  /** 묶음 안 명령을 뒤에서부터 되돌린다(기록 없음). 되돌린 것이 있으면 true */
  cancel(): boolean;
}

/** 초점 변경 알림 리스너. 초점 요소가 지워지면 null을 받는다 */
export type FocusChangeListener = (focus: FocusValue | null) => void;

export interface ErdEditor {
  /**
   * SPEC-CORE-001 명령을 실행한다. 거부되면 `{ ok: false, reason }`으로 이유를 돌려주고 캔버스에는 표시하지 않는다
   * (REQ-ENG-014, design.md §6.5). 읽기 전용에서도 실행된다(읽기 전용은 사용자 입력만 막는다, REQ-ENG-016)
   */
  execute(command: Command): CommandResult;
  /** 실행 취소. 되돌린 것이 있으면 true */
  undo(): boolean;
  /** 다시 실행. 다시 한 것이 있으면 true */
  redo(): boolean;
  /**
   * 편집 묶음을 연다(SPEC-EDIT-001 REQ-EDIT-017, design.md §5). 여러 명령을 실행 취소 한 단계로 묶는다. 중첩은 없고 열린 묶음은 먼저
   * commit된다. 읽기 전용에서도 실행된다
   */
  beginTransaction(): EditTransaction;
  getViewport(): Viewport;
  /** 즉시 이동(진행 중 애니메이션은 멈춤) */
  setViewport(viewport: Viewport): void;
  /** 화면 가운데 기준으로 factor배 확대(즉시) */
  zoomBy(factor: number): void;
  /**
   * 전체 보기. 짧은 애니메이션, prefers-reduced-motion이면 즉시 이동 (design.md §6.2).
   * 보기 여백(setViewInsets)을 뺀 남은 칸 안에 맞춤 여백 24 CSS px를 두고 맞추며 남은 칸 가운데에 둔다.
   * 남은 칸이 맞춤 여백 뒤 폭이나 높이가 없으면 여백을 무시하고 캔버스 전체에 맞춘다(SPEC-UI-005 REQ-FIT-003)
   */
  fitAll(): void;
  /** 선택한 요소를 모두 화면 안에 담는다. 선택이 없으면 아무것도 하지 않는다. 애니메이션과 보기 여백 규칙은 fitAll과 같다 */
  fitSelection(): void;
  /**
   * 보이는 모든 테이블 상자와 보이는 모든 그룹 상자(제목 띠·안쪽 여백 포함)를 감싸는 가장 작은 월드 사각형(사본).
   * 주제 영역 필터로 숨은 테이블과 소속 테이블이 모두 숨은 그룹은 빠진다. 보이는 테이블이 없거나 해제 뒤·WebGL2 미지원이면 null
   * (SPEC-UI-005 REQ-FIT-001·006)
   */
  getContentBounds(): WorldRect | null;
  /**
   * 보기 여백을 바꾼다(SPEC-UI-005 REQ-FIT-002). 받은 키(top·right·bottom·left)만 바꾸고 주지 않은 키는 그대로 둔다.
   * 유한한 0 이상 숫자가 아닌 값은 0으로 보고, 다른 키는 무시한다. 인자가 객체가 아니거나 해제 뒤면 아무것도 바꾸지 않는다.
   * 여백을 바꿔도 화면은 옮기지 않는다. 다만 저장된 여백을 실제로 바꾼 첫 호출이 처음 맞춤 뒤 화면이 움직이지 않았을 때 오면
   * (setViewport·zoomBy·fitAll·선택이 있는 fitSelection·사용자 입력·키보드 초점 이동·focusElement·setFocus·가장자리 자동 이동이 없었음.
   * 컨테이너 크기·픽셀 비율 맞춤은 움직임이 아님) 애니메이션 없이 그때의 fitAll 화면으로 곧바로 옮긴다(REQ-FIT-004·005).
   * WebGL2 미지원 에디터는 자동으로 다시 맞추지 않는다
   */
  setViewInsets(insets: Partial<ViewInsets>): void;
  /** 보기 여백의 사본 `{ top, right, bottom, left }`(처음 값 모두 0) */
  getViewInsets(): ViewInsets;
  /** 선택한 요소 ID(선택한 순서) */
  getSelection(): string[];
  /** 선택을 모두 해제한다(선택이 있었으면 selectionchange 한 번). 화면·키보드 초점은 바꾸지 않는다 */
  clearSelection(): void;
  /** 키보드 초점 값 `{ kind, id, level, tableId }`(사본). 없으면 null (design.md §6.3) */
  getFocus(): FocusValue | null;
  /**
   * 키보드 초점만 바꾼다. 선택은 바꾸지 않는다. 요소 ID(테이블은 테이블 수준, 컬럼은 그 테이블 안, 관계는 자식 테이블 안)
   * 또는 getFocus가 돌려준 값(수준·들어간 테이블을 되살림)을 받는다. 설정 뒤 focuschange를 한 번 내고, 화면 밖이면 화면 안으로 옮긴다.
   * 모델에 맞지 않는 대상은 무시한다
   */
  setFocus(target: string | FocusValue): void;
  /**
   * 보기 설정(이름 표시, 항목별 보이기, 표기법, 주제 영역 필터)의 사본. subjectAreaId null = 필터 없음 (design.md §8.1, REQ-ENG-017)
   * visibleFields는 그리기에 쓰는 목록이다. 모델에 목록이 없으면(정하지 않음) 다섯 항목 모두를 돌려준다(M6c)
   */
  getView(): EngineView;
  /**
   * 준 키만 바꾼다. SPEC-CORE-001 setView 명령 하나(실행 취소 한 번)로 모델 Schema.view에 남는다. 테이블·컬럼·관계는 바꾸지 않는다.
   * 값이 맞지 않거나 없는 주제 영역이면 거부 이유를 돌려준다(캔버스에는 표시하지 않음)
   * visibleFields: 배열 = 그 목록(빈 배열 = 모두 숨김, .erd `fields=()`), null = 목록을 지워 정하지 않음(모두 보임)으로 (M6c)
   */
  setView(patch: ViewPatch): ViewResult;
  /** 지금 테마 이름 */
  getTheme(): ThemeName;
  /** 밝은·어두운 테마로 바꾼다(호스트 토큰 덮어쓰기 유지, 글리프 아틀라스 유지). 모르는 값은 무시한다 (design.md §3.5) */
  setTheme(theme: ThemeName): void;
  /**
   * 선택의 SPEC-CORE-001 클립보드 조각 `{ text, json }`(text = erd 텍스트, json = JSON 봉투). 시스템 클립보드에는 쓰지 않는다.
   * 복사할 테이블(선택한 테이블과 선택한 그룹의 소속 테이블)이 없으면 null
   */
  copySelection(): ClipboardFragment | null;
  /**
   * 텍스트(erd 텍스트·JSON 봉투, 또는 MIME 형식별 내용)를 at(월드 좌표, 없으면 화면 가운데)에 붙인다. 붙인 테이블은 선택하지 않는다.
   * 읽을 수 없거나 거부되면 이유를 돌려주고 캔버스에는 표시하지 않는다. 읽기 전용에서도 실행된다(호스트 호출)
   */
  paste(text: ClipboardInput, at?: PastePoint): PasteApiResult;
  /**
   * 다시 배치(design.md §7): 'all'은 모든 테이블, 'selection'은 선택한 테이블과 선택한 그룹의 소속 테이블.
   * SPEC-CORE-001 자동 배치를 Web Worker에서 돌리고, 결과를 위치 변경 명령 하나(change 알림 한 번, 실행 취소 한 번)로 적용한다.
   * 결과가 오기 전에 새 배치를 요청하면 앞 결과는 버린다. 결과를 기다리는 사이 옮기거나 지운 테이블은 결과에서 뺀다.
   * 대상이 없으면(선택 없음, 테이블 없음, 모르는 값) 아무것도 하지 않는다. 결과는 비동기로 오며 돌려주는 값은 없다.
   * 'overlaps'는 겹침 풀기(SPEC-LAYOUT-001 REQ-LAY-030): 선택이 없으면 지금 탭의 겹친 표 모두, 선택이 있으면 그 가운데 겹친 표만
   * 가장 가까운 빈자리로 옮긴다(캔버스 물건은 장애물, 그룹이 통째로 옮겨지는 경우만 예외). 영역 탭이면 탭 자리를 쓴다. 겹침이 없으면 바뀌는 것이 없다
   */
  relayout(target: RelayoutTarget): void;
  /**
   * 테이블·컬럼을 논리명과 물리명 모두로 찾는다(대소문자 무시, 부분 일치, 모델 순서, 테이블 다음에 그 테이블의 컬럼).
   * 그 뒤에 그려진 그룹(필터를 지난 소속 테이블이 있는 그룹)을 이름으로 찾아 모델 순서로 `{ kind: 'group', id, tableId: id, physicalName: 이름 }`을
   * 더한다(SPEC-EDIT-001). 앞뒤 공백을 뺀 질의가 비면 결과 없음. 주제 영역 필터로 숨긴 테이블과 그 컬럼은 빠진다
   */
  search(query: string): SearchResult[];
  /**
   * 요소(테이블·컬럼·관계 ID)를 단독 선택하고 그 요소가 속한 테이블(관계는 자식 테이블)의 중심을 화면 중심으로 옮긴다.
   * 키보드 초점도 그 요소로 옮긴다(같은 값이면 focuschange 없음, SPEC-VIEW-001). 배율은 바꾸지 않는다. 이동은 화면 맞춤과 같은 짧은 애니메이션(prefers-reduced-motion이면 즉시).
   * 그룹 ID면(펼침·접힘 모두) 그 그룹을, 접힌 그룹에 숨은 소속 테이블·그 컬럼과 자식 끝 테이블이 숨은 관계면 그 접힌 그룹을 단독 선택하고
   * 키보드 초점을 주며, 화면을 그 그룹 상자에 맞춘다(배율이 바뀔 수 있음). 그룹은 펼치지 않는다(SPEC-EDIT-001).
   * 모르는 ID, 주제 영역 필터로 숨긴 테이블의 요소, 그려지지 않은 그룹이면 아무것도 하지 않고 false
   */
  focusElement(id: string): boolean;
  /** 등록된 형식 이름(등록 순서): 기본 json·erd와 호스트 옵션 formats */
  listFormats(): string[];
  /**
   * 외부 교체(REQ-ENG-019): 텍스트를 형식으로 읽어 모델을 바꾼다. 화면 상태와 아직 있는 요소의 선택을 지키고 바뀐 요소만 다시 그린다.
   * 문법 오류가 있으면 읽을 수 있는 부분을 반영하고 오류 목록을 돌려준다. 등록되지 않은 형식·읽을 수 없는 텍스트는 모델을 그대로 두고
   * 이유를 돌려준다(예외 없음). 교체는 SPEC-CORE-001 규칙대로 실행 취소 기록을 비운다
   */
  load(input: LoadInput): LoadResult;
  /**
   * 지금 모델을 형식 텍스트로 쓴다. 등록되지 않은 형식이면 SPEC-CORE-001 ErdError(ADAPTER_NOT_REGISTERED)를 던진다.
   * `previous`(고칠 이전 글)를 주면 원문을 지키는 형식(Mermaid)은 바뀐 조각만 고친 글을 돌려준다. 다른 형식은 무시한다
   */
  serialize(format: string, previous?: string): string;
  /**
   * 편집할 수 있는 이름(테이블 ID면 헤더 이름, 컬럼 ID면 그 행 이름)을 그린 자리의 화면 사각형(캔버스 왼쪽 위 기준 CSS px).
   * 가로는 그린 글자의 펜 범위, 세로는 그 줄 가운데의 글자 크기 높이다. 그 이름을 그리지 않는 경우(멀리 단계, 중간 단계의 컬럼,
   * 주제 영역 필터로 숨긴 테이블, 접혀 보이지 않는 컬럼)와 모르는 ID는 null. 화면 밖이어도 사각형을 돌려준다
   */
  getNameRect(elementId: string): ScreenRect | null;
  /**
   * 컬럼 칸의 화면 사각형(캔버스 왼쪽 위 기준 CSS px, SPEC-UI-003 design.md §3.1). 진짜 칸은 행 띠를 빈틈없이 나눈 사각형이다:
   * 첫 칸은 행 왼쪽 끝부터, 마지막 진짜 칸은 행 오른쪽 끝까지(포인터 가로 판정과 같은 분할). 자리가 없는 기본값·설명 칸은
   * `virtual: true`이고 행 오른쪽 끝 + 16px, 폭 120px, 높이 최소 24px다(엔진이 그리지 않는다).
   * 모르는 ID, 숨긴 칸, 읽기 전용의 자리 없는 칸, 행을 그리지 않는 단계·테이블은 null. 화면 밖이어도 사각형을 돌려준다
   */
  getCellRect(columnId: string, field: CellField): CellRect | null;
  /**
   * 테이블 상자(머리 포함) 또는 컬럼 행 띠의 화면 사각형(getCellRect와 같은 좌표계). 관계·그룹·모르는 ID,
   * 주제 영역 필터로 숨긴 테이블은 null. 컬럼은 그 행을 그리지 않는 단계에서 null이고, 테이블은 모든 단계에서 값이 있다
   */
  getElementRect(elementId: string): ScreenRect | null;
  /**
   * 호스트 요소(내장 UI의 순서 손잡이 등)의 누름에서 컬럼 순서 끌기를 시작한다(SPEC-UI-003 design.md §16.3, SPEC-ENGINE-001 개정 E11).
   * 같은 문서 안 요소의 `pointerdown` 처리기 안에서 그 이벤트(주 버튼, 눌린 포인터)를 넘겨 부른다. 시작하면 캔버스로 포인터를 잡고
   * (`setPointerCapture`) 에디터 컨테이너에 초점을 준다(스크롤 없음, 그래서 Escape를 엔진이 받는다). 선택과 키보드 초점은 바꾸지 않는다.
   * 그 뒤 끄기·표시선·놓을 자리·명령·화면 끝 자동 이동은 캔버스 안 순서 구역에서 시작한 끌기와 같다. 끌기 문턱은 따로 없어 움직이지 않고
   * 놓으면 명령이 없다. Escape·`pointercancel`은 명령 없이 끝낸다. 읽기 전용, 해제 뒤, 모르는 컬럼, 그 줄을 그리지 않음
   * (`getCellRect(columnId, 'name')`이 null), 주 버튼이 아님, 다른 포인터 끌기가 진행 중, 활성 포인터가 아니어서 캡처할 수 없음이면
   * 아무것도 하지 않고 false. 시작했으면 true
   */
  startColumnReorder(columnId: string, event: PointerEvent): boolean;
  /** 컬럼(설명·타입·NULL 여부)·관계(이름·부모와 자식 카디널리티·식별 여부)의 마우스 올림 정보. 테이블·모르는 ID는 null */
  getHoverInfo(elementId: string): HoverInfo | null;
  /**
   * 화면 사각형(캔버스 CSS px)을 등록하면 그 뒤 프레임마다 그 scissor 영역에 전체 축소 그림을 그린다(같은 WebGL 컨텍스트).
   * null이면 멈춘다. 캔버스 밖 부분은 잘라 낸다.
   * 돌려주는 값(SPEC-UI-001 결정 D1): 지금 다이어그램 범위로 맞춘, 등록한 영역(자른 뒤) 전체에 대응하는 월드 사각형.
   * 다이어그램 범위가 바뀌면(테이블 추가·이동) 다시 불러 새 값을 받는다. null 등록·넓이 없음·테이블 없음·해제 뒤·WebGL2 미지원은 null.
   * bounds(SPEC-VIEW-001 REQ-VIEW-007)를 주면 다이어그램 범위 대신 그 월드 범위를 영역에 맞춰 그리고 돌려준다(테이블이 없어도 null이 아님).
   * 유한하지 않거나 폭·높이가 0 이하인 bounds는 주지 않은 것과 같다
   */
  drawOverview(rect: ScreenRect | null, bounds?: WorldRect): WorldRect | null;
  /** 지금 선택의 한 문장 설명(예: "회원(member) 테이블, 컬럼 12개, 관계 3개"). 선택이 없으면 "선택 없음" */
  describeSelection(): string;
  /** 지금 편집 도구(SPEC-CANVAS-001 K17, design.md §4.1). 기본 'select' */
  getTool(): Tool;
  /** 편집 도구를 바꾼다. 모르는 값이거나 읽기 전용이면 false(예외 없음). 실제로 바뀌면 toolchange 알림 한 번 */
  setTool(tool: Tool): boolean;
  /** 알림 연결. 돌려준 함수를 부르면 끊는다. 알림 이름은 design.md §8.1 목록이다. 모르는 이름이면 아무것도 연결하지 않는다 */
  on<K extends EditorEventName>(type: K, listener: EditorListener<K>): () => void;
  /**
   * 한 프레임을 그리게 하고 같은 호출 안에서 드로잉 버퍼 픽셀을 읽어 이미지(드로잉 버퍼 크기, 위쪽 줄이 먼저인 RGBA)로 돌려준다.
   * preserveDrawingBuffer를 쓰지 않는다. drawOverview로 등록한 축소 그림도 들어간다. 아직 못 만든 글자는 빈 자리로 남는다(글리프 대기).
   * 컨텍스트를 잃은 동안·해제 뒤·WebGL2 미지원이면 그리지 않고 null (design.md §8, REQ-ENG-025)
   */
  readFrame(): ImageData | null;
  /**
   * 프레임 예약을 멈추고 이벤트 연결을 끊은 뒤 캔버스를 떼고 컨텍스트를 내놓는다(WEBGL_lose_context.loseContext).
   * 해제 뒤에는 어떤 알림도 내지 않는다(해제가 일으킨 손실 포함). 컨텍스트를 잃고 복원을 기다리는 중에도 부를 수 있고,
   * 이때는 복원 대기를 그만둔다. 예외를 던지지 않고 여러 번 불러도 된다. 해제한 에디터는 다시 쓰지 않는다 (REQ-ENG-025)
   */
  release(): void;
}
