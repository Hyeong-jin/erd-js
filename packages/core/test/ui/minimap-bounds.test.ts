// @vitest-environment happy-dom
// SPEC-VIEW-001 M3 미니맵 지도 범위·렌즈·누르기 (design.md §2.2~§2.5, REQ-VIEW-001~005, AC-VIEW-001·002).
// 지도 범위·렌즈는 순수 함수로, 누르기·끌기·끝내기·내용으로 돌아가기는 kit(headless 에디터 + 흉내 API)로 본다.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WorldRect } from '../../src/editor/types.js';
import { easeBounds, lensRect, mapBounds } from '../../src/ui/minimap.js';
import { mountKit, type Kit } from './kit.js';

let kits: Kit[] = [];
afterEach(() => {
  for (const k of kits) k.destroy();
  kits = [];
  vi.restoreAllMocks();
});

/** (x1, y1)–(x2, y2) → WorldRect */
const box = (x1: number, y1: number, x2: number, y2: number): WorldRect => ({
  x: x1,
  y: y1,
  width: x2 - x1,
  height: y2 - y1,
});

describe('AC-VIEW-001 지도 범위 (design.md §2.2 2026-12-08 고침: 내용 가운데 고정, 격자 없음, 그림 영역 192×132)', () => {
  it('(1) 가운데 = 내용 가운데, 반폭 = max(내용 반폭, 가운데에서 화면 끝까지) + 100', () => {
    // 내용 가운데 (400, 300). 가로 max(400, 300, 980) + 100 = 1080, 세로 max(300, 200, 600) + 100 = 700
    expect(mapBounds(box(0, 0, 800, 600), box(100, 100, 1380, 900), 192, 132)).toEqual(
      box(-680, -400, 1480, 1000),
    );
  });

  it('(2) 먼 화면: 범위가 내용과 화면을 모두 담고 가운데는 내용 가운데 그대로', () => {
    const b = mapBounds(box(0, 0, 800, 600), box(20000, 20000, 21280, 20800), 192, 132);
    expect(b.x).toBeLessThanOrEqual(0);
    expect(b.y).toBeLessThanOrEqual(0);
    expect(b.x + b.width).toBeGreaterThanOrEqual(21280);
    expect(b.y + b.height).toBeGreaterThanOrEqual(20800);
    expect(b.x + b.width / 2).toBe(400);
    expect(b.y + b.height / 2).toBe(300);
  });

  it('(3) 내용이 없으면 화면 가운데 기준으로 화면만 담는다', () => {
    expect(mapBounds(null, box(-640, -400, 640, 400), 192, 132)).toEqual(box(-740, -500, 740, 500));
  });

  it('(4) 아주 가는 내용: 지도에서 짧은 변이 30px 이상(가운데 기준으로 넓힘)', () => {
    const b = mapBounds(box(0, 0, 10000, 10), box(100, 0, 200, 5), 192, 132);
    const s = Math.min(192 / b.width, 132 / b.height);
    expect(b.width * s).toBeGreaterThanOrEqual(30 - 1e-9);
    expect(b.height * s).toBeCloseTo(30, 9);
    // 가로: 가운데 5000, 반폭 5000 + 100. 세로는 내용 가운데 5를 기준으로 넓힌다
    expect(b.y + b.height / 2).toBeCloseTo(5, 9);
    expect(b.x).toBe(-100);
    expect(b.width).toBe(10200);
  });

  it('(5) 연속: 화면을 1 옮기면 범위 네 변도 1 이하로만 바뀐다(계단 없음)', () => {
    const c = box(0, 0, 800, 600);
    for (let x = -3000; x <= 3000; x += 37) {
      const a = mapBounds(c, box(x, 100, x + 1280, 900), 192, 132);
      const b = mapBounds(c, box(x + 1, 100, x + 1281, 900), 192, 132);
      expect(Math.abs(b.x - a.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(b.x + b.width - (a.x + a.width))).toBeLessThanOrEqual(1);
      expect(b.y).toBe(a.y);
      expect(b.height).toBe(a.height);
      expect(b.x + b.width / 2).toBe(400);
    }
  });
});

describe('지도 범위 따라가기 easeBounds (2026-12-08 고침)', () => {
  const from = box(0, 0, 1000, 1000);
  const to = box(1000, -1000, 4000, 1000);

  it('150 ms에 남은 차이의 90%를 따라간다(네 값 모두)', () => {
    const r = easeBounds(from, to, 150);
    expect(r.x).toBeCloseTo(900, 9);
    expect(r.y).toBeCloseTo(-900, 9);
    expect(r.width).toBeCloseTo(1000 + 0.9 * 2000, 9);
    expect(r.height).toBeCloseTo(1000 + 0.9 * 1000, 9);
  });

  it('프레임 간격에 상관없다: 10 ms + 20 ms = 30 ms 한 번', () => {
    const two = easeBounds(easeBounds(from, to, 10), to, 20);
    const one = easeBounds(from, to, 30);
    for (const k of ['x', 'y', 'width', 'height'] as const) expect(two[k]).toBeCloseTo(one[k], 9);
  });

  it('남은 차이가 크기의 1/1000보다 작으면 목표와 같은 값으로 끝낸다', () => {
    const near = box(1000.5, -1000, 4000, 1000);
    expect(easeBounds(near, to, 16)).toEqual(to);
    const far = box(1010, -1000, 4000, 1000);
    expect(easeBounds(far, to, 16)).not.toEqual(to);
  });

  it('간격이 0 이하면 움직이지 않는다', () => {
    expect(easeBounds(from, to, 0)).toEqual(from);
    expect(easeBounds(from, to, -5)).toEqual(from);
  });
});

describe('AC-VIEW-002 렌즈 자르기와 최소 3px (design.md §2.3)', () => {
  // 영역 200×140(틀 안), 그림 영역 = 사방 4 안쪽 (4, 4)–(196, 136). 돌려받은 범위: 월드 1 = 지도 0.1px
  const region = { x: 0, y: 0, width: 200, height: 140 };
  const fit = { x: 0, y: 0, width: 2000, height: 1400 };
  const inArea = (r: { left: number; top: number; width: number; height: number }) => {
    expect(r.left).toBeGreaterThanOrEqual(4);
    expect(r.top).toBeGreaterThanOrEqual(4);
    expect(r.left + r.width).toBeLessThanOrEqual(196);
    expect(r.top + r.height).toBeLessThanOrEqual(136);
    expect(r.width).toBeGreaterThanOrEqual(3);
    expect(r.height).toBeGreaterThanOrEqual(3);
  };

  it('(1) 아주 작은 화면(배율 큼)도 가로·세로 3px 이상, 가운데 그대로', () => {
    const r = lensRect(fit, region, { x: 1000, y: 700, zoom: 40 }, 1000, 700);
    inArea(r);
    expect(r.width).toBe(3);
    expect(r.left + r.width / 2).toBeCloseTo(100 + 1.25, 9);
  });

  it('(3) 지도 밖으로 반쯤 나간 화면은 영역 안으로 자른다', () => {
    const r = lensRect(fit, region, { x: 1500, y: 1000, zoom: 1 }, 1000, 700);
    inArea(r);
    expect(r).toEqual({ left: 150, top: 100, width: 46, height: 36 });
  });

  it('(4) 오른쪽 밖 통째: 오른쪽 끝 = 영역 오른쪽, 가로 3. 왼쪽 위 밖 통째: 왼쪽 위 3×3', () => {
    const right = lensRect(fit, region, { x: 5000, y: 300, zoom: 1 }, 1000, 700);
    inArea(right);
    expect(right.left + right.width).toBe(196);
    expect(right.width).toBe(3);
    expect(right.top).toBe(30);
    expect(right.height).toBe(70);
    const corner = lensRect(fit, region, { x: -5000, y: -5000, zoom: 1 }, 1000, 700);
    expect(corner).toEqual({ left: 4, top: 4, width: 3, height: 3 });
  });
});

// ── 부품 동작(kit): 틀 (790, 550) 200×140, 캔버스 (0, 0) 1000×700 ────────────────────────────────────────────
type Draw = { rect: unknown; bounds: WorldRect | undefined };

function minimapKit(content: WorldRect | null = box(0, 0, 800, 600), reduce = true) {
  // 미니맵은 붙일 때 prefers-reduced-motion 질의를 한 번 만든다. 기본은 줄임(바로 맞춤), 따라가기 시험만 false
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query: string) => ({ matches: reduce, media: query }) as MediaQueryList,
  );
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
    return this.dataset.erdPart === 'minimap' ? rect(790, 550, 200, 140) : rect(0, 0, 1000, 700);
  });
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.dataset.erdPart === 'minimap' ? 200 : 1000;
  });
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.dataset.erdPart === 'minimap' ? 140 : 700;
  });
  const draws: Draw[] = [];
  let fitAll = 0;
  const k = mountKit({
    beforeMount(editor) {
      editor.getContentBounds = () => content && { ...content };
      // 엔진 맞춤(overviewFit)과 같은 계산: 범위 가운데를 영역 가운데에, 여백 4
      editor.drawOverview = (r, bounds) => {
        draws.push({ rect: r, bounds });
        if (!r || !bounds) return null;
        const z = Math.min((r.width - 8) / bounds.width, (r.height - 8) / bounds.height);
        const cx = bounds.x + bounds.width / 2;
        const cy = bounds.y + bounds.height / 2;
        return {
          x: cx - r.width / 2 / z,
          y: cy - r.height / 2 / z,
          width: r.width / z,
          height: r.height / z,
        };
      };
      editor.fitAll = () => {
        fitAll++;
        editor.setViewport({ x: -100, y: -50, zoom: 1 });
      };
    },
  });
  kits.push(k);
  const frame = k.part('minimap');
  const send = (
    type: string,
    x: number,
    y: number,
    init: PointerEventInit = {},
    target: Element = frame,
  ) =>
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        button: 0,
        pointerId: 1,
        clientX: 790 + x,
        clientY: 550 + y,
        ...init,
      }),
    );
  const center = () => {
    const v = k.editor.getViewport();
    return { x: v.x + 500 / v.zoom, y: v.y + 350 / v.zoom };
  };
  return { k, frame, draws, send, center, fitAllCount: () => fitAll };
}

