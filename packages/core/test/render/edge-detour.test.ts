// 관계선 우회 1단계(2026-12-22 사용자 결정, SPEC-REL-001 design.md §10.6): 가려진 선만 선분 5개 안에서 돌아가고, 안 되면 자동 경로 그대로다.
import { describe, expect, it } from 'vitest';
import type { Schema, Table } from '../../src/model/types.js';
import { crossesRect, DETOUR_MAX_NEAR, overlaps } from '../../src/render/edges/detour.js';
import { moveTables } from '../../src/render/move.js';
import { isHidden } from '../../src/render/render-data/field.js';
import { createRenderData, type RenderData } from '../../src/render/render-data/index.js';
import { createRng } from '../support/random-schema.js';
import { m4Rel, m4Schema, m4Table } from '../support/rel-m4.js';

type Seg = [number, number, number, number];
const segmentsOf = (data: RenderData, id: string): Seg[] => {
  const e = data.edges;
  const out: Seg[] = [];
  for (let k = e.slotOf(id) * 5; k < e.slotOf(id) * 5 + 5; k++) {
    if (isHidden(e.style.array[k] as number)) continue;
    out.push([e.x0.array[k], e.y0.array[k], e.x1.array[k], e.y1.array[k]] as Seg);
  }
  return out;
};
/** Float32 반올림만큼 줄여, 관계 id의 선이 지나는 테이블(양 끝 포함) */
const crossed = (data: RenderData, schema: Schema, id: string): string[] =>
  schema.tables
    .filter((t) => {
      const r = data.tables.rect(data.tables.indexOf(t.id));
      return segmentsOf(data, id).some((s) => crossesRect(s, r, -0.01));
    })
    .map((t) => t.id);

/** P → C 사이를 B가 가로막는다 */
const blocked = (extra: Table[] = []): Schema =>
  m4Schema(
    [m4Table('P', 0, 0), m4Table('B', 350, -20), m4Table('C', 800, 0), ...extra],
    [m4Rel('r', 'P', 'C')],
  );

