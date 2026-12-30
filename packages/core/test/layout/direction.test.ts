// 방향 고르기 (SPEC-LAYOUT-001 AC-LAY-005·006, REQ-LAY-005·006, design.md §2).
// 기대값은 design.md §2.4 식을 run에서 고른 T = 1.4(D4 조정, progress.md §E.2 M2), 간격 40·80으로 다시 셈한 값이다.
// (a)(c)는 T 1.6과 같고, (b)는 왼쪽→오른쪽 열 한도가 √(259,200/1.4) = 430.3이라 열에 다섯이 들어가 960×410이 된다(방향은 그대로 위→아래).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseErd } from '../../src/formats/erd/parse.js';
import { layoutSchema, layoutTables } from '../../src/layout/index.js';
import type { LayoutInput, LayoutResult } from '../../src/layout/index.js';
import { TARGET_ASPECT } from '../../src/layout/pack.js';
import { countOverlaps } from '../support/layout-metrics.js';
import { steppingClock } from './fixtures.js';

/** 크기가 모두 같은 테이블과 관계 [부모, 자식]으로 입력을 만든다 */
function input(
  ids: readonly string[],
  size: readonly [number, number],
  edges: ReadonlyArray<readonly [string, string]>,
): LayoutInput {
  const at = (id: string): number => ids.indexOf(id);
  return {
    ids,
    width: new Float64Array(ids.length).fill(size[0]),
    height: new Float64Array(ids.length).fill(size[1]),
    edgeParent: Int32Array.from(edges, ([p]) => at(p)),
    edgeChild: Int32Array.from(edges, ([, c]) => at(c)),
  };
}

/** 모든 테이블을 담는 상자의 가로·세로 */
function bounds(layout: LayoutInput, result: LayoutResult): { width: number; height: number } {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (let i = 0; i < layout.ids.length; i++) {
    const x = result.positions[2 * i] as number;
    const y = result.positions[2 * i + 1] as number;
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x + (layout.width[i] as number));
    bottom = Math.max(bottom, y + (layout.height[i] as number));
  }
  return { width: right - left, height: bottom - top };
}

/** 방향 고르기의 비 거리 max(r / T, T / r) (REQ-LAY-005의 T = 공유 상수) */
const distance = (box: { width: number; height: number }): number => {
  const r = box.width / box.height;
  return Math.max(r / TARGET_ASPECT, TARGET_ASPECT / r);
};

// (a) 깊고 좁음: 층 5개 × 2개, 160×182
const deep = input(
  ['p1', 'p2', 'p3', 'p4', 'p5', 'q1', 'q2', 'q3', 'q4', 'q5'],
  [160, 182],
  [
    ['p1', 'p2'],
    ['q1', 'q2'],
    ['p1', 'q2'],
    ['p2', 'p3'],
    ['q2', 'q3'],
    ['p3', 'p4'],
    ['q3', 'q4'],
    ['p4', 'p5'],
    ['q4', 'q5'],
  ],
);
// (b) 얕고 넓음: 부모 1 + 자식 8, 280×50
const wide = input(
  ['r', 'c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8'],
  [280, 50],
  ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8'].map((c) => ['r', c] as const),
);
// (c) 테이블 하나
const single = input(['s'], [160, 182], []);

const xOf = (result: LayoutResult, i: number): number => result.positions[2 * i] as number;
const yOf = (result: LayoutResult, i: number): number => result.positions[2 * i + 1] as number;

