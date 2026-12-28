// SPEC-REL-001 M4 작업 2: 렌더링 데이터에 경로 고정값 적용(REQ-REL-020, design.md §10.3, AC-REL-020 (가)~(바)·(사), 위험 B-10).
// 적용되지 않은 고정값은 자동 줄기에 합류하고, 통로 거리가 적용된 관계는 자기 줄기(줄기 열쇠 pin:<관계 ID>)를 가지며 옆면 공간 배정에서 빠진다.
import { describe, expect, it } from 'vitest';
import type { RelationshipRoute, Schema } from '../../src/model/types.js';
import { isHidden } from '../../src/render/render-data/field.js';
import { createRenderData, type RenderData } from '../../src/render/render-data/index.js';
import type { Rect } from '../../src/render/render-data/tables.js';
import { createRng, type Rng } from '../support/random-schema.js';
import {
  facingScene,
  m4Rel,
  m4Schema,
  m4Table,
  overlapScene,
  trunkScene,
} from '../support/rel-m4.js';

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
const rectOf = (data: RenderData, id: string): Rect => data.tables.rect(data.tables.indexOf(id));
/** 선분이 사각형 내부를 지나는가. 렌더링 데이터 좌표는 Float32라 경계 위 점이 반올림으로 0.001 안쪽에 올 수 있어 그만큼 줄여 본다 */
const crossesInterior = (s: number[], r: Rect): boolean => {
  const e = 1e-3;
  const open = (lo: number, hi: number, a: number, b: number): boolean =>
    lo === hi ? a + e < lo && lo < b - e : lo < b - e && hi > a + e;
  const [x0, y0, x1, y1] = s as [number, number, number, number];
  return (
    open(Math.min(x0, x1), Math.max(x0, x1), r.x, r.x + r.w) &&
    open(Math.min(y0, y1), Math.max(y0, y1), r.y, r.y + r.h)
  );
};
/** 같은 장면에서 관계 하나의 route를 지운 스키마 */
const withoutRoute = (schema: Schema, id: string): Schema => ({
  ...schema,
  relationships: schema.relationships.map((r) => {
    if (r.id !== id) return r;
    const rest = { ...r };
    delete rest.route;
    return rest;
  }),
});
const picture = (data: RenderData, ids: string[]) =>
  ids.map((id) => ({ id, segments: segmentsOf(data, id), trunk: data.trunkOf(id) }));

