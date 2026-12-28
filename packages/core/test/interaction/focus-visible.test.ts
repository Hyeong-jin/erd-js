import { describe, expect, it } from 'vitest';
import { createInteraction, type PointerInput } from '../../src/interaction/controller.js';
import { reconnectHandleRect } from '../../src/interaction/connect.js';
import type { FocusValue } from '../../src/interaction/focus.js';
import { createStore } from '../../src/model/store.js';
import type { Schema, Viewport } from '../../src/model/types.js';
import { endDistance } from '../../src/render/notation.js';
import { tableBoxColorAt, TABLE_BOX_FS } from '../../src/render/pipelines/table-box.js';
import { createRenderData, HEADER_HEIGHT, ROW_HEIGHT } from '../../src/render/render-data/index.js';
import { BOX_FLAG_FOCUSED } from '../../src/render/render-data/tables.js';
import { createSpatialIndex } from '../../src/render/spatial-index/index.js';
import { syncStore } from '../../src/render/store-sync.js';
import { DARK_THEME, LIGHT_THEME } from '../../src/render/theme.js';
import { keyboardSchema } from '../support/keyboard-schema.js';

// SPEC-VIEW-001 M5 — 키보드 포커스 표시(design.md §7.1·§7.2·§7.5, AC-VIEW-020·021).
// 표시 = 키보드 방식 상태 ∧ 캔버스 호스트가 DOM 초점을 가짐. 테이블은 상자 셰이더의 포커스 비트(바깥 고리),
// 컬럼 행·관계는 컨트롤러 겹침 사각형(행 고리 4, 관계 끝 빈 네모 8), 칸 고리는 포인터·키보드 모두 보인다(색만 focus).
// 화면 상태 x = y = -100, 배율 1 → 화면 좌표 = 월드 좌표 + 100. 캔버스 1600 × 900.

function setup(
  schema: Schema = keyboardSchema(),
  viewport0: Viewport = { x: -100, y: -100, zoom: 1 },
) {
  const store = createStore(schema);
  const data = createRenderData(store.getSchema());
  const index = createSpatialIndex(data);
  let viewport = viewport0;
  const focusEvents: (FocusValue | null)[] = [];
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
      focusChanged: (focus) => focusEvents.push(focus),
    },
    { marqueeMode: 'intersect', snap: false },
  );
  store.subscribe(() => ui.pruneSelection());
  const rect = (id: string) => data.tables.rect(data.tables.indexOf(id));
  const focused = (): string[] => {
    const out: string[] = [];
    for (let i = 0; i < data.tables.count; i++) {
      if (((data.tables.flags.array[i] as number) & BOX_FLAG_FOCUSED) !== 0) {
        out.push(data.tables.idAt(i) as string);
      }
    }
    return out;
  };
  const p = (x: number, y: number): PointerInput => ({
    id: 1,
    type: 'mouse',
    x,
    y,
    button: 0,
    shift: false,
  });
  const click = (x: number, y: number) => {
    ui.pointerDown(p(x, y));
    ui.pointerUp(p(x, y));
  };
  const tap = (k: string) => {
    const handled = ui.keyDown({ key: k });
    ui.keyUp(k);
    return handled;
  };
  const focusColor = [...data.theme.focus, 1];
  const focusRects = (zoom = 1) =>
    ui.overlay(zoom).filter((r) => r.color.every((c, k) => c === focusColor[k]));
  return { store, data, ui, rect, focused, click, tap, focusRects, focusEvents };
}

const bbox = (rects: readonly { x: number; y: number; w: number; h: number }[]) => {
  const minX = Math.min(...rects.map((r) => r.x));
  const minY = Math.min(...rects.map((r) => r.y));
  const maxX = Math.max(...rects.map((r) => r.x + r.w));
  const maxY = Math.max(...rects.map((r) => r.y + r.h));
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
};

