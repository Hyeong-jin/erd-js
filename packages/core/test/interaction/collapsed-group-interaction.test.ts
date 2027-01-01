import { describe, expect, it } from 'vitest';
import { tableOrColumnRect } from '../../src/editor/api-overlay.js';
import { createInteraction, type PointerInput } from '../../src/interaction/controller.js';
import { cellRect } from '../../src/interaction/focus.js';
import { createStore } from '../../src/model/store.js';
import { createRenderData } from '../../src/render/render-data/index.js';
import { createSpatialIndex } from '../../src/render/spatial-index/index.js';
import { hitTest } from '../../src/render/spatial-index/hit-test.js';
import { syncStore } from '../../src/render/store-sync.js';
import { groupSchema } from '../support/group-schema.js';

// SPEC-EDIT-001 M3 접힌 그룹 상호작용(REQ-EDIT-003·004, acceptance.md AC-EDIT-003 (1)~(8)·AC-EDIT-004 (1)(2)(5)(6), design.md §2.3·§3.4).
// 화면 상태 x = y = −100, 배율 1이라 화면 좌표 = 월드 좌표 + 100이다.

function setup(readOnly = false) {
  const store = createStore(groupSchema());
  const data = createRenderData(store.getSchema());
  const index = createSpatialIndex(data);
  const viewport = { x: -100, y: -100, zoom: 1 };
  syncStore(store, data, () => undefined);
  // 실행한 명령 종류 기록(사용자 입력이 낸 명령을 센다)
  const executed: string[] = [];
  const execute = store.execute.bind(store);
  store.execute = (command) => {
    executed.push(command.type);
    return execute(command);
  };
  const ui = createInteraction(
    {
      store,
      data,
      index,
      getViewport: () => viewport,
      setViewport: () => undefined,
      invalidate: () => undefined,
      size: () => ({ width: 1600, height: 1200 }),
    },
    { marqueeMode: 'intersect', readOnly },
  );
  store.subscribe(() => ui.pruneSelection());
  const p = (x: number, y: number): PointerInput => ({
    id: 1,
    type: 'mouse',
    x: x + 100,
    y: y + 100,
    button: 0,
    shift: false,
  });
  const click = (x: number, y: number) => {
    ui.pointerDown(p(x, y));
    ui.pointerUp(p(x, y));
  };
  const drag = (from: { x: number; y: number }, by: { x: number; y: number }) => {
    ui.pointerDown(p(from.x, from.y));
    ui.pointerMove(p(from.x + by.x / 2, from.y + by.y / 2));
    ui.pointerMove(p(from.x + by.x, from.y + by.y));
    ui.pointerUp(p(from.x + by.x, from.y + by.y));
  };
  const groupRect = (id: string) => data.groups.rect(data.groups.indexOf(id));
  const position = (id: string) => store.getSchema().tables.find((t) => t.id === id)?.position;
  const collapsed = (id: string) => store.getSchema().groups.find((g) => g.id === id)?.collapsed;
  const collapse = (id = 'g1') =>
    store.execute({ type: 'updateGroup', groupId: id, set: { collapsed: true } });
  const undoDepth = () => {
    let n = 0;
    while (store.undo()) n++;
    for (let i = 0; i < n; i++) store.redo();
    return n;
  };
  return {
    store,
    data,
    index,
    ui,
    p,
    click,
    drag,
    groupRect,
    position,
    collapsed,
    collapse,
    undoDepth,
    executed,
  };
}

const F = (id: string) => ({ kind: 'group', id, level: 'table', tableId: null });

