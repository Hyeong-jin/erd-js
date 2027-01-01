// 보기 카드 손잡이 막대·옮기기·붙기·접기 (SPEC-VIEW-001 design.md §3.4·§3.6·§3.7, REQ-VIEW-009·010·012·013).
// 카드는 부품이 아니다(data-erd-part 없음). 시작은 늘 오른쪽 아래·펼침이고(CSS 변수 자리) 저장하지 않는다(마운트 동안만 기억, U7).
// 옮긴 뒤에는 카드에 CSSOM으로 left·top을 쓰고 right·bottom을 비운다. 좌표는 모두 에디터 루트 안쪽(패딩 상자) 기준 CSS px다.
import type { UiBus } from './bus.js';
import { el, modified } from './dom.js';
import { toolSide } from './tool-dock.js';

export type DockSide = 'top' | 'bottom' | 'left' | 'right';
/** 붙은 변과 그 변을 따르는 거리(그 변의 시작 쪽에서, 자르기 뒤 값) */
export interface Dock {
  readonly side: DockSide;
  readonly dist: number;
}
interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}
interface Size {
  readonly width: number;
  readonly height: number;
}

/** 붙기 띄움(design.md §3.6) */
const GAP = 8;
/** 키보드 옮기기 한 번(Shift면 64) */
const KEY_STEP = 16;
const KEY_STEP_SHIFT = 64;
/**
 * 붙기 거리 비교의 허용 오차. 소수 DPR(예: VS Code 웹뷰 2.4)에서는 배치 단위(LayoutUnit, 1/64 px) 반올림과
 * getBoundingClientRect의 float32 반올림 때문에 같은 8 띄움이 0.016 px까지 달라진다(실측 0.00003·0.0065).
 * 1/64 px보다 넉넉히 크고 눈에 보이는 차이(0.5 px)보다 훨씬 작은 이 안쪽 차이는 같은 거리로 보고
 * §3.6 순서(아래 → 오른쪽 → 위 → 왼쪽)를 따른다
 */
const TIE_EPSILON = 0.05;

/** 변을 따르는 축의 자리: [8, 길이 − 8 − 크기]로 자른다. 작은 캔버스(길이 < 크기 + 16)면 가로는 시작에서 8, 세로는 끝에서 8 */
function along(value: number, length: number, size: number, vertical: boolean): number {
  if (length < size + 2 * GAP) return vertical ? length - GAP - size : GAP;
  return Math.min(Math.max(value, GAP), length - GAP - size);
}

// @MX:NOTE: [AUTO] 붙기 규칙(design.md §3.6 1~3): 네 변까지 거리 중 가장 작은 변(음수 그대로 비교), 같으면 아래 → 오른쪽 → 위 → 왼쪽.
// 그 변에서 8 띄우고 변을 따르는 축은 놓은 자리를 지키되 자른다. 놓는 자리는 포인터가 아니라 카드 사각형의 왼쪽 위다
/** 놓는 카드 사각형 g를 캔버스 사각형 r에 붙인 변과 거리 */
export function snapCard(g: Box, r: Box): Dock {
  const distances: readonly [DockSide, number][] = [
    ['bottom', r.top + r.height - (g.top + g.height)],
    ['right', r.left + r.width - (g.left + g.width)],
    ['top', g.top - r.top],
    ['left', g.left - r.left],
  ];
  let [side, best] = distances[0] as [DockSide, number];
  for (const [s, d] of distances) {
    if (d < best - TIE_EPSILON) [side, best] = [s, d];
  }
  const vertical = side === 'left' || side === 'right';
  const dist = vertical
    ? along(g.top - r.top, r.height, g.height, true)
    : along(g.left - r.left, r.width, g.width, false);
  return { side, dist };
}

/** 기억한 변·거리로 크기 size인 카드를 캔버스 사각형 r 안에 놓는 왼쪽 위(창 크기 자르기는 기억을 바꾸지 않는다) */
export function placeCard(dock: Dock, size: Size, r: Box): { left: number; top: number } {
  const smallX = r.width < size.width + 2 * GAP;
  const smallY = r.height < size.height + 2 * GAP;
  const edgeX = smallX || dock.side !== 'right' ? GAP : r.width - GAP - size.width;
  const edgeY = smallY || dock.side !== 'top' ? r.height - GAP - size.height : GAP;
  if (dock.side === 'left' || dock.side === 'right')
    return { left: r.left + edgeX, top: r.top + along(dock.dist, r.height, size.height, true) };
  return { left: r.left + along(dock.dist, r.width, size.width, false), top: r.top + edgeY };
}

