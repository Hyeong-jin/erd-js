import { describe, expect, it } from 'vitest';
import { GUIDE_SNAP_PX, computeSnap } from '../../src/interaction/guides.js';

// T-038 정렬 보조선 (design.md §6.1, REQ-ENG-013): 다른 테이블의 왼쪽·가운데·오른쪽·위·가운데·아래와
// 화면 4px 이내면 보조선을 표시하고 붙인다. 비교 대상은 넘겨받은 사각형(호출하는 쪽이 화면에 보이는 테이블로 한정).

const tol = GUIDE_SNAP_PX; // 배율 1에서 월드 4

describe('정렬 보조선과 붙이기', () => {
  it('왼쪽 가장자리가 4px 이내면 붙이고 그 x에 세로 보조선 하나를 둔다', () => {
    const moving = { x: 103, y: 300, w: 50, h: 40 };
    const other = { x: 100, y: 0, w: 80, h: 60 };
    const snap = computeSnap(moving, [other], tol);
    expect(snap.dx).toBe(-3);
    expect(snap.dy).toBe(0);
    expect(snap.x).toEqual({ at: 100, stop: 0 });
    expect(snap.y).toBeNull();
    expect(snap.guides).toEqual([{ axis: 'x', at: 100, from: 0, to: 340 }]);
  });

  it('4px를 넘으면 붙이지 않고 보조선도 없다', () => {
    const snap = computeSnap(
      { x: 104.5, y: 300, w: 50, h: 40 },
      [{ x: 100, y: 0, w: 80, h: 60 }],
      tol,
    );
    expect(snap).toEqual({ dx: 0, dy: 0, x: null, y: null, guides: [] });
  });

  it('정확히 4px이면 붙인다(경계 포함)', () => {
    const snap = computeSnap(
      { x: 104, y: 300, w: 50, h: 40 },
      [{ x: 100, y: 0, w: 80, h: 60 }],
      tol,
    );
    expect(snap.dx).toBe(-4);
  });

  it('가운데·오른쪽, 위·가운데·아래도 비교하고 가장 가까운 것에 붙인다', () => {
    // 움직이는 상자 가운데 x = 152, 다른 상자 가운데 x = 150 → dx -2
    // 움직이는 상자 아래 = 541, 다른 상자 위 = 540 → dy -1
    const snap = computeSnap(
      { x: 127, y: 501, w: 50, h: 40 },
      [{ x: 110, y: 540, w: 80, h: 30 }],
      tol,
    );
    expect(snap.dx).toBe(-2);
    expect(snap.dy).toBe(-1);
    expect(snap.guides.map((g) => [g.axis, g.at])).toEqual([
      ['x', 150],
      ['y', 540],
    ]);
  });

  it('여러 대상 중 가장 가까운 것을 고르고, 그 좌표에 맞는 모든 대상을 보조선 길이에 넣는다', () => {
    const others = [
      { x: 96, y: 0, w: 10, h: 10 },
      { x: 101, y: 1000, w: 10, h: 10 },
      { x: 101, y: -500, w: 30, h: 10 },
    ];
    const snap = computeSnap({ x: 102, y: 200, w: 20, h: 20 }, others, tol);
    expect(snap.dx).toBe(-1);
    // 붙인 뒤 상자 [101, 121](가운데 111): 왼쪽 101은 세 대상과, 가운데 111은 둘째 대상 오른쪽과 맞는다
    expect(snap.guides).toEqual([
      { axis: 'x', at: 101, from: -500, to: 1010 },
      { axis: 'x', at: 111, from: 200, to: 1010 },
    ]);
  });

  it('배율이 낮으면(월드 허용 거리가 크면) 더 멀리서도 붙는다', () => {
    const moving = { x: 110, y: 0, w: 10, h: 10 };
    const other = { x: 50, y: 500, w: 50, h: 10 };
    expect(computeSnap(moving, [other], tol).dx).toBe(0);
    expect(computeSnap(moving, [other], tol / 0.25).dx).toBe(-10);
  });

  it('붙인 뒤 맞춰진 좌표가 여럿이면(왼쪽은 A의 왼쪽, 오른쪽은 B의 오른쪽) 보조선을 좌표마다 하나씩 둔다', () => {
    // 움직이는 상자 [3, 103](가운데 53), A [50, 100], B [0, 30] → dx -3에서 왼쪽 0(B 왼쪽), 가운데 50(A 왼쪽), 오른쪽 100(A 오른쪽)이 맞는다
    const snap = computeSnap(
      { x: 3, y: 200, w: 100, h: 20 },
      [
        { x: 50, y: 500, w: 50, h: 10 },
        { x: 0, y: 0, w: 30, h: 10 },
      ],
      tol,
    );
    expect(snap.dx).toBe(-3);
    expect(snap.guides).toEqual([
      { axis: 'x', at: 0, from: 0, to: 220 },
      { axis: 'x', at: 50, from: 200, to: 510 },
      { axis: 'x', at: 100, from: 200, to: 510 },
    ]);
  });

  it('대상이 없으면 그대로', () => {
    expect(computeSnap({ x: 0, y: 0, w: 1, h: 1 }, [], tol)).toEqual({
      dx: 0,
      dy: 0,
      x: null,
      y: null,
      guides: [],
    });
  });
});
