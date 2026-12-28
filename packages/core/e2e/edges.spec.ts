import { displayOrder } from '../src/render/display-order.js';
import { deviceWidth, snapWorld } from '../src/render/line-rule.js';
import { endDistance } from '../src/render/notation.js';
import { NARROW_GAP, edgeSchema, narrowPairPosition } from '../test/support/edge-schema.js';
import { MARKER_RELS } from '../test/support/marker-schema.js';
import type { EdgeGeometry, MarkerPartSummary } from './support/harness-types.js';
import {
  inkRunRows,
  inkSpanInColumn,
  strokeAlongColumn,
  strokeAlongRow,
  windowIsolation,
  windowPixels,
  type Obstacle,
  type Rgb255,
} from './support/ink-width.js';
import { decodePng, type RgbaImage } from './support/png.js';
import { expect, test } from './support/fixtures.js';
import { captureEngine, compareWithBaseline } from './support/screenshot-compare.js';

// AC-ENG-008 관계선 모양, 줄기, 끝 기호, 표기법, 도킹 노치 (REQ-ENG-008, T-024·T-025·T-071·T-072·T-073).
// Given 식별·비식별·복합 FK·자기 참조 관계, 한 부모 P의 같은 PK 행에서 같은 쪽으로 나가는 점선 관계 셋(자식 둘, 시안 C2),
//       한 부모 Q의 같은 PK 행에서 같은 쪽으로 나가는 식별·비식별 관계, 옆면 공간 공유 테이블 S, 좁은 틈 쌍 N(틈 30, 문턱 IE 78·IDEF1X 55)이 든 데이터
//       (test/support/edge-schema.ts)를 가까이 단계(컬럼 글자 12px)로 띄운 상태. N을 뺀 마주 보는 틈은 80 이상
// When 관계선 기하 기록, 관계선 인스턴스의 실선 구간 기록, 기호 인스턴스 기록을 읽고, 표기법을 IE와 IDEF1X로 바꿔 가며 스크린숏을 얻으면
// Then (1)~(8) — acceptance.md AC-ENG-008. 판정 값(laneBase IE 33·IDEF1X 26, 8, c = 끝 거리 + 12, 꺾임 여유 12, 실선 구간 16·25·21·27, 기호 크기)은 SPEC 숫자로 적는다(구현 상수를 다시 읽지 않음).
// n2의 x는 n1 너비(글자 폭)에 기대므로 마운트 뒤 CORE 명령(updateTable)으로 n1 오른쪽 끝 + 30에 둔다.

// 헤더·행 높이는 표기 토큰 값(T-068: 헤더 30, 행 24)
const HEADER = 30;
const ROW = 24;
const GOLD = [0x94 / 255, 0x68 / 255, 0];
const GREEN = [0x2c / 255, 0x7a / 255, 0x4b / 255];
/** IE 끝 거리(SPEC: 정확히 하나 12, 없거나 하나 21, 하나 이상 17, 없거나 여럿 23) */
const IE_END = { one: 12, zeroOrOne: 21, oneOrMany: 17, zeroOrMany: 23 } as const;
/** 부모 쪽 통로 기본 거리 laneBase(SPEC: 부모 쪽 끝 거리 최댓값 + 12) */
const LANE_BASE = { ie: 33, idef1x: 26 } as const;
/** 꺾임 여유(SPEC: 끝 기호 끝 → 첫 꺾임 12) */
const BEND = 12;
const NARROW = ['rel_n_ident', 'rel_n_non'];

type Rect = { x: number; y: number; w: number; h: number };
const close = (a: readonly number[], b: readonly number[]) =>
  a.every((v, i) => Math.abs(v - (b[i] as number)) < 1e-6);
const len = (s: readonly number[]) =>
  Math.abs((s[2] as number) - (s[0] as number)) + Math.abs((s[3] as number) - (s[1] as number));
const crossesInside = (s: readonly number[], r: Rect): boolean => {
  const [x0, y0, x1, y1] = s as [number, number, number, number];
  return (
    Math.max(x0, x1) > r.x + 0.5 &&
    Math.min(x0, x1) < r.x + r.w - 0.5 &&
    Math.max(y0, y1) > r.y + 0.5 &&
    Math.min(y0, y1) < r.y + r.h - 0.5
  );
};
const relOf = (id: string) => {
  const r = edgeSchema.relationships.find((x) => x.id === id);
  if (!r) throw new Error(id);
  return r;
};
const displayRow = (tableId: string, columnId: string): number => {
  const t = edgeSchema.tables.find((x) => x.id === tableId);
  return t ? displayOrder(t).findIndex((c) => c.id === columnId) : -1;
};

/** 수평·수직 선분들이 세 방향 이상으로 만나는 점(이 시험이 따로 센다) */
function meetingPoints(members: readonly EdgeGeometry[]): [number, number][] {
  const points = new Map<string, [number, number]>();
  for (const m of members)
    for (const s of m.segments) {
      points.set(`${s[0]},${s[1]}`, [s[0] as number, s[1] as number]);
      points.set(`${s[2]},${s[3]}`, [s[2] as number, s[3] as number]);
    }
  const out: [number, number][] = [];
  for (const [x, y] of points.values()) {
    const dirs = new Set<string>();
    for (const m of members)
      for (const s of m.segments) {
        const [x0, y0, x1, y1] = s as [number, number, number, number];
        if (y0 === y1 && y === y0 && x >= Math.min(x0, x1) && x <= Math.max(x0, x1)) {
          if (x < Math.max(x0, x1)) dirs.add('R');
          if (x > Math.min(x0, x1)) dirs.add('L');
        } else if (x0 === x1 && x === x0 && y >= Math.min(y0, y1) && y <= Math.max(y0, y1)) {
          if (y < Math.max(y0, y1)) dirs.add('D');
          if (y > Math.min(y0, y1)) dirs.add('U');
        }
      }
    if (dirs.size >= 3) out.push([x, y]);
  }
  return out;
}

/** 옆면에서 시작해 선분을 차례로 따라가며 실선으로 그리는 길이(관계선 인스턴스 기록, 1/16 px 표본) */
function solidRun(g: EdgeGeometry, fromParent: boolean): number {
  const step = 1 / 16;
  let solid = 0;
  for (let d = 0; d <= g.total; d += step) {
    const s = fromParent ? d : g.total - d;
    // 셰이더 판정: s ≤ 부모 쪽 실선 길이 또는 s ≥ 경로 길이 − 자식 쪽 실선 길이면 실선
    if (!(s <= g.solidHead || s >= g.total - g.solidTail)) break;
    solid = d;
  }
  return solid;
}

