// 네 변에 나눠 붙인 선의 교차 줄이기 (2026-12-28 사용자 요청). 순수 계산만 둔다(REQ-ENG-024).
// 자리는 상대 테이블의 방향만 보고 정했으므로, 돌아가는 길이 정해진 뒤에는 이웃한 두 선의 자리를 바꾸면 없어지는 교차가 남는다.
// 모든 선의 길을 놓고, 한 선씩 다른 길을 보거나 같은 변의 두 선이 자리를 바꿔 보아 값이 줄면 받아들인다.
// 길 찾기와 벌리기는 우회(detour.ts·sides.ts)의 것을 그대로 쓴다. 시작 그림과 보는 차례가 지금 배치만으로 정해져 답이 늘 같다(이력 없음).
import type { Segment } from '../render-data/edges.js';
import {
  BORDER_GAP,
  bordersBeside,
  crossesLine,
  crossesRect,
  overlaps,
  pathCost,
  shiftSegment,
  spreadDetour,
  type DetourInput,
} from './detour.js';
import type { EdgeRoute, TableSide } from './route.js';
import {
  alignedPlace,
  cornerPlaces,
  endPoints,
  findSideDetour,
  freePlaces,
  isCrowded,
  placesBeside,
  routeSides,
  type SidePoint,
} from './sides.js';

/** 한 길을 다른 길들과 견줄 값: 그 길만의 값과 감싼 상자 */
interface Path {
  readonly route: EdgeRoute<TableSide>;
  readonly own: number;
  /** 테두리에 나란히 붙은 구간이 있는가 */
  readonly hugs: boolean;
  readonly box: readonly [number, number, number, number];
}
/** 두 끝 자리마다 찾아 둔 길. 테이블 자리가 그대로면 다음에도 쓴다 */
export type KnownPaths = Map<string, readonly Path[]>;

export interface TangledLine {
  readonly id: string;
  /** 두 끝 테이블 */
  readonly tables: readonly [string, string];
  readonly input: DetourInput;
  readonly known: KnownPaths;
  /** 사용자가 자리를 정한 선: 움직이지 않고 다른 선이 비킨다 */
  readonly fixed: boolean;
  route: EdgeRoute<TableSide>;
}

type Ends = readonly [SidePoint, SidePoint];
type Role = 0 | 1;
/** 한 변에 붙은 끝 하나와 그 변에서의 자리 */
interface SideOrder {
  readonly line: TangledLine;
  readonly role: Role;
  readonly at: number;
}

/** 길이(월드 px)로 친 값: 교차, 나란히 겹침, 테이블 밑으로 지남, 테두리에 나란히 붙음. 꺾임(60)보다 교차를 훨씬 무겁게 본다 */
const CROSSING = 480;
const OVERLAP = 2400;
const UNDER = 8000;
const HUG = 700;
/** 되풀이하는 횟수: 선이 많으면 줄인다(계산량이 선 수의 제곱이다) */
const passesFor = (lines: number): number => (lines > 60 ? 3 : 8);
/** 만나는 선 옆에 붙일 때의 간격 */
const LANE = 8;

function pathOf({ input }: Pick<TangledLine, 'input'>, route: EdgeRoute<TableSide>): Path {
  const { segments } = route;
  const near = [input.p, input.c, ...input.others];
  const under = segments.filter((s) => near.some((r) => crossesRect(s, r))).length;
  const hugs = segments.filter((s) => bordersBeside(input, s).length > 0).length;
  const xs = segments.flatMap((s) => [s[0], s[2]]);
  const ys = segments.flatMap((s) => [s[1], s[3]]);
  return {
    route,
    own: pathCost(segments) + UNDER * under + HUG * hugs,
    hugs: hugs > 0,
    box: [Math.min(...xs) - 8, Math.min(...ys) - 8, Math.max(...xs) + 8, Math.max(...ys) + 8],
  };
}

/** 두 길이 만나는 값 */
function meeting({ route: a, box: p }: Path, { route: b, box: q }: Path): number {
  if (p[0] > q[2] || q[0] > p[2] || p[1] > q[3] || q[1] > p[3]) return 0;
  let cost = 0;
  for (const s of a.segments) {
    // 가장 자주 도는 곳이다: 멀리 떨어진 선분(대부분)을 먼저 거른다
    const x0 = Math.min(s[0], s[2]) - 8;
    const x1 = Math.max(s[0], s[2]) + 8;
    const y0 = Math.min(s[1], s[3]) - 8;
    const y1 = Math.max(s[1], s[3]) + 8;
    for (const t of b.segments) {
      if ((t[0] > x1 && t[2] > x1) || (t[0] < x0 && t[2] < x0)) continue;
      if ((t[1] > y1 && t[3] > y1) || (t[1] < y0 && t[3] < y0)) continue;
      cost += crossesLine(s, t) ? CROSSING : overlaps(s, t) ? OVERLAP : 0;
    }
  }
  return cost;
}

