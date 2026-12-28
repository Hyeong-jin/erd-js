import { describe, expect, it } from 'vitest';
import { buildPackedRTree } from '../../src/render/spatial-index/rtree.js';

// T-017 정적 패킹 Hilbert R-tree (design.md §5, REQ-ENG-004). 테이블 사각형만 담는다. 직접 구현(새 의존성 없음).
// 검색은 경계를 포함하는 겹침(닿기만 해도 후보)이다. 정확한 판정은 호출하는 쪽이 후보에 다시 적용한다.

/** 결정적 의사 난수(mulberry32) */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomBoxes(n: number, seed: number): number[] {
  const r = rng(seed);
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const x = r() * 10_000 - 2_000;
    const y = r() * 8_000 - 1_000;
    const w = 20 + r() * 300;
    const h = r() < 0.05 ? 0 : 20 + r() * 400;
    out.push(x, y, x + w, y + h);
  }
  return out;
}

function brute(boxes: readonly number[], q: readonly [number, number, number, number]): number[] {
  const out: number[] = [];
  for (let i = 0; i < boxes.length / 4; i++) {
    const [minX, minY, maxX, maxY] = boxes.slice(i * 4, i * 4 + 4) as [
      number,
      number,
      number,
      number,
    ];
    if (maxX >= q[0] && minX <= q[2] && maxY >= q[1] && minY <= q[3]) out.push(i);
  }
  return out;
}

describe('정적 패킹 Hilbert R-tree', () => {
  it('항목 수는 넣은 사각형 수다', () => {
    expect(buildPackedRTree(randomBoxes(1_234, 1)).size).toBe(1_234);
    expect(buildPackedRTree([]).size).toBe(0);
  });

  it('빈 트리는 어떤 질의에도 빈 목록을 돌려준다', () => {
    expect(buildPackedRTree([]).search(-1e9, -1e9, 1e9, 1e9)).toEqual([]);
    expect(buildPackedRTree([]).bounds).toBeNull();
  });

  it('bounds는 모든 항목의 경계이고, 노드를 통째로 덮는 큰 질의도 전수 검사와 같다', () => {
    // 큰 질의는 노드 경계를 모두 덮는 부분을 낱개 검사 없이 넣는다(M4 성능 조사). 결과는 같아야 한다
    const boxes = randomBoxes(5_000, 11);
    const r = rng(5);
    for (const nodeSize of [16, 4]) {
      const tree = buildPackedRTree(boxes, nodeSize);
      expect(tree.bounds).toEqual([
        Math.min(...boxes.filter((_, k) => k % 4 === 0)),
        Math.min(...boxes.filter((_, k) => k % 4 === 1)),
        Math.max(...boxes.filter((_, k) => k % 4 === 2)),
        Math.max(...boxes.filter((_, k) => k % 4 === 3)),
      ]);
      const whole = tree.search(-1e9, -1e9, 1e9, 1e9).sort((a, b) => a - b);
      expect(whole).toEqual(Array.from({ length: 5_000 }, (_, i) => i));
      for (let k = 0; k < 50; k++) {
        const x = r() * 6_000 - 3_000;
        const y = r() * 5_000 - 2_000;
        const q = [x, y, x + 4_000 + r() * 6_000, y + 3_000 + r() * 5_000] as const;
        const got = tree.search(q[0], q[1], q[2], q[3]).sort((a, b) => a - b);
        expect(got).toEqual(brute(boxes, q));
      }
    }
  });

  it('무작위 사각형 질의 200개의 결과가 전수 검사와 같다(항목 5,000개, 노드 크기 16·4)', () => {
    const boxes = randomBoxes(5_000, 7);
    const r = rng(99);
    for (const nodeSize of [16, 4]) {
      const tree = buildPackedRTree(boxes, nodeSize);
      for (let k = 0; k < 200; k++) {
        const x = r() * 12_000 - 3_000;
        const y = r() * 10_000 - 2_000;
        const q = [x, y, x + r() * 3_000, y + r() * 2_000] as const;
        const got = tree.search(q[0], q[1], q[2], q[3]).sort((a, b) => a - b);
        expect(got).toEqual(brute(boxes, q));
      }
    }
  });

  it('점 질의(넓이 0)와 경계에 닿는 사각형도 찾는다', () => {
    const tree = buildPackedRTree([0, 0, 10, 10, 10, 0, 20, 10, 30, 30, 40, 40]);
    expect(tree.search(10, 5, 10, 5).sort()).toEqual([0, 1]);
    expect(tree.search(25, 25, 29, 29)).toEqual([]);
    expect(tree.search(40, 40, 50, 50)).toEqual([2]);
  });

  it('결과 배열을 넘기면 그 배열에 덧붙인다', () => {
    const tree = buildPackedRTree([0, 0, 1, 1]);
    const out = [7];
    expect(tree.search(0, 0, 1, 1, out)).toBe(out);
    expect(out).toEqual([7, 0]);
  });

  it('같은 입력이면 같은 트리(검색 순서까지 같음)를 만든다', () => {
    const boxes = randomBoxes(800, 3);
    const a = buildPackedRTree(boxes).search(0, 0, 4_000, 4_000);
    const b = buildPackedRTree(boxes).search(0, 0, 4_000, 4_000);
    expect(a).toEqual(b);
  });

  it('사각형 수가 4의 배수가 아니어도(1, 17, 257) 모든 항목을 찾는다', () => {
    for (const n of [1, 17, 257]) {
      const tree = buildPackedRTree(randomBoxes(n, n));
      expect(tree.search(-1e9, -1e9, 1e9, 1e9).sort((a, b) => a - b)).toEqual(
        Array.from({ length: n }, (_, i) => i),
      );
    }
  });

  it('잘못된 노드 크기는 거부한다', () => {
    expect(() => buildPackedRTree([0, 0, 1, 1], 1)).toThrow(RangeError);
  });
});
