// 도구 막대 단추 툴팁(2026-12-22 사용자 요청 "툴팁이 잘 보이지 않는다"): 브라우저 title 툴팁은 늦게 뜨고 단추·막대에 가려져,
// 단추의 title 글을 대비가 큰 작은 상자로 막대 바깥(위 툴바는 아래, 아래 막대는 위)에 보인다. 글자가 이미 보이는 단추와 펼친 단추는 띄우지 않는다.
import type { ErdEditor } from '../editor/types.js';
import { applyTheme } from './bus.js';
import { el } from './dom.js';

/** 첫 툴팁까지의 지연. 방금 닫은 뒤 옆 단추로 옮기면 바로 띄운다 */
const DELAY_MS = 250;
const GAP = 8;

// @MX:NOTE: [AUTO] 포인터가 올라간 동안만 title을 떼어 브라우저 툴팁이 겹쳐 뜨지 않게 하고, 떠날 때 되돌린다(그동안 코드가 새 title을 적었으면 그 값을 둔다)
/** slot 안 막대 bar의 단추에 툴팁을 단다. 돌려준 함수가 뗀다 */
export function attachButtonTips(
  slot: HTMLElement,
  bar: HTMLElement,
  editor: ErdEditor,
  where: () => 'above' | 'below' | 'left' | 'right',
): () => void {
  const doc = slot.ownerDocument;
  const win = doc.defaultView ?? globalThis;
  const tip = el(doc, 'div', { 'data-erd-tip': true, 'aria-hidden': 'true' });
  tip.hidden = true;
  slot.appendChild(tip);
  let held: { button: HTMLButtonElement; title: string; pointer: boolean } | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let closedAt = -Infinity;

  /** 툴팁만 닫는다(누름·키). 뗀 title은 포인터가 떠날 때 되돌린다 */
  const conceal = (): void => {
    if (timer !== null) win.clearTimeout(timer);
    timer = null;
    if (!tip.hidden) closedAt = Date.now();
    tip.hidden = true;
  };
  const drop = (): void => {
    conceal();
    if (held?.pointer && !held.button.title) held.button.title = held.title;
    held = null;
  };
  /** 이름 글자가 화면에 보이는 단추(메뉴·패널 안, 패널 단추)인가 */
  const spelled = (b: HTMLButtonElement): boolean =>
    [...b.querySelectorAll<HTMLElement>('[data-erd-label],[data-erd-text]')].some(
      (e) => e.offsetWidth > 0,
    );
  const place = (b: HTMLElement): void => {
    const s = slot.getBoundingClientRect();
    const r = b.getBoundingClientRect();
    const area = (slot.parentElement ?? slot).getBoundingClientRect();
    const w = tip.offsetWidth;
    const side = where();
    const beside = side === 'left' || side === 'right';
    const center =
      side === 'left'
        ? r.left - w - GAP
        : side === 'right'
          ? r.right + GAP
          : r.left + r.width / 2 - w / 2;
    const left = Math.max(area.left + 4, Math.min(center, area.right - w - 4));
    const top = beside
      ? r.top + (r.height - tip.offsetHeight) / 2
      : side === 'above'
        ? r.top - tip.offsetHeight - GAP
        : r.bottom + GAP;
    tip.style.left = `${left - s.left}px`;
    tip.style.top = `${top - s.top}px`;
  };
  const hold = (b: HTMLButtonElement, pointer: boolean): void => {
    if (held?.button === b) return;
    drop();
    const title = b.title;
    if (!title || spelled(b) || b.getAttribute('aria-expanded') === 'true') return;
    held = { button: b, title, pointer };
    if (pointer) b.removeAttribute('title');
    timer = win.setTimeout(
      () => {
        timer = null;
        if (!b.isConnected) return;
        tip.textContent = b.title || title;
        applyTheme(tip, editor);
        tip.hidden = false;
        place(b);
      },
      Date.now() - closedAt < 300 ? 0 : DELAY_MS,
    );
  };
  const buttonOf = (target: EventTarget | null): HTMLButtonElement | null =>
    (target as Element | null)?.closest?.('button') ?? null;

  const onOver = (event: PointerEvent): void => {
    if (event.pointerType === 'touch') return;
    const b = buttonOf(event.target);
    if (b) hold(b, true);
    else drop();
  };
  const onFocus = (event: FocusEvent): void => {
    const b = buttonOf(event.target);
    if (b?.matches(':focus-visible')) hold(b, false);
  };
  const onBlur = (): void => {
    if (held && !held.pointer) drop();
  };
  bar.addEventListener('pointerover', onOver);
  bar.addEventListener('pointerleave', drop);
  bar.addEventListener('focusin', onFocus);
  bar.addEventListener('focusout', onBlur);
  bar.addEventListener('pointerdown', conceal, true);
  bar.addEventListener('keydown', conceal, true);
  return () => {
    drop();
    bar.removeEventListener('pointerover', onOver);
    bar.removeEventListener('pointerleave', drop);
    bar.removeEventListener('focusin', onFocus);
    bar.removeEventListener('focusout', onBlur);
    bar.removeEventListener('pointerdown', conceal, true);
    bar.removeEventListener('keydown', conceal, true);
    tip.remove();
  };
}
