// 끝 기호 선 부품 (SPEC-ENGINE-001 T-093, design.md §3.4 "끝 기호(IE)"·"끝 기호(IDEF1X)"·"끝 기호 그리기", §3.5, D-21, D-25).
// 끝 기호를 아틀라스 칸이 아니라 끝 기호 선 부품(선분·고리·원판·빈 마름모)으로 둔다. 획은 관계선과 같은 화면 굵기라 부품에는 굵기가 없고,
// 크기와 자리(월드 px)만 표기 설정에서 온다. 부품 좌표는 끝 좌표다: 옆면 x = 0에서 바깥쪽이 +x, 관계선 y = 0, 위가 −y.
// 왼쪽 옆면 끝에서는 x를 뒤집되, IDEF1X 글자 P·Z·1은 뒤집지 않고 가로로만 옮긴다(글자는 늘 바로 선다, AC-ENG-008 (9)).
// 순수 계산이다(REQ-ENG-024).
import type { ChildCardinality, Notation, ParentCardinality } from '../../model/types.js';
import { NOTATION } from '../notation.js';
import type { MarkerShape } from '../render-data/markers.js';
import type { TableSide } from './route.js';

export type MarkerKind =
  | 'ie-one'
  | 'ie-zeroOrOne'
  | 'ie-oneOrMany'
  | 'ie-zeroOrMany'
  | 'idef1x-dot'
  | 'idef1x-dot-p'
  | 'idef1x-dot-z'
  | 'idef1x-dot-1'
  | 'idef1x-diamond';

/** 부품 하나: 이름('bar' | 'crow' | 'ring' | 'disc' | 'diamond' | 'letter-P' | 'letter-Z' | 'letter-1')과 끝 좌표 도형 */
export interface MarkerPart {
  readonly part: string;
  readonly shape: MarkerShape;
}

const HALF = NOTATION.endSymbolSize / 2;
const R = NOTATION.circleDiameter / 2;
const IE = NOTATION.ieEndDistance;
const [BAR_NEAR, BAR_FAR] = NOTATION.barOffsets;
const DIAMOND = NOTATION.idef1xEndDistance.diamond;
const L = NOTATION.idef1xLetter;
/** 글자 상자: 바깥쪽 LL ~ LR, 선 위 LT ~ LB(y는 음수) */
const LL = L.offset;
const LR = L.offset + L.width;
const LT = -(L.lift + L.height);
const LB = -L.lift;
const LM = LT + L.height / 2;

const line = (part: string, x0: number, y0: number, x1: number, y1: number): MarkerPart => ({
  part,
  shape: { type: 'line', x0, y0, x1, y1 },
});
const bar = (x: number) => line('bar', x, -HALF, x, HALF);
/** 원: 바깥쪽 끝이 end에 오도록(가운데 = end − 반지름) */
const ring = (end: number): MarkerPart => ({
  part: 'ring',
  shape: { type: 'ring', cx: end - R, cy: 0, r: R },
});
/** 까마귀발: 발끝(옆면, 벌어짐 14)에서 길이 14 지점으로 모인다 */
const crow = [-HALF, HALF].map((y) => line('crow', 0, y, NOTATION.endSymbolSize, 0));
/** 꺾은선 → 선분 부품들 */
const polyline = (part: string, points: readonly (readonly [number, number])[]): MarkerPart[] =>
  points.slice(1).map((b, k) => {
    const a = points[k] as readonly [number, number];
    return line(part, a[0], a[1], b[0], b[1]);
  });
/** 점(지름 9, 옆면에 붙음) */
const DOT: MarkerPart = { part: 'disc', shape: { type: 'disc', cx: R, cy: 0, r: R } };

// 글자 모양은 M8b-3에서 승인한 꺾은선 그대로다(design.md §3.4, D-21)
const LETTERS: Readonly<Record<'p' | 'z' | '1', readonly MarkerPart[]>> = {
  // P: 세로 줄기 + 위쪽 절반의 모서리를 깎은 고리(선분 6)
  p: polyline('letter-P', [
    [LL, LB],
    [LL, LT],
    [LR - 1.5, LT],
    [LR, LT + 1.5],
    [LR, LM - 1.5],
    [LR - 1.5, LM],
    [LL, LM],
  ]),
  // Z: 위 가로 → 대각선 → 아래 가로(선분 3)
  z: polyline('letter-Z', [
    [LL, LT],
    [LR, LT],
    [LL, LB],
    [LR, LB],
  ]),
  // 1: 가운데 세로 줄기, 왼쪽 위 깃, 상자 너비 받침(선분 3)
  '1': [
    line('letter-1', LL + L.width / 2, LT, LL + L.width / 2, LB),
    line('letter-1', LL + L.width / 2 - 2, LT + 2, LL + L.width / 2, LT),
    line('letter-1', LL, LB, LR, LB),
  ],
};

