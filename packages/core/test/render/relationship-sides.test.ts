// 관계선을 네 변에 나눠 붙이기(2026-12-28 사용자 결정, 보기 설정 relationshipSides, edges/sides.ts)
import { describe, expect, it } from 'vitest';
import { parseErd, serializeErd } from '../../src/formats/erd/index.js';
import type { Relationship, Schema, Table } from '../../src/model/types.js';
import { placeParts, markerParts } from '../../src/render/edges/marker-shapes.js';
import { crossesLine, crossesRect, edgesOf, overlaps } from '../../src/render/edges/detour.js';
import {
  findFreeDetour,
  findSideDetour,
  placeEnds,
  routeSides,
  type SideEndInput,
} from '../../src/render/edges/sides.js';
import { childMinLength, endDistance, laneBase } from '../../src/render/notation.js';
import { isHidden } from '../../src/render/render-data/field.js';
import { createRenderData, type RenderData } from '../../src/render/render-data/index.js';
import { createRng } from '../support/random-schema.js';
import { viewCommand, viewOf } from '../../src/render/view-settings.js';

const box = (x: number, y: number, w = 200, h = 160) => ({ x, y, w, h });
const HUB = box(0, 0);
const end = (key: string, other: SideEndInput['other'], self = false): SideEndInput => ({
  key,
  other,
  self,
});

describe('placeEnds', () => {
  it('uses the side toward the other table, on all four sides', () => {
    const ends = placeEnds(HUB, [
      end('right', box(500, 0)),
      end('left', box(-500, 0)),
      end('below', box(0, 500)),
      end('above', box(0, -500)),
      end('overlap', box(50, 50)),
    ]);
    expect([...ends].map(([key, e]) => [key, e.side]).sort()).toEqual([
      ['above', -2],
      ['below', 2],
      ['left', -1],
      ['overlap', 1],
      ['right', 1],
    ]);
    expect(ends.get('right')).toMatchObject({ x: 200 });
    expect(ends.get('below')).toMatchObject({ x: 100, y: 160 });
  });

  it('keeps ends of one side apart, in the order of the other tables, inside the corners', () => {
    const others = [300, -100, 100, 0, 200].map((y, k) => end(`k${k}`, box(900, y)));
    const ends = placeEnds(HUB, others);
    const ys = ['k1', 'k3', 'k2', 'k4', 'k0'].map((k) => ends.get(k)?.y as number);
    ys.slice(1).forEach((y, k) => expect(y - (ys[k] as number)).toBeGreaterThanOrEqual(20));
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(14);
    expect(Math.max(...ys)).toBeLessThanOrEqual(146);
  });

  it('moves the outermost lines to the next side when a side is full, and squeezes the rest', () => {
    // 높이 160인 변에는 7개가 들어간다
    const up = Array.from({ length: 9 }, (_, k) => end(`a${k}`, box(5000, -400 - k * 200)));
    const ends = [...placeEnds(HUB, up).values()];
    expect(ends.filter((e) => e.side === 1)).toHaveLength(7);
    expect(ends.filter((e) => e.side === -2)).toHaveLength(2);
    // 같은 높이의 상대만 있으면 넘길 곳이 없다: 간격을 좁혀 모두 다른 자리에 둔다
    const level = Array.from({ length: 12 }, (_, k) => end(`b${k}`, box(900 + k, 0)));
    const packed = [...placeEnds(HUB, level).values()];
    expect(packed.every((e) => e.side === 1 && e.y >= 14 && e.y <= 146)).toBe(true);
    expect(new Set(packed.map((e) => e.y)).size).toBe(12);
  });

  it('wraps a self reference around the least busy corner', () => {
    const self = [end('r p', HUB, true), end('r c', HUB, true)];
    const sides = (ends: SideEndInput[]) => {
      const placed = placeEnds(HUB, ends);
      return ['r p', 'r c'].map((k) => placed.get(k));
    };
    expect(sides(self)).toMatchObject([
      { side: 1, x: 200, y: 14 },
      { side: -2, x: 186, y: 0 },
    ]);
    // 오른쪽과 위에 선이 있으면 왼쪽 아래
    const busy = [end('a', box(900, 0)), end('b', box(0, -900))];
    expect(sides([...busy, ...self])).toMatchObject([
      { side: -1, x: 0, y: 146 },
      { side: 2, x: 14, y: 160 },
    ]);
    // 둘째 자기 참조는 다른 모서리로 간다
    const two = placeEnds(HUB, [...self, end('s p', HUB, true), end('s c', HUB, true)]);
    expect([two.get('s p')?.side, two.get('s c')?.side]).toEqual([-1, 2]);
  });
});

