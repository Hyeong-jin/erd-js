import { describe, expect, it } from 'vitest';
import { createInteraction, type PointerInput } from '../../src/interaction/controller.js';
import { createStore } from '../../src/model/store.js';
import { createRenderData } from '../../src/render/render-data/index.js';
import { GROUP_FLAG_DROP_TARGET } from '../../src/render/render-data/tables.js';
import { createSpatialIndex } from '../../src/render/spatial-index/index.js';
import { syncStore } from '../../src/render/store-sync.js';
import { groupSchema } from '../support/group-schema.js';

// SPEC-EDIT-001 M2 놓아 넣기(REQ-EDIT-006·007, acceptance.md AC-EDIT-006 (3)~(11), AC-EDIT-007 놓기 강조 비트).
// 테이블에서 시작한 포인터 끌기를 놓을 때 포인터가 다른 그룹 상자 안이면 끈 테이블 모두가 그 그룹에 든다(위치 변경과 같은 실행 취소 단계).
// 화면 상태 x = y = −100, 배율 1이라 화면 좌표 = 월드 좌표 + 100이다.

function setup() {
  const store = createStore(groupSchema());
  const data = createRenderData(store.getSchema());
  const index = createSpatialIndex(data);
  const viewport = { x: -100, y: -100, zoom: 1 };
  syncStore(store, data, () => undefined);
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
    { marqueeMode: 'intersect' },
  );
  store.subscribe(() => ui.pruneSelection());
  const p = (x: number, y: number, shift = false): PointerInput => ({
    id: 1,
    type: 'mouse',
    x: x + 100,
    y: y + 100,
    button: 0,
    shift,
  });
  const tableRect = (id: string) => data.tables.rect(data.tables.indexOf(id));
  const groupRect = (id: string) => data.groups.rect(data.groups.indexOf(id));
  /** 테이블 머리 가운데(월드) */
  const head = (id: string) => {
    const r = tableRect(id);
    return { x: r.x + r.w / 2, y: r.y + 10 };
  };
  /** 그룹 상자 가운데(월드) */
  const center = (id: string) => {
    const r = groupRect(id);
    return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
  };
  const groupOf = (id: string) => store.getSchema().tables.find((t) => t.id === id)?.groupId;
  const position = (id: string) => store.getSchema().tables.find((t) => t.id === id)?.position;
  /** from에서 눌러 to로 끈다(놓지 않음). 중간 점 하나를 거친다 */
  const press = (from: { x: number; y: number }, to: { x: number; y: number }, shift = false) => {
    ui.pointerDown(p(from.x, from.y, shift));
    ui.pointerMove(p((from.x + to.x) / 2, (from.y + to.y) / 2, shift));
    ui.pointerMove(p(to.x, to.y, shift));
  };
  const drag = (from: { x: number; y: number }, to: { x: number; y: number }) => {
    press(from, to);
    ui.pointerUp(p(to.x, to.y));
  };
  const dropBit = (id: string) =>
    ((data.groups.flags.array[data.groups.indexOf(id)] as number) & GROUP_FLAG_DROP_TARGET) !== 0;
  /** 실행 취소 단계 수(모두 되돌려 세고 다시 실행해 원래대로 둔다) */
  const undoDepth = () => {
    let n = 0;
    while (store.undo()) n++;
    for (let i = 0; i < n; i++) store.redo();
    return n;
  };
  const depth = undoDepth();
  return {
    store,
    data,
    ui,
    p,
    head,
    center,
    groupRect,
    groupOf,
    position,
    press,
    drag,
    dropBit,
    undoDepth,
    depth,
  };
}

