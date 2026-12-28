// 경로 고정값 합법 판정 (SPEC-REL-001 REQ-REL-020, design.md §10.3, U-B2). 순수 계산만 둔다(REQ-ENG-024).
//  - 옆면: 마주 보기면 합법 쌍이 자동 결과와 같아 효과가 없다. 겹침(ㄷ자, 자기 참조 포함)이면 같은 쪽 쌍만 합법이고,
//    한쪽만 주면 다른 쪽이 따른다. 서로 다르거나 모르는 값('top' 등)이면 자동이다.
//  - 통로 거리: 통로 x = 적용된 부모 옆면 x ± laneOffset(바깥쪽이 양수). 마주 보기면 0 < laneOffset < 틈, ㄷ자면 통로가 두 테이블 바깥.
//    얻은 경로가 양 끝 사각형 내부(경계 제외)를 지나거나 세로 선분이 없으면(ㅡ자) 적용하지 않는다.
//  - 꺾임이 넷인 선: crossOffset이 있으면 옆면 둘과 거리 셋으로 선분 5개를 그대로 놓는다. 값이 모자라거나 양 끝 사각형 내부를 지나면
//    옆면·통로 거리도 쓰지 않고 자동 경로다(우회도 다시 찾는다).
// 결과 경로는 3선분 이하이거나 꼭 5선분이다(관계당 5칸 버퍼 안). 예외를 던지지 않는다.
import type { RelationshipRoute } from '../../model/types.js';
import type { Segment } from '../render-data/edges.js';
import type { Rect } from '../render-data/tables.js';
import {
  facingSide,
  loopSide,
  routeFacing,
  routeLoop,
  type DockSide,
  type EdgeRoute,
} from './route.js';

const sideOf = (value: unknown): DockSide | undefined =>
  value === 'right' ? 1 : value === 'left' ? -1 : undefined;

/** 겹침(ㄷ자) 배치에서 고정한 쪽. 마주 보기, 고정 없음, 불합법(서로 다른 쪽·모르는 값)이면 null(자동) */
export function pinnedLoopSide(
  p: Rect,
  c: Rect,
  route: RelationshipRoute | undefined,
): DockSide | null {
  if (!route || route.crossOffset !== undefined || facingSide(p, c) !== null) return null;
  const ps = sideOf(route.parentSide);
  const cs = sideOf(route.childSide);
  if (ps !== undefined && cs !== undefined && ps !== cs) return null;
  return ps ?? cs ?? null;
}

/** 선분이 사각형 내부(경계 제외)를 지나는가 */
const crosses = (s: Segment, r: Rect): boolean => {
  const open = (lo: number, hi: number, a: number, b: number): boolean =>
    lo === hi ? a < lo && lo < b : lo < b && hi > a;
  return (
    open(Math.min(s[0], s[2]), Math.max(s[0], s[2]), r.x, r.x + r.w) &&
    open(Math.min(s[1], s[3]), Math.max(s[1], s[3]), r.y, r.y + r.h)
  );
};

export interface PinInput {
  readonly p: Rect;
  readonly c: Rect;
  /** 도킹 행 세로 중심(월드) */
  readonly parentY: number;
  readonly childY: number;
  /** 자기 참조 */
  readonly self: boolean;
  readonly route: RelationshipRoute | undefined;
}

/** 통로 거리 고정이 적용될 부모 옆면(마주 보기, 고정한 ㄷ자 쪽, 자동 ㄷ자 쪽 순) */
export function pinSide({ p, c, self, route }: PinInput): DockSide {
  return (
    (self ? null : facingSide(p, c)) ?? pinnedLoopSide(p, c, route) ?? (self ? 1 : loopSide(p, c))
  );
}

const positive = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
const clear = (segments: readonly Segment[], p: Rect, c: Rect): boolean =>
  !segments.some((s) => crosses(s, p) || crosses(s, c));