// @MX:NOTE: [AUTO] 툴바 줄 피하기(2026-12-08 사용자 결정 "툴바는 위치가 겹치지 않게"): 카드 상자가 루트 안 툴바 줄 상자와 가로로 겹치고
// 위 끝이 툴바 아래 끝 + 8보다 위면 그 자리로 내린다. 툴바가 숨으면(빈 상자) bar가 null이라 그대로다. 좁은 배치는 툴바가 오른쪽 8까지라
// 위쪽 어디서든 내린다. 기억한 변·거리는 바꾸지 않고 놓을 자리만 바꾼다. 내린 카드 아래 끝은 limit(캔버스 아래 끝 − 8)을 넘지 않고
// 처음 자리보다 올라가지도 않는다: 작은 캔버스에서 줄(접기·확대)이 보이게 잘라 둔 자리(AC-VIEW-012 (3))를 툴바 피하기가 밀어내지 않게
/** 왼쪽 위 at에 놓을 크기 size인 카드를 툴바 줄 상자 bar(루트 안쪽 좌표) 아래로 비킨 자리 */
export function clearToolbar(
  at: { left: number; top: number },
  size: Size,
  bar: Box | null,
  limit = Infinity,
): { left: number; top: number } {
  if (!bar || at.left >= bar.left + bar.width || at.left + size.width <= bar.left) return at;
  const below = Math.min(bar.top + bar.height + GAP, limit - size.height);
  return { left: at.left, top: Math.max(at.top, below) };
}

// @MX:NOTE: [AUTO] 아래 편집 도구 막대 비키기(SPEC-CANVAS-001 DC16, design.md §13.2): clearToolbar와 같은 꼴. 카드 상자가 막대 상자와 가로로 겹치면
// 카드 아래 끝을 막대 위 끝 − 8로 올린다. 막대가 숨으면(빈 상자) bar가 null이라 그대로다. 기억한 변·거리는 바꾸지 않는다
/** 왼쪽 위 at에 놓을 크기 size인 카드를 막대 상자 bar(루트 안쪽 좌표) 위로 비킨 자리 */
export function clearEditTools(
  at: { left: number; top: number },
  size: Size,
  bar: Box | null,
): { left: number; top: number } {
  if (!bar || at.left >= bar.left + bar.width || at.left + size.width <= bar.left) return at;
  return { left: at.left, top: Math.min(at.top, bar.top - GAP - size.height) };
}

// @MX:NOTE: [AUTO] 카드를 막대 위로(SPEC-CANVAS-001 K36): 작은 캔버스에서 clearToolbar가 줄(접기·확대)을 보이게 둔 자리로 되돌리면
// 카드와 막대가 겹친다. 그때만 카드를 막대 위로 그린다. 겹치지 않으면 DC14 층 차례 그대로다
/** 두 상자가 넓이를 갖고 겹치는가(bar가 null이면 false) */
export function boxesOverlap(a: Box, b: Box | null): boolean {
  return (
    b !== null &&
    a.left < b.left + b.width &&
    b.left < a.left + a.width &&
    a.top < b.top + b.height &&
    b.top < a.top + a.height
  );
}

const OPPOSITE: Readonly<Record<DockSide, DockSide>> = {
  top: 'bottom',
  bottom: 'top',
  left: 'right',
  right: 'left',
};
/** 화살표 키 → 옮기는 방향과 그 방향으로 멀어지는 변 */
const ARROWS: Readonly<Record<string, { dx: number; dy: number; away: DockSide }>> = {
  ArrowLeft: { dx: -1, dy: 0, away: 'right' },
  ArrowRight: { dx: 1, dy: 0, away: 'left' },
  ArrowUp: { dx: 0, dy: -1, away: 'bottom' },
  ArrowDown: { dx: 0, dy: 1, away: 'top' },
};

/** 손잡이 막대(design.md §3.6): 카드의 첫 자식. 아이콘 없이 CSS 무늬 */
export function createGrip(doc: Document, label: string): HTMLButtonElement {
  return el(doc, 'button', {
    type: 'button',
    'aria-label': label,
    title: label,
    'data-erd-view-grip': true,
    'aria-keyshortcuts':
      'ArrowLeft ArrowRight ArrowUp ArrowDown Shift+ArrowLeft Shift+ArrowRight Shift+ArrowUp Shift+ArrowDown',
  });
}

