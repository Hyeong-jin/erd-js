// SPEC-CANVAS-001 M6 선 끝 경계 점 시험 (design.md §3·§5, AC-CAN-023 (1)(2)).
// 붙은 끝은 대상 가운데에서 다른 끝을 향한 반직선과 외곽선이 만나는 점이다. 외곽선 식은 셰이더와 같다.
import { describe, expect, it } from 'vitest';
import {
  boundaryPoint,
  distanceToSegment,
  lineSegment,
  type TargetBox,
} from '../../src/render/canvas-geometry.js';

const box = (shape: TargetBox['shape'], x = 0, y = 0, w = 100, h = 60): TargetBox => ({
  x,
  y,
  w,
  h,
  shape,
});

/** 점이 가운데-점 반직선 위에 있는가(방향이 toward 쪽) */
function onRay(
  b: TargetBox,
  p: { x: number; y: number },
  toward: { x: number; y: number },
): boolean {
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  const cross = (p.x - cx) * (toward.y - cy) - (p.y - cy) * (toward.x - cx);
  const dot = (p.x - cx) * (toward.x - cx) + (p.y - cy) * (toward.y - cy);
  return Math.abs(cross) < 1e-6 && dot > 0;
}

describe('boundaryPoint', () => {
  it('사각형: 오른쪽·위·모서리 방향', () => {
    expect(boundaryPoint(box('rect'), { x: 500, y: 30 })).toEqual({ x: 100, y: 30 });
    expect(boundaryPoint(box('rect'), { x: 50, y: -400 })).toEqual({ x: 50, y: 0 });
    const p = boundaryPoint(box('rect'), { x: 150, y: 90 });
    expect(p.x).toBeCloseTo(100, 9);
    expect(p.y).toBeCloseTo(60, 9);
  });

  it('타원: 여러 방향에서 타원 식 오차 1/64 이하이고 반직선 위', () => {
    const e = box('ellipse', 300, 0, 100, 60);
    for (let k = 0; k < 24; k++) {
      const ang = (k / 24) * Math.PI * 2 + 0.1;
      const toward = { x: 350 + 300 * Math.cos(ang), y: 30 + 300 * Math.sin(ang) };
      const p = boundaryPoint(e, toward);
      const f = ((p.x - 350) / 50) ** 2 + ((p.y - 30) / 30) ** 2;
      expect(Math.abs(f - 1)).toBeLessThanOrEqual(1 / 64);
      expect(onRay(e, p, toward)).toBe(true);
    }
  });

  it('마름모: |dx|/a + |dy|/b = 1', () => {
    const d = box('diamond');
    for (const toward of [
      { x: 300, y: 30 },
      { x: 70, y: 200 },
      { x: -50, y: -80 },
    ]) {
      const p = boundaryPoint(d, toward);
      expect(Math.abs(p.x - 50) / 50 + Math.abs(p.y - 30) / 30).toBeCloseTo(1, 9);
      expect(onRay(d, p, toward)).toBe(true);
    }
  });

  it('둥근 사각형: 곧은 변은 사각형과 같고 모서리는 반지름 8 호 위', () => {
    const r = box('rounded');
    expect(boundaryPoint(r, { x: 500, y: 30 })).toEqual({ x: 100, y: 30 });
    const p = boundaryPoint(r, { x: 150, y: 90 });
    // 오른쪽 아래 모서리 원 가운데 (92, 52)
    expect(Math.hypot(p.x - 92, p.y - 52)).toBeCloseTo(8, 9);
    expect(p.x).toBeGreaterThan(92);
    expect(p.y).toBeGreaterThan(52);
  });

  it('원통: 옆은 몸통 변, 위·아래는 뚜껑 타원 바깥 호', () => {
    const c = box('cylinder', 0, 0, 100, 100);
    // 뚜껑 높이 = min(15, 16) = 15, 반높이 7.5
    expect(boundaryPoint(c, { x: 500, y: 50 })).toEqual({ x: 100, y: 50 });
    const top = boundaryPoint(c, { x: 50, y: -500 });
    expect(top.x).toBeCloseTo(50, 9);
    expect(top.y).toBeCloseTo(0, 9);
    const bottom = boundaryPoint(c, { x: 50, y: 600 });
    expect(bottom.y).toBeCloseTo(100, 9);
    // 비스듬한 위쪽: 위 뚜껑 타원(가운데 (50, 7.5), 반축 50·7.5) 위
    const p = boundaryPoint(c, { x: 90, y: -300 });
    expect(((p.x - 50) / 50) ** 2 + ((p.y - 7.5) / 7.5) ** 2).toBeCloseTo(1, 6);
    expect(p.y).toBeLessThan(7.5);
  });

  it('가운데를 향하면 가운데', () => {
    expect(boundaryPoint(box('rect'), { x: 50, y: 30 })).toEqual({ x: 50, y: 30 });
  });
});

describe('lineSegment', () => {
  const boxes: Record<string, TargetBox> = {
    s: box('rect', 0, 0, 100, 60),
    e: box('ellipse', 300, 0, 100, 60),
    o: box('rect', 50, 20, 100, 60),
  };
  const boxOf = (id: string): TargetBox | null => boxes[id] ?? null;

  it('붙은 끝 둘: 시작은 s 오른쪽 변, 끝은 e 타원 위', () => {
    const seg = lineSegment({ from: { ref: 's' }, to: { ref: 'e' } }, boxOf);
    expect(seg).toEqual({ x0: 100, y0: 30, x1: 300, y1: 30 });
  });

  it('붙은 끝 하나, 자유 끝 하나: 자유 점을 겨눈다', () => {
    const seg = lineSegment({ from: { ref: 's' }, to: { x: 50, y: 300 } }, boxOf);
    expect(seg).toEqual({ x0: 50, y0: 60, x1: 50, y1: 300 });
  });

  it('겹친 대상은 두 가운데를 잇는다', () => {
    expect(lineSegment({ from: { ref: 's' }, to: { ref: 'o' } }, boxOf)).toEqual({
      x0: 50,
      y0: 30,
      x1: 100,
      y1: 50,
    });
  });

  it('대상을 찾지 못하면 null', () => {
    expect(lineSegment({ from: { ref: 'zz' }, to: { x: 0, y: 0 } }, boxOf)).toBeNull();
  });

  it('선분까지 거리', () => {
    const s = { x0: 0, y0: 0, x1: 100, y1: 0 };
    expect(distanceToSegment(s, 50, 6)).toBe(6);
    expect(distanceToSegment(s, -3, 4)).toBe(5);
  });
});
