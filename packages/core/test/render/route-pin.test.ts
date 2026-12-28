// SPEC-REL-001 M4 작업 1: 경로 고정값 합법 판정 순수 함수 (REQ-REL-020, design.md §10.3, U-B2, AC-REL-020 (가)~(다)·(사)).
// 옆면: 마주 보기면 고정값과 무관하게 자동(합법 쌍 = 자동 결과), 겹침(ㄷ자)이면 같은 쪽 쌍만 합법이고 한쪽만 주면 다른 쪽이 따른다.
// 통로 거리: 마주 보기면 0 < laneOffset < 틈, ㄷ자면 통로가 두 테이블 바깥. 얻은 경로가 양 끝 사각형 내부(경계 제외)를 지나거나
// 세로 선분이 없으면(ㅡ자) 적용하지 않는다(null). 무작위 1,000 시드에서 예외 0, 선분 3개 이하, 적용된 통로는 옆면에서 laneOffset 거리.
import { describe, expect, it } from 'vitest';
import { crossPin, pinnedLoopSide, pinnedRoute } from '../../src/render/edges/pin.js';
import type { Segment } from '../../src/render/render-data/edges.js';
import type { Rect } from '../../src/render/render-data/tables.js';
import type { RelationshipRoute } from '../../src/model/types.js';
import { createRng, type Rng } from '../support/random-schema.js';

const rect = (x: number, y: number, w = 100, h = 100): Rect => ({ x, y, w, h });

/** 선분이 사각형 내부(경계 제외)를 지나는가 */
function crossesInterior(s: Segment, r: Rect): boolean {
  const open = (lo: number, hi: number, a: number, b: number): boolean =>
    lo === hi ? a < lo && lo < b : lo < b && hi > a;
  return (
    open(Math.min(s[0], s[2]), Math.max(s[0], s[2]), r.x, r.x + r.w) &&
    open(Math.min(s[1], s[3]), Math.max(s[1], s[3]), r.y, r.y + r.h)
  );
}

describe('옆면 고정 (design.md §10.3 "옆면")', () => {
  it('(가) 가로 범위가 겹친 두 테이블에 left·left면 왼쪽 ㄷ자, 한쪽만 주면 다른 쪽이 따르고, 서로 다르거나 모르는 값이면 자동(null)', () => {
    const p = rect(0, 0, 200);
    const c = rect(50, 300, 200);
    expect(pinnedLoopSide(p, c, { parentSide: 'left', childSide: 'left' })).toBe(-1);
    expect(pinnedLoopSide(p, c, { childSide: 'right' })).toBe(1);
    expect(pinnedLoopSide(p, c, { parentSide: 'left', childSide: 'right' })).toBeNull();
    expect(pinnedLoopSide(p, c, { parentSide: 'top' })).toBeNull();
    expect(pinnedLoopSide(p, c, undefined)).toBeNull();
  });

  it('(나) 마주 보는 두 테이블에서는 옆면 고정값이 효과가 없다(합법 쌍은 자동 결과와 같음)', () => {
    const p = rect(0, 0);
    const c = rect(300, 200);
    expect(pinnedLoopSide(p, c, { parentSide: 'left', childSide: 'left' })).toBeNull();
    expect(pinnedLoopSide(p, c, { parentSide: 'right' })).toBeNull();
  });
});

