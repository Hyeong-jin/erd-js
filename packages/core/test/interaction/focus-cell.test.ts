// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import {
  createInteraction,
  type ControllerOptions,
  type PointerInput,
} from '../../src/interaction/controller.js';
import {
  arrowMove,
  cellScope,
  enterMove,
  escapeMove,
  resolveFocus,
  tabMove,
  type CellField,
  type FocusValue,
} from '../../src/interaction/focus.js';
import { createStore } from '../../src/model/store.js';
import type { Column, Schema } from '../../src/model/types.js';
import { createRenderData, HEADER_HEIGHT, ROW_HEIGHT } from '../../src/render/render-data/index.js';
import { createSpatialIndex } from '../../src/render/spatial-index/index.js';
import { syncStore } from '../../src/render/store-sync.js';
import { key, mountKit } from '../ui/kit.js';

// SPEC-UI-003 M1 칸 초점 (REQ-TED-001~003, AC-TED-001~003, AC-TED-025 엔진 사례). DOM 없이 정규화한 입력을 넣는다.
// 화면 상태 x = y = -100, 배율 1 → 화면 좌표 = 월드 좌표 + 100.

const col = (
  table: string,
  name: string,
  dataType: string,
  extra: Partial<Column> = {},
): Column => ({
  id: `${table}.${name}`,
  physicalName: name,
  dataType,
  nullable: false,
  primaryKey: false,
  ...extra,
});

/** 표준 스키마 S0(acceptance.md 공통 조건, e2e/support/ui-m3-harness.ts s0()와 같은 ID) */
const s0 = (): Schema => ({
  version: 1,
  tables: [
    {
      id: 'member',
      physicalName: 'member',
      logicalName: '회원',
      position: { x: 0, y: 0 },
      columns: [
        col('member', 'member_id', 'INT', { primaryKey: true }),
        col('member', 'email', 'VARCHAR', { length: 255, comment: '로그인 이메일' }),
      ],
    },
    {
      id: 'orders',
      physicalName: 'orders',
      logicalName: '주문',
      position: { x: 400, y: 0 },
      columns: [
        col('orders', 'order_id', 'INT', { primaryKey: true }),
        col('orders', 'memo', 'VARCHAR', { length: 100, nullable: true, comment: '메모' }),
        col('orders', 'member_id', 'INT'),
      ],
    },
  ],
  relationships: [
    {
      id: 'r1',
      name: '주문자',
      parentTableId: 'member',
      parentColumnIds: ['member.member_id'],
      childTableId: 'orders',
      childColumnIds: ['orders.member_id'],
      identifying: false,
      parentCardinality: 'one',
      childCardinality: 'zeroOrMany',
    },
  ],
  groups: [],
  subjectAreas: [],
});

function setup(schema: Schema = s0(), options: Partial<ControllerOptions> = {}) {
  const store = createStore(schema);
  const data = createRenderData(store.getSchema());
  const index = createSpatialIndex(data);
  let viewport = { x: -100, y: -100, zoom: 1 };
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
    { marqueeMode: 'intersect', snap: false, ...options },
  );
  store.subscribe(() => ui.pruneSelection());
  const rect = (id: string) => data.tables.rect(data.tables.indexOf(id));
  const p = (x: number, y: number, extra: Partial<PointerInput> = {}): PointerInput => ({
    id: 1,
    type: 'mouse',
    x,
    y,
    button: 0,
    shift: false,
    ...extra,
  });
  /** 테이블의 row번째 행에서 왼쪽 끝으로부터 dx(월드)인 점의 화면 좌표 */
  const rowPoint = (tableId: string, row: number, dx: number) => {
    const r = rect(tableId);
    return { x: r.x + dx + 100, y: r.y + HEADER_HEIGHT + row * ROW_HEIGHT + ROW_HEIGHT / 2 + 100 };
  };
  /** 포인터를 테이블 헤더에 올려 띄운 연결 손잡이(side 1 오른쪽, -1 왼쪽) 가운데의 화면 좌표 */
  const grab = (tableId: string, side: 1 | -1 = 1) => {
    const t = rect(tableId);
    ui.pointerMove(p(t.x + t.w / 2 + 100, t.y + HEADER_HEIGHT / 2 + 100));
    const h = ui.connectHandles().find((x) => x.tableId === tableId && x.side === side);
    if (!h) throw new Error(`no handle ${tableId}`);
    return { x: h.rect.x + h.rect.w / 2 + 100, y: h.rect.y + h.rect.h / 2 + 100 };
  };
  const press = (at: { x: number; y: number }) => {
    ui.pointerDown(p(at.x, at.y));
    ui.pointerUp(p(at.x, at.y));
  };
  const drag = (from: { x: number; y: number }, to: { x: number; y: number }) => {
    ui.pointerDown(p(from.x, from.y));
    ui.pointerMove(p((from.x + to.x) / 2, (from.y + to.y) / 2));
    ui.pointerMove(p(to.x, to.y));
    ui.pointerUp(p(to.x, to.y));
  };
  const tap = (key: string, mods: { shift?: boolean } = {}) => {
    const handled = ui.keyDown({ key, ...mods });
    ui.keyUp(key);
    return handled;
  };
  const json = () => JSON.stringify(store.getSchema());
  const selected = () => ui.selection.items().map((e) => e.id);
  const setZoom = (zoom: number) => {
    viewport = { ...viewport, zoom };
    ui.refreshFocus();
  };
  return {
    store,
    data,
    ui,
    rect,
    p,
    grab,
    rowPoint,
    press,
    drag,
    tap,
    json,
    selected,
    focusEvents,
    setZoom,
  };
}