/** 꺾임이 넷인 고정 경로. 가운데 줄이 도킹 행과 같은 높이면 길이 0인 선분이 남는다(테이블을 끄는 동안 자동 경로로 튀지 않게) */
function crossRoute(input: PinInput, lo: number, route: RelationshipRoute): EdgeRoute | null {
  const { p, c, parentY, childY } = input;
  const parentSide = sideOf(route.parentSide);
  const childSide = sideOf(route.childSide);
  const out = route.childLaneOffset;
  const y = parentY + Number(route.crossOffset);
  if (!parentSide || !childSide || !positive(out) || !Number.isFinite(y)) return null;
  const px = parentSide === 1 ? p.x + p.w : p.x;
  const cx = childSide === 1 ? c.x + c.w : c.x;
  const a = px + parentSide * lo;
  const b = cx + childSide * out;
  const segments: Segment[] = [
    [px, parentY, a, parentY],
    [a, parentY, a, y],
    [a, y, b, y],
    [b, y, b, childY],
    [b, childY, cx, childY],
  ];
  return clear(segments, p, c) ? { segments, parentSide, childSide } : null;
}

/** 그려진 5선분 경로의 구간 k(1 부모 쪽 세로, 2 가운데 가로, 3 자식 쪽 세로)를 at으로 옮긴 고정값(정수) */
export function crossPin(
  s: readonly Segment[],
  k: number,
  at: { readonly x: number; readonly y: number },
): RelationshipRoute {
  const [first, a, mid, b, last] = s as [Segment, Segment, Segment, Segment, Segment];
  const parentSide = a[0] > first[0] ? 1 : -1;
  const childSide = b[0] > last[2] ? 1 : -1;
  const name = (side: DockSide): string => (side === 1 ? 'right' : 'left');
  return {
    parentSide: name(parentSide),
    childSide: name(childSide),
    laneOffset: Math.round(parentSide * ((k === 1 ? at.x : a[0]) - first[0])),
    crossOffset: Math.round((k === 2 ? at.y : mid[1]) - first[1]),
    childLaneOffset: Math.round(childSide * ((k === 3 ? at.x : b[0]) - last[2])),
  };
}

// @MX:NOTE: [AUTO] 적용된 통로 거리의 관계만 자기 줄기(pin:<관계 ID>)를 갖는다(render-data/index.ts). 여기서 null이면 그 관계는
// 고정값이 없는 관계와 똑같이 자동 줄기와 옆면 공간 배정에 든다(design.md §10.3 "적용 여부와 줄기")
/** 통로 거리 고정이 적용된 경로. 적용되지 않으면(값 없음·무효·지금 배치에서 불합법·ㅡ자) null */
export function pinnedRoute(input: PinInput): EdgeRoute | null {
  const { p, c, parentY, childY, route } = input;
  const lo = route?.laneOffset;
  if (!positive(lo)) return null;
  if (route?.crossOffset !== undefined) return crossRoute(input, lo, route);
  const facing = input.self ? null : facingSide(p, c);
  let out: EdgeRoute;
  if (facing !== null) {
    const px = facing === 1 ? p.x + p.w : p.x;
    const gap = facing === 1 ? c.x - px : px - (c.x + c.w);
    if (lo >= gap) return null;
    out = routeFacing(p, c, parentY, childY, facing, px + facing * lo);
  } else {
    const side = pinSide(input);
    const pEdge = side === 1 ? p.x + p.w : p.x;
    const cEdge = side === 1 ? c.x + c.w : c.x;
    const laneX = pEdge + side * lo;
    if (side * (laneX - (side === 1 ? Math.max(pEdge, cEdge) : Math.min(pEdge, cEdge))) <= 0) {
      return null;
    }
    out = routeLoop(p, c, parentY, childY, side, laneX);
  }
  if (!out.segments.some((s) => s[0] === s[2] && s[1] !== s[3])) return null;
  return clear(out.segments, p, c) ? out : null;
}