describe('꺾임이 넷인 고정 경로 (2026-12-23 사용자 결정)', () => {
  const at = (p: Rect, c: Rect, route: RelationshipRoute) =>
    pinnedRoute({ p, c, parentY: p.y + 50, childY: c.y + 50, self: false, route });
  const p = rect(0, 0);
  const c = rect(600, 40);
  const route = {
    parentSide: 'right',
    childSide: 'left',
    laneOffset: 40,
    crossOffset: 200,
    childLaneOffset: 60,
  };

  it('옆면 둘과 거리 셋이 선분 5개를 정하고, 두 테이블을 함께 옮기면 모양이 그대로다', () => {
    const r = at(p, c, route);
    expect(r?.segments).toEqual([
      [100, 50, 140, 50],
      [140, 50, 140, 250],
      [140, 250, 540, 250],
      [540, 250, 540, 90],
      [540, 90, 600, 90],
    ]);
    expect([r?.parentSide, r?.childSide]).toEqual([1, -1]);
    const moved = at(rect(30, -70), rect(630, -30), route)?.segments;
    expect(moved?.map((s) => [s[0] - 30, s[1] + 70, s[2] - 30, s[3] + 70])).toEqual(r?.segments);
  });

  it('구간 하나를 옮긴 고정값은 그 구간만 바꾼다', () => {
    const drawn = at(p, c, route)?.segments ?? [];
    const spot = { x: 170, y: 300 };
    expect(crossPin(drawn, 1, spot)).toEqual({ ...route, laneOffset: 70 });
    expect(crossPin(drawn, 2, spot)).toEqual({ ...route, crossOffset: 250 });
    expect(crossPin(drawn, 3, { x: 500, y: 0 })).toEqual({ ...route, childLaneOffset: 100 });
  });

  it('값이 모자라거나 틀렸거나 양 끝 테이블을 지나면 자동이다. 옆면·통로 거리만 따로 쓰지도 않는다', () => {
    const short: RelationshipRoute = { ...route };
    delete short.childLaneOffset;
    const cases: RelationshipRoute[] = [
      short,
      { ...route, parentSide: 'top' },
      { ...route, childLaneOffset: 0 },
      { ...route, laneOffset: -3 },
      { ...route, crossOffset: Number.NaN },
      { ...route, laneOffset: 550 },
      { ...route, crossOffset: 0, childLaneOffset: 560 },
    ];
    for (const r of cases) expect(at(p, c, r), JSON.stringify(r)).toBeNull();
    const loop = { ...route, parentSide: 'left', childSide: 'left' };
    expect(pinnedLoopSide(p, rect(0, 300), loop)).toBeNull();
  });

  it('가운데 줄이 도킹 행과 같은 높이여도 그대로 그린다(테이블을 끄는 동안 튀지 않게)', () => {
    expect(at(p, c, { ...route, crossOffset: 0 })?.segments).toHaveLength(5);
    expect(at(p, c, { ...route, crossOffset: 40 })?.segments).toHaveLength(5);
  });
});