describe('AC-REL-020 경로 고정값 (렌더링 데이터)', () => {
  it('(가) 가로 범위가 겹친 두 테이블에 left·left면 왼쪽 ㄷ자로 그린다(자동은 오른쪽)', () => {
    const auto = createRenderData(overlapScene());
    expect(segmentsOf(auto, 'r')[0]?.[0]).toBe(rectOf(auto, 'P').x + rectOf(auto, 'P').w);
    const data = createRenderData(overlapScene({ parentSide: 'left', childSide: 'left' }));
    const segs = segmentsOf(data, 'r');
    const p = rectOf(data, 'P');
    const c = rectOf(data, 'C');
    expect(segs).toHaveLength(3);
    expect(segs[0]?.[0]).toBe(p.x);
    expect(segs[2]?.[2]).toBe(c.x);
    expect(segs[1]?.[0]).toBeLessThan(Math.min(p.x, c.x));
    expect(data.edgeEnds(data.edges.slotOf('r'))?.parent.side).toBe(-1);
    expect(data.trunkOf('r')).not.toContain('pin:');
  });

  it('(나) 마주 보는 두 테이블에 같은 값이면 자동 경로와 같은 선분이다', () => {
    const a = createRenderData(facingScene(400));
    const b = createRenderData(facingScene(400, { parentSide: 'left', childSide: 'left' }));
    expect(picture(b, ['r'])).toEqual(picture(a, ['r']));
  });

  it('(다) 틈 100에서 laneOffset 40은 부모 옆면에서 40인 세로 선분(자기 줄기), 140은 경로를 지운 장면과 선분·줄기 열쇠가 같다', () => {
    const probe = createRenderData(facingScene(400));
    const pRight = rectOf(probe, 'P').x + rectOf(probe, 'P').w;
    const cx = pRight + 100;
    const inGap = createRenderData(facingScene(cx, { laneOffset: 40 }));
    const segs = segmentsOf(inGap, 'r');
    expect(segs[1]?.[0]).toBe(pRight + 40);
    expect(segs[1]?.[2]).toBe(pRight + 40);
    expect(inGap.trunkOf('r')).toContain('pin:r');
    expect(inGap.laneRecord('r')).toBeUndefined();
    const out = createRenderData(facingScene(cx, { laneOffset: 140 }));
    const cleared = createRenderData(facingScene(cx));
    expect(picture(out, ['r'])).toEqual(picture(cleared, ['r']));
    expect(out.laneRecord('r')).toEqual(cleared.laneRecord('r'));
  });

  it('(라) (가) 장면에서 테이블을 끌어 마주 보게 되면 경로를 지운 같은 장면과 같고 route 값은 모델에 남는다', () => {
    const route: RelationshipRoute = { parentSide: 'left', childSide: 'left' };
    const data = createRenderData(overlapScene(route));
    const plain = createRenderData(overlapScene());
    for (const d of [data, plain]) d.moveTable(d.tables.indexOf('C'), 600, 300);
    expect(picture(data, ['r'])).toEqual(picture(plain, ['r']));
    expect(data.relationshipAt(data.edges.slotOf('r'))?.route).toEqual(route);
    // 다시 겹치게 옮기면 고정 옆면이 다시 적용된다(acceptance.md §2 경계 사례)
    data.moveTable(data.tables.indexOf('C'), 30, 300);
    expect(segmentsOf(data, 'r')[0]?.[0]).toBe(rectOf(data, 'P').x);
  });

  it('(마) 줄기 R1~R3 가운데 R2에 틈 안 laneOffset: R2는 다른 줄기 열쇠, R1·R3 갈림점에 없음, 옆면 공간 배정에 없음', () => {
    const data = createRenderData(trunkScene({ laneOffset: 120 }));
    const t1 = data.trunkOf('R1');
    expect(t1).toBeDefined();
    expect(data.trunkOf('R3')).toBe(t1);
    expect(data.trunkOf('R2')).toContain('pin:R2');
    expect(data.trunkOf('R2')).not.toBe(t1);
    const junctions = ['R1', 'R3'].flatMap((id) => [...data.junctionsOf(data.edges.slotOf(id))]);
    expect(junctions.length).toBeGreaterThan(0);
    for (const j of junctions) expect(j.relationships).not.toContain('R2');
    expect(data.junctionsOf(data.edges.slotOf('R2'))).toEqual([]);
    expect(data.laneRecord('R2')).toBeUndefined();
    expect(data.laneRecord('R1')).toBeDefined();
    const pRight = rectOf(data, 'P').x + rectOf(data, 'P').w;
    expect(segmentsOf(data, 'R2')[1]?.[0]).toBe(pRight + 120);
  });

  it('(바) R2의 laneOffset을 틈 밖으로 바꾸면 R1~R3의 선분·줄기 열쇠가 R2의 route를 지운 장면과 같다(자동 줄기에 합류)', () => {
    const out = trunkScene({ laneOffset: 5000 });
    const data = createRenderData(out);
    const plain = createRenderData(withoutRoute(out, 'R2'));
    expect(picture(data, ['R1', 'R2', 'R3'])).toEqual(picture(plain, ['R1', 'R2', 'R3']));
  });

  it('B-10 부분 갱신: R2의 route를 바꾸면 다시 쓴 관계가 이웃 범위 안이고 범위 밖 관계는 그대로다', () => {
    const schema = trunkScene();
    const far = m4Schema(
      [...schema.tables, m4Table('X', 2000, 0), m4Table('Y', 2400, 300)],
      [...schema.relationships, m4Rel('XY', 'X', 'Y')],
    );
    const data = createRenderData(far);
    data.drainRewritten();
    const r2 = far.relationships.find((r) => r.id === 'R2');
    data.syncRelationship({ ...(r2 as NonNullable<typeof r2>), route: { laneOffset: 120 } });
    const rewritten = data.drainRewritten();
    expect(rewritten).toContain('R2');
    const range = new Set(data.neighbourRange('P'));
    for (const id of rewritten) expect(range.has(id), id).toBe(true);
    expect(rewritten).not.toContain('XY');
  });
});

