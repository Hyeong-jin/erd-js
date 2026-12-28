import { describe, expect, it } from 'vitest';
import { startDrag } from '../../src/interaction/drag.js';
import { groupAt, tablesToDrag } from '../../src/interaction/group-move.js';
import { createStore } from '../../src/model/store.js';
import { createRenderData } from '../../src/render/render-data/index.js';
import { syncStore } from '../../src/render/store-sync.js';
import { selectionSchema } from '../support/selection-schema.js';

// T-038 다중 드래그(드래그 하나 = 실행 취소 한 번), T-039 그룹 상자 끌기 (REQ-ENG-013, REQ-ENG-007, plan.md §D B2).
// 드래그 중에는 렌더링 데이터만 옮기고(모델 불변), 끝날 때 SPEC-CORE-001 명령 하나(batch)를 실행한다.

function setup() {
  const schema = selectionSchema();
  const store = createStore(schema);
  const data = createRenderData(store.getSchema());
  syncStore(store, data, () => undefined);
  const pos = (id: string) => store.getSchema().tables.find((t) => t.id === id)?.position;
  const rect = (id: string) => data.tables.rect(data.tables.indexOf(id));
  return { schema, store, data, pos, rect };
}

describe('드래그 세션', () => {
  it('드래그 중에는 렌더링 데이터만 옮기고 모델은 바꾸지 않는다', () => {
    const { store, data, pos, rect } = setup();
    const model = store.getSchema();
    const drag = startDrag(store, data, ['t1', 't2']);
    expect(drag.moveBy(15, 25)).toBe(2);
    expect(rect('t1')).toMatchObject({ x: 15, y: 25 });
    expect(rect('t2')).toMatchObject({ x: 335, y: 25 });
    expect(store.getSchema()).toBe(model);
    expect(pos('t1')).toEqual({ x: 0, y: 0 });
  });

  it('moveBy는 시작 위치 기준이다(누적이 아님)', () => {
    const { store, data, rect } = setup();
    const drag = startDrag(store, data, ['t1']);
    drag.moveBy(10, 10);
    drag.moveBy(20, 5);
    expect(rect('t1')).toMatchObject({ x: 20, y: 5 });
  });

  it('끝내면 위치 명령 하나를 실행하고, 실행 취소 한 번으로 모두 원래 위치로 돌아간다', () => {
    const { store, data, pos, rect } = setup();
    const drag = startDrag(store, data, ['t1', 't2', 't3', 't4']);
    drag.moveBy(7, -3);
    const result = drag.commit();
    expect(result?.ok).toBe(true);
    expect(pos('t1')).toEqual({ x: 7, y: -3 });
    expect(pos('t4')).toEqual({ x: 967, y: -3 });
    expect(store.canUndo()).toBe(true);
    store.undo();
    expect(store.canUndo()).toBe(false);
    for (const [id, x] of [
      ['t1', 0],
      ['t2', 320],
      ['t3', 640],
      ['t4', 960],
    ] as const) {
      expect(pos(id)).toEqual({ x, y: 0 });
      expect(rect(id)).toMatchObject({ x, y: 0 });
    }
  });

  it('움직이지 않았으면 명령을 실행하지 않는다', () => {
    const { store, data } = setup();
    const drag = startDrag(store, data, ['t1']);
    drag.moveBy(5, 5);
    drag.moveBy(0, 0);
    expect(drag.commit()).toBeNull();
    expect(store.canUndo()).toBe(false);
  });

  it('취소하면 렌더링 데이터를 시작 위치로 되돌리고 명령을 실행하지 않는다', () => {
    const { store, data, rect } = setup();
    const drag = startDrag(store, data, ['t1']);
    drag.moveBy(50, 50);
    drag.cancel();
    expect(rect('t1')).toMatchObject({ x: 0, y: 0 });
    expect(store.canUndo()).toBe(false);
  });

  it('시작 경계 상자는 움직이는 테이블들을 감싼다. 없는 테이블은 빼고, 테이블이 없으면 null', () => {
    const { store, data, rect } = setup();
    const drag = startDrag(store, data, ['t1', 't7', 'nope']);
    const r1 = rect('t1');
    const r7 = rect('t7');
    expect(drag.tableIds).toEqual(['t1', 't7']);
    expect(drag.startBounds).toEqual({
      x: 0,
      y: 0,
      w: r7.x + r7.w - r1.x,
      h: r7.y + r7.h - r1.y,
    });
    expect(startDrag(store, data, []).startBounds).toBeNull();
  });

  it('끝낸 뒤·취소한 뒤에는 다시 끝내도 아무것도 하지 않는다', () => {
    const { store, data } = setup();
    const drag = startDrag(store, data, ['t1']);
    drag.moveBy(3, 3);
    drag.commit();
    expect(drag.commit()).toBeNull();
    expect(drag.moveBy(9, 9)).toBe(0);
    drag.cancel();
    expect(store.getSchema().tables[0]?.position).toEqual({ x: 3, y: 3 });
  });
});

