// 잠긴 물건 (SPEC-CANVAS-001 REQ-CAN-014, design.md §4.4, AC-CAN-014 (5)~(10)).
// 잠긴 물건은 끌기·방향키로 움직이지 않고 손잡이가 없으며, 영역 선택·모두 고르기에 들지 않는다. 누르면 고를 수 있고 잠금을 풀 수 있다.
import { describe, expect, it } from 'vitest';
import { objectHandles } from '../../src/interaction/canvas-object.js';
import type { CanvasBoxObject, Schema } from '../../src/model/types.js';
import { canvasFixture, commandSteps } from '../support/canvas-fixture.js';
import { canvasInteraction } from '../support/canvas-interaction.js';

function lockedFixture(): Schema {
  const schema = canvasFixture();
  return {
    ...schema,
    canvasObjects: (schema.canvasObjects ?? []).map((o) =>
      o.id === 'note_1' ? { ...o, locked: true } : o,
    ),
  };
}
const note = (t: ReturnType<typeof canvasInteraction>) => t.object('note_1') as CanvasBoxObject;

describe('AC-CAN-014 잠금', () => {
  it('AC-CAN-014 (9) 누르면 고른다, (5) 끌어도 자리 그대로, 단계 그대로', () => {
    const t = canvasInteraction(lockedFixture());
    t.click(200, 140);
    expect(t.ui.selection.ids()).toEqual(['note_1']);
    t.drag({ x: 200, y: 140 }, { x: 260, y: 190 });
    expect(note(t)).toMatchObject({ x: 120, y: 80 });
    expect(commandSteps(t.store)).toBe(0);
  });

  it('AC-CAN-014 (6) 방향키로도 움직이지 않는다', () => {
    const t = canvasInteraction(lockedFixture());
    t.click(200, 140);
    t.ui.keyDown('ArrowRight');
    t.ui.keyUp('ArrowRight');
    t.ui.keyDown({ key: 'ArrowDown', shift: true });
    t.ui.keyUp('ArrowDown');
    expect(note(t)).toMatchObject({ x: 120, y: 80 });
    expect(commandSteps(t.store)).toBe(0);
  });

  it('AC-CAN-014 (5) 손잡이가 없다', () => {
    const locked = lockedFixture().canvasObjects?.find((o) => o.id === 'note_1') as CanvasBoxObject;
    expect(objectHandles(locked, { x: 120, y: 80, w: 200, h: 120 }, 1)).toEqual([]);
  });

  it('AC-CAN-014 (7) 영역 선택으로 덮어도 고르지 않는다', () => {
    const t = canvasInteraction(lockedFixture());
    t.drag({ x: 100, y: 60 }, { x: 340, y: 220 });
    expect(t.ui.selection.ids()).not.toContain('note_1');
  });

  it('AC-CAN-014 (8) Mod+A에 들지 않는다', () => {
    const t = canvasInteraction(lockedFixture());
    t.ui.keyDown({ key: 'a', ctrl: true });
    const ids = t.ui.selection.ids();
    expect(ids.length).toBeGreaterThan(0);
    expect(ids).not.toContain('note_1');
  });

  it('AC-CAN-014 (10) 잠금을 끄면 locked가 없어진다', () => {
    const t = canvasInteraction(lockedFixture());
    const result = t.store.execute({
      type: 'updateCanvasObject',
      objectId: 'note_1',
      set: { locked: false },
    });
    expect(result.ok).toBe(true);
    expect(note(t)).not.toHaveProperty('locked');
  });
});
