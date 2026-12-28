import { describe, expect, it } from 'vitest';
import { createInteraction, type PointerInput } from '../../src/interaction/controller.js';
import { createStore } from '../../src/model/store.js';
import { MAX_OVERLAY_RECTS } from '../../src/render/pipelines/overlay.js';
import { createRenderData, HEADER_HEIGHT, ROW_HEIGHT } from '../../src/render/render-data/index.js';
import { createSpatialIndex } from '../../src/render/spatial-index/index.js';
import { syncStore } from '../../src/render/store-sync.js';
import { keyboardSchema } from '../support/keyboard-schema.js';

// SPEC-VIEW-001 M5 AC-VIEW-025: 겹침 사각형 예산(design.md §6.2). 여섯 상황 각각 표의 수 이하, 상한 16은 그대로.
// 관계 r1(T1 → T2)을 하나만 골라 재연결·통로 손잡이(최대 5)가 늘 있는 가장 나쁜 쪽으로 잰다.
// 화면 상태 x = y = -100, 배율 1 → 화면 좌표 = 월드 좌표 + 100.

function setup() {
  const store = createStore(keyboardSchema());
  const data = createRenderData(store.getSchema());
  const index = createSpatialIndex(data);
  let viewport = { x: -100, y: -100, zoom: 1 };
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
    },
    { marqueeMode: 'intersect', snap: true },
  );
  const rect = (id: string) => data.tables.rect(data.tables.indexOf(id));
  const p = (x: number, y: number): PointerInput => ({
    id: 1,
    type: 'mouse',
    x,
    y,
    button: 0,
    shift: false,
  });
  const focusColor = [...data.theme.focus, 1];
  const count = () => {
    const all = m.ui.overlay(1);
    return {
      all: all.length,
      focus: all.filter((r) => r.color.every((c, k) => c === focusColor[k])).length,
    };
  };
  const m = { store, data, ui, rect, p, count };
  /** 키보드 방식으로 r1만 고르고 포커스도 r1(focusElement 경로) */
  const keyboardRel = () => {
    ui.focusIn();
    ui.select([{ kind: 'relationship', id: 'r1' }]);
    ui.keyboardFocus('r1');
  };
  return { ...m, keyboardRel };
}

describe('AC-VIEW-025 겹침 사각형 예산(design.md §6.2)', () => {
  it('상한은 16 그대로다', () => expect(MAX_OVERLAY_RECTS).toBe(16));

  it('범위 선택 끄는 중: 10 이하, 포커스 표시 숨음', () => {
    const m = setup();
    m.keyboardRel();
    m.ui.pointerDown(m.p(1400, 800));
    m.ui.pointerMove(m.p(1300, 700));
    m.ui.pointerMove(m.p(1200, 650));
    expect(m.ui.state.mode).toBe('marquee');
    const c = m.count();
    expect(c.focus).toBe(0);
    expect(c.all).toBeLessThanOrEqual(10);
  });

  it('관계 만들기 끄는 중: 8 이하', () => {
    const m = setup();
    m.keyboardRel();
    const r = m.rect('T1');
    // T1 왼쪽 연결 손잡이에서 아래로 끈다
    m.ui.pointerMove(m.p(r.x + r.w / 2 + 100, r.y + HEADER_HEIGHT / 2 + 100));
    const h = m.ui.connectHandles().find((x) => x.tableId === 'T1' && x.side === -1);
    if (!h) throw new Error('no handle');
    const from = { x: h.rect.x + h.rect.w / 2 + 100, y: h.rect.y + h.rect.h / 2 + 100 };
    m.ui.pointerDown(m.p(from.x, from.y));
    m.ui.pointerMove(m.p(from.x - 60, from.y + 200));
    m.ui.pointerMove(m.p(from.x - 80, from.y + 260));
    expect(m.ui.state.mode).toBe('connecting');
    const c = m.count();
    expect(c.focus).toBe(0);
    expect(c.all).toBeLessThanOrEqual(8);
  });

  it('테이블 끄는 중: 7 이하', () => {
    const m = setup();
    m.keyboardRel();
    const r = m.rect('T3');
    const from = { x: r.x + r.w / 2 + 100, y: r.y + HEADER_HEIGHT / 2 + 100 };
    m.ui.pointerDown(m.p(from.x, from.y));
    m.ui.pointerMove(m.p(from.x + 10, from.y + 5));
    m.ui.pointerMove(m.p(from.x + 20, from.y + 10));
    expect(m.ui.state.mode).toBe('dragging');
    const c = m.count();
    expect(c.focus).toBe(0);
    expect(c.all).toBeLessThanOrEqual(7);
  });

  it('키보드, 관계 포커스: 13 이하(빈 네모 8 + 손잡이)', () => {
    const m = setup();
    m.keyboardRel();
    const c = m.count();
    expect(c.focus).toBe(8);
    expect(c.all).toBeLessThanOrEqual(13);
  });

  it('키보드, 컬럼 행 포커스: 9 이하(행 고리 4 + 손잡이)', () => {
    const m = setup();
    m.ui.focusIn();
    m.ui.setFocus('T1');
    m.ui.keyDown({ key: 'Enter' });
    m.ui.keyUp('Enter');
    expect(m.ui.focus?.level).toBe('inner');
    const c = m.count();
    expect(c.focus).toBe(4);
    expect(c.all).toBeLessThanOrEqual(9);
  });

  it('키보드·포인터, 칸 포커스: 9 이하(칸 고리 4, 행 고리 없음)', () => {
    const m = setup();
    m.ui.focusIn();
    const r = m.rect('T1');
    const at = { x: r.x + 40 + 100, y: r.y + HEADER_HEIGHT + ROW_HEIGHT * 1.5 + 100 };
    m.ui.pointerDown(m.p(at.x, at.y));
    m.ui.pointerUp(m.p(at.x, at.y));
    expect(m.ui.focus?.level).toBe('cell');
    const c = m.count();
    expect(c.focus).toBe(4);
    expect(c.all).toBeLessThanOrEqual(9);
  });
});