const PARTS: Readonly<Record<MarkerKind, readonly MarkerPart[]>> = {
  // IE(까마귀발): 테이블에 붙은 쪽이 최대(까마귀발 = 여럿, 막대 = 하나), 바깥쪽이 최소(원 = 0, 막대 = 1)
  'ie-one': [bar(BAR_NEAR), bar(BAR_FAR)],
  'ie-zeroOrOne': [bar(BAR_NEAR), ring(IE.zeroOrOne)],
  'ie-oneOrMany': [...crow, bar(IE.oneOrMany)],
  'ie-zeroOrMany': [...crow, ring(IE.zeroOrMany)],
  // IDEF1X: 자식 끝 점(+ P·Z·1), 부모가 선택적(zeroOrOne)이면 부모 끝 빈 마름모(길이 14, 높이 9)
  'idef1x-dot': [DOT],
  'idef1x-dot-p': [DOT, ...LETTERS.p],
  'idef1x-dot-z': [DOT, ...LETTERS.z],
  'idef1x-dot-1': [DOT, ...LETTERS['1']],
  'idef1x-diamond': [
    {
      part: 'diamond',
      shape: {
        type: 'diamond',
        points: [
          [0, 0],
          [DIAMOND / 2, -R],
          [DIAMOND, 0],
          [DIAMOND / 2, R],
        ],
      },
    },
  ],
};

/** 끝 기호의 부품(끝 좌표) */
export const markerParts = (kind: MarkerKind): readonly MarkerPart[] => PARTS[kind];

/**
 * 관계 끝의 카디널리티 기호(REQ-ENG-008). 없으면 null.
 * IE는 부모·자식 모두 기호가 있다. IDEF1X는 자식 끝에 점(+P·Z·1)을, 부모 끝에는 선택적(zeroOrOne)이면 빈 마름모, 여럿(다대다)이면 점을 둔다.
 */
export function endMarkerKind(
  notation: Notation,
  role: 'parent' | 'child',
  cardinality: ParentCardinality | ChildCardinality,
): MarkerKind | null {
  if (notation === 'ie') return `ie-${cardinality}`;
  if (role === 'parent')
    return cardinality === 'zeroOrOne'
      ? 'idef1x-diamond'
      : cardinality === 'one'
        ? null
        : 'idef1x-dot';
  return cardinality === 'zeroOrMany'
    ? 'idef1x-dot'
    : `idef1x-dot-${cardinality === 'oneOrMany' ? 'p' : cardinality === 'one' ? '1' : 'z'}`;
}

/** 위아래 변의 끝: 부품을 눕힌다(바깥쪽이 ±y). 글자는 돌리지 않고 선 오른쪽, 같은 거리에 바로 세운다 */
function placeUpright(
  parts: readonly MarkerPart[],
  x: number,
  y: number,
  dir: 1 | -1,
): MarkerShape[] {
  return parts.map(({ part, shape }) => {
    const at = part.startsWith('letter')
      ? (u: number, v: number): [number, number] => [
          x + L.lift + u - LL,
          y + v - (dir > 0 ? LT - LL : LB + LL),
        ]
      : (u: number, v: number): [number, number] => [x + v, y + dir * u];
    switch (shape.type) {
      case 'line': {
        const [x0, y0] = at(shape.x0, shape.y0);
        const [x1, y1] = at(shape.x1, shape.y1);
        return { type: 'line', x0, y0, x1, y1 };
      }
      case 'diamond':
        return { type: 'diamond', points: shape.points.map(([u, v]) => at(u, v)) };
      default: {
        const [cx, cy] = at(shape.cx, shape.cy);
        return { type: shape.type, cx, cy, r: shape.r };
      }
    }
  });
}

/**
 * 끝 좌표 부품을 끝 (x, y, 변)에 놓은 월드 도형. 왼쪽 옆면(side −1)이면 x를 뒤집고,
 * 글자는 뒤집지 않고 글자 상자를 옆면 왼쪽 같은 거리로 옮긴다(−(LL + LR))
 */
export function placeParts(
  parts: readonly MarkerPart[],
  x: number,
  y: number,
  side: TableSide,
): MarkerShape[] {
  if (Math.abs(side) === 2) return placeUpright(parts, x, y, side > 0 ? 1 : -1);
  return parts.map(({ part, shape }) => {
    const fx = part.startsWith('letter')
      ? (v: number) => x + (side > 0 ? v : v - LL - LR)
      : (v: number) => x + side * v;
    switch (shape.type) {
      case 'line':
        return {
          type: 'line',
          x0: fx(shape.x0),
          y0: y + shape.y0,
          x1: fx(shape.x1),
          y1: y + shape.y1,
        };
      case 'diamond':
        return { type: 'diamond', points: shape.points.map(([px, py]) => [fx(px), y + py]) };
      default:
        return { type: shape.type, cx: fx(shape.cx), cy: y + shape.cy, r: shape.r };
    }
  });
}
