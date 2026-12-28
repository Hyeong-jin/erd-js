import { describe, expect, it } from 'vitest';
import {
  DRAG_THRESHOLD_PX,
  IDLE,
  transition,
  type InputEvent,
  type InputState,
  type MachineOptions,
  type PointerTarget,
} from '../../src/interaction/state-machine.js';

// T-034 입력 상태 기계 (design.md §6.1, D-5). 순수 계산: 상태 + 입력 → 다음 상태 + 효과 목록.

const MARQUEE: MachineOptions = { emptyAreaDrag: 'marquee' };
const PAN: MachineOptions = { emptyAreaDrag: 'pan' };
const empty: PointerTarget = { kind: 'empty' };
const table: PointerTarget = { kind: 'table', tableId: 't1' };
const column = (zone: 'body' | 'handle'): PointerTarget => ({
  kind: 'column',
  tableId: 't1',
  columnId: 'c1',
  zone,
});
const group: PointerTarget = { kind: 'group', groupId: 'g1' };
const connect: PointerTarget = { kind: 'connect', tableId: 't1', side: 1 };

const down = (
  target: PointerTarget,
  extra: Partial<Extract<InputEvent, { type: 'down' }>> = {},
): InputEvent => ({
  type: 'down',
  point: { x: 100, y: 100 },
  button: 0,
  target,
  shift: false,
  space: false,
  ...extra,
});
const move = (x: number, y: number): InputEvent => ({ type: 'move', point: { x, y } });
const up = (x: number, y: number): InputEvent => ({ type: 'up', point: { x, y } });

/** 입력 열을 차례로 넣고 마지막 상태와 모든 효과를 돌려준다 */
function run(events: readonly InputEvent[], options = MARQUEE, start: InputState = IDLE) {
  let state = start;
  const effects = [];
  for (const event of events) {
    const out = transition(state, event, options);
    state = out.state;
    effects.push(...out.effects);
  }
  return { state, effects };
}

describe('입력 상태 기계 — 빈 곳', () => {
  it('D-5: 빈 곳 왼쪽 드래그는 영역 선택(marquee)이고, 놓으면 영역 선택 끝 효과를 낸다', () => {
    const { state, effects } = run([down(empty), move(140, 130), move(160, 150), up(160, 150)]);
    expect(state).toEqual(IDLE);
    expect(effects.map((e) => e.type)).toEqual(['marquee', 'marquee', 'marqueeEnd']);
    expect(effects[2]).toMatchObject({
      origin: { x: 100, y: 100 },
      current: { x: 160, y: 150 },
      additive: false,
    });
  });

  it('누른 동안 상태는 marquee다', () => {
    const { state } = run([down(empty), move(140, 130)]);
    expect(state.mode).toBe('marquee');
  });

  it('Shift를 누르고 시작한 영역 선택은 더하기(additive)다', () => {
    const { effects } = run([down(empty, { shift: true }), move(150, 150), up(150, 150)]);
    expect(effects.at(-1)).toMatchObject({ type: 'marqueeEnd', additive: true });
  });

  it(`문턱(${DRAG_THRESHOLD_PX}px) 안에서 놓으면 빈 곳 클릭이다(영역 선택 효과 없음)`, () => {
    const { effects } = run([down(empty), move(101, 101), up(101, 101)]);
    expect(effects).toEqual([{ type: 'click', target: empty, shift: false }]);
  });

  it('호스트 옵션 emptyAreaDrag=pan이면 빈 곳 드래그는 화면 이동이다', () => {
    const { state, effects } = run([down(empty), move(110, 105)], PAN);
    expect(state.mode).toBe('panning');
    expect(effects).toEqual([{ type: 'pan', dx: 10, dy: 5 }]);
  });

  it('emptyAreaDrag=pan에서도 움직이지 않고 놓으면 빈 곳 클릭이다', () => {
    const { effects } = run([down(empty), up(100, 100)], PAN);
    expect(effects).toEqual([{ type: 'click', target: empty, shift: false }]);
  });
});

describe('입력 상태 기계 — 화면 이동(panning)', () => {
  it('스페이스를 누른 채 왼쪽 드래그는 대상과 무관하게 panning이고, 이동량을 앞 위치 기준으로 낸다', () => {
    const { state, effects } = run([
      down(table, { space: true }),
      move(110, 100),
      move(115, 90),
      up(115, 90),
    ]);
    expect(state).toEqual(IDLE);
    expect(effects).toEqual([
      { type: 'pan', dx: 10, dy: 0 },
      { type: 'pan', dx: 5, dy: -10 },
    ]);
  });

  it('가운데 버튼 드래그는 panning이다', () => {
    const { state } = run([down(table, { button: 1 }), move(120, 100)]);
    expect(state.mode).toBe('panning');
  });

  it('오른쪽 버튼은 아무 상태도 시작하지 않는다', () => {
    const { state, effects } = run([down(table, { button: 2 }), move(150, 150)]);
    expect(state).toEqual(IDLE);
    expect(effects).toEqual([]);
  });
});

