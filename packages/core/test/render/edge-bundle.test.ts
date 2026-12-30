import { describe, expect, it } from 'vitest';
import {
  findJunctions,
  narrowThreshold,
  routeBundle,
  type BundleInput,
} from '../../src/render/edges/bundle.js';
import { buildSymbolAtlas } from '../../src/render/edges/symbol-atlas.js';
import { layoutSymbols } from '../../src/render/edges/symbol-layout.js';
import { computeLineage } from '../../src/render/lineage.js';
import { lodPlan } from '../../src/render/lod.js';
import { NOTATION, childMinLength, endDistance, laneBase } from '../../src/render/notation.js';
import { isHidden } from '../../src/render/render-data/field.js';
import {
  HEADER_HEIGHT,
  ROW_HEIGHT,
  createRenderData,
  type RenderData,
} from '../../src/render/render-data/index.js';
import type { Segment } from '../../src/render/render-data/edges.js';
import { displayOrder } from '../../src/render/display-order.js';
import { LIGHT_THEME } from '../../src/render/theme.js';
import { columnRows } from '../support/column-rows.js';
import { viewSchema } from '../support/view-schema.js';
import {
  NARROW_GAP,
  NARROW_PAIR,
  SHARED_SPACE,
  edgeSchema,
  edgeSchemaWithNotation,
  narrowPairPosition,
} from '../support/edge-schema.js';

// T-071 관계선 줄기 묶기와 통로 (design.md §3.4 "줄기 묶기"·"통로 위치"·"좁은 틈"·"테이블 위를 지나지 않음"·"부분 갱신", D-12, D-16,
// AC-ENG-008 (1)~(4), AC-ENG-007, acceptance.md §2 경계 사례).

type R = { x: number; y: number; w: number; h: number };
const rect = (x: number, y: number, w = 100, h = 100): R => ({ x, y, w, h });

const input = (over: Partial<BundleInput> & { id: string; p: R; c: R }): BundleInput => ({
  parentTableId: 'P',
  childTableId: 'C',
  parentDock: 'P#P.id',
  parentY: 50,
  childY: 80,
  offset: 33,
  rank: 0,
  childMin: 24,
  dashed: false,
  ...over,
});

/** 옆면 공간 배정이 순번 n에 주는 통로 거리(need가 모두 laneBase 33일 때: 33 + 8n, T-077) */
const L = (n: number): { offset: number; rank: number } => ({ offset: 33 + 8 * n, rank: n });

/** 선분이 사각형(각 변에서 0.5 안으로 줄인 것)의 안쪽과 겹치는가(수평·수직 선분) */
const crossesInside = (s: Segment | readonly number[], r: R): boolean => {
  const minX = r.x + 0.5;
  const maxX = r.x + r.w - 0.5;
  const minY = r.y + 0.5;
  const maxY = r.y + r.h - 0.5;
  const [x0, y0, x1, y1] = s as [number, number, number, number];
  const sx0 = Math.min(x0, x1);
  const sx1 = Math.max(x0, x1);
  const sy0 = Math.min(y0, y1);
  const sy1 = Math.max(y0, y1);
  return sx1 > minX && sx0 < maxX && sy1 > minY && sy0 < maxY;
};
const segLength = (s: readonly number[]): number =>
  Math.abs((s[2] as number) - (s[0] as number)) + Math.abs((s[3] as number) - (s[1] as number));

describe('넓은 틈 규칙: 통로 x = 기준 옆면 ± o(옆면 공간 배정이 준 통로 거리, T-077)', () => {
  it('통로 x는 받은 통로 거리 o를 그대로 쓴다: o = 33, 41, 49, 57이면 부모 옆면 + o', () => {
    for (const n of [0, 1, 2, 3]) {
      const [r] = routeBundle([input({ id: 'a', p: rect(0, 0), c: rect(300, 0), ...L(n) })]);
      expect(r?.segments[1]?.[0]).toBe(100 + 33 + 8 * n);
    }
  });

  it('마주 보기(자식이 오른쪽): 부모 오른쪽 → 통로 → 자식 왼쪽, 첫 가로 구간 o', () => {
    const [r] = routeBundle([input({ id: 'a', p: rect(0, 0), c: rect(300, 0), ...L(3) })]);
    expect(r?.rule).toBe('wide');
    expect(r?.segments).toEqual([
      [100, 50, 157, 50],
      [157, 50, 157, 80],
      [157, 80, 300, 80],
    ]);
    expect([r?.parentSide, r?.childSide]).toEqual([1, -1]);
  });

  it('마주 보기(자식이 왼쪽): 부모 왼쪽 − o', () => {
    const [r] = routeBundle([input({ id: 'a', p: rect(500, 0), c: rect(0, 200), ...L(1) })]);
    expect(r?.segments[0]).toEqual([500, 50, 459, 50]);
    expect(r?.segments.at(-1)).toEqual([459, 80, 100, 80]);
    expect([r?.parentSide, r?.childSide]).toEqual([-1, 1]);
  });

  it('두 도킹 행 높이가 같으면 가로 한 줄(ㅡ자)', () => {
    const [r] = routeBundle([input({ id: 'a', p: rect(0, 0), c: rect(300, 0), childY: 50 })]);
    expect(r?.segments).toEqual([[100, 50, 300, 50]]);
  });

  it('같은 부모 도킹 행·같은 쪽·같은 선 모양·같은 통로 기준이면 한 줄기(같은 통로 x), 선 모양이 다르면 따로(8 떨어짐)', () => {
    const p = rect(0, 0);
    const c = rect(300, 0, 100, 300);
    const routes = routeBundle([
      input({ id: 's1', p, c, childY: 120, ...L(0) }),
      input({ id: 's2', p, c, childY: 200, ...L(0) }),
      input({ id: 'd1', p, c, childY: 160, ...L(1), dashed: true }),
    ]);
    const [s1, s2, d1] = routes;
    expect(s1?.trunk).toBe(s2?.trunk);
    expect(d1?.trunk).not.toBe(s1?.trunk);
    expect(s1?.segments[1]?.[0]).toBe(133);
    expect(s2?.segments[1]?.[0]).toBe(133);
    expect(d1?.segments[1]?.[0]).toBe(141);
  });
});

