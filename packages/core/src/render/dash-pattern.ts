// 캔버스 물건 점선 테두리 맞춤 순수 모듈 (SPEC-CANVAS-001 REQ-CAN-007, 모서리 끊김 고침 2026-12-09)과 그 GLSL 쌍둥이.
// 버그: 예전 셰이더는 대시를 변마다 시작점에서 고정 주기로 잘라, 변 끝·둥근 모서리 호에 대시보다 짧은 조각이 따로 남았다.
// 규칙:
// - 둘레를 "변"으로 나눈다. 변 = 닻에서 닻까지. 닻은 사각형·마름모 꼭짓점, 둥근 사각형 모서리 호의 가운데,
//   타원(원통 뚜껑·바닥 포함)의 축 끝, 원통 몸통 옆선과 호가 만나는 점이다.
// - 변마다 정수 n개 주기를 넣는다: n = round(길이 / 기본 주기), 주기 = 길이 / n(대시 길이는 그대로, 틈만 늘거나 준다).
// - 변 양 끝은 반 대시다. 그래서 닻에서 두 변의 반 대시가 이어져 꺾인 대시 하나가 되고, 동떨어진 조각이 생기지 않는다.
//   타원은 같은 4분의 1 호 넷이라 둘레 전체에 정수 개 주기가 들어가 이음매가 없다.
// - 기본 주기보다 짧은 변은 실선이다(양 끝 닻의 대시와 이어져 끊김이 없다).
// - 길이는 모두 월드 px다. 배율을 바꾸면 무늬가 함께 커지고 작아지며, 화면을 옮겨도 무늬가 물건에 붙어 있다.
//   화면에서 주기가 MIN_DASH_DEVICE_PERIOD 장치 px보다 작아지면 실선으로 그린다(픽셀보다 잘게 잘려 깜박이지 않게).
import { cylinderLid, roundedRadius } from './render-data/canvas-objects.js';

/** 화면에서 이보다 짧은 주기(장치 px)는 실선으로 그린다 */
export const MIN_DASH_DEVICE_PERIOD = 3;
/** 타원 4분의 1 호를 이심 이각 같은 간격 꺾은선 몇 마디로 재는가 */
const ARC_STEPS = 16;
const HALF_PI = Math.PI / 2;
const QUARTER_PI = Math.PI / 4;

/** 변 하나의 맞춘 무늬. count 0 = 실선 */
export interface DashFit {
  readonly count: number;
  /** 맞춘 주기(월드 px). 실선이면 0 */
  readonly period: number;
  /** 대시 길이(월드 px) */
  readonly dash: number;
}

/** 기본 대시·틈(월드 px) = max(4, 3w)·max(3, 2w). w = 테두리 굵기(CSS px) */
export const nominalDash = (width: number): { dash: number; gap: number } => ({
  dash: Math.max(4, 3 * width),
  gap: Math.max(3, 2 * width),
});

/** 길이 length(월드 px)인 변에 정수 개 주기를 맞춘다. 기본 주기보다 짧으면 실선 */
export function fitDash(length: number, width: number): DashFit {
  const { dash, gap } = nominalDash(width);
  const p = dash + gap;
  if (length < p) return { count: 0, period: 0, dash };
  const count = Math.floor(length / p + 0.5);
  return { count, period: length / count, dash };
}

/** 변 끝에서 d(월드 px) 떨어진 곳을 칠하는가. 양 끝은 반 대시, 무늬는 변 가운데를 두고 대칭 */
export function dashOn(d: number, fit: DashFit): boolean {
  if (fit.count === 0) return true;
  const u = (((d + 0.5 * fit.dash) % fit.period) + fit.period) % fit.period;
  return u < fit.dash;
}

/** 화면 배율 scale(월드 → 장치 px)에서 점선으로 그리는가(실선 변·너무 잘게 줄어든 무늬는 실선) */
export const dashVisible = (fit: DashFit, scale: number): boolean =>
  fit.count > 0 && fit.period * scale >= MIN_DASH_DEVICE_PERIOD;