// 바꾸기 전 코드에서 통과한 특성 시험(plan.md M1 1번, §E): 이 동작은 M1 뒤에도 그대로여야 한다
describe('특성: 테이블 수준 방향키와 구역 끌기', () => {
  it('테이블 수준 초점의 방향키는 선택한 테이블을 1px 옮기고 Shift+방향키는 10px 옮긴다', () => {
    const m = setup();
    m.tap('Tab');
    expect(m.ui.focus).toEqual({ kind: 'table', id: 'member', level: 'table', tableId: null });
    expect(m.tap('ArrowRight')).toBe(true);
    expect(m.store.getSchema().tables[0]?.position).toEqual({ x: 1, y: 0 });
    expect(m.tap('ArrowDown', { shift: true })).toBe(true);
    expect(m.store.getSchema().tables[0]?.position).toEqual({ x: 1, y: 10 });
  });

  it('연결 손잡이에서 문턱을 넘어 다른 테이블 머리에 놓으면 관계가 하나 더 생긴다', () => {
    const m = setup();
    const before = m.store.getSchema().relationships.length;
    const from = m.grab('member');
    const head = m.rect('orders');
    m.drag(from, { x: head.x + 60 + 100, y: head.y + 10 + 100 });
    expect(m.store.getSchema().relationships.length).toBe(before + 1);
  });

  // 지금 사전 검사 그대로: 부모 키 member_id(INT)와 memo(VARCHAR)는 타입이 달라 거부한다(acceptance.md AC-TED-006 (3), interaction/connect.ts:117-124)
  it('연결 손잡이에서 타입이 다른 컬럼 행(memo)에 놓으면 memo를 두고 새 FK 컬럼으로 관계를 만든다', () => {
    const m = setup();
    const before = m.store.getSchema();
    const orders = (s: typeof before) => s.tables.find((t) => t.id === 'orders')?.columns ?? [];
    m.drag(m.grab('member'), m.rowPoint('orders', 1, 60));
    const after = m.store.getSchema();
    expect(after.relationships).toHaveLength(before.relationships.length + 1);
    expect(orders(after)).toHaveLength(orders(before).length + 1);
    expect(after.relationships.at(-1)?.childColumnIds).not.toContain('orders.memo');
  });

  it('순서 손잡이에서 문턱을 넘어 끌면 같은 영역 안에서 컬럼 순서가 바뀐다', () => {
    const m = setup();
    m.drag(m.rowPoint('orders', 2, 16), m.rowPoint('orders', 1, 16));
    const names = m.store.getSchema().tables[1]?.columns.map((c) => c.physicalName);
    expect(names).toEqual(['order_id', 'member_id', 'memo']);
  });

  it('순서 손잡이를 키 영역 위로 끌어도 영역을 넘지 않는다', () => {
    const m = setup();
    const before = m.json();
    m.drag(m.rowPoint('member', 1, 16), m.rowPoint('member', 0, 16));
    expect(m.json()).toBe(before);
  });
});

const cell = (id: string, tableId: string, field: CellField): FocusValue => ({
  kind: 'column',
  id,
  level: 'cell',
  tableId,
  field,
});
const inner = (id: string, tableId: string): FocusValue => ({
  kind: 'column',
  id,
  level: 'inner',
  tableId,
});
const atTable = (id: string): FocusValue => ({ kind: 'table', id, level: 'table', tableId: null });
const addRow = (id: string): FocusValue => ({ kind: 'addRow', id, level: 'inner', tableId: id });

