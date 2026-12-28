// SPEC-AREA-001 M2 AC-AREA-008 — 넣기 규칙(REQ-AREA-008, design.md §3.3 A4·C6).
// 내부 넣기 동작(insertIntoAreaCommand)이 만든 명령 하나를 저장소에 실행해 본다. 단계는 commandSteps로만 잰다.
// 자리 복사(A4): 새로 드는 테이블마다 positions[id] = 바탕 자리(있을 때만). 한 단계(C6): 관계 한 끝이 넣는 집합 안이면 다른 끝도, 자기 참조는 없음, 한 번만.
import { describe, expect, it } from 'vitest';
import { insertIntoAreaCommand } from '../../src/editor/area-membership.js';
import { createStore } from '../../src/model/store.js';
import type { Schema, SubjectArea } from '../../src/model/types.js';
import { a0Plus, a0Self, recordChanges } from '../support/area-schema.js';

const areaOf = (s: Schema, id: string): SubjectArea =>
  s.subjectAreas.find((a) => a.id === id) as SubjectArea;

function insert(
  schema: Schema,
  areaId: string,
  tableIds: string[],
  neighbours = false,
): { schema: Schema; steps: number; command: unknown } {
  const store = createStore(schema);
  const changes = recordChanges((listener) => store.subscribe(listener));
  const command = insertIntoAreaCommand(store.getSchema(), areaId, tableIds, { neighbours });
  if (command !== null) expect(store.execute(command).ok).toBe(true);
  return { schema: store.getSchema(), steps: changes.commandSteps(), command };
}

describe('AC-AREA-008 넣기 규칙', () => {
  it('(1) a2에 orders: 소속이 되고 탭 자리 = 바탕 자리 (300,0), 한 단계', () => {
    const r = insert(a0Plus(), 'a2', ['orders']);
    const a2 = areaOf(r.schema, 'a2');
    expect(a2.tableIds).toEqual(['member', 'orders']);
    expect(a2.positions).toEqual({ orders: { x: 300, y: 0 } });
    expect(r.steps).toBe(1);
  });

  it('(2) 한 단계 선택: orders와 부모·자식 order_item·coupon이 새로 들고, 이미 소속인 member는 그대로', () => {
    const r = insert(a0Plus(), 'a2', ['orders'], true);
    const a2 = areaOf(r.schema, 'a2');
    expect([...a2.tableIds].sort()).toEqual(['coupon', 'member', 'order_item', 'orders']);
    expect(a2.positions).toEqual({
      orders: { x: 300, y: 0 },
      order_item: { x: 600, y: 0 },
      coupon: { x: 300, y: 300 },
    });
    expect(Object.hasOwn(a2.positions ?? {}, 'member')).toBe(false);
    expect(r.steps).toBe(1);
  });

  it('(3) 바탕 자리 없는 t9를 a2에 넣으면 소속만, positions에 t9 키 없음', () => {
    const r = insert(a0Plus(), 'a2', ['t9']);
    const a2 = areaOf(r.schema, 'a2');
    expect(a2.tableIds).toContain('t9');
    expect(Object.hasOwn(a2.positions ?? {}, 't9')).toBe(false);
    expect(r.steps).toBe(1);
  });

  it('(4) 이미 소속인 orders를 a1에 다시 넣으면 명령이 없다', () => {
    const r = insert(a0Plus(), 'a1', ['orders']);
    expect(r.command).toBeNull();
    expect(r.steps).toBe(0);
    expect(areaOf(r.schema, 'a1')).toEqual(areaOf(a0Plus(), 'a1'));
  });

  it('(5) A0s에서 a2에 coupon을 한 단계로 넣으면 coupon과 orders만(자기 참조 r5는 더할 테이블이 없음)', () => {
    const r = insert(a0Self(), 'a2', ['coupon'], true);
    const a2 = areaOf(r.schema, 'a2');
    expect([...a2.tableIds].sort()).toEqual(['coupon', 'member', 'orders']);
    expect(r.steps).toBe(1);
  });
});
