// SPEC-AREA-001 M2 자리 읽기 한 곳(REQ-AREA-005, design.md §3.2)과 그룹·접힌 그룹·경로 핀(REQ-AREA-011, design.md §5.4).
// 엔진 없는 그리기 데이터(저장소 + createRenderData + syncStore)로 본다. 화면·미니맵 칸은 e2e/area-layout.spec.ts가 맡는다.
// 실행 취소 단계는 저장소 `change` 알림 중 cause 'command'의 수(commandSteps)로만 잰다.
import { describe, expect, it } from 'vitest';
import { createClipboardFragment } from '../../src/clipboard/fragment.js';
import { startDrag } from '../../src/interaction/drag.js';
import { tablesToDrag } from '../../src/interaction/group-move.js';
import { createStore, setActiveSubjectArea } from '../../src/model/store.js';
import type { RelationshipRoute, Schema, SubjectArea } from '../../src/model/types.js';
import { isHidden } from '../../src/render/render-data/field.js';
import { createRenderData, type RenderData } from '../../src/render/render-data/index.js';
import type { Rect } from '../../src/render/render-data/tables.js';
import { syncStore } from '../../src/render/store-sync.js';
import { a0, a0Groups, a0Plus, recordChanges } from '../support/area-schema.js';

/** 탭 'a1'(활성 주제 영역)로 연 스키마 */
const inTab = (s: Schema, area = 'a1'): Schema => ({
  ...s,
  view: { names: 'logical', notation: 'ie', subjectAreaId: area },
});
const mount = (schema: Schema) => {
  const store = createStore(schema);
  const data = createRenderData(store.getSchema());
  syncStore(store, data, () => undefined);
  const changes = recordChanges((listener) => store.subscribe(listener));
  return { store, data, changes };
};
const rectOf = (data: RenderData, id: string): Rect => data.tables.rect(data.tables.indexOf(id));
const groupRectOf = (data: RenderData, id: string): Rect =>
  data.groups.rect(data.groups.indexOf(id));
const tableHidden = (data: RenderData, id: string): boolean =>
  isHidden(data.tables.flags.array[data.tables.indexOf(id)] as number);
const groupHidden = (data: RenderData, id: string): boolean =>
  isHidden(data.groups.flags.array[data.groups.indexOf(id)] as number);
const areaOf = (s: Schema, id: string): SubjectArea =>
  s.subjectAreas.find((a) => a.id === id) as SubjectArea;
/** 관계의 그려진 선분(숨김 칸 제외) */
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