/** 두 끝이 정해졌을 때의 길들(값싼 순): 통로를 어느 끝에 가까이 둘지, 몇 칸 떨어뜨릴지, 테이블을 피해 돌아갈지 */
export function pathsBetween(
  line: Pick<TangledLine, 'input' | 'known'>,
  ends: Ends,
): readonly Path[] {
  const key = ends.join();
  const known = line.known.get(key);
  if (known) return known;
  const { p, c, parentStub, childStub, others } = line.input;
  const [a, b] = ends;
  const at = ([side, x, y]: SidePoint, rank: number, count: number) => ({
    side,
    x,
    y,
    rank,
    count,
  });
  const found: EdgeRoute<TableSide>[] = [];
  for (const near of [0, 1]) {
    for (const rank of [0, 1, 3]) {
      const [from, to] = [at(a, rank, 3 - near), at(b, rank, 2 + near)];
      found.push({
        segments: routeSides(p, c, from, to, parentStub, childStub),
        parentSide: a[0],
        childSide: b[0],
      });
    }
  }
  if (found.some((r) => r.segments.some((s) => others.some((q) => crossesRect(s, q))))) {
    const around = findSideDetour(line.input, found[0] as EdgeRoute<TableSide>);
    if (around) found.push(around);
  }
  const paths = found.map((route) => pathOf(line, route)).sort((x, y) => x.own - y.own);
  line.known.set(key, paths);
  return paths;
}