describe('미니맵 부품 (design.md §2.2·§2.4·§2.5)', () => {
  it('붙일 때 drawOverview(영역, 범위)로 지도 범위를 넘기고, 같은 범위면 다시 등록하지 않는다', async () => {
    const { k, draws } = minimapKit();
    // kit 처음 화면: 왼쪽 위 (−200, −250), 1000×700 → (−200, −250)–(800, 450). 내용 (0, 0)–(800, 600)의 가운데 (400, 300)
    // 가로 반폭 max(400, 600, 400) + 100 = 700, 세로 max(300, 550, 150) + 100 = 650
    expect(draws.at(-1)).toEqual({
      rect: { x: 790, y: 550, width: 200, height: 140 },
      bounds: box(-300, -350, 1100, 950),
    });
    const n = draws.length;
    // (0, −250)–(1000, 450): 가운데에서 먼 끝이 여전히 600 → 같은 범위
    k.editor.setViewport({ x: 0, y: -250, zoom: 1 });
    await k.frame();
    expect(draws.length).toBe(n);
    // 줄인 움직임이면 따라가지 않고 한 프레임에 새 범위로
    k.editor.setViewport({ x: 5000, y: -250, zoom: 1 });
    await k.frame();
    expect(draws.length).toBe(n + 1);
    // 가로 반폭 max(400, 4600, 5600) + 100 = 5700 → 11400. 세로 1300은 지도에서 30px보다 낮아(배율 192 / 11400)
    // 가운데 300 기준으로 30 ÷ (192 / 11400) = 1781.25까지 넓힌다
    expect(draws.at(-1)?.bounds).toEqual(box(-5300, -590.625, 6100, 1190.625));
    await k.frame();
    expect(draws.length).toBe(n + 1);
  });

  it('범위가 바뀌면 여러 프레임에 걸쳐 따라가고, 목표에 닿으면 프레임을 더 걸지 않는다', async () => {
    let t = 0;
    vi.spyOn(globalThis.performance, 'now').mockImplementation(() => (t += 16));
    const { k, draws } = minimapKit(box(0, 0, 800, 600), false);
    const n = draws.length;
    const target = box(-5300, -590.625, 6100, 1190.625);
    k.editor.setViewport({ x: 5000, y: -250, zoom: 1 });
    await k.frame();
    expect(draws.length).toBe(n + 1);
    const first = draws.at(-1)?.bounds as WorldRect;
    // 첫 프레임은 처음 범위 (−300, −350, 1400, 1300)와 목표 사이
    expect(first.x).toBeLessThan(-300);
    expect(first.x).toBeGreaterThan(-5300);
    expect(first.width).toBeGreaterThan(1400);
    expect(first.width).toBeLessThan(11400);
    expect(first.x + first.width / 2).toBeCloseTo(400, 9);
    for (let i = 0; i < 200 && JSON.stringify(draws.at(-1)?.bounds) !== JSON.stringify(target); i++)
      await k.frame();
    expect(draws.at(-1)?.bounds).toEqual(target);
    const done = draws.length;
    expect(done).toBeGreaterThan(n + 3);
    await k.frame();
    await k.frame();
    expect(draws.length).toBe(done);
  });

  it('따라가는 중에 UI를 떼면 걸린 프레임을 취소하고 더는 그리지 않는다', async () => {
    let t = 0;
    vi.spyOn(globalThis.performance, 'now').mockImplementation(() => (t += 16));
    const { k, draws } = minimapKit(box(0, 0, 800, 600), false);
    k.editor.setViewport({ x: 5000, y: -250, zoom: 1 });
    await k.frame();
    await k.frame();
    k.ui.destroy();
    const n = draws.length;
    expect(draws.at(-1)).toEqual({ rect: null, bounds: undefined });
    await k.frame();
    await k.frame();
    expect(draws.length).toBe(n);
  });

  it('렌즈 위를 눌러도 누른 점이 화면 가운데로 오고, 끌면 포인터 지도 점을 계속 가운데로', () => {
    const { frame, send, center } = minimapKit();
    const lens = frame.querySelector('[data-erd-indicator]') as Element;
    // 범위 (−300, −350)–(1100, 950) 가운데 (400, 300), 1400×1300, 영역 200×140 → z = min(192 / 1400, 132 / 1300)
    const z = 132 / 1300;
    send('pointerdown', 100 + 10, 70, {}, lens);
    expect(center().x).toBeCloseTo(400 + 10 / z, 6);
    expect(center().y).toBeCloseTo(300, 6);
    send('pointermove', 100 + 30, 70 + 5);
    expect(center().x).toBeCloseTo(400 + 30 / z, 6);
    expect(center().y).toBeCloseTo(300 + 5 / z, 6);
    expect(k0(frame)).toBe(true);
  });

  it('끄는 동안에도 지도를 다시 그린다: 지도 밖으로 끌면 범위가 화면을 담게 넓어지고, 멈추면 멈춘다', async () => {
    const { k, draws, send, center } = minimapKit();
    const n = draws.length;
    send('pointerdown', 196, 70);
    await k.frame();
    const holds = (): void => {
      const b = draws.at(-1)?.bounds as WorldRect;
      const v = k.editor.getViewport();
      expect(b.x).toBeLessThanOrEqual(v.x);
      expect(b.x + b.width).toBeGreaterThanOrEqual(v.x + 1000);
    };
    expect(draws.length).toBe(n + 1);
    holds();
    // 옮긴 만큼은 지금 지도의 배율로 잰다. 지도가 넓어지면 같은 거리로 더 멀리 간다
    let before = center().x;
    const widths: number[] = [];
    for (const x of [216, 236, 256]) {
      const b = draws.at(-1)?.bounds as WorldRect;
      send('pointermove', x, 70);
      const scale = Math.min(192 / b.width, 132 / b.height);
      expect(center().x - before).toBeCloseTo(20 / scale, 6);
      before = center().x;
      await k.frame();
      holds();
      widths.push((draws.at(-1)?.bounds as WorldRect).width);
    }
    expect(widths[1]).toBeGreaterThan(widths[0] as number);
    expect(widths[2]).toBeGreaterThan(widths[1] as number);
    // 누른 채 멈추면 저절로 흘러가지 않는다
    const count = draws.length;
    await k.frame();
    await k.frame();
    expect(center().x).toBe(before);
    expect(draws.length).toBe(count);
    // 끝내도 지도가 튀지 않고, 뒤따른 사건은 아무것도 하지 않는다
    send('pointercancel', 256, 70);
    send('pointerup', 256, 70);
    send('lostpointercapture', 256, 70);
    send('pointermove', 300, 70);
    await k.frame();
    expect(center().x).toBe(before);
    expect(draws.length).toBe(count);
  });

  it('끄는 동안 지도는 스크롤로 옮길 때처럼 여러 프레임에 걸쳐 따라간다', async () => {
    let t = 0;
    vi.spyOn(globalThis.performance, 'now').mockImplementation(() => (t += 16));
    const { k, draws, send } = minimapKit(box(0, 0, 800, 600), false);
    const n = draws.length;
    send('pointerdown', 196, 70);
    send('pointermove', 260, 70);
    await k.frame();
    const first = draws.at(-1)?.bounds as WorldRect;
    expect(draws.length).toBe(n + 1);
    for (let i = 0; i < 5; i++) await k.frame();
    expect(draws.length).toBe(n + 6);
    expect((draws.at(-1)?.bounds as WorldRect).width).toBeGreaterThan(first.width);
  });

  it('다른 포인터·오른쪽 버튼은 따르지 않고, UI를 떼면 누르는 중이어도 더는 부르지 않는다', () => {
    const { k, draws, send } = minimapKit();
    send('pointerdown', 50, 50, { button: 2 });
    expect(k.calls.filter((c) => c.name === 'setViewport')).toHaveLength(0);
    send('pointerdown', 50, 50);
    const moves = k.calls.filter((c) => c.name === 'setViewport').length;
    send('pointerdown', 80, 50, { pointerId: 2 });
    send('pointermove', 80, 50, { pointerId: 2 });
    send('pointerup', 80, 50, { pointerId: 2 });
    expect(k.calls.filter((c) => c.name === 'setViewport')).toHaveLength(moves);
    const frame = k.part('minimap');
    k.ui.destroy();
    const n = draws.length;
    send('pointermove', 60, 50, {}, frame);
    send('pointerup', 60, 50, {}, frame);
    expect(k.calls.filter((c) => c.name === 'setViewport')).toHaveLength(moves);
    expect(draws.length).toBe(n);
  });

  it('내용으로 돌아가기: 화면이 내용과 안 겹치면 보이고, 누르면 fitAll 한 번(초점·지도 누르기 없음)', async () => {
    const { k, frame, fitAllCount } = minimapKit();
    const button = frame.querySelector<HTMLButtonElement>('[data-erd-back-to-content]');
    expect(button).not.toBeNull();
    expect(button?.hidden).toBe(true);
    expect(button?.tabIndex).toBe(-1);
    k.editor.setViewport({ x: 50000, y: 50000, zoom: 1 });
    await k.frame();
    expect(button?.hidden).toBe(false);
    const before = k.calls.filter((c) => c.name === 'setViewport').length;
    const down = new PointerEvent('pointerdown', {
      bubbles: true,
      cancelable: true,
      button: 0,
      pointerId: 1,
      clientX: 890,
      clientY: 680,
    });
    button?.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    // 지도 누르기가 시작되지 않았다(가운데 옮김 없음)
    expect(k.calls.filter((c) => c.name === 'setViewport')).toHaveLength(before);
    button?.click();
    expect(fitAllCount()).toBe(1);
    await k.frame();
    expect(button?.hidden).toBe(true);
  });

  it('내용이 없으면 단추를 보이지 않는다', async () => {
    const { k, frame } = minimapKit(null);
    k.editor.setViewport({ x: 50000, y: 50000, zoom: 1 });
    await k.frame();
    expect(frame.querySelector<HTMLButtonElement>('[data-erd-back-to-content]')?.hidden).toBe(true);
  });
});

/** 렌즈가 보이는지(fit을 받은 뒤) */
function k0(frame: HTMLElement): boolean {
  return (frame.querySelector('[data-erd-indicator]') as HTMLElement).hidden === false;
}
