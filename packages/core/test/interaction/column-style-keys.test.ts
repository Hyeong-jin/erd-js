import { describe, expect, it } from 'vitest';
import {
  columnStyleTargets,
  styleCommand,
  toggleStyle,
} from '../../src/interaction/column-style.js';
import {
  createInteraction,
  type ControllerOptions,
  type EditRequest,
} from '../../src/interaction/controller.js';
import { attachDomInput } from '../../src/interaction/dom.js';
import type { CellField, FocusValue } from '../../src/interaction/focus.js';
import { DEFAULT_KEYMAP, KEY_ACTIONS } from '../../src/interaction/shortcuts.js';
import { createStore } from '../../src/model/store.js';
import type { ColumnStyle, Schema } from '../../src/model/types.js';
import { createRenderData } from '../../src/render/render-data/index.js';
import { createSpatialIndex } from '../../src/render/spatial-index/index.js';
import { syncStore } from '../../src/render/store-sync.js';
import { columnOf, s0, s0Styled } from '../support/style-schema.js';

// SPEC-STYLE-001 M2 단축키와 편집 요청 (AC-STY-011·012·016 엔진 몫, design.md §6.1·§6.7). DOM 없이 정규화한 키를 넣고,
// 편집 대상 판정은 dom.ts 연결을 가짜 요소로 지난다.

function setup(schema: Schema = s0(), options: Partial<ControllerOptions> = {}) {
  const store = createStore(schema);
  const data = createRenderData(store.getSchema());
  const index = createSpatialIndex(data);
  let viewport = { x: -100, y: -100, zoom: 1 };
  const requests: EditRequest[] = [];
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
      editRequest: (r) => requests.push(r),
    },
    { marqueeMode: 'intersect', snap: false, ...options },
  );
  store.subscribe(() => ui.pruneSelection());
  const at = (field: CellField, id = 'orders.memo', tableId = 'orders') => {
    const value: FocusValue = { kind: 'column', id, level: 'cell', tableId, field };
    ui.setFocus(value);
  };
  const key = (k: string, mods: Record<string, boolean | string> = {}) =>
    ui.keyDown({ key: k, ...mods });
  const style = (tableId: string, columnId: string): ColumnStyle | undefined =>
    columnOf(store.getSchema(), tableId, columnId).style;
  const zoom = (z: number) => {
    viewport = { ...viewport, zoom: z };
  };
  return { store, data, ui, requests, at, key, style, zoom };
}

/** 컬럼 하나의 꾸밈을 바꾼 S0 */
const s0With = (styles: Record<string, ColumnStyle>): Schema => {
  const s = s0();
  for (const [id, style] of Object.entries(styles)) {
    columnOf(s, id.split('.')[0] as string, id).style = style;
  }
  return s;
};

const MOD = { ctrl: true };

describe('키 지도 동작 다섯(design.md §6.7)', () => {
  it('기본 키: Mod+B·I·U·Shift+X, openColumnStyle은 기본 키 없음', () => {
    expect(DEFAULT_KEYMAP.toggleBold).toEqual(['Mod+B']);
    expect(DEFAULT_KEYMAP.toggleItalic).toEqual(['Mod+I']);
    expect(DEFAULT_KEYMAP.toggleUnderline).toEqual(['Mod+U']);
    expect(DEFAULT_KEYMAP.toggleStrike).toEqual(['Mod+Shift+X']);
    expect(DEFAULT_KEYMAP.openColumnStyle).toEqual([]);
    for (const action of [
      'toggleBold',
      'toggleItalic',
      'toggleUnderline',
      'toggleStrike',
      'openColumnStyle',
    ] as const) {
      expect(KEY_ACTIONS).toContain(action);
    }
  });
});

