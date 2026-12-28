import { describe, expect, it } from 'vitest';
import {
  createInteraction,
  type ControllerOptions,
  type PointerInput,
} from '../../src/interaction/controller.js';
import { screenToWorld, wheelZoomFactor } from '../../src/interaction/viewport.js';
import type { Viewport } from '../../src/model/types.js';
import { createStore } from '../../src/model/store.js';
import { createRenderData } from '../../src/render/render-data/index.js';
import { BOX_FLAG_SELECTED } from '../../src/render/render-data/tables.js';
import { createSpatialIndex } from '../../src/render/spatial-index/index.js';
import { syncStore } from '../../src/render/store-sync.js';
import { selectionSchema } from '../support/selection-schema.js';

// T-034~T-039 상호작용 연결 (REQ-ENG-012·013). 입력 상태 기계 → 선택·영역 선택·드래그·보조선·그룹 이동·화면 이동·휠·터치.
// DOM 없이 정규화한 포인터 입력을 넣는다. 화면 상태는 x = y = -100, 배율 1이라 화면 좌표 = 월드 좌표 + 100이다.

function setup(
  options: Partial<ControllerOptions> = {},
  viewport0: Viewport = { x: -100, y: -100, zoom: 1 },
) {
  const store = createStore(selectionSchema());
  const data = createRenderData(store.getSchema());
  const index = createSpatialIndex(data);
  let viewport = viewport0;
  let invalidations = 0;
  syncStore(store, data, () => undefined);
  const ui = createInteraction(
    {
      store,
      data,
      index,
      getViewport: () => viewport,
      setViewport: (v) => {
        viewport = v;
      },
      invalidate: () => {
        invalidations++;
      },
      size: () => ({ width: 1600, height: 900 }),
    },
    { marqueeMode: 'intersect', ...options },
  );
  store.subscribe(() => ui.pruneSelection());
  const rect = (id: string) => data.tables.rect(data.tables.indexOf(id));
  const pos = (id: string) => store.getSchema().tables.find((t) => t.id === id)?.position;
  /** 월드 → 화면 */
  const s = (x: number, y: number) => ({
    x: (x - viewport.x) * viewport.zoom,
    y: (y - viewport.y) * viewport.zoom,
  });
  const p = (x: number, y: number, extra: Partial<PointerInput> = {}): PointerInput => ({
    id: 1,
    type: 'mouse',
    x,
    y,
    button: 0,
    shift: false,
    ...extra,
  });
  /** 테이블 헤더 가운데의 화면 좌표 */
  const header = (id: string) => {
    const r = rect(id);
    return s(r.x + r.w / 2, r.y + 10);
  };
  const click = (pt: { x: number; y: number }, shift = false) => {
    ui.pointerDown(p(pt.x, pt.y, { shift }));
    ui.pointerUp(p(pt.x, pt.y, { shift }));
  };
  const drag = (
    from: { x: number; y: number },
    to: { x: number; y: number },
    extra: Partial<PointerInput> = {},
  ) => {
    ui.pointerDown(p(from.x, from.y, extra));
    ui.pointerMove(p((from.x + to.x) / 2, (from.y + to.y) / 2, extra));
    ui.pointerMove(p(to.x, to.y, extra));
    ui.pointerUp(p(to.x, to.y, extra));
  };
  const flag = (kind: 'tables' | 'groups', id: string) =>
    ((data[kind].flags.array[data[kind].indexOf(id)] as number) & BOX_FLAG_SELECTED) !== 0;
  return {
    store,
    data,
    index,
    ui,
    rect,
    pos,
    s,
    p,
    header,
    click,
    drag,
    flag,
    viewport: () => viewport,
    invalidations: () => invalidations,
  };
}

