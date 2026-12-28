import { describe, expect, it } from 'vitest';
import { UndoTracker } from '../src/logic/undo-tracker';

const state = (t: UndoTracker) => [t.canUndo, t.canRedo];

describe('UndoTracker', () => {
  it('counts edits, undo and redo; an edit after undo clears redo', () => {
    const t = new UndoTracker(false);
    expect(state(t)).toEqual([false, false]);
    t.changed('edit');
    t.changed('edit');
    t.changed('undo');
    expect(state(t)).toEqual([true, true]);
    t.changed('undo');
    expect(state(t)).toEqual([false, true]);
    t.changed('redo');
    expect(state(t)).toEqual([true, true]);
    t.changed('edit');
    expect(state(t)).toEqual([true, false]);
  });

  it('assumes one undo step for a document that is already dirty', () => {
    expect(state(new UndoTracker(true))).toEqual([true, false]);
  });

  it('drops to zero when VS Code had nothing left, and notifies until unsubscribed', () => {
    const t = new UndoTracker(true);
    let calls = 0;
    const off = t.subscribe(() => (calls += 1));
    t.exhausted('undo');
    expect([...state(t), calls]).toEqual([false, false, 1]);
    off();
    t.changed('edit');
    expect(calls).toBe(1);
  });
});
