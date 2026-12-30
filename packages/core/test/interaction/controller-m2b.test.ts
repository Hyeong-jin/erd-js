import { describe, expect, it } from 'vitest';
import {
  createInteraction,
  type ControllerOptions,
  type PointerInput,
} from '../../src/interaction/controller.js';
import type { FocusValue } from '../../src/interaction/focus.js';
import type { RejectionAnchor } from '../../src/interaction/rejection.js';
import { createClipboardFragment } from '../../src/clipboard/index.js';
import { createStore } from '../../src/model/store.js';
import type { Schema, Viewport } from '../../src/model/types.js';
import { createRenderData, HEADER_HEIGHT, ROW_HEIGHT } from '../../src/render/render-data/index.js';
import { createSpatialIndex } from '../../src/render/spatial-index/index.js';
import { syncStore } from '../../src/render/store-sync.js';
import { connectSchema, keyboardSchema } from '../support/keyboard-schema.js';

// M2b 상호작용 연결 (T-040~T-046, REQ-ENG-014·015·016). DOM 없이 정규화한 입력을 넣는다.
// 화면 상태 x = y = -100, 배율 1 → 화면 좌표 = 월드 좌표 + 100. 캔버스 1600 × 900.

function setup(
  schema: Schema,
  options: Partial<ControllerOptions> = {},
  viewport0: Viewport = { x: -100, y: -100, zoom: 1 },
) {
  const store = createStore(schema);
  const data = createRenderData(store.getSchema());
  const index = createSpatialIndex(data);
  let viewport = viewport0;
  const rejections: { message: string; anchor: RejectionAnchor }[] = [];
  const focusEvents: (FocusValue | null)[] = [];
  let changes = 0;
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
      invalidate: () => undefined,
      size: () => ({ width: 1600, height: 900 }),
      reject: (message, anchor) => rejections.push({ message, anchor }),
      focusChanged: (focus) => focusEvents.push(focus),
    },
    { marqueeMode: 'intersect', snap: false, ...options },
  );
  store.subscribe(() => {
    changes++;
    ui.pruneSelection();
  });
  const rect = (id: string) => data.tables.rect(data.tables.indexOf(id));
  const s = (x: number, y: number) => ({
    x: (x - viewport.x) * viewport.zoom,
    y: (y - viewport.y) * viewport.zoom,
  });
  const p = (pt: { x: number; y: number }, extra: Partial<PointerInput> = {}): PointerInput => ({
    id: 1,
    type: 'mouse',
    x: pt.x,
    y: pt.y,
    button: 0,
    shift: false,
    ...extra,
  });
  /** 테이블 tableId의 row번째 컬럼 행에서 왼쪽 끝으로부터 dx(월드)인 점의 화면 좌표 */
  const rowPoint = (tableId: string, row: number, dx: number) => {
    const r = rect(tableId);
    return s(r.x + dx, r.y + HEADER_HEIGHT + row * ROW_HEIGHT + ROW_HEIGHT / 2);
  };
  /** 포인터를 테이블 헤더에 올려 띄운 연결 손잡이(side 1 오른쪽, -1 왼쪽) 가운데의 화면 좌표 */
  const grab = (tableId: string, side: 1 | -1 = 1) => {
    const t = rect(tableId);
    ui.pointerMove(p(s(t.x + t.w / 2, t.y + HEADER_HEIGHT / 2)));
    const h = ui.connectHandles().find((x) => x.tableId === tableId && x.side === side);
    if (!h) throw new Error(`no handle ${tableId}`);
    return s(h.rect.x + h.rect.w / 2, h.rect.y + h.rect.h / 2);
  };
  const drag = (from: { x: number; y: number }, to: { x: number; y: number }) => {
    ui.pointerDown(p(from));
    ui.pointerMove(p({ x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }));
    ui.pointerMove(p(to));
    ui.pointerUp(p(to));
  };
  const key = (k: string, mods: { shift?: boolean; ctrl?: boolean; meta?: boolean } = {}) =>
    ui.keyDown({ key: k, ...mods });
  const tap = (k: string, mods: { shift?: boolean } = {}) => {
    const handled = key(k, mods);
    ui.keyUp(k);
    return handled;
  };
  const json = () => JSON.stringify(store.getSchema());
  return {
    store,
    data,
    ui,
    rect,
    s,
    p,
    rowPoint,
    grab,
    drag,
    key,
    tap,
    json,
    rejections,
    focusEvents,
    changes: () => changes,
    viewport: () => viewport,
  };
}