function scoped(schema: Schema = s0(), readOnly = false, near = true) {
  const data = createRenderData(schema);
  return { schema, data, scope: cellScope(data, readOnly, () => near) };
}
// 물리명 칸은 "둘 다" 보기에서 논리명이 있는 컬럼이 있을 때만 자리가 생긴다(view-settings.ts displayNames).
// S0 도우미의 컬럼에는 논리명이 없어서 둘 다 보기 사례는 논리명을 더한 변형을 쓴다(acceptance.md AC-TED-001 (6))
const withView = (visibleFields: string[], names: 'logical' | 'both' = 'logical'): Schema => {
  const base = s0();
  return {
    ...base,
    tables:
      names === 'both'
        ? base.tables.map((t) => ({
            ...t,
            columns: t.columns.map((c) => ({ ...c, logicalName: `${c.physicalName}_논리` })),
          }))
        : base.tables,
    view: { names, notation: 'ie', visibleFields: visibleFields as never },
  };
};
const ALL_FIELDS = ['type', 'pk', 'nn', 'default', 'comment'];
/** 이동 결과의 초점 값(움직이지 않으면 null) */
const moved = (r: { type: string; focus?: FocusValue }): FocusValue | null =>
  r.type === 'move' ? (r.focus as FocusValue) : null;

describe('AC-TED-001 칸 초점 값과 이동 칸 목록', () => {
  it('(1)(2) 진짜 칸과 가상 칸(기본값 자리가 없는 테이블의 default)은 칸 초점으로 되살린다', () => {
    const { schema, scope } = scoped();
    const typed = cell('member.email', 'member', 'type');
    expect(resolveFocus(schema, typed, scope)).toEqual(typed);
    const virtual = cell('member.email', 'member', 'default');
    expect(resolveFocus(schema, virtual, scope)).toEqual(virtual);
  });

  it('(3) CellField에 없는 값은 줄 수준으로 둔다(field 없음, 예외 없음)', () => {
    const { schema, scope } = scoped();
    const bad = { ...cell('member.email', 'member', 'name'), field: 'uq' as CellField };
    const out = resolveFocus(schema, bad, scope);
    expect(out).toEqual(inner('member.email', 'member'));
    expect(out && 'field' in out).toBe(false);
  });

  it('(4)(5)(8) 추가 자리: 읽기 전용이거나 접힌 테이블이면 테이블 수준', () => {
    const edit = scoped();
    expect(resolveFocus(edit.schema, addRow('member'), edit.scope)).toEqual(addRow('member'));
    const ro = scoped(s0(), true);
    expect(resolveFocus(ro.schema, addRow('member'), ro.scope)).toEqual(atTable('member'));
    const base = s0();
    const folded: Schema = {
      ...base,
      tables: base.tables.map((t) => (t.id === 'member' ? { ...t, collapsed: true } : t)),
    };
    const col = scoped(folded);
    expect(resolveFocus(col.schema, addRow('member'), col.scope)).toEqual(atTable('member'));
  });

  it('(6) 이동 칸 목록: 보기 설정과 읽기 전용에 따라', () => {
    const list = (schema: Schema, readOnly = false) =>
      scoped(schema, readOnly).scope.cellsOf('member', 'member.email');
    expect(list(s0())).toEqual(['key', 'name', 'type', 'nn', 'comment', 'default']);
    expect(list(withView(ALL_FIELDS, 'both'))).toEqual([
      'key',
      'name',
      'physical',
      'type',
      'nn',
      'comment',
      'default',
    ]);
    expect(list(withView(['type', 'pk', 'nn', 'comment']))).toEqual([
      'key',
      'name',
      'type',
      'nn',
      'comment',
    ]);
    expect(list(withView(['type', 'nn', 'default', 'comment']))).toEqual([
      'name',
      'type',
      'nn',
      'comment',
      'default',
    ]);
    expect(list(s0(), true)).toEqual(['key', 'name', 'type', 'nn', 'comment']);
  });

  it('(7) 읽기 전용에서 가상 칸 값은 줄 수준으로 둔다', () => {
    const { schema, scope } = scoped(s0(), true);
    expect(resolveFocus(schema, cell('member.email', 'member', 'default'), scope)).toEqual(
      inner('member.email', 'member'),
    );
  });

  it('가까운 단계가 아니면 칸이 없어 칸 값은 줄 수준으로 둔다', () => {
    const { schema, scope } = scoped(s0(), false, false);
    expect(scope.cellsOf('member', 'member.email')).toEqual([]);
    expect(resolveFocus(schema, cell('member.email', 'member', 'name'), scope)).toEqual(
      inner('member.email', 'member'),
    );
  });
});