/**
 * 반축 a(가로)·b(세로) 타원에서 가로 축 끝(이심 이각 0)부터 이심 이각 e(0..π/2)까지 호 길이.
 * 같은 각 간격 꺾은선 ARC_STEPS 마디로 잰다: 늘 늘어나고, e = π/2에서 4분의 1 둘레와 정확히 같은 값이다
 */
export function ellipseArc(a: number, b: number, e: number): number {
  const step = HALF_PI / ARC_STEPS;
  let s = 0;
  let px = a;
  let py = 0;
  for (let k = 1; k <= ARC_STEPS; k++) {
    const t = k * step;
    const cx = a * Math.cos(t);
    const cy = b * Math.sin(t);
    const len = Math.hypot(cx - px, cy - py);
    if (t >= e) return s + len * (1 - (t - e) / step);
    s += len;
    px = cx;
    py = cy;
  }
  return s;
}

/**
 * 첫 사분면으로 접은 점(ax, ay)을 반축 a·b 타원 위로 옮긴 이심 이각(0..π/2). 세로·가로로 옮긴 두 각 가운데 곡선에 더 가까운 쪽:
 * 테두리 띠 두께 안에서 둘레 거리가 거의 같게 나와 납작한 타원(원통 뚜껑)에서도 대시가 번지지 않는다
 * (예전 식인 정규 좌표 반지름 방향은 납작한 타원에서 7 px 넘게 번졌다). 곡선 위 점이면 정확히 그 점의 각이다
 */
export function ellipseAngle(a: number, b: number, ax: number, ay: number): number {
  // 세로로 옮긴 각과 가로로 옮긴 각 가운데 곡선 위 점이 더 가까운 쪽(납작한 타원의 뾰족한 끝·위아래 호가 겹치는 가운데 줄도 맞게 간다)
  const ev = Math.acos(Math.min(1, ax / a));
  const eh = Math.asin(Math.min(1, ay / b));
  const dv = Math.hypot(a * Math.cos(ev) - ax, b * Math.sin(ev) - ay);
  const dh = Math.hypot(a * Math.cos(eh) - ax, b * Math.sin(eh) - ay);
  return dv <= dh ? ev : eh;
}

/** 둥근 사각형(R = 0이면 사각형) 가로 변·세로 변 길이: 곧은 부분 + 두 모서리 호의 절반씩 */
const sideLengths = (w: number, h: number, R: number): [number, number] => [
  w - 2 * R + HALF_PI * R,
  h - 2 * R + HALF_PI * R,
];

/**
 * 모양(셰이더 v_kind: 0 사각형, 1 둥근 사각형, 2 타원, 3 마름모, 4 원통, 5 메모 = 사각형)의 변 길이 목록(월드 px).
 * 원통: 위 뚜껑 4분의 1 호 넷(바깥 둘·뚜껑 선 둘), 몸통 옆선 둘, 아래 4분의 1 호 둘
 */
export function outlineSides(kind: number, w: number, h: number): number[] {
  switch (kind) {
    case 1: {
      const [lh, lv] = sideLengths(w, h, roundedRadius(w, h));
      return [lh, lv, lh, lv];
    }
    case 2: {
      const q = ellipseArc(w / 2, h / 2, HALF_PI);
      return [q, q, q, q];
    }
    case 3: {
      const l = Math.hypot(w / 2, h / 2);
      return [l, l, l, l];
    }
    case 4: {
      const lid = cylinderLid(h);
      const q = ellipseArc(w / 2, lid / 2, HALF_PI);
      return [q, q, q, q, h - lid, h - lid, q, q];
    }
    default:
      return [w, h, w, h];
  }
}

/**
 * 테두리 위 점(물건 안 좌표 x, y, 월드 px)이 속한 변의 길이와 그 변 한 끝에서의 거리 d.
 * 무늬가 변 가운데를 두고 대칭이라 어느 끝에서 재도 된다(그래서 사분면을 접어 잰다).
 * inset(월드 px) = 테두리 띠 굵기의 절반. 마름모만 쓴다: 띠 가운데 선의 꼭짓점을 닻으로 삼고 그 선 길이에 무늬를 맞춘다
 * (뾰족한 꼭짓점에서 띠 안쪽 모서리가 반 대시보다 멀어 꼭짓점 대시가 작은 쐐기로 끊겨 보이던 것을 고침, 2026-12-09)
 */
