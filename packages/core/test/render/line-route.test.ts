// SPEC-CANVAS-001 K30(2026-12-10 사용자 결정): 선 모양(route) — 직선·꺾은선(elbow)·곡선(curve). 길은 두 끝에서만 나온다(꺾는 점을 저장하지 않음).
// 꺾은선: 붙은 끝은 붙은 변의 바깥 법선으로 12 월드 px 나간 뒤 직교로 꺾고(L 하나 또는 가운데를 지나는 Z), 자유 끝은 |dx|·|dy| 큰 축으로 나간다.
// 곡선: 3차 베지에, 조절점은 끝마다 바깥 법선으로 0.4 × 현 길이(24~240). 자유 끝의 법선은 다른 끝 쪽.
// 화살촉 방향·끝 자르기는 현이 아니라 길의 첫·끝 토막 방향, 누르기 판정은 실제 길(곡선은 24 토막), 경계는 길의 경계다
import { describe, expect, it } from 'vitest';
import {
  CURVE_SEGMENTS,
  ELBOW_STUB,
  distanceToPath,
  linePath,
  lineSegment,
  pathBounds,
  type LinePath,
  type Point,
  type TargetBox,
} from '../../src/render/canvas-geometry.js';
import type { CanvasLineObject, CanvasObject, Schema } from '../../src/model/types.js';
import {
  ARROW_CODE,
  CANVAS_DASHED,
  CANVAS_STRIDE,
  LINE_JOIN_END,
  LINE_JOIN_START,
  SEGMENT_CODE,
  createCanvasScene,
} from '../../src/render/render-data/canvas-objects.js';
import { LIGHT_THEME } from '../../src/render/theme.js';

const box = (
  x: number,
  y: number,
  w = 100,
  h = 60,
  shape: TargetBox['shape'] = 'rect',
): TargetBox => ({ x, y, w, h, shape });
const boxes: Record<string, TargetBox> = {
  a: box(0, 0),
  b: box(300, 200),
  c: box(300, 0),
  d: box(0, 300),
  e: box(300, 150, 120, 80, 'ellipse'),
};
const boxOf = (id: string): TargetBox | null => boxes[id] ?? null;
const line = (
  from: CanvasLineObject['from'],
  to: CanvasLineObject['to'],
  route?: CanvasLineObject['route'],
) => ({
  from,
  to,
  ...(route ? { route } : {}),
});
const must = (p: LinePath | null): LinePath => {
  if (!p) throw new Error('no path');
  return p;
};
const unit = (p: Point, q: Point): Point => {
  const l = Math.hypot(q.x - p.x, q.y - p.y);
  return { x: (q.x - p.x) / l, y: (q.y - p.y) / l };
};
const first = (p: LinePath): [Point, Point] => [p.points[0] as Point, p.points[1] as Point];
const last = (p: LinePath): [Point, Point] => [
  p.points[p.points.length - 2] as Point,
  p.points[p.points.length - 1] as Point,
];

describe('linePath — 직선(기본)', () => {
  it('route 없음은 예전 직선 토막과 같은 두 점이고 lineSegment와 끝점이 같다', () => {
    const p = must(linePath(line({ ref: 'a' }, { ref: 'b' }), boxOf));
    expect(p.points).toHaveLength(2);
    const s = lineSegment(line({ ref: 'a' }, { ref: 'b' }), boxOf);
    expect(s).toEqual({
      x0: p.points[0]?.x,
      y0: p.points[0]?.y,
      x1: p.points[1]?.x,
      y1: p.points[1]?.y,
    });
  });
});

