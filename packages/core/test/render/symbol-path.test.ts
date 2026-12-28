import { describe, expect, it } from 'vitest';
import {
  flattenArc,
  parsePath,
  strokeDistance,
  type Point,
} from '../../src/render/edges/symbol-path.js';

// 기호 아틀라스 경로 데이터 (SPEC-ENGINE-001 T-070, design.md §3.6).
// 경로 데이터(M·L·H·V와 타원호 A)를 꺾은선으로 바꾸고(호는 선분으로 평탄화), 둥근 끝·둥근 이음의 굵은 선은
// "꺾은선까지 거리 ≤ 굵기 ÷ 2"로 판정한다(선분마다 둥근 끝을 단 캡슐의 합 = 둥근 끝 + 둥근 이음).

const dist = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** 세 점의 외접원 중심 */
function circumcenter(a: Point, b: Point, c: Point): Point {
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
  const sq = (p: Point) => p[0] * p[0] + p[1] * p[1];
  return [
    (sq(a) * (b[1] - c[1]) + sq(b) * (c[1] - a[1]) + sq(c) * (a[1] - b[1])) / d,
    (sq(a) * (c[0] - b[0]) + sq(b) * (a[0] - c[0]) + sq(c) * (b[0] - a[0])) / d,
  ];
}

describe('경로 데이터 해석', () => {
  it('M·H·V: 하위 경로마다 꺾은선 하나(PK 열쇠 몸통과 이빨)', () => {
    expect(parsePath('M 7 4.5 H 14 M 10.5 4.5 V 8.5 M 13.5 4.5 V 8')).toEqual([
      [
        [7, 4.5],
        [14, 4.5],
      ],
      [
        [10.5, 4.5],
        [10.5, 8.5],
      ],
      [
        [13.5, 4.5],
        [13.5, 8],
      ],
    ]);
  });

  it('L과 쉼표·붙은 숫자도 읽는다', () => {
    expect(parsePath('M5.5,10.5L10.5,5.5')).toEqual([
      [
        [5.5, 10.5],
        [10.5, 5.5],
      ],
    ]);
  });

  it('M 뒤에 이어진 좌표 쌍은 L로 읽고, 같은 명령의 숫자 묶음을 이어 쓸 수 있다(지수 표기 포함)', () => {
    expect(parsePath('M 0 0 1 1 2 2 H 3 4 V 1e1')).toEqual([
      [
        [0, 0],
        [1, 1],
        [2, 2],
        [3, 2],
        [4, 2],
        [4, 10],
      ],
    ]);
  });

  it('숫자가 모자라면 예외', () => {
    expect(() => parsePath('M 0 0 L 1')).toThrow(/invalid number in path: undefined/);
  });

  it('모르는 명령, 잘못된 숫자, M 없이 시작하면 예외', () => {
    expect(() => parsePath('M 0 0 Q 1 1 2 2')).toThrow(/unsupported/);
    expect(() => parsePath('M 0 x')).toThrow();
    expect(() => parsePath('L 1 1')).toThrow();
  });
});

describe('타원호 평탄화(SVG 끝점 표기 → 중심 표기)', () => {
  it('FK 사슬의 호: 시작·끝점을 지나고 모든 점이 반지름 2.5인 한 원 위에 있으며, 선분과 원의 틈(활꼴 높이)이 0.02 이하', () => {
    const start: Point = [9.5, 3];
    const pts = [start, ...flattenArc(start, 2.5, 2.5, 0, false, true, [13, 6.5])];
    expect(pts.at(-1)).toEqual([13, 6.5]);
    const c = circumcenter(
      pts[0] as Point,
      pts[Math.floor(pts.length / 2)] as Point,
      pts.at(-1) as Point,
    );
    for (const p of pts) expect(Math.abs(dist(p, c) - 2.5)).toBeLessThan(1e-9);
    for (let k = 1; k < pts.length; k++) {
      const chord = dist(pts[k - 1] as Point, pts[k] as Point);
      expect(2.5 - Math.sqrt(2.5 * 2.5 - (chord / 2) ** 2)).toBeLessThanOrEqual(0.02);
    }
  });

  it('sweep 1은 각도가 느는 쪽(화면 y 아래 방향 좌표계에서 시계 방향), 0은 반대쪽으로 돈다', () => {
    const turn = (sweep: boolean): number => {
      const start: Point = [0, 0];
      const pts = [start, ...flattenArc(start, 5, 5, 0, false, sweep, [10, 0])];
      const mid = pts[Math.floor(pts.length / 2)] as Point;
      return mid[1];
    };
    // (0,0) → (10,0) 반원: sweep 1이면 위(y < 0)로, 0이면 아래(y > 0)로 돈다
    expect(turn(true)).toBeLessThan(-4.9);
    expect(turn(false)).toBeGreaterThan(4.9);
  });

  it('반지름이 끝점 사이를 잇기에 모자라면 SVG 규칙대로 키운다(반원)', () => {
    const start: Point = [0, 0];
    const pts = [start, ...flattenArc(start, 1, 1, 0, false, true, [10, 0])];
    for (const p of pts) expect(Math.abs(dist(p, [5, 0]) - 5)).toBeLessThan(1e-9);
  });

  it('큰 호 플래그는 큰 쪽을 고른다', () => {
    const start: Point = [0, 0];
    const small = [start, ...flattenArc(start, 10, 10, 0, false, true, [10, 0])];
    const large = [start, ...flattenArc(start, 10, 10, 0, true, true, [10, 0])];
    const length = (pts: Point[]) =>
      pts.slice(1).reduce((s, p, k) => s + dist(pts[k] as Point, p), 0);
    expect(length(large)).toBeGreaterThan(length(small) * 4);
  });

  it('반지름 0이면 직선, 시작과 끝이 같으면 아무 점도 더하지 않는다', () => {
    expect(flattenArc([0, 0], 0, 3, 0, false, true, [4, 0])).toEqual([[4, 0]]);
    expect(flattenArc([1, 1], 3, 3, 0, false, true, [1, 1])).toEqual([]);
  });

  it('경로 안의 A 명령은 하위 경로 꺾은선에 호 점들을 잇는다', () => {
    const [sub] = parsePath('M 7.5 5 L 9.5 3 A 2.5 2.5 0 0 1 13 6.5 L 11 8.5');
    expect(sub?.[0]).toEqual([7.5, 5]);
    expect(sub?.[1]).toEqual([9.5, 3]);
    expect(sub?.at(-2)).toEqual([13, 6.5]);
    expect(sub?.at(-1)).toEqual([11, 8.5]);
    expect((sub?.length ?? 0) > 6).toBe(true);
  });
});

describe('굵은 선(둥근 끝·둥근 이음)', () => {
  const lines = parsePath('M 0 0 H 10 V 10');

  it('꺾은선까지의 최소 거리', () => {
    expect(strokeDistance(lines, 5, 0)).toBe(0);
    expect(strokeDistance(lines, 5, 0.6)).toBeCloseTo(0.6, 9);
    // 둥근 끝: 시작점 바깥쪽은 끝점까지의 거리
    expect(strokeDistance(lines, -0.6, 0)).toBeCloseTo(0.6, 9);
    // 둥근 이음: 꺾인 점 바깥쪽 대각선
    expect(strokeDistance(lines, 10.5, -0.5)).toBeCloseTo(Math.hypot(0.5, 0.5), 9);
  });

  it('점 하나뿐인 하위 경로는 그 점까지의 거리(둥근 점)', () => {
    expect(strokeDistance([[[3, 4]]], 0, 0)).toBe(5);
  });
});
