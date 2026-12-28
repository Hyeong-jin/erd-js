// 자동 배치 되풀이 정리 (2026-12-23 사용자 결정): 자동 배치한 그대로 다시 누를 때마다 테이블 몇 개를 옮겨
// 엇갈림·겹침·돌아간 선을 줄인다. 그림과 똑같이 재려고 따로 만든 렌더링 데이터(화면 것이 아님)를 움직여 보며 점수를 매긴다.
// 무작위가 없어 같은 도면에서는 늘 같은 답이다. 지연 청크 layout-runner.js에 든다(루트 묶음에는 들지 않음).
import type { Position, Schema } from '../model/types.js';
import { crossesLine, overlaps } from './edges/detour.js';
import { moveTables } from './move.js';
import { isHidden } from './render-data/field.js';
import type { Segment } from './render-data/edges.js';
import type { RenderData } from './render-data/index.js';
import type { Rect } from './render-data/tables.js';

/** 한 번 누를 때 옮기는 횟수의 상한(자리 바꾸기도 한 번) */
const MOVES = 3;
/** 옮긴 테이블이 다른 테이블·물건과 떨어질 거리: 위아래, 좌우(선이 지날 자리) */
const GAP = 48;
const SIDE_GAP = 96;
/** 점수: 잘못 읽기 쉬운 것일수록 크다. 길이·크기·옮긴 거리는 월드 px를 이 값으로 나눈다 */
const COST = { box: 200, hidden: 50, crossing: 12, overlap: 12, detour: 6 } as const;
const PER = { length: 300, size: 150, moved: 400 } as const;
/** 이만큼 나아지지 않으면 옮기지 않는다 */
const LEAST = 1;
/** 한 번에 계산하는 시간(ms). 넘으면 쉬었다가 잇는다 */
const SLICE_MS = 8;

export interface RefineOptions {
  /** 테이블을 놓지 않을 자리(메모·도형 등 앞쪽 물건) */
  readonly blocked: readonly Rect[];
  /** 뒤에 깔린 도형. 그 안에 든 테이블은 도형과 한 묶음으로 보고 옮기지 않는다 */
  readonly frames: readonly Rect[];
  /** 쉬었다가 잇는다. false면 그만둔다(도면이 바뀜) */
  readonly pause: () => Promise<boolean>;
}

interface Box extends Rect {
  x: number;
  y: number;
}
type Move = readonly [table: number, x: number, y: number];

const apart = (a: Rect, b: Rect, gap: number): boolean =>
  a.x + a.w + gap <= b.x ||
  b.x + b.w + gap <= a.x ||
  a.y + a.h + gap <= b.y ||
  b.y + b.h + gap <= a.y;

