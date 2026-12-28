import { describe, expect, it } from 'vitest';
import { createRenderData } from '../../src/render/render-data/index.js';
import { BOX_FLAG_SELECTED } from '../../src/render/render-data/tables.js';
import { selectionSchema } from '../support/selection-schema.js';

// T-037 선택 표시 (design.md §2 상태 비트, design-direction.md §3 selection). 선택은 테이블·그룹 상자의 상태 비트 하나다.
// 상태 비트를 바꾸는 경로도 data.version을 올려야 한다(renderer.ts @MX:WARN — 그리기 목록 건너뛰기).

const flagsOf = (
  data: ReturnType<typeof createRenderData>,
  kind: 'tables' | 'groups',
  id: string,
) => data[kind].flags.array[data[kind].indexOf(id)] as number;

describe('렌더링 데이터 선택 비트', () => {
  it('선택한 테이블·그룹 칸에만 선택 비트를 켜고, 판을 올리고, 상태 비트 필드의 그 칸만 더럽힌다', () => {
    const data = createRenderData(selectionSchema());
    data.tables.flags.markClean();
    data.groups.flags.markClean();
    const v0 = data.version;
    expect(data.setSelected(['t2'], ['g1'])).toBe(true);
    expect(data.version).toBeGreaterThan(v0);
    expect(flagsOf(data, 'tables', 't2') & BOX_FLAG_SELECTED).toBe(BOX_FLAG_SELECTED);
    expect(flagsOf(data, 'tables', 't1') & BOX_FLAG_SELECTED).toBe(0);
    expect(flagsOf(data, 'groups', 'g1') & BOX_FLAG_SELECTED).toBe(BOX_FLAG_SELECTED);
    const i = data.tables.indexOf('t2');
    expect(data.tables.flags.dirty.ranges()).toEqual([[i, i + 1]]);
    expect(data.tables.x.dirty.ranges()).toEqual([]);
  });

  it('같은 선택을 다시 주면 아무것도 바꾸지 않는다(판 그대로)', () => {
    const data = createRenderData(selectionSchema());
    data.setSelected(['t2'], []);
    const v = data.version;
    expect(data.setSelected(['t2'], [])).toBe(false);
    expect(data.version).toBe(v);
  });

  it('빠진 요소의 비트를 끄고, 없는 ID는 무시한다', () => {
    const data = createRenderData(selectionSchema());
    data.setSelected(['t2', 't3'], ['g1']);
    data.setSelected(['t3', 'nope'], ['nope']);
    expect(flagsOf(data, 'tables', 't2') & BOX_FLAG_SELECTED).toBe(0);
    expect(flagsOf(data, 'tables', 't3') & BOX_FLAG_SELECTED).toBe(BOX_FLAG_SELECTED);
    expect(flagsOf(data, 'groups', 'g1') & BOX_FLAG_SELECTED).toBe(0);
  });

  it('테이블을 다시 쓰거나(속성 변경) 그룹 상자를 다시 계산해도 선택 비트가 남는다', () => {
    const schema = selectionSchema();
    const data = createRenderData(schema);
    data.setSelected(['t6'], ['g1']);
    const t6 = schema.tables.find((t) => t.id === 't6');
    if (!t6) throw new Error('fixture');
    data.syncTable({ ...t6, logicalName: '바꿈' });
    expect(flagsOf(data, 'tables', 't6') & BOX_FLAG_SELECTED).toBe(BOX_FLAG_SELECTED);
    data.moveTable(data.tables.indexOf('t7'), 999, 999);
    expect(flagsOf(data, 'groups', 'g1') & BOX_FLAG_SELECTED).toBe(BOX_FLAG_SELECTED);
  });

  it('지운 테이블을 같은 ID로 다시 더하면 선택 비트를 다시 켠다(선택 정리는 상호작용 쪽 몫)', () => {
    const schema = selectionSchema();
    const data = createRenderData(schema);
    data.setSelected(['t1'], []);
    data.removeTable('t1');
    const t1 = schema.tables[0];
    if (!t1) throw new Error('fixture');
    data.syncTable(t1);
    expect(flagsOf(data, 'tables', 't1') & BOX_FLAG_SELECTED).toBe(BOX_FLAG_SELECTED);
  });
});