describe('클릭·Shift 클릭 선택 (AC-ENG-013)', () => {
  it('테이블을 클릭하면 그 테이블만 선택하고 선택 비트를 켠다', () => {
    const t = setup();
    t.click(t.header('t2'));
    expect(t.ui.selection.ids()).toEqual(['t2']);
    expect(t.flag('tables', 't2')).toBe(true);
    t.click(t.header('t3'));
    expect(t.ui.selection.ids()).toEqual(['t3']);
    expect(t.flag('tables', 't2')).toBe(false);
  });

  it('Shift 클릭은 선택한 순서대로 더하고, 다시 Shift 클릭하면 뺀다', () => {
    const t = setup();
    t.click(t.header('t3'));
    t.click(t.header('t1'), true);
    t.click(t.header('t5'), true);
    expect(t.ui.selection.ids()).toEqual(['t3', 't1', 't5']);
    t.click(t.header('t1'), true);
    expect(t.ui.selection.ids()).toEqual(['t3', 't5']);
  });

  it('컬럼 행을 클릭하면 그 컬럼을 선택한다', () => {
    const t = setup();
    const r = t.rect('t1');
    // 왼쪽 끝 20 월드 px는 SPEC-REL-001 개정 A5로 순서 손잡이 구역(12~24px)이 되어 누르면 순서 변경이다. 본문인 40 px을 누른다
    t.click(t.s(r.x + 40, r.y + r.h - 5));
    expect(t.ui.selection.items()).toEqual([{ kind: 'column', id: 't1.name', tableId: 't1' }]);
  });

  it('빈 곳 클릭은 선택을 비운다', () => {
    const t = setup();
    t.click(t.header('t1'));
    t.click(t.s(-50, -50));
    expect(t.ui.selection.ids()).toEqual([]);
    expect(t.flag('tables', 't1')).toBe(false);
  });
});

describe('영역 선택 (AC-ENG-013)', () => {
  it('빈 곳에서 끌면 영역 사각형을 표시하고, 놓으면 영역 안 테이블을 선택한다', () => {
    const t = setup();
    const r3 = t.rect('t3');
    const from = t.s(-20, -20);
    const to = t.s(r3.x + r3.w + 10, r3.y + r3.h + 10);
    t.ui.pointerDown(t.p(from.x, from.y));
    t.ui.pointerMove(t.p(to.x, to.y));
    expect(t.ui.marqueeRect).toEqual({
      minX: -20,
      minY: -20,
      maxX: r3.x + r3.w + 10,
      maxY: r3.y + r3.h + 10,
    });
    expect(t.ui.overlay(1)).toHaveLength(5);
    t.ui.pointerUp(t.p(to.x, to.y));
    expect(t.ui.marqueeRect).toBeNull();
    expect(t.ui.overlay(1)).toHaveLength(0);
    expect(t.ui.selection.ids()).toEqual(['t1', 't2', 't3']);
  });

  it('Shift를 누르고 끈 영역 선택은 기존 선택에 더한다', () => {
    const t = setup();
    t.click(t.header('t10'));
    const r1 = t.rect('t1');
    t.drag(t.s(-20, -20), t.s(r1.x + r1.w + 5, r1.y + r1.h + 5), { shift: true });
    expect(t.ui.selection.ids()).toEqual(['t10', 't1']);
  });

  it('영역 선택 중 취소하면 사각형을 지우고 선택을 바꾸지 않는다', () => {
    const t = setup();
    t.click(t.header('t10'));
    const from = t.s(-20, -20);
    t.ui.pointerDown(t.p(from.x, from.y));
    t.ui.pointerMove(t.p(from.x + 400, from.y + 200));
    t.ui.cancel();
    expect(t.ui.marqueeRect).toBeNull();
    expect(t.ui.selection.ids()).toEqual(['t10']);
  });
});