for (const notation of ['ie', 'idef1x'] as const) {
  test(`AC-ENG-008: ${notation} 표기 — 관계선 기하·줄기·갈림점·통로·끝 기호·실선 구간·스크린숏`, async ({
    harness,
  }, testInfo) => {
    const n2At = await harness.evaluate(async (n) => {
      const h = window.erdHarness;
      await h.mount({ tables: 0, fixture: 'edges', notation: n });
      h.setViewport({ x: 0, y: 0, zoom: 1 });
      await h.waitForFont();
      await h.settle();
      return h.tableRect('n1');
    }, notation);
    if (!n2At) throw new Error('no n1');
    const at = narrowPairPosition(n2At);
    const state = await harness.evaluate(
      async ({ x, y }) => {
        const h = window.erdHarness;
        const now = h.tableRect('n2');
        // 이미 그 자리면(글자 폭이 추정값과 같음) 명령을 내지 않는다
        const ok =
          (now?.x === x && now.y === y) ||
          h.execute({ type: 'updateTable', tableId: 'n2', set: { position: { x, y } } });
        await h.settle();
        const rects: Record<string, { x: number; y: number; w: number; h: number }> = {};
        for (const t of [
          'member',
          'orders',
          'order_item',
          'member_profile',
          'q_cat',
          'q_item',
          'product',
          'cart',
          'wish',
          'n1',
          'n2',
          's_left',
          's_tbl',
          's_parent',
        ]) {
          const r = h.tableRect(t);
          if (r) rects[t] = r;
        }
        return {
          ok,
          frame: h.lastFrame(),
          geometry: h.edgeGeometry(),
          symbols: h.symbols(),
          parts: h.markerParts(),
          rects,
          bits: h.schedulerBits(),
          glError: h.glError(),
        };
      },
      { x: at.x, y: at.y },
    );
    expect(state.ok).toBe(true);
    expect(state.bits).toBe(0);
    expect(state.glError).toBe(0);
    expect(state.frame.lod).toBe('near');
    expect(state.geometry).toHaveLength(edgeSchema.relationships.length);
    const rect = (id: string): Rect => {
      const r = state.rects[id];
      if (!r) throw new Error(`no rect ${id}`);
      return r;
    };
    const geo = (id: string): EdgeGeometry => {
      const g = state.geometry.find((x) => x.id === id);
      if (!g) throw new Error(`no edge ${id}`);
      return g;
    };
    const laneX = (id: string): number => geo(id).segments[1]?.[0] as number;
    const n1 = rect('n1');
    expect(rect('n2').x - (n1.x + n1.w)).toBe(NARROW_GAP);

    for (const g of state.geometry) {
      const rel = relOf(g.id);
      const p = rect(rel.parentTableId);
      const c = rect(rel.childTableId);
      // (1) 수평·수직, 끝점은 도킹 행(표시 순서) 세로 중심과 테이블 왼쪽·오른쪽 끝
      for (const s of g.segments)
        expect(s[0] === s[2] || s[1] === s[3], `${g.id} orthogonal`).toBe(true);
      const first = g.segments[0] as number[];
      const last = g.segments[g.segments.length - 1] as number[];
      for (const [end, point, r] of [
        [g.parent, [first[0], first[1]], p],
        [g.child, [last[2], last[3]], c],
      ] as const) {
        const row = displayRow(end.tableId, end.columnId);
        expect(row, `${g.id} dock row`).toBeGreaterThanOrEqual(0);
        expect(point[1], `${g.id} end y`).toBe(r.y + HEADER + row * ROW + ROW / 2);
        expect([r.x, r.x + r.w], `${g.id} end x`).toContain(point[0]);
      }
      // (2) 테이블 위를 지나지 않음(N 포함 모든 관계)
      for (const s of g.segments) {
        expect(crossesInside(s, p), `${g.id} over parent`).toBe(false);
        if (rel.parentTableId !== rel.childTableId)
          expect(crossesInside(s, c), `${g.id} over child`).toBe(false);
      }
      // (2) 넓은 틈 규칙(N 밖): 첫 가로 ≥ laneBase(IE 33, IDEF1X 26), 마지막 가로 ≥ c = 끝 거리 + 12,
      // 끝 기호 끝 → 첫 꺾임 ≥ 12(꺾임 여유, T-076), 끝 실선 구간(끝 거리 + 4)이 옆면에 붙은 가로 선분 안
      if (!NARROW.includes(g.id) && g.segments.length > 1) {
        const childEnd = endDistance(notation, 'child', rel.childCardinality);
        const parentEnd = endDistance(notation, 'parent', rel.parentCardinality);
        if (notation === 'ie') expect(childEnd).toBe(IE_END[rel.childCardinality]);
        expect(len(first), `${g.id} first`).toBeGreaterThanOrEqual(LANE_BASE[notation]);
        expect(len(last), `${g.id} last`).toBeGreaterThanOrEqual(childEnd + BEND);
        expect(len(first) - parentEnd + 0.5, `${g.id} parent bend`).toBeGreaterThanOrEqual(BEND);
        expect(len(last) - childEnd + 0.5, `${g.id} child bend`).toBeGreaterThanOrEqual(BEND);
        expect(len(first) + 0.5).toBeGreaterThanOrEqual(parentEnd + 4);
        expect(len(last) + 0.5).toBeGreaterThanOrEqual(childEnd + 4);
      }
      // (5) 선 모양: 식별 실선, 비식별 점선 + 양 끝에서 선을 따라 잰 실선 ≥ 실선 구간(짧으면 전체 실선)
      expect(g.dashed, `${g.id} dashed`).toBe(!g.identifying);
      const expectedHead = endDistance(notation, 'parent', rel.parentCardinality) + 4;
      const expectedTail = endDistance(notation, 'child', rel.childCardinality) + 4;
      expect([g.solidHead, g.solidTail], `${g.id} solid lengths`).toEqual([
        expectedHead,
        expectedTail,
      ]);
      let acc = 0;
      g.segments.forEach((s, k) => {
        expect(g.along[k], `${g.id} along ${k}`).toBeCloseTo(acc, 4);
        acc += len(s);
      });
      expect(g.total).toBeCloseTo(acc, 4);
      if (g.dashed) {
        if (g.total < g.solidHead + g.solidTail) {
          expect(solidRun(g, true)).toBeCloseTo(g.total, 1);
        } else {
          expect(solidRun(g, true) + 1 / 16, `${g.id} parent solid`).toBeGreaterThanOrEqual(
            g.solidHead,
          );
          expect(solidRun(g, false) + 1 / 16, `${g.id} child solid`).toBeGreaterThanOrEqual(
            g.solidTail,
          );
        }
      }
      // (7) 노치: 부모 쪽 하나(금색), 자식 쪽 하나(초록)
      const notches = state.symbols.filter((s) => s.owner === g.id && s.kind === 'notch');
      expect(notches.filter((s) => s.role === 'parent' && close(s.color, GOLD))).toHaveLength(1);
      expect(notches.filter((s) => s.role === 'child' && close(s.color, GREEN))).toHaveLength(1);
    }

    // (3) 줄기: P의 세 관계는 첫 가로 선분과 세로 통로 x가 같다
    const pIds = ['rel_p_cart', 'rel_p_cart_gift', 'rel_p_wish'];
    for (const id of pIds) {
      expect(geo(id).segments[0]).toEqual(geo('rel_p_cart').segments[0]);
      expect(laneX(id)).toBe(laneX('rel_p_cart'));
    }
    // (3) 세 갈래 이상 만나는 점의 수 = 갈림점 기호 수, 각 기호 중심은 그 점과 0.5 이내, 줄기 끝 꺾임에는 없음
    const byTrunk = new Map<string, EdgeGeometry[]>();
    for (const g of state.geometry) byTrunk.set(g.trunk, [...(byTrunk.get(g.trunk) ?? []), g]);
    const points = [...byTrunk.values()].flatMap(meetingPoints);
    // 갈림점은 M9부터 끝 기호 선 원판 부품(T-093)
    const junctions = state.parts.filter((p) => p.role === 'junction');
    expect(junctions).toHaveLength(points.length);
    const center = (p: MarkerPartSummary) =>
      p.shape.type === 'disc' ? [p.shape.cx, p.shape.cy] : [NaN, NaN];
    for (const [x, y] of points) {
      expect(
        junctions.filter((s) => {
          const [cx, cy] = center(s);
          return Math.abs((cx as number) - x) <= 0.5 && Math.abs((cy as number) - y) <= 0.5;
        }),
        `junction at ${x},${y}`,
      ).toHaveLength(1);
    }
    expect(points.filter(([x]) => x === laneX('rel_p_cart'))).toHaveLength(2);
    // (3) Q: 선 모양별 줄기 — 통로 x 정확히 8 떨어짐, 둘 사이 갈림점 없음
    expect(geo('rel_q_ident').trunk).not.toBe(geo('rel_q_non').trunk);
    expect(laneX('rel_q_non') - laneX('rel_q_ident')).toBeCloseTo(8, 1);
    const qTop = geo('rel_q_ident').segments[0]?.[1] as number;
    const qBottom = geo('rel_q_non').segments.at(-1)?.[3] as number;
    expect(
      junctions.filter((s) => {
        const [cx, cy] = center(s) as [number, number];
        return (
          cx >= laneX('rel_q_ident') && cx <= laneX('rel_q_non') && cy >= qTop && cy <= qBottom
        );
      }),
    ).toHaveLength(0);

    // (4) 통로 배정(T-077): 넓은 틈 줄기의 통로 x = 기록의 옆면 공간 기준 옆면 ± o, 같은 공간의 순번이 이웃한 줄기 통로는 8 이상 떨어짐
    const bySpace = new Map<string, Map<number, number>>();
    for (const g of state.geometry) {
      if (NARROW.includes(g.id) || g.segments.length === 1) continue;
      const lane = g.lane;
      if (!lane) throw new Error(`no lane record ${g.id}`);
      const [tableId, sideKey] = lane.space.split('|') as [string, string];
      const t = rect(tableId);
      const side = sideKey === '1' ? 1 : -1;
      const base = side === 1 ? t.x + t.w : t.x;
      expect(
        Math.abs(laneX(g.id) - (base + side * lane.offset)),
        `${g.id} lane`,
      ).toBeLessThanOrEqual(0.5);
      const m = bySpace.get(lane.space) ?? new Map<number, number>();
      m.set(lane.rank, laneX(g.id));
      bySpace.set(lane.space, m);
    }
    for (const m of bySpace.values()) {
      const ranks = [...m.keys()].sort((a, b) => a - b);
      for (let k = 1; k < ranks.length; k++) {
        if (ranks[k] !== (ranks[k - 1] as number) + 1) continue;
        const gap = Math.abs(
          (m.get(ranks[k] as number) as number) - (m.get(ranks[k - 1] as number) as number),
        );
        expect(gap + 0.5).toBeGreaterThanOrEqual(8);
      }
    }
    // (4) 배정식(T-083): 기록의 옆면 공간·순번으로 시험이 따로 계산한 통로 거리 o와 기준 옆면 → 세로 통로 실제 거리가 0.5 이내로 같다.
    // 줄기 need = 통로와 같은 쪽 끝마다 부모 끝 laneBase − d, 자식 끝 c − d의 최댓값(마주 보기는 laneBase), o(r) = max(o(r − 1) + 8, need(r)).
    // 좁은 틈 줄기도 그 공간의 순번 자리를 차지한다(need = laneBase, 그 줄기의 통로는 틈 안이라 비교하지 않음)
    const needs = new Map<string, Map<number, number>>();
    for (const g of state.geometry) {
      const lane = g.lane;
      if (!lane || g.segments.length === 1) continue;
      const rel = relOf(g.id);
      const p = rect(rel.parentTableId);
      const c = rect(rel.childTableId);
      const facing =
        rel.parentTableId !== rel.childTableId && (c.x >= p.x + p.w || c.x + c.w <= p.x);
      const [tableId, sideKey] = lane.space.split('|') as [string, string];
      const t = rect(tableId);
      const refX = sideKey === '1' ? t.x + t.w : t.x;
      const first = g.segments[0] as number[];
      const last = g.segments.at(-1) as number[];
      const cMin = endDistance(notation, 'child', rel.childCardinality) + BEND;
      const need = facing
        ? LANE_BASE[notation]
        : Math.max(
            LANE_BASE[notation] - Math.abs(refX - (first[0] as number)),
            cMin - Math.abs(refX - (last[2] as number)),
          );
      const ranks = needs.get(lane.space) ?? new Map<number, number>();
      ranks.set(lane.rank, Math.max(ranks.get(lane.rank) ?? -Infinity, need));
      needs.set(lane.space, ranks);
    }
    const expectedO = new Map<string, number>();
    for (const [space, ranks] of needs) {
      let o = -Infinity;
      for (let k = 0; k <= Math.max(...ranks.keys()); k++) {
        const need = ranks.get(k);
        if (need === undefined) throw new Error(`${space} rank ${k} missing`);
        o = k === 0 ? need : Math.max(o + 8, need);
        expectedO.set(`${space}#${k}`, o);
      }
    }
    let assigned = 0;
    for (const g of state.geometry) {
      if (NARROW.includes(g.id) || g.segments.length === 1 || !g.lane) continue;
      const [tableId, sideKey] = g.lane.space.split('|') as [string, string];
      const t = rect(tableId);
      const refX = sideKey === '1' ? t.x + t.w : t.x;
      const o = expectedO.get(`${g.lane.space}#${g.lane.rank}`) as number;
      expect(Math.abs(Math.abs(laneX(g.id) - refX) - o), `${g.id} o`).toBeLessThanOrEqual(0.5);
      assigned++;
    }
    expect(assigned).toBeGreaterThanOrEqual(10);
    console.log(
      `[AC-ENG-008] ${notation} (4) assigned=${assigned} spaces=${[...expectedO.entries()].map(([k, v]) => `${k}=${v}`).join(' ')}`,
    );
    // S: 왼쪽 옆면 공간에 마주 보기 줄기(순번 0)와 S가 더 바깥 자식인 ㄷ자 줄기(순번 1), 통로 8 이상 떨어짐
    expect(geo('rel_s_left').lane?.space).toBe('s_tbl|-1');
    expect(geo('rel_s_loop').lane?.space).toBe('s_tbl|-1');
    expect(laneX('rel_s_left') - laneX('rel_s_loop')).toBeGreaterThanOrEqual(8 - 0.5);
    // (4) 좁은 틈 쌍 N: 통로가 n1 오른쪽 끝 + 10(식별, n1 오른쪽 옆면 공간 순번 0)과 + 20(비식별)
    expect(Math.abs(laneX('rel_n_ident') - (n1.x + n1.w + 10))).toBeLessThanOrEqual(0.5);
    expect(Math.abs(laneX('rel_n_non') - (n1.x + n1.w + 20))).toBeLessThanOrEqual(0.5);
    expect(geo('rel_n_ident').trunk).not.toBe(geo('rel_n_non').trunk);
    // (5) N의 비식별 관계: 마지막 가로 선분 10 < 자식 쪽 실선 27 — 실선이 모서리를 돌아 이어짐
    if (notation === 'ie') {
      const nNon = geo('rel_n_non');
      expect(len(nNon.segments.at(-1) as number[])).toBeCloseTo(10, 4);
      expect(nNon.solidTail).toBe(27);
      expect(solidRun(nNon, false) + 1 / 16).toBeGreaterThanOrEqual(27);
    }

    // (6) 끝 기호 크기(IE, 끝 기호 선 인스턴스 기록, M9 T-093): 막대 14, 까마귀발 길이·벌어짐 14, 원 지름 9
    const markers = state.parts.filter((p) => p.role !== 'junction');
    expect(markers.length).toBeGreaterThan(0);
    const endParts = (rel: string, role: 'parent' | 'child') =>
      markers.filter((p) => p.relationshipId === rel && p.role === role);
    if (notation === 'ie') {
      for (const m of markers) {
        const sh = m.shape;
        const label = `${m.relationshipId} ${m.role} ${m.part}`;
        if (sh.type === 'ring') expect(sh.r * 2, label).toBeCloseTo(9, 1);
        if (m.part === 'bar' && sh.type === 'line') {
          expect(sh.x0, label).toBe(sh.x1);
          expect(Math.abs(sh.y1 - sh.y0), label).toBeCloseTo(14, 1);
        }
        if (m.part === 'crow' && sh.type === 'line')
          expect(Math.abs(sh.x1 - sh.x0), `${label} crow length`).toBeCloseTo(14, 1);
      }
      for (const g of state.geometry) {
        for (const role of ['parent', 'child'] as const) {
          const toes = endParts(g.id, role).flatMap((p) =>
            p.part === 'crow' && p.shape.type === 'line' ? [p.shape.y0] : [],
          );
          if (toes.length === 2)
            expect(Math.max(...toes) - Math.min(...toes), `${g.id} crow spread`).toBeCloseTo(14, 1);
        }
      }
    }
    // (9) IDEF1X 글자(T-078·T-093): 글자가 든 자식 끝(P·Z·1)마다 글자 선분 상자가 6 × 8(0.5 이내), 점보다 테이블에서 먼 쪽
    // (옆면에서 바깥쪽 11~17)과 선 위쪽(선에서 2~10). 바로 선 모양: 왼쪽 옆면 끝의 글자 선분 집합이 오른쪽 옆면 끝의 같은 글자 선분 집합을
    // 가로로만 옮긴 것(끝점마다 0.5 이내, 좌우 뒤집기 없음). 오른쪽·왼쪽 옆면 모두에서 성립한다
    if (notation === 'idef1x') {
      const sides = new Set<string>();
      /** 글자 이름 → 옆면별 끝 기준 선분 끝점 목록 */
      const relative = new Map<string, Map<number, number[][]>>();
      let letters = 0;
      for (const g of state.geometry) {
        const lines = endParts(g.id, 'child').filter((p) => p.part.startsWith('letter-'));
        if (lines.length === 0) continue;
        letters++;
        const c = rect(g.child.tableId);
        const side = g.child.x === c.x + c.w ? 1 : -1;
        sides.add(side === 1 ? 'right' : 'left');
        const pts = lines.flatMap((q): number[][] =>
          q.shape.type === 'line'
            ? [
                [q.shape.x0, q.shape.y0],
                [q.shape.x1, q.shape.y1],
              ]
            : [],
        );
        const xs = pts.map((pt) => pt[0] as number);
        const ys = pts.map((pt) => pt[1] as number);
        const box = {
          x0: Math.min(...xs),
          x1: Math.max(...xs),
          y0: Math.min(...ys),
          y1: Math.max(...ys),
        };
        const label = `${g.id} ${lines[0]?.part}`;
        expect(Math.abs(box.x1 - box.x0 - 6), `${label} w`).toBeLessThanOrEqual(0.5);
        expect(Math.abs(box.y1 - box.y0 - 8), `${label} h`).toBeLessThanOrEqual(0.5);
        const near = side === 1 ? box.x0 - g.child.x : g.child.x - box.x1;
        const far = side === 1 ? box.x1 - g.child.x : g.child.x - box.x0;
        expect(Math.abs(near - 11), `${label} near`).toBeLessThanOrEqual(0.5);
        expect(Math.abs(far - 17), `${label} far`).toBeLessThanOrEqual(0.5);
        expect(Math.abs(g.child.y - box.y1 - 2), `${label} lift`).toBeLessThanOrEqual(0.5);
        expect(Math.abs(g.child.y - box.y0 - 10), `${label} top`).toBeLessThanOrEqual(0.5);
        const bySide = relative.get(lines[0]?.part as string) ?? new Map<number, number[][]>();
        bySide.set(
          side,
          pts.map(([x, y]) => [(x as number) - g.child.x, (y as number) - g.child.y]),
        );
        relative.set(lines[0]?.part as string, bySide);
      }
      expect(letters).toBeGreaterThanOrEqual(4);
      expect([...sides].sort()).toEqual(['left', 'right']);
      let compared = 0;
      for (const [name, bySide] of relative) {
        const right = bySide.get(1);
        const left = bySide.get(-1);
        if (!right || !left) continue;
        expect(left, name).toHaveLength(right.length);
        const dx = (left[0]?.[0] as number) - (right[0]?.[0] as number);
        right.forEach((pt, k) => {
          const q = left[k] as number[];
          expect(
            Math.abs((q[0] as number) - (pt[0] as number) - dx),
            `${name} x${k}`,
          ).toBeLessThanOrEqual(0.5);
          expect(
            Math.abs((q[1] as number) - (pt[1] as number)),
            `${name} y${k}`,
          ).toBeLessThanOrEqual(0.5);
        });
        compared++;
      }
      expect(compared, 'letters compared on both sides').toBeGreaterThanOrEqual(1);
      console.log(
        `[AC-ENG-008] idef1x (9) letters=${letters} upright=${[...relative.keys()].join(',')} compared=${compared}`,
      );
    }
    const allowed =
      notation === 'ie'
        ? ['bar', 'crow', 'ring']
        : ['disc', 'diamond', 'letter-P', 'letter-Z', 'letter-1'];
    for (const m of markers) expect(allowed, m.part).toContain(m.part);
    // (8) 카디널리티 네 종류의 끝 표시: 자식 끝 부품 이름 목록이 네 가지
    const childKinds = new Set(
      state.geometry.map((g) =>
        endParts(g.id, 'child')
          .map((p) => p.part)
          .join(),
      ),
    );
    expect(childKinds.size).toBe(4);

    const shot = await compareWithBaseline(
      await captureEngine(harness),
      'AC-ENG-008',
      notation,
      testInfo,
    );
    console.log(
      `[AC-ENG-008] ${notation} edges=${state.geometry.length} symbols=${state.symbols.length} junctions=${junctions.length} childMarkers=${[...childKinds].sort().join(',')} nLanes=+${(laneX('rel_n_ident') - n1.x - n1.w).toFixed(2)},+${(laneX('rel_n_non') - n1.x - n1.w).toFixed(2)} qLaneGap=${(laneX('rel_q_non') - laneX('rel_q_ident')).toFixed(2)} diff=${shot.differentPixels}/${shot.width * shot.height} (${(shot.ratio * 100).toFixed(4)}%) written=${shot.written}`,
    );
    expect(shot.same).toBe(true);
  });
}

