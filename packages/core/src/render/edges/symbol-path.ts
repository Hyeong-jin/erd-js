// 기호 아틀라스의 경로 데이터 (SPEC-ENGINE-001 T-070, design.md §3.6).
// SVG 경로 데이터의 부분 집합(절대 좌표 M·L·H·V와 타원호 A)을 하위 경로마다 꺾은선으로 바꾼다. 타원호는 SVG 끝점 표기를
// 중심 표기로 바꾼 뒤(SVG 1.1 부록 F.6.5·F.6.6) 활꼴 높이가 허용 오차 이하가 되도록 선분으로 잘게 나눈다(평탄화).
// 둥근 끝·둥근 이음의 굵은 선은 "꺾은선까지의 거리 ≤ 굵기 ÷ 2"로 판정한다(선분마다 둥근 끝을 단 캡슐의 합이 곧 둥근 끝 + 둥근 이음).
// 순수 계산만 둔다(REQ-ENG-024). 아틀라스는 컨텍스트 복원 때 이 CPU 계산으로 다시 만든다.

export type Point = readonly [number, number];

/** 호 평탄화 허용 오차(월드 px): 선분과 원 사이 활꼴 높이의 상한 */
const ARC_TOLERANCE = 0.01;

/**
 * 타원호를 선분으로 나눈 점들(시작점은 빼고 끝점은 넣는다). rx·ry가 0이면 끝점까지 직선, 시작과 끝이 같으면 빈 목록(SVG 규칙).
 * phiDeg는 x축 회전(도), largeArc·sweep은 SVG 플래그(sweep 참 = 각도가 느는 쪽, 화면 좌표에서 시계 방향)
 */
export function flattenArc(
  start: Point,
  rx: number,
  ry: number,
  phiDeg: number,
  largeArc: boolean,
  sweep: boolean,
  end: Point,
): Point[] {
  const [x0, y0] = start;
  const [x1, y1] = end;
  if (x0 === x1 && y0 === y1) return [];
  let a = Math.abs(rx);
  let b = Math.abs(ry);
  if (a === 0 || b === 0) return [end];
  const phi = (phiDeg * Math.PI) / 180;
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  // F.6.5 1단계: 회전한 좌표계에서 시작점
  const dx = (x0 - x1) / 2;
  const dy = (y0 - y1) / 2;
  const xp = cos * dx + sin * dy;
  const yp = -sin * dx + cos * dy;
  // F.6.6: 반지름이 모자라면 키운다
  const lambda = (xp * xp) / (a * a) + (yp * yp) / (b * b);
  if (lambda > 1) {
    a *= Math.sqrt(lambda);
    b *= Math.sqrt(lambda);
  }
  // 2단계: 중심(회전한 좌표계)
  const num = a * a * b * b - a * a * yp * yp - b * b * xp * xp;
  const den = a * a * yp * yp + b * b * xp * xp;
  const coef = (largeArc === sweep ? -1 : 1) * Math.sqrt(Math.max(0, num / den));
  const cxp = (coef * a * yp) / b;
  const cyp = (-coef * b * xp) / a;
  // 3단계: 중심(원래 좌표계)
  const cx = cos * cxp - sin * cyp + (x0 + x1) / 2;
  const cy = sin * cxp + cos * cyp + (y0 + y1) / 2;
  // 4단계: 시작 각과 도는 각
  const angle = (ux: number, uy: number, vx: number, vy: number): number => {
    const dot = (ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy));
    const t = Math.acos(Math.min(1, Math.max(-1, dot)));
    return ux * vy - uy * vx < 0 ? -t : t;
  };
  const ux = (xp - cxp) / a;
  const uy = (yp - cyp) / b;
  const theta = angle(1, 0, ux, uy);
  let delta = angle(ux, uy, (-xp - cxp) / a, (-yp - cyp) / b);
  if (!sweep && delta > 0) delta -= 2 * Math.PI;
  else if (sweep && delta < 0) delta += 2 * Math.PI;
  // 활꼴 높이 r(1 - cos(θ/2)) ≤ 허용 오차가 되는 한 칸 각
  const r = Math.max(a, b);
  const step = 2 * Math.acos(Math.max(-1, 1 - ARC_TOLERANCE / r));
  const n = Math.max(1, Math.ceil(Math.abs(delta) / step));
  const out: Point[] = [];
  for (let k = 1; k < n; k++) {
    const t = theta + (delta * k) / n;
    const ex = a * Math.cos(t);
    const ey = b * Math.sin(t);
    out.push([cos * ex - sin * ey + cx, sin * ex + cos * ey + cy]);
  }
  out.push(end);
  return out;
}

