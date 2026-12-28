// SPEC-CANVAS-001 점선 테두리 맞춤 시험 (모서리 끊김 고침, 2026-12-09 사용자 보고).
// 규칙: 변(꼭짓점 사이, 둥근 모서리는 호 가운데 사이, 타원은 축 끝 사이 4분의 1 호)마다 정수 개 주기를 넣고 틈을 조금 늘이거나 줄인다.
// 변 양 끝은 반 대시라서 모서리에서 두 변의 반 대시가 이어져 대시 하나가 된다. 한 주기보다 짧은 변은 실선이다.
// 길이는 모두 월드 px라 배율이 바뀌면 무늬가 함께 커지고 작아진다.
import { describe, expect, it } from 'vitest';
import {
  DASH_GLSL,
  MIN_DASH_DEVICE_PERIOD,
  cylinderDepth,
  dashOn,
  dashVisible,
  ellipseAngle,
  ellipseArc,
  fitDash,
  nominalDash,
  outlinePoint,
  outlineSides,
} from '../../src/render/dash-pattern.js';
import {
  cylinderLid,
  roundedRadius,
  SHAPE_CODE,
} from '../../src/render/render-data/canvas-objects.js';

const WIDTHS = [1, 2, 4] as const;
const SHAPES = ['rect', 'rounded', 'ellipse', 'diamond', 'cylinder'] as const;
/** 작은 물건(최소 크기), 보통, 길고 가는 물건, 세로로 길고 가는 물건 */
const SIZES: ReadonlyArray<readonly [number, number]> = [
  [40, 24],
  [160, 100],
  [600, 24],
  [40, 400],
];

describe('nominalDash — 굵기에 비례하는 기본 대시·틈(월드 px)', () => {
  it('대시 max(4, 3w), 틈 max(3, 2w)', () => {
    expect(nominalDash(1)).toEqual({ dash: 4, gap: 3 });
    expect(nominalDash(2)).toEqual({ dash: 6, gap: 4 });
    expect(nominalDash(4)).toEqual({ dash: 12, gap: 8 });
  });
});

describe('fitDash — 변 하나에 정수 개 주기', () => {
  it('주기 × 개수 = 변 길이(정확히 맞춤), 대시 길이는 기본값 그대로', () => {
    for (const w of WIDTHS) {
      for (const len of [7, 20, 33.3, 100, 157.08, 599]) {
        const fit = fitDash(len, w);
        const { dash } = nominalDash(w);
        expect(fit.dash).toBe(dash);
        if (fit.count === 0) continue;
        expect(Number.isInteger(fit.count)).toBe(true);
        expect(fit.count * fit.period).toBeCloseTo(len, 9);
      }
    }
  });

  it('개수는 기본 주기에 가장 가까운 정수라 틈은 늘 양수이고 크게 벗어나지 않는다', () => {
    for (const w of WIDTHS) {
      const { dash, gap } = nominalDash(w);
      const p = dash + gap;
      for (let len = p; len < 50 * p; len += 0.37) {
        const fit = fitDash(len, w);
        expect(fit.count).toBe(Math.max(1, Math.round(len / p)));
        expect(fit.period - fit.dash).toBeGreaterThan(0);
        expect(fit.period).toBeGreaterThanOrEqual(0.75 * p - 1e-9);
        expect(fit.period).toBeLessThan(1.5 * p);
      }
    }
  });

  it('한 주기보다 짧은 변은 실선(개수 0) — 어디서나 칠한다', () => {
    for (const w of WIDTHS) {
      const { dash, gap } = nominalDash(w);
      const fit = fitDash(dash + gap - 0.01, w);
      expect(fit.count).toBe(0);
      for (let d = 0; d <= dash + gap; d += 0.25) expect(dashOn(d, fit)).toBe(true);
    }
  });
});

