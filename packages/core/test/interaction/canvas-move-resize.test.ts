// 물건 옮기기·크기 바꾸기 (SPEC-CANVAS-001 REQ-CAN-014, design.md §4.2·§4.3, AC-CAN-014 (1)~(4)).
// 몸통 끌기는 놓을 때 명령 하나, 모서리 손잡이는 최소 크기에서 멈추고, 글자 물건은 왼쪽·오른쪽 손잡이로 폭만 바꾼다.
import { describe, expect, it } from 'vitest';
import { objectHandles } from '../../src/interaction/canvas-object.js';
import type { CanvasBoxObject } from '../../src/model/types.js';
import { setActiveSubjectArea } from '../../src/model/store.js';
import { canvasFixture, commandSteps } from '../support/canvas-fixture.js';
import { canvasInteraction } from '../support/canvas-interaction.js';

const box = (o: unknown) => o as CanvasBoxObject;

describe('AC-CAN-014 옮기기와 크기 바꾸기', () => {
  it('AC-CAN-014 (1) note_1 몸통을 (50, 30) 끌면 놓은 뒤 자리 +(50, 30), 한 단계', () => {
    const t = canvasInteraction(canvasFixture());
    t.click(200, 140);
    expect(t.ui.selection.ids()).toEqual(['note_1']);
    t.drag({ x: 200, y: 140 }, { x: 250, y: 170 });
    expect(box(t.object('note_1'))).toMatchObject({ x: 170, y: 110, w: 200, h: 120 });
    expect(commandSteps(t.store)).toBe(1);
  });

  it('AC-CAN-014 (1) 끄는 동안 모델은 그대로이고 놓을 때 바뀐다', () => {
    const t = canvasInteraction(canvasFixture());
    t.click(200, 140);
    t.ui.pointerDown(t.p(200, 140));
    t.ui.pointerMove(t.p(230, 160));
    t.ui.pointerMove(t.p(250, 170));
    expect(box(t.object('note_1'))).toMatchObject({ x: 120, y: 80 });
    t.ui.pointerUp(t.p(250, 170));
    expect(box(t.object('note_1'))).toMatchObject({ x: 170, y: 110 });
  });

  it('AC-CAN-014 (2) 오른쪽 아래 손잡이를 (−500, −500) 끌면 최소 크기', () => {
    const t = canvasInteraction(canvasFixture());
    t.click(200, 140);
    t.drag({ x: 320, y: 200 }, { x: -180, y: -300 });
    const note = box(t.object('note_1'));
    expect(note).toMatchObject({ x: 120, y: 80 });
    expect(note.w).toBe(40);
    expect(note.h).toBe(24);
    expect(commandSteps(t.store)).toBe(1);
  });

  it('AC-CAN-014 (3) 글자 물건 손잡이는 왼쪽·오른쪽 둘뿐이다', () => {
    const text = box(canvasFixture().canvasObjects?.find((o) => o.id === 'text_1'));
    const handles = objectHandles(text, { x: text.x, y: text.y, w: text.w, h: 40 }, 1).map(
      (h) => h.handle,
    );
    expect(handles).toHaveLength(2);
    expect(handles.some((h) => h.includes('n') || h.includes('s'))).toBe(false);
  });

  it('AC-CAN-014 (4) text_1 오른쪽 손잡이를 (40, 0) 끌면 폭만 40 는다', () => {
    const t = canvasInteraction(canvasFixture());
    setActiveSubjectArea(t.store, 'sales');
    const before = box(t.object('text_1'));
    t.click(before.x + 20, before.y + 10);
    expect(t.ui.selection.ids()).toEqual(['text_1']);
    // 글자 물건 한 줄(24 px 글)의 세로 가운데 근처
    const midY = before.y + 15;
    t.drag({ x: before.x + before.w, y: midY }, { x: before.x + before.w + 40, y: midY });
    const after = box(t.object('text_1'));
    expect(after.w).toBe(before.w + 40);
    expect(after.x).toBe(before.x);
    expect(after.h).toBeUndefined();
  });
});
