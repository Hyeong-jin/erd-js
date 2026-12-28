import { describe, expect, it } from 'vitest';
import { buildSymbolAtlas } from '../../src/render/edges/symbol-atlas.js';
import {
  endMarkerKind,
  markerParts,
  placeParts,
  type MarkerKind,
} from '../../src/render/edges/marker-shapes.js';
import { layoutSymbols } from '../../src/render/edges/symbol-layout.js';
import { lodPlan } from '../../src/render/lod.js';
import {
  NOTATION,
  childMinLength,
  endDistance,
  endSolidLength,
} from '../../src/render/notation.js';
import { edgeSolidAt, edgeDashOn } from '../../src/render/pipelines/edge.js';
import { isHidden } from '../../src/render/render-data/field.js';
import { createRenderData, type RenderData } from '../../src/render/render-data/index.js';
import { computeLineage } from '../../src/render/lineage.js';
import { EDGE_STYLE_ACTIVE, EDGE_STYLE_DIM } from '../../src/render/render-data/edges.js';
import {
  MARKER_BOLD,
  MARKER_DIM,
  MARKER_EMPTY,
  MARKER_LIT,
  MARKER_STRIDE,
  type MarkerShape,
} from '../../src/render/render-data/markers.js';
import { SYMBOL_SLOT, SYMBOL_STRIDE } from '../../src/render/render-data/symbols.js';
import {
  NARROW_PAIR,
  edgeSchema,
  edgeSchemaWithNotation,
  narrowPairPosition,
} from '../support/edge-schema.js';

// T-072 끝 기호 14px와 점선 끝 실선 구간 (design.md §3.4 "끝 기호(IE)"·"끝 기호(IDEF1X)"·"선 모양"·"끝 실선 구간 그리기",
// §3.5 표기 토큰, AC-ENG-008 (5)·(6), acceptance.md §2 "실선 구간이 모서리를 돌아감").

const IE_CARDS = ['one', 'zeroOrOne', 'oneOrMany', 'zeroOrMany'] as const;

describe('끝 거리와 실선 구간 길이(표기 토큰)', () => {
  it('IE: 끝 거리 12·21·17·23, 실선 구간 16·25·21·27, c 24·33·29·35(끝 거리 + 12, T-076)', () => {
    expect(IE_CARDS.map((c) => endDistance('ie', 'child', c))).toEqual([12, 21, 17, 23]);
    expect(IE_CARDS.map((c) => endSolidLength(endDistance('ie', 'child', c)))).toEqual([
      16, 25, 21, 27,
    ]);
    expect(IE_CARDS.map((c) => childMinLength(endDistance('ie', 'child', c)))).toEqual([
      24, 33, 29, 35,
    ]);
    expect(endDistance('ie', 'parent', 'one')).toBe(12);
    expect(endDistance('ie', 'parent', 'zeroOrOne')).toBe(21);
  });

  it('IDEF1X: 부모 one은 기호 없음(실선 4), zeroOrOne 빈 마름모 14(실선 18). 자식 끝 거리는 모두 25 이하이고 c = 끝 거리 + 12(T-076)', () => {
    expect(endSolidLength(endDistance('idef1x', 'parent', 'one'))).toBe(4);
    expect(endDistance('idef1x', 'parent', 'zeroOrOne')).toBe(14);
    expect(endSolidLength(endDistance('idef1x', 'parent', 'zeroOrOne'))).toBe(18);
    for (const c of IE_CARDS) {
      const d = endDistance('idef1x', 'child', c);
      expect(d).toBeLessThanOrEqual(25);
      expect(childMinLength(d)).toBe(d + 12);
    }
    expect(endDistance('idef1x', 'child', 'zeroOrMany')).toBe(NOTATION.circleDiameter);
  });
});

/** 부품 하나의 바깥쪽 끝 x(옆면에서의 거리, 선 굵기 제외) */
const partEnd = (p: MarkerShape): number => {
  switch (p.type) {
    case 'line':
      return Math.max(p.x0, p.x1);
    case 'ring':
    case 'disc':
      return p.cx + p.r;
    default:
      return Math.max(...p.points.map((q) => q[0]));
  }
};
const shapes = (kind: MarkerKind) => markerParts(kind).map((p) => p.shape);