describe('routeSides', () => {
  it('joins any two sides with at most five straight pieces that avoid both tables', () => {
    const sides = [1, -1, 2, -2] as const;
    const at = (r: typeof HUB, side: (typeof sides)[number]) => ({
      x: side === 1 ? r.x + r.w : side === -1 ? r.x : r.x + r.w / 2,
      y: side === 2 ? r.y + r.h : side === -2 ? r.y : r.y + r.h / 2,
      side,
      rank: 0,
      count: 2,
    });
    for (const c of [box(600, 300), box(600, -400), box(-600, 30), box(20, 500), box(-40, -600)]) {
      for (const s of sides) {
        for (const t of sides) {
          const [a, b] = [at(HUB, s), at(c, t)];
          const path = routeSides(HUB, c, a, b, 33, 35);
          expect(path.length).toBeLessThanOrEqual(5);
          expect(path[0]?.slice(0, 2)).toEqual([a.x, a.y]);
          expect(path.at(-1)?.slice(2)).toEqual([b.x, b.y]);
          path.forEach((q, k) => {
            expect(q[0] === q[2] || q[1] === q[3]).toBe(true);
            if (k > 0) expect(q.slice(0, 2)).toEqual(path[k - 1]?.slice(2));
            expect(crossesRect(q, HUB) || crossesRect(q, c)).toBe(false);
          });
        }
      }
    }
  });

  it('still draws a line when touching tables put both ends on one point', () => {
    const touching = [box(200, 0), box(-200, 0), box(0, 160), box(0, -160), box(200, 160)];
    for (const c of touching) {
      const a = placeEnds(HUB, [end('r', c)]).get('r');
      const b = placeEnds(c, [end('r', HUB)]).get('r');
      if (!a || !b) throw new Error('no end');
      const path = routeSides(HUB, c, a, b, 33, 35);
      expect(path.length).toBeGreaterThan(0);
      expect(path.length).toBeLessThanOrEqual(5);
    }
  });

  it('slides a lone end so that the line is straight', () => {
    const c = box(600, 40);
    const lone = placeEnds(c, [end('r', HUB)]).get('r');
    const crowded = placeEnds(HUB, [end('r', c), end('s', box(600, 60))]).get('r');
    if (!lone || !crowded) throw new Error('no end');
    expect(crowded.y).not.toBe(lone.y);
    expect(routeSides(HUB, c, crowded, lone, 33, 35)).toEqual([[200, crowded.y, 600, crowded.y]]);
  });
});

const table = (id: string, x: number, y: number): Table => ({
  id,
  logicalName: id,
  physicalName: id,
  columns: ['id', 'a', 'b'].map((c) => ({
    id: `${id}.${c}`,
    logicalName: c,
    physicalName: c,
    dataType: 'INT',
    nullable: false,
    primaryKey: c === 'id',
  })) as Table['columns'],
  position: { x, y },
});
const rel = (id: string, p: string, c: string, part: Partial<Relationship> = {}): Relationship => ({
  id,
  parentTableId: p,
  childTableId: c,
  parentColumnIds: [`${p}.id`],
  childColumnIds: [`${c}.a`],
  parentCardinality: 'one',
  childCardinality: 'zeroOrMany',
  identifying: false,
  ...part,
});
const base = parseErd('erd 1\n');
const schemaOf = (relationshipSides: boolean): Schema => {
  const empty = (base as { schema: Schema }).schema;
  return {
    ...empty,
    tables: [
      table('hub', 0, 0),
      table('r1', 700, -60),
      table('r2', 700, 260),
      table('down', 40, 600),
      table('left', -700, 20),
    ],
    relationships: [
      rel('a', 'hub', 'r1'),
      rel('b', 'hub', 'r2', { parentCardinality: 'zeroOrOne' }),
      rel('c', 'hub', 'down', { identifying: true }),
      rel('d', 'left', 'hub', { route: { laneOffset: 80 } }),
      rel('e', 'hub', 'hub'),
      rel('f', 'r1', 'r2'),
    ],
    view: { names: 'both', notation: 'ie', relationshipSides },
  };
};
/** 관계마다 그린 선분과 두 끝 */
const drawn = (data: RenderData, ids = ['a', 'b', 'c', 'd', 'e', 'f']) =>
  Object.fromEntries(
    ids.map((id) => {
      const slot = data.edges.slotOf(id);
      const { x0, y0, x1, y1, style } = data.edges;
      const segments = [0, 1, 2, 3, 4]
        .map((k) => slot * 5 + k)
        .filter((k) => slot >= 0 && !isHidden(style.array[k] as number))
        .map((k) => [x0, y0, x1, y1].map((f) => f.array[k]));
      return [id, { segments, ends: data.edgeEnds(slot) }];
    }),
  );

