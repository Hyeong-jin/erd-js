// @vitest-environment happy-dom
// SPEC-VIEW-001 M4 보기 카드 옮기기·붙기 (REQ-VIEW-009·010·012·013, design.md §3.4·§3.6·§3.7).
// 붙기 규칙은 순수 함수로, 끌기·취소·키보드·접기는 kit에 붙인 카드로 본다. happy-dom은 배치를 하지 않으므로 카드·루트·캔버스 호스트의
// getBoundingClientRect를 대신한다(루트·캔버스 1280×800, 카드는 인라인 left·top이 있으면 그 자리, 없으면 기본 자리 1072, 604).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LABELS } from '../../src/ui/labels.js';
import { boxesOverlap, clearToolbar, placeCard, snapCard } from '../../src/ui/view-dock.js';
import { key, type Kit, mountKit, preferFloating } from './kit.js';

// 부품이 캔버스 위에 뜨는 배치의 시험이다(붙박이 배치는 docked.test.ts)
preferFloating();

let kits: Kit[] = [];
afterEach(() => {
  for (const k of kits) k.destroy();
  kits = [];
  bar = BAR;
  vi.restoreAllMocks();
});

const R = { left: 0, top: 0, width: 1280, height: 800 };
const EXPANDED = { width: 200, height: 188 };
const FOLDED = { width: 200, height: 48 };
const box = (left: number, top: number, size = EXPANDED) => ({ left, top, ...size });

describe('붙기 규칙 (design.md §3.6)', () => {
  it('가장 가까운 변에 8 띄워 붙고, 변을 따르는 축은 [8, 끝 − 8 − 길이]로 자른다(AC-VIEW-010 (1)(2)(4)(5))', () => {
    const at = (left: number, top: number) => {
      const dock = snapCard(box(left, top), R);
      return { dock, ...placeCard(dock, EXPANDED, R) };
    };
    expect(at(40, 300)).toEqual({ dock: { side: 'left', dist: 300 }, left: 8, top: 300 });
    expect(at(640, 30)).toEqual({ dock: { side: 'top', dist: 640 }, left: 640, top: 8 });
    expect(at(-10, 300)).toEqual({ dock: { side: 'left', dist: 300 }, left: 8, top: 300 });
    expect(at(1100, 650)).toEqual({ dock: { side: 'bottom', dist: 1072 }, left: 1072, top: 604 });
  });

  it('거리가 같으면 아래 → 오른쪽 → 위 → 왼쪽 순(AC-VIEW-010 (3))', () => {
    expect(snapCard(box(1068, 600), R).side).toBe('bottom');
    // 오른쪽 12 = 위 12
    expect(snapCard(box(1068, 12), R).side).toBe('right');
    // 위 20 = 왼쪽 20
    expect(snapCard(box(20, 20), R).side).toBe('top');
    // 정사각 캔버스 가운데: 네 변 모두 같음
    expect(snapCard(box(100, 100), { left: 0, top: 0, width: 400, height: 388 }).side).toBe(
      'bottom',
    );
  });

  it('float32 사각형 반올림으로 생긴 0.0001 px 안쪽 차이도 같은 거리로 본다(VS Code 웹뷰 DPR 2.4 실측)', () => {
    // 기본 자리 카드: 아래 7.994781494140625, 오른쪽 7.9947509765625(0.0000305 차이)
    // 실측값(float32)을 정확한 십진 전개로 적는다(no-loss-of-precision)
    const host = { left: 0, top: 0, width: 1308.333251953125, height: 795.83331298828125 };
    const card = {
      left: 1100.3385009765625,
      top: 599.84375,
      width: 200,
      height: 187.994781494140625,
    };
    expect(snapCard(card, host).side).toBe('bottom');
    // 반 픽셀은 반올림이 아니라 진짜 차이다
    expect(snapCard({ ...card, left: card.left + 0.5 }, host).side).toBe('right');
  });

  it('인라인 left·top으로 놓인 카드의 LayoutUnit(1/64 px) 반올림 차이도 같은 거리로 본다', () => {
    // 실측(VS Code 웹뷰, ← 뒤 →): 아래 8.001312255859375, 오른쪽 8.0078125(0.0065 차이). 부호가 반대여도 아래다
    expect(snapCard(box(1072.0065, 604), R).side).toBe('bottom');
    // LayoutUnit 한 칸(1/64 px)
    expect(snapCard(box(1072 + 1 / 64, 604), R).side).toBe('bottom');
  });

  it('작은 캔버스(길이 < 카드 + 16): 가로는 왼쪽 8, 세로는 아래 8(AC-VIEW-012 (3))', () => {
    const small = { left: 0, top: 0, width: 200, height: 150 };
    expect(placeCard({ side: 'right', dist: 500 }, EXPANDED, small)).toEqual({
      left: 8,
      top: -46,
    });
    expect(placeCard({ side: 'right', dist: 500 }, FOLDED, small)).toEqual({ left: 8, top: 94 });
    // 다시 커지면 기억한 변·거리로(AC-VIEW-012 (4))
    expect(placeCard({ side: 'right', dist: 500 }, EXPANDED, R)).toEqual({ left: 1072, top: 500 });
  });

  it('창 크기 때문에 생기는 자르기는 거리를 바꾸지 않는다(AC-VIEW-012 (2))', () => {
    const dock = { side: 'right' as const, dist: 500 };
    expect(placeCard(dock, EXPANDED, { left: 0, top: 0, width: 1280, height: 400 })).toEqual({
      left: 1072,
      top: 204,
    });
    expect(dock.dist).toBe(500);
  });
});