export function outlinePoint(
  kind: number,
  w: number,
  h: number,
  x: number,
  y: number,
  inset = 0,
): { length: number; d: number } {
  const hx = w / 2;
  const hy = h / 2;
  const px = x - hx;
  const py = y - hy;
  const ax = Math.abs(px);
  const ay = Math.abs(py);
  switch (kind) {
    case 2:
      return {
        length: ellipseArc(hx, hy, HALF_PI),
        d: ellipseArc(hx, hy, ellipseAngle(hx, hy, ax, ay)),
      };
    case 3: {
      // 오른쪽 꼭짓점 (hx, 0)에서 아래 꼭짓점 (0, hy) 쪽으로 잰다. 띠 가운데 선의 두 꼭짓점은 변 방향으로
      // 오른쪽 끝에서 m1 = inset·hx/hy, 위아래 끝에서 m2 = inset·hy/hx 안쪽이다(꼭짓점 반각의 탄젠트로 나눈 값)
      const l = Math.hypot(hx, hy);
      const m1 = (inset * hx) / hy;
      const lc = l - m1 - (inset * hy) / hx;
      // 가운데 선이 없을 만큼 작은 마름모는 실선(길이 0)
      if (lc <= 0) return { length: 0, d: 0 };
      return { length: lc, d: Math.min(lc, Math.max(0, ((hx - ax) * hx + ay * hy) / l - m1)) };
    }
    case 4: {
      const lid = cylinderLid(h);
      const b = lid / 2;
      // 타원 가운데 y(위 뚜껑·바닥). 몸통에서는 옆선·뚜껑 선(위 타원 아래 호)·바닥 앞 호 가운데 가장 가까운 것.
      // 바닥 앞 호를 빼면 띠가 바닥 가운데 줄을 넘는 납작한 원통에서 그 줄 위 띠 조각이 옆선 끝(늘 칠함)이 되어
      // 옆선 사이에 곧은 실선이 그어졌다(2026-12-09 고침)
      let cy = -1;
      if (y < b) cy = b;
      else if (y > h - b) cy = h - b;
      else {
        const s = b * Math.sqrt(Math.max(0, 1 - (px / hx) ** 2));
        const side = hx - ax;
        const toLid = Math.abs(y - b - s);
        const toBottom = Math.abs(y - (h - b) - s);
        if (toLid < side && toLid <= toBottom) cy = b;
        else if (toBottom < side) cy = h - b;
      }
      if (cy < 0) return { length: h - lid, d: y - b };
      return {
        length: ellipseArc(hx, b, HALF_PI),
        d: ellipseArc(hx, b, ellipseAngle(hx, b, ax, Math.abs(y - cy))),
      };
    }
    default: {
      const R = kind === 1 ? roundedRadius(w, h) : 0;
      const [lh, lv] = sideLengths(w, h, R);
      const kx = ax - (hx - R);
      const ky = ay - (hy - R);
      if (R > 0 && kx > 0 && ky > 0) {
        // 모서리 호: 호 가운데(π/4)가 닻. 그보다 세로 변 쪽이면 세로 변, 아니면 가로 변
        const phi = Math.atan2(ky, kx);
        return phi < QUARTER_PI
          ? { length: lv, d: (QUARTER_PI - phi) * R }
          : { length: lh, d: (phi - QUARTER_PI) * R };
      }
      return Math.min(x, w - x) < Math.min(y, h - y)
        ? { length: lv, d: lv / 2 + py }
        : { length: lh, d: lh / 2 + px };
    }
  }
}

/** 셰이더 sdBox·sdEllipse의 CPU 쌍둥이(가운데 원점, 반너비 bx·by / 반축 a·b) */
const sdBox = (px: number, py: number, bx: number, by: number): number => {
  const dx = Math.abs(px) - bx;
  const dy = Math.abs(py) - by;
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0);
};
const sdEllipse = (px: number, py: number, a: number, b: number): number => {
  const k1 = Math.hypot(px / a, py / b);
  const k2 = Math.hypot(px / (a * a), py / (b * b));
  return (k1 * (k1 - 1)) / Math.max(k2, 1e-6);
};