const ids = (sel: { items(): { id: string }[] }) => sel.items().map((e) => e.id);

describe('T-040 관계 만들기 드래그', () => {
  // SPEC-REL-001 M2 개정 A5(REQ-ENG-014 놓는 곳): 부모 키가 1컬럼이면 컬럼 행에 놓을 때 그 컬럼을 자식 컬럼으로 고른다.
  // 예전에 놓던 C.name 행(VARCHAR)은 A.a_id(BIGINT)와 타입이 달라 사전 검사가 거부하므로, 규칙 결과(새 FK 컬럼)를 보는 이 시험은
  // C의 헤더에 놓는다(헤더 = 관계 만들기 규칙, REQ-REL-013). 판정(관계·FK 컬럼·실행 취소 한 번)은 그대로다
  it('A의 연결 손잡이에서 C의 헤더로 끌어 놓으면 A → C 관계와 C의 FK 컬럼, 실행 취소 한 번으로 둘 다 사라진다', () => {
    const m = setup(connectSchema());
    const before = m.json();
    const from = m.grab('A');
    const c = m.rect('C');
    const to = m.s(c.x + c.w / 2, c.y + HEADER_HEIGHT / 2);
    m.ui.pointerDown(m.p(from));
    m.ui.pointerMove(m.p(to));
    expect(m.ui.state.mode).toBe('connecting');
    // 연결 미리보기(꺾은선 두 토막)
    expect(m.ui.overlay(1).length).toBe(2);
    m.ui.pointerUp(m.p(to));
    const after = m.store.getSchema();
    expect(after.relationships.some((r) => r.parentTableId === 'A' && r.childTableId === 'C')).toBe(
      true,
    );
    expect(after.tables.find((t) => t.id === 'C')?.columns.map((c) => c.physicalName)).toContain(
      'a_id',
    );
    // 미리보기는 지워진다. SPEC-REL-001 M3(REQ-REL-015): 만든 관계가 선택되므로 그 관계의 재연결 손잡이 표시(8px 정사각형 둘)가 남고,
    // M4(REQ-REL-020): 그 관계에 세로 선분이 있으면 통로 손잡이 표시(같은 모양) 하나가 더 있다
    expect(m.ui.overlay(1).map((o) => [o.w, o.h])).toEqual([
      [8, 8],
      [8, 8],
      ...m.ui.laneHandles().map(() => [8, 8]),
      // 내장 UI가 없으면 포인터 아래 테이블(C)의 연결 손잡이도 엔진이 네모로 그린다
      ...m.ui.connectHandles().map(() => [8, 8]),
    ]);
    expect(m.ui.laneHandles()).toHaveLength(1);
    m.store.undo();
    expect(m.json()).toBe(before);
    expect(m.store.canUndo()).toBe(false);
  });

  it('같은 테이블이나 빈 곳에 놓으면 명령이 없다', () => {
    const m = setup(connectSchema());
    const before = m.json();
    m.drag(m.grab('A'), m.rowPoint('A', 1, 60));
    m.drag(m.grab('A'), m.s(-50, -50));
    expect(m.json()).toBe(before);
    expect(m.rejections).toEqual([]);
  });

  it('거부되면 모델은 그대로이고 마지막 포인터 위치 기준으로 이유를 띄운다', () => {
    const m = setup(connectSchema());
    // A → C가 식별이면 C → A 식별은 고리라 거부된다
    m.store.execute({
      type: 'addRelationship',
      relationship: {
        parentTableId: 'A',
        childTableId: 'C',
        identifying: true,
        parentCardinality: 'one',
        childCardinality: 'zeroOrMany',
      },
    });
    m.ui.setConnectPreset('identifying');
    const before = m.json();
    const to = m.rowPoint('A', 1, 60);
    m.drag(m.grab('C'), to);
    expect(m.json()).toBe(before);
    expect(m.rejections).toHaveLength(1);
    expect(m.rejections[0]?.message).not.toBe('');
    expect(m.rejections[0]?.anchor).toEqual({ kind: 'pointer', x: to.x, y: to.y });
  });

  it('관계선이 붙은 행이라도 테이블 안의 가장자리를 끌면 테이블이 움직인다(연결은 옆 손잡이에서만, 2026-12-22)', () => {
    const m = setup(keyboardSchema());
    // r1은 T1 오른쪽, c1 행에 붙는다
    const r = m.rect('T1');
    m.ui.pointerDown(m.p(m.rowPoint('T1', 0, r.w - 2)));
    expect(m.ui.state.mode).toBe('dragging');
    m.ui.cancel();
  });

  it('멀리 단계(배율 0.3)에서는 구역을 나누지 않아 가장자리를 눌러도 테이블 드래그다', () => {
    const m = setup(connectSchema(), {}, { x: -100, y: -100, zoom: 0.3 });
    m.ui.pointerDown(m.p(m.rowPoint('A', 0, 2)));
    expect(m.ui.state.mode).toBe('dragging');
    m.ui.cancel();
  });
});