describe('linePath — 꺾은선', () => {
  const cases: [string, CanvasLineObject['from'], CanvasLineObject['to']][] = [
    ['붙음→붙음(대각)', { ref: 'a' }, { ref: 'b' }],
    ['붙음→붙음(가로 나란)', { ref: 'a' }, { ref: 'c' }],
    ['붙음→붙음(세로 나란)', { ref: 'a' }, { ref: 'd' }],
    ['붙음→자유', { ref: 'a' }, { x: 400, y: 500 }],
    ['자유→붙음', { x: 600, y: -100 }, { ref: 'b' }],
    ['자유→자유', { x: 0, y: 0 }, { x: 200, y: 90 }],
    ['붙음→타원', { ref: 'a' }, { ref: 'e' }],
  ];
  for (const [name, from, to] of cases) {
    it(`${name}: 모든 토막이 가로나 세로(직교)이고 꺾임은 3 이하`, () => {
      const p = must(linePath(line(from, to, 'elbow'), boxOf));
      expect(p.points.length).toBeGreaterThanOrEqual(2);
      expect(p.points.length).toBeLessThanOrEqual(6);
      for (let i = 1; i < p.points.length; i++) {
        const a = p.points[i - 1] as Point;
        const b = p.points[i] as Point;
        expect(Math.abs(a.x - b.x) < 1e-9 || Math.abs(a.y - b.y) < 1e-9, `${i}`).toBe(true);
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(0);
      }
    });
  }

  it('붙은 끝: 붙은 변 가운데에서 바깥 법선으로 12 이상 곧게 나간다(변을 따라 달리지 않는다)', () => {
    const q = must(linePath(line({ ref: 'a' }, { ref: 'b' }, 'elbow'), boxOf));
    const [s0, s1] = first(q);
    // 변 고르기는 대상 크기로 나눈 방향: a(0,0,100,60) 가운데에서 b 가운데로 (300, 200) → 300/50 < 200/30 이라 아래 변 가운데 (50, 60)
    expect(s0).toEqual({ x: 50, y: 60 });
    expect(s1.x).toBe(50);
    expect(s1.y - s0.y).toBeGreaterThanOrEqual(ELBOW_STUB);
    const [e0, e1] = last(q);
    // b(300,200,100,60)의 위 변 가운데 (350, 200)으로 들어온다
    expect(e1).toEqual({ x: 350, y: 200 });
    expect(e0.x).toBe(350);
    expect(e1.y - e0.y).toBeGreaterThanOrEqual(ELBOW_STUB);
  });

  it('화살촉 방향은 첫·끝 토막 방향(현이 아니다)', () => {
    const q = must(linePath(line({ ref: 'a' }, { ref: 'b' }, 'elbow'), boxOf));
    expect(q.startDir).toEqual({ x: 0, y: 1 });
    expect(q.endDir).toEqual({ x: 0, y: 1 });
    const h = must(linePath(line({ ref: 'a' }, { ref: 'c' }, 'elbow'), boxOf));
    expect(h.startDir).toEqual({ x: 1, y: 0 });
    expect(h.endDir).toEqual({ x: 1, y: 0 });
    expect(h.points).toEqual([
      { x: 100, y: 30 },
      { x: 300, y: 30 },
    ]);
  });

  it('자유 끝은 |dx|·|dy| 큰 축으로 나가고, 같은 축 두 끝은 가운데를 지나는 Z', () => {
    const q = must(linePath(line({ x: 0, y: 0 }, { x: 200, y: 90 }, 'elbow'), boxOf));
    expect(q.points).toEqual([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 90 },
      { x: 200, y: 90 },
    ]);
    const tall = must(linePath(line({ x: 0, y: 0 }, { x: 40, y: 300 }, 'elbow'), boxOf));
    expect(tall.startDir).toEqual({ x: 0, y: 1 });
  });

  it('lineSegment의 끝점은 꺾은선 길의 끝점(끝 손잡이·떼어 낸 끝이 그린 자리)', () => {
    const q = must(linePath(line({ ref: 'a' }, { ref: 'b' }, 'elbow'), boxOf));
    const s = lineSegment(line({ ref: 'a' }, { ref: 'b' }, 'elbow'), boxOf);
    expect(s).toEqual({ x0: 50, y0: 60, x1: 350, y1: 200 });
    expect(q.points[0]).toEqual({ x: 50, y: 60 });
  });
});

