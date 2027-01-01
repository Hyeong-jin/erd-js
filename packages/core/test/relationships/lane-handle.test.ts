// SPEC-REL-001 M4 작업 3 — 통로 손잡이 (REQ-REL-020·019, design.md §9.2·§10.3, AC-REL-020 손잡이 부분, AC-REL-019 통로 손잡이 부분).
// 선택된 관계 하나의 세로 선분 가운데에 판정 24×24 CSS px 손잡이. 끌어 놓으면 updateRelationship { route.laneOffset } 하나(드래그 중 변경 0),
// 두 번 누르면 route 지우기. 화면 상태 x = y = -100, 배율 1 → 화면 좌표 = 월드 좌표 + 100.
import { describe, expect, it } from 'vitest';
import { parseErd, serializeErd } from '../../src/formats/erd/index.js';
import { ROW_HEIGHT } from '../../src/render/render-data/index.js';
import { deepDiff } from '../support/deep-diff.js';
import { setupInteraction } from '../support/rel-m2.js';
import { m4Rel, m4Schema, m4Table, trunkScene } from '../support/rel-m4.js';

type M = ReturnType<typeof setupInteraction>;

const select = (m: M, id: string): void => m.ui.select([{ kind: 'relationship', id }]);
const laneCenter = (m: M) => {
  const h = m.ui.laneHandles()[0];
  if (!h) throw new Error('no lane handle');
  return m.s(h.rect.x + h.rect.w / 2, h.rect.y + h.rect.h / 2);
};
const relOf = (m: M, id: string) => m.store.getSchema().relationships.find((r) => r.id === id);
/** 세로 선분(월드) */
const verticalOf = (m: M, id: string) => {
  const e = m.data.edges;
  const s = e.slotOf(id);
  for (let k = s * 5; k < s * 5 + 5; k++) {
    const x0 = e.x0.array[k] as number;
    const y0 = e.y0.array[k] as number;
    const y1 = e.y1.array[k] as number;
    if (x0 === e.x1.array[k] && y0 !== y1) return { x: x0, y0, y1 };
  }
  return null;
};
/** 변경 알림 수를 센다 */
const counter = (m: M) => {
  let n = 0;
  m.store.subscribe(() => n++);
  return () => n;
};

describe('통로 손잡이의 자리와 조건 (design.md §9.2)', () => {
  it('관계 하나를 선택하면 세로 선분 가운데에 24×24 CSS px 손잡이 하나가 있고, ㅡ자 관계에는 없다', () => {
    const m = setupInteraction(trunkScene({ laneOffset: 120 }));
    expect(m.ui.laneHandles()).toEqual([]);
    select(m, 'R2');
    const [h] = m.ui.laneHandles();
    const v = verticalOf(m, 'R2');
    expect(h?.end).toBe('lane');
    expect([h?.rect.w, h?.rect.h]).toEqual([24, 24]);
    expect((h?.rect.x ?? 0) + 12).toBeCloseTo(v?.x ?? NaN, 6);
    expect((h?.rect.y ?? 0) + 12).toBeCloseTo(((v?.y0 ?? 0) + (v?.y1 ?? 0)) / 2, 6);
    // ㅡ자: 마주 보는 두 테이블의 도킹 행 높이가 같다(C를 한 행 위로 두어 C.c0 행과 P.id 행의 높이를 맞춤)
    const flat = setupInteraction(
      m4Schema([m4Table('P', 0, 0), m4Table('C', 400, -ROW_HEIGHT)], [m4Rel('r', 'P', 'C')]),
    );
    select(flat, 'r');
    expect(verticalOf(flat, 'r')).toBeNull();
    expect(flat.ui.laneHandles()).toEqual([]);
  });

  it('AC-REL-019: 관계 둘 이상 선택, 중간 단계, 읽기 전용에서는 손잡이가 없다', () => {
    const m = setupInteraction(trunkScene());
    m.ui.select([
      { kind: 'relationship', id: 'R1' },
      { kind: 'relationship', id: 'R2' },
    ]);
    expect(m.ui.laneHandles()).toEqual([]);
    const mid = setupInteraction(trunkScene(), {}, { x: -100, y: -100, zoom: 0.45 });
    select(mid, 'R2');
    expect(mid.ui.laneHandles()).toEqual([]);
    const ro = setupInteraction(trunkScene(), { readOnly: true });
    select(ro, 'R2');
    expect(ro.ui.laneHandles()).toEqual([]);
  });

  it('손잡이는 관계선·테이블 판정보다 먼저다: 누르면 통로 끌기(연결 상태, end lane)이고, 끌지 않고 놓으면 그 관계 선택이 그대로다', () => {
    const m = setupInteraction(trunkScene({ laneOffset: 120 }));
    select(m, 'R2');
    const at = laneCenter(m);
    m.ui.pointerDown(m.p(at));
    expect(m.ui.state.mode).toBe('connecting');
    if (m.ui.state.mode === 'connecting') {
      expect(m.ui.state.target).toMatchObject({
        kind: 'reconnect',
        relationshipId: 'R2',
        end: 'lane',
      });
    }
    m.ui.pointerUp(m.p(at));
    expect(m.ui.selection.items()).toEqual([{ kind: 'relationship', id: 'R2' }]);
  });
});