describe('다중 드래그와 정렬 보조선 (AC-ENG-013, REQ-ENG-007)', () => {
  it('선택한 4개를 함께 끌고, 다른 테이블 왼쪽 가장자리 4px 이내면 보조선을 보이고 붙인다. 실행 취소 한 번으로 돌아간다', () => {
    const t = setup();
    for (const id of ['t1', 't2', 't3', 't4']) t.click(t.header(id), id !== 't1');
    expect(t.ui.selection.ids()).toEqual(['t1', 't2', 't3', 't4']);
    // 선택 경계 상자 왼쪽(0)을 3px 오른쪽, 100px 아래로: t6 왼쪽 가장자리(x = 0)에서 3px → 붙음
    const from = t.header('t1');
    t.ui.pointerDown(t.p(from.x, from.y));
    t.ui.pointerMove(t.p(from.x + 2, from.y + 50));
    t.ui.pointerMove(t.p(from.x + 3, from.y + 100));
    expect(t.ui.guides.some((g) => g.axis === 'x' && g.at === 0)).toBe(true);
    expect(t.ui.overlay(1).length).toBeGreaterThanOrEqual(1);
    expect(t.rect('t1').x).toBe(0);
    // 드래그 중에는 모델이 그대로다
    expect(t.pos('t1')).toEqual({ x: 0, y: 0 });
    t.ui.pointerUp(t.p(from.x + 3, from.y + 100));
    expect(t.ui.guides).toEqual([]);
    expect(t.pos('t1')).toEqual({ x: 0, y: 100 });
    expect(t.pos('t4')).toEqual({ x: 960, y: 100 });
    expect(t.index.tables.held).toBe(false);
    expect(t.store.canUndo()).toBe(true);
    t.store.undo();
    expect(t.store.canUndo()).toBe(false);
    expect(t.pos('t1')).toEqual({ x: 0, y: 0 });
    expect(t.rect('t4')).toMatchObject({ x: 960, y: 0 });
  });

  it('붙인 좌표는 부동소수 오차 없이 정확히 가장자리다(배율 0.7)', () => {
    const t = setup({}, { x: -60, y: -60, zoom: 0.7 });
    for (const id of ['t1', 't2', 't3', 't4']) t.click(t.header(id), id !== 't1');
    const from = t.header('t1');
    t.drag(from, { x: from.x + 3, y: from.y + 100 });
    expect(t.pos('t1')?.x).toBe(0);
    expect(t.pos('t2')?.x).toBe(320);
  });

  it('드래그 중에는 공간 인덱스를 붙잡고(hold) 끝나면 놓는다', () => {
    const t = setup();
    const from = t.header('t1');
    t.ui.pointerDown(t.p(from.x, from.y));
    t.ui.pointerMove(t.p(from.x + 40, from.y + 40));
    expect(t.index.tables.held).toBe(true);
    t.ui.pointerUp(t.p(from.x + 40, from.y + 40));
    expect(t.index.tables.held).toBe(false);
  });

  it('선택하지 않은 테이블을 끌면 그 테이블만 선택하고 끈다', () => {
    const t = setup();
    t.click(t.header('t3'));
    t.drag(t.header('t5'), { x: t.header('t5').x + 30, y: t.header('t5').y + 60 });
    expect(t.ui.selection.ids()).toEqual(['t5']);
    expect(t.pos('t5')).toEqual({ x: 1310, y: 60 });
    expect(t.pos('t3')).toEqual({ x: 640, y: 0 });
  });

  it('보조선 비교는 화면에 보이는 테이블로 한정한다(화면 밖 테이블에는 붙지 않는다)', () => {
    // 화면이 첫 행만 담도록 세로를 좁게 둔다: t6~t10(y = 300)은 화면 밖
    const t = setup({}, { x: -100, y: -100, zoom: 1 });
    const narrow = createInteraction(
      {
        store: t.store,
        data: t.data,
        index: t.index,
        getViewport: () => ({ x: -100, y: -100, zoom: 1 }),
        setViewport: () => undefined,
        invalidate: () => undefined,
        size: () => ({ width: 1600, height: 250 }),
      },
      { marqueeMode: 'intersect' },
    );
    const from = t.header('t1');
    narrow.pointerDown(t.p(from.x, from.y));
    // 가로 90: t1 오른쪽 끝이 t2 왼쪽(320)과 4px 안에 들지 않게 둔다(표기 개정 T-069로 테이블이 넓어져 +100이면 가로로 붙었다)
    // t1을 아래로 내려 t1 아래(위치 y = 300 + 3 이내?) — t6 위쪽 y = 300과 3px 차이가 나게 놓는다
    const h = t.rect('t1').h;
    narrow.pointerMove(t.p(from.x + 90, from.y + (300 - h - 3) + 40));
    narrow.pointerMove(t.p(from.x + 90, from.y + (300 - h - 3)));
    expect(narrow.guides.filter((g) => g.axis === 'y')).toEqual([]);
    narrow.pointerUp(t.p(from.x + 90, from.y + (300 - h - 3)));
    expect(t.pos('t1')).toEqual({ x: 90, y: 300 - h - 3 });
  });

  it('snap: false면 보조선도 붙이기도 없다', () => {
    const t = setup({ snap: false });
    const from = t.header('t1');
    t.drag(from, { x: from.x + 3, y: from.y + 100 });
    expect(t.pos('t1')).toEqual({ x: 3, y: 100 });
  });

  it('드래그 중 Escape면 제자리로 돌아가고 명령이 없다. 마우스 pointercancel은 마지막 점의 놓음이다', () => {
    const t = setup();
    const from = t.header('t1');
    t.ui.pointerDown(t.p(from.x, from.y));
    t.ui.pointerMove(t.p(from.x + 50, from.y + 50));
    expect(t.ui.keyDown('Escape')).toBe(true);
    expect(t.rect('t1')).toMatchObject({ x: 0, y: 0 });
    expect(t.store.canUndo()).toBe(false);
    expect(t.index.tables.held).toBe(false);
    // 웹뷰는 놓음 대신 pointercancel을 보내기도 한다(pointer-lost.test.ts)
    t.ui.pointerDown(t.p(from.x, from.y));
    t.ui.pointerMove(t.p(from.x + 50, from.y + 50));
    t.ui.pointerCancel(t.p(from.x + 50, from.y + 50));
    expect(t.rect('t1')).toMatchObject({ x: 50, y: 50 });
    expect(t.index.tables.held).toBe(false);
  });

  it('진행 중 동작이 없을 때 Escape는 처리하지 않는다(M2b 단축키 몫)', () => {
    expect(setup().ui.keyDown('Escape')).toBe(false);
  });
});

