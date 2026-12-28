// React 제어 모드 데모의 부모 상태(REQ-SITE-009, AC-SITE-009): 편집마다 새 스키마를 받고, Reset은 처음 스키마로 되돌린다.
import { describe, expect, it } from 'vitest';
import { controlledReducer, initControlled, noteTable } from '../src/demos/react-state';
import { loadSampleSchema } from '../src/demos/sample-schema';

describe('table added by the host buttons', () => {
  it('is a one-column table whose id follows the counter', () => {
    expect(noteTable(2)).toEqual({
      id: 'note_2',
      physicalName: 'note_2',
      columns: [
        {
          id: 'note_2.id',
          physicalName: 'id',
          dataType: 'BIGINT',
          nullable: false,
          primaryKey: true,
        },
      ],
    });
  });
});

describe('controlled ErdEditor parent state', () => {
  const initial = loadSampleSchema('en');
  const edited = { ...initial, tables: initial.tables.slice(0, 3) };

  it('starts from the initial schema with no changes', () => {
    expect(initControlled(initial)).toEqual({ schema: initial, changes: 0 });
  });

  it('stores each schema the editor reports and counts the changes', () => {
    const once = controlledReducer(initControlled(initial), { type: 'change', schema: edited });
    expect(once.schema).toBe(edited);
    expect(once.changes).toBe(1);
    const twice = controlledReducer(once, { type: 'change', schema: initial });
    expect(twice.changes).toBe(2);
  });

  it('reset puts the given schema back and clears the count', () => {
    const changed = controlledReducer(initControlled(initial), { type: 'change', schema: edited });
    const reset = controlledReducer(changed, { type: 'reset', schema: initial });
    expect(reset).toEqual({ schema: initial, changes: 0 });
    // 새 참조가 아니라 처음 객체 그대로다: ErdEditor는 schema 참조가 바뀌면 load로 교체한다
    expect(reset.schema).toBe(initial);
  });
});