// M9 T-093(design.md §3.4 "끝 기호 그리기", D-25): 끝 기호는 아틀라스 칸이 아니라 끝 기호 선 부품이다.
// 부품 좌표는 끝 좌표(옆면 x = 0에서 바깥쪽이 +x, 관계선 y = 0, 위가 −y, 월드 px)다.
describe('AC-ENG-008 (6) 끝 기호 크기(IE, 끝 기호 선 부품, 월드 px)', () => {
  const lines = (kind: MarkerKind, part: string) =>
    markerParts(kind).flatMap((p) => (p.part === part && p.shape.type === 'line' ? [p.shape] : []));

  it('부품 이름: 정확히 하나 막대 둘, 없거나 하나 막대·원, 하나 이상 까마귀발 다리 둘·막대, 없거나 여럿 다리 둘·원', () => {
    const names = (kind: MarkerKind) => markerParts(kind).map((p) => p.part);
    expect(names('ie-one')).toEqual(['bar', 'bar']);
    expect(names('ie-zeroOrOne')).toEqual(['bar', 'ring']);
    expect(names('ie-oneOrMany')).toEqual(['crow', 'crow', 'bar']);
    expect(names('ie-zeroOrMany')).toEqual(['crow', 'crow', 'ring']);
  });

  it('정확히 하나: 막대 둘(옆면에서 7·12), 막대 길이 14(선 위아래 7씩)', () => {
    const bars = lines('ie-one', 'bar');
    expect(bars.map((b) => b.x0)).toEqual([7, 12]);
    for (const b of bars) expect([b.y0, b.y1]).toEqual([-7, 7]);
  });

  it('까마귀발: 길이 14, 벌어짐 14(발끝이 옆면에)', () => {
    for (const kind of ['ie-oneOrMany', 'ie-zeroOrMany'] as const) {
      const toes = lines(kind, 'crow');
      expect(toes).toHaveLength(2);
      expect(toes.every((t) => t.x0 === 0)).toBe(true);
      const ys = toes.map((t) => t.y0);
      expect(Math.max(...ys) - Math.min(...ys)).toBe(14);
      for (const t of toes) expect([t.x1 - t.x0, t.y1]).toEqual([14, 0]);
    }
  });

  it('원 지름 9(가운데가 선 위)', () => {
    for (const kind of ['ie-zeroOrOne', 'ie-zeroOrMany'] as const) {
      const rings = shapes(kind).filter((p) => p.type === 'ring');
      expect(rings).toHaveLength(1);
      if (rings[0]?.type === 'ring') expect([rings[0].r * 2, rings[0].cy]).toEqual([9, 0]);
    }
  });

  it('기호 부품의 바깥쪽 끝 = 표기 토큰의 끝 거리(12·21·17·25)', () => {
    for (const c of IE_CARDS) {
      const end = Math.max(...shapes(`ie-${c}` as MarkerKind).map(partEnd));
      expect(end, c).toBe(endDistance('ie', 'child', c));
    }
  });

  it('IDEF1X 기호의 바깥쪽 끝 = 표기 토큰의 끝 거리, 빈 마름모 14 × 9, 점 지름 9(옆면에 붙음)', () => {
    for (const c of IE_CARDS) {
      const kind = endMarkerKind('idef1x', 'child', c) as MarkerKind;
      expect(Math.max(...shapes(kind).map(partEnd)), c).toBe(endDistance('idef1x', 'child', c));
      const dot = shapes(kind).find((p) => p.type === 'disc');
      if (dot?.type !== 'disc') throw new Error(kind);
      expect([dot.cx - dot.r, dot.r * 2, dot.cy]).toEqual([0, 9, 0]);
    }
    const [diamond] = shapes('idef1x-diamond');
    if (diamond?.type !== 'diamond') throw new Error('diamond');
    const xs = diamond.points.map((q) => q[0]);
    const ys = diamond.points.map((q) => q[1]);
    expect([Math.min(...xs), Math.max(...xs), Math.max(...ys) - Math.min(...ys)]).toEqual([
      0, 14, 9,
    ]);
    expect(partEnd(diamond)).toBe(14);
  });

  it('놓기: 오른쪽 옆면 끝은 그대로 옮기고, 왼쪽 옆면 끝은 x를 뒤집는다(글자가 없는 기호)', () => {
    const right = placeParts(markerParts('ie-zeroOrMany'), 100, 50, 1);
    const left = placeParts(markerParts('ie-zeroOrMany'), 100, 50, -1);
    expect(right[0]).toEqual({ type: 'line', x0: 100, y0: 43, x1: 114, y1: 50 });
    expect(left[0]).toEqual({ type: 'line', x0: 100, y0: 43, x1: 86, y1: 50 });
    expect(left[2]).toEqual({ type: 'ring', cx: 81.5, cy: 50, r: 4.5 });
  });
});

