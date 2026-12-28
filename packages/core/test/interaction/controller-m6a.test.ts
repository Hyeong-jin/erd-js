import { describe, expect, it } from 'vitest';
import { createInteraction, type PointerInput } from '../../src/interaction/controller.js';
import { createStore } from '../../src/model/store.js';
import type { Schema } from '../../src/model/types.js';
import { createRenderData, HEADER_HEIGHT, ROW_HEIGHT } from '../../src/render/render-data/index.js';
import { createSpatialIndex } from '../../src/render/spatial-index/index.js';
import { syncStore } from '../../src/render/store-sync.js';
import { DARK_THEME } from '../../src/render/theme.js';
import { keyboardSchema } from '../support/keyboard-schema.js';

// M6a 보기 옵션과 상호작용 (T-050 접기, T-051 주제 영역 필터, T-052 테마). 화면 상태 x = y = -100, 배율 1.

function setup(schema: Schema) {
  const store = createStore(schema);
  const data = createRenderData(store.getSchema());
  const index = createSpatialIndex(data);
  const viewport = { x: -100, y: -100, zoom: 1 };
  syncStore(store, data, () => undefined);
  const ui = createInteraction(
    {
      store,
      data,
      index,
      getViewport: () => viewport,
      setViewport: () => undefined,
      invalidate: () => undefined,
      size: () => ({ width: 1600, height: 900 }),
      reject: () => undefined,
      focusChanged: () => undefined,
    },
    { marqueeMode: 'intersect', snap: false },
  );
  const p = (x: number, y: number): PointerInput => ({
    id: 1,
    type: 'mouse',
    x: x + 100,
    y: y + 100,
    button: 0,
    shift: false,
  });
  return { store, data, ui, p };
}

describe('접은 테이블', () => {
  // 순서 손잡이 점 10 → 16 월드 px: SPEC-REL-001 개정 A5로 순서 손잡이 구역이 왼쪽 끝 12~24px로 옮겨짐(판정은 그대로)
  it('보이는 PK 행의 손잡이를 눌러도 순서 변경이 아니다(보이는 행과 모델 순서가 달라 순서를 정할 수 없음)', () => {
    const schema = keyboardSchema();
    const m = setup({
      ...schema,
      tables: schema.tables.map((t) => (t.id === 'T1' ? { ...t, collapsed: true } : t)),
    });
    const r = m.data.tables.rect(m.data.tables.indexOf('T1'));
    const y = r.y + HEADER_HEIGHT + ROW_HEIGHT / 2;
    m.ui.pointerDown(m.p(r.x + 16, y));
    m.ui.pointerMove(m.p(r.x + 16, y + 60));
    expect(m.ui.state.mode).not.toBe('reordering');
    m.ui.cancel();
    // 펼친 테이블은 그대로 순서 변경
    const open = setup(keyboardSchema());
    const r2 = open.data.tables.rect(open.data.tables.indexOf('T1'));
    open.ui.pointerDown(open.p(r2.x + 16, r2.y + HEADER_HEIGHT + ROW_HEIGHT / 2));
    open.ui.pointerMove(open.p(r2.x + 16, r2.y + HEADER_HEIGHT + ROW_HEIGHT * 2.5));
    expect(open.ui.state.mode).toBe('reordering');
    open.ui.cancel();
  });
});

describe('주제 영역 필터', () => {
  it('Tab 초점 이동은 영역 밖(숨긴) 테이블을 건너뛴다', () => {
    const m = setup({
      ...keyboardSchema(),
      subjectAreas: [{ id: 'sa', name: '영역', tableIds: ['T1', 'T3'] }],
      view: { names: 'logical', notation: 'ie', visibleFields: [], subjectAreaId: 'sa' },
    });
    m.ui.keyDown({ key: 'Tab' });
    m.ui.keyUp('Tab');
    expect(m.ui.focus?.id).toBe('T1');
    m.ui.keyDown({ key: 'Tab' });
    m.ui.keyUp('Tab');
    expect(m.ui.focus?.id).toBe('T3');
  });

  // 사용자 결정(2026-11-09): 전체 선택은 "보이는 것만 선택 (권장)"
  it('Mod+A는 주제 영역 필터로 보이는 테이블만 모델 순서로 선택한다(숨긴 테이블은 고르지 않는다)', () => {
    const m = setup({
      ...keyboardSchema(),
      subjectAreas: [{ id: 'sa', name: '영역', tableIds: ['T3', 'T1'] }],
      view: { names: 'logical', notation: 'ie', visibleFields: [], subjectAreaId: 'sa' },
    });
    expect(m.ui.keyDown({ key: 'a', ctrl: true })).toBe(true);
    expect(m.ui.selection.ids()).toEqual(['T1', 'T3']);
  });

  it('필터를 지우면 Mod+A가 다시 모든 테이블을 고른다', () => {
    const m = setup({
      ...keyboardSchema(),
      subjectAreas: [{ id: 'sa', name: '영역', tableIds: ['T1'] }],
      view: { names: 'logical', notation: 'ie', visibleFields: [], subjectAreaId: 'sa' },
    });
    m.store.execute({
      type: 'setView',
      view: { names: 'logical', notation: 'ie', visibleFields: [] },
    });
    expect(m.ui.keyDown({ key: 'a', ctrl: true })).toBe(true);
    expect(m.ui.selection.ids()).toEqual(['T1', 'T2', 'T3']);
  });
});

describe('계보 조명 다시 그리기', () => {
  it('컬럼만 고르거나 풀어도(상자 선택 비트가 그대로여도) 다음 프레임을 건다 — 계보 조명이 선택에 따라 바뀐다', () => {
    const store = createStore(keyboardSchema());
    const data = createRenderData(store.getSchema());
    const index = createSpatialIndex(data);
    let invalidated = 0;
    const ui = createInteraction(
      {
        store,
        data,
        index,
        getViewport: () => ({ x: -100, y: -100, zoom: 1 }),
        setViewport: () => undefined,
        invalidate: () => invalidated++,
        size: () => ({ width: 1600, height: 900 }),
        reject: () => undefined,
        focusChanged: () => undefined,
      },
      { marqueeMode: 'intersect', snap: false },
    );
    const r = data.tables.rect(data.tables.indexOf('T1'));
    const at = { x: r.x + r.w / 2 + 100, y: r.y + HEADER_HEIGHT + ROW_HEIGHT / 2 + 100 };
    const p = (pt: { x: number; y: number }): PointerInput => ({
      id: 1,
      type: 'mouse',
      ...pt,
      button: 0,
      shift: false,
    });
    ui.pointerDown(p(at));
    ui.pointerUp(p(at));
    expect(ui.selection.items()).toEqual([{ kind: 'column', id: 'c1', tableId: 'T1' }]);
    expect(invalidated).toBeGreaterThan(0);
    const before = invalidated;
    ui.pointerDown(p({ x: 5, y: 5 }));
    ui.pointerUp(p({ x: 5, y: 5 }));
    expect(ui.selection.items()).toEqual([]);
    expect(invalidated).toBeGreaterThan(before);
  });
});

describe('테마', () => {
  it('영역 선택 사각형 색은 지금 테마를 따른다', () => {
    const m = setup(keyboardSchema());
    m.data.setTheme(DARK_THEME);
    m.ui.pointerDown(m.p(-80, -80));
    m.ui.pointerMove(m.p(-40, -40));
    const fill = m.ui.overlay(1)[0];
    expect(fill?.color.slice(0, 3)).toEqual([...DARK_THEME.selectionGlow]);
    m.ui.cancel();
  });
});