// SPEC-REL-001 M2 개정 A5(SPEC-ENGINE-001 design.md §6.1 구역 크기): 연결 손잡이(24 CSS px)의 안쪽 반 12px이 가장자리 구역이 되어
// 순서 손잡이 구역이 옆면 안쪽 6~18px에서 12~24px로 옮겨졌다. 그래서 순서 손잡이를 누르는 점을 왼쪽 끝에서 10 → 16 월드 px(배율 1)로 바꿨다.
// 판정(놓을 자리·영역 제한·실행 취소)은 그대로다
describe('T-042 컬럼 순서 드래그', () => {
  it('PK 영역의 컬럼(c1)은 나머지 영역(c3 행)으로 옮길 수 없다: 표시선도 명령도 없다(T-069 영역 제한)', () => {
    const m = setup(keyboardSchema());
    const from = m.rowPoint('T1', 0, 16);
    const to = m.rowPoint('T1', 2, 16);
    m.ui.pointerDown(m.p(from));
    m.ui.pointerMove(m.p(to));
    expect(m.ui.state.mode).toBe('reordering');
    expect(m.ui.overlay(1).length).toBe(0);
    m.ui.pointerUp(m.p(to));
    expect(m.store.getSchema().tables[0]?.columns.map((c) => c.id)).toEqual(['c1', 'c2', 'c3']);
    expect(m.store.canUndo()).toBe(false);
  });

  it('손잡이를 끌어 c3 행에 놓으면 c2가 끝으로 가고, 실행 취소 한 번으로 돌아온다', () => {
    // 표기 개정(T-069): 놓을 자리는 끄는 컬럼이 속한 영역 안으로 제한한다. 나머지 영역의 c2를 끈다(c1은 PK 영역)
    const m = setup(keyboardSchema());
    const from = m.rowPoint('T1', 1, 16);
    const to = m.rowPoint('T1', 2, 16);
    m.ui.pointerDown(m.p(from));
    m.ui.pointerMove(m.p(to));
    expect(m.ui.state.mode).toBe('reordering');
    // 놓을 자리 표시선 하나
    expect(m.ui.overlay(1).length).toBe(1);
    m.ui.pointerUp(m.p(to));
    const cols = () => m.store.getSchema().tables[0]?.columns.map((c) => c.id);
    expect(cols()).toEqual(['c1', 'c3', 'c2']);
    m.store.undo();
    expect(cols()).toEqual(['c1', 'c2', 'c3']);
    expect(m.store.canUndo()).toBe(false);
  });

  it('위로 끌어도 표시선이 하나이고, 제자리에 놓으면 표시도 명령도 없다', () => {
    const m = setup(keyboardSchema());
    m.ui.pointerDown(m.p(m.rowPoint('T1', 2, 16)));
    m.ui.pointerMove(m.p(m.rowPoint('T1', 0, 16)));
    expect(m.ui.overlay(1).length).toBe(1);
    m.ui.pointerMove(m.p(m.rowPoint('T1', 2, 16)));
    expect(m.ui.overlay(1)).toEqual([]);
    m.ui.pointerUp(m.p(m.rowPoint('T1', 2, 16)));
    expect(m.store.canUndo()).toBe(false);
  });
});

