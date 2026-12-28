import { describe, expect, it } from 'vitest';
import { reorderCommand, reorderIndex } from '../../src/interaction/reorder.js';
import { createStore } from '../../src/model/store.js';
import { HEADER_HEIGHT, ROW_HEIGHT } from '../../src/render/render-data/index.js';
import { keyboardSchema } from '../support/keyboard-schema.js';

// T-042 컬럼 순서 드래그 (design.md §6.1, REQ-ENG-015). 놓은 높이 → 새 위치, 위치 명령 하나(실행 취소 한 번).

const rect = { x: 0, y: 0, w: 200, h: HEADER_HEIGHT + 3 * ROW_HEIGHT };

describe('놓을 위치', () => {
  it('포인터가 있는 행이 새 위치다. 헤더 위는 0, 마지막 행 아래는 마지막 위치로 자른다', () => {
    const rowY = (r: number) => HEADER_HEIGHT + r * ROW_HEIGHT + ROW_HEIGHT / 2;
    expect(reorderIndex(rect, 3, rowY(0))).toBe(0);
    expect(reorderIndex(rect, 3, rowY(1))).toBe(1);
    expect(reorderIndex(rect, 3, rowY(2))).toBe(2);
    expect(reorderIndex(rect, 3, -50)).toBe(0);
    expect(reorderIndex(rect, 3, 10_000)).toBe(2);
  });

  it('컬럼이 없으면 0', () => {
    expect(reorderIndex(rect, 0, 40)).toBe(0);
  });
});

describe('순서 변경 명령', () => {
  // 표기 개정(T-069): 놓을 자리는 표시 행이고 끄는 컬럼이 속한 영역 안으로 제한한다. c1은 PK 영역(c1 하나)이라
  // 나머지 영역의 c2를 옮긴다(표시 순서 = 모델 순서 [c1, c2, c3])
  const target = { kind: 'column', tableId: 'T1', columnId: 'c2', zone: 'handle' } as const;

  it('다른 위치면 moveColumn 하나, 실행 취소 한 번으로 돌아온다', () => {
    const store = createStore(keyboardSchema());
    const command = reorderCommand(store.getSchema(), target, 2);
    expect(command).toEqual({ type: 'moveColumn', tableId: 'T1', columnId: 'c2', index: 2 });
    if (!command) throw new Error('expected a command');
    expect(store.execute(command).ok).toBe(true);
    expect(store.getSchema().tables[0]?.columns.map((c) => c.id)).toEqual(['c1', 'c3', 'c2']);
    store.undo();
    expect(store.getSchema().tables[0]?.columns.map((c) => c.id)).toEqual(['c1', 'c2', 'c3']);
  });

  it('같은 위치, 없는 테이블·컬럼, 컬럼이 아닌 대상이면 명령이 없다', () => {
    const schema = keyboardSchema();
    expect(reorderCommand(schema, target, 1)).toBeNull();
    // PK 영역 밖(표시 행 0)으로는 못 가고 영역 첫 자리(표시 행 1 = 지금 자리)로 제한된다
    expect(reorderCommand(schema, target, 0)).toBeNull();
    expect(reorderCommand(schema, { ...target, tableId: 'gone' }, 1)).toBeNull();
    expect(reorderCommand(schema, { ...target, columnId: 'gone' }, 1)).toBeNull();
    expect(reorderCommand(schema, { kind: 'table', tableId: 'T1' }, 1)).toBeNull();
  });
});
