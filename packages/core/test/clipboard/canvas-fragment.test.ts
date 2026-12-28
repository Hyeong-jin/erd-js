// 캔버스 물건 복사·붙여넣기 (SPEC-CANVAS-001 REQ-CAN-022, design.md §6, AC-CAN-022).
// 조각에 고른 물건을 담고, 붙이면 새 ID·지금 탭 area를 받는다. 조각 안 대상에 붙은 선 끝은 새 대상에 다시 붙고,
// 조각 밖 대상에 붙은 끝은 복사할 때 그린 점의 자유 끝이 된다. 붙여넣기는 실행 취소 한 단계다.
import { describe, expect, it } from 'vitest';
import {
  createClipboardFragment,
  createStore,
  pasteClipboard,
  readClipboardFragment,
} from '../../src/model/index.js';
import type { CanvasLineObject, Schema, Store } from '../../src/model/index.js';
import { setActiveSubjectArea } from '../../src/model/store.js';
import { canvasFixture, commandSteps } from '../support/canvas-fixture.js';

const objectOf = (schema: Schema, id: string) => schema.canvasObjects?.find((o) => o.id === id);

function salesStore(): Store {
  const store = createStore(canvasFixture());
  setActiveSubjectArea(store, 'sales');
  return store;
}

describe('AC-CAN-022 복사·붙여넣기·복제', () => {
  it('AC-CAN-022 (1) shape_1·line_1을 복사해 sales 탭에 붙이면 새 ID, area sales, 선 시작이 새 도형에 붙고 한 단계다', () => {
    const fragment = createClipboardFragment(canvasFixture(), [], {
      objectIds: ['shape_1', 'line_1'],
    });
    const read = readClipboardFragment(fragment);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.fragment.schema.canvasObjects).toHaveLength(2);
    const store = salesStore();
    const result = pasteClipboard(store, fragment, { at: { x: 0, y: 0 } });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.objectIds).toEqual(['shape_2', 'line_2']);
    const after = store.getSchema();
    expect(objectOf(after, 'shape_2')?.area).toBe('sales');
    const line = objectOf(after, 'line_2') as CanvasLineObject;
    expect(line.area).toBe('sales');
    expect(line.from).toEqual({ ref: 'shape_2' });
    expect(commandSteps(store)).toBe(1);
    store.undo();
    expect(store.getSchema().canvasObjects?.map((o) => o.id)).toEqual([
      'note_1',
      'shape_1',
      'text_1',
      'line_1',
    ]);
  });

  it('AC-CAN-022 (2) line_1만 복사해 붙이면 시작이 복사할 때 그린 점의 자유 끝이다', () => {
    const fragment = createClipboardFragment(canvasFixture(), [], { objectIds: ['line_1'] });
    const read = readClipboardFragment(fragment);
    if (!read.ok) throw new Error('fragment unreadable');
    const copied = read.fragment.schema.canvasObjects?.[0] as CanvasLineObject;
    expect(copied.from).not.toHaveProperty('ref');
    const store = createStore(canvasFixture());
    const result = pasteClipboard(store, fragment);
    expect(result.ok).toBe(true);
    const line = objectOf(store.getSchema(), 'line_2') as CanvasLineObject;
    expect(line.from).not.toHaveProperty('ref');
    expect(line.to).not.toHaveProperty('ref');
  });

  it('AC-CAN-022 (3) 복제(같은 문서에 복사·붙이기)도 같은 규칙이다', () => {
    const store = createStore(canvasFixture());
    const fragment = createClipboardFragment(store.getSchema(), [], {
      objectIds: ['shape_1', 'line_1'],
    });
    const result = pasteClipboard(store, fragment);
    expect(result.ok).toBe(true);
    const line = objectOf(store.getSchema(), 'line_2') as CanvasLineObject;
    expect(line.from).toEqual({ ref: 'shape_2' });
    expect(objectOf(store.getSchema(), 'shape_2')?.area).toBeUndefined();
  });

  it('테이블과 그 테이블에 붙은 선을 함께 복사하면 선이 새 테이블에 붙는다', () => {
    const schema = canvasFixture();
    schema.canvasObjects?.push({
      id: 'line_t',
      kind: 'line',
      from: { ref: 'customer' },
      to: { ref: 'note_1' },
    });
    const fragment = createClipboardFragment(schema, ['customer'], {
      objectIds: ['line_t', 'note_1'],
    });
    const store = createStore(schema);
    const result = pasteClipboard(store, fragment);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const [tableId] = result.tableIds;
    // 조각 차례 = 모델 차례(note_1, line_t)
    const [noteId, lineId] = result.objectIds ?? [];
    const line = objectOf(store.getSchema(), lineId ?? '') as CanvasLineObject;
    expect(line.from).toEqual({ ref: tableId });
    expect(line.to).toEqual({ ref: noteId });
  });

  it('그린 외곽 공급자를 주면 조각 밖 끝의 점을 그 값으로 구한다', () => {
    const fragment = createClipboardFragment(canvasFixture(), [], {
      objectIds: ['line_1'],
      lineBoxes: (id) => (id === 'shape_1' ? { x: 0, y: 0, w: 100, h: 100, shape: 'rect' } : null),
    });
    const read = readClipboardFragment(fragment);
    if (!read.ok) throw new Error('fragment unreadable');
    const copied = read.fragment.schema.canvasObjects?.[0] as CanvasLineObject;
    expect((copied.from as { x: number }).x).toBe(100);
  });

  it('없는 물건 ID는 무시하고, 물건만 담은 조각의 기준점은 물건 왼쪽 위다', () => {
    const fragment = createClipboardFragment(canvasFixture(), [], {
      objectIds: ['note_1', 'ghost'],
    });
    const read = readClipboardFragment(fragment);
    if (!read.ok) throw new Error('fragment unreadable');
    expect(read.fragment.schema.canvasObjects?.map((o) => o.id)).toEqual(['note_1']);
    expect(read.fragment.anchor).toEqual({ x: 120, y: 80 });
    // erd 글(text/plain)만으로도 같은 물건을 읽는다
    const viaText = readClipboardFragment(fragment.text);
    expect(viaText.ok && viaText.fragment.schema.canvasObjects?.map((o) => o.id)).toEqual([
      'note_1',
    ]);
  });
});