describe('dashOn — 변 양 끝은 반 대시', () => {
  it('끝에서 대시 절반 안은 칠하고, 그 바로 뒤는 틈', () => {
    for (const w of WIDTHS) {
      for (const len of [20, 57.3, 211]) {
        const fit = fitDash(len, w);
        if (fit.count === 0) continue;
        const half = fit.dash / 2;
        expect(dashOn(0, fit)).toBe(true);
        expect(dashOn(half - 0.01, fit)).toBe(true);
        expect(dashOn(half + 0.01, fit)).toBe(false);
        expect(dashOn(len, fit)).toBe(true);
        expect(dashOn(len - half + 0.01, fit)).toBe(true);
        expect(dashOn(len - half - 0.01, fit)).toBe(false);
      }
    }
  });

  it('무늬는 변 가운데를 두고 대칭이다(어느 끝에서 재도 같다)', () => {
    const fit = fitDash(123.4, 2);
    for (let d = 0.013; d < 123.4; d += 0.5) expect(dashOn(d, fit)).toBe(dashOn(123.4 - d, fit));
  });
});

describe('ellipseArc — 타원 4분의 1 호 길이(이심 이각 꺾은선 근사)', () => {
  it('원이면 반지름 × 각에 가깝다', () => {
    expect(ellipseArc(50, 50, Math.PI / 2)).toBeCloseTo((Math.PI / 2) * 50, 0);
    expect(ellipseArc(50, 50, Math.PI / 4)).toBeCloseTo((Math.PI / 4) * 50, 0);
  });

  it('0에서 0, 각이 커지면 늘 는다(납작한 타원 양쪽 모두)', () => {
    for (const [a, b] of [
      [300, 1.8],
      [1.8, 300],
      [20, 12],
    ] as const) {
      expect(ellipseArc(a, b, 0)).toBe(0);
      let prev = 0;
      for (let e = 0.001; e <= Math.PI / 2; e += 0.001) {
        const s = ellipseArc(a, b, e);
        expect(s).toBeGreaterThanOrEqual(prev);
        prev = s;
      }
    }
  });

  it('4분의 1 둘레는 라마누잔 근사와 1% 안에서 같다', () => {
    for (const [a, b] of [
      [80, 50],
      [300, 12],
      [20, 12],
    ] as const) {
      const h = ((a - b) / (a + b)) ** 2;
      const ramanujan = Math.PI * (a + b) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h)));
      expect(ellipseArc(a, b, Math.PI / 2) * 4).toBeGreaterThan(0.99 * ramanujan);
      expect(ellipseArc(a, b, Math.PI / 2) * 4).toBeLessThan(1.01 * ramanujan);
    }
  });
});

describe('ellipseAngle — 테두리 띠 두께 안에서 둘레 거리가 번지지 않는다', () => {
  // 허용 1.5 px는 가장 짧은 반 대시(2 px)보다 작다. 예전 식(정규 좌표 반지름 방향)은 납작한 타원에서 7 px 넘게 번졌다
  it('곡선에서 법선 방향 ±0.5 px 떨어진 점도 둘레 거리가 1.5 px 안에서 같다(납작한 원통 뚜껑 포함)', () => {
    for (const [a, b] of [
      [200, 1.8],
      [80, 50],
      [20, 12],
      [1.8, 200],
    ] as const) {
      for (let e = 0.02; e < Math.PI / 2 - 0.02; e += 0.01) {
        const x = a * Math.cos(e);
        const y = b * Math.sin(e);
        const n = Math.hypot(b * Math.cos(e), a * Math.sin(e));
        const nx = (b * Math.cos(e)) / n;
        const ny = (a * Math.sin(e)) / n;
        const on = ellipseArc(a, b, e);
        expect(ellipseAngle(a, b, x, y)).toBeCloseTo(e, 9);
        for (const s of [-0.5, 0.5]) {
          // 셰이더처럼 축 건너편 점은 사분면으로 접는다
          const off = ellipseArc(
            a,
            b,
            ellipseAngle(a, b, Math.abs(x + s * nx), Math.abs(y + s * ny)),
          );
          expect(Math.abs(off - on), `a ${a} b ${b} e ${e.toFixed(2)} s ${s}`).toBeLessThan(1.5);
        }
      }
    }
  });
});