describe('AC-TED-002 수준별 방향키 계산', () => {
  it('(2) 줄 수준 → 이름 칸, 아래 줄 같은 칸, 오른쪽 칸', () => {
    const { scope } = scoped();
    const a = moved(arrowMove(inner('member.member_id', 'member'), 'right', scope));
    expect(a).toEqual(cell('member.member_id', 'member', 'name'));
    const b = moved(arrowMove(a as FocusValue, 'down', scope));
    expect(b).toEqual(cell('member.email', 'member', 'name'));
    expect(moved(arrowMove(b as FocusValue, 'right', scope))).toEqual(
      cell('member.email', 'member', 'type'),
    );
  });

  it('(3) 왼쪽 끝 key에서 멈추고 오른쪽 끝 가상 default에서 멈춘다', () => {
    const { scope } = scoped();
    const key = cell('member.member_id', 'member', 'key');
    expect(arrowMove(key, 'left', scope).type).toBe('none');
    const virtual = cell('member.member_id', 'member', 'default');
    expect(arrowMove(virtual, 'right', scope).type).toBe('none');
    expect(moved(arrowMove(cell('member.member_id', 'member', 'comment'), 'right', scope))).toEqual(
      virtual,
    );
  });

  it('(4) 마지막 컬럼에서 ↓ → 추가 자리, ↑ → 들어온 칸으로', () => {
    const { scope } = scoped();
    const last = cell('member.email', 'member', 'comment');
    expect(moved(arrowMove(last, 'down', scope))).toEqual(addRow('member'));
    expect(moved(arrowMove(addRow('member'), 'up', scope, 'comment'))).toEqual(last);
    expect(moved(arrowMove(addRow('member'), 'up', scope))).toEqual(
      inner('member.email', 'member'),
    );
    expect(arrowMove(addRow('member'), 'down', scope).type).toBe('none');
    expect(arrowMove(addRow('member'), 'left', scope).type).toBe('none');
  });

  it('(5) 관계 초점에서는 움직이지 않는다', () => {
    const { scope } = scoped();
    const rel: FocusValue = { kind: 'relationship', id: 'r1', level: 'inner', tableId: 'orders' };
    for (const dir of ['up', 'down', 'left', 'right'] as const) {
      expect(arrowMove(rel, dir, scope).type).toBe('none');
    }
  });

  it('첫 컬럼에서 ↑은 그대로, 읽기 전용의 마지막 컬럼에서 ↓도 그대로', () => {
    const { scope } = scoped();
    expect(arrowMove(inner('member.member_id', 'member'), 'up', scope).type).toBe('none');
    const ro = scoped(s0(), true);
    expect(arrowMove(cell('member.email', 'member', 'name'), 'down', ro.scope).type).toBe('none');
  });
});

describe('AC-TED-003 Enter·Escape·Tab 계산', () => {
  it('Escape: 칸 → 줄 → 테이블, 추가 자리 → 테이블', () => {
    const { schema } = scoped();
    expect(moved(escapeMove(schema, cell('member.email', 'member', 'type')))).toEqual(
      inner('member.email', 'member'),
    );
    expect(moved(escapeMove(schema, inner('member.email', 'member')))).toEqual(atTable('member'));
    expect(moved(escapeMove(schema, addRow('member')))).toEqual(atTable('member'));
  });

  it('Enter: 테이블 → 첫 컬럼 줄 → 이름 칸. 컬럼이 없는 테이블은 추가 자리', () => {
    const { schema, scope } = scoped();
    const first = moved(enterMove(schema, atTable('member'), scope));
    expect(first).toEqual(inner('member.member_id', 'member'));
    expect(moved(enterMove(schema, first, scope))).toEqual(
      cell('member.member_id', 'member', 'name'),
    );
    const base = s0();
    const empty: Schema = {
      ...base,
      relationships: [],
      tables: [
        ...base.tables,
        { id: 'e', physicalName: 'e', position: { x: 0, y: 300 }, columns: [] },
      ],
    };
    const e = scoped(empty);
    expect(moved(enterMove(empty, atTable('e'), e.scope))).toEqual(addRow('e'));
  });

  it('Tab: 칸 수준은 줄처럼 움직이고 줄 수준이 된다. 추가 자리의 다음은 첫 관계, 이전은 마지막 컬럼', () => {
    const { schema } = scoped();
    const order = ['member', 'orders'];
    const from = cell('member.member_id', 'member', 'name');
    expect(moved(tabMove(schema, order, from, false))).toEqual(inner('member.email', 'member'));
    const relOf: FocusValue = { kind: 'relationship', id: 'r1', level: 'inner', tableId: 'member' };
    expect(moved(tabMove(schema, order, addRow('member'), false))).toEqual(relOf);
    expect(moved(tabMove(schema, order, addRow('member'), true))).toEqual(
      inner('member.email', 'member'),
    );
  });
});