describe('AC-EDIT-003 (1)~(8)', () => {
  it('(1)~(4) 접으면 숨은 요소가 선택에서 빠지고 초점은 그룹, 상자 누름·끌기·Delete', () => {
    const s = setup();
    s.ui.select([
      { kind: 'table', id: 'orders' },
      { kind: 'table', id: 'order_item' },
      { kind: 'relationship', id: 'r2' },
    ]);
    s.ui.setFocus('order_item');
    const version = s.ui.selection.version;
    s.collapse();
    // (1) 선택 알림 한 번, 선택 = [], 초점 = F('g1')
    expect(s.ui.selection.version).toBe(version + 1);
    expect(s.ui.selection.ids()).toEqual([]);
    expect(s.ui.focus).toEqual(F('g1'));
    // (2) 삼각형 밖 제목 상자 누름 → 그룹 선택
    const b = s.groupRect('g1');
    s.click(b.x + 60, b.y + 20);
    expect(s.ui.selection.ids()).toEqual(['g1']);
    expect(s.collapsed('g1')).toBe(true);
    // (3) 끌기: 숨은 소속이 위치 명령 하나로 옮겨지고 상자도 따라감
    const orders = { ...s.position('orders') };
    const item = { ...s.position('order_item') };
    const depth = s.undoDepth();
    s.drag({ x: b.x + 60, y: b.y + 20 }, { x: 100, y: 40 });
    expect(s.position('orders')).toEqual({ x: (orders.x ?? 0) + 100, y: (orders.y ?? 0) + 40 });
    expect(s.position('order_item')).toEqual({ x: (item.x ?? 0) + 100, y: (item.y ?? 0) + 40 });
    expect(s.undoDepth()).toBe(depth + 1);
    expect(s.groupRect('g1')).toMatchObject({ x: b.x + 100, y: b.y + 40, h: 40 });
    // (4) Delete → removeGroup 하나(지우기는 편집 묶음으로 실행되어 store.execute를 거치지 않는다: 그룹·실행 취소 깊이로 본다), 소속 테이블이 다시 그려진다
    const beforeDelete = s.undoDepth();
    expect(s.ui.keyDown('Delete')).toBe(true);
    expect(s.store.getSchema().groups.map((g) => g.id)).toEqual(['g2']);
    expect(s.undoDepth()).toBe(beforeDelete + 1);
    expect(s.store.getSchema().tables.map((t) => t.id)).toContain('orders');
    expect(tableOrColumnRect(s.data, 1, 'orders')).not.toBeNull();
    expect(tableOrColumnRect(s.data, 1, 'order_item')).not.toBeNull();
  });

  it('(5) 접힌 상자를 고르고 복사하면 조각에 숨은 소속 테이블이 있다', () => {
    const s = setup();
    s.collapse();
    const b = s.groupRect('g1');
    s.click(b.x + 60, b.y + 20);
    const json = s.ui.copy()?.json ?? '';
    expect(json).toContain('"orders"');
    expect(json).toContain('"order_item"');
  });

  it('(6) Mod+A는 그려진 테이블과 그려진 접힌 그룹을 고른다', () => {
    const s = setup();
    s.collapse();
    expect(s.ui.keyDown({ key: 'a', ctrl: true })).toBe(true);
    const ids = s.ui.selection.ids();
    expect(ids).toEqual(expect.arrayContaining(['member', 'product', 'coupon', 'g1']));
    expect(ids).not.toContain('orders');
    expect(ids).not.toContain('order_item');
    expect(ids).not.toContain('g2');
  });

  it('(7) 영역 선택에 숨은 소속은 들지 않는다', () => {
    const s = setup();
    s.collapse();
    s.drag({ x: -100, y: -100 }, { x: 1300, y: 900 });
    const ids = s.ui.selection.ids();
    expect(ids).toEqual(expect.arrayContaining(['member', 'product', 'coupon']));
    expect(ids).not.toContain('orders');
    expect(ids).not.toContain('order_item');
  });

  it('(8) 내용 경계는 그려진 요소의 합집합, 숨은 테이블·컬럼 사각형은 null', () => {
    const s = setup();
    const item = s.data.tables.rect(s.data.tables.indexOf('order_item'));
    s.collapse();
    const g2 = s.groupRect('g2');
    const b = s.data.bounds();
    expect((b?.y ?? 0) + (b?.h ?? 0)).toBe(g2.y + g2.h);
    expect(item.y + item.h - (g2.y + g2.h)).toBe(32);
    expect(tableOrColumnRect(s.data, 1, 'orders')).toBeNull();
    expect(tableOrColumnRect(s.data, 1, 'orders.id')).toBeNull();
    expect(cellRect(s.data, 1, 'orders', 'orders.id', 'name', false)).toBeNull();
  });

  it('제목 상자에 붙은 합친 선은 누르기 대상이 아니다(DE4)', () => {
    const s = setup();
    s.collapse();
    const ends = s.data.edgeEnds(s.data.edges.slotOf('r3'));
    const end = ends?.child.group === 'g1' ? ends.child : ends?.parent;
    expect(end?.group).toBe('g1');
    // 선 끝점에서 상자 밖으로 조금 떨어진 점(선 위)
    const x = (end?.x ?? 0) + (end?.side === 1 ? 6 : -6);
    expect(hitTest(s.index, x, end?.y ?? 0, 1)).toBeNull();
  });

  it('접힌 상자에는 놓아 넣지 않는다(DE5)', () => {
    const s = setup();
    s.collapse();
    const b = s.groupRect('g1');
    const coupon = s.data.tables.rect(s.data.tables.indexOf('coupon'));
    s.drag(
      { x: coupon.x + coupon.w / 2, y: coupon.y + 10 },
      { x: b.x + 60 - (coupon.x + coupon.w / 2), y: b.y + 20 - (coupon.y + 10) },
    );
    expect(s.store.getSchema().tables.find((t) => t.id === 'coupon')?.groupId).toBeUndefined();
  });
});