/** 나아지는 이동을 찾아 옮길 자리(테이블 ID → 새 자리)를 돌려준다. 나아질 것이 없으면 빈 목록, 그만두면 null */
export async function refineLayout(
  data: RenderData,
  schema: Schema,
  { blocked, frames, pause }: RefineOptions,
): Promise<Map<string, Position> | null> {
  const ids: string[] = [];
  const boxes: Box[] = [];
  const groupOf: (string | undefined)[] = [];
  for (const { id, groupId } of schema.tables) {
    const i = data.tables.indexOf(id);
    if (i < 0 || isHidden(data.tables.flags.array[i] as number)) continue;
    ids.push(id);
    boxes.push({ ...data.tables.rect(i) });
    groupOf.push(groupId);
  }
  const start = boxes.map(({ x, y }) => ({ x, y }));
  const inside = (a: Rect, b: Rect): boolean =>
    a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;
  const fixed = boxes.map((b) => frames.some((f) => inside(b, f)));

  const put = (moves: readonly Move[]): void => {
    moveTables(
      data,
      moves.map(([i, x, y]) => ({ tableId: ids[i] as string, x, y })),
    );
    for (const [i, x, y] of moves) Object.assign(boxes[i] as Box, { x, y });
  };

  const score = (): number => {
    // 네 변에 나눠 붙인 선의 교차 줄이기는 오래 걸려 후보마다 하지 않는다
    data.settleRoutes(Infinity, false);
    let cost = 0;
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    boxes.forEach((b, i) => {
      x0 = Math.min(x0, b.x);
      y0 = Math.min(y0, b.y);
      x1 = Math.max(x1, b.x + b.w);
      y1 = Math.max(y1, b.y + b.h);
      const from = start[i] as Position;
      cost += (Math.abs(b.x - from.x) + Math.abs(b.y - from.y)) / PER.moved;
    });
    cost += (x1 - x0 + y1 - y0) / PER.size;
    // 그룹 상자가 남의 테이블이나 다른 그룹을 덮으면 소속을 잘못 읽는다
    const groups: { id: string; r: Rect }[] = [];
    for (const { id } of schema.groups) {
      const g = data.groups.indexOf(id);
      if (g < 0 || isHidden(data.groups.flags.array[g] as number)) continue;
      const r = data.groups.rect(g);
      for (const o of groups) if (!apart(r, o.r, 0)) cost += COST.box;
      boxes.forEach((b, i) => {
        if (groupOf[i] !== id && !apart(r, b, 0)) cost += COST.box;
      });
      groups.push({ id, r });
    }
    const lines: { trunk: string | undefined; at: Segment[] }[] = [];
    for (const r of schema.relationships) {
      const slot = data.edges.slotOf(r.id);
      if (slot < 0) continue;
      const { x0: ax, y0: ay, x1: bx, y1: by, style } = data.edges;
      const at: Segment[] = [];
      for (let k = slot * 5; k < slot * 5 + 5; k++) {
        if (isHidden(style.array[k] as number)) continue;
        at.push([ax.array[k], ay.array[k], bx.array[k], by.array[k]] as unknown as Segment);
      }
      if (at.length > 3) cost += COST.detour;
      for (const s of at) cost += (Math.abs(s[2] - s[0]) + Math.abs(s[3] - s[1])) / PER.length;
      const under = (b: Rect): boolean =>
        at.some(
          (s) =>
            !apart(
              {
                x: Math.min(s[0], s[2]),
                y: Math.min(s[1], s[3]),
                w: Math.abs(s[2] - s[0]),
                h: Math.abs(s[3] - s[1]),
              },
              b,
              -0.01,
            ),
        );
      if (boxes.some((b, i) => ids[i] !== r.parentTableId && ids[i] !== r.childTableId && under(b)))
        cost += COST.hidden;
      const trunk = data.trunkOf(r.id);
      for (const o of lines) {
        if (o.trunk === trunk) continue;
        let near = false;
        for (const s of at)
          for (const t of o.at) {
            if (crossesLine(s, t)) cost += COST.crossing;
            near ||= overlaps(s, t);
          }
        if (near) cost += COST.overlap;
      }
      lines.push({ trunk, at });
    }
    return cost;
  };

  /** 테이블 i를 (x, y)에 놓아도 다른 테이블(skip 빼고)·물건과 떨어져 있는가 */
  const fits = (i: number, x: number, y: number, skip = -1): boolean => {
    const at = { ...(boxes[i] as Box), x, y };
    return (
      boxes.every((b, k) => k === i || k === skip || apart(at, b, GAP)) &&
      blocked.every((b) => apart(at, b, 0))
    );
  };
  const candidates = (): Move[][] => {
    const out: Move[][] = [];
    boxes.forEach((a, i) => {
      if (fixed[i]) return;
      for (let k = 0; k < i; k++) {
        const b = boxes[k] as Box;
        if (fixed[k] || !fits(i, b.x, b.y, k) || !fits(k, a.x, a.y, i)) continue;
        if (!apart({ ...a, x: b.x, y: b.y }, { ...b, x: a.x, y: a.y }, GAP)) continue;
        out.push([
          [i, b.x, b.y],
          [k, a.x, a.y],
        ]);
      }
      // 빈자리: 다른 테이블의 위·아래(왼쪽 줄 맞춤)와 왼쪽·오른쪽(위쪽 줄 맞춤)
      const seen = new Set<string>();
      for (const b of boxes) {
        if (b === a) continue;
        for (const [x, y] of [
          [b.x, Math.ceil(b.y + b.h) + GAP],
          [b.x, Math.floor(b.y - a.h) - GAP],
          [Math.ceil(b.x + b.w) + SIDE_GAP, b.y],
          [Math.floor(b.x - a.w) - SIDE_GAP, b.y],
        ] as const) {
          const key = `${Math.round(x / 8)},${Math.round(y / 8)}`;
          if (seen.has(key) || !fits(i, x, y)) continue;
          seen.add(key);
          out.push([[i, x, y]]);
        }
      }
    });
    return out;
  };

  let until = performance.now() + SLICE_MS;
  for (let n = 0; n < MOVES; n++) {
    let best = score() - LEAST;
    let pick: Move[] | null = null;
    for (const moves of candidates()) {
      const back = moves.map(([i]): Move => [i, (boxes[i] as Box).x, (boxes[i] as Box).y]);
      put(moves);
      const cost = score();
      put(back);
      if (cost < best) {
        best = cost;
        pick = moves;
      }
      if (performance.now() > until) {
        if (!(await pause())) return null;
        until = performance.now() + SLICE_MS;
      }
    }
    if (!pick) break;
    put(pick);
  }
  const out = new Map<string, Position>();
  boxes.forEach(({ x, y }, i) => {
    if (x !== start[i]?.x || y !== start[i]?.y) out.set(ids[i] as string, { x, y });
  });
  return out;
}