/** AC-REL-020 (사) 생성기: route 하나 */
function randomRoute(rng: Rng): RelationshipRoute | undefined {
  if (rng.bool(0.25)) return undefined;
  const sides = ['none', 'left', 'right', 'top'] as const;
  const route: RelationshipRoute = {};
  const ps = rng.pick(sides);
  const cs = rng.pick(sides);
  if (ps !== 'none') route.parentSide = ps;
  if (cs !== 'none') route.childSide = cs;
  const kind = rng.int(0, 2);
  if (kind === 1) route.laneOffset = -50 + rng.next() * 2050;
  if (kind === 2) route.laneOffset = Number.NaN;
  return route;
}

/**
 * AC-REL-020 (사) 장면: 테이블 2~12개를 월드 [0, 2000]² 안에 무작위로 둔다(겹쳐도 됨). 렌더링 데이터의 테이블 크기는 내용 맞춤이라
 * 가로는 이름 길이(1~40자), 세로는 컬럼 수(1~12개)로 흔든다. 관계 1~20개(자기 참조 포함), 관계마다 무작위 route
 */
function randomScene(seed: number): Schema {
  const rng = createRng(seed);
  const n = rng.int(2, 12);
  const tables = Array.from({ length: n }, (_, i) => {
    const id = `t${i}`;
    const columns = Array.from({ length: rng.int(1, 12) }, (_, k) => ({
      id: `${id}.c${k}`,
      physicalName: `c${k}`,
      dataType: 'INT',
      nullable: k > 0,
      primaryKey: k === 0,
    }));
    return {
      id,
      physicalName: id + 'x'.repeat(rng.int(0, 40)),
      position: { x: rng.next() * 1800, y: rng.next() * 1800 },
      columns,
    };
  });
  const relationships = Array.from({ length: rng.int(1, 20) }, (_, k) => {
    const p = rng.pick(tables);
    const c = rng.bool(0.15) ? p : rng.pick(tables);
    const route = randomRoute(rng);
    return {
      id: `r${k}`,
      parentTableId: p.id,
      parentColumnIds: [`${p.id}.c0`],
      childTableId: c.id,
      childColumnIds: [rng.pick(c.columns).id],
      ownedChildColumnIds: [],
      identifying: rng.bool(0.3),
      parentCardinality: 'one' as const,
      childCardinality: 'zeroOrMany' as const,
      ...(route ? { route } : {}),
    };
  });
  return { version: 1, tables, relationships, groups: [], subjectAreas: [] };
}

describe('AC-REL-020 (사) 무작위 1,000 시드 (렌더링 데이터)', () => {
  it('예외 0, 관계당 선분 3개 이하, pin: 줄기의 관계는 세로 선분 x가 적용 옆면에서 laneOffset이고 양 끝 사각형 내부를 지나지 않는다', () => {
    let pinned = 0;
    let total = 0;
    for (let seed = 1; seed <= 1000; seed++) {
      const schema = randomScene(seed);
      const data = createRenderData(schema);
      for (const rel of schema.relationships) {
        total++;
        const tag = `seed ${seed} ${rel.id}`;
        const segs = segmentsOf(data, rel.id);
        expect(segs.length, tag).toBeLessThanOrEqual(3);
        const trunk = data.trunkOf(rel.id) ?? '';
        if (!trunk.includes('pin:')) continue;
        pinned++;
        expect(trunk, tag).toContain(`pin:${rel.id}`);
        const p = rectOf(data, rel.parentTableId);
        const c = rectOf(data, rel.childTableId);
        const side = data.edgeEnds(data.edges.slotOf(rel.id))?.parent.side as 1 | -1;
        const edge = side === 1 ? p.x + p.w : p.x;
        const vertical = segs.filter((s) => s[0] === s[2] && s[1] !== s[3]);
        expect(vertical, tag).toHaveLength(1);
        expect(vertical[0]?.[0], tag).toBeCloseTo(
          edge + side * (rel.route?.laneOffset as number),
          3, // 렌더링 데이터 좌표는 Float32
        );
        for (const s of segs) {
          expect(crossesInterior(s, p), `${tag} parent`).toBe(false);
          expect(crossesInterior(s, c), `${tag} child`).toBe(false);
        }
      }
    }
    console.log(`[AC-REL-020 (사) 렌더링 데이터] 관계 ${total}개, pin 줄기 ${pinned}개`);
    expect(pinned).toBeGreaterThan(100);
  });
});
