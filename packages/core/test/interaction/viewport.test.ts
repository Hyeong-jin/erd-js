import { describe, expect, it } from 'vitest';
import {
  FIT_ANIMATION_MS,
  LINE_HEIGHT_PX,
  boundsOfRects,
  createViewportAnimation,
  panBy,
  screenToWorld,
  wheelZoomFactor,
  worldToScreen,
  zoomAt,
  zoomAroundCenter,
} from '../../src/interaction/viewport.js';
import { MAX_ZOOM, MIN_ZOOM } from '../../src/render/view.js';

// T-035 화면 상태 계산 (design.md §6.2, REQ-ENG-012). 순수 계산.

const v = { x: 100, y: 50, zoom: 2 };

describe('좌표 변환', () => {
  it('화면 ↔ 월드 좌표는 서로 역이다', () => {
    const w = screenToWorld(v, 40, 30);
    expect(w).toEqual({ x: 120, y: 65 });
    expect(worldToScreen(v, w.x, w.y)).toEqual({ x: 40, y: 30 });
  });
});

describe('포인터 기준 확대', () => {
  it('확대해도 포인터 아래 월드 점은 같은 화면 위치에 남는다', () => {
    const before = screenToWorld(v, 300, 200);
    const next = zoomAt(v, 1.5, 300, 200);
    expect(next.zoom).toBeCloseTo(3);
    const after = screenToWorld(next, 300, 200);
    expect(after.x).toBeCloseTo(before.x, 9);
    expect(after.y).toBeCloseTo(before.y, 9);
  });

  it('배율은 0.005~4로 자르고, 잘린 뒤에도 포인터 아래 점을 지킨다', () => {
    const big = zoomAt(v, 100, 10, 10);
    expect(big.zoom).toBe(MAX_ZOOM);
    expect(screenToWorld(big, 10, 10).x).toBeCloseTo(screenToWorld(v, 10, 10).x, 9);
    expect(zoomAt(v, 1e-9, 0, 0).zoom).toBe(MIN_ZOOM);
  });

  it('화면 가운데 기준 확대(zoomBy)는 가운데 월드 점을 지킨다', () => {
    const next = zoomAroundCenter(v, 0.5, 800, 600);
    expect(next.zoom).toBe(1);
    expect(screenToWorld(next, 400, 300)).toEqual(screenToWorld(v, 400, 300));
  });
});

describe('화면 이동', () => {
  it('화면 이동량(CSS px)만큼 내용이 따라 움직인다(월드 원점은 반대로)', () => {
    expect(panBy(v, 20, -10)).toEqual({ x: 90, y: 55, zoom: 2 });
  });
});

describe('휠·핀치 배율', () => {
  it('휠을 아래로(양수 deltaY) 굴리면 축소, 위로 굴리면 확대이고 서로 역이다', () => {
    const out = wheelZoomFactor({ deltaY: 100, deltaMode: 0, ctrlKey: false }, 800);
    const into = wheelZoomFactor({ deltaY: -100, deltaMode: 0, ctrlKey: false }, 800);
    expect(out).toBeLessThan(1);
    expect(into).toBeGreaterThan(1);
    expect(out * into).toBeCloseTo(1, 12);
  });

  it('핀치(ctrl+휠)는 같은 delta에 더 크게 확대한다', () => {
    const wheel = wheelZoomFactor({ deltaY: -10, deltaMode: 0, ctrlKey: false }, 800);
    const pinch = wheelZoomFactor({ deltaY: -10, deltaMode: 0, ctrlKey: true }, 800);
    expect(pinch).toBeGreaterThan(wheel);
  });

  it('줄 단위(deltaMode 1)는 줄 높이, 쪽 단위(deltaMode 2)는 화면 높이를 곱한다', () => {
    const px = wheelZoomFactor({ deltaY: LINE_HEIGHT_PX, deltaMode: 0, ctrlKey: false }, 800);
    expect(wheelZoomFactor({ deltaY: 1, deltaMode: 1, ctrlKey: false }, 800)).toBeCloseTo(px, 12);
    const page = wheelZoomFactor({ deltaY: 800, deltaMode: 0, ctrlKey: false }, 800);
    expect(wheelZoomFactor({ deltaY: 1, deltaMode: 2, ctrlKey: false }, 800)).toBeCloseTo(page, 12);
  });

  it('delta가 0이거나 숫자가 아니면 배율 1', () => {
    expect(wheelZoomFactor({ deltaY: 0, deltaMode: 0, ctrlKey: false }, 800)).toBe(1);
    expect(wheelZoomFactor({ deltaY: Number.NaN, deltaMode: 0, ctrlKey: false }, 800)).toBe(1);
  });
});

describe('경계 상자', () => {
  it('사각형들의 경계 상자, 없으면 null', () => {
    expect(
      boundsOfRects([
        { x: 10, y: 20, w: 5, h: 5 },
        { x: -5, y: 30, w: 10, h: 40 },
      ]),
    ).toEqual({ x: -5, y: 20, w: 20, h: 50 });
    expect(boundsOfRects([])).toBeNull();
  });
});

describe('화면 맞춤 애니메이션', () => {
  const from = { x: 0, y: 0, zoom: 1 };
  const to = { x: 1000, y: 500, zoom: 0.25 };

  it(`시작은 출발 상태, ${FIT_ANIMATION_MS}ms 뒤는 도착 상태이며 끝났다고 알린다`, () => {
    const anim = createViewportAnimation(from, to, 1000, 800, 600);
    expect(anim.at(1000)).toEqual({ viewport: from, done: false });
    expect(anim.at(1000 + FIT_ANIMATION_MS)).toEqual({ viewport: to, done: true });
    expect(anim.at(5000).done).toBe(true);
  });

  it('중간 상태의 배율은 두 배율 사이(로그 보간)이고 화면 가운데는 두 가운데 사이에 있다', () => {
    const anim = createViewportAnimation(from, to, 0, 800, 600);
    const mid = anim.at(FIT_ANIMATION_MS / 2).viewport;
    expect(mid.zoom).toBeLessThan(1);
    expect(mid.zoom).toBeGreaterThan(0.25);
    const c = screenToWorld(mid, 400, 300);
    const c0 = screenToWorld(from, 400, 300);
    const c1 = screenToWorld(to, 400, 300);
    expect(c.x).toBeGreaterThan(c0.x);
    expect(c.x).toBeLessThan(c1.x);
  });
});