describe('좁은 틈 규칙(design.md §3.4 "좁은 틈", D-16)', () => {
  const A = rect(0, 0, 100, 100);
  const pairInputs = (gap: number): BundleInput[] => {
    const B = rect(100 + gap, 40, 100, 100);
    return [
      // 식별(순번 0 o 33, 자식 정확히 하나 c 24) + 비식별(순번 1 o 41, 자식 없거나 여럿 c 37) → 문턱 IE 78
      input({ id: 'ident', p: A, c: B, childY: 80, ...L(0), childMin: 24 }),
      input({ id: 'non', p: A, c: B, childY: 104, ...L(1), childMin: 37, dashed: true }),
    ];
  };

  it('문턱 = 옆면 쌍 관계들의 o + c 최댓값(AC-ENG-008 N: IE max(33 + 24, 41 + 37) = 78)', () => {
    expect(narrowThreshold(pairInputs(30))).toBe(78);
  });

  it('틈 30(쌍 N): 통로가 왼쪽 테이블 오른쪽 끝 + 10, + 20이고 식별(순번 0)이 가까운 쪽', () => {
    const routes = routeBundle(pairInputs(30));
    const lanes = Object.fromEntries(routes.map((r) => [r.id, r.segments[1]?.[0]]));
    expect(routes.every((r) => r.rule === 'narrow')).toBe(true);
    expect(lanes).toEqual({ ident: 110, non: 120 });
    expect(routes[0]?.trunk).not.toBe(routes[1]?.trunk);
  });

  it('문턱 바로 위·아래: 틈 78이면 넓은 틈, 77이면 좁은 틈', () => {
    expect(routeBundle(pairInputs(78)).map((r) => r.rule)).toEqual(['wide', 'wide']);
    expect(routeBundle(pairInputs(77)).map((r) => r.rule)).toEqual(['narrow', 'narrow']);
  });

  it('틈 0(맞닿음): 통로가 모두 맞닿은 옆면 위', () => {
    const routes = routeBundle(pairInputs(0));
    // 옆면 위 가로 구간은 길이 0이라 빠지고 맞닿은 옆면(x 100) 위 세로 선분만 남는다
    for (const r of routes) {
      expect(r.segments.every((g) => g[0] === 100 && g[2] === 100)).toBe(true);
      expect(r.segments[0]?.[1]).toBe(50);
    }
  });

  it('줄기가 많은 좁은 틈(틈 12, 줄기 3): A에서 나가는 줄기 순번 오름차순, B에서 나가는 줄기 내림차순 → + 3, + 6, + 9', () => {
    const B = rect(112, 40, 100, 200);
    const routes = routeBundle([
      input({ id: 'a0', p: A, c: B, childY: 90, ...L(0) }),
      input({ id: 'a2', p: A, c: B, parentDock: 'P#P.k', parentY: 74, childY: 150, ...L(2) }),
      input({
        id: 'b1',
        parentTableId: 'C',
        childTableId: 'P',
        parentDock: 'C#C.id',
        p: B,
        c: A,
        parentY: 82,
        childY: 20,
        ...L(1),
        dashed: true,
      }),
    ]);
    const lanes = Object.fromEntries(routes.map((r) => [r.id, r.segments[1]?.[0]]));
    expect(lanes).toEqual({ a0: 103, a2: 106, b1: 109 });
  });

  it('ㅡ자 관계만으로 된 줄기는 자리를 차지하지 않는다(k에 넣지 않음)', () => {
    const B = rect(120, 0, 100, 100);
    const routes = routeBundle([
      input({ id: 'flat', p: A, c: B, childY: 50, ...L(0) }),
      input({ id: 'bend', p: A, c: B, childY: 90, ...L(1), dashed: true }),
    ]);
    expect(routes[0]?.segments).toEqual([[100, 50, 120, 50]]);
    expect(routes[1]?.segments[1]?.[0]).toBe(110);
  });

  it('같은 입력이면 같은 경로(이력 없음)', () => {
    expect(routeBundle(pairInputs(30))).toEqual(routeBundle(pairInputs(30)));
  });
});

describe('ㄷ자와 자기 참조: 기준 옆면', () => {
  it('부모가 더 바깥(오른쪽)이면 부모 옆면 기준, 통로 기준 = 부모', () => {
    const [r] = routeBundle([
      input({ id: 'u', p: rect(0, 0, 200), c: rect(50, 300, 100), childY: 340, ...L(1) }),
    ]);
    expect(r?.rule).toBe('loop');
    expect(r?.segments).toEqual([
      [200, 50, 241, 50],
      [241, 50, 241, 340],
      [241, 340, 150, 340],
    ]);
  });

  it('자식이 더 바깥이면 자식 옆면 기준(자식 테이블마다 따로 줄기), 통로 x = 자식 옆면 + o', () => {
    const p = rect(0, 0, 100);
    // 오른쪽으로 도는 길이 |100 − 120| = 20 < 왼쪽 |0 − 50| = 50 → 오른쪽, 자식 오른쪽 끝(120)이 더 바깥
    const routes = routeBundle([input({ id: 'u', p, c: rect(50, 300, 70), childY: 340, ...L(0) })]);
    const r = routes[0];
    expect(r?.segments[0]).toEqual([100, 50, 153, 50]);
    expect(r?.segments.at(-1)).toEqual([153, 340, 120, 340]);
    expect(r?.trunk).toContain('C');
    const plain = routeBundle([input({ id: 'v', p: rect(0, 0, 200), c: rect(50, 300, 100) })]);
    expect(plain[0]?.trunk).not.toContain('C');
  });

  it('바깥으로 도는 길이가 짧은 쪽(같으면 오른쪽)', () => {
    // 오른쪽: 2 × 300 − 300 − 150 = 150, 왼쪽: 100 + 0 − 0 = 100 → 왼쪽
    const [left] = routeBundle([
      input({ id: 'l', p: rect(100, 0, 200), c: rect(0, 300, 150), childY: 340 }),
    ]);
    expect([left?.parentSide, left?.childSide]).toEqual([-1, -1]);
    expect(left?.segments[0]).toEqual([100, 50, -33, 50]);
  });

  it('자기 참조는 오른쪽 옆면 + o로 나가 돌아온다', () => {
    const [r] = routeBundle([
      input({ id: 's', childTableId: 'P', p: rect(0, 0), c: rect(0, 0), childY: 90, ...L(1) }),
    ]);
    expect(r?.rule).toBe('self');
    expect(r?.segments).toEqual([
      [100, 50, 141, 50],
      [141, 50, 141, 90],
      [141, 90, 100, 90],
    ]);
  });
});