// ---- M9 끝 기호 선 (T-086 RED → T-092·T-093 GREEN, acceptance.md AC-ENG-008 (10)~(12), design.md §3.4 "끝 기호 그리기", D-25) ----
// 끝 기호의 획은 관계선과 같은 화면 굵기(1 CSS px)로 모든 배율에서 같고, 크기·자리는 배율을 따른다. 원·빈 마름모 안은 캔버스 색 채움.
// 측정 도구: e2e/support/ink-width.ts(잉크 비율, 잴 줄, 적분 창, 창 격리). 데이터: test/support/marker-schema.ts(식별 관계, 곧은 가로선).
// 끝 기호 선 인스턴스 기록(harness.markerParts)은 T-092·T-093이 채운다. 그 전에는 이 시험들이 실패한다(위임 B 대기).

const ANCHOR = { x: 640, y: 400 } as const;

interface MarkerScene {
  readonly img: RgbaImage;
  readonly w: number;
  readonly canvas: Rgb255;
  readonly stroke: Rgb255;
  readonly parts: MarkerPartSummary[];
  readonly geometry: EdgeGeometry[];
  readonly rects: Record<string, Rect>;
  readonly view: { x: number; y: number; zoom: number };
  readonly strokes: Record<string, number>;
}

/** 잴 끝(옆면 x, 선 중심 y)이 장치 픽셀 가운데(ANCHOR + 0.5)에 오게 화면을 두고 찍는다 */
async function markerScene(
  page: import('@playwright/test').Page,
  notation: 'ie' | 'idef1x',
  rel: string,
  zoom: number,
  end: 'parent' | 'child' = 'child',
): Promise<MarkerScene> {
  const info = await page.evaluate(
    async ({ notation, rel, zoom, anchor, end }) => {
      const h = window.erdHarness;
      await h.mount({ tables: 0, fixture: 'markers', notation });
      await h.waitForFont();
      await h.settle();
      const g = h.edgeGeometry().find((e) => e.id === rel);
      if (!g) throw new Error(`no ${rel}`);
      const view = {
        x: g[end].x - (anchor.x + 0.5) / zoom,
        y: g[end].y - (anchor.y + 0.5) / zoom,
        zoom,
      };
      h.setViewport(view);
      await h.settle();
      const rects: Record<string, { x: number; y: number; w: number; h: number }> = {};
      for (const id of h.modelSchema().tables.map((t) => t.id)) {
        const r = h.tableRect(id);
        if (r) rects[id] = r;
      }
      return {
        view,
        parts: h.markerParts(),
        geometry: h.edgeGeometry(),
        rects,
        strokes: h.lastFrame().strokeWidths,
        theme: h.themeRgb(),
      };
    },
    { notation, rel, zoom, anchor: ANCHOR, end },
  );
  const img = decodePng(await captureEngine(page));
  return {
    img,
    w: (info.strokes.edge ?? NaN) * 1,
    canvas: info.theme.canvasBg,
    stroke: info.theme.relLine,
    parts: info.parts,
    geometry: info.geometry,
    rects: info.rects,
    view: info.view,
    strokes: info.strokes,
  };
}

