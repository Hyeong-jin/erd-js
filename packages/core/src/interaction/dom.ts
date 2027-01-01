// DOM 입력 연결 (SPEC-ENGINE-001 T-034~T-046, design.md §6). 브라우저 이벤트 → 정규화한 입력 → 상호작용 연결(controller.ts).
// createErd가 마운트할 때만 부른다(모듈 최상위에서 브라우저 객체를 건드리지 않음, REQ-ENG-024).
// 포인터: 캔버스의 pointerdown·move·up·cancel·leave(포인터 캡처로 캔버스 밖에서도 이어 받음). 휠: 캔버스(기본 동작을 막아 페이지 스크롤·
// 브라우저 확대 대신 엔진 확대). 키·copy·paste: 컨테이너가 초점을 가질 때만(입력칸 안에서는 처리하지 않음).
// 처리하지 않는 키(F6·Shift+F6, 테이블 수준 경계의 Tab 포함)는 preventDefault도 stopPropagation도 하지 않는다(REQ-ENG-015).
// 거부 이유 문구(design.md §6.5)는 컨테이너 안의 요소 하나로 띄우고, 3초 뒤 또는 다음 입력(키·포인터 누르기·휠)에서 닫는다.
import { CLIPBOARD_JSON_MIME } from '../clipboard/index.js';
import type { InteractionController, PointerInput } from './controller.js';
import { REJECTION_CLOSE_MS, placeRejection, type RejectionAnchor } from './rejection.js';

interface DomEventLike {
  preventDefault(): void;
  readonly target?: unknown;
}

interface PointerEventLike extends DomEventLike {
  readonly pointerId: number;
  readonly pointerType: string;
  readonly clientX: number;
  readonly clientY: number;
  readonly button: number;
  readonly buttons?: number;
  readonly shiftKey: boolean;
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
}

interface MouseEventLike extends DomEventLike {
  readonly clientX: number;
  readonly clientY: number;
}

interface WheelEventLike extends DomEventLike {
  readonly clientX: number;
  readonly clientY: number;
  readonly deltaY: number;
  readonly deltaX?: number;
  readonly deltaMode: number;
  readonly ctrlKey: boolean;
  readonly metaKey?: boolean;
  readonly shiftKey?: boolean;
}

interface KeyEventLike extends DomEventLike {
  readonly key: string;
  readonly shiftKey?: boolean;
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
  readonly altKey?: boolean;
  readonly repeat?: boolean;
  readonly code?: string;
  readonly isComposing?: boolean;
}

interface ClipboardDataLike {
  setData(type: string, value: string): void;
  getData(type: string): string;
}

interface ClipboardEventLike extends DomEventLike {
  readonly clipboardData?: ClipboardDataLike | null;
}

/** 리스너를 DOM 리스너 타입으로 넘긴다(이벤트 모양은 위 *Like 인터페이스가 정한다) */
type AnyListener = (event: never) => void;
const asListener = (fn: AnyListener): EventListener => fn as unknown as EventListener;

/** 입력칸·편집 가능 요소 안의 키·클립보드 이벤트는 엔진이 처리하지 않는다(design.md §6.3) */
function isEditable(target: unknown): boolean {
  const t = target as { tagName?: unknown; isContentEditable?: unknown } | null;
  if (!t) return false;
  const tag = typeof t.tagName === 'string' ? t.tagName.toUpperCase() : '';
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable === true;
}

const pointerType = (type: string): PointerInput['type'] =>
  type === 'touch' ? 'touch' : type === 'pen' ? 'pen' : 'mouse';

export interface RejectionView {
  /** 이유 문구를 기준점 옆에 띄운다(열린 문구가 있으면 바꾼다) */
  show(message: string, anchor: RejectionAnchor): void;
  hide(): void;
}

