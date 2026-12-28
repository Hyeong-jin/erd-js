import { describe, expect, it } from 'vitest';
import { facingSide, loopSide, routeFacing, routeLoop } from '../../src/render/edges/route.js';
import { laneBase } from '../../src/render/notation.js';
import { s0Schema, setupInteraction } from '../support/rel-m2.js';

// SPEC-REL-001 M2 작업 2 (REQ-REL-012, design.md §9.3, AC-REL-012): 미리보기 월드 시작점, 순수 경로 미리보기, 자동 패닝.
// 화면 상태 x = y = -100, 배율 1 → 화면 좌표 = 월드 좌표 + 100. 캔버스 1600 × 900. p1(0, 0), c(0, 300)

type M = ReturnType<typeof setupInteraction>;

/** p1 오른쪽 손잡이를 누르고 문턱을 넘겨 빈 곳으로 끈 상태 */
function startFromP1(m: M) {
  const start = m.grab('p1');
  m.ui.pointerDown(m.p(start));
  m.ui.pointerMove(m.p({ x: start.x + 200, y: start.y + 20 }));
  return start;
}

/** 원본 p1.id 행에서 c의 row번째 행까지 순수 경로 함수 결과(통로 = 부모 옆면 ± laneBase, ㄷ자는 더 튀어나온 옆면 바깥) */
function expectedRoute(m: M, row: number) {
  const p = m.rect('p1');
  const c = m.rect('c');
  const py = m.rowY('p1', 0);
  const cy = m.rowY('c', row);
  const base = laneBase(m.data.view.notation);
  const facing = facingSide(p, c);
  if (facing === null) {
    const side = loopSide(p, c);
    const lane = side === 1 ? Math.max(p.x + p.w, c.x + c.w) + base : Math.min(p.x, c.x) - base;
    return routeLoop(p, c, py, cy, side, lane).segments;
  }
  const px = facing === 1 ? p.x + p.w : p.x;
  const cx = facing === 1 ? c.x : c.x + c.w;
  return routeFacing(p, c, py, cy, facing, px + facing * Math.min(base, Math.abs(cx - px) / 2))
    .segments;
}

describe('AC-REL-012 미리보기', () => {
  it('(1) 스냅 대상이 그대로인 30번 움직임은 경로를 다시 계산하지 않고, (2) 스냅 대상이 바뀌면 정확히 1번 계산해 순수 경로 함수 결과와 같다', () => {
    const m = setupInteraction(s0Schema());
    startFromP1(m);
    const cId = m.rowPoint('c', 1, 40);
    m.ui.pointerMove(m.p(cId));
    const at = m.ui.connectPreview?.routeCount ?? -1;
    for (let k = 0; k < 30; k++)
      m.ui.pointerMove(m.p({ x: cId.x + (k % 7), y: cId.y + (k % 5) - 2 }));
    expect(m.ui.connectDrop?.columnId).toBe('c.id');
    expect(m.ui.connectPreview?.routeCount).toBe(at);
    expect(m.ui.connectPreview?.segments).toEqual(expectedRoute(m, 1));
    m.ui.pointerMove(m.p(m.rowPoint('c', 0, 40)));
    expect(m.ui.connectPreview?.routeCount).toBe(at + 1);
    const segments = m.ui.connectPreview?.segments ?? [];
    expect(segments).toEqual(expectedRoute(m, 0));
    expect(segments.length).toBeLessThanOrEqual(3);
  });

  it('(3) 스냅 대상이 없으면 움직일 때마다 다시 계산한다(10번 → 정확히 10), 모양은 원본 행 도킹 점에서 포인터까지 ㄱ자', () => {
    const m = setupInteraction(s0Schema());
    startFromP1(m);
    const at = m.ui.connectPreview?.routeCount ?? -1;
    for (let k = 0; k < 10; k++) m.ui.pointerMove(m.p(m.s(900 + k * 3, 700 + k)));
    expect(m.ui.connectPreview?.routeCount).toBe(at + 10);
    const p = m.rect('p1');
    const y = m.rowY('p1', 0);
    expect(m.ui.connectPreview?.segments).toEqual([
      [p.x + p.w, y, 927, y],
      [927, y, 927, 709],
    ]);
  });

  it('(4) 휠로 두 배 확대해도 미리보기 첫 점(월드)은 원본 행 도킹 점이다(시작점 어긋남 재현)', () => {
    const m = setupInteraction(s0Schema());
    startFromP1(m);
    const pointer = m.s(900, 700);
    m.ui.pointerMove(m.p(pointer));
    m.ui.wheel({
      x: 200,
      y: 150,
      deltaY: -Math.log(2) / 0.002,
      deltaMode: 0,
      ctrlKey: false,
      metaKey: true,
    });
    expect(m.viewport().zoom).toBeCloseTo(2, 6);
    const p = m.rect('p1');
    const y = m.rowY('p1', 0);
    // 그리는 오버레이의 첫 가로 사각형이 원본 행 높이에 있다(전에는 누른 화면 점을 프레임마다 월드로 바꿔 확대하면 어긋났다)
    const zoom = m.viewport().zoom;
    const rects = m.ui.overlay(zoom);
    const horizontal = rects.find((r) => r.w > r.h);
    expect((horizontal?.y ?? 0) + (horizontal?.h ?? 0) / 2).toBeCloseTo(y, 2);
    const first = m.ui.connectPreview?.segments[0];
    expect(first?.[0]).toBeCloseTo(p.x + p.w, 2);
    expect(first?.[1]).toBeCloseTo(y, 2);
  });

  it('(5) 포인터가 캔버스 가장자리 띠(24 CSS px)에 머물면 프레임마다 그 방향으로 보기가 움직이고 첫 점은 원본 행에 붙어 있다', () => {
    const m = setupInteraction(s0Schema());
    startFromP1(m);
    m.data.drainRewritten();
    const v0 = m.viewport();
    m.ui.pointerMove(m.p({ x: 1600 - 6, y: 450 }));
    let t = 1000;
    expect(m.ui.autoPan(t)).toBe(true);
    for (let k = 0; k < 60; k++) m.ui.autoPan((t += 1000 / 60));
    const v1 = m.viewport();
    expect(v1.x).toBeGreaterThan(v0.x);
    expect(v1.y).toBe(v0.y);
    const p = m.rect('p1');
    expect(m.ui.connectPreview?.segments[0]?.[0]).toBeCloseTo(p.x + p.w, 6);
    expect(m.ui.connectPreview?.segments[0]?.[1]).toBeCloseTo(m.rowY('p1', 0), 6);
    // 드래그 중 다른 관계의 렌더 데이터 쓰기 0
    expect(m.data.drainRewritten()).toEqual([]);
    // 띠 밖이면 멈춘다
    m.ui.pointerMove(m.p({ x: 800, y: 450 }));
    expect(m.ui.autoPan((t += 16))).toBe(false);
    m.ui.cancel();
    expect(m.ui.connectPreview).toBeNull();
    expect(m.ui.autoPan(t + 16)).toBe(false);
  });
});