/** 끄는 중인 포인터와 시작 때의 인라인 자리(취소하면 그대로 되돌림) */
interface Drag {
  readonly id: number;
  readonly dx: number;
  readonly dy: number;
  readonly start: readonly [string, string, string, string];
}
const SIDES = ['left', 'top', 'right', 'bottom'] as const;

// @MX:WARN: [AUTO] 끌기의 끝과 취소는 한 곳(finish·cancel)에서 한 번만 — pointerup·pointercancel·lostpointercapture·Escape·fullscreenchange가 겹쳐 온다
// @MX:REASON: drag를 비우는 순서를 바꾸면 같은 끌기의 늦은 사건이 카드를 다시 옮기거나 기억한 변을 바꾼다(design.md §3.6 끝과 취소, view-dock.test.ts "취소")
/**
 * 카드에 옮기기·붙기·키보드·접기를 단다. canvasHost 사각형이 붙기의 캔버스 사각형이다. 돌려준 함수를 부르면 듣기를 모두 풀고
 * 카드 자리를 더 쓰지 않는다
 */
export function attachViewDock(
  card: HTMLElement,
  grip: HTMLElement,
  root: HTMLElement,
  canvasHost: HTMLElement,
  bus: UiBus,
): () => void {
  const doc = card.ownerDocument;
  const win = doc.defaultView;
  let dock: Dock | null = null;
  let folded = false;
  let drag: Drag | null = null;
  /** 두 부품이 다 보일 때 잰 카드 크기(한 부품이 숨은 동안의 자리 계산에 쓴다, design.md §3.8) */
  let lastSize: Size | null = null;

  const origin = (): { x: number; y: number } => {
    const r = root.getBoundingClientRect();
    return { x: r.left + root.clientLeft, y: r.top + root.clientTop };
  };
  const local = (el: Element): Box => {
    const o = origin();
    const r = el.getBoundingClientRect();
    return { left: r.left - o.x, top: r.top - o.y, width: r.width, height: r.height };
  };
  // @MX:ANCHOR: [AUTO] 카드 붙기의 캔버스 사각형 R(SPEC-AREA-001 design.md §4.2): 캔버스 호스트 사각형에서 아래 탭 띠 높이를 뺀다
  // @MX:REASON: 다시 놓기(apply)·붙기(snap)·키보드 첫 붙기·접기 뒤 옆 변 거리 네 곳이 모두 이것을 쓴다. 한 곳이라도 호스트 사각형을 직접 쓰면
  // 끌어 놓거나 키보드로 옮긴 카드가 띠와 겹친다(AC-AREA-014 (7)). 띠 높이는 mount.ts가 루트에 켜는 --erd-area-strip-h(띠가 없거나 숨으면 0)
  const canvasRect = (): Box => {
    const r = local(canvasHost);
    const strip = parseFloat(
      win?.getComputedStyle(root).getPropertyValue('--erd-area-strip-h') ?? '',
    );
    // 붙박이 배치에서 열린 속성 패널은 캔버스 오른쪽을 덮으므로 그만큼 뺀다
    const side = root.hasAttribute('data-erd-docked') && panelSlot ? local(panelSlot).width : 0;
    // 옆에 있는 도구 막대도 뺀다(아래는 clearEditTools, 위는 툴바 줄이 맡는다)
    const tools = editSlot ? local(editSlot) : null;
    const at = tools?.width ? toolSide(root) : 'bottom';
    const left = tools && at === 'left' ? tools.left + tools.width - r.left : 0;
    const right = tools && at === 'right' ? r.left + r.width - tools.left : side;
    return {
      ...r,
      left: r.left + left,
      width: Math.max(0, r.width - left - right),
      height: Math.max(0, r.height - (strip > 0 ? strip : 0)),
    };
  };
  const panelSlot = root.querySelector<HTMLElement>(':scope > [data-erd-slot="inspector"]');
  const editSlot = root.querySelector<HTMLElement>(':scope > [data-erd-slot="editTools"]');
  const size = (): Size => {
    if (!lastSize || grip.checkVisibility?.() !== false) {
      const b = local(card);
      lastSize = { width: b.width, height: b.height };
    }
    return lastSize;
  };
  /** 카드 자리·크기가 바뀌었음을 알린다. 미니맵은 위치만 바뀐 틀을 ResizeObserver로 알 수 없어 이것으로 지도 칸 자리를 다시 잰다 */
  const moved = (): void => {
    markOverBar();
    for (const listener of [...bus.viewListeners]) listener();
  };
  /** 루트 안 툴바 줄 자리 상자. 바깥 툴바·툴바 끔이면 없고, 숨으면(display:none) 빈 상자라 null */
  const toolbarSlot = root.querySelector<HTMLElement>(':scope > [data-erd-slot="toolbar"]');
  const toolbarBox = (): Box | null => {
    const b = toolbarSlot ? local(toolbarSlot) : null;
    if (!b || b.width <= 0 || b.height <= 0) return null;
    const tools = editSlot && toolSide(root) === 'top' ? local(editSlot) : null;
    return tools?.height ? { ...b, height: tools.top + tools.height - b.top } : b;
  };
  /** 루트 안 아래 편집 도구 막대 자리 상자(SPEC-CANVAS-001 DC16). 없거나 숨거나 다른 변에 있으면 null */
  const editBox = (): Box | null => {
    const b = editSlot && toolSide(root) === 'bottom' ? local(editSlot) : null;
    return b && b.width > 0 && b.height > 0 ? b : null;
  };
  /** 비킨 뒤에도 카드가 막대와 겹치면(아주 작은 캔버스) 루트에 표시를 달아 카드를 막대 위로 그린다(K36, style.ts) */
  const markOverBar = (): void => {
    root.toggleAttribute('data-erd-card-over-bar', boxesOverlap(local(card), editBox()));
  };
  /** 옮긴 적 없는 카드(CSS 변수 자리)가 막대와 겹치면 translate로만 올린다(인라인 left·top을 쓰지 않아 CSS 자리를 계속 따른다) */
  const liftDefault = (): void => {
    card.style.translate = '';
    const box = local(card);
    const at = clearEditTools({ left: box.left, top: box.top }, size(), editBox());
    card.style.translate = at.top < box.top ? `0 ${at.top - box.top}px` : '';
    // 속성 패널이 열려 CSS 자리가 바뀐 카드도 미니맵이 지도 칸 자리를 다시 재게 알린다
    moved();
  };
  /** 끌기·놓기·키보드·다시 놓기가 모두 지나는 곳: 툴바 줄과 겹치지 않게 내려 쓴다 */
  const write = (x: number, y: number): void => {
    card.style.translate = '';
    const R = canvasRect();
    const { left, top } = clearToolbar(
      { left: x, top: y },
      size(),
      toolbarBox(),
      R.top + R.height - GAP,
    );
    card.style.left = `${left}px`;
    card.style.top = `${top}px`;
    card.style.right = '';
    card.style.bottom = '';
    moved();
  };
  /** 기억한 변·거리로 다시 놓는다(창 크기 바뀜, 펼치기). 옮긴 적이 없으면 CSS 변수 자리 그대로 */
  const apply = (): void => {
    if (!dock) {
      liftDefault();
      return;
    }
    const s = size();
    const p = clearEditTools(placeCard(dock, s, canvasRect()), s, editBox());
    write(p.left, p.top);
  };
  /** 지금 카드 사각형을 붙여 기억하고 놓는다 */
  const snap = (box: Box): void => {
    dock = snapCard(box, canvasRect());
    apply();
  };

  const release = (id: number): void => {
    try {
      if (grip.hasPointerCapture?.(id)) grip.releasePointerCapture(id);
    } catch {
      // 합성 사건은 캡처가 없다
    }
  };
  const end = (): Drag | null => {
    const d = drag;
    drag = null;
    if (d) {
      grip.removeAttribute('data-erd-dragging');
      release(d.id);
    }
    return d;
  };
  const cancel = (): boolean => {
    const d = end();
    if (!d) return false;
    SIDES.forEach((side, i) => {
      card.style[side] = d.start[i] as string;
    });
    moved();
    return true;
  };

  /** 놓기: 지금 자리에 붙여 기억한다. 끄는 중이 아니면 false */
  const finish = (): boolean => {
    if (!end()) return false;
    snap(local(card));
    return true;
  };

  const onDown = (event: PointerEvent): void => {
    if (event.button !== 0) return;
    // 앞 끌기의 놓음을 받지 못했다(웹뷰): 앞 끌기를 지금 자리에서 놓고 새 끌기를 시작한다
    finish();
    event.preventDefault();
    const o = origin();
    const b = local(card);
    size();
    drag = {
      id: event.pointerId,
      dx: event.clientX - o.x - b.left,
      dy: event.clientY - o.y - b.top,
      start: [card.style.left, card.style.top, card.style.right, card.style.bottom],
    };
    grip.setAttribute('data-erd-dragging', '');
    // 누름의 기본 동작(초점)을 막았으므로 직접 준다: 끄는 중 Escape가 손잡이 막대의 keydown으로 온다
    grip.focus({ preventScroll: true });
    try {
      grip.setPointerCapture(event.pointerId);
    } catch {
      // 합성 사건은 캡처하지 않는다
    }
  };
  const onMove = (event: PointerEvent): void => {
    if (drag?.id !== event.pointerId) return;
    const o = origin();
    write(event.clientX - o.x - drag.dx, event.clientY - o.y - drag.dy);
  };
  const onUp = (event: PointerEvent): void => {
    if (drag?.id !== event.pointerId) return;
    finish();
  };
  // 웹뷰(VS Code)는 마우스 놓음 대신 pointercancel·lostpointercapture만 보내기도 한다: 마우스·펜은 놓음과 같다.
  // 되돌리기는 터치 pointercancel(스크롤 몸짓)과 Escape·fullscreenchange만
  const onCancel = (event: PointerEvent): void => {
    if (drag?.id !== event.pointerId) return;
    if (event.pointerType === 'touch') cancel();
    else finish();
  };
  const onLostCapture = (event: PointerEvent): void => {
    if (drag?.id === event.pointerId) finish();
  };
  const onFullscreen = (): void => {
    cancel();
  };
  const onKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      if (cancel()) event.preventDefault();
      return;
    }
    const arrow = ARROWS[event.key];
    if (!arrow || drag || modified(event)) return;
    event.preventDefault();
    const box = local(card);
    const R = canvasRect();
    const now = dock ?? snapCard(box, R);
    // 붙은 변에서 수직으로 멀어지는 키는 16 옮겨도 같은 변으로 돌아오므로 반대쪽 변으로(design.md §3.7)
    if (now.side === arrow.away) {
      dock = { side: OPPOSITE[now.side], dist: now.dist };
      apply();
      return;
    }
    const step = event.shiftKey ? KEY_STEP_SHIFT : KEY_STEP;
    snap({ ...box, left: box.left + arrow.dx * step, top: box.top + arrow.dy * step });
  };

  // 접기(design.md §3.4): 아래·위 변은 placeCard가 아래 끝(또는 위 8)을 지키고, 옆 변은 기억한 거리를 함께 옮겨 줄이 제자리에 있다
  const toggle = (): void => {
    const before = local(card);
    folded = !folded;
    card.toggleAttribute('data-erd-folded', folded);
    lastSize = null;
    const after = size();
    if (dock && (dock.side === 'left' || dock.side === 'right')) {
      const top = folded ? before.top : before.top + before.height;
      // 접을 때는 "접은 뒤 보이는 위 끝", 펼 때는 줄 아래 끝이 제자리인 위 끝(자르기 전 값)
      const visible = folded ? top + before.height - after.height : top - after.height;
      dock = { side: dock.side, dist: visible - canvasRect().top };
    }
    apply();
    moved();
  };
  bus.viewFold = { folded: () => folded, toggle };

  grip.addEventListener('pointerdown', onDown);
  grip.addEventListener('pointermove', onMove);
  grip.addEventListener('pointerup', onUp);
  grip.addEventListener('pointercancel', onCancel);
  grip.addEventListener('lostpointercapture', onLostCapture);
  grip.addEventListener('keydown', onKey);
  doc.addEventListener('fullscreenchange', onFullscreen);
  const Observer = (win as (Window & typeof globalThis) | null)?.ResizeObserver;
  const observer = Observer ? new Observer(() => apply()) : null;
  observer?.observe(root);
  observer?.observe(canvasHost);
  // 툴바 줄이 줄바꿈으로 높아지거나 숨으면(빈 상자) 다시 놓는다
  if (toolbarSlot) observer?.observe(toolbarSlot);
  // 막대가 숨거나 보이면(빈 상자) 다시 놓는다. 처음 자리도 한 번 맞춘다
  if (editSlot) observer?.observe(editSlot);
  if (panelSlot) observer?.observe(panelSlot);
  bus.toolListeners.add(apply);
  apply();
  return () => {
    bus.toolListeners.delete(apply);
    end();
    observer?.disconnect();
    root.removeAttribute('data-erd-card-over-bar');
    grip.removeEventListener('pointerdown', onDown);
    grip.removeEventListener('pointermove', onMove);
    grip.removeEventListener('pointerup', onUp);
    grip.removeEventListener('pointercancel', onCancel);
    grip.removeEventListener('lostpointercapture', onLostCapture);
    grip.removeEventListener('keydown', onKey);
    doc.removeEventListener('fullscreenchange', onFullscreen);
    if (bus.viewFold?.toggle === toggle) bus.viewFold = null;
  };
}