describe('outlineSides — 모양마다 변 길이(닻 사이)', () => {
  it('사각형: 가로·세로·가로·세로', () => {
    expect(outlineSides(SHAPE_CODE.rect, 160, 100)).toEqual([160, 100, 160, 100]);
  });

  it('둥근 사각형: 곧은 부분 + 두 모서리 호의 절반씩', () => {
    const R = roundedRadius(160, 100);
    const [top, right] = outlineSides(SHAPE_CODE.rounded, 160, 100);
    expect(top).toBeCloseTo(160 - 2 * R + (Math.PI * R) / 2, 9);
    expect(right).toBeCloseTo(100 - 2 * R + (Math.PI * R) / 2, 9);
  });

  it('타원: 같은 4분의 1 호 넷이라 둘레 전체에 정수 개 주기(이음매 없음)', () => {
    const sides = outlineSides(SHAPE_CODE.ellipse, 160, 100);
    expect(sides).toHaveLength(4);
    for (const s of sides) expect(s).toBe(sides[0]);
    const fit = fitDash(sides[0] as number, 2);
    expect(fit.count * 4 * fit.period).toBeCloseTo(
      sides.reduce((a, b) => a + b, 0),
      9,
    );
  });

  it('마름모: 꼭짓점 사이 빗변 넷', () => {
    expect(outlineSides(SHAPE_CODE.diamond, 160, 100)).toEqual(Array(4).fill(Math.hypot(80, 50)));
  });

  it('원통: 위 뚜껑 4분의 1 호 넷(바깥 둘·뚜껑 선 둘), 몸통 옆 둘, 아래 4분의 1 호 둘', () => {
    const lid = cylinderLid(100);
    const q = ellipseArc(80, lid / 2, Math.PI / 2);
    const sides = outlineSides(SHAPE_CODE.cylinder, 160, 100);
    expect(sides.filter((s) => s === q)).toHaveLength(6);
    expect(sides.filter((s) => s === 100 - lid)).toHaveLength(2);
    expect(sides).toHaveLength(8);
  });
});

// ── 실제 둘레를 따라 걸으며 대시 줄을 잰다 ──

type Pt = readonly [number, number];

function arcPts(
  cx: number,
  cy: number,
  a: number,
  b: number,
  t0: number,
  t1: number,
  n: number,
): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = t0 + ((t1 - t0) * i) / n;
    out.push([cx + a * Math.cos(t), cy + b * Math.sin(t)]);
  }
  return out;
}

function linePts(a: Pt, b: Pt, step: number): Pt[] {
  const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++)
    out.push([a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n]);
  return out;
}

const STEP = 0.05;

/** 닫힌 바깥 둘레 점(시계 방향, 화면 좌표) */
function outerLoop(shape: keyof typeof SHAPE_CODE, w: number, h: number): Pt[] {
  const arcN = (len: number): number => Math.max(8, Math.ceil(len / STEP));
  switch (shape) {
    case 'rect':
    case 'rounded': {
      const R = shape === 'rect' ? 0 : roundedRadius(w, h);
      const q = (Math.PI / 2) * R;
      return [
        ...linePts([R, 0], [w - R, 0], STEP),
        ...(R > 0 ? arcPts(w - R, R, R, R, -Math.PI / 2, 0, arcN(q)) : []),
        ...linePts([w, R], [w, h - R], STEP),
        ...(R > 0 ? arcPts(w - R, h - R, R, R, 0, Math.PI / 2, arcN(q)) : []),
        ...linePts([w - R, h], [R, h], STEP),
        ...(R > 0 ? arcPts(R, h - R, R, R, Math.PI / 2, Math.PI, arcN(q)) : []),
        ...linePts([0, h - R], [0, R], STEP),
        ...(R > 0 ? arcPts(R, R, R, R, Math.PI, 1.5 * Math.PI, arcN(q)) : []),
      ];
    }
    case 'ellipse':
      return arcPts(w / 2, h / 2, w / 2, h / 2, 0, 2 * Math.PI, arcN(Math.PI * (w + h)));
    case 'diamond':
      return [
        ...linePts([w / 2, 0], [w, h / 2], STEP),
        ...linePts([w, h / 2], [w / 2, h], STEP),
        ...linePts([w / 2, h], [0, h / 2], STEP),
        ...linePts([0, h / 2], [w / 2, 0], STEP),
      ];
    case 'cylinder': {
      const b = cylinderLid(h) / 2;
      return [
        ...arcPts(w / 2, b, w / 2, b, Math.PI, 2 * Math.PI, arcN(Math.PI * w)),
        ...linePts([w, b], [w, h - b], STEP),
        ...arcPts(w / 2, h - b, w / 2, b, 0, Math.PI, arcN(Math.PI * w)),
        ...linePts([0, h - b], [0, b], STEP),
      ];
    }
  }
}