const toDevice = (s: MarkerScene, x: number, y: number): [number, number] => [
  (x - s.view.x) * s.view.zoom,
  (y - s.view.y) * s.view.zoom,
];

/** 잰 부품(또는 잰 관계선 선분 skipSegment)을 뺀 모든 부품·관계선·테이블 가장자리(장치 px) */
function obstaclesOf(
  s: MarkerScene,
  measured: MarkerPartSummary | null,
  skipRel?: string,
  skipSegment?: readonly number[],
): Obstacle[] {
  const out: Obstacle[] = [];
  for (const p of s.parts) {
    if (p === measured) continue;
    const sh = p.shape;
    if (sh.type === 'line') {
      const [x0, y0] = toDevice(s, sh.x0, sh.y0);
      const [x1, y1] = toDevice(s, sh.x1, sh.y1);
      out.push({ type: 'line', x0, y0, x1, y1 });
    } else if (sh.type === 'ring' || sh.type === 'disc') {
      const [cx, cy] = toDevice(s, sh.cx, sh.cy);
      out.push({ type: sh.type, cx, cy, r: sh.r * s.view.zoom });
    } else if (sh.type === 'diamond') {
      const pts = sh.points.map(([x, y]) => toDevice(s, x, y));
      for (let k = 0; k < pts.length; k++) {
        const a = pts[k] as [number, number];
        const b = pts[(k + 1) % pts.length] as [number, number];
        out.push({ type: 'line', x0: a[0], y0: a[1], x1: b[0], y1: b[1] });
      }
    }
  }
  for (const g of s.geometry) {
    if (g.id === skipRel) continue;
    for (const seg of g.segments) {
      if (seg === skipSegment) continue;
      const [x0, y0] = toDevice(s, seg[0] as number, seg[1] as number);
      const [x1, y1] = toDevice(s, seg[2] as number, seg[3] as number);
      out.push({ type: 'line', x0, y0, x1, y1 });
    }
  }
  for (const r of Object.values(s.rects)) {
    const [x, y] = toDevice(s, r.x, r.y);
    out.push({ type: 'rect', x, y, w: r.w * s.view.zoom, h: r.h * s.view.zoom });
  }
  return out;
}