describe('AC-TED-002·003 키 연결', () => {
  const focusCell = (m: ReturnType<typeof setup>, id: string, tableId: string, field: CellField) =>
    m.ui.setFocus(cell(id, tableId, field));

  it('AC-TED-002 (1)(2)(7) 테이블 수준은 1px 이동, 안으로 들어가면 칸 이동이고 테이블은 움직이지 않는다', () => {
    const m = setup();
    m.tap('Tab');
    m.tap('ArrowRight');
    expect(m.store.getSchema().tables[0]?.position).toEqual({ x: 1, y: 0 });
    const before = m.json();
    m.tap('Enter');
    expect(m.ui.focus).toEqual(inner('member.member_id', 'member'));
    m.tap('ArrowRight');
    expect(m.ui.focus).toEqual(cell('member.member_id', 'member', 'name'));
    m.tap('ArrowDown');
    expect(m.ui.focus).toEqual(cell('member.email', 'member', 'name'));
    m.tap('ArrowRight');
    expect(m.ui.focus).toEqual(cell('member.email', 'member', 'type'));
    expect(m.json()).toBe(before);
  });

  it('AC-TED-002 (3) 왼쪽 두 번은 key에서 멈추고 오른쪽 여섯 번은 가상 default에서 멈춘다', () => {
    const m = setup();
    focusCell(m, 'member.member_id', 'member', 'name');
    m.tap('ArrowLeft');
    m.tap('ArrowLeft');
    expect(m.ui.focus).toEqual(cell('member.member_id', 'member', 'key'));
    const seen: (string | undefined)[] = [];
    for (let k = 0; k < 6; k++) {
      expect(m.tap('ArrowRight')).toBe(true);
      seen.push(m.ui.focus?.field);
    }
    expect(seen).toEqual(['name', 'type', 'nn', 'comment', 'default', 'default']);
  });

  it('AC-TED-002 (4) 마지막 컬럼의 ↓ → 추가 자리, ↑ → 같은 칸', () => {
    const m = setup();
    focusCell(m, 'member.email', 'member', 'comment');
    m.tap('ArrowDown');
    expect(m.ui.focus).toEqual(addRow('member'));
    expect(m.selected()).toEqual(['member']);
    m.tap('ArrowUp');
    expect(m.ui.focus).toEqual(cell('member.email', 'member', 'comment'));
  });

  it('AC-TED-002 (5) 관계 초점의 방향키는 처리하지 않고 모델도 그대로다', () => {
    const m = setup();
    m.ui.setFocus({ kind: 'relationship', id: 'r1', level: 'inner', tableId: 'orders' });
    const before = m.json();
    for (const k of ['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown']) {
      expect(m.tap(k)).toBe(false);
    }
    expect(m.ui.focus?.kind).toBe('relationship');
    expect(m.json()).toBe(before);
  });

  it('테이블 안 Shift+방향키는 처리하지 않고 테이블을 옮기지 않는다', () => {
    const m = setup();
    focusCell(m, 'member.email', 'member', 'name');
    const before = m.json();
    expect(m.tap('ArrowRight', { shift: true })).toBe(false);
    expect(m.json()).toBe(before);
  });

  it('같은 컬럼 안 칸 이동은 선택 알림을 내지 않는다', () => {
    const m = setup();
    m.ui.select([{ kind: 'column', id: 'member.email', tableId: 'member' }]);
    focusCell(m, 'member.email', 'member', 'name');
    const version = m.ui.selection.version;
    m.tap('ArrowRight');
    expect(m.ui.selection.version).toBe(version);
  });

  it('AC-TED-003 (1)(2) Escape: 칸 → 줄(선택 컬럼) → 테이블(선택 테이블)', () => {
    const m = setup();
    focusCell(m, 'member.email', 'member', 'type');
    m.tap('Escape');
    expect(m.ui.focus).toEqual(inner('member.email', 'member'));
    expect(m.selected()).toEqual(['member.email']);
    m.tap('Escape');
    expect(m.ui.focus).toEqual(atTable('member'));
    expect(m.selected()).toEqual(['member']);
  });

  it('AC-TED-003 (3) Enter, Enter, Tab: 줄 → 이름 칸 → 다음 줄(칸 아님)', () => {
    const m = setup();
    m.ui.setFocus(atTable('member'));
    m.tap('Enter');
    expect(m.ui.focus).toEqual(inner('member.member_id', 'member'));
    m.tap('Enter');
    expect(m.ui.focus).toEqual(cell('member.member_id', 'member', 'name'));
    m.tap('Tab');
    expect(m.ui.focus).toEqual(inner('member.email', 'member'));
  });

  it('AC-TED-003 (4) 추가 자리의 Escape → 테이블 수준', () => {
    const m = setup();
    m.ui.setFocus(addRow('member'));
    m.tap('Escape');
    expect(m.ui.focus).toEqual(atTable('member'));
  });

  it('design.md §2.2: 보기에서 칸을 숨기면 이름 칸으로, 칸이 없는 배율이면 줄 수준으로 알림 한 번', () => {
    const m = setup();
    focusCell(m, 'member.email', 'member', 'comment');
    const before = m.focusEvents.length;
    m.store.execute({
      type: 'setView',
      view: { names: 'logical', notation: 'ie', visibleFields: ['type', 'pk', 'nn'] },
    } as never);
    m.ui.refreshFocus();
    expect(m.ui.focus).toEqual(cell('member.email', 'member', 'name'));
    expect(m.focusEvents.length).toBe(before + 1);
  });
});

