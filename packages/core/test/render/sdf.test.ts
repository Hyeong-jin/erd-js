import { describe, expect, it } from 'vitest';
import {
  SDF_CUTOFF,
  computeSdf,
  createSdfScratch,
  edt1d,
} from '../../src/render/glyph-atlas/sdf.js';

// T-026 SDF 생성 (REQ-ENG-006, design.md §4).
// Felzenszwalb–Huttenlocher 거리 변환(1차원 하한 포락선을 가로·세로로 두 번)으로 단채널 SDF를 만든다.
// 값 규칙(TinySDF와 같음): 255 − 255 × (부호 있는 거리 ÷ radius + cutoff). 경계(거리 0)는 255 × (1 − cutoff).

const INF = 1e20;

/** 거리 제곱의 하한 포락선을 정의대로 계산한다: d(p) = min_q ((p − q)² + f(q)) */
function bruteForce(f: readonly number[]): number[] {
  return f.map((_, p) => Math.min(...f.map((fq, q) => (p - q) ** 2 + fq)));
}

function rectBitmap(width: number, height: number, x0: number, y0: number, x1: number, y1: number) {
  const alpha = new Uint8Array(width * height);
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) alpha[y * width + x] = 255;
  return alpha;
}

describe('1차원 거리 변환 edt1d', () => {
  it('무작위 입력에서 정의대로 계산한 하한 포락선과 같다', () => {
    let seed = 7;
    const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31) as number;
    for (let trial = 0; trial < 20; trial++) {
      const n = 3 + Math.floor(rand() * 30);
      const f = Array.from({ length: n }, () =>
        rand() < 0.3 ? 0 : rand() < 0.5 ? INF : rand() * 9,
      );
      const grid = Float64Array.from(f);
      edt1d(grid, 0, 1, n, new Float64Array(n), new Uint16Array(n), new Float64Array(n + 1));
      const expected = bruteForce(f);
      for (let i = 0; i < n; i++) expect(grid[i]).toBeCloseTo(expected[i] as number, 6);
    }
  });

  it('간격(stride)과 시작 위치(offset)로 2차원 격자의 열 하나만 고친다', () => {
    // 3×3 격자의 가운데 열(offset 1, stride 3): 위만 0, 나머지 INF
    const grid = Float64Array.from([5, 0, 5, 5, INF, 5, 5, INF, 5]);
    edt1d(grid, 1, 3, 3, new Float64Array(3), new Uint16Array(3), new Float64Array(4));
    expect([grid[1], grid[4], grid[7]]).toEqual([0, 1, 4]);
    expect([grid[0], grid[3], grid[6]]).toEqual([5, 5, 5]);
  });
});

describe('단채널 SDF computeSdf', () => {
  const W = 40;
  const H = 40;
  const RADIUS = 8;
  // 가운데 16×16 채운 사각형 (12..28)
  const sdf = computeSdf(rectBitmap(W, H, 12, 12, 28, 28), W, H, RADIUS);
  const at = (x: number, y: number) => sdf[y * W + x] as number;
  const valueAt = (distance: number) =>
    Math.max(0, Math.min(255, Math.round(255 - 255 * (distance / RADIUS + SDF_CUTOFF))));

  it('입력과 같은 크기의 Uint8Array를 돌려준다', () => {
    expect(sdf).toBeInstanceOf(Uint8Array);
    expect(sdf.length).toBe(W * H);
  });

  it('도형 밖 픽셀 값은 가장 가까운 칠한 픽셀까지의 거리로 정해진다(왼쪽으로 k픽셀 떨어진 곳)', () => {
    // 픽셀 중심 사이 거리 규칙(TinySDF와 같음): 바깥 픽셀 (12 − k)와 가장 가까운 칠한 픽셀 12의 거리는 k
    for (const k of [1, 2, 4, 6]) {
      expect(Math.abs(at(12 - k, 20) - valueAt(k))).toBeLessThanOrEqual(1);
    }
    // 칠한 경계 픽셀 12는 가장 가까운 빈 픽셀 11까지 1만큼 안쪽이다
    expect(Math.abs(at(12, 20) - valueAt(-1))).toBeLessThanOrEqual(1);
  });

  it('바깥으로 멀어질수록 값이 줄고, radius × (1 − cutoff) = 6픽셀부터는 0이다', () => {
    const row = [11, 10, 9, 8, 7, 6].map((x) => at(x, 20));
    for (let i = 1; i < row.length; i++) expect(row[i]).toBeLessThan(row[i - 1] as number);
    expect(at(6, 20)).toBe(0);
    expect(at(0, 20)).toBe(0);
    expect(at(0, 0)).toBe(0);
  });

  it('도형 안은 경계값보다 크고 안쪽 깊이 들어가면 255로 포화한다', () => {
    const edge = 255 * (1 - SDF_CUTOFF);
    expect(at(12, 20)).toBeGreaterThan(edge - 1);
    expect(at(20, 20)).toBe(255);
    expect(at(11, 20)).toBeLessThan(edge);
  });

  it('대칭인 도형은 대칭인 SDF를 만든다', () => {
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        expect(at(x, y)).toBe(at(W - 1 - x, y));
        expect(at(x, y)).toBe(at(x, H - 1 - y));
      }
    }
  });

  it('반쯤 칠한(안티에일리어싱) 경계 픽셀은 반 픽셀 거리로 다룬다', () => {
    const alpha = new Uint8Array(9);
    alpha[4] = 128; // 가운데 한 칸이 반쯤 칠해짐
    const out = computeSdf(alpha, 3, 3, 2);
    // 반 칸 알파는 경계 바로 위로 본다: 경계값(255 × 0.75 ≈ 191) 근처
    expect(Math.abs((out[4] as number) - 191)).toBeLessThanOrEqual(2);
  });

  it('빈 비트맵은 모두 0이다', () => {
    expect(computeSdf(new Uint8Array(16), 4, 4, 2).every((v) => v === 0)).toBe(true);
  });
});

describe('작업 배열 다시 쓰기 (글리프마다 큰 배열을 새로 만들지 않음)', () => {
  it('같은 작업 배열로 크기가 다른 비트맵을 차례로 바꿔도 작업 배열 없이 계산한 결과와 같다', () => {
    const scratch = createSdfScratch();
    const shapes = [
      [40, 40, 12, 12, 28, 28],
      [10, 6, 2, 1, 8, 5],
      [52, 42, 6, 6, 30, 40],
      [40, 40, 0, 0, 40, 40],
      [7, 9, 3, 3, 4, 4],
    ] as const;
    for (const [w, h, x0, y0, x1, y1] of shapes) {
      const alpha = rectBitmap(w, h, x0, y0, x1, y1);
      expect(computeSdf(alpha, w, h, 8, SDF_CUTOFF, scratch)).toEqual(computeSdf(alpha, w, h, 8));
    }
  });
});