// 문구 모양(design-direction.md §3 chrome 토큰, §7 피할 기본값: 그림자·흐림·큰 둥근 모서리 없음)
const BUBBLE_STYLE: Readonly<Record<string, string>> = {
  position: 'absolute',
  zIndex: '1',
  maxWidth: '320px',
  padding: '4px 8px',
  boxSizing: 'border-box',
  font: '12px/1.4 "Pretendard Variable", Pretendard, system-ui, sans-serif',
  color: '#3B4856',
  background: '#FFFFFF',
  border: '1px solid #DDE3E9',
  borderRadius: '3px',
  pointerEvents: 'none',
  whiteSpace: 'pre-wrap',
};

/** 거부 이유 문구 요소. createErd가 마운트할 때 만든다(문구 요소는 띄울 때만 컨테이너에 붙인다) */
export function createRejectionView(
  canvas: HTMLCanvasElement,
  container: HTMLElement,
  size: () => { readonly width: number; readonly height: number },
): RejectionView {
  const doc = container.ownerDocument;
  const win = doc.defaultView;
  let el: HTMLElement | null = null;
  let timer: number | null = null;

  const hide = (): void => {
    if (timer !== null) win?.clearTimeout(timer);
    timer = null;
    if (el) container.removeChild(el);
    el = null;
  };

  return {
    hide,
    show(message, anchor) {
      hide();
      const bubble = doc.createElement('div');
      Object.assign(bubble.style, BUBBLE_STYLE);
      bubble.setAttribute('role', 'status');
      bubble.setAttribute('aria-live', 'polite');
      bubble.setAttribute('data-erd-rejection', '');
      bubble.textContent = message;
      container.appendChild(bubble);
      el = bubble;
      const at = placeRejection(
        anchor,
        { width: bubble.offsetWidth || 0, height: bubble.offsetHeight || 0 },
        size(),
      );
      // 캔버스 기준 좌표 → 문구의 위치 기준(가장 가까운 위치 지정 조상, 없거나 body면 문서) 좌표
      const c = canvas.getBoundingClientRect();
      const parent = bubble.offsetParent as HTMLElement | null;
      let left = c.left + at.x;
      let top = c.top + at.y;
      if (parent && parent !== doc.body) {
        const p = parent.getBoundingClientRect();
        left += parent.scrollLeft - p.left - parent.clientLeft;
        top += parent.scrollTop - p.top - parent.clientTop;
      } else {
        left += win?.scrollX ?? 0;
        top += win?.scrollY ?? 0;
      }
      bubble.style.left = `${left}px`;
      bubble.style.top = `${top}px`;
      timer = win?.setTimeout(hide, REJECTION_CLOSE_MS) ?? null;
    },
  };
}