/** 잴 끝(자식 끝)에 붙은 가로 선분과 바깥쪽 방향(오른쪽 옆면 끝 +1, 왼쪽 옆면 끝 −1) */
function attachedSegment(
  s: MarkerScene,
  rel: string,
): { end: { x: number; y: number }; seg: readonly number[]; dir: 1 | -1 } {
  const g = s.geometry.find((e) => e.id === rel);
  if (!g) throw new Error(rel);
  const end = g.child;
  const seg = g.segments.find(
    (q) =>
      q[1] === q[3] &&
      Math.abs((q[1] as number) - end.y) < 0.5 &&
      (Math.abs((q[0] as number) - end.x) < 0.5 || Math.abs((q[2] as number) - end.x) < 0.5),
  );
  if (!seg) throw new Error(`${rel}: no horizontal segment attached to the child end`);
  const far =
    Math.abs((seg[0] as number) - end.x) > Math.abs((seg[2] as number) - end.x)
      ? (seg[0] as number)
      : (seg[2] as number);
  return { end, seg, dir: far > end.x ? 1 : -1 };
}

/**
 * 기준 관계선 굵기(acceptance.md AC-ENG-008 (10) "기준 관계선", SPEC 0.7.3 B1 정정).
 * - 기본 열: 잴 끝 옆면에서 바깥쪽 거리(열 가운데에서 잰 월드 거리)가 (끝 거리 + 4) 이상이고 캔버스 안인 열 가운데 옆면에 가장 가까운 열.
 * - 대체 열: 기본 열이 캔버스 밖이거나, 옆면에 붙은 가로 선분 위가 아니거나, 창 격리를 못 하면
 *   같은 관계의 다른 가로 선분 가운데 캔버스 안 부분이 가장 긴 것의 그 부분 가운데에 가장 가까운 열.
 * - 대체 열도 격리를 못 하면(또는 없으면) 측정하지 않고 장면 결함으로 실패한다.
 */