describe('AC-TED-006 포인터 칸 누름과 구역 순서', () => {
  /** 행 띠에서 그 칸의 가운데 dx */
  const cellMid = (m: ReturnType<typeof setup>, tableId: string, kind: string) => {
    const layout = m.data.layoutAt(m.data.tables.indexOf(tableId));
    const c = layout?.cells.find((x) => x.kind === kind);
    return ((c?.start ?? 0) + (c?.end ?? 0)) / 2;
  };

  it('(1) 칸 누름: 컬럼 단독 선택, 그 칸에 칸 초점', () => {
    const m = setup();
    m.press(m.rowPoint('member', 1, cellMid(m, 'member', 'type')));
    expect(m.selected()).toEqual(['member.email']);
    expect(m.ui.focus).toEqual(cell('member.email', 'member', 'type'));
  });

  it('(2) 행 오른쪽 끝을 문턱 전에 놓으면 마지막 진짜 칸(comment)', () => {
    const m = setup();
    const before = m.json();
    m.press(m.rowPoint('member', 1, m.rect('member').w - 4));
    expect(m.selected()).toEqual(['member.email']);
    expect(m.ui.focus).toEqual(cell('member.email', 'member', 'comment'));
    expect(m.json()).toBe(before);
  });

  it('(4) 순서 손잡이를 문턱 전에 놓으면 첫 진짜 칸(key)', () => {
    const m = setup();
    const before = m.json();
    m.press(m.rowPoint('member', 1, 16));
    expect(m.ui.focus).toEqual(cell('member.email', 'member', 'key'));
    expect(m.json()).toBe(before);
  });

  it('순서 손잡이: 문턱 안의 흔들림이 행 경계를 넘어도 순서를 바꾸지 않는다', () => {
    const m = setup();
    const before = m.json();
    const at = m.rowPoint('orders', 1, 16);
    const edge = { x: at.x, y: at.y + ROW_HEIGHT / 2 - 1 };
    m.ui.pointerDown(m.p(edge.x, edge.y));
    m.ui.pointerMove(m.p(edge.x, edge.y + 2));
    m.ui.pointerUp(m.p(edge.x, edge.y + 2));
    expect(m.json()).toBe(before);
    expect(m.ui.focus).toEqual(cell('orders.memo', 'orders', 'key'));
  });

  it('(6) 칸 초점에서 머리를 누르면 그 테이블의 테이블 수준', () => {
    const m = setup();
    m.press(m.rowPoint('member', 1, cellMid(m, 'member', 'type')));
    const r = m.rect('member');
    m.press({ x: r.x + r.w / 2 + 100, y: r.y + 10 + 100 });
    expect(m.ui.focus).toEqual(atTable('member'));
  });

  it('(7) 칸 초점에서 빈 곳을 누르면 테이블 수준이고 선택이 없다', () => {
    const m = setup();
    m.press(m.rowPoint('member', 1, cellMid(m, 'member', 'type')));
    m.press({ x: 1200, y: 700 });
    expect(m.ui.focus).toEqual(atTable('member'));
    expect(m.selected()).toEqual([]);
  });

  it('(8) 초점이 없을 때 머리 누름은 초점을 바꾸지 않아 첫 Tab은 첫 테이블이다', () => {
    const m = setup();
    const r = m.rect('orders');
    m.press({ x: r.x + r.w / 2 + 100, y: r.y + 10 + 100 });
    expect(m.ui.focus).toBeNull();
    m.tap('Tab');
    expect(m.ui.focus).toEqual(atTable('member'));
  });

  it('Shift 누름과 오른쪽 버튼은 칸 초점을 바꾸지 않는다', () => {
    const m = setup();
    const at = m.rowPoint('member', 1, cellMid(m, 'member', 'type'));
    m.ui.pointerDown(m.p(at.x, at.y, { shift: true }));
    m.ui.pointerUp(m.p(at.x, at.y, { shift: true }));
    expect(m.ui.focus).toBeNull();
    m.ui.pointerDown(m.p(at.x, at.y, { button: 2 }));
    m.ui.pointerUp(m.p(at.x, at.y, { button: 2 }));
    expect(m.ui.focus).toBeNull();
  });

  it('끌기는 칸 초점을 만들지 않는다', () => {
    const m = setup();
    const at = m.rowPoint('member', 1, cellMid(m, 'member', 'type'));
    m.drag(at, { x: at.x + 40, y: at.y + 40 });
    expect(m.ui.focus).toBeNull();
    const moved = m.store.getSchema().tables[0]?.position;
    expect(moved?.x).toBeCloseTo(40, 6);
    expect(moved?.y).toBeCloseTo(40, 6);
  });

  it('읽기 전용: 구역이 없고 칸 누름만 있다', () => {
    const m = setup(s0(), { readOnly: true });
    m.press(m.rowPoint('member', 1, m.rect('member').w - 4));
    expect(m.ui.focus).toEqual(cell('member.email', 'member', 'comment'));
  });

  it('가까운 단계가 아니면 칸 초점을 만들지 않고, 줄이면 칸 초점은 줄 수준으로 내려간다', () => {
    const m = setup();
    m.press(m.rowPoint('member', 1, cellMid(m, 'member', 'type')));
    const before = m.focusEvents.length;
    m.setZoom(0.45);
    expect(m.ui.focus).toEqual(inner('member.email', 'member'));
    expect(m.focusEvents.length).toBe(before + 1);
  });
});

