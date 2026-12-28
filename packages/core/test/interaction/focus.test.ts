import { describe, expect, it } from 'vitest';
import {
  enterMove,
  escapeMove,
  innerCycle,
  resolveFocus,
  screenOrder,
  selectedOfFocus,
  tabMove,
  type FocusValue,
} from '../../src/interaction/focus.js';
import type { Schema } from '../../src/model/types.js';
import { createInteraction } from '../../src/interaction/controller.js';
import { createStore } from '../../src/model/store.js';
import { createRenderData } from '../../src/render/render-data/index.js';
import { createSpatialIndex } from '../../src/render/spatial-index/index.js';
import { syncStore } from '../../src/render/store-sync.js';
import { groupSchema } from '../support/group-schema.js';
import { keyboardSchema } from '../support/keyboard-schema.js';

// T-044 2단계 키보드 초점 (design.md §6.3, REQ-ENG-015). 순수 계산: 초점 값과 모델·화면 순서 → 다음 초점과 선택.

const schema = keyboardSchema();
const rectOf = (id: string) => {
  const t = schema.tables.find((x) => x.id === id);
  return t?.position ? { x: t.position.x, y: t.position.y, w: 200, h: 100 } : null;
};
const order = screenOrder(schema, rectOf);
const table = (id: string): FocusValue => ({ kind: 'table', id, level: 'table', tableId: null });
const inner = (kind: 'column' | 'relationship', id: string, tableId = 'T1'): FocusValue => ({
  kind,
  id,
  level: 'inner',
  tableId,
});

describe('화면 순서와 테이블 안 순환 목록', () => {
  it('화면 순서는 위쪽 좌표 오름차순, 같으면 왼쪽 좌표 오름차순이다', () => {
    expect(order).toEqual(['T1', 'T2', 'T3']);
    const shuffled: Schema = { ...schema, tables: [...schema.tables].reverse() };
    expect(screenOrder(shuffled, rectOf)).toEqual(['T1', 'T2', 'T3']);
  });

  it('사각형이 없는 테이블은 화면 순서에서 뺀다', () => {
    expect(screenOrder(schema, (id) => (id === 'T2' ? null : rectOf(id)))).toEqual(['T1', 'T3']);
  });

  it('테이블 안 순환: 컬럼(표시 순서) → 그 테이블이 부모나 자식인 관계(모델 순서)', () => {
    expect(innerCycle(schema, 'T1')).toEqual([
      { kind: 'column', id: 'c1' },
      { kind: 'column', id: 'c2' },
      { kind: 'column', id: 'c3' },
      { kind: 'relationship', id: 'r1' },
      { kind: 'relationship', id: 'r2' },
    ]);
    expect(innerCycle(schema, 'T3')).toEqual([
      { kind: 'column', id: 'T3.id' },
      { kind: 'relationship', id: 'r2' },
    ]);
    expect(innerCycle(schema, 'none')).toEqual([]);
  });

  it('자기 참조 관계는 한 번만 들어간다', () => {
    const self: Schema = {
      ...schema,
      relationships: [
        {
          id: 'self',
          parentTableId: 'T3',
          parentColumnIds: ['T3.id'],
          childTableId: 'T3',
          childColumnIds: ['T3.id'],
          identifying: false,
          parentCardinality: 'zeroOrOne',
          childCardinality: 'zeroOrMany',
        },
      ],
    };
    expect(innerCycle(self, 'T3').filter((e) => e.kind === 'relationship')).toHaveLength(1);
  });
});