function referenceLineWidth(
  s: MarkerScene,
  rel: string,
  endDist: number,
): { width: number; col: number; fallback: boolean } {
  const g = s.geometry.find((e) => e.id === rel);
  if (!g) throw new Error(rel);
  const { end, seg: attached, dir } = attachedSegment(s, rel);
  const isolated = (col: number, line: number, seg: readonly number[]): boolean =>
    windowIsolation(
      windowPixels('column', col, line, s.w),
      obstaclesOf(s, null, undefined, seg),
      s.w,
    ).ok;
  // 기본 열
  const [edge, lineY] = toDevice(s, end.x + dir * (endDist + 4), end.y);
  // 열 가운데 c + 0.5가 edge에서 바깥쪽(같은 자리 포함)인 열 가운데 옆면에 가장 가까운 열(부동소수 오차 1e-6 허용)
  const col = dir < 0 ? Math.floor(edge - 0.5 + 1e-6) : Math.ceil(edge - 0.5 - 1e-6);
  const worldX = s.view.x + (col + 0.5) / s.view.zoom;
  const lo = Math.min(attached[0] as number, attached[2] as number);
  const hi = Math.max(attached[0] as number, attached[2] as number);
  if (
    col >= 0 &&
    col < s.img.width &&
    worldX >= lo &&
    worldX <= hi &&
    isolated(col, lineY, attached)
  ) {
    return {
      width: strokeAlongColumn(s.img, col, lineY, s.w, s.canvas, s.stroke),
      col,
      fallback: false,
    };
  }
  // 대체 열
  let best: { col: number; line: number; seg: readonly number[]; len: number } | undefined;
  for (const seg of g.segments) {
    if (seg === attached || seg[1] !== seg[3]) continue;
    const [a, line] = toDevice(s, seg[0] as number, seg[1] as number);
    const [b] = toDevice(s, seg[2] as number, seg[3] as number);
    const inLo = Math.max(0, Math.min(a, b));
    const inHi = Math.min(s.img.width, Math.max(a, b));
    const len = inHi - inLo;
    if (len <= 0 || (best && len <= best.len)) continue;
    best = { col: Math.floor((inLo + inHi) / 2), line, seg, len };
  }
  if (!best || !isolated(best.col, best.line, best.seg)) {
    throw new Error(`${rel}: reference line has no isolated on-canvas column (scene defect)`);
  }
  return {
    width: strokeAlongColumn(s.img, best.col, best.line, s.w, s.canvas, s.stroke),
    col: best.col,
    fallback: true,
  };
}