describe('AC-STY-011 단축키', () => {
  it('(1)(2) 칸 초점에서 Mod+B는 bold를 켜고(처리함), 다시 누르면 style이 없어진다', () => {
    const m = setup();
    m.at('name');
    expect(m.key('b', MOD)).toBe(true);
    expect(m.style('orders', 'orders.memo')).toEqual({ bold: true });
    expect(m.key('b', MOD)).toBe(true);
    expect(m.style('orders', 'orders.memo')).toBeUndefined();
    expect(JSON.stringify(columnOf(m.store.getSchema(), 'orders', 'orders.memo'))).not.toContain(
      'style',
    );
  });

  it('(3) 섞인 두 컬럼(하나만 bold): Mod+B는 둘 다 켜고 undo 한 번으로 시작 상태', () => {
    const m = setup(s0With({ 'orders.memo': { bold: true } }));
    const start = JSON.stringify(m.store.getSchema());
    m.ui.select([
      { kind: 'column', id: 'orders.memo', tableId: 'orders' },
      { kind: 'column', id: 'orders.order_id', tableId: 'orders' },
    ]);
    m.at('name', 'orders.order_id');
    expect(m.key('b', MOD)).toBe(true);
    expect(m.style('orders', 'orders.memo')).toEqual({ bold: true });
    expect(m.style('orders', 'orders.order_id')).toEqual({ bold: true });
    m.store.undo();
    expect(JSON.stringify(m.store.getSchema())).toBe(start);
  });

  it('(4) 두 컬럼이 모두 bold면 Mod+B는 둘 다 끈다', () => {
    const m = setup(s0With({ 'orders.memo': { bold: true }, 'orders.order_id': { bold: true } }));
    m.ui.select([
      { kind: 'column', id: 'orders.memo', tableId: 'orders' },
      { kind: 'column', id: 'orders.order_id', tableId: 'orders' },
    ]);
    m.at('name', 'orders.order_id');
    expect(m.key('b', MOD)).toBe(true);
    expect(m.style('orders', 'orders.memo')).toBeUndefined();
    expect(m.style('orders', 'orders.order_id')).toBeUndefined();
  });

  it('(5) Mod+I·Mod+U·Mod+Shift+X는 italic·underline·strike를 켠다(다른 꾸밈은 그대로)', () => {
    const m = setup(s0With({ 'orders.memo': { color: 'blue' } }));
    m.at('name');
    expect(m.key('i', MOD)).toBe(true);
    expect(m.key('u', MOD)).toBe(true);
    expect(m.key('X', { ...MOD, shift: true })).toBe(true);
    expect(m.style('orders', 'orders.memo')).toEqual({
      color: 'blue',
      italic: true,
      underline: true,
      strike: true,
    });
  });

  it('(6) 테이블 수준 초점(고른 컬럼 없음)에서 Mod+B: 모델 그대로, 처리 안 함', () => {
    const m = setup();
    m.ui.setFocus({ kind: 'table', id: 'orders', level: 'table', tableId: null });
    const before = JSON.stringify(m.store.getSchema());
    expect(m.key('b', MOD)).toBe(false);
    expect(JSON.stringify(m.store.getSchema())).toBe(before);
  });

  it('(7) 편집 대상(input) 안의 Mod+B는 엔진에 닿지 않는다(모델 그대로, 막지 않음)', () => {
    const m = setup();
    m.at('name');
    const listeners = new Map<string, (e: unknown) => void>();
    const element = {
      addEventListener: (type: string, fn: (e: unknown) => void) => listeners.set(type, fn),
      removeEventListener: () => undefined,
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 1600, height: 900 }),
    };
    const detach = attachDomInput(
      element as unknown as HTMLCanvasElement,
      element as unknown as HTMLElement,
      m.ui,
    );
    const before = JSON.stringify(m.store.getSchema());
    let prevented = false;
    const input = { tagName: 'INPUT', value: 'memo' };
    listeners.get('keydown')?.({
      key: 'b',
      code: 'KeyB',
      ctrlKey: true,
      target: input,
      preventDefault: () => {
        prevented = true;
      },
    });
    expect(prevented).toBe(false);
    expect(JSON.stringify(m.store.getSchema())).toBe(before);
    expect(input.value).toBe('memo');
    // 같은 키가 편집 대상이 아닌 곳에서 오면 처리되고 막힌다
    listeners.get('keydown')?.({
      key: 'b',
      code: 'KeyB',
      ctrlKey: true,
      target: element,
      preventDefault: () => {
        prevented = true;
      },
    });
    expect(prevented).toBe(true);
    expect(m.style('orders', 'orders.memo')).toEqual({ bold: true });
    detach();
  });

  it('(8) 읽기 전용에서는 처리하지 않는다(모델 그대로, defaultPrevented 거짓)', () => {
    const m = setup(s0(), { readOnly: true });
    m.at('name');
    const before = JSON.stringify(m.store.getSchema());
    for (const k of ['b', 'i', 'u']) expect(m.key(k, MOD)).toBe(false);
    expect(m.key('X', { ...MOD, shift: true })).toBe(false);
    expect(JSON.stringify(m.store.getSchema())).toBe(before);
  });

  it('(9) 한글 입력기(key ㅠ, code KeyB)도 (1)과 같다', () => {
    const m = setup();
    m.at('name');
    expect(m.key('ㅠ', { ...MOD, code: 'KeyB' })).toBe(true);
    expect(m.style('orders', 'orders.memo')).toEqual({ bold: true });
  });

  it('(10) keymap { toggleBold: null }이면 Mod+B는 아무것도 하지 않는다', () => {
    const m = setup(s0(), { keymap: { toggleBold: null } });
    m.at('name');
    expect(m.key('b', MOD)).toBe(false);
    expect(m.style('orders', 'orders.memo')).toBeUndefined();
  });

  it('macOS에서는 Cmd가 Mod다', () => {
    const m = setup(s0(), { mac: true });
    m.at('name');
    expect(m.key('b', { ctrl: true })).toBe(false);
    expect(m.key('b', { meta: true })).toBe(true);
    expect(m.style('orders', 'orders.memo')).toEqual({ bold: true });
  });
});