describe('T-043 단축키', () => {
  it('Delete는 선택을 지우고(연쇄로 이미 지워진 요소는 건너뜀) 실행 취소 한 번으로 돌아온다', () => {
    const m = setup(keyboardSchema());
    const before = m.json();
    m.ui.selection.replace([
      { kind: 'column', id: 'c1', tableId: 'T1' },
      { kind: 'column', id: 'T2.t1_id', tableId: 'T2' },
    ]);
    expect(m.tap('Delete')).toBe(true);
    const after = m.store.getSchema();
    expect(after.tables[0]?.columns.some((c) => c.id === 'c1')).toBe(false);
    expect(after.tables[1]?.columns.some((c) => c.id === 'T2.t1_id')).toBe(false);
    expect(m.ui.selection.items()).toEqual([]);
    m.store.undo();
    expect(m.json()).toBe(before);
  });

  it('Backspace로 테이블을 지운다. 선택이 없으면 처리하지 않는다', () => {
    const m = setup(keyboardSchema());
    expect(m.tap('Backspace')).toBe(false);
    m.ui.selection.replace([{ kind: 'table', id: 'T3' }]);
    expect(m.tap('Backspace')).toBe(true);
    expect(m.store.getSchema().tables.map((t) => t.id)).toEqual(['T1', 'T2']);
  });

  it('Mod+Z 실행 취소, Mod+Shift+Z·Ctrl+Y 다시 실행 (macOS는 Cmd, 그 밖은 Ctrl)', () => {
    for (const mac of [true, false]) {
      const m = setup(keyboardSchema(), { mac });
      const mod = mac ? { meta: true } : { ctrl: true };
      m.ui.selection.replace([{ kind: 'table', id: 'T3' }]);
      m.tap('Delete');
      expect(m.store.getSchema().tables).toHaveLength(2);
      expect(m.key('z', mod)).toBe(true);
      expect(m.store.getSchema().tables).toHaveLength(3);
      expect(m.key('Z', { ...mod, shift: true })).toBe(true);
      expect(m.store.getSchema().tables).toHaveLength(2);
      m.key('z', mod);
      expect(m.key('y', { ctrl: true })).toBe(true);
      expect(m.store.getSchema().tables).toHaveLength(2);
    }
  });

  it('Mod+A는 모든 테이블을 모델 순서로 선택한다', () => {
    const m = setup(keyboardSchema(), { mac: true });
    expect(m.key('a', { meta: true })).toBe(true);
    expect(ids(m.ui.selection)).toEqual(['T1', 'T2', 'T3']);
  });

  it('방향키는 누르는 동안 한 실행 취소 단위: 오른쪽 3번(반복) 뒤 놓으면 위치 명령 하나, Shift는 10px', () => {
    const m = setup(keyboardSchema());
    m.ui.selection.replace([{ kind: 'table', id: 'T1' }]);
    const pos = () => m.store.getSchema().tables[0]?.position;
    expect(m.key('ArrowRight')).toBe(true);
    m.ui.keyDown({ key: 'ArrowRight', repeat: true });
    m.ui.keyDown({ key: 'ArrowRight', repeat: true });
    // 누르는 동안에는 렌더링 데이터만 움직이고 모델은 그대로다
    expect(pos()).toEqual({ x: 0, y: 0 });
    expect(m.rect('T1').x).toBe(3);
    m.ui.keyUp('ArrowRight');
    expect(pos()).toEqual({ x: 3, y: 0 });
    m.tap('ArrowDown', { shift: true });
    expect(pos()).toEqual({ x: 3, y: 10 });
    m.store.undo();
    expect(pos()).toEqual({ x: 3, y: 0 });
    m.store.undo();
    expect(pos()).toEqual({ x: 0, y: 0 });
  });

  it('방향키를 누른 채 다른 키를 누르거나 초점을 잃으면 그때까지 옮긴 것을 확정한다', () => {
    const m = setup(keyboardSchema());
    m.ui.selection.replace([{ kind: 'table', id: 'T2' }]);
    m.key('ArrowLeft');
    m.key('Tab');
    expect(m.store.getSchema().tables[1]?.position).toEqual({ x: 399, y: 0 });
    m.key('ArrowUp');
    m.ui.focusOut();
    expect(m.store.canUndo()).toBe(true);
  });

  it('옮길 테이블이 없으면 방향키를 처리하지 않는다', () => {
    const m = setup(keyboardSchema());
    expect(m.tap('ArrowRight')).toBe(false);
    m.ui.selection.replace([{ kind: 'relationship', id: 'r1' }]);
    expect(m.tap('ArrowRight')).toBe(false);
  });

  it('F6·Shift+F6·Mod+C·Mod+V·일반 글자는 처리하지 않는다(기본 동작을 막지 않음)', () => {
    const m = setup(keyboardSchema(), { mac: true });
    expect(m.key('F6')).toBe(false);
    expect(m.key('F6', { shift: true })).toBe(false);
    expect(m.key('c', { meta: true })).toBe(false);
    expect(m.key('v', { meta: true })).toBe(false);
    expect(m.key('q')).toBe(false);
    expect(m.focusEvents).toEqual([]);
  });

  it('Escape: 진행 중 동작 취소, 없으면 선택 해제, 선택도 없으면 처리하지 않는다', () => {
    const m = setup(keyboardSchema());
    m.ui.selection.replace([{ kind: 'table', id: 'T1' }]);
    expect(m.key('Escape')).toBe(true);
    expect(m.ui.selection.items()).toEqual([]);
    expect(m.key('Escape')).toBe(false);
  });
});