// @MX:WARN: [AUTO] 이벤트 리스너를 캔버스·컨테이너에 건다. 돌려준 해제 함수를 release에서 반드시 불러야 한다
// @MX:REASON: 해제하지 않으면 떼어 낸 에디터가 입력을 계속 받아 해제한 저장소·렌더링 데이터를 건드린다(REQ-ENG-025 해제 뒤 알림 없음과 같은 원칙)
/** 이벤트를 연결하고 해제 함수를 돌려준다. onInput은 키·포인터 누르기·휠마다 처리 전에 부른다(거부 이유 문구 닫기) */
export function attachDomInput(
  canvas: HTMLCanvasElement,
  container: HTMLElement,
  controller: InteractionController,
  onInput: () => void = () => {},
): () => void {
  const local = (e: { clientX: number; clientY: number }): { x: number; y: number } => {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const input = (e: PointerEventLike): PointerInput => ({
    id: e.pointerId,
    type: pointerType(e.pointerType),
    ...local(e),
    button: e.button,
    shift: e.shiftKey,
    ctrl: e.ctrlKey === true,
    meta: e.metaKey === true,
    ...(typeof e.buttons === 'number' ? { buttons: e.buttons } : {}),
  });
  /**
   * 점 아래 맨 위 요소가 캔버스가 아닌가(내장 UI 막대·카드·메뉴 위). 캔버스가 캡처를 쥐고 있으면 그 위의 누름도 캔버스로 오므로 이것으로 가린다.
   * elementFromPoint가 없거나(시험 환경) 아무것도 없으면 캔버스로 본다
   */
  const overUi = (e: PointerEventLike): boolean => {
    const root = (typeof canvas.getRootNode === 'function' ? canvas.getRootNode() : {}) as Partial<
      Pick<Document, 'elementFromPoint'>
    >;
    const top =
      typeof root.elementFromPoint === 'function'
        ? root.elementFromPoint(e.clientX, e.clientY)
        : null;
    return top !== null && top !== canvas;
  };
  const release = (id: number): void => {
    try {
      if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    } catch {
      // 이미 풀린 포인터
    }
  };

  const onPointerDown = (e: PointerEventLike): void => {
    // 놓음을 잃어 캡처가 남은 채 UI 위를 누르면 캔버스 누름이 아니다: 캡처를 풀고 진행 중 동작을 마지막 점에서 놓는다
    if (e.pointerType !== 'touch' && canvas.hasPointerCapture(e.pointerId) && overUi(e)) {
      release(e.pointerId);
      controller.pointerLost();
      return;
    }
    onInput();
    // 가운데 버튼의 자동 스크롤을 막는다
    if (e.button === 1) e.preventDefault();
    container.focus({ preventScroll: true });
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // 합성 이벤트처럼 활성 포인터가 아니면 캡처하지 않는다(입력 처리는 그대로)
    }
    controller.pointerDown(input(e));
  };
  const onPointerMove = (e: PointerEventLike): void => controller.pointerMove(input(e));
  // 놓음을 먼저 처리하고 캡처를 푼다(캡처 잃음 알림이 놓음보다 먼저 와 누름을 취소하지 않게)
  const onPointerUp = (e: PointerEventLike): void => {
    controller.pointerUp(input(e));
    release(e.pointerId);
  };
  const onPointerCancel = (e: PointerEventLike): void => controller.pointerCancel(input(e));
  // 캡처를 잃었는데(요소가 바뀜·웹뷰 초점 이동) 누름이 진행 중이면 마지막 점에서 놓는다(터치는 취소). 보통의 놓음 뒤에는 진행 중인 것이 없어 아무 일도 없다
  const onLostCapture = (e: PointerEventLike): void => {
    if (e.pointerType === 'touch') controller.pointerCancel(input(e));
    else controller.pointerLost();
  };
  // 창이 초점을 잃으면(다른 창·웹뷰 밖으로) 놓음이 오지 않을 수 있다: 진행 중 누름을 마지막 점에서 놓는다
  // 한 박자 미룬다: 창의 듣개는 등록한 차례로 불려서, 나중에 붙는 화면 부품(영역 탭에 놓기)이 끌기를 먼저 그만두게 할 틈이 없다
  const onWindowBlur = (): void => void setTimeout(controller.pointerLost);
  const onPointerLeave = (): void => controller.pointerLeave();
  const onWheel = (e: WheelEventLike): void => {
    onInput();
    e.preventDefault();
    controller.wheel({
      ...local(e),
      deltaY: e.deltaY,
      deltaX: e.deltaX ?? 0,
      deltaMode: e.deltaMode,
      ctrlKey: e.ctrlKey,
      metaKey: e.metaKey === true,
      shiftKey: e.shiftKey === true,
    });
  };
  const onKeyDown = (e: KeyEventLike): void => {
    if (isEditable(e.target)) return;
    onInput();
    const handled = controller.keyDown({
      key: e.key,
      shift: e.shiftKey === true,
      ctrl: e.ctrlKey === true,
      meta: e.metaKey === true,
      alt: e.altKey === true,
      repeat: e.repeat === true,
      ...(typeof e.code === 'string' ? { code: e.code } : {}),
      ...(e.isComposing === true ? { composing: true } : {}),
    });
    if (handled) e.preventDefault();
  };
  // 메뉴(SPEC-REL-001 REQ-REL-016): 브라우저 기본 메뉴를 막는다. 캔버스에서 온 것(오른쪽 클릭·macOS Ctrl+클릭)만 엔진 메뉴 요청으로 넘기고,
  // 키보드가 컨테이너에 낸 contextmenu(Shift+F10·ContextMenu 키)는 keydown에서 이미 요청했으므로 막기만 한다
  const onContextMenu = (e: MouseEventLike): void => {
    if (isEditable(e.target)) return;
    e.preventDefault();
    if (e.target === canvas) controller.contextMenu(local(e));
  };
  // 통로 손잡이 두 번 누름(SPEC-REL-001 REQ-REL-020): 경로 고정값 지우기. 컬럼 칸 두 번 누름은 편집 요청·켜고 끄기(SPEC-UI-003 REQ-TED-004·005)
  const onDoubleClick = (e: MouseEventLike): void => controller.doubleClick(local(e));
  const onKeyUp = (e: KeyEventLike): void => {
    if (!isEditable(e.target)) controller.keyUp(e.key);
  };
  const onFocus = (): void => controller.focusIn();
  // 초점을 잃으면 스페이스를 뗀 것으로 보고(keyup을 받지 못한다) 방향키 이동을 확정한다
  const onBlur = (): void => controller.focusOut();
  const onCopy = (e: ClipboardEventLike): void => {
    if (isEditable(e.target) || !e.clipboardData) return;
    const payload = controller.copy();
    if (!payload) return;
    e.clipboardData.setData('text/plain', payload.text);
    e.clipboardData.setData(CLIPBOARD_JSON_MIME, payload.json);
    e.preventDefault();
  };
  const onPaste = (e: ClipboardEventLike): void => {
    if (isEditable(e.target) || !e.clipboardData) return;
    const json = e.clipboardData.getData(CLIPBOARD_JSON_MIME);
    const text = e.clipboardData.getData('text/plain');
    e.preventDefault();
    controller.paste({ json: json === '' ? undefined : json, text });
  };

  const canvasListeners: [string, EventListener, AddEventListenerOptions?][] = [
    ['pointerdown', asListener(onPointerDown)],
    ['pointermove', asListener(onPointerMove)],
    ['pointerup', asListener(onPointerUp)],
    ['pointercancel', asListener(onPointerCancel)],
    ['lostpointercapture', asListener(onLostCapture)],
    ['pointerleave', asListener(onPointerLeave)],
    ['dblclick', asListener(onDoubleClick)],
    ['wheel', asListener(onWheel), { passive: false }],
  ];
  const containerListeners: [string, EventListener][] = [
    ['keydown', asListener(onKeyDown)],
    ['keyup', asListener(onKeyUp)],
    ['focus', asListener(onFocus)],
    ['blur', asListener(onBlur)],
    ['copy', asListener(onCopy)],
    ['paste', asListener(onPaste)],
    ['contextmenu', asListener(onContextMenu)],
  ];
  for (const [type, fn, opts] of canvasListeners) canvas.addEventListener(type, fn, opts);
  for (const [type, fn] of containerListeners) container.addEventListener(type, fn);
  // 시험용 가짜 컨테이너에는 문서가 없거나, 창(defaultView)이 이벤트를 받지 않는 흉내일 수 있다
  const view = (container.ownerDocument as Document | null | undefined)?.defaultView ?? null;
  const win = typeof view?.addEventListener === 'function' ? view : null;
  win?.addEventListener('blur', onWindowBlur);
  return () => {
    for (const [type, fn, opts] of canvasListeners) canvas.removeEventListener(type, fn, opts);
    for (const [type, fn] of containerListeners) container.removeEventListener(type, fn);
    win?.removeEventListener('blur', onWindowBlur);
  };
}
