import { describe, expect, it } from 'vitest';
import {
  createInteraction,
  type ControllerOptions,
  type PointerInput,
} from '../../src/interaction/controller.js';
import { createStore } from '../../src/model/store.js';
import type { Schema } from '../../src/model/types.js';
import { createRenderData } from '../../src/render/render-data/index.js';
import { createSpatialIndex } from '../../src/render/spatial-index/index.js';
import { syncStore } from '../../src/render/store-sync.js';
import { LAYER, LAYER_GROUP_ID, layeringSchema } from '../support/layering-schema.js';

// T-086(RED)·T-090 올리기 연결 (design.md §6.1 "올리기", §3.7, REQ-ENG-013, acceptance.md AC-ENG-013 쌓기 순서).
// 클릭·Shift 클릭(누를 때), 그룹 상자 누름, 테이블 드래그 시작, 영역 선택·Mod+A·Tab·Enter·focusElement(select)로 선택된 테이블을
// 서로의 순서를 지킨 채 맨 위로 올린다. setFocus(선택 없음)·관계 선택·선택 해제는 올리지 않는다.
// 올리기는 모델 명령이 아니다: 실행 취소 기록·변경 알림·직렬화가 그대로다. 읽기 전용에서도 올린다.
// 화면 상태 x = y = −100, 배율 1(가까이 단계)이라 화면 좌표 = 월드 좌표 + 100이다.

function setup(options: Partial<ControllerOptions> = {}, schema: Schema = layeringSchema()) {
  const store = createStore(schema);
  const data = createRenderData(store.getSchema());
  const index = createSpatialIndex(data);
  const viewport = { x: -100, y: -100, zoom: 1 };
  let changes = 0;
  syncStore(store, data, () => undefined);
  store.subscribe(() => changes++);
  const ui = createInteraction(
    {
      store,
      data,
      index,
      getViewport: () => viewport,
      setViewport: () => undefined,
      invalidate: () => undefined,
      size: () => ({ width: 1600, height: 1200 }),
    },
    { marqueeMode: 'intersect', ...options },
  );
  store.subscribe(() => ui.pruneSelection());
  const rect = (id: string) => data.tables.rect(data.tables.indexOf(id));
  const s = (x: number, y: number) => ({ x: x + 100, y: y + 100 });
  const p = (x: number, y: number, shift = false): PointerInput => ({
    id: 1,
    type: 'mouse',
    x,
    y,
    button: 0,
    shift,
  });
  const rank = (id: string) => data.stacking.rankOf(data.tables.indexOf(id));
  const above = (a: string, b: string) => rank(a) > rank(b);
  /** 지난 호출 뒤 바뀐 순위 칸 수 */
  const changed = () => data.stacking.takeChanges().slots.length;
  // L의 겹치지 않은 부분(아래쪽 마지막 행 본문)과 U의 겹치지 않은 부분(L 위 헤더)
  const lFree = () => {
    const r = rect(LAYER.L);
    return s(r.x + r.w / 2, r.y + r.h - 6);
  };
  const uFree = () => {
    const r = rect(LAYER.U);
    return s(r.x + r.w / 2, r.y + 6);
  };
  const click = (pt: { x: number; y: number }, shift = false) => {
    ui.pointerDown(p(pt.x, pt.y, shift));
    ui.pointerUp(p(pt.x, pt.y, shift));
  };
  data.stacking.takeChanges();
  return {
    store,
    data,
    ui,
    rect,
    s,
    p,
    rank,
    above,
    changed,
    lFree,
    uFree,
    click,
    changes: () => changes,
  };
}