// 칸 수준 초점에서는 초점 툴팁을 보이지 않는다(design.md §6.7, 사용자 결정 2026-11-24). 알림 직후와 350 ms 뒤(표시 지연 300 ms)를 읽는다
describe('AC-TED-003 툴팁', () => {
  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  const mountTip = () => {
    const k = mountKit();
    k.nameRects.set('orders.memo', { x: 400, y: 90, width: 40, height: 12 });
    k.nameRects.set('orders.order_id', { x: 400, y: 60, width: 40, height: 12 });
    return { k, tip: k.part('tooltip') };
  };
  /** 알림 직후와 350 ms 뒤의 hidden */
  const hiddenAfter = async (k: ReturnType<typeof mountKit>, tip: HTMLElement, f: FocusValue) => {
    k.emit('focuschange', f);
    const now = tip.hidden;
    await wait(350);
    return [now, tip.hidden];
  };

  it('(5)~(8) 칸 초점은 툴팁을 닫고, 같은 컬럼 줄 수준으로 돌아와도 열지 않으며, 다른 컬럼 줄 수준은 연다', async () => {
    const { k, tip } = mountTip();
    try {
      k.emit('focuschange', inner('orders.memo', 'orders'));
      await wait(350);
      expect(tip.hidden).toBe(false);
      // (5)
      expect(await hiddenAfter(k, tip, cell('orders.memo', 'orders', 'type'))).toEqual([
        true,
        true,
      ]);
      // (6)
      expect(await hiddenAfter(k, tip, cell('orders.memo', 'orders', 'nn'))).toEqual([true, true]);
      expect(await hiddenAfter(k, tip, cell('orders.order_id', 'orders', 'nn'))).toEqual([
        true,
        true,
      ]);
      // (7) 칸에서 Escape로 같은 컬럼 줄 수준에 돌아온 것과 같은 초점 변화
      expect(await hiddenAfter(k, tip, inner('orders.order_id', 'orders'))).toEqual([true, true]);
      // (8)
      expect(await hiddenAfter(k, tip, inner('orders.memo', 'orders'))).toEqual([true, false]);
    } finally {
      k.destroy();
    }
  });

  it('(9) 줄 수준 툴팁이 열리기 전에 칸 초점으로 가면 열릴 차례였던 툴팁이 취소된다', async () => {
    const { k, tip } = mountTip();
    try {
      k.emit('focuschange', inner('orders.memo', 'orders'));
      expect(await hiddenAfter(k, tip, cell('orders.memo', 'orders', 'name'))).toEqual([
        true,
        true,
      ]);
    } finally {
      k.destroy();
    }
  });

  it('(10) 포인터 hover 툴팁은 칸 초점으로 닫지 않는다', async () => {
    const { k, tip } = mountTip();
    try {
      k.emit('hover', { kind: 'column', id: 'orders.memo', tableId: 'orders' });
      await wait(350);
      expect(tip.hidden).toBe(false);
      expect(await hiddenAfter(k, tip, cell('orders.memo', 'orders', 'type'))).toEqual([
        false,
        false,
      ]);
    } finally {
      k.destroy();
    }
  });

  it('추가 자리는 무시한다: 열린 줄 수준 툴팁이 그대로다', async () => {
    const { k, tip } = mountTip();
    try {
      k.emit('focuschange', inner('orders.memo', 'orders'));
      await wait(350);
      expect(await hiddenAfter(k, tip, addRow('orders'))).toEqual([false, false]);
    } finally {
      k.destroy();
    }
  });
});

