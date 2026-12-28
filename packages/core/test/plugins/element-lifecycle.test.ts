// AC-PLG-009(REQ-PLG-009): 요소 데이터는 지우기·되돌리기·붙여넣기에서 요소를 따라간다(design.md §4 끝).
// 엔진 기본 동작을 지키는 시험이다: 지우기는 요소와 함께, 붙여넣기는 펼침 복사(paste.ts)로 extra가 따라온다.
import { describe, expect, it } from 'vitest';
import { createClipboardFragment, createStore, pasteClipboard } from '../../src/model/index.js';
import type { Relationship, Schema, Table } from '../../src/model/index.js';
import { column, rel, schema, table } from '../commands/fixtures.js';

const pk = { primaryKey: true, nullable: false } as const;

/** 플러그인 데이터를 가진 테이블 둘(관계로 이어짐) */
function source(): Schema {
  const parent = table(
    'member',
    [
      column('member', 'id', 'INT', {
        ...pk,
        extra: { plugins: { p: { version: 1, value: 'pk' } } },
      }),
    ],
    {
      position: { x: 0, y: 0 },
      extra: { plugins: { p: { version: 1, value: { t: 'member' } } } },
    },
  );
  const child = table(
    'orders',
    [
      column('orders', 'id', 'INT', pk),
      column('orders', 'member_id', 'INT', {
        nullable: false,
        extra: { plugins: { p: { version: 1, value: 'fk' }, q: { version: 2, value: [1, 2] } } },
      }),
    ],
    {
      position: { x: 300, y: 0 },
      extra: { other: 1, plugins: { q: { version: 2, value: null } } },
    },
  );
  const r = rel('member', ['member.id'], 'orders', ['orders.member_id'], {
    extra: { plugins: { p: { version: 1, value: { label: 'buys' } } } },
  });
  return {
    ...schema([parent, child], [r]),
    meta: { plugins: { p: { version: 1 }, q: { version: 2 } } },
  };
}

/** 요소의 extra를 ID 없이 견준다: 테이블 → [테이블 extra, 컬럼 extra…] */
function extrasOf(tables: readonly Table[]): unknown[] {
  return tables.map((t) => [t.extra, t.columns.map((c) => c.extra)]);
}

function relExtras(relationships: readonly Relationship[]): unknown[] {
  return relationships.map((r) => r.extra);
}

describe('AC-PLG-009 지우기·되돌리기·붙여넣기', () => {
  it('(1) 테이블을 지우면 그 데이터가 없고, 되돌리기 한 번이면 지우기 전과 깊게 같다', () => {
    const before = source();
    const store = createStore(before);
    expect(store.execute({ type: 'removeTable', tableId: 'orders' }).ok).toBe(true);
    const after = store.getSchema();
    expect(JSON.stringify(after.tables)).not.toContain('fk');
    expect(after.relationships).toEqual([]);
    store.undo();
    expect(store.getSchema()).toEqual(before);
  });

  it('(2) 두 테이블을 같은 문서에 붙이면 테이블·컬럼·관계의 extra.plugins가 원본과 깊게 같다(ID만 다름)', () => {
    const original = source();
    const fragment = createClipboardFragment(original, ['member', 'orders']);
    const store = createStore(original);
    const result = pasteClipboard(store, { json: fragment.json, text: fragment.text });
    if (!result.ok) throw new Error(result.reason.message);
    const after = store.getSchema();
    const pasted = result.tableIds.map((id) => after.tables.find((t) => t.id === id) as Table);
    expect(pasted.map((t) => t.id)).not.toEqual(['member', 'orders']);
    expect(extrasOf(pasted)).toEqual(extrasOf(original.tables));
    const newRels = after.relationships.filter(
      (r) => !original.relationships.some((o) => o.id === r.id),
    );
    expect(newRels).toHaveLength(1);
    expect(relExtras(newRels)).toEqual(relExtras(original.relationships));
  });

  it('(2) 빈 문서에 글(text)로만 붙여도 같다', () => {
    const original = source();
    const fragment = createClipboardFragment(original, ['member', 'orders']);
    const store = createStore(schema([]));
    const result = pasteClipboard(store, fragment.text);
    if (!result.ok) throw new Error(result.reason.message);
    const after = store.getSchema();
    expect(extrasOf(after.tables)).toEqual(extrasOf(original.tables));
    expect(relExtras(after.relationships)).toEqual(relExtras(original.relationships));
  });
});