describe('AC-REL-020 통로 손잡이 끌기·두 번 누름', () => {
  it('끌어 놓으면 updateRelationship 하나(route.laneOffset = 부모 옆면에서 거리, 다른 route 칸 그대로), 드래그 중 변경 0, 한 단계 되돌리기', () => {
    const m = setupInteraction(trunkScene({ laneOffset: 120, parentSide: 'right' }));
    select(m, 'R2');
    const before = m.store.getSchema();
    const changes = counter(m);
    const pRight = m.rect('P').x + m.rect('P').w;
    const start = laneCenter(m);
    m.ui.pointerDown(m.p(start));
    const target = m.s(pRight + 80, start.y - 100);
    m.ui.pointerMove(m.p({ x: start.x - 10, y: start.y }));
    m.ui.pointerMove(m.p(target));
    // 미리보기: 세로 선분이 포인터 x(옆면에서 80)로 옮겨 그려진다. 모델은 그대로
    const preview = m.ui.connectPreview?.segments ?? [];
    expect(preview.some((s) => s[0] === s[2] && s[0] === pRight + 80)).toBe(true);
    expect(changes()).toBe(0);
    m.ui.pointerUp(m.p(target));
    expect(changes()).toBe(1);
    expect(relOf(m, 'R2')?.route).toEqual({ laneOffset: 80, parentSide: 'right' });
    expect(verticalOf(m, 'R2')?.x).toBe(pRight + 80);
    m.store.undo();
    expect(deepDiff(m.store.getSchema(), before)).toEqual([]);
  });

  it('놓을 수 없는 자리(틈 밖)에 놓으면 명령이 없고 모델 그대로다', () => {
    const m = setupInteraction(trunkScene({ laneOffset: 120 }));
    select(m, 'R2');
    const json = m.json();
    const start = laneCenter(m);
    const cx = m.rect('C2').x;
    m.gesture([start, { x: start.x + 40, y: start.y }, m.s(cx + 50, start.y)]);
    expect(m.json()).toBe(json);
  });

  it('자동 통로의 관계도 끌어 놓으면 통로 거리가 고정된다(자기 줄기)', () => {
    const m = setupInteraction(trunkScene());
    select(m, 'R2');
    const pRight = m.rect('P').x + m.rect('P').w;
    const start = laneCenter(m);
    m.gesture([start, { x: start.x + 40, y: start.y }, m.s(pRight + 150, start.y)]);
    expect(relOf(m, 'R2')?.route).toEqual({ laneOffset: 150 });
    expect(m.data.trunkOf('R2')).toContain('pin:R2');
  });

  it('두 번 누르면 route를 지운다(한 단계 되돌리기). route가 없으면 명령이 없다', () => {
    const m = setupInteraction(trunkScene({ laneOffset: 120, childSide: 'left' }));
    select(m, 'R2');
    const before = m.store.getSchema();
    m.ui.doubleClick(laneCenter(m));
    expect(relOf(m, 'R2') && 'route' in (relOf(m, 'R2') as object)).toBe(false);
    m.store.undo();
    expect(deepDiff(m.store.getSchema(), before)).toEqual([]);
    m.store.redo();
    const json = m.json();
    m.ui.doubleClick(laneCenter(m));
    expect(m.json()).toBe(json);
  });

  it('AC-REL-019: 읽기 전용이면 손잡이 자리를 끌고 두 번 눌러도 모델 그대로다', () => {
    const live = setupInteraction(trunkScene({ laneOffset: 120 }));
    select(live, 'R2');
    const at = laneCenter(live);
    const ro = setupInteraction(trunkScene({ laneOffset: 120 }), { readOnly: true });
    select(ro, 'R2');
    const json = ro.json();
    const changes = counter(ro);
    ro.gesture([at, { x: at.x + 40, y: at.y }, { x: at.x + 30, y: at.y }]);
    ro.ui.doubleClick(at);
    expect(ro.json()).toBe(json);
    expect(changes()).toBe(0);
  });
});