/** 명령마다 받는 숫자 수 */
const ARITY: Readonly<Record<string, number>> = { M: 2, L: 2, H: 1, V: 1, A: 7 };

/**
 * 경로 데이터 → 하위 경로마다 꺾은선. 절대 좌표 M·L·H·V·A만 받는다(그 밖 명령, 잘못된 숫자, M 없는 시작은 예외).
 * M 뒤에 이어진 좌표 쌍은 SVG처럼 L로 읽는다
 */
export function parsePath(d: string): Point[][] {
  // 쉼표는 공백과 같다
  const tokens = (d.match(/[A-Za-z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?|[^\s,]/g) ??
    []) as string[];
  const paths: Point[][] = [];
  let current: Point[] = [];
  let pen: Point = [0, 0];
  let k = 0;
  const number = (): number => {
    const t = tokens[k++];
    const v = Number(t ?? Number.NaN);
    if (!Number.isFinite(v)) throw new SyntaxError(`invalid number in path: ${String(t)}`);
    return v;
  };
  const isNumber = (t: string | undefined): boolean => t !== undefined && /^[-+.\d]/.test(t);
  while (k < tokens.length) {
    const cmd = tokens[k++] as string;
    if (ARITY[cmd] === undefined) throw new SyntaxError(`unsupported path command: ${cmd}`);
    if (cmd !== 'M' && paths.length === 0) throw new SyntaxError('path must start with M');
    let next = cmd;
    do {
      switch (next) {
        case 'M':
          pen = [number(), number()];
          current = [pen];
          paths.push(current);
          break;
        case 'L':
          pen = [number(), number()];
          current.push(pen);
          break;
        case 'H':
          pen = [number(), pen[1]];
          current.push(pen);
          break;
        case 'V':
          pen = [pen[0], number()];
          current.push(pen);
          break;
        default: {
          const [rx, ry, phi, large, sweep, x, y] = Array.from({ length: 7 }, number) as [
            number,
            number,
            number,
            number,
            number,
            number,
            number,
          ];
          const end: Point = [x, y];
          current.push(...flattenArc(pen, rx, ry, phi, large !== 0, sweep !== 0, end));
          pen = end;
        }
      }
      // M 뒤에 이어진 좌표 쌍은 L이다(SVG)
      if (next === 'M') next = 'L';
    } while (isNumber(tokens[k]));
  }
  return paths;
}

/** 점 (x, y)에서 꺾은선들까지의 최소 거리. 점 하나뿐인 하위 경로는 그 점까지의 거리 */
export function strokeDistance(paths: readonly (readonly Point[])[], x: number, y: number): number {
  let best = Infinity;
  for (const path of paths) {
    if (path.length === 1) {
      const [px, py] = path[0] as Point;
      best = Math.min(best, Math.hypot(x - px, y - py));
      continue;
    }
    for (let i = 1; i < path.length; i++) {
      const [ax, ay] = path[i - 1] as Point;
      const [bx, by] = path[i] as Point;
      const dx = bx - ax;
      const dy = by - ay;
      const len2 = dx * dx + dy * dy;
      const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2));
      best = Math.min(best, Math.hypot(x - (ax + t * dx), y - (ay + t * dy)));
    }
  }
  return best;
}
