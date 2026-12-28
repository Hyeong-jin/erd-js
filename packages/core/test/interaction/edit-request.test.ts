import { describe, expect, it } from 'vitest';
import {
  createInteraction,
  type ControllerOptions,
  type EditRequest,
} from '../../src/interaction/controller.js';
import type { CellField, FocusValue } from '../../src/interaction/focus.js';
import { parseKey } from '../../src/interaction/shortcuts.js';
import { createStore } from '../../src/model/store.js';
import type { Column, Schema } from '../../src/model/types.js';
import { createRenderData, HEADER_HEIGHT, ROW_HEIGHT } from '../../src/render/render-data/index.js';
import { createSpatialIndex } from '../../src/render/spatial-index/index.js';
import { syncStore } from '../../src/render/store-sync.js';

// SPEC-UI-003 AC-TED-004 편집 요청(REQ-TED-004). DOM 없이 정규화한 키를 넣는다.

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

/** 둘 다 보기: 물리명 칸은 논리명이 있는 컬럼이 있어야 자리가 생긴다(view-settings.ts displayNames) */
const bothView = (): Schema => {
  const base = s0();
  return {
    ...base,
    tables: base.tables.map((t) => ({
      ...t,
      columns: t.columns.map((c) => ({ ...c, logicalName: `${c.physicalName}_논리` })),
    })),
    view: { names: 'both', notation: 'ie' },
  };
};

function setup(schema: Schema = s0(), options: Partial<ControllerOptions> = {}) {
  const store = createStore(schema);
  const data = createRenderData(store.getSchema());
  const index = createSpatialIndex(data);
  let viewport = { x: -100, y: -100, zoom: 1 };
  const requests: EditRequest[] = [];
  const connects: string[] = [];
  const views: string[] = [];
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
      connectRequest: (id) => connects.push(id),
      viewAction: (a) => views.push(a),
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
  return { store, data, ui, requests, connects, views, at, key };
}

const cellRequest = (
  field: 'name' | 'physical' | 'type' | 'default' | 'comment',
  seed: string | null,
  source: 'keyboard' | 'pointer' = 'keyboard',
): EditRequest => ({
  type: 'cell',
  tableId: 'orders',
  columnId: 'orders.memo',
  field,
  seed,
  source,
});

