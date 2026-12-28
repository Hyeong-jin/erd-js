// 테이블 옆 연결 손잡이와 관계 종류 부채꼴, 머리의 접기·펴기 단추의 그림(2026-12-22·23 사용자 결정, SPEC-REL-001 REQ-REL-011 개정). 판정·펼침·끌기는 엔진이 하고
// (interaction/controller.ts), 여기서는 엔진이 프레임마다 알려 주는 자리에 상자를 놓기만 한다. 포인터를 받지 않는다(pointer-events 없음).
import { canvasToolChannel, type HandleView } from '../editor/ui-host.js';
import { CONNECT_HANDLE_PX, FAN_CHIP } from '../interaction/connect.js';
import { el } from './dom.js';
import { RELATIONSHIPS } from './edit-tools.js';
import { icon, type IconName } from './icons.js';
import type { UiLabels } from './labels.js';

/** parent 안에 손잡이 그림을 단다. 돌려준 함수가 뗀다 */
export function connectHandles(
  parent: HTMLElement,
  canvasHost: HTMLElement | null,
  offset: () => { x: number; y: number },
  labels: UiLabels,
): () => void {
  const doc = parent.ownerDocument;
  const channel = canvasToolChannel(canvasHost);
  const layer = el(doc, 'div', { 'data-erd-connect-layer': true, 'aria-hidden': 'true' });
  parent.prepend(layer);
  /** 아이콘과 이름표가 든 상자 하나 */
  const make = (attr: string, name: IconName, tip: string, w: number, h: number): HTMLElement => {
    const box = el(doc, 'div', { 'data-erd-connect-box': true, [attr]: true, hidden: true });
    const text = el(doc, 'span', {});
    text.textContent = tip;
    box.append(icon(doc, name), text);
    box.style.width = `${w}px`;
    box.style.height = `${h}px`;
    layer.append(box);
    return box;
  };
  const kinds = RELATIONSHIPS(labels);
  const chips = kinds.map(([, label, name]) =>
    make('data-erd-connect-chip', name, label, FAN_CHIP.w, FAN_CHIP.h),
  );
  const foldBox = make('data-erd-fold', 'dropdown', '', 0, 0);
  const boxes: HTMLElement[] = [];
  let shown = '';
  const paint = ({ boxes: handles, fan, fold }: HandleView): void => {
    if (handles.length === 0 && boxes.every((b) => b.hidden)) return;
    const o = offset();
    const put = (box: HTMLElement, x: number, y: number, side: number, hot: boolean): void => {
      box.hidden = false;
      box.toggleAttribute('data-erd-hot', hot);
      box.toggleAttribute('data-erd-left', side < 0);
      box.style.left = `${x + o.x}px`;
      box.style.top = `${y + o.y}px`;
    };
    foldBox.hidden = !fold;
    if (fold) {
      put(foldBox, fold.x - fold.size / 2, fold.y - fold.size / 2, 1, fold.hot);
      foldBox.style.width = foldBox.style.height = `${fold.size}px`;
      foldBox.toggleAttribute('data-erd-folded', fold.collapsed);
      const tip = foldBox.lastElementChild as HTMLElement;
      const text = fold.collapsed ? labels.expandGroup : labels.collapseGroup;
      if (tip.textContent !== text) tip.textContent = text;
    }
    const size = CONNECT_HANDLE_PX;
    while (boxes.length < handles.length) {
      boxes.push(make('data-erd-connect-handle', 'rel-one-many', labels.connectHandle, size, size));
      shown = '';
    }
    // 손잡이는 지금 종류의 자식 쪽 끝 기호를 보인다(가로로 긴 아이콘의 오른쪽 끝)
    if (shown !== fan.preset) {
      shown = fan.preset;
      const name = kinds.find(([key]) => key === shown)?.[2];
      for (const box of boxes) {
        if (!name) continue;
        const svg = icon(doc, name);
        svg.setAttribute('viewBox', '35 2 20 20');
        box.firstChild?.replaceWith(svg);
      }
    }
    boxes.forEach((box, k) => {
      const h = handles[k];
      if (h) put(box, h.x, h.y, h.side, h.hot);
      else box.hidden = true;
    });
    const hub = handles.find((h) => h.side === fan.side);
    chips.forEach((chip, k) => {
      const c = fan.chips[k];
      if (!c) {
        chip.hidden = true;
        return;
      }
      // 손잡이에서 퍼져 나오는 움직임의 시작 자리(style.ts erd-fan)
      if (chip.hidden && hub) {
        chip.style.setProperty('--dx', `${hub.x + size / 2 - c.x}px`);
        chip.style.setProperty('--dy', `${hub.y + size / 2 - c.y}px`);
      }
      put(chip, c.x - FAN_CHIP.w / 2, c.y - FAN_CHIP.h / 2, fan.side, c.hot);
      chip.toggleAttribute('data-erd-picked', c.preset === fan.preset);
    });
  };
  channel?.onConnectHandles(paint);
  return () => {
    channel?.onConnectHandles(null);
    layer.remove();
  };
}