describe('AC-AREA-005 자리 읽기 한 곳 (그리기 데이터·조각)', () => {
  it('(가) 탭 a1에서 orders 사각형 왼쪽 위는 탭 자리 (40,40)이고, 내용 범위는 소속 상자만 담는다', () => {
    const { data } = mount(inTab(a0()));
    const orders = rectOf(data, 'orders');
    const item = rectOf(data, 'order_item');
    expect([orders.x, orders.y]).toEqual([40, 40]);
    expect([item.x, item.y]).toEqual([40, 260]);
    const b = data.bounds();
    expect(b).not.toBeNull();
    const box = b as Rect;
    // 두 소속 상자를 모두 담는다
    for (const r of [orders, item]) {
      expect(box.x).toBeLessThanOrEqual(r.x);
      expect(box.y).toBeLessThanOrEqual(r.y);
      expect(box.x + box.w).toBeGreaterThanOrEqual(r.x + r.w);
      expect(box.y + box.h).toBeGreaterThanOrEqual(r.y + r.h);
    }
    // member(0,0)를 담지 않는다: 왼쪽 위는 orders 탭 자리
    expect([box.x, box.y]).toEqual([40, 40]);
  });

  it('(가) 내용 범위 = orders·order_item 상자와 두 바깥 표시 사각형의 합 (M3, design.md §5.1 R11)', () => {
    const { data } = mount(inTab(a0()));
    const marks = ['orders', 'order_item'].map((id) => data.outsideMarker(id));
    expect(marks.map((m) => m?.text)).toEqual(['바깥 관계 2', '바깥 관계 1']);
    // 표시 자리: 상자 오른쪽 끝 + 6, 머리줄 띠 안
    for (const [k, id] of ['orders', 'order_item'].entries()) {
      const r = rectOf(data, id);
      const m = marks[k]?.rect as Rect;
      expect(m.x).toBe(r.x + r.w + 6);
      expect(m.y).toBe(r.y);
      expect(m.w).toBeGreaterThan(0);
    }
    const rects = [
      rectOf(data, 'orders'),
      rectOf(data, 'order_item'),
      ...marks.map((m) => m?.rect as Rect),
    ];
    const minX = Math.min(...rects.map((r) => r.x));
    const minY = Math.min(...rects.map((r) => r.y));
    const maxX = Math.max(...rects.map((r) => r.x + r.w));
    const maxY = Math.max(...rects.map((r) => r.y + r.h));
    expect(data.bounds()).toEqual({ x: minX, y: minY, w: maxX - minX, h: maxY - minY });
    // "전체" 탭에는 표시가 없다
    const all = mount(a0()).data;
    expect(all.outsideMarker('orders')).toBeNull();
  });

  it('(가) orders만 고른 조각의 기준점(topLeft)은 탭 자리 (40,40)', () => {
    const fragment = createClipboardFragment(inTab(a0()), ['orders']);
    const envelope = JSON.parse(fragment.json) as { anchor: { x: number; y: number } };
    expect(envelope.anchor).toEqual({ x: 40, y: 40 });
  });

  it('(나) 바탕 자리 없는 t9는 x 0, y = coupon 상자 아래 끝 + 80이고 "전체" 탭 값과 같다', () => {
    const all = mount(a0Plus()).data;
    const tab = mount(inTab(a0Plus())).data;
    const coupon = rectOf(all, 'coupon');
    const expected = [0, coupon.y + coupon.h + 80];
    const t9All = rectOf(all, 't9');
    const t9Tab = rectOf(tab, 't9');
    expect([t9All.x, t9All.y]).toEqual(expected);
    expect([t9Tab.x, t9Tab.y]).toEqual(expected);
    expect(tableHidden(tab, 't9')).toBe(false);
  });

  it('탭 자리만 바뀌는 명령(updateSubjectArea positions)은 그 테이블을 옮기고 바탕 자리는 그대로다', () => {
    const { store, data, changes } = mount(inTab(a0()));
    const r = store.execute({
      type: 'updateSubjectArea',
      subjectAreaId: 'a1',
      set: { positions: { orders: { x: 140, y: 40 }, order_item: { x: 40, y: 260 } } },
    });
    expect(r.ok).toBe(true);
    expect([rectOf(data, 'orders').x, rectOf(data, 'orders').y]).toEqual([140, 40]);
    expect(store.getSchema().tables.find((t) => t.id === 'orders')?.position).toEqual({
      x: 300,
      y: 0,
    });
    expect(changes.commandSteps()).toBe(1);
    // 실행 취소로 탭 자리가 돌아오면 그림도 돌아온다
    store.undo();
    expect([rectOf(data, 'orders').x, rectOf(data, 'orders').y]).toEqual([40, 40]);
  });

  it('탭을 "전체"로 바꾸면 바탕 자리로 그린다', () => {
    const { store, data } = mount(inTab(a0()));
    expect(setActiveSubjectArea(store, undefined)).not.toBeNull();
    expect([rectOf(data, 'orders').x, rectOf(data, 'orders').y]).toEqual([300, 0]);
    // 다시 탭으로 오면 탭 자리
    setActiveSubjectArea(store, 'a1');
    expect([rectOf(data, 'orders').x, rectOf(data, 'orders').y]).toEqual([40, 40]);
  });
});