describe('linePath — 곡선', () => {
  it(`${CURVE_SEGMENTS} 토막으로 나누고, 끝 접선은 끝 법선(붙은 끝)·다른 끝 쪽(자유 끝)`, () => {
    const q = must(linePath(line({ ref: 'a' }, { ref: 'b' }, 'curve'), boxOf));
    expect(q.points).toHaveLength(CURVE_SEGMENTS + 1);
    expect(q.points[0]).toEqual({ x: 50, y: 60 });
    expect(q.points[CURVE_SEGMENTS]).toEqual({ x: 350, y: 200 });
    expect(q.startDir).toEqual({ x: 0, y: 1 });
    expect(q.endDir).toEqual({ x: 0, y: 1 });
    // 첫·끝 토막 방향이 끝 접선에 가깝다(현 방향 (300, 140)과는 다르다)
    const d0 = unit(...first(q));
    const d1 = unit(...last(q));
    expect(d0.y).toBeGreaterThan(0.9);
    expect(d1.y).toBeGreaterThan(0.9);
  });

  it('조절점 거리 0.4 × 현(24~240): 가까운 두 끝도 곡선이 휘고, 먼 두 끝은 240에서 멈춘다', () => {
    const near = must(linePath(line({ ref: 'a' }, { x: 140, y: 120 }, 'curve'), boxOf));
    // 붙은 끝 (50, 60)에서 아래로 나가므로 둘째 점은 첫 점보다 아래, 거의 같은 x
    expect((near.points[1] as Point).y).toBeGreaterThan(60);
    expect(unit(near.points[0] as Point, near.points[1] as Point).y).toBeGreaterThan(0.9);
    const far = must(linePath(line({ ref: 'a' }, { x: 3000, y: 30 }, 'curve'), boxOf));
    // 곧은 현 위라 모든 점이 y = 30
    for (const pt of far.points) expect(pt.y).toBeCloseTo(30, 9);
  });

  it('곡선 누르기: 길 위 점은 가깝고, 현 가운데(길에서 먼 점)는 멀다', () => {
    const q = must(linePath(line({ ref: 'a' }, { ref: 'b' }, 'curve'), boxOf));
    const mid = q.points[CURVE_SEGMENTS / 2] as Point;
    expect(distanceToPath(q, mid.x + 1, mid.y)).toBeLessThan(6);
    // 현 위 1/4 점((50,60) → (350,200))
    const chord = { x: 50 + 0.25 * 300, y: 60 + 0.25 * 140 };
    expect(distanceToPath(q, chord.x, chord.y)).toBeGreaterThan(6);
  });
});

describe('누르기 판정·경계', () => {
  it('꺾은선: 꺾인 모서리 근처는 가깝고, 현 위 점은 멀다', () => {
    const q = must(linePath(line({ x: 0, y: 0 }, { x: 200, y: 90 }, 'elbow'), boxOf));
    expect(distanceToPath(q, 100, 45)).toBe(0);
    expect(distanceToPath(q, 103, 60)).toBe(3);
    // 현 (0,0)→(200,90) 위의 (50, 22.5)는 길에서 멀다
    expect(distanceToPath(q, 50, 22.5)).toBeGreaterThan(6);
  });

  it('경계 상자는 길의 모든 점을 담는다(곡선은 현의 상자보다 넓을 수 있다)', () => {
    const q = must(linePath(line({ ref: 'a' }, { ref: 'd' }, 'curve'), boxOf));
    const b = pathBounds(q);
    for (const pt of q.points) {
      expect(pt.x).toBeGreaterThanOrEqual(b.x - 1e-9);
      expect(pt.x).toBeLessThanOrEqual(b.x + b.w + 1e-9);
      expect(pt.y).toBeGreaterThanOrEqual(b.y - 1e-9);
      expect(pt.y).toBeLessThanOrEqual(b.y + b.h + 1e-9);
    }
    const z = must(linePath(line({ x: 0, y: 0 }, { x: 200, y: 90 }, 'elbow'), boxOf));
    expect(pathBounds(z)).toEqual({ x: 0, y: 0, w: 200, h: 90 });
  });
});