describe('AC-VIEW-021 키보드 방식 상태와 표시', () => {
  it('BOX_FLAG_FOCUSED는 비트 4(쓰는 비트 1·2·최상위와 겹치지 않음)', () => {
    expect(BOX_FLAG_FOCUSED).toBe(4);
  });

  it('setFocus는 키보드 방식을 켜지만 DOM 초점이 없으면 표시하지 않는다. focusIn 뒤에 테이블 포커스 비트가 켜진다', () => {
    const m = setup();
    m.ui.setFocus('T1');
    expect(m.focused()).toEqual([]);
    m.ui.focusIn();
    expect(m.focused()).toEqual(['T1']);
    // 테이블 고리는 상자 셰이더가 그린다: 겹침 사각형이 없다
    expect(m.focusRects()).toEqual([]);
  });

  it('캔버스를 포인터로 누르면 숨고, 다음 키보드 포커스 변화에서 다시 보인다', () => {
    const m = setup();
    m.ui.focusIn();
    m.ui.setFocus('T1');
    expect(m.focused()).toEqual(['T1']);
    // 빈 곳 누름: 포커스 값은 그대로, 표시만 꺼짐
    m.click(1500, 850);
    expect(m.ui.focus?.id).toBe('T1');
    expect(m.focused()).toEqual([]);
    // 키보드 이동(Tab → 다음 테이블)
    m.tap('Tab');
    expect(m.ui.focus?.id).toBe('T2');
    expect(m.focused()).toEqual(['T2']);
  });

  it('캔버스가 처리하는 키는 포커스가 그대로여도 키보드 방식을 켠다(테이블 수준 →는 테이블 옮기기, AC-VIEW-021 (2))', () => {
    const m = setup();
    m.ui.focusIn();
    m.ui.setFocus('T1');
    m.click(1500, 850);
    expect(m.focused()).toEqual([]);
    m.tap('ArrowRight');
    expect(m.ui.focus?.id).toBe('T1');
    expect(m.focused()).toEqual(['T1']);
    // 스페이스(화면 끌기 준비)는 키보드 방식을 켜지 않는다
    m.click(1500, 850);
    m.ui.keyDown(' ');
    m.ui.keyUp(' ');
    expect(m.focused()).toEqual([]);
  });

  it('DOM 초점을 잃으면 표시만 숨고 상태는 남는다(되찾으면 다시 보임)', () => {
    const m = setup();
    m.ui.focusIn();
    m.ui.setFocus('T1');
    m.ui.focusOut();
    expect(m.focused()).toEqual([]);
    expect(m.ui.focus?.id).toBe('T1');
    m.ui.focusIn();
    expect(m.focused()).toEqual(['T1']);
  });

  it('키보드 포커스(keyboardFocus, focusElement 경로)도 키보드 방식을 켜고, 같은 값이면 알리지 않는다', () => {
    const m = setup();
    m.ui.focusIn();
    m.click(1500, 850);
    m.ui.keyboardFocus('T3');
    expect(m.focused()).toEqual(['T3']);
    expect(m.focusEvents.at(-1)).toEqual({
      kind: 'table',
      id: 'T3',
      level: 'table',
      tableId: null,
    });
    const count = m.focusEvents.length;
    m.ui.keyboardFocus('T3');
    expect(m.focusEvents.length).toBe(count);
  });

  it('포커스가 다른 테이블로 옮으면 앞 테이블의 비트는 꺼진다', () => {
    const m = setup();
    m.ui.focusIn();
    m.ui.setFocus('T1');
    m.ui.setFocus('T2');
    expect(m.focused()).toEqual(['T2']);
  });

  it('포커스 테이블을 다시 쓰는 모델 변경(이름 바꿈) 뒤에도 비트가 남고, 지우면 비트가 없다', () => {
    const m = setup();
    m.ui.focusIn();
    m.ui.setFocus('T1');
    m.store.execute({ type: 'updateTable', tableId: 'T1', set: { logicalName: '바뀐 이름' } });
    expect(m.focused()).toEqual(['T1']);
    m.store.execute({ type: 'removeTable', tableId: 'T1' });
    expect(m.focused()).toEqual([]);
  });
});