/** 루트 안 툴바 줄 자리 상자(기본: 왼쪽 8·위 8, 오른쪽 324 비움 → 폭 948, 한 줄 38). 숨은 툴바는 빈 상자다(display:none) */
const BAR = { left: 8, top: 8, width: 948, height: 38 };
let bar = BAR;

/** 카드·루트·캔버스 호스트·툴바 자리 상자 대역 */
function stubLayout(): void {
  const rect = (x: number, y: number, w: number, h: number) =>
    ({
      left: x,
      top: y,
      right: x + w,
      bottom: y + h,
      width: w,
      height: h,
      x,
      y,
      toJSON: () => ({}),
    }) as DOMRect;
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    if (this.hasAttribute('data-erd-view-card')) {
      const h = this.hasAttribute('data-erd-folded') ? 48 : 188;
      const left = this.style.left ? Number.parseFloat(this.style.left) : 1072;
      const top = this.style.top ? Number.parseFloat(this.style.top) : 800 - 8 - h;
      return rect(left, top, 200, h);
    }
    // 미니맵 틀은 카드 안 손잡이 막대(16) 아래 200×140
    const owner = this.matches('[data-erd-part="minimap"]')
      ? this.closest<HTMLElement>('[data-erd-view-card]')
      : null;
    if (owner) {
      const c = owner.getBoundingClientRect();
      return rect(c.left, c.top + 16, 200, 140);
    }
    if (this.dataset.erdSlot === 'toolbar') return rect(bar.left, bar.top, bar.width, bar.height);
    // 아래 편집 도구 막대(SPEC-CANVAS-001 M5)는 이 시험의 배치에 없다(빈 상자 = 피할 막대 없음)
    if (this.dataset.erdSlot === 'editTools') return rect(0, 0, 0, 0);
    return rect(0, 0, 1280, 800);
  });
}

const kit = (...args: Parameters<typeof mountKit>): Kit => {
  stubLayout();
  const k = mountKit(...args);
  kits.push(k);
  return k;
};
const card = (k: Kit): HTMLElement =>
  k.root.querySelector<HTMLElement>('[data-erd-view-card]') as HTMLElement;
const grip = (k: Kit): HTMLElement =>
  k.root.querySelector<HTMLElement>('[data-erd-view-grip]') as HTMLElement;