describe('Tab / Shift+Tab', () => {
  it('초점이 없으면 Tab은 화면 순서 첫 테이블, Shift+Tab은 마지막 테이블', () => {
    expect(tabMove(schema, order, null, false)).toEqual({ type: 'move', focus: table('T1') });
    expect(tabMove(schema, order, null, true)).toEqual({ type: 'move', focus: table('T3') });
  });

  it('테이블 수준: 다음·이전 테이블. 마지막에서 Tab, 첫 테이블에서 Shift+Tab은 밖으로', () => {
    expect(tabMove(schema, order, table('T1'), false)).toEqual({
      type: 'move',
      focus: table('T2'),
    });
    expect(tabMove(schema, order, table('T2'), true)).toEqual({ type: 'move', focus: table('T1') });
    expect(tabMove(schema, order, table('T3'), false)).toEqual({ type: 'exit' });
    expect(tabMove(schema, order, table('T1'), true)).toEqual({ type: 'exit' });
  });

  it('테이블이 하나도 없으면 Tab은 밖으로 나간다', () => {
    expect(tabMove(schema, [], null, false)).toEqual({ type: 'exit' });
  });

  it('지워진 테이블에 초점이 있으면 초점이 없는 것으로 본다', () => {
    expect(tabMove(schema, order, table('gone'), false)).toEqual({
      type: 'move',
      focus: table('T1'),
    });
  });

  it('테이블 안 수준: 컬럼 → 관계 순으로 돌고, 끝에서 처음으로 돈다(Shift+Tab은 거꾸로)', () => {
    const seq: string[] = [];
    let focus: FocusValue = inner('column', 'c1');
    for (let k = 0; k < 5; k++) {
      const next = tabMove(schema, order, focus, false);
      if (next.type !== 'move') throw new Error('expected move');
      focus = next.focus;
      seq.push(focus.id);
    }
    expect(seq).toEqual(['c2', 'c3', 'r1', 'r2', 'c1']);
    expect(tabMove(schema, order, inner('column', 'c1'), true)).toEqual({
      type: 'move',
      focus: inner('relationship', 'r2'),
    });
  });

  it('테이블 안 수준에서 초점 요소가 목록에 없으면 첫 요소로 간다', () => {
    expect(tabMove(schema, order, inner('column', 'gone'), false)).toEqual({
      type: 'move',
      focus: inner('column', 'c1'),
    });
  });

  it('들어간 테이블이 지워졌으면 테이블 수준 첫 테이블로 간다', () => {
    expect(tabMove(schema, order, inner('column', 'x', 'gone'), false)).toEqual({
      type: 'move',
      focus: table('T1'),
    });
  });
});

describe('Enter / Escape', () => {
  it('Enter: 초점 테이블 안으로 들어가 첫 컬럼', () => {
    expect(enterMove(schema, table('T1'))).toEqual({
      type: 'move',
      focus: inner('column', 'c1'),
    });
  });

  it('Enter: 테이블 안 수준이거나 초점이 없으면 아무것도 하지 않는다', () => {
    expect(enterMove(schema, inner('column', 'c2'))).toEqual({ type: 'none' });
    expect(enterMove(schema, null)).toEqual({ type: 'none' });
  });

  it('Enter: 컬럼이 없는 테이블은 첫 관계로, 순환할 것이 없으면 아무것도 하지 않는다', () => {
    const empty: Schema = {
      ...schema,
      tables: [...schema.tables, { id: 'E', physicalName: 'e', columns: [] }],
    };
    expect(enterMove(empty, table('E'))).toEqual({ type: 'none' });
    expect(enterMove(empty, table('gone'))).toEqual({ type: 'none' });
  });

  it('Escape: 테이블 안 수준이면 들어간 테이블(테이블 수준)로 돌아간다. 테이블 수준이면 아무것도 하지 않는다', () => {
    expect(escapeMove(schema, inner('relationship', 'r2'))).toEqual({
      type: 'move',
      focus: table('T1'),
    });
    expect(escapeMove(schema, table('T1'))).toEqual({ type: 'none' });
    expect(escapeMove(schema, null)).toEqual({ type: 'none' });
    expect(escapeMove(schema, inner('column', 'c1', 'gone'))).toEqual({ type: 'none' });
  });
});

describe('초점 설정 대상 해석 (setFocus, design.md §6.3)', () => {
  it('요소 ID: 테이블은 테이블 수준, 컬럼은 그 테이블 안, 관계는 자식 테이블 안', () => {
    expect(resolveFocus(schema, 'T3')).toEqual(table('T3'));
    expect(resolveFocus(schema, 'c2')).toEqual(inner('column', 'c2'));
    expect(resolveFocus(schema, 'r1')).toEqual(inner('relationship', 'r1', 'T2'));
    expect(resolveFocus(schema, 'nothing')).toBeNull();
  });

  it('초점 값: 수준과 들어간 테이블을 되살린다. 맞지 않는 값은 null', () => {
    expect(resolveFocus(schema, inner('column', 'c2'))).toEqual(inner('column', 'c2'));
    expect(resolveFocus(schema, inner('relationship', 'r1', 'T1'))).toEqual(
      inner('relationship', 'r1', 'T1'),
    );
    expect(resolveFocus(schema, table('T2'))).toEqual(table('T2'));
    expect(resolveFocus(schema, inner('column', 'c2', 'T2'))).toBeNull();
    expect(resolveFocus(schema, inner('relationship', 'r1', 'T3'))).toBeNull();
    expect(
      resolveFocus(schema, { kind: 'table', id: 'T1', level: 'inner', tableId: 'T1' }),
    ).toBeNull();
    expect(resolveFocus(schema, table('gone'))).toBeNull();
    expect(
      resolveFocus(schema, {
        kind: 'group',
        id: 'T1',
        level: 'table',
        tableId: null,
      } as unknown as FocusValue),
    ).toBeNull();
  });

  it('초점 값의 선택 요소', () => {
    expect(selectedOfFocus(table('T1'))).toEqual({ kind: 'table', id: 'T1' });
    expect(selectedOfFocus(inner('column', 'c1'))).toEqual({
      kind: 'column',
      id: 'c1',
      tableId: 'T1',
    });
    expect(selectedOfFocus(inner('relationship', 'r2'))).toEqual({
      kind: 'relationship',
      id: 'r2',
    });
  });
});