describe('그룹 상자 끌기 (AC-ENG-013)', () => {
  it('그룹 상자를 끌면 소속 테이블 3개가 같은 거리만큼 움직이고, 실행 취소 한 번으로 돌아간다', () => {
    // 이동 거리를 정확히 보려고 붙이기를 끈다(붙이기는 다중 드래그 시험이 본다)
    const t = setup({ snap: false });
    const r6 = t.rect('t6');
    const from = t.s(r6.x - 8, r6.y - 8);
    t.drag(from, { x: from.x + 37, y: from.y + 71 }, {});
    expect(t.ui.selection.items()).toEqual([{ kind: 'group', id: 'g1' }]);
    expect(t.flag('groups', 'g1')).toBe(true);
    const moved = ['t6', 't7', 't8'].map((id) => t.pos(id));
    expect(moved).toEqual([
      { x: 37, y: 371 },
      { x: 357, y: 371 },
      { x: 677, y: 371 },
    ]);
    expect(t.pos('t9')).toEqual({ x: 960, y: 300 });
    t.store.undo();
    expect(['t6', 't7', 't8'].map((id) => t.pos(id))).toEqual([
      { x: 0, y: 300 },
      { x: 320, y: 300 },
      { x: 640, y: 300 },
    ]);
  });
});