describe('방향 고르기 (AC-LAY-005)', () => {
  it('목표 비는 pack.ts의 상수 하나(1.4)이고 줄 감싸기도 그 상수를 가져다 쓴다', () => {
    expect(TARGET_ASPECT).toBe(1.4);
    const layered = readFileSync(new URL('../../src/layout/layered.ts', import.meta.url), 'utf8');
    expect(layered).toMatch(/import \{[^}]*\bTARGET_ASPECT\b[^}]*\} from '\.\/pack\.js'/);
    expect(layered).not.toMatch(/\b1\.[46]\b/);
  });

  it('(a) 깊고 좁은 묶음은 왼쪽→오른쪽(1120×404)을 고르고 부모 왼쪽 변이 자식보다 왼쪽이다', () => {
    const result = layoutTables(deep);
    const record = result.components[0];
    expect(record?.path).toBe('A');
    expect(record?.direction).toBe('right');
    expect(record?.down).toEqual({ width: 360, height: 1230 });
    expect(record?.right).toEqual({ width: 1120, height: 404 });
    expect(bounds(deep, result)).toEqual({ width: 1120, height: 404 });
    for (let e = 0; e < deep.edgeParent.length; e++) {
      expect(xOf(result, deep.edgeParent[e] as number)).toBeLessThan(
        xOf(result, deep.edgeChild[e] as number),
      );
    }
    expect(countOverlaps(result.positions, deep)).toBe(0);
  });

  it('(b) 얕고 넓은 묶음은 위→아래(600×450)를 고르고 부모 위쪽 변이 자식보다 위다', () => {
    const result = layoutTables(wide);
    const record = result.components[0];
    expect(record?.direction).toBe('down');
    expect(record?.down).toEqual({ width: 600, height: 450 });
    expect(record?.right).toEqual({ width: 960, height: 410 });
    expect(bounds(wide, result)).toEqual({ width: 600, height: 450 });
    for (let c = 1; c < wide.ids.length; c++) expect(yOf(result, 0)).toBeLessThan(yOf(result, c));
    expect(countOverlaps(result.positions, wide)).toBe(0);
  });

  it('(c) 두 방향 비 거리가 같으면 위→아래다', () => {
    const result = layoutTables(single);
    const record = result.components[0];
    expect(record?.direction).toBe('down');
    expect(record?.down).toEqual({ width: 160, height: 182 });
    expect(record?.right).toEqual({ width: 160, height: 182 });
    expect(bounds(single, result)).toEqual({ width: 160, height: 182 });
  });

  it('(d) 왼쪽→오른쪽 패스 중에 좌표 예산이 다 되면 위→아래 결과(경로 A, 대체 아님)를 쓴다', () => {
    const run = (coordinate: number): LayoutResult =>
      layoutTables(deep, {
        now: steppingClock().now,
        budgets: { layer: Infinity, crossing: Infinity, coordinate, total: Infinity },
      });
    // 위→아래 패스가 예산 안에 끝나는 가장 작은 좌표 예산을 찾는다. 그 예산에서는 왼쪽→오른쪽 패스가 끝나지 않는다.
    let budget = 0;
    while (run(budget).components[0]?.path !== 'A') budget++;
    const cut = run(budget);
    const record = cut.components[0];
    expect(record).toMatchObject({ path: 'A', reason: 'sizeThreshold', direction: 'down' });
    expect(record?.right).toBeUndefined();
    expect(bounds(deep, cut)).toEqual({ width: 360, height: 1230 });
    expect(countOverlaps(cut.positions, deep)).toBe(0);
    // 예산이 넉넉하면 같은 입력이 왼쪽→오른쪽이다
    expect(run(budget + 1000).components[0]?.direction).toBe('right');
  });

  it('속성 검사: (a)(b)(c)와 픽스처 다섯의 모든 묶음에서 고른 방향의 비 거리가 다른 방향 이하다', () => {
    const results: LayoutResult[] = [layoutTables(deep), layoutTables(wide), layoutTables(single)];
    for (const name of ['syntax-example', 't1-order', 't2-academy', 't5-shop', 't7-blog']) {
      const text = readFileSync(new URL(`./fixtures/aspect/${name}.erd`, import.meta.url), 'utf8');
      results.push(layoutSchema(parseErd(text).schema));
    }
    let checked = 0;
    for (const result of results) {
      for (const record of result.components) {
        expect(record.path).toBe('A');
        const { down, right } = record;
        if (down === undefined || right === undefined) throw new Error('both boxes expected');
        const [chosen, other] = record.direction === 'right' ? [right, down] : [down, right];
        expect(distance(chosen)).toBeLessThanOrEqual(distance(other));
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(3);
  });
});

describe('부모는 앞 층 (AC-LAY-006)', () => {
  it('(a) 입력: 왼쪽→오른쪽이면 부모 왼쪽 변이 자식보다 왼쪽이다', () => {
    const result = layoutTables(deep);
    expect(result.components[0]?.direction).toBe('right');
    for (let e = 0; e < deep.edgeParent.length; e++) {
      expect(xOf(result, deep.edgeParent[e] as number)).toBeLessThan(
        xOf(result, deep.edgeChild[e] as number),
      );
    }
  });
});

describe('납작한 테이블: 접으면 비가 나빠지는 층은 접지 않는다', () => {
  it('이름만 있는 테이블 넷(Mermaid 공식 주문 예제)을 한 줄로 쌓지 않고 같은 층 둘을 나란히 놓는다', () => {
    const layout = input(
      ['CUSTOMER', 'ORDER', 'LINE_ITEM', 'DELIVERY_ADDRESS'],
      [180, 43],
      [
        ['CUSTOMER', 'ORDER'],
        ['ORDER', 'LINE_ITEM'],
        ['CUSTOMER', 'DELIVERY_ADDRESS'],
      ],
    );
    const result = layoutTables(layout);
    const top = (i: number): number => result.positions[2 * i + 1] as number;
    expect(top(1)).toBe(top(3));
    expect(bounds(layout, result)).toEqual({ width: 400, height: 289 });
    expect(countOverlaps(result.positions, layout)).toBe(0);
  });

  it('서로 이어지지 않은 묶음 둘은 위아래로 쌓지 않고 나란히 놓는다', () => {
    const layout = input(
      ['A', 'B', 'C', 'D'],
      [120, 30],
      [
        ['A', 'B'],
        ['C', 'D'],
      ],
    );
    const result = layoutTables(layout);
    expect(bounds(layout, result)).toEqual({ width: 320, height: 140 });
    expect(countOverlaps(result.positions, layout)).toBe(0);
  });
});