describe('T-044 2단계 키보드 초점', () => {
  it('AC-ENG-015 (3) 순서: T1 → T2 → T1 → c1 → c2 → c3 → r1 → r2 → c1 → r2, Escape로 T1, ArrowRight로 T1 1px, T2, T3, 밖으로', () => {
    const m = setup(keyboardSchema());
    const seen: string[] = [];
    const step = (k: string, shift = false) => {
      const handled = m.tap(k, { shift });
      seen.push(`${m.ui.focus?.id ?? '-'}:${ids(m.ui.selection).join(',')}`);
      return handled;
    };
    step('Tab');
    step('Tab');
    step('Tab', true);
    step('Enter');
    for (let k = 0; k < 5; k++) step('Tab');
    step('Tab', true);
    expect(seen).toEqual([
      'T1:T1',
      'T2:T2',
      'T1:T1',
      'c1:c1',
      'c2:c2',
      'c3:c3',
      'r1:r1',
      'r2:r2',
      'c1:c1',
      'r2:r2',
    ]);
    expect(m.ui.focus).toEqual({ kind: 'relationship', id: 'r2', level: 'inner', tableId: 'T1' });
    step('Escape');
    expect(m.ui.focus).toEqual({ kind: 'table', id: 'T1', level: 'table', tableId: null });
    expect(m.tap('ArrowRight')).toBe(true);
    expect(m.store.getSchema().tables[0]?.position).toEqual({ x: 1, y: 0 });
    step('Tab');
    step('Tab');
    expect(step('Tab')).toBe(false);
    expect(seen.slice(-4)).toEqual(['T1:T1', 'T2:T2', 'T3:T3', 'T3:T3']);
    expect(m.focusEvents.map((f) => f?.id)).toEqual([
      'T1',
      'T2',
      'T1',
      'c1',
      'c2',
      'c3',
      'r1',
      'r2',
      'c1',
      'r2',
      'T1',
      'T2',
      'T3',
    ]);
  });

  it('Enter는 테이블 안 수준이거나 초점이 없으면 처리하지 않는다', () => {
    const m = setup(keyboardSchema());
    expect(m.tap('Enter')).toBe(false);
  });

  it('setFocus는 선택을 바꾸지 않고 알림을 한 번 낸다. 맞지 않는 대상은 무시한다', () => {
    const m = setup(keyboardSchema());
    m.ui.selection.replace([{ kind: 'column', id: 'c2', tableId: 'T1' }]);
    expect(m.ui.setFocus('T3')).toBe(true);
    expect(m.ui.focus).toEqual({ kind: 'table', id: 'T3', level: 'table', tableId: null });
    const v: FocusValue = { kind: 'column', id: 'c2', level: 'inner', tableId: 'T1' };
    expect(m.ui.setFocus(v)).toBe(true);
    expect(m.ui.setFocus(v)).toBe(true);
    expect(m.ui.focus).toEqual(v);
    expect(m.ui.setFocus('nothing')).toBe(false);
    expect(ids(m.ui.selection)).toEqual(['c2']);
    expect(m.focusEvents).toEqual([
      { kind: 'table', id: 'T3', level: 'table', tableId: null },
      v,
      v,
    ]);
    // 되살린 테이블 안 수준에서 Tab → c3
    m.tap('Tab');
    expect(m.ui.focus?.id).toBe('c3');
  });

  it('초점 요소가 지워지면 초점을 비우고 알림(null)을 낸다', () => {
    const m = setup(keyboardSchema());
    m.ui.setFocus('T3');
    m.store.execute({ type: 'removeTable', tableId: 'T3' });
    expect(m.ui.focus).toBeNull();
    expect(m.focusEvents.at(-1)).toBeNull();
  });

  // SPEC-VIEW-001 M5(design.md §7.5)가 SPEC-UI-003 개정 E8을 바꿨다: 테이블 초점 고리는 상자 셰이더의 포커스 비트(4)로 그리고
  // 겹침 사각형은 쓰지 않는다. 비트는 DOM 초점이 있을 때만 켜진다
  it('테이블 초점은 겹침 사각형 없이 상자 포커스 비트로 그리고, DOM 초점이 있을 때만 켠다(SPEC-VIEW-001 M5)', () => {
    const m = setup(keyboardSchema());
    const bit = () => (m.data.tables.flags.array[m.data.tables.indexOf('T1')] as number) & 4;
    m.ui.setFocus('T1');
    expect(m.ui.overlay(1)).toEqual([]);
    expect(bit()).toBe(0);
    m.ui.focusIn();
    expect(m.ui.overlay(1)).toEqual([]);
    expect(bit()).toBe(4);
    m.ui.focusOut();
    expect(m.ui.overlay(1)).toEqual([]);
    expect(bit()).toBe(0);
  });

  it('초점 요소가 화면 밖이면 화면 안으로 옮긴다', () => {
    const m = setup(keyboardSchema(), {}, { x: 5000, y: 5000, zoom: 1 });
    m.ui.setFocus('T3');
    const v = m.viewport();
    const r = m.rect('T3');
    expect(r.x).toBeGreaterThanOrEqual(v.x);
    expect(r.y).toBeGreaterThanOrEqual(v.y);
    expect(r.x + r.w).toBeLessThanOrEqual(v.x + 1600);
    expect(r.y + r.h).toBeLessThanOrEqual(v.y + 900);
    // 이미 화면 안이면 그대로
    m.ui.setFocus('T3');
    expect(m.viewport()).toEqual(v);
  });
});

