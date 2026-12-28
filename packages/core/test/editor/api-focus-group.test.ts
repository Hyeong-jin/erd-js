import { describe, expect, it } from 'vitest';
import {
  createErd,
  type EditorInternals,
  type InternalCreateErdOptions,
} from '../../src/editor/create-erd.js';
import type { Schema } from '../../src/model/types.js';
import { createFakeDomHost } from '../support/fake-dom-host.js';
import { groupSchema } from '../support/group-schema.js';

// SPEC-EDIT-001 M4 그룹 초점 값과 focusElement (REQ-EDIT-011, acceptance.md AC-EDIT-011 (1)~(8), design.md §2.3·DE6).
// 보이는 테이블·컬럼·관계의 focusElement는 SPEC-VIEW-001 REQ-VIEW-023 그대로다(test/editor/api-m6.test.ts가 판정).

const F = (id: string) => ({ kind: 'group', id, level: 'table', tableId: null });

function mount(schema: Schema = groupSchema()) {
  const host = createFakeDomHost();
  let internals: EditorInternals | undefined;
  const editor = createErd(host.container, {
    schema,
    fonts: { webFonts: [] },
    glyphBudgetMs: Number.POSITIVE_INFINITY,
    onInternals: (value) => {
      internals = value;
    },
  } as InternalCreateErdOptions);
  host.flush();
  const focusEvents: unknown[] = [];
  editor.on('focuschange', (f) => focusEvents.push(f));
  const collapse = (id: string) =>
    editor.execute({ type: 'updateGroup', groupId: id, set: { collapsed: true } });
  const collapsed = (id: string) =>
    (JSON.parse(editor.serialize('json')) as Schema).groups.find((g) => g.id === id)?.collapsed;
  return {
    host,
    editor,
    internals: internals as EditorInternals,
    focusEvents,
    collapse,
    collapsed,
  };
}

describe('AC-EDIT-011 (1)~(8)', () => {
  it('(1)(2) setFocus(그룹 ID)는 F(g)로 알림 한 번, 선택은 그대로', () => {
    const m = mount();
    m.editor.setFocus('g1');
    expect(m.focusEvents).toEqual([F('g1')]);
    expect(m.editor.getSelection()).toEqual([]);
    expect(m.editor.getFocus()).toEqual(F('g1'));
  });

  it('(3) focusElement(그룹)은 그 그룹만 고르고 초점을 주며 fitSelection 화면으로 맞춘다', () => {
    const m = mount();
    m.editor.setViewport({ x: 2000, y: 2000, zoom: 3 });
    expect(m.editor.focusElement('g1')).toBe(true);
    expect(m.editor.getSelection()).toEqual(['g1']);
    expect(m.editor.getFocus()).toEqual(F('g1'));
    const after = m.editor.getViewport();
    m.editor.setViewport({ x: 2000, y: 2000, zoom: 3 });
    m.editor.fitSelection();
    expect(after).toEqual(m.editor.getViewport());
  });

  it('(4) 접힌 그룹의 숨은 테이블·컬럼·관계는 그 그룹으로 가고 펼치지 않는다', () => {
    for (const id of ['order_item', 'order_item.order_id', 'r2']) {
      const m = mount();
      m.collapse('g1');
      const before = m.editor.serialize('json');
      expect(m.editor.focusElement(id)).toBe(true);
      expect(m.editor.getSelection()).toEqual(['g1']);
      expect(m.editor.getFocus()).toEqual(F('g1'));
      expect(m.editor.serialize('json')).toBe(before);
      expect(m.collapsed('g1')).toBe(true);
    }
  });

  it('(5)(6) 그려지지 않은 그룹·없는 ID는 false, 선택·화면 그대로', () => {
    // 주제 영역 필터로 g2 소속(product)을 모두 뺀다
    const m = mount({
      ...groupSchema(),
      subjectAreas: [
        { id: 'sa', name: '영역', tableIds: ['member', 'orders', 'order_item', 'coupon'] },
      ],
      view: { names: 'logical', notation: 'ie', subjectAreaId: 'sa' },
    } as Schema);
    const view = m.editor.getViewport();
    const sel = m.editor.getSelection();
    expect(m.editor.focusElement('g2')).toBe(false);
    expect(m.editor.getViewport()).toEqual(view);
    expect(m.editor.getSelection()).toEqual(sel);
    expect(m.editor.focusElement('없는-id')).toBe(false);
  });

  it('(7) 두 끝이 서로 다른 접힌 그룹인 관계는 자식 끝 그룹, 둘 다 접힌 채', () => {
    const m = mount();
    m.collapse('g1');
    m.collapse('g2');
    expect(m.editor.focusElement('r3')).toBe(true);
    expect(m.editor.getSelection()).toEqual(['g1']);
    expect(m.editor.getFocus()).toEqual(F('g1'));
    expect([m.collapsed('g1'), m.collapsed('g2')]).toEqual([true, true]);
  });

  it('(8) 다른 level이나 field가 있는 그룹 값은 거절(초점 그대로, 알림 없음)', () => {
    const m = mount();
    m.editor.setFocus('g1');
    const n = m.focusEvents.length;
    m.editor.setFocus({ kind: 'group', id: 'g1', level: 'cell', tableId: null, field: 'name' });
    m.editor.setFocus({ kind: 'group', id: 'g1', level: 'table', tableId: null, field: 'name' });
    m.editor.setFocus({ kind: 'group', id: 'g1', level: 'inner', tableId: 'orders' });
    expect(m.editor.getFocus()).toEqual(F('g1'));
    expect(m.focusEvents).toHaveLength(n);
  });

  it('부모 끝만 숨은 관계는 지금 규칙(관계 선택, 자식 테이블 안 초점)', () => {
    const m = mount();
    m.collapse('g2');
    expect(m.editor.focusElement('r3')).toBe(true);
    expect(m.editor.getSelection()).toEqual(['r3']);
    expect(m.editor.getFocus()).toMatchObject({ kind: 'relationship', id: 'r3', level: 'inner' });
  });
});

describe('WebGL2 없는 에디터', () => {
  it('search는 그룹 결과를 내고 focusElement는 false(그릴 화면 없음)', () => {
    const host = createFakeDomHost({ webgl2: false });
    const editor = createErd(host.container, { schema: groupSchema() });
    expect(editor.search('주문').at(-1)).toEqual({
      kind: 'group',
      id: 'g1',
      tableId: 'g1',
      physicalName: '주문 처리',
    });
    expect(editor.focusElement('g1')).toBe(false);
    editor.release();
  });
});
