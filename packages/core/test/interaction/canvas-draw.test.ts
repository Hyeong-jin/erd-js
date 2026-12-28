// 만들기 도구 (SPEC-CANVAS-001 REQ-CAN-013·016, design.md §4.1·§4.7, AC-CAN-013·016).
// 도구 글자 키로 도구를 고르고, 누르기는 기본 크기, 끌기는 끈 사각형(최소 크기 이상)으로 만든다. 만든 뒤 도구는 select로 돌아가고
// 새 물건 하나가 선택된다. Esc는 도구를 select로 되돌린다. 테이블 도구는 끈 사각형 가운데를 at으로 넘긴다.
import { describe, expect, it } from 'vitest';
import type { CanvasBoxObject } from '../../src/model/types.js';
import { commandSteps } from '../support/canvas-fixture.js';
import { canvasInteraction, emptySchema } from '../support/canvas-interaction.js';

describe('AC-CAN-013 만들기 도구', () => {
  it('AC-CAN-013 (1) N을 누르고 (100, 100)을 누르면 200 × 120 메모가 생기고 고른 상태, 도구 select', () => {
    const t = canvasInteraction(emptySchema());
    expect(t.ui.keyDown('n')).toBe(true);
    expect(t.ui.tool).toBe('note');
    // 누르기만 해서는 만들지 않는다(놓을 때 명령 하나)
    t.ui.pointerDown(t.p(100, 100));
    expect(t.store.getSchema().canvasObjects).toBeUndefined();
    t.ui.pointerUp(t.p(100, 100));
    const [created] = t.store.getSchema().canvasObjects ?? [];
    expect(created).toMatchObject({ kind: 'note', x: 100, y: 100, w: 200, h: 120 });
    expect(t.ui.selection.ids()).toEqual([created?.id]);
    expect(t.ui.tool).toBe('select');
    // 단계 세기는 실행 취소로 물건을 지웠다 되살리므로 선택 확인 뒤에 한다
    expect(commandSteps(t.store)).toBe(1);
  });

  it('AC-CAN-013 (2) S로 (300,100)→(310,105)를 끌면 최소 크기 40 × 24 도형', () => {
    const t = canvasInteraction(emptySchema());
    t.ui.keyDown('s');
    expect(t.ui.tool).toBe('shape');
    t.drag({ x: 300, y: 100 }, { x: 310, y: 105 });
    const [created] = (t.store.getSchema().canvasObjects ?? []) as CanvasBoxObject[];
    expect(created).toMatchObject({ kind: 'shape', w: 40, h: 24 });
    expect(t.ui.tool).toBe('select');
  });

  it('AC-CAN-013 (3) X를 누르고 Esc면 물건이 생기지 않고 도구 select', () => {
    const t = canvasInteraction(emptySchema());
    t.ui.keyDown('x');
    expect(t.ui.tool).toBe('text');
    t.ui.keyDown('Escape');
    expect(t.ui.tool).toBe('select');
    expect(t.store.getSchema().canvasObjects).toBeUndefined();
  });

  it('AC-CAN-013 (5) T로 (500,100)→(700,300)를 끌면 테이블 하나가 (500, 100)에 생기고 한 단계', () => {
    const t = canvasInteraction(emptySchema());
    t.ui.keyDown('t');
    expect(t.ui.tool).toBe('table');
    t.drag({ x: 500, y: 100 }, { x: 700, y: 300 });
    const tables = t.store.getSchema().tables;
    expect(tables).toHaveLength(1);
    expect(tables[0]?.position).toEqual({ x: 500, y: 100 });
    expect(commandSteps(t.store)).toBe(1);
    expect(t.ui.tool).toBe('select');
  });

  it('글자 도구 누르기는 글자 물건, 끌기는 끈 폭의 메모를 만든다', () => {
    const t = canvasInteraction(emptySchema());
    t.ui.keyDown('x');
    t.click(50, 60);
    expect(t.store.getSchema().canvasObjects?.[0]).toMatchObject({ kind: 'text', x: 50, y: 60 });
    t.ui.keyDown('n');
    t.drag({ x: 0, y: 300 }, { x: 260, y: 400 });
    expect(t.store.getSchema().canvasObjects?.[1]).toMatchObject({
      kind: 'note',
      x: 0,
      y: 300,
      w: 260,
      h: 100,
    });
  });

  it('도형 도구는 고른 모양으로 만든다(모르는 모양은 무시)', () => {
    const t = canvasInteraction(emptySchema());
    t.ui.setShapeKind('ellipse');
    t.ui.setShapeKind('star');
    t.ui.keyDown('s');
    t.click(0, 0);
    expect(t.store.getSchema().canvasObjects?.[0]).toMatchObject({
      kind: 'shape',
      shape: 'ellipse',
    });
  });

  it('위에서 왼쪽으로 거꾸로 끌어도 사각형은 왼쪽 위에서 시작한다', () => {
    const t = canvasInteraction(emptySchema());
    t.ui.keyDown('n');
    t.drag({ x: 400, y: 400 }, { x: 200, y: 300 });
    expect(t.store.getSchema().canvasObjects?.[0]).toMatchObject({
      x: 200,
      y: 300,
      w: 200,
      h: 100,
    });
  });
});

describe('AC-CAN-016 도구 상태', () => {
  it('AC-CAN-016 읽기 전용에서는 도구를 바꾸지 못하고 도구 글자 키도 듣지 않는다', () => {
    const t = canvasInteraction(emptySchema(), { readOnly: true });
    expect(t.ui.setTool('note')).toBe(false);
    t.ui.keyDown('n');
    expect(t.ui.tool).toBe('select');
  });

  it('AC-CAN-016 H는 손바닥 도구, 끌면 화면이 옮겨지고 모델은 그대로다', () => {
    const t = canvasInteraction(emptySchema());
    t.ui.keyDown('h');
    expect(t.ui.tool).toBe('hand');
    const before = t.viewport();
    t.drag({ x: 100, y: 100 }, { x: 150, y: 130 });
    expect(t.viewport()).not.toEqual(before);
    expect(commandSteps(t.store)).toBe(0);
  });

  it('AC-CAN-016 V는 select, 같은 도구를 다시 주면 true 그대로', () => {
    const t = canvasInteraction(emptySchema());
    t.ui.keyDown('n');
    expect(t.ui.setTool('note')).toBe(true);
    t.ui.keyDown('v');
    expect(t.ui.tool).toBe('select');
  });
});