describe('relationshipSides in the render data', () => {
  it('gives every line of one key its own place, without junctions', () => {
    const places = (on: boolean): Set<string> => {
      const all = drawn(createRenderData(schemaOf(on)));
      return new Set(
        ['a', 'b'].map((id) => `${all[id]?.ends?.parent.x},${all[id]?.ends?.parent.y}`),
      );
    };
    expect(places(false).size).toBe(1);
    expect(places(true).size).toBe(2);
    const data = createRenderData(schemaOf(true));
    expect(drawn(data)['c']?.ends).toMatchObject({ parent: { side: 2 }, child: { side: -2 } });
    expect(data.junctionsOf(data.edges.slotOf('a'))).toEqual([]);
  });

  it('draws the same after a move, a removal and an addition as from scratch', () => {
    const schema = schemaOf(true);
    const data = createRenderData(schema);
    data.moveTable(data.tables.indexOf('r2'), 60, -500);
    const moved = {
      ...schema,
      tables: schema.tables.map((t) => (t.id === 'r2' ? table('r2', 60, -500) : t)),
    };
    expect(drawn(data)).toEqual(drawn(createRenderData(moved)));
    data.removeRelationship('a');
    const without = { ...moved, relationships: moved.relationships.filter((r) => r.id !== 'a') };
    expect(drawn(data)['b']).toEqual(drawn(createRenderData(without))['b']);
    data.syncRelationship(rel('a', 'hub', 'r1'));
    expect(drawn(data)).toEqual(drawn(createRenderData(moved)));
  });

  it('keeps drawing while tables move onto and against each other', () => {
    const rng = createRng(20261231);
    for (let n = 0; n < 200; n++) {
      const schema = schemaOf(true);
      const data = createRenderData(schema);
      const { w, h } = data.tables.rect(0);
      for (let k = 0; k < 12; k++) {
        // 테이블 크기의 배수 자리라 서로 맞닿거나 겹치는 일이 잦다
        const i = rng.int(0, schema.tables.length - 1);
        data.moveTable(i, rng.int(-1, 1) * w, rng.int(-1, 1) * h);
        if (k % 4 === 3) data.settleRoutes();
        for (const [id, line] of Object.entries(drawn(data)))
          expect(line.segments.length, `${n} ${id}`).toBeGreaterThan(0);
      }
    }
  });

  it('comes back to exactly the drawing of the column rows', () => {
    const rows = schemaOf(false);
    const data = createRenderData(rows);
    const before = drawn(data);
    for (const on of [true, false]) {
      data.setSchema(schemaOf(on));
      expect(data.refreshView()).toBe(true);
      expect(drawn(data)).toEqual(drawn(createRenderData(schemaOf(on))));
    }
    expect(drawn(data)).toEqual(before);
  });
});