const compact = (value: string): string => value.replace(/\s+/g, '');
const place = (k: Kit) => ({
  left: card(k).style.left,
  top: card(k).style.top,
  right: compact(card(k).style.getPropertyValue('right')),
  bottom: compact(card(k).style.getPropertyValue('bottom')),
});
const DEFAULT_PLACE = {
  left: '',
  top: '',
  right: 'var(--erd-ui-minimap-right,calc(var(--erd-dock-side,0px)+var(--erd-tools-card,0px)+8px))',
  bottom: 'var(--erd-ui-minimap-bottom,8px)',
};
const send = (target: EventTarget, type: string, x: number, y: number, pointerId = 1): void => {
  target.dispatchEvent(
    new PointerEvent(type, { bubbles: true, button: 0, pointerId, clientX: x, clientY: y }),
  );
};
/** 기본 자리 손잡이 막대 가운데(1172, 612)를 누르고 놓는 자리 (left, top) 쪽으로 끈다 */
const dragTo = (k: Kit, left: number, top: number): void => {
  send(grip(k), 'pointerdown', 1172, 612);
  send(grip(k), 'pointermove', left + 100, top + 8);
};

describe('손잡이 막대 (design.md §3.6·§3.7)', () => {
  it('카드의 첫 자식이고 이름 viewMove, aria-keyshortcuts에 화살표와 Shift+화살표가 있다', () => {
    const k = kit();
    expect(card(k).firstElementChild).toBe(grip(k));
    expect(grip(k).tagName).toBe('BUTTON');
    expect(grip(k).getAttribute('aria-label')).toBe(LABELS.viewMove);
    const keys = grip(k).getAttribute('aria-keyshortcuts')?.split(' ') ?? [];
    expect(keys).toEqual(
      expect.arrayContaining(['ArrowLeft', 'ArrowDown', 'Shift+ArrowLeft', 'Shift+ArrowUp']),
    );
    expect(place(k)).toEqual(DEFAULT_PLACE);
  });

  it('끌어 놓으면 붙기 규칙으로 인라인 left·top을 쓰고 right·bottom을 비운다(AC-VIEW-010 (1))', () => {
    const k = kit();
    dragTo(k, 40, 300);
    expect(place(k)).toMatchObject({ left: '40px', top: '300px', right: '', bottom: '' });
    send(grip(k), 'pointerup', 140, 308);
    expect(place(k)).toEqual({ left: '8px', top: '300px', right: '', bottom: '' });
  });

  it('카드를 옮기면(놓기·키보드) 미니맵이 지도 칸 자리를 다시 재어 등록한다(AC-VIEW-003 (4))', async () => {
    const k = kit();
    await k.frame();
    const lastRegion = () =>
      k.calls.filter((c) => c.name === 'drawOverview').at(-1)?.args[0] as
        { x: number; y: number } | undefined;
    expect(lastRegion()).toMatchObject({ x: 1072, y: 620 });
    dragTo(k, 40, 300);
    send(grip(k), 'pointerup', 140, 308);
    await k.frame();
    expect(lastRegion()).toMatchObject({ x: 8, y: 316 });
    key(grip(k), 'ArrowDown');
    await k.frame();
    expect(lastRegion()).toMatchObject({ x: 8, y: 332 });
  });

  it('미니맵이나 확대 버튼 하나만 붙으면 손잡이 막대가 없다', () => {
    expect(kit({ ui: { minimap: false } }).root.querySelector('[data-erd-view-grip]')).toBeNull();
    expect(
      kit({ ui: { zoomButtons: false } }).root.querySelector('[data-erd-view-grip]'),
    ).toBeNull();
  });
});