describe('T-045 클립보드와 T-041 거부 이유 기준점', () => {
  it('복사: 선택한 테이블의 조각. 테이블이 없으면 null', () => {
    const m = setup(keyboardSchema());
    expect(m.ui.copy()).toBeNull();
    m.ui.selection.replace([{ kind: 'table', id: 'T3' }]);
    expect(m.ui.copy()).toEqual(createClipboardFragment(m.store.getSchema(), ['T3']));
  });

  it('붙여넣기: 포인터가 캔버스 안이면 그 월드 위치에, 같은 조각을 또 붙이면 (+20, +20) 비켜 놓는다', () => {
    const m = setup(keyboardSchema());
    const fragment = createClipboardFragment(keyboardSchema(), ['T3']);
    m.ui.pointerMove(m.p({ x: 600, y: 500 }));
    m.ui.paste(fragment);
    m.ui.paste(fragment);
    const added = m.store.getSchema().tables.slice(3);
    expect(added.map((t) => t.position)).toEqual([
      { x: 500, y: 400 },
      { x: 520, y: 420 },
    ]);
  });

  it('포인터가 밖이면 화면 가운데에 붙인다', () => {
    const m = setup(keyboardSchema());
    m.ui.pointerMove(m.p({ x: 600, y: 500 }));
    m.ui.pointerLeave();
    m.ui.paste(createClipboardFragment(keyboardSchema(), ['T3']));
    expect(m.store.getSchema().tables[3]?.position).toEqual({ x: 700, y: 350 });
  });

  it('읽을 수 없는 붙여넣기: 포인터 안 → 포인터, 밖 + 선택 → 선택 순서가 가장 이른 요소, 둘 다 없으면 가운데. 모델·실행 취소 기록 그대로', () => {
    const m = setup(keyboardSchema());
    const before = m.json();
    m.ui.pointerMove(m.p({ x: 300, y: 200 }));
    m.ui.paste('이건 erd가 아니다 }}}');
    m.ui.pointerLeave();
    m.ui.selection.replace([
      { kind: 'table', id: 'T3' },
      { kind: 'table', id: 'T1' },
    ]);
    m.ui.paste({ text: '%%%' });
    m.ui.selection.clear();
    m.ui.paste('%%%');
    expect(m.json()).toBe(before);
    expect(m.store.canUndo()).toBe(false);
    const r = m.rect('T3');
    expect(m.rejections.map((x) => x.anchor)).toEqual([
      { kind: 'pointer', x: 300, y: 200 },
      { kind: 'element', rect: { x: r.x + 100, y: r.y + 100, w: r.w, h: r.h } },
      { kind: 'center' },
    ]);
    expect(m.rejections.every((x) => x.message.length > 0)).toBe(true);
  });

  it('포인터가 캔버스 범위 밖 좌표로 움직이면(포인터 캡처 중) 밖으로 본다', () => {
    const m = setup(keyboardSchema());
    m.ui.pointerMove(m.p({ x: 1700, y: 100 }));
    m.ui.paste('%%%');
    expect(m.rejections[0]?.anchor).toEqual({ kind: 'center' });
  });
});