describe('lines around other tables', () => {
  const stubs = { parentStub: 33, childStub: 35, parentY: 0, childY: 0, laneX: undefined };
  const clear = (segments: readonly (readonly number[])[], others: (typeof HUB)[]): boolean =>
    !segments.some((s) => others.some((r) => crossesRect(s as never, r)));

  it('keeps both ends and goes around, in every direction', () => {
    // [상대, 가로막은 테이블, 부모 변, 자식 변, 부모 끝, 자식 끝]
    const cases = [
      [box(900, 0), box(450, 0), 1, -1, [200, 80], [900, 80]],
      [box(0, 900), box(0, 450), 2, -2, [100, 160], [100, 900]],
      [box(0, -900), box(0, -450), -2, 2, [100, 0], [100, -740]],
      [box(900, 900), box(850, 20), 1, -2, [200, 80], [1000, 900]],
      [box(900, 900), box(20, 850), 2, -1, [100, 160], [900, 980]],
    ] as const;
    for (const [c, wall, parentSide, childSide, a, b] of cases) {
      const input = { ...stubs, p: HUB, c, others: [wall] };
      const segments = [[...a, ...b] as unknown as readonly [number, number, number, number]];
      const found = findSideDetour(input, { segments, parentSide, childSide });
      if (!found) throw new Error(`no way for ${String(parentSide)}`);
      expect(found).toMatchObject({ parentSide, childSide });
      expect(found.segments.length).toBeLessThanOrEqual(5);
      expect(found.segments[0]?.slice(0, 2)).toEqual(a);
      expect(found.segments.at(-1)?.slice(2)).toEqual(b);
      expect(clear(found.segments, [HUB, c, wall])).toBe(true);
    }
  });

  it('moves an end to a free place of another side when its own side is blocked', () => {
    const c = box(900, 0);
    // 오른쪽 변 바로 앞을 막는다
    const wall = box(215, -20, 60, 200);
    const input = { ...stubs, p: HUB, c, others: [wall] };
    const route = {
      segments: [[200, 80, 900, 80]] as [readonly [number, number, number, number]],
      parentSide: 1 as const,
      childSide: -1 as const,
    };
    expect(findSideDetour(input, route)).toBeNull();
    const found = findFreeDetour(input, route, [[[-2, 100, 0]], []]);
    expect(found?.parentSide).not.toBe(1);
    expect(clear(found?.segments ?? [], [HUB, c, wall])).toBe(true);
    // 이미 다른 선이 붙은 자리는 비켜 간다
    if (found?.parentSide === -2) expect(found.segments[0]?.[0]).not.toBe(100);
    // 사방이 막히면 없다
    const all = [wall, box(-75, -20, 60, 200), box(-20, 175, 240, 60), box(-20, -75, 240, 60)];
    expect(findFreeDetour({ ...input, others: all }, route, [[], []])).toBeNull();
  });

  it('are drawn after settling, the same way whatever was moved before', () => {
    const schema = schemaOf(true);
    const walled = (x: number): Schema => ({
      ...schema,
      tables: [...schema.tables, table('wall', x, -30)],
    });
    const under = (data: RenderData, x: number): boolean =>
      Object.values(drawn(data)).some(
        ({ segments }) =>
          !clear(segments as number[][], [{ ...data.tables.rect(data.tables.indexOf('wall')), x }]),
      );
    const data = createRenderData(walled(380));
    expect(under(data, 380)).toBe(true);
    data.settleRoutes();
    expect(under(data, 380)).toBe(false);
    const i = data.tables.indexOf('wall');
    const first = drawn(data);
    data.moveTable(i, 2000, 2000);
    data.settleRoutes();
    data.moveTable(i, 380, -30);
    data.settleRoutes();
    expect(drawn(data)).toEqual(first);
    // 끄면 컬럼 행에 붙은 우회로 돌아간다
    const rows = { ...walled(380), view: { names: 'both', notation: 'ie' } } as Schema;
    data.setSchema(rows);
    data.refreshView();
    data.settleRoutes();
    const fresh = createRenderData(rows);
    fresh.settleRoutes();
    expect(drawn(data)).toEqual(drawn(fresh));
  });
});

