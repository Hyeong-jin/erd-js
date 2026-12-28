// 위치 없는 덩어리를 놓는 쪽 (SPEC-LAYOUT-001 AC-LAY-008, REQ-LAY-008, design.md §3.1 D-6).
// 있는 테이블 상자 아래(왼쪽 맞춤) 또는 오른쪽(위쪽 맞춤)에 80 px 띄워, 전체 상자 비 거리가 작은 쪽에 놓는다. 같으면 아래.
import { describe, expect, it } from 'vitest';
import { layoutPending } from '../../src/layout/index.js';
import type { LayoutInput } from '../../src/layout/index.js';
import { countOverlaps } from '../support/layout-metrics.js';

interface Spec {
  readonly id: string;
  readonly w: number;
  readonly h: number;
  /** 위치. 없으면 위치 없는 테이블 */
  readonly at?: readonly [number, number];
}

function scene(
  tables: readonly Spec[],
  edges: ReadonlyArray<readonly [string, string]> = [],
): { input: LayoutInput; positions: Float64Array; pending: number[] } {
  const ids = tables.map((t) => t.id);
  const positions = new Float64Array(2 * tables.length).fill(NaN);
  const pending: number[] = [];
  tables.forEach((t, i) => {
    if (t.at) {
      positions[2 * i] = t.at[0];
      positions[2 * i + 1] = t.at[1];
    } else pending.push(i);
  });
  return {
    input: {
      ids,
      width: Float64Array.from(tables, (t) => t.w),
      height: Float64Array.from(tables, (t) => t.h),
      edgeParent: Int32Array.from(edges, ([p]) => ids.indexOf(p)),
      edgeChild: Int32Array.from(edges, ([, c]) => ids.indexOf(c)),
    },
    positions,
    pending,
  };
}

/** 새로 놓은 테이블들의 왼쪽 위 */
function newCorner(
  positions: ArrayLike<number>,
  pending: readonly number[],
): { left: number; top: number } {
  return {
    left: Math.min(...pending.map((i) => positions[2 * i] as number)),
    top: Math.min(...pending.map((i) => positions[2 * i + 1] as number)),
  };
}

const newTables: Spec[] = [
  { id: 'n1', w: 120, h: 50 },
  { id: 'n2', w: 120, h: 50 },
];

describe('위치 없는 덩어리를 놓는 쪽 (AC-LAY-008)', () => {
  it('(a) 가로로 넓은 띠(1,600×200) 옆에는 아래에 왼쪽 맞춤으로 놓는다', () => {
    const band: Spec[] = [0, 410, 820, 1230].map((x, k) => ({
      id: `b${k}`,
      w: 370,
      h: 200,
      at: [x, 0] as const,
    }));
    const { input, positions, pending } = scene([...band, ...newTables], [['n1', 'n2']]);
    const result = layoutPending(input, pending, positions);
    expect(newCorner(result.positions, pending)).toEqual({ left: 0, top: 280 });
    expect(countOverlaps(result.positions, input)).toBe(0);
  });

  it('(b) 세로로 긴 기둥(200×1,600) 옆에는 오른쪽에 위쪽 맞춤으로 놓는다', () => {
    const column: Spec[] = [0, 410, 820, 1230].map((y, k) => ({
      id: `c${k}`,
      w: 200,
      h: 370,
      at: [0, y] as const,
    }));
    const { input, positions, pending } = scene([...column, ...newTables], [['n1', 'n2']]);
    const result = layoutPending(input, pending, positions);
    expect(newCorner(result.positions, pending)).toEqual({ left: 280, top: 0 });
    expect(countOverlaps(result.positions, input)).toBe(0);
  });

  it('(c) 두 쪽 비 거리가 같으면 아래에 놓는다', () => {
    // T = 1.4(D4 조정). 아래: 140×250(비 0.56, 거리 2.5), 오른쪽: 350×100(비 3.5, 거리 2.5)
    const { input, positions, pending } = scene([
      { id: 'p', w: 130, h: 70, at: [0, 0] },
      { id: 'n', w: 140, h: 100 },
    ]);
    const result = layoutPending(input, pending, positions);
    expect(newCorner(result.positions, pending)).toEqual({ left: 0, top: 150 });
    expect(countOverlaps(result.positions, input)).toBe(0);
  });

  it('있는 테이블 상자가 원점이 아니어도 그 상자 기준으로 놓는다', () => {
    const column: Spec[] = [100, 510].map((y, k) => ({
      id: `c${k}`,
      w: 200,
      h: 370,
      at: [-50, y] as const,
    }));
    const { input, positions, pending } = scene([...column, ...newTables]);
    const result = layoutPending(input, pending, positions);
    expect(newCorner(result.positions, pending)).toEqual({ left: 230, top: 100 });
    expect(countOverlaps(result.positions, input)).toBe(0);
  });
});