describe('T-046 읽기 전용', () => {
  it('드래그·삭제·실행 취소·방향키·붙여넣기·연결·순서 변경은 모델을 바꾸지 않는다. 선택·초점·복사·전체 선택은 동작한다', () => {
    const m = setup(keyboardSchema(), { readOnly: true, mac: true });
    const before = m.json();
    const t1 = m.rect('T1');
    // 헤더 끌기
    m.drag(m.s(t1.x + 50, t1.y + 10), m.s(t1.x + 150, t1.y + 60));
    expect(m.rect('T1')).toEqual(t1);
    expect(ids(m.ui.selection)).toEqual(['T1']);
    expect(m.tap('Delete')).toBe(false);
    expect(m.key('z', { meta: true })).toBe(false);
    expect(m.key('Z', { meta: true, shift: true })).toBe(false);
    expect(m.tap('ArrowRight')).toBe(false);
    m.ui.paste(createClipboardFragment(keyboardSchema(), ['T3']));
    // 연결·순서 변경: 구역을 나누지 않아 컬럼 누르기는 선택이다(순서 손잡이 점 10 → 16은 SPEC-REL-001 개정 A5, T-042 설명 참고)
    m.drag(m.rowPoint('T1', 0, 2), m.rowPoint('T2', 1, 60));
    m.drag(m.rowPoint('T1', 0, 16), m.rowPoint('T1', 2, 16));
    expect(m.json()).toBe(before);
    expect(m.changes()).toBe(0);
    expect(m.rejections).toEqual([]);
    expect(m.tap('Tab')).toBe(true);
    expect(m.ui.focus?.id).toBe('T1');
    expect(m.ui.copy()).not.toBeNull();
    expect(m.key('a', { meta: true })).toBe(true);
    expect(ids(m.ui.selection)).toEqual(['T1', 'T2', 'T3']);
  });
});