describe('fewer crossings', () => {
  /** 서로 엇갈리는 횟수 */
  const crossings = (data: RenderData, ids: string[]): number => {
    const all = drawn(data, ids);
    let n = 0;
    ids.forEach((a, i) => {
      for (const b of ids.slice(i + 1))
        for (const s of all[a]?.segments ?? [])
          for (const t of all[b]?.segments ?? []) if (crossesLine(s as never, t as never)) n++;
    });
    return n;
  };
  // 사용자가 보낸 모양(2026-12-28 화면 27): 아래 자리에서 나간 선이 가운데 테이블 위로 돌아가며 이웃 선을 가로지른다
  const scene = (): Schema => ({
    ...schemaOf(true),
    tables: [
      table('hub', 0, 0),
      table('near', 420, -20),
      table('far', 1000, 0),
      // near와의 틈이 좁아 아래로는 돌아갈 수 없다
      table('low', 420, 100),
    ],
    relationships: [rel('n', 'hub', 'near'), rel('f', 'hub', 'far'), rel('l', 'hub', 'low')],
  });
  const ids = ['n', 'f', 'l'];

  it('lets lines of one side change places when that removes a crossing', () => {
    const data = createRenderData(scene());
    data.settleRoutes(Infinity, false);
    expect(crossings(data, ids)).toBeGreaterThan(0);
    // 미뤄 둔 정리는 다음에 부르면 한다. 나눠 해도 답이 같다
    while (data.settleRoutes(20) || data.routesPending);
    expect(crossings(data, ids)).toBe(0);
    const once = createRenderData(scene());
    once.settleRoutes();
    expect(drawn(data, ids)).toEqual(drawn(once, ids));
    expect(once.settleRoutes()).toBe(false);
  });

  it('keeps the loop of a self reference around one corner, clear of its own symbols', () => {
    for (const quick of [true, false]) {
      const base = scene();
      const data = createRenderData({
        ...base,
        relationships: [...base.relationships, rel('s', 'hub', 'hub'), rel('t', 'near', 'near')],
      });
      data.settleRoutes(Infinity, !quick);
      for (const id of ['s', 't']) {
        const line = drawn(data, [id])[id];
        const { parent, child } = line?.ends ?? {};
        expect([Math.abs(parent?.side ?? 0), Math.abs(child?.side ?? 0)]).toEqual([1, 2]);
        expect(line?.segments).toHaveLength(4);
        const first = line?.segments[0] as number[];
        expect(Math.abs((first[2] as number) - (first[0] as number))).toBeGreaterThanOrEqual(23);
      }
    }
  });

  it('turns a line beyond its neighbour when that removes the crossing', () => {
    // 나가는 선과 들어오는 선이 한 변을 나눠 쓴다. 정해진 세 칸의 통로만 보면 교차가 하나 남는 배치다
    const data = createRenderData({
      ...scene(),
      tables: [
        table('A', 0, 40),
        table('B', 520, 720),
        table('C', 820, 890),
        table('D', 1040, 510),
        table('E', 600, 0),
        table('F', 0, 190),
      ],
      relationships: [
        rel('r', 'A', 'B'),
        rel('s', 'A', 'C'),
        rel('t', 'D', 'A'),
        rel('u', 'A', 'E'),
        rel('v', 'F', 'A'),
      ],
    });
    data.settleRoutes();
    expect(crossings(data, ['r', 's', 't', 'u', 'v'])).toBe(0);
  });

  it.each([
    [40, 660, 0, 180, 300, 500, 440, 0],
    [0, 20, 260, 200, 220, 20, 700, 520],
  ])('keeps a line off the border of a group it passes (%#)', (ax, ay, bx, by, cx, cy, dx, dy) => {
    const inGroup = (id: string, x: number, y: number): Table => ({
      ...table(id, x, y),
      groupId: 'g',
    });
    const data = createRenderData({
      ...scene(),
      tables: [table('A', ax, ay), inGroup('B', bx, by), inGroup('C', cx, cy), table('D', dx, dy)],
      groups: [{ id: 'g', name: 'g' }],
      relationships: [rel('r', 'A', 'D')],
    });
    data.settleRoutes();
    const segments = drawn(data, ['r'])['r']?.segments ?? [];
    expect(segments.length).toBeGreaterThan(0);
    const borders = edgesOf(data.groups.rect(0));
    expect(segments.filter((s) => borders.some((b) => overlaps(s as never, b, 10)))).toEqual([]);
  });

  it('moves the loop of a self reference out of a narrow gap', () => {
    const base = scene();
    const loop = (walls: Table[]) => {
      const data = createRenderData({
        ...base,
        tables: [table('hub', 0, 0), ...walls],
        relationships: [rel('s', 'hub', 'hub')],
      });
      data.settleRoutes();
      const { parent, child } = drawn(data, ['s'])['s']?.ends ?? {};
      return [parent?.side, child?.side];
    };
    expect(loop([])).toEqual([1, -2]);
    // 바로 위에 테이블이 있으면 아래 모서리
    expect(loop([table('up', 0, -140)])).toEqual([1, 2]);
  });

  it('keeps the other lines still while a table is dragged, and tidies up at the end', () => {
    const base = scene();
    const schema = {
      ...base,
      tables: [...base.tables, table('x', 0, 900), table('y', 700, 900)],
      relationships: [...base.relationships, rel('z', 'x', 'y')],
    };
    const data = createRenderData(schema);
    data.settleRoutes();
    const before = drawn(data, ids);
    data.moveTable(data.tables.indexOf('y'), 760, 1000);
    data.settleRoutes(Infinity, false);
    expect(drawn(data, ids)).toEqual(before);
    data.settleRoutes();
    const moved = schema.tables.map((t) => (t.id === 'y' ? table('y', 760, 1000) : t));
    const fresh = createRenderData({ ...schema, tables: moved });
    fresh.settleRoutes();
    expect(drawn(data, [...ids, 'z'])).toEqual(drawn(fresh, [...ids, 'z']));
  });
});