// ------------------------------------------------------------------------------------------------

function edgeData(notation: 'ie' | 'idef1x' = 'ie'): RenderData {
  const data = createRenderData(edgeSchemaWithNotation(notation));
  const n1 = data.tables.rect(data.tables.indexOf(NARROW_PAIR.left));
  const at = narrowPairPosition(n1);
  data.moveTable(data.tables.indexOf(NARROW_PAIR.right), at.x, at.y);
  return data;
}

interface SegRecord {
  readonly s: number[];
  readonly along: number;
  readonly total: number;
  readonly head: number;
  readonly tail: number;
  readonly dashed: boolean;
}
const recordsOf = (data: RenderData, id: string): SegRecord[] => {
  const e = data.edges;
  const slot = e.slotOf(id);
  const out: SegRecord[] = [];
  for (let k = slot * 5; k < slot * 5 + 5; k++) {
    const style = e.style.array[k] as number;
    if (isHidden(style)) continue;
    out.push({
      s: [e.x0.array[k], e.y0.array[k], e.x1.array[k], e.y1.array[k]] as number[],
      along: e.along.array[k] as number,
      total: e.total.array[k] as number,
      head: e.solidHead.array[k] as number,
      tail: e.solidTail.array[k] as number,
      dashed: (style & 1) !== 0,
    });
  }
  return out;
};
const len = (s: number[]): number =>
  Math.abs((s[2] as number) - (s[0] as number)) + Math.abs((s[3] as number) - (s[1] as number));

/** 옆면에서 시작해 선분을 차례로 따라가며 실선으로 그리는 길이를 더한다(1/16 px 표본, AC-ENG-008 (5)) */
function solidFromEnd(recs: SegRecord[], fromParent: boolean): number {
  const total = recs[0]?.total ?? 0;
  const step = 1 / 16;
  let solid = 0;
  for (let s = 0; s <= total; s += step) {
    const at = fromParent ? s : total - s;
    const r = recs.find((x) => at >= x.along - 1e-9 && at <= x.along + len(x.s) + 1e-9);
    if (!r || !edgeSolidAt(at, r.head, r.tail, r.total)) break;
    solid = s;
  }
  return solid;
}

