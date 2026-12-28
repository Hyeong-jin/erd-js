import { describe, expect, it } from 'vitest';
import { createInteraction, type ControllerOptions } from '../../src/interaction/controller.js';
import type { CellField, FocusValue } from '../../src/interaction/focus.js';
import { createStore } from '../../src/model/store.js';
import type { Column, Schema } from '../../src/model/types.js';
import { validateSchema } from '../../src/model/validate.js';
import { createRenderData, HEADER_HEIGHT, ROW_HEIGHT } from '../../src/render/render-data/index.js';
import { createSpatialIndex } from '../../src/render/spatial-index/index.js';
import { syncStore } from '../../src/render/store-sync.js';

// SPEC-UI-003 AC-TED-005 켜고 끄기·지우기·순서(REQ-TED-005). DOM 없이 정규화한 키를 넣는다.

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

/** S0 + T2.memo 기본값 'x'(기본값 칸 자리가 T2에 생김) */
const schema = (): Schema => ({
  version: 1,
  tables: [
    {
      id: 'member',
      physicalName: 'member',
      position: { x: 0, y: 0 },
      columns: [
        col('member', 'member_id', 'INT', { primaryKey: true }),
        col('member', 'email', 'VARCHAR', { length: 255, comment: '로그인 이메일' }),
      ],
    },
    {
      id: 'orders',
      physicalName: 'orders',
      position: { x: 400, y: 0 },
      columns: [
        col('orders', 'order_id', 'INT', { primaryKey: true }),
        col('orders', 'memo', 'VARCHAR', {
          length: 100,
          nullable: true,
          comment: '메모',
          defaultValue: 'x',
        }),
        col('orders', 'member_id', 'INT'),
      ],
    },
  ],
  relationships: [],
  groups: [],
  subjectAreas: [],
});

/** FK 변형: T2.member_id를 NULL 허용으로, r1을 선택 관계(zeroOrOne)가 소유한 FK로 둔다(AC-TED-005 (10)) */
const fkSchema = (owned: string[] = ['orders.member_id']): Schema => {
  const base = schema();
  return {
    ...base,
    tables: base.tables.map((t) =>
      t.id !== 'orders'
        ? t
        : {
            ...t,
            columns: t.columns.map((c) =>
              c.id === 'orders.member_id' ? { ...c, nullable: true } : c,
            ),
          },
    ),
    relationships: [
      {
        id: 'r1',
        parentTableId: 'member',
        parentColumnIds: ['member.member_id'],
        childTableId: 'orders',
        childColumnIds: ['orders.member_id'],
        ownedChildColumnIds: owned,
        identifying: false,
        parentCardinality: 'zeroOrOne',
        childCardinality: 'zeroOrMany',
      },
    ],
  };
};

/** 복합 FK 변형: 부모 PK 둘(member_id·member_no)을 잇는 소유 FK fa·fb(둘 다 NULL 허용)의 선택 관계(AC-TED-005 (12)) */
const compositeSchema = (): Schema => {
  const base = schema();
  return {
    ...base,
    tables: base.tables.map((t) =>
      t.id === 'member'
        ? {
            ...t,
            columns: [
              ...t.columns.slice(0, 1),
              col('member', 'member_no', 'INT', { primaryKey: true }),
              ...t.columns.slice(1),
            ],
          }
        : {
            ...t,
            columns: [
              ...t.columns,
              col('orders', 'fa', 'INT', { nullable: true }),
              col('orders', 'fb', 'INT', { nullable: true }),
            ],
          },
    ),
    relationships: [
      {
        id: 'rc',
        parentTableId: 'member',
        parentColumnIds: ['member.member_id', 'member.member_no'],
        childTableId: 'orders',
        childColumnIds: ['orders.fa', 'orders.fb'],
        ownedChildColumnIds: ['orders.fa', 'orders.fb'],
        identifying: false,
        parentCardinality: 'zeroOrOne',
        childCardinality: 'zeroOrMany',
      },
    ],
  };
};

function setup(options: Partial<ControllerOptions> = {}, base: Schema = schema()) {
  const store = createStore(base);
  const data = createRenderData(store.getSchema());
  const index = createSpatialIndex(data);
  let viewport = { x: -100, y: -100, zoom: 1 };
  let events = 0;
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
    { marqueeMode: 'intersect', snap: false, ...options },
  );
  store.subscribe(() => {
    events++;
    ui.pruneSelection();
  });
  const at = (field: CellField, id = 'orders.memo') => {
    const value: FocusValue = { kind: 'column', id, level: 'cell', tableId: 'orders', field };
    ui.setFocus(value);
  };
  const rowOf = (id: string) => {
    const orders = store.getSchema().tables[1] as Schema['tables'][number];
    return orders.columns.find((c) => c.id === id) as Column;
  };
  const tap = (key: string, mods: Record<string, boolean> = {}) => {
    const handled = ui.keyDown({ key, ...mods });
    ui.keyUp(key);
    return handled;
  };
  const order = () => {
    const i = data.tables.indexOf('orders');
    return data.rowColumns(i).map((c) => c.physicalName);
  };
  return {
    store,
    data,
    ui,
    at,
    rowOf,
    tap,
    order,
    json: () => JSON.stringify(store.getSchema()),
    changes: () => events,
    viewport: () => viewport,
  };
}