describe('AC-STY-012 팝업 열기 동작과 편집 요청', () => {
  const opener = { keymap: { openColumnStyle: ['Alt+S'] } };

  it('(1) 칸 초점에서 Alt+S: 알림 하나(기준 컬럼), 처리함', () => {
    const m = setup(s0(), opener);
    m.at('type');
    expect(m.key('s', { alt: true, code: 'KeyS' })).toBe(true);
    expect(m.requests).toEqual([
      { type: 'columnStyle', tableId: 'orders', columnId: 'orders.memo', source: 'keyboard' },
    ]);
  });

  it('(2) 초점 컬럼이 선택 밖이면 대상은 초점 컬럼 하나(규칙 2)', () => {
    const m = setup(s0(), opener);
    m.ui.select([
      { kind: 'column', id: 'member.email', tableId: 'member' },
      { kind: 'column', id: 'orders.memo', tableId: 'orders' },
    ]);
    m.ui.setFocus({ kind: 'column', id: 'orders.order_id', level: 'inner', tableId: 'orders' });
    expect(m.key('s', { alt: true })).toBe(true);
    expect(m.requests).toEqual([
      { type: 'columnStyle', tableId: 'orders', columnId: 'orders.order_id', source: 'keyboard' },
    ]);
  });

  it('(3) 테이블 수준 초점(고른 것 없음): 알림 없음, 처리 안 함', () => {
    const m = setup(s0(), opener);
    m.ui.setFocus({ kind: 'table', id: 'member', level: 'table', tableId: null });
    expect(m.key('s', { alt: true })).toBe(false);
    expect(m.requests).toEqual([]);
  });

  it('(4) 중간 단계(0.45)에서는 이름 칸이 그려지지 않아 알림 없음', () => {
    const m = setup(s0(), opener);
    m.at('type');
    m.zoom(0.45);
    expect(m.key('s', { alt: true })).toBe(false);
    expect(m.requests).toEqual([]);
  });

  it('(5) 기본 키 지도의 openColumnStyle은 []', () => {
    expect(DEFAULT_KEYMAP.openColumnStyle).toEqual([]);
  });

  it('(6) 읽기 전용에서는 알림 없음, 처리 안 함', () => {
    const m = setup(s0(), { ...opener, readOnly: true });
    m.at('type');
    expect(m.key('s', { alt: true })).toBe(false);
    expect(m.requests).toEqual([]);
  });
});