/** 칠함 여부 줄의 길이들(둘레 거리). closed면 처음과 끝을 잇는다 */
function runs(
  pts: readonly Pt[],
  on: readonly boolean[],
  closed: boolean,
): { on: number[]; off: number[] } {
  const n = pts.length;
  let start = 0;
  if (closed) {
    // 틈이 시작하는 점(앞 점은 칠함)에서 출발해야 줄 하나가 둘로 갈리지 않는다
    start = on.findIndex((v, i) => !v && on[(i - 1 + n) % n]);
    if (start < 0) return { on: [Infinity], off: [] };
  }
  const res = { on: [] as number[], off: [] as number[] };
  let cur = on[start] as boolean;
  let len = 0;
  const count = closed ? n : n - 1;
  for (let i = 0; i < count; i++) {
    const a = pts[(start + i) % n] as Pt;
    const b = pts[(start + i + 1) % n] as Pt;
    const seg = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const next = on[(start + i + 1) % n] as boolean;
    len += seg / 2;
    if (next !== cur) {
      (cur ? res.on : res.off).push(len);
      len = 0;
      cur = next;
    }
    len += seg / 2;
  }
  // 닫힌 둘레: 마지막 반 마디는 처음 틈 줄의 앞부분이다
  if (closed) res.off[0] = (res.off[0] ?? 0) + len;
  else (cur ? res.on : res.off).push(len);
  return res;
}

const onAt =
  (shape: keyof typeof SHAPE_CODE, w: number, h: number, bw: number) =>
  (p: Pt): boolean => {
    const { length, d } = outlinePoint(SHAPE_CODE[shape], w, h, p[0], p[1]);
    return dashOn(d, fitDash(length, bw));
  };

describe('outlinePoint + dashOn — 둘레를 걸으며 본 무늬', () => {
  for (const shape of SHAPES) {
    for (const [w, h] of SIZES) {
      for (const bw of WIDTHS) {
        it(`${shape} ${w}×${h} 굵기 ${bw}: 동떨어진 조각 없이 대시마다 길이가 같다`, () => {
          const pts = outerLoop(shape, w, h);
          const on = pts.map(onAt(shape, w, h, bw));
          const r = runs(pts, on, true);
          const { dash } = nominalDash(bw);
          // 타원 호는 꺾은선 16마디 근사라 실제 호 길이와 몇 % 다르다
          const tol = shape === 'ellipse' || shape === 'cylinder' ? 0.12 * dash + 0.3 : 0.3;
          const sides = outlineSides(SHAPE_CODE[shape], w, h);
          const anySolid = sides.some((s) => fitDash(s, bw).count === 0);
          // 동떨어진 조각(대시보다 짧은 칠함)이 없다 — 이번 버그의 모습
          for (const len of r.on) expect(len).toBeGreaterThan(dash - tol);
          for (const len of r.off) expect(len).toBeGreaterThan(0.1);
          // 실선 변이 없으면 모든 대시(모서리에서 꺾인 것 포함)가 같은 길이다
          if (!anySolid) for (const len of r.on) expect(len).toBeLessThan(dash + tol);
        });
      }
    }
  }

  it('사각형 모서리: 두 변의 반 대시가 꼭짓점에서 만나 대시 하나(가로 반 + 세로 반)', () => {
    const f = onAt('rect', 160, 100, 2);
    const half = nominalDash(2).dash / 2;
    for (const [x, y] of [
      [0, 0],
      [160, 0],
      [160, 100],
      [0, 100],
    ] as const) {
      expect(f([x, y])).toBe(true);
      expect(f([x === 0 ? half - 0.05 : x - half + 0.05, y])).toBe(true);
      expect(f([x, y === 0 ? half - 0.05 : y - half + 0.05])).toBe(true);
      expect(f([x === 0 ? half + 0.05 : x - half - 0.05, y])).toBe(false);
    }
  });

  it('둥근 사각형 모서리: 대시가 호 가운데를 두고 대칭으로 꺾인다', () => {
    for (const bw of WIDTHS) {
      const w = 160;
      const h = 100;
      const R = roundedRadius(w, h);
      const f = onAt('rounded', w, h, bw);
      // 오른쪽 위 모서리 호 가운데
      const mid: Pt = [w - R + R * Math.SQRT1_2, R - R * Math.SQRT1_2];
      expect(f(mid)).toBe(true);
      const { d } = outlinePoint(SHAPE_CODE.rounded, w, h, mid[0], mid[1]);
      expect(d).toBeCloseTo(0, 6);
    }
  });

  it('큰 반지름(짧은 변의 절반 = 8): 곧은 부분이 없는 변도 호 가운데에서 대시가 만난다', () => {
    const w = 120;
    const h = 16;
    const R = roundedRadius(w, h);
    expect(R).toBe(8);
    const [, side] = outlineSides(SHAPE_CODE.rounded, w, h);
    expect(side).toBeCloseTo((Math.PI * R) / 2, 9);
    const pts = outerLoop('rounded', w, h);
    const r = runs(pts, pts.map(onAt('rounded', w, h, 1)), true);
    for (const len of r.on) expect(len).toBeGreaterThan(nominalDash(1).dash - 0.3);
  });

  it('원통 뚜껑 선(위 타원 아래 호): 양 끝은 옆선·바깥 호와 이어지는 반 대시, 안쪽 대시는 같은 길이', () => {
    for (const bw of WIDTHS) {
      for (const [w, h] of SIZES) {
        const b = cylinderLid(h) / 2;
        const pts = arcPts(w / 2, b, w / 2, b, 0, Math.PI, Math.ceil((Math.PI * w) / STEP));
        const on = pts.map(onAt('cylinder', w, h, bw));
        expect(on[0]).toBe(true);
        expect(on[on.length - 1]).toBe(true);
        const r = runs(pts, on, false);
        const { dash } = nominalDash(bw);
        const tol = 0.12 * dash + 0.3;
        const inner = r.on.slice(1, -1);
        for (const len of inner) expect(len).toBeGreaterThan(dash - tol);
        if (fitDash(ellipseArc(w / 2, b, Math.PI / 2), bw).count > 0) {
          for (const len of inner) expect(len).toBeLessThan(dash + tol);
        }
      }
    }
  });
});