/** lines의 route를 고친다. 한 걸음마다 계산량을 내놓는다(부르는 쪽이 여러 프레임에 나눈다) */
export function* untangle(lines: readonly TangledLine[]): Generator<number, void> {
  const now = new Map(lines.map((line) => [line, pathOf(line, line.route)]));
  const at = (line: TangledLine): Path => now.get(line) as Path;
  /** except를 뺀 나머지와 extra를 만나는 값 */
  const against = (path: Path, except: readonly TangledLine[], extra?: Path): number => {
    let cost = extra ? meeting(path, extra) : 0;
    for (const o of lines) if (!except.includes(o)) cost += meeting(path, at(o));
    return cost;
  };
  /** 두 끝 사이의 가장 값싼 길. limit보다 싼 것이 없으면 null */
  const best = function* (
    line: TangledLine,
    ends: Ends,
    limit: number,
    except: readonly TangledLine[],
    partner?: { readonly line: TangledLine; readonly path: Path },
  ): Generator<number, { path: Path; cost: number } | null> {
    const near = lines.flatMap((o) => (except.includes(o) ? [] : [at(o)]));
    if (partner) near.push(partner.path);
    const placed = {
      add: () => undefined,
      busy: (s: Segment) => near.some((o) => o.route.segments.some((t) => overlaps(s, t))),
    };
    let found: Path | undefined;
    let least = Infinity;
    const consider = (path: Path): void => {
      let cost = path.own;
      for (let i = 0; i < near.length && cost < least; i++) cost += meeting(path, near[i] as Path);
      if (cost < least) [found, least] = [path, cost];
    };
    const taken = lines.flatMap((o) =>
      o === line
        ? []
        : endPoints((o === partner?.line ? partner.path : at(o)).route).map(
            (e, k) => [o.tables[k], e] as const,
          ),
    );
    // 마주 보는 변이면 한쪽 끝을 다른 끝의 높이로 옮겨 곧게 편 것도 본다. 그 자리가 비어 있을 때만
    const straight = ([0, 1] as const).flatMap((role): Ends[] => {
      const { p, c } = line.input;
      const end = alignedPlace(role === 0 ? p : c, ends[role], ends[1 - role] as SidePoint);
      const table = line.tables[role];
      if (!end || taken.some(([t, e]) => t === table && isCrowded(e, end))) return [];
      return [role === 0 ? [end, ends[1]] : [ends[0], end]];
    });
    for (const between of [ends, ...straight]) {
      for (const first of pathsBetween(line, between)) {
        if (first.own >= Math.min(least, limit)) break;
        yield 0.5 + near.length / 32;
        const spread = spreadDetour(first.route, '', placed, () => line.input);
        consider(spread === first.route ? first : pathOf(line, spread));
      }
    }
    // 만나는 선의 바로 옆으로 구간을 옮겨 본다: 이웃 선보다 바깥에서 꺾으면 없어지는 교차가 있다
    for (let round = 0; round < 3 && found && (least > found.own || found.hugs); round++) {
      const path = found;
      const { segments } = path.route;
      const met = near.filter((o) => meeting(path, o) > 0).flatMap((o) => o.route.segments);
      for (let k = 1; k < segments.length - 1; k++) {
        const axis = (segments[k] as Segment)[0] === (segments[k] as Segment)[2] ? 0 : 1;
        const beside = new Set(
          [
            ...met.map((t) => [t, LANE] as const),
            ...bordersBeside(line.input, segments[k] as Segment).map(
              (t) => [t, BORDER_GAP] as const,
            ),
          ].flatMap(([t, gap]) => (t[axis] === t[axis + 2] ? [t[axis] - gap, t[axis] + gap] : [])),
        );
        for (const to of beside) {
          const next = shiftSegment(line.input, segments, k, to);
          yield 0.2 + near.length / 256;
          // 길이와 꺾임만으로 이미 비싸면 더 재지 않는다
          if (next && pathCost(next) < least)
            consider(pathOf(line, { ...path.route, segments: next }));
        }
      }
      if (found === path) break;
    }
    return found && least < limit ? { path: found, cost: least } : null;
  };

  for (let pass = 0; pass < passesFor(lines.length); pass++) {
    let changed = false;
    const sides = new Map<string, SideOrder[]>();
    // 1) 한 선씩: 같은 끝에서 다른 길, 한쪽 끝을 다른 변의 빈자리로
    for (const line of lines) {
      if (line.fixed) continue;
      const met = against(at(line), [line]);
      yield lines.length / 32;
      if (met === 0 && !at(line).hugs) continue;
      const ends = endPoints(at(line).route);
      const taken = (table: string): SidePoint[] =>
        lines
          .filter((o) => o !== line)
          .flatMap((o) => endPoints(at(o).route).filter((_, k) => o.tables[k] === table));
      const { p, c } = line.input;
      let limit = at(line).own + met - 1;
      let found: Path | null = null;
      // 다른 자리: 변마다 가운데 빈자리와, 같은 변에서 이 선과 만나는 선의 바로 옆
      const places = ([0, 1] as const).map((role): SidePoint[] => {
        const r = role === 0 ? p : c;
        const all = taken(line.tables[role]);
        const met = lines.filter((o) => o !== line && meeting(at(line), at(o)) > 0);
        const beside = met.flatMap((o) =>
          endPoints(at(o).route).filter(
            (e, k) => o.tables[k] === line.tables[role] && e[0] === ends[role][0],
          ),
        );
        return [...freePlaces(r, all), ...beside.flatMap((e) => placesBeside(r, e, all))];
      });
      // 자기 참조는 두 끝을 함께 다른 모서리로 옮긴다
      const others: readonly Ends[] =
        p === c
          ? cornerPlaces(p, taken(line.tables[0]))
          : [
              ...(places[0] ?? []).map((e): Ends => [e, ends[1]]),
              ...(places[1] ?? []).map((e): Ends => [ends[0], e]),
            ];
      for (const next of [ends, ...others]) {
        const better = yield* best(line, next, limit, [line]);
        yield 1 + lines.length / 32;
        if (better) [found, limit] = [better.path, better.cost];
      }
      if (!found) continue;
      now.set(line, found);
      changed = true;
    }
    // 2) 같은 변의 두 선: 자리 바꾸기
    for (const line of lines) {
      // 자기 참조의 끝은 모서리에, 사용자가 정한 끝은 그 자리에 둔다
      if (line.fixed || line.input.p === line.input.c) continue;
      endPoints(at(line).route).forEach(([side, x, y], k) => {
        const key = `${line.tables[k as Role]}|${side}`;
        const end = { line, role: k as Role, at: Math.abs(side) === 1 ? y : x };
        const list = sides.get(key);
        if (list) list.push(end);
        else sides.set(key, [end]);
      });
    }
    for (const list of sides.values()) {
      list.sort((a, b) => a.at - b.at);
      // 이웃부터, 그다음 떨어진 둘. 떨어진 둘은 서로 만날 때만 본다
      for (let n = 0; n < list.length ** 2; n++) {
        const i = n % list.length;
        const j = i + 1 + Math.floor(n / list.length);
        if (j >= list.length) continue;
        const [a, b] = [list[i], list[j]] as [SideOrder, SideOrder];
        const pair = [a.line, b.line];
        const [pa, pb] = [at(a.line), at(b.line)];
        if (j > i + 1 && meeting(pa, pb) === 0) continue;
        const met = against(pa, pair) + against(pb, pair, pa);
        yield lines.length / 16;
        if (met === 0) continue;
        const [ea, eb] = [endPoints(pa.route), endPoints(pb.route)];
        const swap = (ends: Ends, role: Role, e: SidePoint): Ends =>
          role === 0 ? [e, ends[1]] : [ends[0], e];
        const limit = pa.own + pb.own + met - 1;
        const atB = swap(ea, a.role, eb[b.role]);
        const atA = swap(eb, b.role, ea[a.role]);
        let first = yield* best(a.line, atB, limit, pair);
        let second =
          first &&
          (yield* best(b.line, atA, limit - first.cost, pair, {
            line: a.line,
            path: first.path,
          }));
        if (!second) {
          // 먼저 놓은 선이 뒤의 선을 막았을 수 있다: 차례를 바꿔 한 번 더
          second = yield* best(b.line, atA, limit, pair);
          first =
            second &&
            (yield* best(a.line, atB, limit - second.cost, pair, {
              line: b.line,
              path: second.path,
            }));
        }
        if (!first || !second) continue;
        now.set(a.line, first.path);
        now.set(b.line, second.path);
        [list[i], list[j]] = [
          { ...b, at: a.at },
          { ...a, at: b.at },
        ];
        changed = true;
      }
    }
    if (!changed) break;
  }
  for (const line of lines) line.route = at(line).route;
}