describe('취소 (design.md §3.6 끝과 취소)', () => {
  // 웹뷰(VS Code)는 마우스 놓음 대신 lostpointercapture·pointercancel만 보내기도 한다: 놓음과 같이 마지막 자리에 붙인다
  it('놓기 전 lostpointercapture면 끈 자리에 붙여 놓고, 그 뒤 같은 끌기의 pointerup은 무시한다', () => {
    const k = kit();
    dragTo(k, 40, 300);
    grip(k).dispatchEvent(new PointerEvent('lostpointercapture', { bubbles: true, pointerId: 1 }));
    expect(place(k)).toEqual({ left: '8px', top: '300px', right: '', bottom: '' });
    expect(grip(k).hasAttribute('data-erd-dragging')).toBe(false);
    send(grip(k), 'pointermove', 340, 400);
    send(grip(k), 'pointerup', 340, 400);
    expect(place(k)).toEqual({ left: '8px', top: '300px', right: '', bottom: '' });
  });

  it('끄는 중 새 누름이 오면 앞 끌기를 끈 자리에 붙여 놓고 새 끌기를 시작한다', () => {
    const k = kit();
    dragTo(k, 40, 300);
    send(grip(k), 'pointerdown', 108, 308);
    expect(place(k)).toEqual({ left: '8px', top: '300px', right: '', bottom: '' });
    expect(grip(k).hasAttribute('data-erd-dragging')).toBe(true);
  });

  it('끄는 중 fullscreenchange도 같은 취소다', () => {
    const k = kit();
    dragTo(k, 40, 300);
    document.dispatchEvent(new Event('fullscreenchange'));
    expect(place(k)).toEqual(DEFAULT_PLACE);
    send(grip(k), 'pointerup', 140, 308);
    expect(place(k)).toEqual(DEFAULT_PLACE);
  });

  it('마우스 pointercancel은 놓음이고, 터치 pointercancel·Escape는 취소다(옮긴 카드는 옮긴 자리로). 기억한 변은 그대로', () => {
    const k = kit();
    dragTo(k, 40, 300);
    send(grip(k), 'pointercancel', 140, 308);
    expect(place(k)).toEqual({ left: '8px', top: '300px', right: '', bottom: '' });
    const touch = (type: string, x: number, y: number): void => {
      grip(k).dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          button: 0,
          pointerId: 1,
          pointerType: 'touch',
          clientX: x,
          clientY: y,
        }),
      );
    };
    touch('pointerdown', 108, 308);
    touch('pointermove', 700, 400);
    touch('pointercancel', 700, 400);
    expect(place(k)).toEqual({ left: '8px', top: '300px', right: '', bottom: '' });
    send(grip(k), 'pointerdown', 108, 308);
    send(grip(k), 'pointermove', 700, 400);
    expect(key(grip(k), 'Escape').defaultPrevented).toBe(true);
    expect(place(k)).toEqual({ left: '8px', top: '300px', right: '', bottom: '' });
  });

  it('다른 포인터는 따르지 않는다', () => {
    const k = kit();
    dragTo(k, 40, 300);
    send(grip(k), 'pointermove', 900, 100, 2);
    send(grip(k), 'pointerup', 900, 100, 2);
    expect(place(k)).toMatchObject({ left: '40px', top: '300px' });
  });
});

describe('키보드 옮기기 (design.md §3.7, AC-VIEW-010 (7)~(9))', () => {
  it('← 16, Shift+← 64 옮긴 뒤 붙기. 기본 동작을 막는다', () => {
    const k = kit();
    expect(key(grip(k), 'ArrowLeft').defaultPrevented).toBe(true);
    // SPEC-AREA-001 design.md §4.2·§12.1: R에서 아래 탭 띠(32)를 빼 top 604 → 572(768 − 8 − 188)
    expect(place(k)).toEqual({ left: '1056px', top: '572px', right: '', bottom: '' });
    const k2 = kit();
    key(grip(k2), 'ArrowLeft', { shiftKey: true });
    // SPEC-AREA-001 design.md §4.2·§12.1: 띠를 뺀 R이라 604 → 572
    expect(place(k2)).toMatchObject({ left: '1008px', top: '572px' });
  });

  it('붙은 변에서 수직으로 멀어지는 키는 반대쪽 변으로', () => {
    const k = kit();
    key(grip(k), 'ArrowUp');
    expect(place(k)).toMatchObject({ left: '1072px', top: '8px' });
    key(grip(k), 'ArrowDown');
    // SPEC-AREA-001 design.md §4.2·§12.1: 띠를 뺀 R의 아래 변이라 604 → 572
    expect(place(k)).toMatchObject({ left: '1072px', top: '572px' });
  });
});