// ── 2026-12-09 두 번째 사용자 보고: 원통 바닥 가운데 실선, 마름모 꼭짓점 토막 ──

describe('원통 바닥: 몸통 아래쪽 테두리 띠도 바닥 앞 호 무늬를 따른다(가운데 줄 실선 없음)', () => {
  // 버그: 바닥 타원 가운데 줄 바로 위(몸통 안) 띠 조각을 옆선 끝(반 대시 = 늘 칠함)으로 쳐서, 띠가 가운데 줄을 넘는
  // 납작한 원통(작은·가늘고 긴 것, 굵은 선)에서 옆선 사이를 잇는 곧은 실선과 옆선 아래 갈고리가 보였다
  for (const [w, h] of SIZES) {
    for (const bw of WIDTHS) {
      it(`${w}×${h} 굵기 ${bw}: 가운데 줄 바로 위 점은 바닥 호 변이고, 바로 아래 점과 칠함이 같다`, () => {
        const b = cylinderLid(h) / 2;
        const cy = h - b;
        const q = ellipseArc(w / 2, b, Math.PI / 2);
        const f = onAt('cylinder', w, h, bw);
        let off = 0;
        let differ = 0;
        let n = 0;
        for (let x = 0.25 * w; x <= 0.75 * w; x += 0.05) {
          const above = outlinePoint(SHAPE_CODE.cylinder, w, h, x, cy - 0.3);
          expect(above.length, `x ${x.toFixed(2)}`).toBeCloseTo(q, 6);
          const on = f([x, cy - 0.3]);
          if (!on) off++;
          if (on !== f([x, cy + 0.3])) differ++;
          n++;
        }
        // 위아래 0.3 px 점은 둘레 거리가 거의 같아 무늬 경계 몇 점만 다르다
        expect(differ).toBeLessThan(0.05 * n);
        if (fitDash(q, bw).count > 0) expect(off).toBeGreaterThan(0);
      });
    }
  }
});