describe('테이블 위를 지나지 않음(우선순위 1, 모든 규칙)', () => {
  it('두 사각형이 겹치지 않는 여러 배치에서 어느 선분도 양 끝 테이블 안쪽을 지나지 않는다', () => {
    const p = rect(400, 300, 150, 120);
    let checked = 0;
    for (let dx = -420; dx <= 420; dx += 15) {
      for (let dy = -300; dy <= 300; dy += 25) {
        const c = rect(400 + dx, 300 + dy, 140, 100);
        const overlap = c.x < p.x + p.w && p.x < c.x + c.w && c.y < p.y + p.h && p.y < c.y + c.h;
        if (overlap) continue;
        for (const lane of [0, 1, 4, 9]) {
          const rels = [
            input({ id: 'a', p, c, parentY: p.y + 42, childY: c.y + 66, ...L(lane), childMin: 25 }),
            input({ id: 'b', p, c, parentY: p.y + 42, childY: c.y + 42, ...L(lane + 1) }),
          ];
          for (const r of routeBundle(rels)) {
            for (const s of r.segments) {
              expect(crossesInside(s, p), `${dx},${dy},${lane} ${r.id} parent`).toBe(false);
              expect(crossesInside(s, c), `${dx},${dy},${lane} ${r.id} child`).toBe(false);
            }
            checked++;
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(1000);
  });
});

describe('갈림점: 줄기 위에서 세 갈래 이상 만나는 점', () => {
  it('시안 C2: 세 관계 중 가운데 두 갈래가 갈라지는 점에만, 줄기 끝에서 꺾이는 점에는 없다', () => {
    const members = [
      {
        id: 'r1',
        segments: [
          [0, 0, 25, 0],
          [25, 0, 25, 100],
          [25, 100, 80, 100],
        ] as Segment[],
      },
      {
        id: 'r2',
        segments: [
          [0, 0, 25, 0],
          [25, 0, 25, 24],
          [25, 24, 80, 24],
        ] as Segment[],
      },
      {
        id: 'r3',
        segments: [
          [0, 0, 25, 0],
          [25, 0, 25, 48],
          [25, 48, 80, 48],
        ] as Segment[],
      },
    ];
    const js = findJunctions(members);
    expect(js.map((j) => [j.x, j.y]).sort((a, b) => (a[1] as number) - (b[1] as number))).toEqual([
      [25, 24],
      [25, 48],
    ]);
    // 그 점을 지나는 관계(입력 순서). 주인은 첫 관계
    expect(js.find((j) => j.y === 24)?.relationships).toEqual(['r1', 'r2', 'r3']);
  });

  it('ㅡ자 관계가 통로를 가로지르는 부모 점은 갈림점(좌·우·아래)', () => {
    const js = findJunctions([
      { id: 'flat', segments: [[0, 0, 80, 0]] as Segment[] },
      {
        id: 'bend',
        segments: [
          [0, 0, 25, 0],
          [25, 0, 25, 40],
          [25, 40, 80, 40],
        ] as Segment[],
      },
    ]);
    expect(js.map((j) => [j.x, j.y])).toEqual([[25, 0]]);
  });

  it('관계 하나뿐인 줄기에는 갈림점이 없다', () => {
    expect(
      findJunctions([
        {
          id: 'r',
          segments: [
            [0, 0, 25, 0],
            [25, 0, 25, 40],
            [25, 40, 80, 40],
          ] as Segment[],
        },
      ]),
    ).toEqual([]);
  });
});

// ------------------------------------------------------------------------------------------------
// 렌더링 데이터 위의 AC-ENG-008 (1)~(4) — test/support/edge-schema.ts

function edgeData(notation: 'ie' | 'idef1x' = 'ie'): RenderData {
  const data = createRenderData(edgeSchemaWithNotation(notation));
  const n1 = data.tables.rect(data.tables.indexOf(NARROW_PAIR.left));
  const at = narrowPairPosition(n1);
  data.moveTable(data.tables.indexOf(NARROW_PAIR.right), at.x, at.y);
  return data;
}

const segmentsOf = (data: RenderData, id: string): number[][] => {
  const s = data.edges.slotOf(id);
  const out: number[][] = [];
  for (let k = s * 5; k < s * 5 + 5; k++) {
    if (isHidden(data.edges.style.array[k] as number)) continue;
    out.push([
      data.edges.x0.array[k] as number,
      data.edges.y0.array[k] as number,
      data.edges.x1.array[k] as number,
      data.edges.y1.array[k] as number,
    ]);
  }
  return out;
};
const rectOf = (data: RenderData, id: string): R => data.tables.rect(data.tables.indexOf(id));
const rowCenter = (data: RenderData, tableId: string, columnId: string): number => {
  const table = edgeSchema.tables.find((t) => t.id === tableId);
  const row = table ? displayOrder(table).findIndex((c) => c.id === columnId) : -1;
  return rectOf(data, tableId).y + HEADER_HEIGHT + row * ROW_HEIGHT + ROW_HEIGHT / 2;
};
const relOf = (id: string) => {
  const r = edgeSchema.relationships.find((x) => x.id === id);
  if (!r) throw new Error(id);
  return r;
};
const NARROW_RELS = ['rel_n_ident', 'rel_n_non'];

describe('AC-ENG-008 (1)·(2): 끝점과 테이블 위를 지나지 않음(렌더링 데이터)', () => {
  const data = edgeData();

  it('좁은 틈 쌍 N의 틈은 30이다(시험 데이터)', () => {
    const n1 = rectOf(data, 'n1');
    const n2 = rectOf(data, 'n2');
    expect(n2.x - (n1.x + n1.w)).toBe(NARROW_GAP);
  });

  it('(1) 모든 선분이 수평·수직, 끝점 y = 도킹 행(표시 순서) 세로 중심, x = 테이블 왼쪽 또는 오른쪽 끝(비켜 그리기 없음)', () => {
    for (const rel of edgeSchema.relationships) {
      const segs = segmentsOf(data, rel.id);
      expect(segs.length, rel.id).toBeGreaterThan(0);
      for (const s of segs) expect(s[0] === s[2] || s[1] === s[3], rel.id).toBe(true);
      const first = segs[0] as number[];
      const last = segs.at(-1) as number[];
      expect(first[1], rel.id).toBe(
        rowCenter(data, rel.parentTableId, rel.parentColumnIds[0] as string),
      );
      expect(last[3], rel.id).toBe(
        rowCenter(data, rel.childTableId, rel.childColumnIds[0] as string),
      );
      const p = rectOf(data, rel.parentTableId);
      const c = rectOf(data, rel.childTableId);
      expect([p.x, p.x + p.w], rel.id).toContain(first[0]);
      expect([c.x, c.x + c.w], rel.id).toContain(last[2]);
      const ends = data.edgeEnds(data.edges.slotOf(rel.id));
      expect(ends?.parent).toEqual({ x: first[0], y: first[1], side: ends?.parent.side });
    }
  });

  it('(2) 모든 관계(N 포함)의 모든 선분이 양 끝 테이블 사각형(0.5 안으로 줄인 것)과 겹치지 않는다', () => {
    for (const rel of edgeSchema.relationships) {
      for (const s of segmentsOf(data, rel.id)) {
        expect(crossesInside(s, rectOf(data, rel.parentTableId)), `${rel.id} parent`).toBe(false);
        if (rel.parentTableId !== rel.childTableId) {
          expect(crossesInside(s, rectOf(data, rel.childTableId)), `${rel.id} child`).toBe(false);
        }
      }
    }
  });

  it('(2) 넓은 틈 관계: 첫 가로 선분 ≥ laneBase(IE 33), 마지막 가로 선분 ≥ c, 끝 기호 바깥쪽 끝이 옆면에 붙은 가로 선분 위', () => {
    for (const rel of edgeSchema.relationships) {
      if (NARROW_RELS.includes(rel.id)) continue;
      const segs = segmentsOf(data, rel.id);
      if (segs.length === 1) continue;
      const first = segs[0] as number[];
      const last = segs.at(-1) as number[];
      const childEnd = endDistance('ie', 'child', rel.childCardinality);
      const parentEnd = endDistance('ie', 'parent', rel.parentCardinality);
      expect(segLength(first), `${rel.id} first`).toBeGreaterThanOrEqual(laneBase('ie'));
      expect(segLength(last), `${rel.id} last`).toBeGreaterThanOrEqual(childMinLength(childEnd));
      expect(segLength(first) + 0.5).toBeGreaterThanOrEqual(parentEnd);
      expect(segLength(last) + 0.5).toBeGreaterThanOrEqual(childEnd);
    }
  });
});

describe('AC-ENG-008 (3)·(4): 줄기·갈림점·통로 간격(렌더링 데이터)', () => {
  const data = edgeData();
  const atlas = buildSymbolAtlas();
  const visible = edgeSchema.relationships
    .map((r) => data.edges.slotOf(r.id))
    .sort((a, b) => a - b);
  const tables = edgeSchema.tables.map((t) => data.tables.indexOf(t.id)).sort((a, b) => a - b);
  layoutSymbols(data, atlas, lodPlan('near'), 'ie', visible, tables, 'k1');
  const junctionSymbols = junctionDiscs(data);
  const laneX = (id: string): number => (segmentsOf(data, id)[1] as number[])[0] as number;

  it('(3) P의 세 관계는 첫 가로 선분이 같고 세로 통로 x가 같다(한 줄기)', () => {
    const ids = ['rel_p_cart', 'rel_p_cart_gift', 'rel_p_wish'];
    const firsts = ids.map((id) => segmentsOf(data, id)[0]);
    expect(firsts[1]).toEqual(firsts[0]);
    expect(firsts[2]).toEqual(firsts[0]);
    expect(new Set(ids.map(laneX)).size).toBe(1);
    expect(new Set(ids.map((id) => data.trunkOf(id))).size).toBe(1);
  });

  it('(3) 세 갈래 이상 만나는 점의 수 = 갈림점 기호 수, 각 기호 중심은 그 점과 0.5 이내(P는 2개)', () => {
    const trunks = new Map<string, { id: string; segments: Segment[] }[]>();
    for (const rel of edgeSchema.relationships) {
      const key = data.trunkOf(rel.id) as string;
      const list = trunks.get(key) ?? [];
      list.push({ id: rel.id, segments: segmentsOf(data, rel.id) as unknown as Segment[] });
      trunks.set(key, list);
    }
    const points = [...trunks.values()].flatMap((m) => findJunctions(m));
    expect(junctionSymbols).toHaveLength(points.length);
    for (const pt of points) {
      const hit = junctionSymbols.filter(
        (s) => Math.abs(s.x + s.w / 2 - pt.x) <= 0.5 && Math.abs(s.y + s.h / 2 - pt.y) <= 0.5,
      );
      expect(hit).toHaveLength(1);
    }
    const pLane = laneX('rel_p_cart');
    expect(points.filter((p) => p.x === pLane)).toHaveLength(2);
    expect(junctionSymbols.every((s) => s.w === NOTATION.junctionDiameter)).toBe(true);
  });

  it('(3) Q의 식별·비식별 관계는 줄기를 따로 쓰고 통로 x가 정확히 8 떨어지며 둘 사이에 갈림점이 없다', () => {
    expect(data.trunkOf('rel_q_ident')).not.toBe(data.trunkOf('rel_q_non'));
    expect(laneX('rel_q_non') - laneX('rel_q_ident')).toBe(8);
    const top = rowCenter(data, 'q_cat', 'q_cat.id');
    const bottom = rowCenter(data, 'q_item', 'q_item.alt_cat_id');
    const between = junctionSymbols.filter((s) => {
      const x = s.x + s.w / 2;
      const y = s.y + s.h / 2;
      return x >= laneX('rel_q_ident') && x <= laneX('rel_q_non') && y >= top && y <= bottom;
    });
    expect(between).toHaveLength(0);
  });

  it('(4) 넓은 틈 줄기의 통로 x = 기준 옆면 ± o(옆면 공간 배정 기록의 통로 거리, T-077)', () => {
    for (const rel of edgeSchema.relationships) {
      if (NARROW_RELS.includes(rel.id)) continue;
      const segs = segmentsOf(data, rel.id);
      if (segs.length === 1) continue;
      const rec = data.laneRecord(rel.id);
      if (!rec) throw new Error(rel.id);
      const [tableId, sideKey] = rec.space.split('|') as [string, string];
      const t = rectOf(data, tableId);
      const side = sideKey === '1' ? 1 : -1;
      // 기준 옆면: 마주 보기는 부모 옆면, ㄷ자는 두 테이블 가운데 더 바깥 옆면, 자기 참조는 오른쪽 옆면
      const base = side === 1 ? t.x + t.w : t.x;
      expect(laneX(rel.id), rel.id).toBe(base + side * rec.offset);
    }
  });

  it('(4) 좁은 틈 쌍 N: 세로 통로가 n1 오른쪽 끝 + 10(식별)과 + 20(비식별)', () => {
    const n1 = rectOf(data, 'n1');
    expect(laneX('rel_n_ident') - (n1.x + n1.w)).toBe(10);
    expect(laneX('rel_n_non') - (n1.x + n1.w)).toBe(20);
    expect(data.trunkOf('rel_n_ident')).not.toBe(data.trunkOf('rel_n_non'));
  });
});

describe('부분 갱신과 판정 이력 없음(REQ-ENG-007, AC-ENG-007)', () => {
  it('테이블을 옮기면 그 테이블에 연결된 관계 칸만 바뀐다', () => {
    const d = edgeData();
    d.edges.drainChanged(() => undefined);
    const i = d.tables.indexOf('product');
    const r = d.tables.rect(i);
    d.moveTable(i, r.x + 30, r.y + 10);
    const changed: string[] = [];
    d.edges.drainChanged((s) => changed.push(d.edges.idAt(s) as string));
    expect(changed.sort()).toEqual(d.relationshipsOfTable('product').sort());
  });

  it('틈이 문턱을 지나면 경로가 한 번에 바뀌고(좁은 틈 → 넓은 틈) 연결된 관계만 바뀐다, 되돌리면 처음과 같다', () => {
    const d = edgeData();
    const before = NARROW_RELS.map((id) => segmentsOf(d, id));
    const n2 = d.tables.indexOf('n2');
    const at = d.tables.rect(n2);
    d.edges.drainChanged(() => undefined);
    // 틈 30 → 90: 문턱(IE 78)을 넘어 넓은 틈
    d.moveTable(n2, at.x + 60, at.y);
    const changed: string[] = [];
    d.edges.drainChanged((s) => changed.push(d.edges.idAt(s) as string));
    expect(changed.sort()).toEqual([...NARROW_RELS].sort());
    const n1 = rectOf(d, 'n1');
    expect(laneX(d, 'rel_n_ident') - (n1.x + n1.w)).toBe(33);
    expect(laneX(d, 'rel_n_non') - (n1.x + n1.w)).toBe(41);
    d.moveTable(n2, at.x, at.y);
    expect(NARROW_RELS.map((id) => segmentsOf(d, id))).toEqual(before);
  });

  it('관계가 줄기를 옮기면 떠난 줄기와 새 줄기의 갈림점을 다시 정하고, 그 줄기의 다른 관계 경로는 그대로다', () => {
    const d = edgeData();
    const atlas = buildSymbolAtlas();
    const draw = (key: string) => {
      const slots = edgeSchema.relationships.map((r) => d.edges.slotOf(r.id)).sort((a, b) => a - b);
      const tables = edgeSchema.tables.map((t) => d.tables.indexOf(t.id)).sort((a, b) => a - b);
      layoutSymbols(d, atlas, lodPlan('near'), 'ie', slots, tables, key);
      return junctionDiscs(d).length;
    };
    const before = draw('a');
    const wishBefore = segmentsOf(d, 'rel_p_wish');
    // cart를 product 위로 겹치게 끌어 cart 관계 둘을 ㄷ자(다른 줄기)로 옮긴다
    const cart = d.tables.indexOf('cart');
    const p = rectOf(d, 'product');
    d.moveTable(cart, p.x + 10, p.y - 200);
    const after = draw('b');
    expect(segmentsOf(d, 'rel_p_wish')).toEqual(wishBefore);
    expect(d.trunkOf('rel_p_cart')).not.toBe(d.trunkOf('rel_p_wish'));
    expect(after).not.toBe(before);
  });
});

function laneX(data: RenderData, id: string): number {
  return (segmentsOf(data, id)[1] as number[])[0] as number;
}

describe('계보 조명과 갈림점 색(design.md §3.4 "계보 조명과 줄기")', () => {
  const atlas = buildSymbolAtlas();
  const junctions = (d: RenderData) => {
    const slots = edgeSchema.relationships.map((r) => d.edges.slotOf(r.id)).sort((a, b) => a - b);
    const tables = edgeSchema.tables.map((t) => d.tables.indexOf(t.id)).sort((a, b) => a - b);
    layoutSymbols(d, atlas, lodPlan('near'), 'ie', slots, tables, `k${d.version}`);
    return junctionDiscs(d);
  };
  const pJunction = (d: RenderData) => {
    const lane = laneX(d, 'rel_p_cart');
    return junctions(d).filter((s) => Math.abs(s.x + s.w / 2 - lane) < 0.5);
  };

  it('계보가 없으면 rel.junction 색', () => {
    const d = edgeData();
    expect(pJunction(d).every((s) => s.color.join() === LIGHT_THEME.relJunction.join())).toBe(true);
  });

  it('그 점을 지나는 관계에 강조 관계가 있으면 강조색', () => {
    const d = edgeData();
    d.setLineage(computeLineage(d.schema, [{ kind: 'table', id: 'product' }]));
    expect(pJunction(d).every((s) => s.color.join() === LIGHT_THEME.relActive.join())).toBe(true);
  });

  it('그 점을 지나는 관계가 모두 흐린 관계면 rel.junction을 40% 불투명도로(캔버스 색과 섞음)', () => {
    const d = edgeData();
    d.setLineage(computeLineage(d.schema, [{ kind: 'table', id: 'q_cat' }]));
    const mixed = LIGHT_THEME.relJunction.map(
      (v, k) => (LIGHT_THEME.canvasBg[k] as number) * 0.6 + v * 0.4,
    );
    for (const s of pJunction(d)) {
      s.color.forEach((v, k) => expect(v).toBeCloseTo(mixed[k] as number, 6));
    }
  });

  it('강조 관계 선분은 흐린 관계 선분보다 뒤(위)에 그린다: 그리기 목록에서 강조 관계 칸이 마지막', async () => {
    const { orderForLineage } = await import('../../src/render/renderer.js');
    const d = edgeData();
    d.setLineage(computeLineage(d.schema, [{ kind: 'table', id: 'q_cat' }]));
    const slots = edgeSchema.relationships.map((r) => d.edges.slotOf(r.id)).sort((a, b) => a - b);
    const ordered = orderForLineage(d, [...slots]);
    const active = new Set(['rel_q_ident', 'rel_q_non'].map((id) => d.edges.slotOf(id)));
    expect(ordered.slice(-2).every((s) => active.has(s))).toBe(true);
    expect(ordered.slice(0, -2).every((s) => !active.has(s))).toBe(true);
  });
});

describe('관계 수정과 삭제', () => {
  it('관계를 지우면 같은 옆면 쌍의 남은 관계를 다시 판정한다(문턱이 바뀜)', () => {
    const d = edgeData();
    d.removeRelationship('rel_n_non');
    // 남은 식별 관계(순번 0 o 33, c 24)의 문턱은 57 > 30이라 여전히 좁은 틈: 줄기 1개 → 틈 가운데(+ 15)
    const n1 = rectOf(d, 'n1');
    expect(laneX(d, 'rel_n_ident') - (n1.x + n1.w)).toBe(15);
    expect(d.trunkOf('rel_n_non')).toBeUndefined();
  });

  it('부모 도킹 행이 바뀌면 순번이 바뀐다(접힌 테이블도 그 컬럼의 표시 순서 번호)', () => {
    const d = edgeData();
    const rel = relOf('rel_p_wish');
    d.syncRelationship({ ...rel, parentColumnIds: ['product.name'] });
    const p = rectOf(d, 'product');
    // product.name은 표시 행 1 → product 오른쪽 옆면 공간에서 행 0 점선 줄기(cart 둘) 뒤 순번 1 → o 33 + 8
    expect(d.laneRecord('rel_p_wish')?.rank).toBe(1);
    expect(laneX(d, 'rel_p_wish') - (p.x + p.w)).toBe(33 + 8);
  });
});

// ------------------------------------------------------------------------------------------------
// T-076 꺾임 여유 12와 T-077 옆면 공간 통로 배정(렌더링 데이터, design.md §3.4 "꺾임 여유"·"옆면 공간과 통로 배정"·"좁은 틈"·"부분 갱신",
// D-12, D-16, D-17, AC-ENG-008 (2)·(4), AC-ENG-007 (1), AC-ENG-017 (4))

const LANE_BASE = { ie: 33, idef1x: 26 } as const;
const BEND = 12;

/** 관계의 세로 통로 x(선분이 하나면 null — ㅡ자) */
const laneXOf = (data: RenderData, id: string): number | null => {
  const v = segmentsOf(data, id).find((s) => s[0] === s[2] && s[1] !== s[3]);
  return v ? (v[0] as number) : null;
};

/** 옆면 공간 키(테이블|옆면)의 기준 옆면 x */
const refXOf = (data: RenderData, space: string): number => {
  const [tableId, side] = space.split('|') as [string, string];
  const r = rectOf(data, tableId);
  return side === '1' ? r.x + r.w : r.x;
};

/**
 * 기록의 옆면 공간·순번으로, 시험이 따로 계산한 통로 거리(design.md §3.4 배정식): 줄기 need = 통로와 같은 쪽 끝마다
 * 부모 끝 laneBase − d, 자식 끝 c − d의 최댓값(마주 보기는 laneBase), o(r) = max(o(r − 1) + 8, need(r))
 */
function expectedOffsets(
  data: RenderData,
  notation: 'ie' | 'idef1x',
  rels: readonly { id: string; childCardinality: Parameters<typeof endDistance>[2] }[],
): Map<string, number> {
  const base = LANE_BASE[notation];
  const bySpace = new Map<string, Map<number, number>>();
  for (const rel of rels) {
    const rec = data.laneRecord(rel.id);
    if (!rec) continue;
    const segs = segmentsOf(data, rel.id);
    const r = data.relationshipAt(data.edges.slotOf(rel.id));
    if (!r) continue;
    const p = rectOf(data, r.parentTableId);
    const c = rectOf(data, r.childTableId);
    const facing = r.parentTableId !== r.childTableId && (c.x >= p.x + p.w || c.x + c.w <= p.x);
    const refX = refXOf(data, rec.space);
    const cMin = endDistance(notation, 'child', rel.childCardinality) + BEND;
    const pd = Math.abs(refX - ((segs[0] as number[])[0] as number));
    const cd = Math.abs(refX - ((segs.at(-1) as number[])[2] as number));
    const need = facing ? base : Math.max(base - pd, cMin - cd);
    const ranks = bySpace.get(rec.space) ?? new Map<number, number>();
    ranks.set(rec.rank, Math.max(ranks.get(rec.rank) ?? -Infinity, need));
    bySpace.set(rec.space, ranks);
  }
  const out = new Map<string, number>();
  for (const [space, ranks] of bySpace) {
    let o = -Infinity;
    const max = Math.max(...ranks.keys());
    for (let k = 0; k <= max; k++) {
      const need = ranks.get(k);
      if (need === undefined) throw new Error(`${space} rank ${k} missing`);
      o = k === 0 ? need : Math.max(o + 8, need);
      out.set(`${space}#${k}`, o);
    }
  }
  return out;
}

describe.each(['ie', 'idef1x'] as const)('꺾임 여유(T-076, %s)', (notation) => {
  const data = edgeData(notation);

  it('넓은 틈 관계(N 뺌): 첫 가로 선분 ≥ laneBase, 마지막 가로 선분 ≥ c, 끝 기호 끝 → 첫 꺾임 ≥ 12, 끝 실선 구간이 붙은 가로 선분 안', () => {
    for (const rel of edgeSchema.relationships) {
      if (NARROW_RELS.includes(rel.id)) continue;
      const segs = segmentsOf(data, rel.id);
      if (segs.length === 1) continue;
      const first = segLength(segs[0] as number[]);
      const last = segLength(segs.at(-1) as number[]);
      const parentEnd = endDistance(notation, 'parent', rel.parentCardinality);
      const childEnd = endDistance(notation, 'child', rel.childCardinality);
      expect(first, `${rel.id} first`).toBeGreaterThanOrEqual(LANE_BASE[notation]);
      expect(last, `${rel.id} last`).toBeGreaterThanOrEqual(childEnd + BEND);
      expect(first - parentEnd + 0.5, `${rel.id} parent bend`).toBeGreaterThanOrEqual(BEND);
      expect(last - childEnd + 0.5, `${rel.id} child bend`).toBeGreaterThanOrEqual(BEND);
      expect(first + 0.5, `${rel.id} parent solid`).toBeGreaterThanOrEqual(parentEnd + 4);
      expect(last + 0.5, `${rel.id} child solid`).toBeGreaterThanOrEqual(childEnd + 4);
    }
  });
});

describe.each(['ie', 'idef1x'] as const)('옆면 공간 통로 배정(T-077, %s)', (notation) => {
  const data = edgeData(notation);
  const base = LANE_BASE[notation];

  it('(4) 넓은 틈 모든 줄기: 기준 옆면에서 통로까지 거리 = 기록의 공간·순번과 배정식으로 따로 계산한 o(0.5 이내)', () => {
    const expected = expectedOffsets(data, notation, edgeSchema.relationships);
    let checked = 0;
    for (const rel of edgeSchema.relationships) {
      if (NARROW_RELS.includes(rel.id)) continue;
      const x = laneXOf(data, rel.id);
      const rec = data.laneRecord(rel.id);
      if (x === null || !rec) continue;
      const o = expected.get(`${rec.space}#${rec.rank}`) as number;
      expect(Math.abs(Math.abs(x - refXOf(data, rec.space)) - o), rel.id).toBeLessThanOrEqual(0.5);
      expect(rec.offset, rel.id).toBe(o);
      checked++;
    }
    expect(checked).toBeGreaterThanOrEqual(10);
  });

  it('(3) Q: 식별·비식별 줄기의 통로 거리 laneBase, laneBase + 8(Q 오른쪽 옆면 공간 순번 0·1)', () => {
    const q = rectOf(data, 'q_cat');
    expect((laneXOf(data, 'rel_q_ident') as number) - (q.x + q.w)).toBe(base);
    expect((laneXOf(data, 'rel_q_non') as number) - (q.x + q.w)).toBe(base + 8);
    expect(data.laneRecord('rel_q_ident')?.rank).toBe(0);
    expect(data.laneRecord('rel_q_non')?.rank).toBe(1);
  });

  it('S: 왼쪽 옆면 공간에 마주 보기 줄기(순번 0)와 S가 더 바깥 자식인 ㄷ자 줄기(순번 1)가 함께 들고 통로가 8 이상 떨어진다', () => {
    const s = rectOf(data, SHARED_SPACE.table);
    const facing = data.laneRecord(SHARED_SPACE.facing);
    const loop = data.laneRecord(SHARED_SPACE.loop);
    expect(facing?.space).toBe(`${SHARED_SPACE.table}|-1`);
    expect(loop?.space).toBe(`${SHARED_SPACE.table}|-1`);
    expect([facing?.rank, loop?.rank]).toEqual([0, 1]);
    expect(s.x - (laneXOf(data, SHARED_SPACE.facing) as number)).toBe(base);
    expect(s.x - (laneXOf(data, SHARED_SPACE.loop) as number)).toBe(base + 8);
  });

  it('같은 옆면 공간의 순번이 이웃한 두 넓은 틈 줄기의 세로 통로는 8 이상 떨어진다(통로 기준 무관)', () => {
    const bySpace = new Map<string, Map<number, number>>();
    for (const rel of edgeSchema.relationships) {
      if (NARROW_RELS.includes(rel.id)) continue;
      const rec = data.laneRecord(rel.id);
      const x = laneXOf(data, rel.id);
      if (!rec || x === null) continue;
      const m = bySpace.get(rec.space) ?? new Map<number, number>();
      m.set(rec.rank, x);
      bySpace.set(rec.space, m);
    }
    for (const m of bySpace.values()) {
      const ranks = [...m.keys()].sort((a, b) => a - b);
      for (let k = 1; k < ranks.length; k++) {
        if (ranks[k] !== (ranks[k - 1] as number) + 1) continue;
        expect(
          Math.abs(
            (m.get(ranks[k] as number) as number) - (m.get(ranks[k - 1] as number) as number),
          ),
        ).toBeGreaterThanOrEqual(8);
      }
    }
  });

  it('좁은 틈 쌍 N: 문턱(IE 76, IDEF1X 55) > 30이라 좁은 틈, 통로 + 10(식별, 순번 0)·+ 20. N을 뺀 마주 보기 쌍 문턱은 IE 74·IDEF1X 63 이하', () => {
    const n1 = rectOf(data, 'n1');
    expect((laneXOf(data, 'rel_n_ident') as number) - (n1.x + n1.w)).toBe(10);
    expect((laneXOf(data, 'rel_n_non') as number) - (n1.x + n1.w)).toBe(20);
    expect(data.laneRecord('rel_n_ident')?.rank).toBe(0);
    expect(data.laneRecord('rel_n_non')?.rank).toBe(1);
    const threshold = (ids: readonly string[]): number =>
      Math.max(
        ...ids.map((id) => {
          const rel = relOf(id);
          return (
            (data.laneRecord(id)?.offset as number) +
            endDistance(notation, 'child', rel.childCardinality) +
            BEND
          );
        }),
      );
    expect(threshold(NARROW_RELS)).toBe(notation === 'ie' ? 76 : 55);
    const limit = notation === 'ie' ? 74 : 63;
    const pairs = new Map<string, string[]>();
    for (const rel of edgeSchema.relationships) {
      if (NARROW_RELS.includes(rel.id) || rel.parentTableId === rel.childTableId) continue;
      const p = rectOf(data, rel.parentTableId);
      const c = rectOf(data, rel.childTableId);
      if (!(c.x >= p.x + p.w || c.x + c.w <= p.x)) continue;
      const key = [rel.parentTableId, rel.childTableId].sort().join('|');
      pairs.set(key, [...(pairs.get(key) ?? []), rel.id]);
      const gap = c.x >= p.x + p.w ? c.x - (p.x + p.w) : p.x - (c.x + c.w);
      expect(gap, rel.id).toBeGreaterThanOrEqual(80);
    }
    for (const ids of pairs.values()) expect(threshold(ids), ids.join()).toBeLessThanOrEqual(limit);
  });
});

describe('옆면 공간 배정: 1차 검토 주문 왼쪽 사례와 부분 갱신(T-077)', () => {
  it('1차 검토 사례(view-schema.ts, 이름 "둘 다"): 같은 옆면 공간의 이웃한 넓은 틈 통로가 모두 8 이상 떨어진다', () => {
    for (const names of ['logical', 'physical', 'both'] as const) {
      const schema = viewSchema();
      const data = createRenderData({
        ...schema,
        view: { ...(schema.view as object), names } as never,
      });
      const bySpace = new Map<string, Map<number, number>>();
      for (const rel of schema.relationships) {
        const rec = data.laneRecord(rel.id);
        const x = laneXOf(data, rel.id);
        if (!rec || x === null) continue;
        const m = bySpace.get(rec.space) ?? new Map<number, number>();
        m.set(rec.rank, x);
        bySpace.set(rec.space, m);
      }
      let pairs = 0;
      for (const m of bySpace.values()) {
        const ranks = [...m.keys()].sort((a, b) => a - b);
        for (let k = 1; k < ranks.length; k++) {
          const gap = Math.abs(
            (m.get(ranks[k] as number) as number) - (m.get(ranks[k - 1] as number) as number),
          );
          expect(gap, `${names} ${ranks[k]}`).toBeGreaterThanOrEqual(8);
          pairs++;
        }
      }
      expect(pairs, names).toBeGreaterThanOrEqual(1);
    }
  });

  it('드래그로 다시 쓴 관계는 모두 이웃 범위(끌린 테이블 또는 이웃 테이블에 한 끝이 붙은 관계) 안이다', () => {
    const d = edgeData();
    for (const id of ['s_tbl', 's_parent', 'product', 'q_cat', 'n1']) {
      d.drainRewritten();
      const i = d.tables.indexOf(id);
      const r = d.tables.rect(i);
      for (let f = 1; f <= 6; f++) {
        d.moveTable(i, r.x + f * 7, r.y + f * 3);
        const range = new Set(d.neighbourRange(id));
        for (const rel of d.drainRewritten()) expect(range.has(rel), `${id} ${rel}`).toBe(true);
      }
    }
  });

  it('이웃 범위 = 끌린 테이블과 이웃 테이블에 한 끝이 붙은 관계(S를 끌면 s_left·s_parent에 붙은 관계까지)', () => {
    const d = edgeData();
    expect(d.neighbourRange('s_tbl').sort()).toEqual(['rel_s_left', 'rel_s_loop']);
    expect(d.neighbourRange('member').sort()).toEqual(
      ['rel_composite', 'rel_identifying', 'rel_non_identifying', 'rel_self'].sort(),
    );
  });

  it('S 옆면 공간: s_parent를 끌어 ㄷ자 줄기가 S 공간을 떠나면 연결되지 않은 S의 마주 보기 통로도 다시 정해진다(이웃 범위 안)', () => {
    const d = edgeData();
    const sp = d.tables.indexOf('s_parent');
    const s = rectOf(d, 's_tbl');
    // s_parent를 S 오른쪽 멀리로: 마주 보기가 되어 s_parent 왼쪽 공간으로 옮긴다
    d.drainRewritten();
    d.moveTable(sp, s.x + s.w + 200, d.tables.rect(sp).y);
    expect(d.laneRecord('rel_s_loop')?.space).toBe('s_parent|-1');
    expect(d.laneRecord('rel_s_left')?.rank).toBe(0);
    expect(d.drainRewritten().every((id) => new Set(d.neighbourRange('s_parent')).has(id))).toBe(
      true,
    );
  });

  it('좁은 틈 판정이 바뀌어도 그 옆면 공간의 다른 통로는 움직이지 않는다(좁은 틈 줄기도 자리를 차지)', () => {
    const col = (id: string, pk = false) => ({
      id,
      physicalName: id,
      dataType: 'INT',
      nullable: !pk,
      primaryKey: pk,
    });
    const schema = {
      version: 1 as const,
      tables: [
        {
          id: 'A',
          physicalName: 'A',
          position: { x: 0, y: 0 },
          columns: [col('A.a', true), col('A.b', true)],
        },
        {
          id: 'B',
          physicalName: 'B',
          position: { x: 400, y: 0 },
          columns: [col('B.a', true), col('B.ref')],
        },
        {
          id: 'C',
          physicalName: 'C',
          position: { x: 600, y: 200 },
          columns: [col('C.a', true), col('C.ref')],
        },
      ],
      relationships: [
        {
          id: 'ab',
          parentTableId: 'A',
          parentColumnIds: ['A.a'],
          childTableId: 'B',
          childColumnIds: ['B.ref'],
          identifying: false,
          parentCardinality: 'one' as const,
          childCardinality: 'zeroOrMany' as const,
        },
        {
          id: 'ac',
          parentTableId: 'A',
          parentColumnIds: ['A.b'],
          childTableId: 'C',
          childColumnIds: ['C.ref'],
          identifying: false,
          parentCardinality: 'one' as const,
          childCardinality: 'zeroOrMany' as const,
        },
      ],
      groups: [],
      subjectAreas: [],
    };
    const d = createRenderData(columnRows(schema));
    const a = rectOf(d, 'A');
    const acBefore = laneXOf(d, 'ac');
    expect(d.laneRecord('ab')?.rank).toBe(0);
    expect(d.laneRecord('ac')?.rank).toBe(1);
    const b = d.tables.indexOf('B');
    d.moveTable(b, a.x + a.w + 30, 0); // 좁은 틈
    expect(laneXOf(d, 'ab') as number).toBeLessThan(a.x + a.w + 30);
    expect(laneXOf(d, 'ac')).toBe(acBefore);
    d.moveTable(b, 400, 0); // 넓은 틈으로 되돌림
    expect(laneXOf(d, 'ac')).toBe(acBefore);
  });

  it('이력 없음: 같은 모델이면 같은 경로(끌었다 되돌려도, 새로 만들어도)', () => {
    const fresh = edgeData();
    const d = edgeData();
    const i = d.tables.indexOf('s_parent');
    const r = d.tables.rect(i);
    d.moveTable(i, r.x + 400, r.y + 300);
    d.moveTable(i, r.x, r.y);
    for (const rel of edgeSchema.relationships) {
      expect(segmentsOf(d, rel.id), rel.id).toEqual(segmentsOf(fresh, rel.id));
      expect(d.laneRecord(rel.id), rel.id).toEqual(fresh.laneRecord(rel.id));
    }
  });
});

/** 갈림점 부품(끝 기호 선 원판, M9 T-093)을 사각형(x, y, w, h)과 색으로 */
function junctionDiscs(d: RenderData) {
  return d.markers.parts().flatMap((p) =>
    p.role === 'junction' && p.shape.type === 'disc'
      ? [
          {
            x: p.shape.cx - p.shape.r,
            y: p.shape.cy - p.shape.r,
            w: p.shape.r * 2,
            h: p.shape.r * 2,
            color: p.color,
          },
        ]
      : [],
  );
}