describe('접기 (design.md §3.4)', () => {
  const toggle = (k: Kit): HTMLElement =>
    k
      .part('zoomButtons')
      .querySelector<HTMLElement>(`[aria-label="${LABELS.minimapToggle}"]`) as HTMLElement;

  it('접으면 카드에 접힘 표시, aria-expanded false, 다음 프레임에 drawOverview(null). 접은 동안 다시 등록하지 않는다', async () => {
    const k = kit();
    toggle(k).click();
    expect(card(k).hasAttribute('data-erd-folded')).toBe(true);
    expect(toggle(k).getAttribute('aria-expanded')).toBe('false');
    await k.frame();
    const draws = k.calls.filter((c) => c.name === 'drawOverview');
    expect(draws.at(-1)?.args[0]).toBeNull();
    const count = draws.length;
    k.editor.setViewport({ x: 10, y: 10, zoom: 1 });
    await k.frame();
    expect(k.calls.filter((c) => c.name === 'drawOverview')).toHaveLength(count);
    toggle(k).click();
    expect(toggle(k).getAttribute('aria-expanded')).toBe('true');
    await k.frame();
    expect(k.calls.filter((c) => c.name === 'drawOverview').at(-1)?.args[0]).not.toBeNull();
  });

  it('옆 변이면 기억한 거리가 접을 때 +140(보이는 위 끝), 펼 때 −140이고 펼 때는 다시 자른다(AC-VIEW-009 (3), AC-VIEW-012 (5))', () => {
    const k = kit();
    dragTo(k, 1060, 300);
    send(grip(k), 'pointerup', 1160, 308);
    expect(place(k)).toMatchObject({ left: '1072px', top: '300px' });
    toggle(k).click();
    expect(place(k)).toMatchObject({ left: '1072px', top: '440px' });
    toggle(k).click();
    expect(place(k)).toMatchObject({ left: '1072px', top: '300px' });
    // 접은 카드를 위 끝 50에 놓고 펴면 −90이 되어 8로 자른다
    toggle(k).click();
    send(grip(k), 'pointerdown', 1172, 448);
    send(grip(k), 'pointermove', 1160, 58);
    send(grip(k), 'pointerup', 1160, 58);
    expect(place(k)).toMatchObject({ left: '1072px', top: '50px' });
    toggle(k).click();
    expect(place(k)).toMatchObject({ left: '1072px', top: '8px' });
  });

  it('붙일 때마다 오른쪽 아래·펼침으로 시작한다(AC-VIEW-013)', () => {
    const k = kit();
    dragTo(k, 40, 300);
    send(grip(k), 'pointerup', 140, 308);
    toggle(k).click();
    k.destroy();
    const again = kit();
    expect(place(again)).toEqual(DEFAULT_PLACE);
    expect(card(again).hasAttribute('data-erd-folded')).toBe(false);
  });
});

