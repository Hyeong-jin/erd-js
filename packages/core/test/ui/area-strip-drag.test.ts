// @vitest-environment happy-dom
// 영역 탭 끌기(SPEC-AREA-001)의 놓음을 받지 못한 경우. VS Code 웹뷰는 마우스 pointerup 대신 pointercancel이나
// 창 초점 잃음만 보내기도 한다: 마우스·펜은 마지막으로 본 점에서 놓은 것으로 끝낸다. 터치 pointercancel만 되돌린다.
// happy-dom은 배치를 하지 않으므로 탭 사각형을 대신한다(탭 차례대로 가로 100씩).
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Schema } from '../../src/model/types.js';
import { readModel } from '../../src/ui/model.js';
import { mountKit, type Kit } from './kit.js';

let kits: Kit[] = [];
afterEach(() => {
  for (const k of kits) k.destroy();
  kits = [];
  vi.restoreAllMocks();
});

const SCHEMA: Schema = {
  version: 1,
  tables: [],
  relationships: [],
  groups: [],
  subjectAreas: [
    { id: 'a', name: 'A', tableIds: [] },
    { id: 'b', name: 'B', tableIds: [] },
  ],
  canvasObjects: [{ id: 'note_1', kind: 'note', x: 0, y: 0, w: 120, h: 80, area: 'b' }],
};

function kit(): Kit {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    const tabs = [...(this.parentElement?.children ?? [])].filter(
      (e) => e.getAttribute('role') === 'tab',
    );
    const i = this.getAttribute('role') === 'tab' ? tabs.indexOf(this) : -1;
    const left = i < 0 ? 0 : i * 100;
    const width = i < 0 ? 1280 : 100;
    return {
      left,
      top: 0,
      right: left + width,
      bottom: 30,
      width,
      height: 30,
      x: left,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect;
  });
  const k = mountKit({ schema: SCHEMA });
  kits.push(k);
  return k;
}
const order = (k: Kit) => readModel(k.editor).subjectAreas.map((a) => a.id);
const tabB = (k: Kit): HTMLElement => {
  const tab = k.root.querySelector<HTMLElement>('[data-erd-area-strip] [data-erd-area="b"]');
  if (!tab) throw new Error('no tab b');
  return tab;
};
const send = (target: EventTarget, type: string, x: number, pointerType = 'mouse'): void => {
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      button: 0,
      pointerId: 1,
      pointerType,
      buttons: type === 'pointermove' ? 1 : 0,
      clientX: x,
      clientY: 15,
    }),
  );
};
/** B 탭(200~300)을 눌러 A 탭 왼쪽 반(110)으로 끈다(놓음 없음) */
const dragB = (k: Kit, pointerType = 'mouse'): void => {
  send(tabB(k), 'pointerdown', 250, pointerType);
  send(document, 'pointermove', 180, pointerType);
  send(document, 'pointermove', 110, pointerType);
};

describe('영역 탭 끌기의 놓음을 잃으면', () => {
  it('보통 놓음: B를 A 앞으로', async () => {
    const k = kit();
    await k.frame();
    dragB(k);
    send(document, 'pointerup', 110);
    expect(order(k)).toEqual(['b', 'a']);
  });

  it('마우스 pointercancel은 마지막 점의 놓음이다', async () => {
    const k = kit();
    await k.frame();
    dragB(k);
    send(document, 'pointercancel', 110);
    expect(order(k)).toEqual(['b', 'a']);
  });

  it('창 초점을 잃어도 마지막 점에서 놓는다', async () => {
    const k = kit();
    await k.frame();
    dragB(k);
    window.dispatchEvent(new Event('blur'));
    expect(order(k)).toEqual(['b', 'a']);
  });

  it('터치 pointercancel은 옮기지 않는다', async () => {
    const k = kit();
    await k.frame();
    dragB(k, 'touch');
    send(document, 'pointercancel', 110, 'touch');
    expect(order(k)).toEqual(['a', 'b']);
  });
});

describe('영역 탭 끌기', () => {
  const shown = (k: Kit) =>
    [...k.root.querySelectorAll<HTMLElement>('[data-erd-area-strip] [role="tab"]')].map(
      (t) => t.dataset.erdArea,
    );
  const objects = (k: Kit) => (readModel(k.editor).canvasObjects ?? []).map((o) => o.id);

  it('끄는 동안 탭이 자리를 바꿔 보이고, 놓을 때 명령 하나로 옮긴다', async () => {
    const k = kit();
    await k.frame();
    dragB(k);
    expect(shown(k)).toEqual(['', 'b', 'a']);
    expect(tabB(k).hasAttribute('data-erd-area-dragging')).toBe(true);
    expect(order(k)).toEqual(['a', 'b']);
    send(document, 'pointerup', 110);
    expect(order(k)).toEqual(['b', 'a']);
    expect(tabB(k).hasAttribute('data-erd-area-dragging')).toBe(false);
    k.editor.undo();
    expect(order(k)).toEqual(['a', 'b']);
    expect(shown(k)).toEqual(['', 'a', 'b']);
  });

  it('순서를 바꿔도 그 탭의 메모·도형이 남는다', async () => {
    const k = kit();
    await k.frame();
    dragB(k);
    send(document, 'pointerup', 110);
    expect(objects(k)).toEqual(['note_1']);
  });

  it('Escape는 끌기를 되돌린다', async () => {
    const k = kit();
    await k.frame();
    dragB(k);
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    document.dispatchEvent(escape);
    expect(escape.defaultPrevented).toBe(true);
    expect(shown(k)).toEqual(['', 'a', 'b']);
    send(document, 'pointerup', 110);
    expect(order(k)).toEqual(['a', 'b']);
  });

  it('탭이 없는 끝 너머에 놓으면 맨 뒤나 맨 앞으로 간다', async () => {
    const k = kit();
    await k.frame();
    const a = k.root.querySelector<HTMLElement>('[data-erd-area-strip] [data-erd-area="a"]');
    if (!a) throw new Error('no tab a');
    send(a, 'pointerdown', 150);
    send(document, 'pointermove', 900);
    send(document, 'pointerup', 900);
    expect(order(k)).toEqual(['b', 'a']);
    send(tabB(k), 'pointerdown', 150);
    send(document, 'pointermove', 900);
    send(document, 'pointermove', 5);
    send(document, 'pointerup', 5);
    expect(order(k)).toEqual(['b', 'a']);
  });
});