describe('화면 이동·확대 (AC-ENG-012)', () => {
  it('스페이스를 누른 채 끌면 화면이 이동하고 모델·선택은 그대로다', () => {
    const t = setup();
    expect(t.ui.keyDown(' ')).toBe(true);
    const from = t.header('t1');
    t.drag(from, { x: from.x + 40, y: from.y - 20 });
    t.ui.keyUp(' ');
    expect(t.viewport()).toEqual({ x: -140, y: -80, zoom: 1 });
    expect(t.pos('t1')).toEqual({ x: 0, y: 0 });
    expect(t.ui.selection.ids()).toEqual([]);
  });

  it('가운데 버튼으로 끌면 화면이 이동한다', () => {
    const t = setup();
    t.drag({ x: 500, y: 500 }, { x: 520, y: 530 }, { button: 1 });
    expect(t.viewport()).toEqual({ x: -120, y: -130, zoom: 1 });
  });

  it('emptyAreaDrag=pan이면 빈 곳 끌기가 화면 이동이다', () => {
    const t = setup({ emptyAreaDrag: 'pan' });
    t.drag(t.s(-50, -50), t.s(-30, -50));
    expect(t.viewport().x).toBe(-120);
    expect(t.ui.selection.ids()).toEqual([]);
  });

  it('수식 키 없는 휠·두 손가락 스크롤은 화면을 옮기고 배율은 그대로다. Shift+세로 휠은 가로 이동이다', () => {
    const t = setup();
    const v0 = t.viewport();
    t.ui.wheel({ x: 300, y: 200, deltaX: 30, deltaY: 50, deltaMode: 0, ctrlKey: false });
    const v1 = t.viewport();
    expect(v1.zoom).toBe(v0.zoom);
    expect(v1.x).toBeCloseTo(v0.x + 30 / v0.zoom, 9);
    expect(v1.y).toBeCloseTo(v0.y + 50 / v0.zoom, 9);
    t.ui.wheel({ x: 300, y: 200, deltaY: 40, deltaMode: 0, ctrlKey: false, shiftKey: true });
    const v2 = t.viewport();
    expect(v2.x).toBeCloseTo(v1.x + 40 / v1.zoom, 9);
    expect(v2.y).toBeCloseTo(v1.y, 9);
  });

  it('Cmd·Ctrl+휠은 포인터 위치 기준으로 확대한다', () => {
    const t = setup();
    const before = screenToWorld(t.viewport(), 300, 200);
    t.ui.wheel({ x: 300, y: 200, deltaY: -120, deltaMode: 0, ctrlKey: false, metaKey: true });
    const factor = wheelZoomFactor({ deltaY: -120, deltaMode: 0, ctrlKey: false }, 900);
    expect(t.viewport().zoom).toBeCloseTo(factor, 12);
    const after = screenToWorld(t.viewport(), 300, 200);
    expect(after.x).toBeCloseTo(before.x, 9);
    expect(after.y).toBeCloseTo(before.y, 9);
  });

  it('터치: 한 손가락 끌기는 이동, 두 손가락 벌리기는 확대이고, 터치로는 선택이 바뀌지 않는다', () => {
    const t = setup();
    const touch = (id: number, x: number, y: number): PointerInput => ({
      id,
      type: 'touch',
      x,
      y,
      button: 0,
      shift: false,
    });
    t.ui.pointerDown(touch(1, 200, 200));
    t.ui.pointerMove(touch(1, 230, 210));
    expect(t.viewport()).toEqual({ x: -130, y: -110, zoom: 1 });
    t.ui.pointerDown(touch(2, 300, 210));
    t.ui.pointerMove(touch(2, 330, 210));
    // 거리 70 → 100
    expect(t.viewport().zoom).toBeCloseTo(100 / 70, 12);
    t.ui.pointerUp(touch(2, 330, 210));
    t.ui.pointerUp(touch(1, 230, 210));
    expect(t.ui.selection.ids()).toEqual([]);
    expect(t.store.canUndo()).toBe(false);
    // 길게 누르기·한 손가락 두 번 누르기: 아무 변화 없음
    const v = t.viewport();
    t.ui.pointerDown(touch(3, t.header('t1').x, t.header('t1').y));
    t.ui.pointerUp(touch(3, t.header('t1').x, t.header('t1').y));
    t.ui.pointerDown(touch(4, t.header('t1').x, t.header('t1').y));
    t.ui.pointerUp(touch(4, t.header('t1').x, t.header('t1').y));
    expect(t.viewport()).toEqual(v);
    expect(t.ui.selection.ids()).toEqual([]);
    t.ui.pointerDown(touch(5, 10, 10));
    t.ui.pointerCancel(touch(5, 10, 10));
  });
});

describe('선택 정리와 프레임 깨우기', () => {
  it('선택한 테이블이 모델에서 지워지면 선택에서 빠진다', () => {
    const t = setup();
    t.click(t.header('t1'));
    t.click(t.header('t2'), true);
    t.store.execute({ type: 'removeTable', tableId: 't1' });
    expect(t.ui.selection.ids()).toEqual(['t2']);
  });

  it('선택·영역 사각형이 바뀌면 프레임을 깨운다', () => {
    const t = setup();
    const n = t.invalidations();
    t.click(t.header('t1'));
    expect(t.invalidations()).toBeGreaterThan(n);
  });

  it('연결·순서 변경 자리(M2b)는 아직 모델을 바꾸지 않는다', () => {
    const t = setup();
    t.ui.keyUp('Shift');
    expect(t.ui.keyDown('a')).toBe(false);
    expect(t.ui.state.mode).toBe('idle');
  });
});