// 2026-12-08 사용자 결정 "툴바는 위치가 겹치지 않게 하자": 카드는 툴바 줄과 가로로 겹치면 그 아래 끝 + 8보다 위에 오지 않는다
describe('툴바 줄 피하기', () => {
  const toggle = (k: Kit): HTMLElement =>
    k
      .part('zoomButtons')
      .querySelector<HTMLElement>(`[aria-label="${LABELS.minimapToggle}"]`) as HTMLElement;
  it('가로로 겹치고 툴바 아래 끝 + 8보다 위면 그 자리로 내린다. 아니면 그대로', () => {
    const b = { left: 8, top: 8, width: 948, height: 38 };
    expect(clearToolbar({ left: 40, top: 8 }, EXPANDED, b)).toEqual({ left: 40, top: 54 });
    // 왼쪽 끝이 툴바 오른쪽 끝 바로 앞(955)이면 겹친다
    expect(clearToolbar({ left: 955, top: 8 }, EXPANDED, b)).toEqual({ left: 955, top: 54 });
    // 툴바 오른쪽(956부터)·왼쪽 밖은 겹치지 않는다
    expect(clearToolbar({ left: 956, top: 8 }, EXPANDED, b)).toEqual({ left: 956, top: 8 });
    expect(clearToolbar({ left: -200, top: 8 }, EXPANDED, b)).toEqual({ left: -200, top: 8 });
    // 이미 아래면 그대로, 툴바가 없거나 숨으면 그대로
    expect(clearToolbar({ left: 40, top: 300 }, EXPANDED, b)).toEqual({ left: 40, top: 300 });
    expect(clearToolbar({ left: 40, top: 8 }, EXPANDED, null)).toEqual({ left: 40, top: 8 });
  });

  it('내리면 카드 아래 끝이 limit(캔버스 아래 끝 − 8)을 넘을 때는 limit까지만 내리고 처음 자리보다 올리지 않는다', () => {
    const b = { left: 8, top: 8, width: 948, height: 38 };
    // 작은 캔버스(AC-VIEW-012 (3)): 줄이 보이게 잘린 자리 −78이면 내리지 않는다(아래 끝 110 = limit)
    expect(clearToolbar({ left: 8, top: -78 }, EXPANDED, b, 110)).toEqual({ left: 8, top: -78 });
    // limit 안에서는 툴바 아래 끝 + 8까지, 모자라면 limit − 높이까지만
    expect(clearToolbar({ left: 40, top: 8 }, EXPANDED, b, 400)).toEqual({ left: 40, top: 54 });
    expect(clearToolbar({ left: 40, top: 8 }, EXPANDED, b, 220)).toEqual({ left: 40, top: 32 });
  });

  // SPEC-CANVAS-001 K36: 200×150처럼 비킨 뒤에도 카드와 막대가 겹치면 루트 표시로 카드를 막대 위에 그린다
  it('카드와 편집 도구 막대가 겹칠 때만 겹친다고 본다(K36)', () => {
    const bar = { left: -68, top: 72, width: 336, height: 38 };
    expect(boxesOverlap({ left: 8, top: -78, width: 200, height: 188 }, bar)).toBe(true);
    // 위로 비켜 막대 위 끝에 닿기만 하면(아래 끝 72) 겹치지 않는다
    expect(boxesOverlap({ left: 8, top: -116, width: 200, height: 188 }, bar)).toBe(false);
    // 가로로 떨어졌거나 막대가 없으면(숨음) 겹치지 않는다
    expect(boxesOverlap({ left: 268, top: -78, width: 200, height: 188 }, bar)).toBe(false);
    expect(boxesOverlap({ left: 8, top: -78, width: 200, height: 188 }, null)).toBe(false);
  });

  it('끄는 중에도, 놓아 위 변에 붙은 뒤에도 툴바 아래 8에 있다', () => {
    const k = kit();
    dragTo(k, 300, 20);
    expect(place(k)).toMatchObject({ left: '300px', top: '54px' });
    // 놓을 때 카드 자리(300, 54)는 위 변이 가장 가깝다(54 < 300). 위 8 자리가 툴바와 겹쳐 다시 54
    send(grip(k), 'pointerup', 400, 28);
    expect(place(k)).toMatchObject({ left: '300px', top: '54px' });
  });

  it('키보드: 위 변 오른쪽(툴바 밖)은 위 8, 왼쪽으로 옮겨 툴바와 겹치면 아래로 내린다', () => {
    const k = kit();
    key(grip(k), 'ArrowUp');
    expect(place(k)).toMatchObject({ left: '1072px', top: '8px' });
    key(grip(k), 'ArrowLeft', { shiftKey: true });
    expect(place(k)).toMatchObject({ left: '1008px', top: '8px' });
    key(grip(k), 'ArrowLeft', { shiftKey: true });
    expect(place(k)).toMatchObject({ left: '944px', top: '54px' });
  });

  it('좁은 배치(툴바 오른쪽 8까지)는 위 변 오른쪽도 내린다. 툴바가 숨으면(빈 상자) 위 8', () => {
    bar = { left: 8, top: 8, width: 1264, height: 38 };
    const k = kit();
    key(grip(k), 'ArrowUp');
    expect(place(k)).toMatchObject({ left: '1072px', top: '54px' });
    bar = { left: 0, top: 0, width: 0, height: 0 };
    const k2 = kit();
    key(grip(k2), 'ArrowUp');
    expect(place(k2)).toMatchObject({ left: '1072px', top: '8px' });
  });

  it('툴바가 두 줄로 높아지면(76) 다시 놓을 때 그 아래 8로 내린다', () => {
    bar = { left: 8, top: 8, width: 1264, height: 38 };
    const k = kit();
    key(grip(k), 'ArrowUp');
    bar = { left: 8, top: 8, width: 1264, height: 76 };
    toggle(k).click();
    toggle(k).click();
    expect(place(k)).toMatchObject({ left: '1072px', top: '92px' });
  });
});