/**
 * 원통 윤곽 안쪽 깊이(월드 px, 바깥이면 음수 = 바깥 거리). 셰이더가 테두리 띠(깊이 < 굵기)와 덮임을 이 값으로 정한다.
 * 바깥은 몸통 사각형·위아래 타원 거리의 min(정확). 안쪽은 진짜 경계 셋 — 옆선, 위 뚜껑 바깥(위) 호, 바닥 앞(아래) 호 — 까지 거리의
 * 가장 작은 값이다. 호까지는 세로 거리를 기울기로 나눈 1차 근사. 예전처럼 안쪽도 min으로 재면 몸통 사각형 아래 변(바닥 가운데 줄)이
 * 경계처럼 쳐져, 그 줄에서 굵기 안인 바닥 뒤쪽 반 호가 띠로 그려졌다(2026-12-09 고침). 뚜껑 선(위 타원 아래 호)은 셰이더가 따로 긋는다
 */
export function cylinderDepth(w: number, h: number, x: number, y: number): number {
  const hx = w / 2;
  const hy = h / 2;
  const b = cylinderLid(h) / 2;
  const px = x - hx;
  const py = y - hy;
  const out = Math.min(
    sdBox(px, py, hx, hy - b),
    Math.min(sdEllipse(px, py - (b - hy), hx, b), sdEllipse(px, py - (hy - b), hx, b)),
  );
  if (out > 0) return -out;
  const u = Math.min(Math.abs(px) / hx, 1);
  const q = Math.sqrt(Math.max(1e-6, 1 - u * u));
  const s = b * q;
  // 호 높이 s(x) = b·√(1 − u²)의 기울기 크기 = (b / hx)·u / √(1 − u²)
  const g = Math.hypot(1, ((b / hx) * u) / q);
  return Math.max(0, Math.min(hx - Math.abs(px), (h - b + s - y) / g, (y - (b - s)) / g));
}

// @MX:WARN: [AUTO] GLSL 쌍둥이 — 위 CPU 함수와 한 식씩 같아야 한다(dashOn은 dashVisible까지 합친 꼴)
// @MX:REASON: 식을 한쪽만 바꾸면 유닛 시험(CPU)은 통과하고 화면의 점선만 모서리에서 다시 끊긴다
/**
 * 셰이더 쌍둥이(highp). roundedRadius·cylinderLid 식을 품는다. fitDash는 vec2(주기, 대시)(주기 0 = 실선),
 * outlinePoint는 vec2(변 길이, 끝에서 거리), dashOn은 배율(월드 → 장치 px)을 받아 너무 잘게 줄어든 무늬를 실선으로 친다
 */