describe('원통 바닥: 테두리 띠는 바닥 앞(아래) 호에서만 — 뒤쪽 반 호는 그리지 않는다', () => {
  // 버그(2026-12-09 세 번째 보고): 안쪽 깊이를 몸통 사각형·바닥 타원 거리의 min으로 재서, 몸통 사각형 아래 변(바닥 가운데 줄)이
  // 경계처럼 쳐졌다. 그 줄에서 굵기 안인 뒤쪽 반 호 둘레가 띠가 되어 바닥에 점선 줄이 둘(뚜껑처럼) 보였다
  for (const [w, h] of SIZES) {
    for (const bw of WIDTHS) {
      it(`${w}×${h} 굵기 ${bw}: 세로로 훑으면 바닥 띠는 앞 호에 붙은 한 덩어리이고, 깊이는 앞 호·옆선까지의 거리다`, () => {
        const hx = w / 2;
        const b = cylinderLid(h) / 2;
        const cy = h - b;
        for (let x = 0.1 * w; x <= 0.9 * w; x += 0.37) {
          const side = Math.min(x, w - x);
          const s = b * Math.sqrt(Math.max(0, 1 - ((x - hx) / hx) ** 2));
          const front = cy + s;
          let runs = 0;
          let prev = false;
          for (let y = h / 2; y < front; y += 0.02) {
            const border = cylinderDepth(w, h, x, y) < bw;
            if (border && !prev) runs++;
            prev = border;
          }
          expect(runs, `x ${x.toFixed(2)}`).toBeLessThanOrEqual(1);
          // 뒤쪽 반 호 위 점: 앞 호·옆선에서 굵기보다 멀면 띠가 아니다
          const back = cy - s;
          if (s > 0 && back > h / 2 && Math.min(side, 2 * s) > bw + 0.5) {
            expect(cylinderDepth(w, h, x, back), `x ${x.toFixed(2)}`).toBeGreaterThan(bw);
          }
        }
      });
    }
  }

  it('바깥은 음수, 앞 호·옆선·위 호 위는 0에 가깝다', () => {
    const [w, h] = [160, 100];
    const b = cylinderLid(h) / 2;
    expect(cylinderDepth(w, h, -2, 50)).toBeLessThan(0);
    expect(Math.abs(cylinderDepth(w, h, 80, h - 0.01))).toBeLessThan(0.1);
    expect(Math.abs(cylinderDepth(w, h, 0.01, 50))).toBeLessThan(0.1);
    expect(Math.abs(cylinderDepth(w, h, 80, 0.01))).toBeLessThan(0.1);
    // 몸통 가운데 깊이 = 옆선까지(가로 80)와 위·아래 호까지 중 작은 것
    expect(cylinderDepth(w, h, 80, 50)).toBeCloseTo(Math.min(80, 50 - b + b, h - b + b - 50), 0);
  });
});

/** 마름모 테두리 띠의 가운데 선(바깥에서 안쪽으로 t만큼 들어간 꼭짓점 넷, 시계 방향) */
function diamondInner(w: number, h: number, t: number): Pt[] {
  const hx = w / 2;
  const hy = h / 2;
  const l = Math.hypot(hx, hy);
  // 변과 평행하게 t 들어간 선끼리 만나는 점: 좌우 꼭짓점은 가로 t·l/hy, 위아래는 세로 t·l/hx 만큼 안쪽
  const sx = (t * l) / hy;
  const sy = (t * l) / hx;
  const top: Pt = [hx, sy];
  const right: Pt = [w - sx, hy];
  const bottom: Pt = [hx, h - sy];
  const left: Pt = [sx, hy];
  return [
    ...linePts(top, right, STEP),
    ...linePts(right, bottom, STEP),
    ...linePts(bottom, left, STEP),
    ...linePts(left, top, STEP),
  ];
}