describe('AC-TED-004 편집 요청', () => {
  it('(1)(2) Enter·F2는 칸 편집 요청 하나를 내고 처리한다', () => {
    const m = setup();
    m.at('type');
    expect(m.key('Enter')).toBe(true);
    expect(m.requests).toEqual([cellRequest('type', null)]);
    expect(m.key('F2')).toBe(true);
    expect(m.requests).toEqual([cellRequest('type', null), cellRequest('type', null)]);
  });

  it('(3)(4) 인쇄 글자는 그 글자를 담고, R·Shift+1 단축키보다 앞선다', () => {
    const m = setup();
    m.at('type');
    expect(m.key('v')).toBe(true);
    expect(m.key('r', { code: 'KeyR' })).toBe(true);
    expect(m.key('!', { shift: true, code: 'Digit1' })).toBe(true);
    expect(m.requests).toEqual([
      cellRequest('type', 'v'),
      cellRequest('type', 'r'),
      cellRequest('type', '!'),
    ]);
    expect(m.connects).toEqual([]);
    expect(m.views).toEqual([]);
  });

  it('입력기 키(Process)는 글자 없는 요청 하나를 낸다', () => {
    const m = setup();
    m.at('name');
    expect(m.key('Process')).toBe(true);
    expect(m.requests).toEqual([cellRequest('name', null)]);
  });

  it('수식 키가 있는 글자와 키·NN 칸의 글자는 편집 요청이 아니다', () => {
    const m = setup();
    m.at('type');
    m.key('c', { ctrl: true });
    m.key('c', { meta: true });
    m.key('c', { alt: true });
    m.at('nn');
    m.key('v');
    m.at('key');
    m.key('v');
    expect(m.requests).toEqual([]);
  });

  it('(5) 칸 두 번 누름은 source pointer 요청 하나다', () => {
    const m = setup();
    const r = m.data.tables.rect(m.data.tables.indexOf('orders'));
    const layout = m.data.layoutAt(m.data.tables.indexOf('orders'));
    const comment = layout?.cells.find((c) => c.kind === 'comment');
    const p = {
      x: r.x + (comment?.start ?? 0) + 4 + 100,
      y: r.y + HEADER_HEIGHT + ROW_HEIGHT * 1.5 + 100,
    };
    m.ui.doubleClick(p);
    expect(m.requests).toEqual([cellRequest('comment', null, 'pointer')]);
  });

  it('(6) NN 칸의 Enter는 요청이 없다(켜고 끄기)', () => {
    const m = setup();
    m.at('nn');
    m.key('Enter');
    expect(m.requests).toEqual([]);
  });

  it('(7) 추가 자리의 Enter는 맨 끝 위치의 컬럼 추가 요청이다', () => {
    const m = setup();
    m.ui.setFocus({ kind: 'addRow', id: 'orders', level: 'inner', tableId: 'orders' });
    expect(m.key('Enter')).toBe(true);
    expect(m.requests).toEqual([{ type: 'addColumn', tableId: 'orders', index: 3 }]);
  });

  it('(8) Mod+Enter: 키 아닌 컬럼 아래, 키 컬럼이면 키 영역 바로 아래', () => {
    const m = setup();
    m.at('name');
    expect(m.key('Enter', { ctrl: true })).toBe(true);
    m.ui.setFocus({ kind: 'column', id: 'orders.order_id', level: 'inner', tableId: 'orders' });
    expect(m.key('Enter', { ctrl: true })).toBe(true);
    expect(m.requests).toEqual([
      { type: 'addColumn', tableId: 'orders', index: 2 },
      { type: 'addColumn', tableId: 'orders', index: 1 },
    ]);
  });

  it('(8) 키 아닌 컬럼이 없으면 키 컬럼의 Mod+Enter 위치는 컬럼 수다', () => {
    const base = s0();
    const onlyKey: Schema = {
      ...base,
      relationships: [],
      tables: [
        {
          ...(base.tables[0] as Schema['tables'][number]),
          columns: [col('member', 'id', 'INT', { primaryKey: true })],
        },
      ],
    };
    const m = setup(onlyKey);
    m.ui.setFocus({ kind: 'column', id: 'member.id', level: 'inner', tableId: 'member' });
    m.key('Enter', { ctrl: true });
    expect(m.requests).toEqual([{ type: 'addColumn', tableId: 'member', index: 1 }]);
  });

  it('(9) 읽기 전용은 요청이 없고 키를 처리하지 않는다', () => {
    const m = setup(s0(), { readOnly: true });
    m.at('type');
    expect(m.key('Enter')).toBe(false);
    expect(m.key('F2')).toBe(false);
    expect(m.key('v')).toBe(false);
    expect(m.key('Enter', { ctrl: true })).toBe(false);
    m.at('nn');
    expect(m.key('Enter')).toBe(false);
    m.ui.doubleClick({ x: 500, y: 150 });
    expect(m.requests).toEqual([]);
  });

  it('(10) 키 지도 덮어쓰기 editCell F4: F2는 요청 없음, F4는 요청 하나', () => {
    const m = setup(s0(), { keymap: { editCell: ['F4'] } });
    m.at('type');
    m.key('F2');
    expect(m.requests).toEqual([]);
    m.key('F4');
    expect(m.requests).toEqual([cellRequest('type', null)]);
  });

  it('(11) 둘 다 보기의 물리명 칸: F2와 글자', () => {
    const m = setup(bothView());
    m.at('physical');
    m.key('F2');
    m.key('m');
    expect(m.requests).toEqual([cellRequest('physical', null), cellRequest('physical', 'm')]);
  });

  it('R9: F2는 키 지도 문자열로 읽힌다', () => {
    expect(parseKey('F2', false)).toEqual({ key: 'F2', mods: 0 });
  });
});