describe('SPEC-EDIT-001 M2 놓아 넣기 (REQ-EDIT-006)', () => {
  it('AC-EDIT-006 (1)(10) 다른 그룹 상자에 놓으면 위치·소속이 실행 취소 한 단계, undo·redo가 함께', () => {
    const s = setup();
    const before = { ...s.position('coupon') };
    s.drag(s.head('coupon'), s.center('g2'));
    expect(s.groupOf('coupon')).toBe('g2');
    expect(s.position('coupon')).not.toEqual(before);
    expect(s.undoDepth()).toBe(s.depth + 1);
    expect(s.store.undo()).toBeTruthy();
    expect(s.groupOf('coupon')).toBeUndefined();
    expect(s.position('coupon')).toEqual(before);
    expect(s.store.redo()).toBeTruthy();
    expect(s.groupOf('coupon')).toBe('g2');
    expect(s.position('coupon')).not.toEqual(before);
  });

  it('AC-EDIT-006 (2) 다른 그룹의 소속을 끌어 놓으면 그 그룹으로 옮긴다', () => {
    const s = setup();
    s.drag(s.head('orders'), s.center('g2'));
    expect(s.groupOf('orders')).toBe('g2');
  });

  it('AC-EDIT-006 (3) 자기 그룹 상자 안에 놓으면 소속 그대로, 위치만', () => {
    const s = setup();
    const r = s.groupRect('g1');
    const from = s.head('order_item');
    // 자기 상자 안 왼쪽 위 쪽(상자가 끄는 동안 늘어나도 여전히 안)
    s.drag(from, { x: from.x - 20, y: from.y - 40 });
    expect(r.w).toBeGreaterThan(0);
    expect(s.groupOf('order_item')).toBe('g1');
    expect(s.position('order_item')).toEqual({ x: 380, y: 280 });
    expect(s.undoDepth()).toBe(s.depth + 1);
  });

  it('AC-EDIT-006 (4) 어느 상자에도 들지 않는 곳에 놓으면 소속 변화 없음', () => {
    const s = setup();
    s.drag(s.head('coupon'), { x: -300, y: 600 });
    expect(s.groupOf('coupon')).toBeUndefined();
    expect(s.undoDepth()).toBe(s.depth + 1);
  });

  it('AC-EDIT-006 (5) 끌다 Escape면 위치·소속 모두 그대로, 강조도 꺼짐', () => {
    const s = setup();
    const before = { ...s.position('coupon') };
    s.press(s.head('coupon'), s.center('g2'));
    expect(s.dropBit('g2')).toBe(true);
    s.ui.keyDown('Escape');
    expect(s.dropBit('g2')).toBe(false);
    s.ui.pointerUp(s.p(s.center('g2').x, s.center('g2').y));
    expect(s.groupOf('coupon')).toBeUndefined();
    expect(s.position('coupon')).toEqual(before);
    expect(s.undoDepth()).toBe(s.depth);
  });

  it('AC-EDIT-006 (6) 그룹 상자를 끌어 다른 상자에 놓으면 소속 전체가 옮겨질 뿐 소속 변화 없음', () => {
    const s = setup();
    const r = s.groupRect('g1');
    const before = s.position('orders');
    // 테이블 밖 상자 왼쪽 띠(x = 상자 왼쪽 + 8)
    s.drag({ x: r.x + 8, y: r.y + r.h / 2 }, s.center('g2'));
    expect(s.position('orders')).not.toEqual(before);
    expect(s.groupOf('orders')).toBe('g1');
    expect(s.groupOf('order_item')).toBe('g1');
    expect(s.groupOf('product')).toBe('g2');
  });

  it('AC-EDIT-006 (7) 방향키로 옮겨서는 소속이 바뀌지 않는다', () => {
    const s = setup();
    const c = s.head('coupon');
    s.ui.pointerDown(s.p(c.x, c.y));
    s.ui.pointerUp(s.p(c.x, c.y));
    for (let k = 0; k < 85; k++) s.ui.keyDown({ key: 'ArrowRight', shift: true });
    s.ui.keyUp('ArrowRight');
    // 이동 키가 아닌 키가 방향키 이동(실행 취소 한 단위)을 확정한다
    s.ui.keyDown('Escape');
    expect(s.position('coupon')?.x).toBeGreaterThan(800);
    expect(s.groupOf('coupon')).toBeUndefined();
  });

  it('AC-EDIT-006 (8) 접힌 그룹에는 넣지 않는다', () => {
    const s = setup();
    const target = s.center('g2');
    s.store.execute({ type: 'updateGroup', groupId: 'g2', set: { collapsed: true } });
    s.drag(s.head('coupon'), target);
    expect(s.groupOf('coupon')).toBeUndefined();
  });

  it('AC-EDIT-006 (9) 겹친 두 상자에서는 그리기 순서로 나중 그룹(g2)', () => {
    const s = setup();
    // product를 order_item 오른쪽 아래와 겹치게 옮겨 g2 상자가 g1 상자와 겹치게 한다
    s.store.execute({
      type: 'updateTable',
      tableId: 'product',
      set: { position: { x: 560, y: 380 } },
    });
    const a = s.groupRect('g1');
    const b = s.groupRect('g2');
    const x = (Math.max(a.x, b.x) + Math.min(a.x + a.w, b.x + b.w)) / 2;
    const y = (Math.max(a.y, b.y) + Math.min(a.y + a.h, b.y + b.h)) / 2;
    expect(x).toBeGreaterThan(Math.max(a.x, b.x));
    s.drag(s.head('coupon'), { x, y });
    expect(s.groupOf('coupon')).toBe('g2');
  });

  it('AC-EDIT-006 (11) 여러 테이블을 함께 끌어 놓으면 모두 그 그룹에', () => {
    const s = setup();
    const m = s.head('member');
    s.ui.pointerDown(s.p(m.x, m.y));
    s.ui.pointerUp(s.p(m.x, m.y));
    const c = s.head('coupon');
    s.ui.pointerDown(s.p(c.x, c.y, true));
    s.ui.pointerUp(s.p(c.x, c.y, true));
    s.drag(c, s.center('g2'));
    expect(s.groupOf('member')).toBe('g2');
    expect(s.groupOf('coupon')).toBe('g2');
    expect(s.undoDepth()).toBe(s.depth + 1);
  });
});