describe('꺾임이 넷인 선의 구간 끌기 (2026-12-23 사용자 결정)', () => {
  /** 우회한 선 r: 가운데 테이블 B가 자동 경로를 가린다 */
  const setup = () => {
    const m = setupInteraction(
      m4Schema(
        [m4Table('P', 0, 0), m4Table('C', 800, 0), m4Table('B', 350, -20)],
        [m4Rel('r', 'P', 'C')],
      ),
    );
    m.data.settleRoutes();
    select(m, 'r');
    return m;
  };
  const drawn = (m: M) => {
    const e = m.data.edges;
    const s = e.slotOf('r') * 5;
    return [0, 1, 2, 3, 4].map((k) =>
      [e.x0, e.y0, e.x1, e.y1].map((f) => f.array[s + k] as number),
    ) as [number, number, number, number][];
  };
  const center = (m: M, k: number) => {
    const r = m.ui.laneHandles()[k]?.rect;
    if (!r) throw new Error('no handle');
    return m.s(r.x + r.w / 2, r.y + r.h / 2);
  };

  it.each([
    [0, 20, 0],
    [1, 0, 30],
    [2, -20, 0],
  ])('손잡이 %i을 끌면 그 구간만 옮겨지고, 명령 하나로 다섯 값을 저장한다', (k, dx, dy) => {
    const m = setup();
    expect(m.ui.laneHandles().map((h) => h.segment)).toEqual([1, 2, 3]);
    const before = drawn(m);
    const json = m.json();
    const changes = counter(m);
    const from = center(m, k);
    const to = { x: from.x + dx, y: from.y + dy };
    m.gesture([from, { x: from.x + 6, y: from.y + 6 }, to]);
    expect(changes()).toBe(1);
    expect(Object.keys(relOf(m, 'r')?.route ?? {}).sort()).toEqual(
      ['childLaneOffset', 'childSide', 'crossOffset', 'laneOffset', 'parentSide'].sort(),
    );
    const after = drawn(m);
    const mids = (s: [number, number, number, number][]) => [s[1]?.[0], s[2]?.[1], s[3]?.[0]];
    mids(before).forEach((v, i) => {
      const want = (v ?? NaN) + (i === k ? dx + dy : 0);
      expect(Math.abs((mids(after)[i] ?? NaN) - want), `구간 ${i}`).toBeLessThanOrEqual(1);
    });
    m.store.undo();
    expect(m.json()).toBe(json);
  });

  it('고정한 뒤 두 번 누르면 자동으로 돌아가고, 테이블이 비켜 자동 선이 된 뒤 끌면 옛 고정값이 남지 않는다', () => {
    const m = setup();
    const from = center(m, 1);
    m.gesture([from, { x: from.x, y: from.y + 10 }, { x: from.x, y: from.y + 30 }]);
    m.ui.doubleClick(center(m, 1));
    expect(relOf(m, 'r')?.route).toBeUndefined();
    // 두 테이블을 가까이 붙여 고정값이 맞지 않게 하면 자동 경로(세로 선분 하나)다
    m.store.undo();
    m.store.execute({
      type: 'updateTable',
      tableId: 'C',
      set: { position: { x: 0, y: 400 } },
    });
    m.data.settleRoutes();
    if (m.ui.laneHandles().length === 1) {
      const at = center(m, 0);
      m.gesture([at, { x: at.x + 10, y: at.y }, { x: at.x + 40, y: at.y }]);
      expect(relOf(m, 'r')?.route?.crossOffset).toBeUndefined();
    }
  });
});

