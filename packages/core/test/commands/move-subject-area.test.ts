// 주제 영역 차례 옮기기 명령 moveSubjectArea. 차례만 바뀌고 영역에 딸린 것(소속·탭 자리·물건·활성 탭)은 그대로다.
import { describe, expect, it } from 'vitest';
import { createStore } from '../../src/model/store.js';
import type { Schema } from '../../src/model/types.js';

const schema = (): Schema => ({
  version: 1,
  tables: [],
  relationships: [],
  groups: [],
  subjectAreas: ['a', 'b', 'c'].map((id) => ({ id, name: id.toUpperCase(), tableIds: [] })),
  canvasObjects: [{ id: 'note_1', kind: 'note', x: 0, y: 0, w: 120, h: 80, area: 'a' }],
  view: { names: 'both', notation: 'ie', subjectAreaId: 'a' },
});
const order = (s: Schema): string => s.subjectAreas.map((a) => a.id).join('');

describe('moveSubjectArea', () => {
  it('옮긴 뒤의 자리로 옮기고, 물건과 활성 탭은 그대로이며, 실행 취소 한 번으로 돌아온다', () => {
    const store = createStore(schema());
    const before = store.getSchema();
    expect(store.execute({ type: 'moveSubjectArea', subjectAreaId: 'a', index: 2 }).ok).toBe(true);
    const after = store.getSchema();
    expect(order(after)).toBe('bca');
    expect(after.canvasObjects).toEqual(before.canvasObjects);
    expect(after.view).toEqual(before.view);
    store.undo();
    expect(store.getSchema()).toEqual(before);
    store.redo();
    expect(order(store.getSchema())).toBe('bca');
  });

  it('없는 영역과 범위 밖 자리는 거부하고, 같은 자리는 기록을 남기지 않는다', () => {
    const store = createStore(schema());
    const run = (subjectAreaId: string, index: number): string => {
      const r = store.execute({ type: 'moveSubjectArea', subjectAreaId, index });
      return r.ok ? 'ok' : r.reason.code;
    };
    expect(run('x', 0)).toBe('NOT_FOUND');
    expect([-1, 3, 0.5].map((i) => run('a', i))).not.toContain('ok');
    expect(run('b', 1)).toBe('ok');
    expect(store.undo()).toBeFalsy();
    expect(order(store.getSchema())).toBe('abc');
  });
});