describe('관계선 우회', () => {
  it('다른 테이블에 가려진 선이 그 테이블을 돌아간다: 이어진 직각 선분 5개 이하, 끝점은 그대로', () => {
    const schema = blocked();
    const data = createRenderData(schema);
    const auto = segmentsOf(data, 'r');
    expect(crossed(data, schema, 'r')).toEqual(['B']);
    expect(data.settleRoutes()).toBe(true);
    const line = segmentsOf(data, 'r');
    expect(crossed(data, schema, 'r')).toEqual([]);
    expect(line.length).toBeLessThanOrEqual(5);
    expect([line[0]?.[1], line.at(-1)?.[3]]).toEqual([auto[0]?.[1], auto.at(-1)?.[3]]);
    line.forEach((s, k) => {
      expect(s[0] === s[2] || s[1] === s[3]).toBe(true);
      if (k > 0) expect([s[0], s[1]]).toEqual([line[k - 1]?.[2], line[k - 1]?.[3]]);
    });
    // 할 일이 없으면 다시 쓰지 않는다
    data.drainRewritten();
    expect(data.settleRoutes()).toBe(false);
    expect(data.drainRewritten()).toEqual([]);
  });

  it('가려지지 않은 선은 그대로다', () => {
    const schema = m4Schema(
      [m4Table('P', 0, 0), m4Table('C', 800, 0), m4Table('B', 350, 400)],
      [m4Rel('r', 'P', 'C')],
    );
    const data = createRenderData(schema);
    const auto = segmentsOf(data, 'r');
    expect(data.settleRoutes()).toBe(false);
    expect(segmentsOf(data, 'r')).toEqual(auto);
  });

  it('선분 5개 안에서 피할 수 없으면 자동 경로 그대로다', () => {
    // C를 사방으로 바짝 둘러싼다
    const around = [
      m4Table('L', 640, 0),
      m4Table('R', 960, 0),
      m4Table('T', 800, -100),
      m4Table('D', 800, 100),
    ];
    const data = createRenderData(blocked(around));
    const auto = segmentsOf(data, 'r');
    data.settleRoutes();
    expect(segmentsOf(data, 'r')).toEqual(auto);
  });

  it('사용자가 통로를 고정한 관계는 가려져도 우회하지 않는다', () => {
    const schema = m4Schema(blocked().tables, [m4Rel('r', 'P', 'C', { laneOffset: 60 })]);
    const data = createRenderData(schema);
    const auto = segmentsOf(data, 'r');
    data.settleRoutes();
    expect(segmentsOf(data, 'r')).toEqual(auto);
  });

  it('연결되지 않은 테이블이 선 위로 오거나 비키면 우회가 생기고 사라진다', () => {
    const schema = m4Schema(
      [m4Table('P', 0, 0), m4Table('C', 800, 0), m4Table('B', 350, 600)],
      [m4Rel('r', 'P', 'C')],
    );
    const data = createRenderData(schema);
    data.settleRoutes();
    const auto = segmentsOf(data, 'r');
    moveTables(data, [{ tableId: 'B', x: 350, y: -20 }]);
    // 끄는 동안(settleRoutes 전)에는 그대로다
    expect(segmentsOf(data, 'r')).toEqual(auto);
    expect(data.settleRoutes()).toBe(true);
    expect(crossed(data, schema, 'r')).toEqual([]);
    moveTables(data, [{ tableId: 'B', x: 350, y: 600 }]);
    data.settleRoutes();
    expect(segmentsOf(data, 'r')).toEqual(auto);
  });

  it('움직이는 테이블의 선은 끄는 동안 자동 경로다', () => {
    const data = createRenderData(blocked());
    data.settleRoutes();
    moveTables(data, [{ tableId: 'C', x: 820, y: 4 }]);
    const fresh = createRenderData(blocked());
    moveTables(fresh, [{ tableId: 'C', x: 820, y: 4 }]);
    expect(segmentsOf(data, 'r')).toEqual(segmentsOf(fresh, 'r'));
  });

  it('선 둘레의 테이블이 상한을 넘으면 자동 경로고, 먼 테이블은 몇 개든 상관없다', () => {
    const many = (y: number, n: number) =>
      Array.from({ length: n }, (_, k) => m4Table(`F${k}`, (k % 20) * 40, y));
    const far = createRenderData(blocked(many(3000, 2 * DETOUR_MAX_NEAR)));
    expect(far.settleRoutes()).toBe(true);
    const data = createRenderData(blocked(many(250, DETOUR_MAX_NEAR)));
    const auto = segmentsOf(data, 'r');
    expect(data.settleRoutes()).toBe(false);
    expect(segmentsOf(data, 'r')).toEqual(auto);
    data.removeTable('F0');
    expect(data.settleRoutes()).toBe(true);
    expect(segmentsOf(data, 'r')).not.toEqual(auto);
  });

  it('나눠 계산하면 다 끝날 때까지 그림이 그대로고, 끝난 결과는 한 번에 한 것과 같다(중간에 테이블이 움직여도)', () => {
    const rng = createRng(20261224);
    const spot = () => ({ x: Math.floor(rng.next() * 3000), y: Math.floor(rng.next() * 2000) });
    const tables = Array.from({ length: 30 }, (_, k) => m4Table(`T${k}`, spot().x, spot().y));
    const rels = tables.slice(1).map((t, k) => m4Rel(`r${k}`, `T${Math.floor(k / 2)}`, t.id));
    const lines = (d: RenderData) => rels.map(({ id }) => segmentsOf(d, id));
    const data = createRenderData(m4Schema(tables, rels));
    const auto = lines(data);
    const drain = (): number => {
      let calls = 0;
      const before = lines(data);
      while (!data.settleRoutes(1) && data.routesPending) {
        expect(lines(data)).toEqual(before);
        calls++;
      }
      return calls;
    };
    for (let k = 0; k < 5; k++) data.settleRoutes(1);
    expect(data.routesPending).toBe(true);
    expect(lines(data)).toEqual(auto);
    expect(drain()).toBeGreaterThan(5);
    expect(data.settleRoutes(1)).toBe(false);
    for (let n = 0; n < 40; n++) {
      const to = spot();
      const id = `T${n % 30}`;
      moveTables(data, [{ tableId: id, ...to }]);
      if (n % 2 === 0) {
        for (let k = 0; k < n; k++) data.settleRoutes(1);
        continue;
      }
      drain();
      const position = (t: Table) => data.tables.rect(data.tables.indexOf(t.id));
      const fresh = createRenderData(
        m4Schema(
          tables.map((t) => ({ ...t, position: { x: position(t).x, y: position(t).y } })),
          rels,
        ),
      );
      fresh.settleRoutes();
      expect(lines(data), `${n}`).toEqual(lines(fresh));
    }
  });

  it('같은 틈으로 몰린 서로 다른 줄기는 나란히 벌어지고, 같은 줄기는 한 줄로 모인다', () => {
    const tables = [
      m4Table('P1', 0, 0),
      m4Table('P2', 0, 160),
      m4Table('B1', 350, -20),
      m4Table('B2', 350, 140),
      m4Table('C1', 800, 0),
      m4Table('C2', 800, 160),
    ];
    const rels = [m4Rel('r1', 'P1', 'C1'), m4Rel('r2', 'P2', 'C2'), m4Rel('r3', 'P1', 'C2')];
    const schema = m4Schema(tables, rels);
    const data = createRenderData(schema);
    data.settleRoutes();
    for (const { id } of rels) expect(crossed(data, schema, id), id).toEqual([]);
    // 양 끝 구간은 도킹 행에 붙어 있어 빼고 본다
    const inner = (id: string) => segmentsOf(data, id).slice(1, -1);
    for (const [a, b] of [
      ['r1', 'r2'],
      ['r3', 'r2'],
    ] as const) {
      expect(data.trunkOf(a)).not.toBe(data.trunkOf(b));
      for (const s of inner(a))
        for (const t of inner(b)) expect(overlaps(s, t), `${a} ${b}`).toBe(false);
    }
    expect(data.trunkOf('r1')).toBe(data.trunkOf('r3'));
    // 길을 막던 선이 없어지면 처음부터 없던 것과 같다
    data.removeRelationship('r2');
    data.settleRoutes();
    const fresh = createRenderData(m4Schema(tables, [rels[0], rels[2]] as typeof rels));
    fresh.settleRoutes();
    for (const id of ['r1', 'r3']) expect(segmentsOf(data, id)).toEqual(segmentsOf(fresh, id));
  });

  it('무작위 배치 200개: 우회한 선은 아무 테이블도 지나지 않고, 옮겨 온 결과가 처음부터 그린 결과와 같다', () => {
    const rng = createRng(20261223);
    let detours = 0;
    for (let n = 0; n < 200; n++) {
      const spot = () => ({ x: Math.floor(rng.next() * 1200), y: Math.floor(rng.next() * 700) });
      const names = ['A', 'B', 'C', 'D', 'E', 'F'];
      const tables = names.map((id) => m4Table(id, spot().x, spot().y));
      const rels = [
        m4Rel('r0', 'A', 'B'),
        m4Rel('r1', 'A', 'C'),
        m4Rel('r2', 'D', 'E'),
        m4Rel('r3', 'F', 'F'),
      ];
      const data = createRenderData(m4Schema(tables, rels));
      const auto = createRenderData(m4Schema(tables, rels));
      data.settleRoutes();
      const next = tables.map((t) => (rng.next() < 0.4 ? { ...t, position: spot() } : t));
      const schema = m4Schema(next, rels);
      for (const t of next) {
        const to = [{ tableId: t.id, x: t.position?.x ?? 0, y: t.position?.y ?? 0 }];
        moveTables(data, to);
        moveTables(auto, to);
      }
      data.settleRoutes();
      const fresh = createRenderData(schema);
      fresh.settleRoutes();
      for (const { id } of rels) {
        const line = segmentsOf(data, id);
        expect(line, `${n} ${id}`).toEqual(segmentsOf(fresh, id));
        if (JSON.stringify(line) === JSON.stringify(segmentsOf(auto, id))) continue;
        detours++;
        expect(crossed(data, schema, id), `${n} ${id}`).toEqual([]);
      }
    }
    expect(detours).toBeGreaterThan(50);
  });
});