const IE_BAR_ZOOMS = [0.5, 1, 2, 4] as const;

/**
 * 하나 이상 끝 ‖ 막대의 월드 x(선 규칙, SPEC-VIEW-001 design.md §5.1): 끝 기호 기준점 = 끝점 x를 보통 굵기 세로선의 그려진 중심에,
 * 막대 = 기준점 − 17을 다시 막대 획 굵기(보통 굵기와 같음)의 그려진 중심에(symbol-layout.ts snapX와 같은 식). 이 장면은 DPR 1(rx = 1)
 */
function ieBarX(s: MarkerScene, endX: number): number {
  const base = deviceWidth(s.strokes.edge ?? NaN, 1);
  const anchor = snapWorld(endX, s.view.x, s.view.zoom, 1, base);
  return snapWorld(anchor - 17, s.view.x, s.view.zoom, 1, base);
}

test('AC-ENG-008 (10)·(11) IE: 막대·원 획 굵기 = 관계선 굵기, 크기는 배율을 따른다', async ({
  harness: page,
}) => {
  test.setTimeout(240_000);
  const rows: string[] = [];
  for (const zoom of IE_BAR_ZOOMS) {
    // 하나 이상 끝의 막대(x = 17, y −7~+7)를 y = 6 가로 행에서
    const s = await markerScene(page, 'ie', MARKER_RELS.many, zoom);
    expect(s.strokes.marker, 'marker stroke uniform = edge stroke uniform').toBe(s.strokes.edge);
    const end = s.geometry.find((e) => e.id === MARKER_RELS.many)?.child;
    if (!end) throw new Error('no end');
    const barX = ieBarX(s, end.x);
    const bar = s.parts.find(
      (p) =>
        p.relationshipId === MARKER_RELS.many &&
        p.role === 'child' &&
        p.part === 'bar' &&
        p.shape.type === 'line' &&
        Math.abs(p.shape.x0 - barX) < 0.5,
    );
    expect(bar, 'bar part record').toBeDefined();
    if (!bar) continue;
    const [bx] = toDevice(s, barX, end.y);
    const row = ANCHOR.y - 6 * zoom; // y = 6(위쪽) — 장치 픽셀 가운데 행
    const iso = windowIsolation(windowPixels('row', row, bx, s.w), obstaclesOf(s, bar), s.w);
    expect(iso.ok, `bar isolation zoom ${zoom} nearest ${iso.nearest}`).toBe(true);
    const width = strokeAlongRow(s.img, row, bx, s.w, s.canvas, s.stroke);
    const ref = referenceLineWidth(s, MARKER_RELS.many, endDistance('ie', 'child', 'oneOrMany'));
    expect(Math.abs(width - s.w), `bar width zoom ${zoom}`).toBeLessThanOrEqual(0.5);
    expect(Math.abs(ref.width - s.w), `line width zoom ${zoom}`).toBeLessThanOrEqual(0.5);
    // (11) 막대 세로 잉크 길이 = 14 × 배율 + w (1 장치 px 이내)
    const length = inkRunRows(
      s.img,
      bx,
      s.w,
      [ANCHOR.y - 12 * zoom - 4, ANCHOR.y + 12 * zoom + 4],
      s.canvas,
      s.stroke,
    );
    expect(Math.abs(length - (14 * zoom + s.w)), `bar length zoom ${zoom}`).toBeLessThanOrEqual(1);
    rows.push(
      `bar z${zoom}: w=${s.w} ink=${width.toFixed(2)} line=${ref.width.toFixed(2)}@col${ref.col}${ref.fallback ? '(fallback)' : ''} len=${length}`,
    );

    // 없거나 하나 끝의 원(가운데 x = 16.5, 지름 9) 위쪽 획을 원 가운데 열에서
    const r = await markerScene(page, 'ie', MARKER_RELS.zeroOrOne, zoom);
    const rEnd = r.geometry.find((e) => e.id === MARKER_RELS.zeroOrOne)?.child;
    if (!rEnd) throw new Error('no end');
    const ring = r.parts.find(
      (p) =>
        p.relationshipId === MARKER_RELS.zeroOrOne && p.role === 'child' && p.shape.type === 'ring',
    );
    expect(ring, 'ring part record').toBeDefined();
    if (!ring || ring.shape.type !== 'ring') continue;
    const [cx, cy] = toDevice(r, ring.shape.cx, ring.shape.cy);
    const col = Math.floor(cx);
    const top = cy - ring.shape.r * zoom;
    const ringIso = windowIsolation(
      windowPixels('column', col, top, r.w),
      obstaclesOf(r, ring, MARKER_RELS.zeroOrOne),
      r.w,
    );
    expect(ringIso.ok, `ring isolation zoom ${zoom} nearest ${ringIso.nearest}`).toBe(true);
    const ringWidth = strokeAlongColumn(r.img, col, top, r.w, r.canvas, r.stroke);
    expect(Math.abs(ringWidth - r.w), `ring width zoom ${zoom}`).toBeLessThanOrEqual(0.5);
    // (11) 원 바깥 지름 = 9 × 배율 + w
    const span = inkSpanInColumn(
      r.img,
      col,
      [Math.floor(cy - 8 * zoom - 4), Math.ceil(cy + 8 * zoom + 4)],
      r.canvas,
      r.stroke,
    );
    expect(Math.abs(span - (9 * zoom + r.w)), `ring diameter zoom ${zoom}`).toBeLessThanOrEqual(1);
    // (12) 원 가운데 픽셀은 캔버스 색(채움이 관계선을 가림)
    const at = (Math.floor(cy) * r.img.width + col) * 4;
    for (let c = 0; c < 3; c++) {
      expect(
        Math.abs((r.img.data[at + c] as number) - (r.canvas[c] as number)),
        `ring fill zoom ${zoom}`,
      ).toBeLessThanOrEqual(8);
    }
    rows.push(`ring z${zoom}: ink=${ringWidth.toFixed(2)} span=${span}`);
  }
  console.log(`[AC-ENG-008 (10)(11) IE] ${rows.join(' | ')}`);
});