// SPEC-EDIT-001 M4 그룹 정지점(REQ-EDIT-009, acceptance.md AC-EDIT-009). G0: member (0, 0), g1 상자 (384, −48), coupon (0, 320), g2 상자 (784, 272)
describe('AC-EDIT-009 그룹 정지점 (1)~(4)', () => {
  function setup() {
    const store = createStore(groupSchema());
    const data = createRenderData(store.getSchema());
    const index = createSpatialIndex(data);
    syncStore(store, data, () => undefined);
    const ui = createInteraction(
      {
        store,
        data,
        index,
        getViewport: () => ({ x: -100, y: -100, zoom: 1 }),
        setViewport: () => undefined,
        invalidate: () => undefined,
        size: () => ({ width: 1600, height: 1200 }),
      },
      { marqueeMode: 'intersect', readOnly: false },
    );
    store.subscribe(() => ui.pruneSelection());
    const collapse = () =>
      store.execute({ type: 'updateGroup', groupId: 'g1', set: { collapsed: true } });
    return { store, data, ui, collapse };
  }
  const label = (f: FocusValue | null) => (f ? `${f.kind}:${f.id}` : 'none');
  /** Tab을 n번 누르며 초점과 선택을 적는다. 밖으로 나가면(처리 안 함) 'exit' */
  const tabs = (s: ReturnType<typeof setup>, n: number) => {
    const out: string[] = [];
    for (let k = 0; k < n; k++) {
      if (!s.ui.keyDown('Tab')) {
        out.push('exit');
        continue;
      }
      const f = s.ui.focus;
      out.push(label(f));
      expect(f).toEqual({ kind: f?.kind, id: f?.id, level: 'table', tableId: null });
      expect(s.ui.selection.ids()).toEqual([f?.id]);
    }
    return out;
  };
  /** member 안쪽 순환 한 바퀴의 관계 ID */
  const innerRelationships = (s: ReturnType<typeof setup>) => {
    s.ui.setFocus('member');
    s.ui.keyDown('Enter');
    const seen: string[] = [];
    for (let k = 0; k < 8; k++) {
      s.ui.keyDown('Tab');
      if (s.ui.focus?.kind === 'relationship') seen.push(s.ui.focus.id);
    }
    return [...new Set(seen)];
  };

  it('(1) 정지점은 y 다음 x, 그룹 뒤에 그 소속, Tab마다 그 요소 하나를 선택', () => {
    const s = setup();
    expect(s.data.groups.rect(s.data.groups.indexOf('g1'))).toMatchObject({ x: 384, y: -16 });
    expect(tabs(s, 7)).toEqual([
      'group:g1',
      'table:orders',
      'table:order_item',
      'table:member',
      'group:g2',
      'table:product',
      'table:coupon',
    ]);
    // 뒤로: coupon → product
    s.ui.keyDown({ key: 'Tab', shift: true });
    expect(label(s.ui.focus)).toBe('table:product');
  });

  it('그룹 포커스 표시 비트(REQ-EDIT-010): 키보드 방식 ∧ DOM 초점일 때만 그 그룹 칸의 포커스 비트', () => {
    const s = setup();
    const bit = (id: string) =>
      ((s.data.groups.flags.array[s.data.groups.indexOf(id)] as number) & 4) !== 0;
    s.ui.keyDown('Tab');
    expect(bit('g1')).toBe(false);
    s.ui.focusIn();
    expect(bit('g1')).toBe(true);
    s.ui.keyDown('Tab');
    expect([bit('g1'), bit('g2')]).toEqual([false, false]);
    s.ui.keyDown({ key: 'Tab', shift: true });
    expect(bit('g1')).toBe(true);
    // 접어도 같은 칸(제목 상자)에 비트가 남는다
    s.collapse();
    expect(bit('g1')).toBe(true);
    s.ui.focusOut();
    expect(bit('g1')).toBe(false);
  });

  it('(2) 접힌 그룹의 소속은 정지점이 아니다', () => {
    const s = setup();
    s.collapse();
    expect(tabs(s, 6)).toEqual([
      'group:g1',
      'table:member',
      'group:g2',
      'table:product',
      'table:coupon',
      'exit',
    ]);
  });

  it('(3)(4) 테이블 안 순환은 따로 그리지 않는 관계를 건너뛴다', () => {
    const s = setup();
    expect(innerRelationships(s)).toEqual(['r1', 'r4']);
    const t = setup();
    t.collapse();
    expect(innerRelationships(t)).toEqual([]);
  });
});