describe('AC-VIEW-020 컬럼 행·관계·칸 포커스 겹침 사각형', () => {
  it('컬럼 행 포커스(inner): 행 둘레 2 CSS px 고리 사각형 4개, focus 색', () => {
    const m = setup();
    m.ui.focusIn();
    m.ui.setFocus('c2');
    const rects = m.focusRects();
    expect(rects).toHaveLength(4);
    const r = m.rect('T1');
    // c2는 표시 순서 둘째 행(c1 PK 다음)
    expect(bbox(rects)).toEqual({
      x: r.x,
      y: r.y + HEADER_HEIGHT + ROW_HEIGHT,
      w: r.w,
      h: ROW_HEIGHT,
    });
    for (const q of rects) expect(Math.min(q.w, q.h)).toBe(2);
    // 배율 2면 월드 1(= 2 CSS px)
    expect(Math.min(...m.focusRects(2).map((q) => Math.min(q.w, q.h)))).toBe(1);
  });

  it('관계 포커스(inner): 양끝 손잡이와 같은 중심의 12 CSS px 빈 네모 두 개(사각형 8개)', () => {
    const m = setup();
    m.ui.focusIn();
    m.ui.setFocus('r1');
    const rects = m.focusRects();
    expect(rects).toHaveLength(8);
    const ends = m.data.edgeEnds(m.data.edges.slotOf('r1'));
    if (!ends) throw new Error('no ends');
    const rel = m.store.getSchema().relationships.find((x) => x.id === 'r1');
    if (!rel) throw new Error('no r1');
    const centers = (['parent', 'child'] as const).map((end) => {
      const at = ends[end];
      const card = end === 'parent' ? rel.parentCardinality : rel.childCardinality;
      const h = reconnectHandleRect(
        at.x,
        at.y,
        at.side,
        endDistance(m.data.view.notation, end, card),
        1,
      );
      return { x: h.x + h.w / 2, y: h.y + h.h / 2 };
    });
    for (const [k, c] of centers.entries()) {
      const square = bbox(rects.slice(k * 4, k * 4 + 4));
      expect(square).toEqual({ x: c.x - 6, y: c.y - 6, w: 12, h: 12 });
    }
  });

  it('칸 포커스: 칸 고리가 focus 색이고 selectionLine 색이 아니다. 포인터로 누른 칸도 보인다', () => {
    const m = setup();
    m.ui.focusIn();
    const r = m.rect('T1');
    // c2 행 이름 칸 가운데쯤(왼쪽 끝 + 40)
    m.click(r.x + 40 + 100, r.y + HEADER_HEIGHT + ROW_HEIGHT * 1.5 + 100);
    expect(m.ui.focus?.level).toBe('cell');
    const rects = m.focusRects();
    expect(rects).toHaveLength(4);
    const orange = [...m.data.theme.selectionLine, 1];
    // 남는 선택색은 호버 행의 연결 손잡이 점(8px 정사각형)뿐이다 — 칸 고리 모양(2px 두께 막대)은 선택색이 아니다
    const orangeRects = m.ui.overlay(1).filter((q) => q.color.every((c, k) => c === orange[k]));
    expect(orangeRects.every((q) => q.w === 8 && q.h === 8)).toBe(true);
    // 칸 고리가 있으면 행 고리는 없다(행 고리 대신, design.md §6.2)
    m.tap('ArrowRight');
    expect(m.ui.focus?.level).toBe('cell');
    expect(m.focusRects()).toHaveLength(4);
  });

  it('표시가 꺼져 있으면(DOM 초점 없음) 행·관계 사각형이 없다', () => {
    const m = setup();
    m.ui.setFocus('c2');
    expect(m.focusRects()).toEqual([]);
    m.ui.setFocus('r1');
    expect(m.focusRects()).toEqual([]);
  });
});

describe('AC-VIEW-020 테이블 바깥 고리(상자 셰이더와 CPU 쌍둥이)', () => {
  const base = { width: 200, height: 120, hasPk: true, band: 'near' as const };
  it('포커스 테이블: 테두리 밖 2~4 CSS px 띠는 focus, 안쪽 테두리·본문은 그대로', () => {
    for (const theme of [LIGHT_THEME, DARK_THEME]) {
      for (const cssPx of [1, 0.5]) {
        const at = (x: number, y: number, selected = false) =>
          tableBoxColorAt({
            ...base,
            x,
            y,
            cssPx,
            selected,
            focused: true,
            headerColor: theme.tableHeader,
            theme,
          });
        expect(at(-3 * cssPx, 60)).toEqual(theme.focus);
        expect(at(100, -3.5 * cssPx)).toEqual(theme.focus);
        expect(at(200 + 3 * cssPx, 60)).toEqual(theme.focus);
        // 안쪽은 포커스와 상관없다: 선택 테두리·본문
        expect(at(0.5 * cssPx, 60, true)).toEqual(theme.selectionLine);
        expect(at(100, 60)).toEqual(theme.tableBody);
      }
    }
  });

  it('미니맵(overview)과 포커스가 아닌 테이블은 띠를 칠하지 않는다', () => {
    const theme = LIGHT_THEME;
    const at = (focused: boolean, band: 'near' | 'overview') =>
      tableBoxColorAt({
        ...base,
        band,
        x: -3,
        y: 60,
        cssPx: 1,
        selected: false,
        focused,
        headerColor: theme.tableHeader,
        theme,
      });
    expect(at(false, 'near')).not.toEqual(theme.focus);
    expect(at(true, 'overview')).not.toEqual(theme.focus);
  });

  it('조각 셰이더는 포커스 비트(4)와 focus 색 유니폼을 쓴다', () => {
    expect(TABLE_BOX_FS).toContain('uniform vec3 u_focus;');
    expect(TABLE_BOX_FS).toMatch(/v_flags & 4u/);
  });
});
