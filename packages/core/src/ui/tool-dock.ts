// 그리기 도구 막대의 자리 (붙박이 배치, 2027-01-01 사용자 결정): 네 변 × 붙이기·띄우기 여덟 가지. 기본은 왼쪽에 붙이기다.
// 자리는 에디터 루트의 data-erd-tools(변)·data-erd-tools-float 두 표시이고 모양은 style.ts가 맡는다. 바꾸는 곳은 막대 앞쪽의 손잡이 끌기와
// 보기 메뉴의 "도구 막대 위치"(키보드 길)다. 저장은 호스트 몫이다(옵션 toolPlacement·onToolPlacement).
import type { UiBus } from './bus.js';
import { el } from './dom.js';
import type { UiToolPlacement } from './types.js';

export type ToolSide = 'left' | 'right' | 'top' | 'bottom';
/** 보기 메뉴에 보이는 차례 */
export const TOOL_SIDES: readonly ToolSide[] = ['left', 'right', 'top', 'bottom'];
/** 변에서 이만큼(px) 안에 놓으면 붙이고, 더 안쪽이면 띄운다 */
const SNAP = 72;
/** 세로 막대가 들어가는 가장 낮은 루트 높이(px). 이보다 낮으면 고른 자리는 기억한 채 아래에 띄운다 */
const MIN_HEIGHT = 480;

/** 지금 막대가 있는 변. 떠 있는 배치·좁은 배치는 예전처럼 아래 가운데다 */
export const toolSide = (root: HTMLElement | null | undefined): ToolSide =>
  (root?.hasAttribute('data-erd-docked') && (root.dataset.erdTools as ToolSide)) || 'bottom';

/** 막대의 자리를 정하고 손잡이를 단다. 돌려준 함수를 부르면 되돌린다 */
export function attachToolDock(
  bar: HTMLElement,
  root: HTMLElement,
  bus: UiBus,
  initial: UiToolPlacement | undefined,
  chosen: ((placement: UiToolPlacement) => void) | undefined,
): () => void {
  const doc = bar.ownerDocument;
  let now: UiToolPlacement = initial ?? 'left';
  const apply = (): void => {
    const low = root.clientHeight > 0 && root.clientHeight < MIN_HEIGHT && /left|right/.test(now);
    const [side = 'left', float] = (low ? 'bottom-float' : now).split('-');
    if (root.dataset.erdTools === side && root.hasAttribute('data-erd-tools-float') === !!float)
      return;
    root.dataset.erdTools = side;
    root.toggleAttribute('data-erd-tools-float', !!float);
    for (const listener of [...bus.toolListeners]) listener();
  };
  const set = (placement: UiToolPlacement): void => {
    now = placement;
    apply();
  };
  const grip = el(doc, 'span', {
    title: bus.labels.toolPlace,
    'aria-hidden': 'true',
    'data-erd-tools-grip': true,
  });
  /** 끄는 동안의 시작 자리. 끄는 중이 아니면 null */
  let from: UiToolPlacement | null = null;
  const end = (keep: boolean): void => {
    if (from === null) return;
    if (!keep) set(from);
    else if (from !== now) chosen?.(now);
    from = null;
  };
  grip.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    from = now;
    grip.setPointerCapture?.(event.pointerId);
  });
  // 끄는 동안 놓일 자리를 그대로 보인다: 포인터에서 가장 가까운 변
  grip.addEventListener('pointermove', (event) => {
    const host = bus.canvasHost;
    if (from === null || !host) return;
    const c = host.getBoundingClientRect();
    const bottom = root.querySelector('[data-erd-area-strip]')?.getBoundingClientRect().top;
    const wing = root.querySelector('[data-erd-wing]:not([hidden])')?.getBoundingClientRect().left;
    const top = root.querySelector('[data-erd-part="toolbar"]')?.getBoundingClientRect().bottom;
    const gaps: Record<ToolSide, number> = {
      left: event.clientX - c.left,
      right: (wing ?? c.right) - event.clientX,
      top: event.clientY - (top ?? c.top),
      bottom: (bottom ?? c.bottom) - event.clientY,
    };
    const side = TOOL_SIDES.reduce((a, b) => (gaps[b] < gaps[a] ? b : a));
    set(gaps[side] < SNAP ? side : `${side}-float`);
  });
  grip.addEventListener('pointerup', () => end(true));
  grip.addEventListener('lostpointercapture', () => end(true));
  const onKey = (event: KeyboardEvent): void => {
    if (from === null || event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    end(false);
  };
  doc.addEventListener('keydown', onKey, true);
  bar.prepend(grip);
  bus.tools = {
    get: () => now,
    set(placement) {
      set(placement);
      chosen?.(placement);
    },
  };
  apply();
  const Observer = doc.defaultView?.ResizeObserver;
  const observer = Observer ? new Observer(apply) : null;
  observer?.observe(root);
  return () => {
    observer?.disconnect();
    doc.removeEventListener('keydown', onKey, true);
    bus.tools = null;
    delete root.dataset.erdTools;
    root.removeAttribute('data-erd-tools-float');
  };
}