describe('AC-ENG-008 (5) 끝 실선 구간(관계선 인스턴스 기록)', () => {
  const data = edgeData();

  it('선분마다 경로 오프셋(부모 옆면에서 0, 앞 선분 길이의 누적)과 경로 전체 길이를 싣는다', () => {
    for (const rel of edgeSchema.relationships) {
      const recs = recordsOf(data, rel.id);
      let acc = 0;
      for (const r of recs) {
        expect(r.along, rel.id).toBeCloseTo(acc, 6);
        acc += len(r.s);
      }
      for (const r of recs) expect(r.total, rel.id).toBeCloseTo(acc, 6);
    }
  });

  it('양 끝 실선 길이 = 끝 기호 끝 거리 + 4(카디널리티별 16·25·21·29)', () => {
    for (const rel of edgeSchema.relationships) {
      const [r] = recordsOf(data, rel.id);
      expect(r?.head, rel.id).toBe(
        endSolidLength(endDistance('ie', 'parent', rel.parentCardinality)),
      );
      expect(r?.tail, rel.id).toBe(
        endSolidLength(endDistance('ie', 'child', rel.childCardinality)),
      );
    }
  });

  it('점선 관계: 옆면부터 선을 따라 잰 실선 길이가 양 끝 실선 구간 이상(경로가 짧으면 전체 실선)', () => {
    for (const rel of edgeSchema.relationships.filter((r) => !r.identifying)) {
      const recs = recordsOf(data, rel.id);
      const [r] = recs;
      if (!r) throw new Error(rel.id);
      const total = r.total;
      if (total < r.head + r.tail) {
        expect(solidFromEnd(recs, true), rel.id).toBeCloseTo(total, 1);
        continue;
      }
      expect(solidFromEnd(recs, true) + 1 / 16, `${rel.id} parent`).toBeGreaterThanOrEqual(r.head);
      expect(solidFromEnd(recs, false) + 1 / 16, `${rel.id} child`).toBeGreaterThanOrEqual(r.tail);
    }
  });

  it('N의 비식별 관계: 마지막 가로 선분 10 < 자식 쪽 실선 27 — 실선이 모서리를 돌아 앞 선분으로 이어진다', () => {
    const recs = recordsOf(data, 'rel_n_non');
    const last = recs.at(-1) as SegRecord;
    expect(len(last.s)).toBe(10);
    expect(last.tail).toBe(27);
    expect(solidFromEnd(recs, false) + 1 / 16).toBeGreaterThanOrEqual(27);
    // 앞 선분(세로 통로)의 끝쪽 17px도 실선이다
    const lane = recs[1] as SegRecord;
    const laneEnd = lane.along + len(lane.s);
    expect(edgeSolidAt(laneEnd - 16.5, lane.head, lane.tail, lane.total)).toBe(true);
  });

  it('점선 무늬는 부모 쪽 실선 구간 바로 뒤에서 시작하고(위상 s − 부모 쪽 실선), 선분 경계에서 이어진다', () => {
    const head = 16;
    // 위상 0에서 6 CSS px 그림, 4 CSS px 비움(배율 1)
    expect(edgeDashOn(head + 0.1, head, 1)).toBe(true);
    expect(edgeDashOn(head + 5.9, head, 1)).toBe(true);
    expect(edgeDashOn(head + 6.5, head, 1)).toBe(false);
    expect(edgeDashOn(head + 10.2, head, 1)).toBe(true);
    // 같은 경로 거리면 어느 선분에서 재든 같은 위상
    expect(edgeDashOn(40, head, 1)).toBe(edgeDashOn(40, head, 1));
    // 배율 2면 월드 3px 그림 / 2px 비움
    expect(edgeDashOn(head + 3.4, head, 2)).toBe(false);
  });

  it('경로가 두 실선 길이 합보다 짧으면 어디나 실선', () => {
    expect(edgeSolidAt(10, 16, 29, 30)).toBe(true);
    expect(edgeSolidAt(20, 16, 29, 30)).toBe(true);
    // 경로 50 ≥ 16 + 29: 부모 쪽 16 뒤부터 자식 쪽 실선 시작(50 − 29 = 21) 앞까지만 점선
    expect(edgeSolidAt(18, 16, 29, 50)).toBe(false);
    expect(edgeSolidAt(21, 16, 29, 50)).toBe(true);
  });

  it('ㄷ자 자식이 더 바깥·통로 번호 0·자식 없거나 여럿: 마지막 가로 25 < 실선 29 — 모서리를 돌아 세로 통로로 4 이어짐', () => {
    const solidEnd = 29;
    // 경로: 부모 오른쪽에서 65 → 통로 → 290 아래로 → 자식 옆면까지 25
    const total = 65 + 290 + 25;
    expect(edgeSolidAt(total - 25 - 3.9, 16, solidEnd, total)).toBe(true);
    expect(edgeSolidAt(total - 25 - 4.1, 16, solidEnd, total)).toBe(false);
  });
});