describe('AC-STY-016 읽기 전용(엔진 몫)', () => {
  it('(2)(3) 꾸밈 든 읽기 전용 에디터에서 Mod+B·openColumnStyle은 모델·알림을 바꾸지 않는다', () => {
    const m = setup(s0Styled(), { readOnly: true, keymap: { openColumnStyle: ['Alt+S'] } });
    m.at('name');
    const before = JSON.stringify(m.store.getSchema());
    expect(m.key('b', MOD)).toBe(false);
    expect(m.key('s', { alt: true })).toBe(false);
    expect(JSON.stringify(m.store.getSchema())).toBe(before);
    expect(m.requests).toEqual([]);
  });
});

describe('대상 규칙과 명령(DS11·DS12, 엔진·UI가 함께 쓰는 함수)', () => {
  const schema = s0With({ 'orders.memo': { bold: true } });
  const memo = { id: 'orders.memo', tableId: 'orders' };
  const orderId = { id: 'orders.order_id', tableId: 'orders' };
  const cell = (id: string, tableId: string): FocusValue => ({
    kind: 'column',
    id,
    level: 'cell',
    tableId,
    field: 'name',
  });

  it('규칙 1: 초점 컬럼이 선택에 있으면 고른 컬럼 모두(선택 차례), 기준은 초점 컬럼', () => {
    const t = columnStyleTargets(schema, cell('orders.order_id', 'orders'), [memo, orderId]);
    expect(t?.targets.map((x) => x.column.id)).toEqual(['orders.memo', 'orders.order_id']);
    expect(t?.anchor.column.id).toBe('orders.order_id');
  });

  it('규칙 2: 초점 컬럼이 선택에 없으면 초점 컬럼 하나', () => {
    const t = columnStyleTargets(schema, cell('member.email', 'member'), [memo, orderId]);
    expect(t?.targets.map((x) => x.column.id)).toEqual(['member.email']);
    expect(t?.anchor.tableId).toBe('member');
  });

  it('규칙 3: 초점이 컬럼이 아니면 고른 컬럼 모두, 기준은 첫 컬럼. 테이블 ID 없이 컬럼 ID만 줘도 찾는다(UI)', () => {
    const table: FocusValue = { kind: 'table', id: 'orders', level: 'table', tableId: null };
    const t = columnStyleTargets(schema, table, [{ id: 'orders' }, { id: 'orders.order_id' }]);
    expect(t?.targets.map((x) => [x.tableId, x.column.id])).toEqual([
      ['orders', 'orders.order_id'],
    ]);
    expect(t?.anchor.column.id).toBe('orders.order_id');
  });

  it('규칙 4: 그 밖에는 대상 없음(null). 같은 컬럼을 두 번 줘도 한 번만', () => {
    expect(columnStyleTargets(schema, null, [])).toBeNull();
    expect(columnStyleTargets(schema, null, [{ id: 'orders' }])).toBeNull();
    const t = columnStyleTargets(schema, null, [memo, memo]);
    expect(t?.targets).toHaveLength(1);
  });

  it('켜고 끄기: 하나라도 없으면 모두 켬(바뀌는 컬럼만), 하나면 updateColumn, 없으면 null', () => {
    const t = columnStyleTargets(schema, null, [memo, orderId]);
    if (!t) throw new Error('no targets');
    expect(toggleStyle(t.targets, 'bold')).toEqual({
      type: 'updateColumn',
      tableId: 'orders',
      columnId: 'orders.order_id',
      set: { style: { bold: true } },
    });
    expect(styleCommand([])).toBeNull();
    const two = toggleStyle(t.targets, 'italic');
    expect(two?.type).toBe('batch');
  });
});