describe('네 변에 나눠 붙인 선 끌기 (2026-12-28 사용자 결정)', () => {
  type Point = { x: number; y: number };
  const sceneOf = (route?: object) => {
    const s = m4Schema(
      [m4Table('P', 0, 0), m4Table('C', 700, 400), m4Table('D', 700, -500)],
      [m4Rel('r', 'P', 'C'), m4Rel('q', 'P', 'D')],
    );
    return {
      ...s,
      relationships: s.relationships.map((r) => (r.id === 'r' && route ? { ...r, route } : r)),
      view: { names: 'both' as const, notation: 'ie' as const, relationshipSides: true },
    };
  };
  const open = (route?: object, options = {}) => {
    const m = setupInteraction(sceneOf(route), options);
    m.data.settleRoutes();
    select(m, 'r');
    return m;
  };
  const segmentsOf = (m: M, id = 'r') => {
    const e = m.data.edges;
    const at = e.slotOf(id) * 5;
    return [0, 1, 2, 3, 4]
      .map((k) => at + k)
      .filter((k) => ((e.style.array[k] as number) & 0x80000000) === 0)
      .map((k) => [e.x0, e.y0, e.x1, e.y1].map((f) => f.array[k] as number));
  };
  const endsOf = (m: M, id = 'r') => {
    const e = m.data.edgeEnds(m.data.edges.slotOf(id));
    if (!e) throw new Error('no ends');
    return e;
  };
  const middle = (m: M, r?: { x: number; y: number; w: number; h: number }) => {
    if (!r) throw new Error('no handle');
    return m.s(r.x + r.w / 2, r.y + r.h / 2);
  };
  const drag = (m: M, from: Point, to: Point) =>
    m.gesture([from, { x: from.x + 6, y: from.y + 6 }, to]);

  it('손잡이는 두 끝 구간을 뺀 구간마다 하나이고, 끌면 그 구간만 옮겨진다. 명령 하나, 한 단계 되돌리기', () => {
    const m = open();
    const before = segmentsOf(m);
    expect(before.length).toBeGreaterThanOrEqual(3);
    expect(m.ui.laneHandles().map((h) => h.segment)).toEqual(
      before.slice(1, -1).map((_, k) => k + 1),
    );
    const json = m.json();
    const changes = counter(m);
    const s = before[1] as number[];
    const vertical = s[0] === s[2];
    const from = middle(m, m.ui.laneHandles()[0]?.rect);
    drag(m, from, vertical ? { x: from.x + 30, y: from.y + 9 } : { x: from.x + 9, y: from.y + 30 });
    expect(changes()).toBe(1);
    const after = segmentsOf(m);
    expect(after).toHaveLength(before.length);
    const axis = vertical ? 0 : 1;
    expect(Math.abs((after[1]?.[axis] ?? NaN) - ((s[axis] as number) + 30))).toBeLessThanOrEqual(1);
    expect(endsOf(m).parent).toMatchObject({ x: before[0]?.[0], y: before[0]?.[1] });
    // 교차 줄이기도 정한 선은 옮기지 않는다
    m.data.settleRoutes();
    expect(segmentsOf(m)).toEqual(after);
    m.store.undo();
    m.data.settleRoutes();
    expect(m.json()).toBe(json);
    expect(segmentsOf(m)).toEqual(before);
  });

  it('끝을 옮기는 손잡이는 끝 기호 바깥에 있다', () => {
    for (const sides of [undefined, { ...PINS, childSide: 'top', childAt: 60 }]) {
      const m = open(sides && { sides });
      for (const h of m.ui.reconnectHandles()) {
        const at = endsOf(m)[h.end as 'parent' | 'child'];
        const [dx, dy] = [h.rect.x + h.rect.w / 2 - at.x, h.rect.y + h.rect.h / 2 - at.y];
        const [along, across] = Math.abs(at.side) === 1 ? [dx, dy] : [dy, dx];
        expect(along * Math.sign(at.side)).toBeGreaterThan(12);
        expect(across).toBeCloseTo(0, 6);
      }
    }
  });

  it('끝을 지금 테이블의 테두리를 따라 끌면 그 변에 붙는다', () => {
    const m = open();
    const c = m.data.tables.rect(m.data.tables.indexOf('C'));
    const grip = m.ui.reconnectHandles().find((h) => h.end === 'child');
    const from = middle(m, grip?.rect);
    const to = m.s(c.x + c.w + 12, c.y + c.h - 20);
    drag(m, from, to);
    const { child } = endsOf(m);
    expect(child.side).toBe(1);
    expect(child.x).toBeCloseTo(c.x + c.w, 6);
    expect(Math.abs(child.y - (c.y + c.h - 20))).toBeLessThanOrEqual(1);
    expect(relOf(m, 'r')?.childTableId).toBe('C');
    expect(relOf(m, 'r')?.route?.sides).toMatchObject({ childSide: 'right' });
  });

  it('끝을 다른 테이블에 놓으면 지금처럼 다시 잇는다', () => {
    const m = open();
    const d = m.data.tables.rect(m.data.tables.indexOf('D'));
    drag(
      m,
      middle(m, m.ui.reconnectHandles().find((h) => h.end === 'child')?.rect),
      m.s(d.x + d.w / 2, d.y + 8),
    );
    expect(relOf(m, 'r')?.childTableId).toBe('D');
    expect(relOf(m, 'r')?.route).toBeUndefined();
  });

  const PINS = { parentSide: 'right', parentAt: 30, childSide: 'left', childAt: 40, bends: [90] };

  it('테이블을 옮기면 정한 모양이 따라오고, 맞지 않으면 두 끝만 지킨다', () => {
    const m = open({ sides: PINS });
    const p = m.data.tables.rect(m.data.tables.indexOf('P'));
    expect(segmentsOf(m)[1]?.[0]).toBeCloseTo(p.x + p.w + 90, 6);
    m.store.execute({ type: 'updateTable', tableId: 'P', set: { position: { x: 50, y: 60 } } });
    expect(endsOf(m).parent).toMatchObject({ x: 50 + p.w, y: 90, side: 1 });
    expect(segmentsOf(m)[1]?.[0]).toBeCloseTo(50 + p.w + 90, 6);
    // 자식이 바로 옆에 오면 통로 90이 자식 안이라 가운데는 자동
    const at = { x: 50 + p.w + 60, y: 400 };
    m.store.execute({ type: 'updateTable', tableId: 'C', set: { position: at } });
    expect(endsOf(m).child).toMatchObject({ x: at.x, y: 440, side: -1 });
    expect(segmentsOf(m)[1]?.[0]).toBeLessThan(at.x);
  });

  it('정한 끝 자리에 있던 다른 선은 비킨다', () => {
    const free = open();
    const at = endsOf(free, 'q').parent;
    const p = free.data.tables.rect(free.data.tables.indexOf('P'));
    const [parentSide, parentAt] =
      Math.abs(at.side) === 1
        ? [at.side > 0 ? 'right' : 'left', at.y - p.y]
        : [at.side > 0 ? 'bottom' : 'top', at.x - p.x];
    const m = open({ sides: { ...PINS, parentSide, parentAt, bends: [] } });
    const [a, b] = [endsOf(m, 'r').parent, endsOf(m, 'q').parent];
    expect([a.x, a.y, a.side]).toEqual([at.x, at.y, at.side]);
    if (a.side === b.side) {
      expect(Math.abs(a.x - b.x) + Math.abs(a.y - b.y)).toBeGreaterThanOrEqual(14);
    }
  });

  it('두 번 누르면 지금 방식의 자리만 지우고, 방식을 바꿔도 다른 방식의 자리는 남는다', () => {
    const m = open({ laneOffset: 120, sides: PINS });
    m.ui.doubleClick(middle(m, m.ui.laneHandles()[0]?.rect));
    expect(relOf(m, 'r')?.route).toEqual({ laneOffset: 120 });
    m.store.undo();
    m.store.execute({
      type: 'setView',
      view: { names: 'both', notation: 'ie', relationshipSides: false },
    });
    m.data.setSchema(m.store.getSchema());
    m.data.refreshView();
    const p = m.data.tables.rect(m.data.tables.indexOf('P'));
    expect(segmentsOf(m)[1]?.[0]).toBeCloseTo(p.x + p.w + 120, 6);
    m.ui.doubleClick(middle(m, m.ui.laneHandles()[0]?.rect));
    expect(relOf(m, 'r')?.route).toEqual({ sides: PINS });
  });

  it('읽기 전용이면 손잡이가 없고, .erd에 저장했다 열어도 자리가 같다', () => {
    expect(open({ sides: PINS }, { readOnly: true }).ui.laneHandles()).toEqual([]);
    const text = serializeErd(open({ sides: PINS }).store.getSchema());
    const back = parseErd(text);
    if (!('schema' in back) || !back.schema) throw new Error('no schema');
    expect(back.schema.relationships.find((r) => r.route)?.route).toEqual({ sides: PINS });
  });
});