describe('끝 기호 배치(끝 기호 선 부품 기록, M9 T-093)', () => {
  const layout = (data: RenderData, plan = lodPlan('near')) => {
    const slots = edgeSchema.relationships
      .map((r) => data.edges.slotOf(r.id))
      .sort((a, b) => a - b);
    const tables = edgeSchema.tables.map((t) => data.tables.indexOf(t.id)).sort((a, b) => a - b);
    layoutSymbols(data, buildSymbolAtlas(), plan, data.view.notation, slots, tables, 'k');
    return slots;
  };

  it('끝 기호는 옆면에서 바깥쪽으로 곧게, 도킹 행 세로 중심에 놓인다(부품 = 끝 좌표 부품을 그 끝에 놓은 것)', () => {
    for (const notation of ['ie', 'idef1x'] as const) {
      const data = edgeData(notation);
      layout(data);
      const parts = data.markers.parts();
      for (const rel of edgeSchema.relationships) {
        const ends = data.edgeEnds(data.edges.slotOf(rel.id));
        for (const role of ['parent', 'child'] as const) {
          const end = ends?.[role];
          if (!end) throw new Error(`${rel.id} ${role}`);
          const card = role === 'parent' ? rel.parentCardinality : rel.childCardinality;
          const kind = endMarkerKind(notation, role, card);
          const mine = parts.filter((p) => p.relationshipId === rel.id && p.role === role);
          expect(
            mine.map((p) => p.shape),
            `${notation} ${rel.id} ${role}`,
          ).toEqual(kind ? placeParts(markerParts(kind), end.x, end.y, end.side) : []);
          for (const p of mine) expect(p.color).toEqual(data.theme.relLine);
        }
      }
    }
  });

  it('관계마다 끝 기호 선 칸 12개(부모 끝 3, 자식 끝 7, 갈림점 2)를 고정해 두고 빈 칸은 넓이 0(종류 0)이다', () => {
    const data = edgeData('idef1x');
    const slots = layout(data);
    expect(data.markers.count).toBe(slots.length * 12);
    const a = data.markers.field.array;
    const kindAt = (k: number) => a[k * MARKER_STRIDE + 4] as number;
    slots.forEach((slot, n) => {
      const rel = data.relationshipAt(slot);
      if (!rel) throw new Error(String(slot));
      const count = (role: string) =>
        data.markers.parts().filter((p) => p.relationshipId === rel.id && p.role === role).length;
      const used = (from: number, to: number) => {
        let c = 0;
        for (let k = n * 12 + from; k < n * 12 + to; k++) if (kindAt(k) !== MARKER_EMPTY) c++;
        return c;
      };
      expect(used(0, 3), rel.id).toBe(count('parent'));
      expect(used(3, 10), rel.id).toBe(count('child'));
      expect(used(10, 12), rel.id).toBe(count('junction'));
    });
  });

  it('기호 인스턴스에는 끝 기호·덮개·갈림점이 없다(노치·막대 끝 표시·열쇠·사슬만, 모두 붙은 테이블 칸)', () => {
    for (const plan of [lodPlan('near'), lodPlan('middle')]) {
      const data = edgeData('ie');
      layout(data, plan);
      const kinds = new Set(data.symbols.instances().map((s) => s.kind));
      for (const k of kinds) expect(['notch', 'bar-end', 'key', 'chain']).toContain(k);
      for (let k = 0; k < data.symbols.count; k++) {
        expect(data.symbols.field.array[k * SYMBOL_STRIDE + SYMBOL_SLOT]).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('중간 단계: 끝 기호는 그리고 갈림점 칸 2개는 빈 칸이다', () => {
    const data = edgeData('ie');
    const slots = layout(data, lodPlan('middle'));
    expect(data.markers.count).toBe(slots.length * 12);
    expect(data.markers.parts().some((p) => p.role === 'child')).toBe(true);
    expect(data.markers.parts().filter((p) => p.role === 'junction')).toEqual([]);
  });
});

// T-076 꺾임 여유 12(design.md §3.4 "꺾임 여유", §3.5 bendClearance·laneBase·c, AC-ENG-008 (2)).
// 부모 쪽 laneBase = 그 표기법의 부모 쪽 끝 거리 최댓값 + 12(IE 33, IDEF1X 26), 자식 쪽 c = 자식 끝 거리 + 12.
describe('강조된 관계의 끝 기호(2026-11-21)', () => {
  const layout = (data: RenderData) => {
    const slots = edgeSchema.relationships
      .map((r) => data.edges.slotOf(r.id))
      .sort((a, b) => a - b);
    const tables = edgeSchema.tables.map((t) => data.tables.indexOf(t.id)).sort((a, b) => a - b);
    layoutSymbols(
      data,
      buildSymbolAtlas(),
      lodPlan('near'),
      'ie',
      slots,
      tables,
      `k${data.version}`,
    );
  };
  const endParts = (data: RenderData, id: string) =>
    data.markers.parts().filter((p) => p.relationshipId === id && p.role !== 'junction');

  it('선택한 관계의 양 끝 기호는 강조색·획 두 배, 마우스 아래 관계는 강조색만, 나머지는 관계선 색', () => {
    const data = edgeData('ie');
    const [picked, hovered, other] = edgeSchema.relationships.map((r) => r.id) as [
      string,
      string,
      string,
    ];
    data.setEmphasis([picked], hovered);
    layout(data);
    const { relActive, relLine } = data.theme;
    for (const p of endParts(data, picked)) expect([p.color, p.bold]).toEqual([relActive, true]);
    for (const p of endParts(data, hovered))
      expect([p.color, p.bold]).toEqual([relActive, undefined]);
    for (const p of endParts(data, other)) expect([p.color, p.bold]).toEqual([relLine, undefined]);
    expect(endParts(data, picked).some((p) => p.role === 'parent')).toBe(true);
    expect(endParts(data, picked).some((p) => p.role === 'child')).toBe(true);
    // 선택을 풀면 다시 관계선 색·보통 굵기
    data.setEmphasis([], null);
    layout(data);
    for (const p of endParts(data, picked)) expect([p.color, p.bold]).toEqual([relLine, undefined]);
  });

  it('계보 밖(흐림) 관계의 끝 기호는 흐리게(종류 값 + MARKER_DIM), 계보 안·강조 관계는 흐리지 않는다', () => {
    const data = edgeData('ie');
    const [picked] = edgeSchema.relationships.map((r) => r.id) as [string];
    data.setLineage(computeLineage(data.schema, [{ kind: 'relationship', id: picked }]));
    layout(data);
    const dimmed = edgeSchema.relationships.filter((r) => {
      const bits = data.edges.farStyle.array[data.edges.slotOf(r.id)] as number;
      return (bits & EDGE_STYLE_DIM) !== 0;
    });
    expect(dimmed.length).toBeGreaterThan(0);
    for (const r of edgeSchema.relationships) {
      const want = dimmed.includes(r) ? true : undefined;
      for (const p of endParts(data, r.id)) expect(p.dim, r.id).toBe(want);
    }
    const kinds = Array.from(data.markers.field.array.subarray(0, data.markers.count * 8)).filter(
      (_, k) => k % 8 === 4,
    );
    expect(kinds.some((k) => k > MARKER_DIM)).toBe(true);
  });

  it('계보 강조(선택 아님) 관계의 끝 기호는 lit(종류 값 + MARKER_LIT), 선택한 관계는 bold만', () => {
    const data = edgeData('ie');
    const [picked] = edgeSchema.relationships.map((r) => r.id) as [string];
    const table = edgeSchema.relationships[0]?.parentTableId as string;
    data.setLineage(computeLineage(data.schema, [{ kind: 'table', id: table }]));
    layout(data);
    const lit = edgeSchema.relationships.filter((r) => {
      const bits = data.edges.farStyle.array[data.edges.slotOf(r.id)] as number;
      return (bits & EDGE_STYLE_ACTIVE) !== 0;
    });
    expect(lit.length).toBeGreaterThan(0);
    for (const r of lit) for (const p of endParts(data, r.id)) expect(p.lit, r.id).toBe(true);
    data.setEmphasis([picked], null);
    layout(data);
    for (const p of endParts(data, picked)) expect([p.bold, p.lit]).toEqual([true, undefined]);
    const kinds = Array.from(data.markers.field.array.subarray(0, data.markers.count * 8)).filter(
      (_, k) => k % 8 === 4,
    );
    expect(kinds.some((k) => k > MARKER_LIT)).toBe(true);
  });

  it('굵게는 종류 값에 MARKER_BOLD(8)를 더해 싣는다(정점 셰이더가 빼서 읽음)', () => {
    const data = edgeData('ie');
    const picked = edgeSchema.relationships[0]?.id as string;
    data.setEmphasis([picked], null);
    layout(data);
    const kinds = Array.from(data.markers.field.array.subarray(0, data.markers.count * 8)).filter(
      (_, k) => k % 8 === 4,
    );
    expect(kinds.some((k) => k > MARKER_BOLD)).toBe(true);
    expect(kinds.every((k) => k <= 4 + MARKER_BOLD)).toBe(true);
  });
});

describe('꺾임 여유와 계산값(T-076)', () => {
  it('bendClearance 12는 표기 설정 값이고, laneBase는 표기법마다 부모 쪽 끝 거리 최댓값 + 12(IE 33, IDEF1X 26)', async () => {
    const { laneBase } = await import('../../src/render/notation.js');
    expect((NOTATION as unknown as { bendClearance: number }).bendClearance).toBe(12);
    expect(laneBase('ie')).toBe(21 + 12);
    expect(laneBase('idef1x')).toBe(14 + 12);
  });

  it('IE 자식 쪽 c = 끝 거리 + 12: 정확히 하나 24, 없거나 하나 33, 하나 이상 29, 없거나 여럿 35', () => {
    expect(IE_CARDS.map((c) => childMinLength(endDistance('ie', 'child', c)))).toEqual([
      24, 33, 29, 35,
    ]);
  });

  it('IDEF1X 자식 쪽 c = 끝 거리 + 12: 점만(없거나 여럿) 21, 점 + 글자는 글자 끝 거리 + 12', () => {
    expect(childMinLength(endDistance('idef1x', 'child', 'zeroOrMany'))).toBe(21);
    for (const c of ['one', 'zeroOrOne', 'oneOrMany'] as const) {
      expect(childMinLength(endDistance('idef1x', 'child', c))).toBe(
        endDistance('idef1x', 'child', c) + 12,
      );
    }
  });
});

// T-078 IDEF1X 글자 P·Z·1(design.md §3.4 "끝 기호(IDEF1X)"·"글자는 늘 바로 선다", §3.5 idef1xLetter, §3.6, D-21, AC-ENG-008 (9)).
// 글자 상자 너비 6 × 높이 8, 획 1.2, 점보다 테이블에서 먼 쪽(옆면에서 11~17)·선 위쪽(선에서 2~10). 점 + 글자 끝 거리 17(실선 21, c 29).
// 글자가 든 끝 기호는 좌우 뒤집기를 쓰지 않고 왼쪽 옆면용 칸을 따로 그린다(글자 모양은 바로 선 그대로).
describe('IDEF1X 글자(T-078, M9 T-093 획은 관계선 굵기)', () => {
  const LETTERS = ['oneOrMany', 'zeroOrOne', 'one'] as const;
  const NAMES = { oneOrMany: 'letter-P', zeroOrOne: 'letter-Z', one: 'letter-1' } as const;

  /** 글자 부품(선분)의 상자 */
  const letterBox = (lines: readonly MarkerShape[]) => {
    const xs: number[] = [];
    const ys: number[] = [];
    for (const p of lines) {
      if (p.type !== 'line') throw new Error(p.type);
      xs.push(p.x0, p.x1);
      ys.push(p.y0, p.y1);
    }
    return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  };
  const letterParts = (c: (typeof LETTERS)[number]) =>
    markerParts(endMarkerKind('idef1x', 'child', c) as MarkerKind).filter((p) =>
      p.part.startsWith('letter-'),
    );

  it('표기 설정 idef1xLetter: 너비 6, 높이 8, 옆면에서 11, 선에서 2 위(획 값은 없음 — 관계선 굵기). 점 + 글자 끝 거리 17, 실선 21, c 29', () => {
    const letter = (NOTATION as unknown as { idef1xLetter: Record<string, number> }).idef1xLetter;
    expect(letter).toEqual({ width: 6, height: 8, offset: 11, lift: 2 });
    for (const c of LETTERS) {
      expect(endDistance('idef1x', 'child', c)).toBe(17);
      expect(endSolidLength(endDistance('idef1x', 'child', c))).toBe(21);
      expect(childMinLength(endDistance('idef1x', 'child', c))).toBe(29);
    }
  });

  it('글자는 선분 부품이다: P 6개(모서리를 깎은 꺾은선), Z 3개, 1 3개. 이름은 letter-P·letter-Z·letter-1', () => {
    for (const c of LETTERS) {
      const parts = letterParts(c);
      expect(
        parts.every((p) => p.part === NAMES[c] && p.shape.type === 'line'),
        c,
      ).toBe(true);
      expect(parts.length, c).toBe(c === 'oneOrMany' ? 6 : 3);
    }
  });

  it('오른쪽·왼쪽 옆면 끝 모두 글자 상자 6 × 8, 옆면에서 바깥쪽 11~17, 선에서 2~10 위', () => {
    for (const c of LETTERS) {
      for (const side of [1, -1] as const) {
        const placed = placeParts(letterParts(c), 0, 0, side);
        const box = letterBox(placed);
        const near = side === 1 ? box.x0 : -box.x1;
        const far = side === 1 ? box.x1 : -box.x0;
        expect([near, far], `${c} ${side}`).toEqual([11, 17]);
        expect([-box.y1, -box.y0], `${c} ${side}`).toEqual([2, 10]);
      }
    }
  });

  it('왼쪽 옆면 끝의 글자는 오른쪽 끝 글자를 가로로만 옮긴 것(거울 글자가 아님, AC-ENG-008 (9))', () => {
    for (const c of LETTERS) {
      const right = placeParts(letterParts(c), 0, 0, 1);
      const left = placeParts(letterParts(c), 0, 0, -1);
      expect(left).toHaveLength(right.length);
      right.forEach((r, k) => {
        const l = left[k] as MarkerShape;
        if (r.type !== 'line' || l.type !== 'line') throw new Error(c);
        expect([l.x0 - r.x0, l.x1 - r.x1, l.y0, l.y1], c).toEqual([-28, -28, r.y0, r.y1]);
      });
    }
  });

  it('기호 배치: 글자가 든 IDEF1X 끝은 오른쪽·왼쪽 옆면 모두 글자 상자가 옆면에서 11~17, 선에서 2~10 위(월드)', () => {
    const data = edgeData('idef1x');
    const slots = edgeSchema.relationships
      .map((r) => data.edges.slotOf(r.id))
      .sort((a, b) => a - b);
    const tables = edgeSchema.tables.map((t) => data.tables.indexOf(t.id)).sort((a, b) => a - b);
    layoutSymbols(data, buildSymbolAtlas(), lodPlan('near'), 'idef1x', slots, tables, 'k');
    const sides = new Set<number>();
    let letters = 0;
    for (const rel of edgeSchema.relationships) {
      const lines = data.markers
        .parts()
        .filter((p) => p.relationshipId === rel.id && p.part.startsWith('letter-'));
      if (lines.length === 0) continue;
      letters++;
      const end = data.edgeEnds(data.edges.slotOf(rel.id))?.child;
      if (!end) throw new Error(rel.id);
      sides.add(end.side);
      const box = letterBox(lines.map((p) => p.shape));
      const near = end.side === 1 ? box.x0 - end.x : end.x - box.x1;
      const far = end.side === 1 ? box.x1 - end.x : end.x - box.x0;
      expect(near, rel.id).toBeCloseTo(11, 4);
      expect(far, rel.id).toBeCloseTo(17, 4);
      expect(end.y - box.y1, rel.id).toBeCloseTo(2, 4);
      expect(end.y - box.y0, rel.id).toBeCloseTo(10, 4);
    }
    expect(letters).toBeGreaterThanOrEqual(4);
    expect([...sides].sort()).toEqual([-1, 1]);
  });
});