describe('입력 상태 기계 — 요소 드래그(dragging)', () => {
  it('테이블을 누르면 press 효과를 내고 dragging이 된다', () => {
    const { state, effects } = run([down(table)]);
    expect(state.mode).toBe('dragging');
    expect(effects).toEqual([{ type: 'press', target: table, shift: false }]);
  });

  it('문턱을 넘으면 dragStart 한 번, 이후 dragMove, 놓으면 dragEnd', () => {
    const { state, effects } = run([down(table), move(110, 100), move(120, 110), up(120, 110)]);
    expect(state).toEqual(IDLE);
    expect(effects.map((e) => e.type)).toEqual([
      'press',
      'dragStart',
      'dragMove',
      'dragMove',
      'dragEnd',
    ]);
    expect(effects.at(-1)).toMatchObject({
      target: table,
      origin: { x: 100, y: 100 },
      current: { x: 120, y: 110 },
    });
  });

  it('문턱 안에서 놓으면 클릭이다(드래그 효과 없음)', () => {
    const { effects } = run([down(table, { shift: true }), move(102, 101), up(102, 101)]);
    expect(effects).toEqual([
      { type: 'press', target: table, shift: true },
      { type: 'click', target: table, shift: true },
    ]);
  });

  it('컬럼 행 본문과 그룹 상자도 dragging이다', () => {
    expect(run([down(column('body'))]).state.mode).toBe('dragging');
    expect(run([down(group)]).state.mode).toBe('dragging');
  });

  it('관계선을 누르면 press 뒤 놓을 때 클릭이고, 끌어도 드래그 효과는 없다', () => {
    const rel: PointerTarget = { kind: 'relationship', relationshipId: 'r1' };
    const { effects } = run([down(rel), move(150, 150), up(150, 150)]);
    expect(effects.map((e) => e.type)).toEqual(['press', 'click']);
  });

  it('취소(cancel)하면 idle로 돌아가고, 드래그가 시작됐으면 dragCancel을 낸다', () => {
    const started = run([down(table), move(130, 100), { type: 'cancel' }]);
    expect(started.state).toEqual(IDLE);
    expect(started.effects.at(-1)).toEqual({ type: 'dragCancel', target: table });
    const notStarted = run([down(table), { type: 'cancel' }]);
    expect(notStarted.effects.map((e) => e.type)).toEqual(['press']);
  });

  it('영역 선택 중 취소하면 marqueeCancel을 낸다', () => {
    const { state, effects } = run([down(empty), move(150, 150), { type: 'cancel' }]);
    expect(state).toEqual(IDLE);
    expect(effects.at(-1)).toEqual({ type: 'marqueeCancel' });
  });
});

describe('입력 상태 기계 — 연결(connecting)·순서 변경(reordering) 자리 (동작은 M2b)', () => {
  it('연결 손잡이 드래그는 connecting, 놓으면 connectEnd', () => {
    const { effects, state } = run([down(connect), move(150, 100)]);
    expect(state.mode).toBe('connecting');
    const done = transition(state, up(200, 120), MARQUEE);
    expect(done.state).toEqual(IDLE);
    expect(done.effects).toEqual([
      {
        type: 'connectEnd',
        target: connect,
        origin: { x: 100, y: 100 },
        current: { x: 200, y: 120 },
      },
    ]);
    expect(effects).toEqual([]);
  });

  it('컬럼 행 손잡이 드래그는 reordering, 놓으면 reorderEnd', () => {
    const { state } = run([down(column('handle')), move(100, 140)]);
    expect(state.mode).toBe('reordering');
    expect(transition(state, up(100, 150), MARQUEE).effects[0]?.type).toBe('reorderEnd');
  });

  it('connecting·reordering 중 취소는 효과 없이 idle', () => {
    for (const target of [connect, column('handle')]) {
      const { state, effects } = run([down(target), { type: 'cancel' }]);
      expect(state).toEqual(IDLE);
      expect(effects).toEqual([]);
    }
  });
});

describe('입력 상태 기계 — 그 밖의 입력', () => {
  it('누르지 않은 채 움직이거나 놓으면 아무것도 하지 않는다', () => {
    expect(run([move(10, 10), up(10, 10)])).toEqual({ state: IDLE, effects: [] });
  });

  it('누른 동안 다른 버튼을 또 누르면 무시한다', () => {
    const first = run([down(table)]);
    const again = transition(first.state, down(empty, { button: 1 }), MARQUEE);
    expect(again.state).toBe(first.state);
    expect(again.effects).toEqual([]);
  });

  it('idle에서 취소는 아무것도 하지 않는다', () => {
    expect(transition(IDLE, { type: 'cancel' }, MARQUEE)).toEqual({ state: IDLE, effects: [] });
  });
});
