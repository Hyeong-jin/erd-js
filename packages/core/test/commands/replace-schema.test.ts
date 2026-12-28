// 스키마 통째 바꾸기 명령 replaceSchema. load와 달리 실행 취소 기록을 지우지 않고 한 단계로 남는다.
import { describe, expect, it } from 'vitest';
import type { Schema } from '../../src/model/types.js';
import { createStore } from '../../src/model/store.js';
import { a0 } from '../support/area-schema.js';

const without = (s: Schema, id: string): Schema => ({
  ...s,
  tables: s.tables.filter((t) => t.id !== id),
  relationships: s.relationships.filter((r) => r.parentTableId !== id && r.childTableId !== id),
  subjectAreas: s.subjectAreas.map((a) => {
    const positions = Object.fromEntries(
      Object.entries(a.positions ?? {}).filter(([key]) => key !== id),
    );
    return { ...a, tableIds: a.tableIds.filter((t) => t !== id), positions };
  }),
});

describe('replaceSchema', () => {
  it('바뀐 것만 알리고, 실행 취소 한 번으로 돌아오며, 앞의 기록도 남는다', () => {
    const store = createStore(a0());
    const first = store.getSchema();
    store.execute({ type: 'updateTable', tableId: 'member', set: { comment: '앞의 편집' } });
    const before = store.getSchema();
    const next = structuredClone(without(before, 'orders'));
    const member = next.tables.find((t) => t.id === 'member');
    if (member) member.logicalName = '고객';
    const result = store.execute({ type: 'replaceSchema', schema: next });
    expect(result.ok && result.event?.cause).toBe('command');
    const after = store.getSchema();
    expect(after.tables.map((t) => t.id)).toEqual(next.tables.map((t) => t.id));
    expect(after.tables.find((t) => t.id === 'member')?.logicalName).toBe('고객');
    // 그대로인 테이블은 같은 객체다(엔진이 바뀐 부분만 다시 그린다)
    const same = (s: Schema) => s.tables.find((t) => t.id === 'order_item');
    if (same(next)) expect(same(after)).toBe(same(before));
    store.undo();
    expect(store.getSchema()).toEqual(before);
    store.undo();
    expect(store.getSchema()).toEqual(first);
    store.redo();
    store.redo();
    expect(store.getSchema()).toEqual(after);
  });

  it('같은 내용이면 기록이 없고, 읽을 수 없는 값이면 거부한다', () => {
    const store = createStore(a0());
    const same = store.execute({ type: 'replaceSchema', schema: structuredClone(a0()) });
    expect(same.ok).toBe(true);
    expect(store.canUndo()).toBe(false);
    const before = store.getSchema();
    const bad = store.execute({ type: 'replaceSchema', schema: { tables: 1 } as never });
    expect(bad.ok ? '' : bad.reason.code).toBe('INVALID_VALUE');
    expect(store.getSchema()).toBe(before);
  });

  it('보고 있는 탭을 지키고, 그 영역이 없어지면 "전체"로 간다', () => {
    const start = a0();
    const area = start.subjectAreas[0]?.id;
    const other = start.subjectAreas[1]?.id;
    if (area === undefined || other === undefined) throw new Error('need two areas');
    const at = (s: Schema, id: string): Schema => ({
      ...s,
      view: { names: 'logical', notation: 'ie', ...s.view, subjectAreaId: id },
    });
    const store = createStore(at(start, area));
    store.execute({ type: 'replaceSchema', schema: at(start, other) });
    expect(store.getSchema().view?.subjectAreaId).toBe(area);
    const gone = { ...start, subjectAreas: start.subjectAreas.filter((a) => a.id !== area) };
    store.execute({ type: 'replaceSchema', schema: at(gone, area) });
    expect(store.getSchema().view?.subjectAreaId).toBeUndefined();
    store.undo();
    expect(store.getSchema().subjectAreas).toEqual(start.subjectAreas);
  });
});