describe('R1 내장 UI가 새 초점 값을 받는다', () => {
  it('구역 이동: 캔버스로 돌아오면 떠날 때의 칸 값을 그대로 되돌린다', () => {
    const k = mountKit();
    try {
      const value = cell('orders.memo', 'orders', 'type');
      k.editor.setFocus(value);
      k.select(['orders.memo']);
      k.host.focus();
      key(document.activeElement as HTMLElement, 'F6', { shiftKey: true });
      key(document.activeElement as HTMLElement, 'F6');
      expect(document.activeElement).toBe(k.host);
      const sets = k.calls.filter((c) => c.name === 'setFocus');
      expect(sets.at(-1)?.args[0]).toEqual(value);
    } finally {
      k.destroy();
    }
  });
});

describe('AC-TED-025 엔진: 가상 칸', () => {
  const noComment = (): Schema => {
    const base = s0();
    return {
      ...base,
      tables: base.tables.map((t) =>
        t.id !== 'member'
          ? t
          : {
              ...t,
              columns: t.columns.map((c) => {
                const copy = { ...c };
                delete copy.comment;
                return copy;
              }),
            },
      ),
    };
  };

  it('(3) 자리가 둘 다 없으면 nn 다음 default, comment 순서이고 줄을 옮겨도 같은 가상 칸이다', () => {
    const { scope } = scoped(noComment());
    const list = scope.cellsOf('member', 'member.email');
    expect(list.slice(-3)).toEqual(['nn', 'default', 'comment']);
    const d = moved(arrowMove(cell('member.email', 'member', 'nn'), 'right', scope));
    expect(d).toEqual(cell('member.email', 'member', 'default'));
    const c = moved(arrowMove(d as FocusValue, 'right', scope));
    expect(c).toEqual(cell('member.email', 'member', 'comment'));
    expect(arrowMove(c as FocusValue, 'right', scope).type).toBe('none');
    expect(moved(arrowMove(c as FocusValue, 'up', scope))).toEqual(
      cell('member.member_id', 'member', 'comment'),
    );
    expect(moved(arrowMove(c as FocusValue, 'down', scope))).toEqual(addRow('member'));
    expect(moved(arrowMove(addRow('member'), 'up', scope, 'comment'))).toEqual(c);
  });

  it('(7) 기본값 보기를 끄면 가상 default가 없다', () => {
    const { scope } = scoped(withView(['type', 'pk', 'nn', 'comment']));
    expect(arrowMove(cell('member.email', 'member', 'comment'), 'right', scope).type).toBe('none');
  });
});