/** 접기 표시 가운데(월드) */
const chevron = (s: ReturnType<typeof setup>, zoom = 1) => {
  const b = s.groupRect('g1');
  const at = s.data.titleLayout(s.data.groups.indexOf('g1'), zoom);
  if (!at) throw new Error('no title');
  return { x: b.x + at.chevronX, y: b.y + at.centerY };
};

describe('AC-EDIT-004 삼각형 누름', () => {
  it('(1)(2)(5) 펼친 탭의 삼각형을 누르면 접고, 제목 상자 삼각형을 누르면 편다. 실행 취소 한 번에 펼친 상태', () => {
    const s = setup();
    const before = JSON.stringify(s.store.getSchema());
    const press = () => {
      const c = chevron(s);
      s.click(c.x, c.y);
    };
    press();
    expect(s.executed).toEqual(['updateGroup']);
    expect(s.collapsed('g1')).toBe(true);
    expect(s.ui.selection.ids()).toEqual([]);
    press();
    expect(s.executed).toEqual(['updateGroup', 'updateGroup']);
    expect('collapsed' in (s.store.getSchema().groups[0] ?? {})).toBe(false);
    expect(JSON.stringify(s.store.getSchema())).toBe(before);
    // (5) 접고 실행 취소 한 번
    press();
    expect(s.store.undo()).toBeTruthy();
    expect(s.collapsed('g1')).toBeUndefined();
  });

  it('영역 탭에서 접은 그룹을 같은 삼각형으로 다시 편다("전체" 탭의 값과 따로)', () => {
    const s = setup();
    const area = { id: 'fold', name: '접기', tableIds: ['orders', 'order_item'] };
    s.store.execute({ type: 'addSubjectArea', subjectArea: area });
    const view = { names: 'logical', notation: 'ie', subjectAreaId: 'fold' } as const;
    expect(s.store.execute({ type: 'setView', view }).ok).toBe(true);
    const folded = (): boolean => s.data.isFolded(s.data.groups.indexOf('g1'));
    for (const want of [true, false, true]) {
      const c = chevron(s);
      s.click(c.x, c.y);
      expect(folded()).toBe(want);
    }
    expect(s.collapsed('g1')).toBeUndefined();
  });

  it('축소해도 접힌 그룹의 접기 표시를 눌러 펼 수 있고, 커진 상자 끝을 누르면 그룹을 고른다', () => {
    const s = setup();
    s.collapse();
    s.executed.length = 0;
    const zoom = 0.1;
    const view = { x: -1000, y: -1000, zoom };
    const ui = createInteraction(
      {
        store: s.store,
        data: s.data,
        index: s.index,
        getViewport: () => view,
        setViewport: () => undefined,
        invalidate: () => undefined,
        size: () => ({ width: 1600, height: 1200 }),
      },
      { marqueeMode: 'intersect' },
    );
    const press = (x: number, y: number) => {
      const at = { x: (x - view.x) * zoom, y: (y - view.y) * zoom };
      const input: PointerInput = { id: 1, type: 'mouse', ...at, button: 0, shift: false };
      ui.pointerDown(input);
      ui.pointerUp(input);
    };
    const b = s.groupRect('g1');
    const plate = s.data.titleLayout(s.data.groups.indexOf('g1'), zoom)?.plate;
    if (!plate) throw new Error('no title');
    expect(plate.x).toBeLessThan(0);
    // 상자 밖이지만 커진 상자 안인 오른쪽 끝
    press(b.x + plate.x + plate.w - 20, b.y + 20);
    expect(ui.selection.ids()).toEqual(['g1']);
    expect(s.executed).toEqual([]);
    const c = chevron(s, zoom);
    press(c.x, c.y);
    expect(s.executed).toEqual(['updateGroup']);
    expect(s.collapsed('g1')).toBeUndefined();
  });

  it('(6) 읽기 전용이면 삼각형을 눌러도 모델 변화 없음', () => {
    const s = setup(true);
    const before = JSON.stringify(s.store.getSchema());
    const c = chevron(s);
    s.click(c.x, c.y);
    expect(s.executed).toEqual([]);
    expect(JSON.stringify(s.store.getSchema())).toBe(before);
  });
});