describe('relationshipSides as a setting', () => {
  it('is on without a key, keeps the other settings and refuses other values', () => {
    const schema: Schema = { ...schemaOf(true), view: { names: 'both', notation: 'ie' } };
    expect(viewOf(schema).relationshipSides).toBe(true);
    expect(viewOf((base as { schema: Schema }).schema).relationshipSides).toBe(true);
    expect(drawn(createRenderData(schema))).toEqual(drawn(createRenderData(schemaOf(true))));
    const off = viewCommand(schema, { relationshipSides: false });
    expect(off).toMatchObject({ ok: true, command: { view: { relationshipSides: false } } });
    expect(viewCommand(schema, { relationshipSides: null })).toEqual({ ok: true, command: null });
    expect(viewCommand(schemaOf(false), { relationshipSides: null })).toEqual({
      ok: true,
      command: { type: 'setView', view: schema.view },
    });
    expect(viewCommand(schema, { relationshipSides: 1 as unknown as boolean }).ok).toBe(false);
  });

  it('is kept in the .erd file, with the places the user dragged', () => {
    const read = (on: boolean) => parseErd(serializeErd(schemaOf(on))) as { schema: Schema };
    // 끈 것도 적어 둔다: 적지 않으면 다시 열 때 기본값(켬)이 된다
    expect(read(false).schema.view?.relationshipSides).toBe(false);
    const back = read(true);
    expect(back.schema.view?.relationshipSides).toBe(true);
    expect(back.schema.relationships.find((r) => r.name === undefined && r.route)?.route).toEqual({
      laneOffset: 80,
    });
  });
});

describe('end symbols on the top and bottom', () => {
  it('turns the symbol outward and keeps the letters upright', () => {
    const size = laneBase('ie') + childMinLength(endDistance('ie', 'child', 'zeroOrMany'));
    expect(size).toBeGreaterThan(0);
    const [near] = placeParts(markerParts('ie-one'), 100, 50, 2);
    expect(near).toEqual({ type: 'line', x0: 93, y0: 57, x1: 107, y1: 57 });
    const [above] = placeParts(markerParts('ie-one'), 100, 50, -2);
    expect(above).toMatchObject({ y0: 43, y1: 43 });
    for (const [side, from, to] of [
      [2, 61, 69],
      [-2, 31, 39],
    ] as const) {
      const letter = placeParts(markerParts('idef1x-dot-z'), 100, 50, side).slice(1);
      const ys = letter.flatMap((s) => (s.type === 'line' ? [s.y0, s.y1] : []));
      const xs = letter.flatMap((s) => (s.type === 'line' ? [s.x0, s.x1] : []));
      expect([Math.min(...ys), Math.max(...ys)]).toEqual([from, to]);
      expect([Math.min(...xs), Math.max(...xs)]).toEqual([102, 108]);
    }
    expect(placeParts(markerParts('idef1x-diamond'), 0, 0, 2)[0]).toMatchObject({
      points: [
        [0, 0],
        [-4.5, 7],
        [0, 14],
        [4.5, 7],
      ],
    });
  });
});