export const DASH_GLSL = `
highp vec2 fitDash(highp float len, highp float w) {
  highp float dash = max(4.0, 3.0 * w);
  highp float p = dash + max(3.0, 2.0 * w);
  if (len < p) return vec2(0.0, dash);
  return vec2(len / floor(len / p + 0.5), dash);
}
bool dashOn(highp float d, highp vec2 fit, highp float scale) {
  if (fit.x * scale < ${MIN_DASH_DEVICE_PERIOD.toFixed(1)}) return true;
  return mod(d + 0.5 * fit.y, fit.x) < fit.y;
}
highp float ellipseArc(highp float a, highp float b, highp float e) {
  highp float dt = ${HALF_PI.toFixed(10)} / ${ARC_STEPS.toFixed(1)};
  highp float s = 0.0;
  highp vec2 prev = vec2(a, 0.0);
  for (int k = 1; k <= ${ARC_STEPS}; k++) {
    highp float t = float(k) * dt;
    highp vec2 cur = vec2(a * cos(t), b * sin(t));
    highp float len = length(cur - prev);
    if (t >= e) return s + len * (1.0 - (t - e) / dt);
    s += len;
    prev = cur;
  }
  return s;
}
highp float cylinderDepth(highp vec2 size, highp vec2 q) {
  highp vec2 hs = 0.5 * size;
  highp vec2 p = q - hs;
  highp float b = 0.5 * min(0.15 * size.y, 16.0);
  highp float out_ = min(sdBox(p, vec2(hs.x, hs.y - b)), min(sdEllipse(p - vec2(0.0, b - hs.y), vec2(hs.x, b)), sdEllipse(p - vec2(0.0, hs.y - b), vec2(hs.x, b))));
  if (out_ > 0.0) return -out_;
  highp float u = min(abs(p.x) / hs.x, 1.0);
  highp float k = sqrt(max(1e-6, 1.0 - u * u));
  highp float s = b * k;
  highp float g = length(vec2(1.0, (b / hs.x) * u / k));
  return max(0.0, min(hs.x - abs(p.x), min((size.y - b + s - q.y) / g, (q.y - (b - s)) / g)));
}
highp float ellipseAngle(highp float a, highp float b, highp float ax, highp float ay) {
  highp float ev = acos(min(1.0, ax / a));
  highp float eh = asin(min(1.0, ay / b));
  highp float dv = length(vec2(a * cos(ev) - ax, b * sin(ev) - ay));
  highp float dh = length(vec2(a * cos(eh) - ax, b * sin(eh) - ay));
  return dv <= dh ? ev : eh;
}
highp vec2 outlinePoint(int kind, highp vec2 size, highp vec2 q, highp float inset) {
  highp vec2 hs = 0.5 * size;
  highp vec2 p = q - hs;
  highp vec2 a = abs(p);
  if (kind == 2) {
    return vec2(ellipseArc(hs.x, hs.y, ${HALF_PI.toFixed(10)}), ellipseArc(hs.x, hs.y, ellipseAngle(hs.x, hs.y, a.x, a.y)));
  }
  if (kind == 3) {
    highp float l = length(hs);
    highp float m1 = inset * hs.x / hs.y;
    highp float lc = l - m1 - inset * hs.y / hs.x;
    if (lc <= 0.0) return vec2(0.0, 0.0);
    return vec2(lc, clamp(((hs.x - a.x) * hs.x + a.y * hs.y) / l - m1, 0.0, lc));
  }
  if (kind == 4) {
    highp float lid = min(0.15 * size.y, 16.0);
    highp float b = 0.5 * lid;
    highp float cy = -1.0;
    if (q.y < b) cy = b;
    else if (q.y > size.y - b) cy = size.y - b;
    else {
      highp float s = b * sqrt(max(0.0, 1.0 - (p.x / hs.x) * (p.x / hs.x)));
      highp float side = hs.x - a.x;
      highp float toLid = abs(q.y - b - s);
      highp float toBottom = abs(q.y - (size.y - b) - s);
      if (toLid < side && toLid <= toBottom) cy = b;
      else if (toBottom < side) cy = size.y - b;
    }
    if (cy < 0.0) return vec2(size.y - lid, q.y - b);
    return vec2(ellipseArc(hs.x, b, ${HALF_PI.toFixed(10)}), ellipseArc(hs.x, b, ellipseAngle(hs.x, b, a.x, abs(q.y - cy))));
  }
  highp float R = kind == 1 ? min(8.0, 0.5 * min(size.x, size.y)) : 0.0;
  highp vec2 l = size - 2.0 * R + ${HALF_PI.toFixed(10)} * R;
  highp vec2 k = a - (hs - R);
  if (R > 0.0 && k.x > 0.0 && k.y > 0.0) {
    highp float phi = atan(k.y, k.x);
    return phi < ${QUARTER_PI.toFixed(10)} ? vec2(l.y, (${QUARTER_PI.toFixed(10)} - phi) * R) : vec2(l.x, (phi - ${QUARTER_PI.toFixed(10)}) * R);
  }
  return min(q.x, size.x - q.x) < min(q.y, size.y - q.y) ? vec2(l.y, 0.5 * l.y + p.y) : vec2(l.x, 0.5 * l.x + p.x);
}
`;