describe('그룹 상자와 끌 테이블', () => {
  it('그룹 상자 안이고 테이블 위가 아닌 점은 그룹이다', () => {
    const { data, rect } = setup();
    const r6 = rect('t6');
    // 그룹 상자는 소속 테이블 둘레 여백 16px. t6 왼쪽 위 바깥 8px는 그룹 상자 안
    expect(groupAt(data, r6.x - 8, r6.y - 8, 1)).toBe('g1');
    expect(groupAt(data, r6.x - 40, r6.y - 40, 1)).toBeNull();
  });

  it('축소해서 상자 위로 솟은 제목 탭도 그 그룹이다. 탭 오른쪽 빈 곳은 아니다', () => {
    const { data } = setup();
    const g = data.groups.indexOf('g1');
    const box = data.groups.rect(g);
    const zoom = 0.4;
    const top = data.titleLayout(g, zoom)?.plate.y ?? 0;
    expect(top).toBeLessThan(0);
    expect(groupAt(data, box.x + 5, box.y + top + 2, zoom)).toBe('g1');
    expect(groupAt(data, box.x + 5, box.y + top - 2, zoom)).toBeNull();
    expect(groupAt(data, box.x + box.w - 1, box.y + top + 2, zoom)).toBeNull();
    expect(groupAt(data, box.x + 5, box.y + top + 2, 1)).toBeNull();
  });

  it('끌 테이블: 선택한 테이블, 선택한 컬럼의 테이블, 선택한 그룹의 소속 테이블(중복 없이 선택 순서)', () => {
    const { store } = setup();
    expect(
      tablesToDrag(store.getSchema(), [
        { kind: 'column', id: 't2.id', tableId: 't2' },
        { kind: 'table', id: 't1' },
        { kind: 'group', id: 'g1' },
        { kind: 'table', id: 't7' },
        { kind: 'relationship', id: 'r' },
      ]),
    ).toEqual(['t2', 't1', 't6', 't7', 't8']);
  });

  it('그룹 끌기: 소속 테이블 3개가 같은 거리만큼 움직이고 실행 취소 한 번으로 돌아간다', () => {
    const { store, data, pos } = setup();
    const ids = tablesToDrag(store.getSchema(), [{ kind: 'group', id: 'g1' }]);
    const before = ids.map((id) => pos(id));
    const drag = startDrag(store, data, ids);
    drag.moveBy(40, 60);
    drag.commit();
    ids.forEach((id, k) => {
      expect(pos(id)).toEqual({ x: (before[k]?.x ?? 0) + 40, y: (before[k]?.y ?? 0) + 60 });
    });
    expect(pos('t9')).toEqual({ x: 960, y: 300 });
    store.undo();
    ids.forEach((id, k) => expect(pos(id)).toEqual(before[k]));
  });
});
