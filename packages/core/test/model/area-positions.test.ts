// SPEC-AREA-001 M1 AC-AREA-001 — 주제 영역 탭 자리 SubjectArea.positions(REQ-AREA-001, design.md §2.1).
// 불변식: positions의 모든 키는 tableIds 안. 테이블이 영역이나 모델에서 빠지면 그 키도 같은 단계에서 빠진다.
import { describe, expect, it } from 'vitest';
import { parseJsonSchema, serializeJsonSchema } from '../../src/model/index.js';
import { createStore } from '../../src/model/store.js';
import type { SubjectArea } from '../../src/model/types.js';
import { a0, recordChanges } from '../support/area-schema.js';

const areaOf = (s: { subjectAreas: SubjectArea[] }, id: string): SubjectArea =>
  s.subjectAreas.find((a) => a.id === id) as SubjectArea;

describe('AC-AREA-001 탭 자리 모델', () => {
  it('(1) 소속이 아닌 테이블의 자리는 INVALID_VALUE로 거부하고 모델은 그대로다', () => {
    const store = createStore(a0());
    const before = store.getSchema();
    const r = store.execute({
      type: 'updateSubjectArea',
      subjectAreaId: 'a1',
      set: { positions: { orders: { x: 1, y: 2 }, member: { x: 0, y: 0 } } },
    });
    expect(r.ok ? 'ok' : r.reason.code).toBe('INVALID_VALUE');
    expect(store.getSchema()).toBe(before);
  });

  it('(2)(3) removeTable orders → a1에서 orders와 그 자리가 한 단계에 빠지고, undo로 (40,40)이 돌아온다', () => {
    const store = createStore(a0());
    const changes = recordChanges((l) => store.subscribe(l));
    expect(store.execute({ type: 'removeTable', tableId: 'orders' }).ok).toBe(true);
    const a1 = areaOf(store.getSchema(), 'a1');
    expect(a1.tableIds).toEqual(['order_item']);
    expect(Object.hasOwn(a1.positions ?? {}, 'orders')).toBe(false);
    expect(changes.commandSteps()).toBe(1);
    store.undo();
    expect(areaOf(store.getSchema(), 'a1').positions?.['orders']).toEqual({ x: 40, y: 40 });
  });

  it('(4) tableIds에서 빠지는 테이블의 자리는 같은 명령에서 빠진다', () => {
    const store = createStore(a0());
    const r = store.execute({
      type: 'updateSubjectArea',
      subjectAreaId: 'a1',
      set: { tableIds: ['order_item'] },
    });
    expect(r.ok).toBe(true);
    expect(areaOf(store.getSchema(), 'a1').positions).toEqual({ order_item: { x: 40, y: 260 } });
  });

  it('(5) JSON 왕복이 깊게 같고, positions 키 차례는 tableIds 차례다', () => {
    const schema = a0();
    // 키 차례를 일부러 tableIds와 반대로 둔다
    areaOf(schema, 'a1').positions = { order_item: { x: 40, y: 260 }, orders: { x: 40, y: 40 } };
    const back = parseJsonSchema(serializeJsonSchema(schema));
    expect(back).toEqual(a0());
    expect(Object.keys(areaOf(back, 'a1').positions ?? {})).toEqual(['orders', 'order_item']);
  });

  it('빈 positions는 키 없음으로 정규화한다(바이트 동일성)', () => {
    const store = createStore(a0());
    store.execute({ type: 'updateSubjectArea', subjectAreaId: 'a1', set: { positions: {} } });
    expect(Object.hasOwn(areaOf(store.getSchema(), 'a1'), 'positions')).toBe(false);
    store.execute({ type: 'updateSubjectArea', subjectAreaId: 'a2', set: { tableIds: [] } });
    expect(Object.hasOwn(areaOf(store.getSchema(), 'a2'), 'positions')).toBe(false);
  });

  it('영역 추가도 소속이 아닌 테이블의 자리를 거부한다', () => {
    const store = createStore(a0());
    const r = store.execute({
      type: 'addSubjectArea',
      subjectArea: {
        id: 'a3',
        name: 'x',
        tableIds: ['member'],
        positions: { coupon: { x: 1, y: 1 } },
      },
    });
    expect(r.ok ? 'ok' : r.reason.code).toBe('INVALID_VALUE');
  });
});