describe('마름모 꼭짓점: 두 변의 끝 반 대시가 띠 가운데 선에서 이어진 꺾인 대시 하나(동떨어진 토막 없음)', () => {
  // 버그: 둘레 거리를 바깥 꼭짓점에서 재서, 뾰족한 좌우 꼭짓점에서는 띠 안쪽 모서리가 반 대시보다 멀어
  // 꼭짓점에 작은 쐐기만 남고 틈 뒤에 대시가 왔다. 고침: 띠 가운데 선(바깥에서 굵기 절반 안쪽)의 꼭짓점이 닻이다
  const sizes: ReadonlyArray<readonly [number, number]> = [
    [160, 100],
    [160, 120],
    [600, 60],
    [60, 300],
  ];
  for (const [w, h] of sizes) {
    for (const bw of WIDTHS) {
      it(`${w}×${h} 굵기 ${bw}: 띠 가운데 선을 걸으면 꼭짓점 대시도 다른 대시와 같은 길이`, () => {
        const inset = bw / 2;
        const pts = diamondInner(w, h, inset);
        const on = pts.map((p) => {
          const { length, d } = outlinePoint(SHAPE_CODE.diamond, w, h, p[0], p[1], inset);
          return dashOn(d, fitDash(length, bw));
        });
        const r = runs(pts, on, true);
        const { dash } = nominalDash(bw);
        for (const len of r.on) expect(len).toBeGreaterThan(dash - 0.3);
        for (const len of r.on) expect(len).toBeLessThan(dash + 0.3);
        for (const len of r.off) expect(len).toBeGreaterThan(0.1);
      });

      it(`${w}×${h} 굵기 ${bw}: 띠 안쪽 모서리(좌우·위아래 꼭짓점)도 칠한다`, () => {
        const hx = w / 2;
        const hy = h / 2;
        const l = Math.hypot(hx, hy);
        const inset = bw / 2;
        const f = (x: number, y: number): boolean => {
          const { length, d } = outlinePoint(SHAPE_CODE.diamond, w, h, x, y, inset);
          return dashOn(d, fitDash(length, bw));
        };
        const sx = (bw * l) / hy;
        const sy = (bw * l) / hx;
        // 안쪽 모서리는 가운데 선 꼭짓점에서 변 방향으로 inset / tan(반각)만큼 더 들어간다. 반 대시 안이면 칠한다
        // (아주 뾰족한 꼭짓점은 그 거리가 반 대시보다 길어, 이어진 대시는 가운데 선 시험이 본다)
        const half = nominalDash(bw).dash / 2;
        if ((inset * hx) / hy < half) {
          expect(f(w - sx + 0.01, hy)).toBe(true);
          expect(f(sx - 0.01, hy)).toBe(true);
        }
        if ((inset * hy) / hx < half) {
          expect(f(hx, sy - 0.01)).toBe(true);
          expect(f(hx, h - sy + 0.01)).toBe(true);
        }
      });
    }
  }

  it('안쪽 거리 0(기본값)이면 예전처럼 바깥 꼭짓점에서 잰다', () => {
    expect(outlinePoint(SHAPE_CODE.diamond, 160, 100, 120, 25)).toEqual(
      outlinePoint(SHAPE_CODE.diamond, 160, 100, 120, 25, 0),
    );
  });
});

describe('배율 — 무늬는 월드 px', () => {
  it('fitDash·outlinePoint는 배율을 받지 않는다(옮겨도 무늬가 물건에 붙어 있다)', () => {
    expect(fitDash.length).toBe(2);
    expect(outlinePoint.length).toBe(5);
  });

  it('화면에서 주기가 MIN_DASH_DEVICE_PERIOD 장치 px보다 작으면 실선으로 그린다(아주 작게 줄였을 때 깜박임 없음)', () => {
    const fit = fitDash(160, 1);
    expect(dashVisible(fit, 1)).toBe(true);
    expect(dashVisible(fit, (MIN_DASH_DEVICE_PERIOD - 0.01) / fit.period)).toBe(false);
    expect(dashVisible(fit, MIN_DASH_DEVICE_PERIOD / fit.period)).toBe(true);
    expect(dashVisible(fitDash(3, 1), 10)).toBe(false);
  });
});

describe('DASH_GLSL — 셰이더 쌍둥이', () => {
  it('같은 이름의 함수를 담는다', () => {
    for (const name of ['fitDash', 'dashOn', 'ellipseArc', 'outlinePoint'])
      expect(DASH_GLSL).toContain(`${name}(`);
    expect(DASH_GLSL).toContain(`${MIN_DASH_DEVICE_PERIOD.toFixed(1)}`);
  });
});