test('AC-ENG-008 (10)·(11) IDEF1X: 글자 1·P 세로 줄기 굵기, 크기 기록, 빈 마름모 채움', async ({
  harness: page,
}) => {
  test.setTimeout(240_000);
  // 줄기 x(옆면에서 바깥쪽): 글자는 뒤집지 않고 가로로만 옮기므로 잴 끝의 옆면에 따라 다르다(SPEC 0.7.3 B2 정정).
  // 1은 줄기가 글자 상자 가운데라 양쪽 14, P는 줄기가 글자 상자 왼쪽 변이라 오른쪽 옆면 끝 11·왼쪽 옆면 끝 17.
  const cases = [
    {
      rel: MARKER_RELS.one,
      part: 'letter-1',
      cardinality: 'one',
      stemX: { right: 14, left: 14 },
      rowY: 5,
      zooms: [1, 2, 4],
    },
    {
      rel: MARKER_RELS.many,
      part: 'letter-P',
      cardinality: 'oneOrMany',
      stemX: { right: 11, left: 17 },
      rowY: 4,
      zooms: [2, 4],
    },
  ] as const;
  const rows: string[] = [];
  for (const c of cases) {
    for (const zoom of c.zooms) {
      const s = await markerScene(page, 'idef1x', c.rel, zoom);
      expect(s.strokes.marker).toBe(s.strokes.edge);
      const { end, dir } = attachedSegment(s, c.rel);
      const stemOut = dir > 0 ? c.stemX.right : c.stemX.left;
      const stemWorldX = end.x + dir * stemOut;
      const stem = s.parts.find(
        (p) =>
          p.relationshipId === c.rel &&
          p.part === c.part &&
          p.shape.type === 'line' &&
          p.shape.x0 === p.shape.x1 &&
          Math.abs(p.shape.x0 - stemWorldX) < 0.5,
      );
      expect(stem, `${c.part} stem record (x = ${stemOut} outward)`).toBeDefined();
      if (!stem) continue;
      const [sx] = toDevice(s, stemWorldX, end.y);
      const row = ANCHOR.y - c.rowY * zoom;
      const iso = windowIsolation(windowPixels('row', row, sx, s.w), obstaclesOf(s, stem), s.w);
      expect(iso.ok, `${c.part} isolation zoom ${zoom} nearest ${iso.nearest}`).toBe(true);
      const width = strokeAlongRow(s.img, row, sx, s.w, s.canvas, s.stroke);
      expect(Math.abs(width - s.w), `${c.part} width zoom ${zoom}`).toBeLessThanOrEqual(0.5);
      const ref = referenceLineWidth(s, c.rel, endDistance('idef1x', 'child', c.cardinality));
      expect(Math.abs(ref.width - s.w), `line width zoom ${zoom}`).toBeLessThanOrEqual(0.5);
      rows.push(
        `${c.part} z${zoom}: x=${stemOut} ink=${width.toFixed(2)} line=${ref.width.toFixed(2)}@col${ref.col}${ref.fallback ? '(fallback)' : ''}`,
      );
    }
  }
  console.log(`[AC-ENG-008 (10) IDEF1X] ${rows.join(' | ')}`);
  // (11) 기록: 글자 상자 6 × 8, 점 지름 9, 빈 마름모 14 × 9가 배율 0.5·1·2·4에서 같다. (12) 빈 마름모 가운데는 캔버스 색
  for (const zoom of [0.5, 1, 2, 4]) {
    const s = await markerScene(page, 'idef1x', MARKER_RELS.one, zoom);
    const letter = s.parts.filter(
      (p) => p.relationshipId === MARKER_RELS.one && p.part === 'letter-1',
    );
    const xs = letter.flatMap((p) => (p.shape.type === 'line' ? [p.shape.x0, p.shape.x1] : []));
    const ys = letter.flatMap((p) => (p.shape.type === 'line' ? [p.shape.y0, p.shape.y1] : []));
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThanOrEqual(6.5);
    expect(Math.abs(Math.max(...ys) - Math.min(...ys) - 8)).toBeLessThanOrEqual(0.5);
    const dot = s.parts.find(
      (p) => p.relationshipId === MARKER_RELS.one && p.shape.type === 'disc',
    );
    expect(dot?.shape.type === 'disc' ? dot.shape.r * 2 : NaN).toBeCloseTo(9, 0);
    // 빈 마름모는 부모 없거나 하나 끝(mk_diamond 부모 쪽)
    const d = await markerScene(page, 'idef1x', MARKER_RELS.diamond, zoom, 'parent');
    const diamond = d.parts.find(
      (p) => p.relationshipId === MARKER_RELS.diamond && p.part === 'diamond',
    );
    expect(diamond, 'diamond part record').toBeDefined();
    if (diamond?.shape.type === 'diamond') {
      const px = diamond.shape.points.map((p) => p[0]);
      const py = diamond.shape.points.map((p) => p[1]);
      expect(Math.abs(Math.max(...px) - Math.min(...px) - 14)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(Math.max(...py) - Math.min(...py) - 9)).toBeLessThanOrEqual(0.5);
      const [dx, dy] = toDevice(
        d,
        (Math.max(...px) + Math.min(...px)) / 2,
        (Math.max(...py) + Math.min(...py)) / 2,
      );
      if (dx >= 0 && dy >= 0 && dx < d.img.width && dy < d.img.height) {
        const at = (Math.floor(dy) * d.img.width + Math.floor(dx)) * 4;
        for (let c = 0; c < 3; c++)
          expect(
            Math.abs((d.img.data[at + c] as number) - (d.canvas[c] as number)),
          ).toBeLessThanOrEqual(8);
      }
    }
  }
});

test('AC-ENG-008 (12): 기호 아틀라스에 끝 기호·갈림점·덮개 칸이 없고 열쇠·사슬은 남는다', async ({
  harness: page,
}) => {
  const kinds = await page.evaluate(async () => {
    const h = window.erdHarness;
    await h.mount({ tables: 0, fixture: 'markers', notation: 'ie' });
    await h.settle();
    return h.symbolAtlasKinds();
  });
  for (const gone of ['ring-mask', 'diamond-mask', 'junction']) expect(kinds).not.toContain(gone);
  expect(kinds.filter((k) => k.startsWith('ie-') || k.startsWith('idef1x-'))).toEqual([]);
  expect(kinds).toContain('key');
  expect(kinds).toContain('chain');
});
