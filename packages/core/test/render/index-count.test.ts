import { describe, expect, it } from 'vitest';
import {
  createDynamicIndex,
  type IndexSource,
} from '../../src/render/spatial-index/dynamic-index.js';
import { buildPackedRTree } from '../../src/render/spatial-index/rtree.js';

// 멀리 단계 관계선 수 상한 판정용 개수 세기 (SPEC-ENGINE-001 M6a, design.md §3.3 "보이는 선 수가 상한을 넘으면 숨김",
// 사용자 결정 2026-11-09). 개수는 질의(query)와 같은 겹침(경계 포함) 기준이고, 상한을 넘는 순간 세기를 멈춘다.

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

function randomBoxes(n: number, r: () => number): number[] {
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const x = r() * 10_000;
    const y = r() * 8_000;
    out.push(x, y, x + 20 + r() * 300, y + 20 + r() * 300);
  }
  return out;
}

describe('R-tree 개수 세기', () => {
  it('상한 이하이면 search 결과 수와 같고, 넘으면 상한보다 큰 값에서 멈춘다', () => {
    const r = rng(7);
    const boxes = randomBoxes(3_000, r);
    const tree = buildPackedRTree(boxes);
    for (let k = 0; k < 200; k++) {
      const x = r() * 10_000;
      const y = r() * 8_000;
      const q = [x, y, x + r() * 6_000, y + r() * 5_000] as const;
      const n = tree.search(q[0], q[1], q[2], q[3]).length;
      const limit = Math.floor(r() * 1_500);
      const c = tree.count(q[0], q[1], q[2], q[3], limit);
      if (n <= limit) expect(c).toBe(n);
      else expect(c).toBeGreaterThan(limit);
    }
  });

  it('전체를 덮는 질의는 트리를 내려가지 않고 바로 항목 수(상한을 넘으면 상한 + 1 이상)', () => {
    const tree = buildPackedRTree(randomBoxes(500, rng(3)));
    expect(tree.count(-1e9, -1e9, 1e9, 1e9, 10_000)).toBe(500);
    expect(tree.count(-1e9, -1e9, 1e9, 1e9, 10)).toBeGreaterThan(10);
    expect(buildPackedRTree([]).count(0, 0, 1, 1, 5)).toBe(0);
  });
});

describe('동적 인덱스 개수 세기', () => {
  it('트리를 만든 뒤 움직인 항목(별도 목록)이 있어도 query 결과 수와 같다', () => {
    const r = rng(11);
    const boxes = randomBoxes(2_000, r);
    let changed: number[] = [];
    const source: IndexSource = {
      count: 2_000,
      bounds(i, out) {
        if (boxes[i * 4] === undefined || Number.isNaN(boxes[i * 4])) return false;
        out[0] = boxes[i * 4] as number;
        out[1] = boxes[i * 4 + 1] as number;
        out[2] = boxes[i * 4 + 2] as number;
        out[3] = boxes[i * 4 + 3] as number;
        return true;
      },
      drainChanged(visit) {
        for (const i of changed) visit(i);
        changed = [];
        return false;
      },
    };
    const index = createDynamicIndex(source);
    index.refresh();
    // 30개를 옮기고 3개를 지운다(별도 목록 33개 < 상한 64라 다시 만들지 않는다)
    for (let k = 0; k < 30; k++) {
      const i = Math.floor(r() * 2_000);
      const dx = r() * 4_000 - 2_000;
      for (const o of [0, 2]) boxes[i * 4 + o] = (boxes[i * 4 + o] as number) + dx;
      changed.push(i);
    }
    for (const i of [5, 6, 7]) {
      boxes[i * 4] = Number.NaN;
      changed.push(i);
    }
    for (let k = 0; k < 300; k++) {
      const x = r() * 10_000;
      const y = r() * 8_000;
      const q = [x, y, x + r() * 5_000, y + r() * 4_000] as const;
      const n = index.query(q[0], q[1], q[2], q[3]).length;
      const limit = Math.floor(r() * 800);
      const c = index.count(q[0], q[1], q[2], q[3], limit);
      if (n <= limit) expect(c).toBe(n);
      else expect(c).toBeGreaterThan(limit);
    }
    expect(index.pendingCount).toBeGreaterThan(0);
    expect(index.builds).toBe(1);
  });
});