describe('통로 거리 고정 (design.md §10.3 "통로 거리" (1)~(3))', () => {
  const p = rect(0, 0);
  const c = rect(200, 150);
  const base = { p, c, parentY: 50, childY: 200, self: false };

  it('(다) 틈 100 마주 보기에서 laneOffset 40은 부모 옆면에서 40인 세로 선분, 140(틈 밖)·0·음수·NaN·문자열은 적용 안 함', () => {
    const r = pinnedRoute({ ...base, route: { laneOffset: 40 } });
    expect(r?.segments).toEqual([
      [100, 50, 140, 50],
      [140, 50, 140, 200],
      [140, 200, 200, 200],
    ]);
    expect(r?.parentSide).toBe(1);
    expect(r?.childSide).toBe(-1);
    for (const laneOffset of [140, 100, 0, -3, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(pinnedRoute({ ...base, route: { laneOffset } }), String(laneOffset)).toBeNull();
    }
    expect(pinnedRoute({ ...base, route: { laneOffset: 'wide' as unknown as number } })).toBeNull();
    expect(pinnedRoute({ ...base, route: undefined })).toBeNull();
    expect(pinnedRoute({ ...base, route: { parentSide: 'left' } })).toBeNull();
  });

  it('(3) 두 도킹 행 높이가 같은 마주 보기(ㅡ자)는 세로 선분이 없어 적용하지 않는다', () => {
    expect(pinnedRoute({ ...base, childY: 50, route: { laneOffset: 40 } })).toBeNull();
  });

  it('ㄷ자: 통로가 더 튀어나온 옆면 바깥이면 적용하고(옆면 고정 쪽), 안쪽이면 적용하지 않는다', () => {
    const lp = rect(0, 0, 200);
    const lc = rect(50, 300, 300);
    // 오른쪽 ㄷ자: 부모 오른쪽 200, 자식 오른쪽 350. laneOffset 200 → 통로 400(바깥), 100 → 300(안쪽)
    const out = pinnedRoute({
      p: lp,
      c: lc,
      parentY: 50,
      childY: 350,
      self: false,
      route: { parentSide: 'right', laneOffset: 200 },
    });
    expect(out?.segments).toEqual([
      [200, 50, 400, 50],
      [400, 50, 400, 350],
      [400, 350, 350, 350],
    ]);
    expect(
      pinnedRoute({
        p: lp,
        c: lc,
        parentY: 50,
        childY: 350,
        self: false,
        route: { parentSide: 'right', laneOffset: 100 },
      }),
    ).toBeNull();
    // 왼쪽 ㄷ자: 부모 왼쪽 0, 자식 왼쪽 50 → 통로 0 − 30 = −30(바깥)
    const left = pinnedRoute({
      p: lp,
      c: lc,
      parentY: 50,
      childY: 350,
      self: false,
      route: { parentSide: 'left', childSide: 'left', laneOffset: 30 },
    });
    expect(left?.segments[1]).toEqual([-30, 50, -30, 350]);
    expect(left?.parentSide).toBe(-1);
    expect(left?.childSide).toBe(-1);
  });

  it('(2) 두 사각형이 겹친 ㄷ자에서 첫 가로선이 자식 사각형 내부를 지나면 적용하지 않는다', () => {
    // 부모 (0,0,200,200), 자식 (100,100,300,300): 오른쪽 ㄷ자 첫 가로선 y=150은 자식 내부(x 200~400)를 지난다
    expect(
      pinnedRoute({
        p: rect(0, 0, 200, 200),
        c: rect(100, 100, 300, 300),
        parentY: 150,
        childY: 300,
        self: false,
        route: { parentSide: 'right', laneOffset: 300 },
      }),
    ).toBeNull();
  });

  it('자기 참조: 오른쪽(기본) 또는 고정 옆면 바깥으로 laneOffset만큼 돈다', () => {
    const t = rect(0, 0, 200, 200);
    const right = pinnedRoute({
      p: t,
      c: t,
      parentY: 50,
      childY: 150,
      self: true,
      route: { laneOffset: 40 },
    });
    expect(right?.segments[1]).toEqual([240, 50, 240, 150]);
    const left = pinnedRoute({
      p: t,
      c: t,
      parentY: 50,
      childY: 150,
      self: true,
      route: { parentSide: 'left', laneOffset: 40 },
    });
    expect(left?.segments[1]).toEqual([-40, 50, -40, 150]);
  });
});

/** AC-REL-020 (사) 생성기의 route 하나 */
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

describe('AC-REL-020 (사) 무작위 1,000 시드 (순수 함수)', () => {
  it('예외 0, 선분 3개 이하, 적용된 통로는 적용된 옆면에서 laneOffset 거리의 세로 선분이고 양 끝 사각형 내부를 지나지 않는다', () => {
    let applied = 0;
    let checked = 0;
    for (let seed = 1; seed <= 1000; seed++) {
      const rng = createRng(seed);
      const tables: Rect[] = [];
      const n = rng.int(2, 12);
      for (let i = 0; i < n; i++) {
        const w = rng.int(80, 400);
        const h = rng.int(40, 300);
        tables.push(rect(rng.next() * (2000 - w), rng.next() * (2000 - h), w, h));
      }
      const rels = rng.int(1, 20);
      for (let k = 0; k < rels; k++) {
        const pi = rng.int(0, n - 1);
        const ci = rng.bool(0.15) ? pi : rng.int(0, n - 1);
        const p = tables[pi] as Rect;
        const c = tables[ci] as Rect;
        const parentY = p.y + rng.next() * p.h;
        const childY = c.y + rng.next() * c.h;
        const route = randomRoute(rng);
        const out = pinnedRoute({ p, c, parentY, childY, self: pi === ci, route });
        checked++;
        if (out === null) continue;
        applied++;
        const tag = `seed ${seed} rel ${k}`;
        expect(out.segments.length, tag).toBeLessThanOrEqual(3);
        const lo = route?.laneOffset as number;
        const edge = out.parentSide === 1 ? p.x + p.w : p.x;
        const vertical = out.segments.filter((s) => s[0] === s[2] && s[1] !== s[3]);
        expect(vertical.length, tag).toBe(1);
        expect((vertical[0] as Segment)[0], tag).toBeCloseTo(edge + out.parentSide * lo, 9);
        for (const s of out.segments) {
          expect(crossesInterior(s, p), `${tag} parent`).toBe(false);
          expect(crossesInterior(s, c), `${tag} child`).toBe(false);
        }
      }
    }
    console.log(`[AC-REL-020 (사) 순수 함수] 관계 ${checked}개, 통로 적용 ${applied}개`);
    expect(applied).toBeGreaterThan(100);
  });
});