describe('AC-AREA-011 그룹·접힌 그룹·경로 핀 (그리기 데이터)', () => {
  it('(1) g1 상자는 orders의 탭 자리 상자만 감싸고, 보이는 소속이 없는 g2는 그리지 않는다', () => {
    const all = mount(a0Groups()).data;
    const tab = mount(inTab(a0Groups())).data;
    // 그룹 상자 여백은 "전체" 탭 상자에서 잰다(왼쪽·위 = member(0,0) 기준, 오른쪽 = orders 오른쪽 끝 기준)
    const gAll = groupRectOf(all, 'g1');
    const ordersAll = rectOf(all, 'orders');
    const left = 0 - gAll.x;
    const top = 0 - gAll.y;
    const right = gAll.x + gAll.w - (ordersAll.x + ordersAll.w);
    const orders = rectOf(tab, 'orders');
    const g1 = groupRectOf(tab, 'g1');
    expect([orders.x, orders.y]).toEqual([40, 40]);
    expect(g1.x).toBe(orders.x - left);
    expect(g1.y).toBe(orders.y - top);
    expect(g1.x + g1.w).toBe(orders.x + orders.w + right);
    expect(groupHidden(tab, 'g1')).toBe(false);
    expect(groupHidden(tab, 'g2')).toBe(true);
  });

  it('(2) 탭에서 g1을 (+50,0) 끌면 보이는 소속 orders의 탭 자리만 (90,40)이 되고 member 바탕 자리는 그대로, 한 단계', () => {
    const { store, data, changes } = mount(inTab(a0Groups()));
    const ids = tablesToDrag(store.getSchema(), [{ kind: 'group', id: 'g1' }]);
    expect(ids).toEqual(['orders']);
    const session = startDrag(store, data, ids);
    session.moveBy(50, 0);
    const result = session.commit();
    expect(result?.ok).toBe(true);
    const s = store.getSchema();
    expect(areaOf(s, 'a1').positions?.['orders']).toEqual({ x: 90, y: 40 });
    expect(s.tables.find((t) => t.id === 'member')?.position).toEqual({ x: 0, y: 0 });
    expect(s.tables.find((t) => t.id === 'orders')?.position).toEqual({ x: 300, y: 0 });
    expect(changes.commandSteps()).toBe(1);
    expect([rectOf(data, 'orders').x, rectOf(data, 'orders').y]).toEqual([90, 40]);
  });

  it('"전체" 탭의 그룹 끌기는 지금처럼 소속 모두(바탕 자리)', () => {
    const s = a0Groups();
    expect(tablesToDrag(s, [{ kind: 'group', id: 'g1' }])).toEqual(['member', 'orders']);
  });

  it('(3) order_item 탭 자리를 orders 왼쪽(−400,40)에 두면 r2 핀이 맞지 않아 자동 경로와 같다', () => {
    // r2에 orders 오른쪽 변으로 고정된 경로 핀(acceptance.md AC-AREA-011 Given)
    const pin: RelationshipRoute = { parentSide: 'right' };
    const scene = (pinned: boolean): Schema => {
      const s = inTab(a0Groups());
      areaOf(s, 'a1').positions = { orders: { x: 40, y: 40 }, order_item: { x: -400, y: 40 } };
      if (pinned) {
        s.relationships = s.relationships.map((r) => (r.id === 'r2' ? { ...r, route: pin } : r));
      }
      return s;
    };
    const pinned = mount(scene(true)).data;
    const auto = mount(scene(false)).data;
    expect(segmentsOf(pinned, 'r2').length).toBeGreaterThan(0);
    expect(segmentsOf(pinned, 'r2')).toEqual(segmentsOf(auto, 'r2'));
    // 선은 탭 자리로 놓인 두 상자 사이를 지난다: orders 왼쪽 변(x 40)에서 나가 order_item 오른쪽 변에 닿는다
    const item = rectOf(pinned, 'order_item');
    const xs = segmentsOf(pinned, 'r2').flatMap((s) => [s[0] as number, s[2] as number]);
    expect(Math.max(...xs)).toBe(40);
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(item.x + item.w);
  });

  it('(4) 탭에서 g1을 접으면 제목 상자 왼쪽 위 = orders 탭 자리로 잰 제목 띠 왼쪽 위(펼친 상자보다 32 위), 제목 개수 1, 그린 선은 r2 하나', () => {
    const { store, data } = mount(inTab(a0Groups()));
    const open = groupRectOf(data, 'g1');
    store.execute({ type: 'updateGroup', groupId: 'g1', set: { collapsed: true } });
    const title = groupRectOf(data, 'g1');
    expect([title.x, title.y]).toEqual([open.x, open.y - 32]);
    expect(data.groupTitle(data.groups.indexOf('g1'))).toBe('g1 · 1');
    expect(segmentsOf(data, 'r2').length).toBeGreaterThan(0);
    for (const id of ['r1', 'r3', 'r4']) expect(segmentsOf(data, id), id).toEqual([]);
    // 접힌 그룹 안에 숨은 orders는 표시가 없고(그 바깥 관계도 세지 않음), order_item에는 "바깥 관계 1"(r3) (M3, design.md §5.4)
    expect(data.outsideMarker('orders')).toBeNull();
    expect(data.outsideMarker('order_item')?.text).toBe('바깥 관계 1');
    // 펼친 상자는 orders 탭 자리(40,40) 가까이다(바탕 자리 300이면 여기가 깨진다)
    expect(open.x).toBeGreaterThan(0);
    expect(open.x).toBeLessThan(40);
  });
});