describe('누를 때 올리기', () => {
  it('L의 겹치지 않은 부분을 누르면(놓기 전) L이 U 위로 오르고 바뀐 칸은 하나다', () => {
    const t = setup();
    expect(t.above(LAYER.U, LAYER.L)).toBe(true);
    const at = t.lFree();
    t.ui.pointerDown(t.p(at.x, at.y));
    expect(t.above(LAYER.L, LAYER.U)).toBe(true);
    expect(t.changed()).toBe(1);
    t.ui.pointerUp(t.p(at.x, at.y));
    expect(t.changed()).toBe(0);
  });

  it('올리기는 모델 명령이 아니다: 변경 알림 0, 실행 취소 기록 없음, 직렬화 같음', () => {
    const t = setup();
    const before = JSON.stringify(t.store.getSchema());
    t.click(t.lFree());
    expect(t.changes()).toBe(0);
    expect(t.store.canUndo()).toBe(false);
    expect(JSON.stringify(t.store.getSchema())).toBe(before);
  });

  it('U를 눌러 끌면 누를 때 오르고, 드래그 시작에는 바뀌는 것이 없다', () => {
    const t = setup();
    t.click(t.lFree());
    t.changed();
    const at = t.uFree();
    t.ui.pointerDown(t.p(at.x, at.y));
    expect(t.above(LAYER.U, LAYER.L)).toBe(true);
    expect(t.changed()).toBe(1);
    t.ui.pointerMove(t.p(at.x + 10, at.y));
    t.ui.pointerMove(t.p(at.x + 20, at.y));
    expect(t.changed()).toBe(0);
    t.ui.pointerUp(t.p(at.x + 20, at.y));
  });

  it('그룹 상자를 누르면 그 그룹 테이블(Q·P)이 상대 순서를 지켜 R 위로 오른다(끌지 않아도)', () => {
    const t = setup();
    expect(t.above(LAYER.R, LAYER.P)).toBe(true);
    const g = t.data.groups.rect(t.data.groups.indexOf(LAYER_GROUP_ID));
    const at = t.s(g.x + 3, g.y + 3);
    t.ui.pointerDown(t.p(at.x, at.y));
    expect(t.ui.selection.items()).toEqual([{ kind: 'group', id: LAYER_GROUP_ID }]);
    expect(t.above(LAYER.P, LAYER.R)).toBe(true);
    expect(t.above(LAYER.Q, LAYER.R)).toBe(true);
    expect(t.above(LAYER.P, LAYER.Q)).toBe(true);
    expect(t.changed()).toBe(2);
    // 끌기 시작에는 바뀌는 것이 없다
    t.ui.pointerMove(t.p(at.x + 10, at.y));
    expect(t.changed()).toBe(0);
    t.ui.pointerUp(t.p(at.x + 10, at.y));
  });

  it('선택된 여러 테이블을 끌기 시작하면 끄는 테이블 전체를 상대 순서대로 올린다', () => {
    const t = setup();
    t.ui.select([
      { kind: 'table', id: LAYER.A },
      { kind: 'table', id: LAYER.M },
    ]);
    t.changed();
    // 이미 선택된 M의 헤더를 누르면(선택 그대로) M만 오르고, 끌기 시작에 A도 오른다
    const m = t.rect(LAYER.M);
    const at = t.s(m.x + m.w / 2, m.y + 6);
    t.ui.pointerDown(t.p(at.x, at.y));
    t.ui.pointerMove(t.p(at.x + 10, at.y));
    expect(t.above(LAYER.A, LAYER.R)).toBe(true);
    expect(t.above(LAYER.M, LAYER.A)).toBe(true);
    t.ui.pointerUp(t.p(at.x + 10, at.y));
  });

  it('읽기 전용에서도 클릭으로 오른다', () => {
    const t = setup({ readOnly: true });
    t.click(t.lFree());
    expect(t.above(LAYER.L, LAYER.U)).toBe(true);
  });

  it('관계만 고르거나 선택을 풀면 올리지 않는다', () => {
    const t = setup();
    t.click(t.s(-1_000, -1_000));
    expect(t.changed()).toBe(0);
  });
});

describe('그 밖의 선택 경로', () => {
  it('영역 선택: L의 겹치지 않은 부분만 덮는 영역 → L이 오른다', () => {
    const t = setup();
    const l = t.rect(LAYER.L);
    const from = t.s(l.x - 30, l.y + l.h - 20);
    const to = t.s(l.x + 10, l.y + l.h + 20);
    t.ui.pointerDown(t.p(from.x, from.y));
    t.ui.pointerMove(t.p(to.x, to.y));
    t.ui.pointerUp(t.p(to.x, to.y));
    expect(t.ui.selection.ids()).toEqual([LAYER.L]);
    expect(t.above(LAYER.L, LAYER.U)).toBe(true);
  });

  it('setFocus(L)는 올리지 않고, 이어서 Enter(첫 컬럼 선택)는 L을 올린다', () => {
    const t = setup();
    expect(t.ui.setFocus(LAYER.L)).toBe(true);
    expect(t.changed()).toBe(0);
    expect(t.above(LAYER.U, LAYER.L)).toBe(true);
    t.ui.keyDown({ key: 'Enter' });
    expect(t.ui.selection.items()[0]).toMatchObject({ kind: 'column', tableId: LAYER.L });
    expect(t.above(LAYER.L, LAYER.U)).toBe(true);
  });

  it('Tab으로 L이 선택되면 L이 오른다', () => {
    const t = setup();
    for (let k = 0; k < 20 && t.ui.selection.ids()[0] !== LAYER.L; k++)
      t.ui.keyDown({ key: 'Tab' });
    expect(t.ui.selection.ids()).toEqual([LAYER.L]);
    expect(t.above(LAYER.L, LAYER.U)).toBe(true);
  });

  it('select(focusElement 경로)는 선택한 테이블을 올린다', () => {
    const t = setup();
    t.ui.select([{ kind: 'table', id: LAYER.L }]);
    expect(t.above(LAYER.L, LAYER.U)).toBe(true);
  });

  it('L을 올린 뒤 Mod+A는 바뀌는 것이 없다(모두 지금 순서로 맨 위 자리를 차지)', () => {
    const t = setup({ mac: false });
    t.click(t.lFree());
    t.changed();
    t.ui.keyDown({ key: 'a', ctrl: true });
    expect(t.ui.selection.ids()).toHaveLength(t.store.getSchema().tables.length);
    expect(t.changed()).toBe(0);
    expect(t.above(LAYER.L, LAYER.U)).toBe(true);
  });
});