describe('SPEC-EDIT-001 M2 놓기 강조 비트 (REQ-EDIT-007)', () => {
  it('AC-EDIT-007 (1)~(3) 끄는 동안 놓을 그룹만 켜지고, 밖으로 나가거나 놓으면 꺼진다', () => {
    const s = setup();
    const target = s.center('g2');
    s.press(s.head('coupon'), target);
    expect(s.dropBit('g2')).toBe(true);
    expect(s.dropBit('g1')).toBe(false);
    s.ui.pointerMove(s.p(-300, 600));
    expect(s.dropBit('g2')).toBe(false);
    s.ui.pointerMove(s.p(target.x, target.y));
    expect(s.dropBit('g2')).toBe(true);
    s.ui.pointerUp(s.p(target.x, target.y));
    expect(s.dropBit('g2')).toBe(false);
    expect(s.dropBit('g1')).toBe(false);
  });

  it('AC-EDIT-007 (4) 자기 그룹 상자 안에서 끌면 어느 그룹도 강조되지 않는다', () => {
    const s = setup();
    const from = s.head('order_item');
    s.press(from, { x: from.x - 20, y: from.y - 40 });
    expect(s.dropBit('g1')).toBe(false);
    expect(s.dropBit('g2')).toBe(false);
    s.ui.pointerUp(s.p(from.x - 20, from.y - 40));
  });

  it('놓기 강조는 선택 비트와 함께 있어도 그룹 다시 쓰기(refreshGroup)에 지워지지 않는다', () => {
    const s = setup();
    s.press(s.head('coupon'), s.center('g2'));
    // 끄는 동안 g2 상자를 다시 쓰게 하는 모델 변경(이름)
    s.store.execute({ type: 'updateGroup', groupId: 'g2', set: { name: '상품들' } });
    expect(s.dropBit('g2')).toBe(true);
    s.ui.keyDown('Escape');
    expect(s.dropBit('g2')).toBe(false);
  });
});