describe('AC-TED-005 켜고 끄기·지우기·순서', () => {
  it('(1) NN 칸 Space 누르고 떼기: NOT NULL로 켜고 실행 취소 기록 +1', () => {
    const m = setup();
    m.at('nn');
    expect(m.rowOf('orders.memo').nullable).toBe(true);
    m.ui.keyDown(' ');
    expect(m.rowOf('orders.memo').nullable).toBe(true);
    m.ui.keyUp(' ');
    expect(m.rowOf('orders.memo').nullable).toBe(false);
    expect(m.changes()).toBe(1);
    expect(m.store.undo()).not.toBeNull();
    expect(m.rowOf('orders.memo').nullable).toBe(true);
  });

  it('(2) Space를 누른 채 끌면 화면만 옮기고 켜고 끄지 않는다', () => {
    const m = setup();
    m.at('nn');
    m.ui.keyDown(' ');
    const p = (x: number, y: number) => ({
      id: 1,
      type: 'mouse' as const,
      x,
      y,
      button: 0,
      shift: false,
    });
    m.ui.pointerDown(p(800, 500));
    m.ui.pointerMove(p(850, 500));
    m.ui.pointerUp(p(850, 500));
    m.ui.keyUp(' ');
    expect(m.viewport().x).toBe(-150);
    expect(m.rowOf('orders.memo').nullable).toBe(true);
    expect(m.changes()).toBe(0);
  });

  it('Space 반복 keydown은 뗄 때 한 번만 켜고 끈다. 값 칸의 Space는 아무것도 하지 않는다', () => {
    const m = setup();
    m.at('nn');
    m.ui.keyDown({ key: ' ' });
    m.ui.keyDown({ key: ' ', repeat: true });
    m.ui.keyUp(' ');
    expect(m.changes()).toBe(1);
    m.at('name');
    m.tap(' ');
    expect(m.changes()).toBe(1);
  });

  // 키 칸에서 PK를 켜면 같은 updateColumn에 nullable: false를 넣는다(design.md §2.4, 사용자 결정 2026-11-24)
  it('(3) 키 칸 Enter: updateColumn 하나로 PK·NOT NULL이 되고 실행 취소 한 번에 둘 다 되돌아간다', () => {
    const m = setup();
    m.at('key');
    expect(m.tap('Enter')).toBe(true);
    expect(m.rowOf('orders.memo').primaryKey).toBe(true);
    expect(m.rowOf('orders.memo').nullable).toBe(false);
    expect(m.changes()).toBe(1);
    m.store.undo();
    expect(m.rowOf('orders.memo').primaryKey).toBe(false);
    expect(m.rowOf('orders.memo').nullable).toBe(true);
  });

  it('(9) PK를 끄는 Enter는 primaryKey만 바꾸고 NOT NULL은 그대로다', () => {
    const m = setup();
    m.at('key');
    m.tap('Enter');
    m.tap('Enter');
    expect(m.rowOf('orders.memo').primaryKey).toBe(false);
    expect(m.rowOf('orders.memo').nullable).toBe(false);
    expect(m.changes()).toBe(2);
  });

  it('(10) 선택 관계가 소유한 NULL 허용 FK의 PK를 켜면 거절 없이 PK·NOT NULL·one이 되고 실행 취소 한 번에 되돌아간다', () => {
    const m = setup({}, fkSchema());
    m.at('key', 'orders.member_id');
    expect(m.tap('Enter')).toBe(true);
    expect(m.changes()).toBe(1);
    expect(m.rowOf('orders.member_id').primaryKey).toBe(true);
    expect(m.rowOf('orders.member_id').nullable).toBe(false);
    expect(m.store.getSchema().relationships[0]?.parentCardinality).toBe('one');
    expect(validateSchema(m.store.getSchema()).map((f) => f.code)).not.toContain('FK_NULL_RULE');
    m.store.undo();
    expect(m.rowOf('orders.member_id').primaryKey).toBe(false);
    expect(m.rowOf('orders.member_id').nullable).toBe(true);
    expect(m.store.getSchema().relationships[0]?.parentCardinality).toBe('zeroOrOne');
  });

  it('(11) 연결만 한 관계의 컬럼은 PK·NOT NULL이 되고 카디널리티는 그대로다', () => {
    const m = setup({}, fkSchema([]));
    m.at('key', 'orders.member_id');
    m.tap('Enter');
    expect(m.rowOf('orders.member_id').primaryKey).toBe(true);
    expect(m.rowOf('orders.member_id').nullable).toBe(false);
    expect(m.store.getSchema().relationships[0]?.parentCardinality).toBe('zeroOrOne');
  });

  it('(12) 복합 FK의 한 컬럼 PK를 켜면 다른 소유 FK는 NOT NULL만 되고 관계는 one, 실행 취소 한 번에 모두 되돌아간다', () => {
    const m = setup({}, compositeSchema());
    const before = m.json();
    m.at('key', 'orders.fa');
    m.tap('Enter');
    expect(m.changes()).toBe(1);
    expect(m.rowOf('orders.fa')).toMatchObject({ primaryKey: true, nullable: false });
    expect(m.rowOf('orders.fb')).toMatchObject({ primaryKey: false, nullable: false });
    expect(m.store.getSchema().relationships[0]?.parentCardinality).toBe('one');
    m.store.undo();
    expect(m.json()).toBe(before);
  });

  it('(4) 기본값 칸 Delete: 값을 지우고 실행 취소 기록 +1', () => {
    const m = setup();
    m.at('default');
    expect(m.tap('Delete')).toBe(true);
    expect(m.rowOf('orders.memo').defaultValue).toBeUndefined();
    expect(m.changes()).toBe(1);
  });

  it('(5) 이름·타입 칸의 Delete·Backspace는 모델도 초점도 바꾸지 않는다', () => {
    const m = setup();
    const before = m.json();
    for (const field of ['name', 'type'] as const) {
      m.at(field);
      const focus = m.ui.focus;
      m.tap('Delete');
      m.tap('Backspace');
      expect(m.ui.focus).toEqual(focus);
    }
    expect(m.json()).toBe(before);
  });

  it('가상 칸의 Delete는 명령이 없다', () => {
    const m = setup();
    const value: FocusValue = {
      kind: 'column',
      id: 'member.email',
      level: 'cell',
      tableId: 'member',
      field: 'default',
    };
    m.ui.setFocus(value);
    m.tap('Delete');
    expect(m.changes()).toBe(0);
  });

  it('추가 자리의 Delete는 테이블을 지우지 않는다', () => {
    const m = setup();
    m.ui.setFocus({ kind: 'addRow', id: 'orders', level: 'inner', tableId: 'orders' });
    m.ui.selection.replace([{ kind: 'table', id: 'orders' }]);
    const before = m.json();
    m.tap('Delete');
    expect(m.json()).toBe(before);
  });

  it('(6) Alt+↑: 같은 영역 안에서 한 칸 위로, 초점은 옮긴 컬럼에 남는다', () => {
    const m = setup();
    m.ui.setFocus({ kind: 'column', id: 'orders.member_id', level: 'inner', tableId: 'orders' });
    expect(m.tap('ArrowUp', { alt: true })).toBe(true);
    expect(m.order()).toEqual(['order_id', 'member_id', 'memo']);
    expect(m.ui.focus).toEqual({
      kind: 'column',
      id: 'orders.member_id',
      level: 'inner',
      tableId: 'orders',
    });
    expect(m.changes()).toBe(1);
    m.tap('ArrowDown', { alt: true });
    expect(m.order()).toEqual(['order_id', 'memo', 'member_id']);
  });

  it('(6) 칸 수준의 Alt+↓는 같은 칸에 초점이 남는다', () => {
    const m = setup();
    m.at('type');
    m.tap('ArrowDown', { alt: true });
    expect(m.order()).toEqual(['order_id', 'member_id', 'memo']);
    expect(m.ui.focus).toEqual({
      kind: 'column',
      id: 'orders.memo',
      level: 'cell',
      tableId: 'orders',
      field: 'type',
    });
  });

  it('(7) 영역 끝(위가 키 영역)의 Alt+↑은 아무것도 하지 않는다', () => {
    const m = setup();
    m.ui.setFocus({ kind: 'column', id: 'orders.memo', level: 'inner', tableId: 'orders' });
    const before = m.json();
    m.tap('ArrowUp', { alt: true });
    expect(m.json()).toBe(before);
  });

  it('(8) 읽기 전용: Space·Delete·Alt+↑ 모두 모델을 바꾸지 않는다', () => {
    const m = setup({ readOnly: true });
    const before = m.json();
    m.at('nn');
    m.tap(' ');
    m.at('default');
    m.tap('Delete');
    m.ui.setFocus({ kind: 'column', id: 'orders.member_id', level: 'inner', tableId: 'orders' });
    m.tap('ArrowUp', { alt: true });
    expect(m.json()).toBe(before);
  });

  it('두 번 누름: NN 칸은 켜고 끈다', () => {
    const m = setup();
    const i = m.data.tables.indexOf('orders');
    const r = m.data.tables.rect(i);
    const nn = m.data.layoutAt(i)?.nnCenter ?? 0;
    m.ui.doubleClick({ x: r.x + nn + 100, y: r.y + HEADER_HEIGHT + ROW_HEIGHT * 1.5 + 100 });
    expect(m.rowOf('orders.memo').nullable).toBe(false);
    expect(m.changes()).toBe(1);
  });
});