describe('그리기 인스턴스(렌더 데이터)', () => {
  const schemaOf = (objects: CanvasObject[]): Schema => ({
    version: 1,
    tables: [],
    relationships: [],
    groups: [],
    subjectAreas: [],
    canvasObjects: objects,
    view: { names: 'logical', notation: 'ie' },
  });
  const scene = (o: CanvasLineObject) => {
    const s = createCanvasScene();
    s.update(schemaOf([o]), null, LIGHT_THEME);
    const at = (k: number) => [...s.front.subarray(k * CANVAS_STRIDE, (k + 1) * CANVAS_STRIDE)];
    return { s, at };
  };

  it('직선: 토막 1 + 화살촉 1, 길 자리(채움 칸 뒤 둘)는 0, 이음 비트 없음(예전 인스턴스와 같다)', () => {
    const { s, at } = scene({
      id: 'l',
      kind: 'line',
      from: { x: 0, y: 0 },
      to: { x: 100, y: 0 },
      dashed: true,
    });
    expect(s.frontCount).toBe(2);
    // 끝 줄임 = 0.8 × 화살촉 길이(8 + 2 × 1)
    expect(at(0).slice(0, 8)).toEqual([0, 0, 100, 0, 0, 8, 0, 0]);
    expect(at(0)[12]).toBe(SEGMENT_CODE);
    expect(at(0)[13]).toBe(CANVAS_DASHED);
    expect(at(1).slice(0, 4)).toEqual([100, 0, 1, 0]);
  });

  it('꺾은선: 토막마다 인스턴스, 길 처음·끝까지 길이와 이음 비트, 화살촉은 끝 토막 방향', () => {
    const { s, at } = scene({
      id: 'l',
      kind: 'line',
      from: { x: 0, y: 0 },
      to: { x: 200, y: 90 },
      route: 'elbow',
      arrow: 'both',
      dashed: true,
    });
    // (0,0)→(100,0)→(100,90)→(200,90): 토막 3 + 화살촉 2
    expect(s.frontCount).toBe(5);
    expect(at(0).slice(6, 8)).toEqual([0, 190]);
    expect(at(1).slice(6, 8)).toEqual([100, 100]);
    expect(at(2).slice(6, 8)).toEqual([190, 0]);
    expect(at(0)[13]).toBe(CANVAS_DASHED | LINE_JOIN_END);
    expect(at(1)[13]).toBe(CANVAS_DASHED | LINE_JOIN_START | LINE_JOIN_END);
    expect(at(2)[13]).toBe(CANVAS_DASHED | LINE_JOIN_START);
    expect(at(3)[12]).toBe(ARROW_CODE);
    expect(
      at(3)
        .slice(0, 4)
        .map((v) => v + 0),
    ).toEqual([0, 0, -1, 0]);
    expect(at(4).slice(0, 4)).toEqual([200, 90, 1, 0]);
    expect(s.items[0]).toMatchObject({ x: 0, y: 0, w: 200, h: 90 });
  });

  it(`곡선: ${CURVE_SEGMENTS} 토막 + 화살촉(끝 접선 방향)`, () => {
    const { s, at } = scene({
      id: 'l',
      kind: 'line',
      from: { x: 0, y: 0 },
      to: { x: 300, y: 200 },
      route: 'curve',
    });
    expect(s.frontCount).toBe(CURVE_SEGMENTS + 1);
    const arrow = at(CURVE_SEGMENTS);
    expect(arrow[12]).toBe(ARROW_CODE);
    // 자유 끝 곡선은 두 법선이 서로를 향해 곧은 선과 같은 방향
    expect(arrow[2]).toBeCloseTo(300 / Math.hypot(300, 200), 6);
    expect(arrow[3]).toBeCloseTo(200 / Math.hypot(300, 200), 6);
  });
});
