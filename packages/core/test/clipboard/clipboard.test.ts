// 클립보드 조각 만들기·읽기·붙여넣기 (REQ-CORE-021, AC-CORE-020·021, plan.md §D.2, design.md §8).
import { describe, expect, it } from 'vitest';
import {
  createClipboardFragment,
  createStore,
  isForeignKey,
  ownedRelationshipIds,
  parseErd,
  pasteClipboard,
  planPaste,
  readClipboardFragment,
  serializeJsonSchema,
  validateSchema,
} from '../../src/model/index.js';
import type { PasteMemo, Schema, Table } from '../../src/model/index.js';
import { errorMessage } from '../../src/clipboard/fragment.js';
import { column, rel, schema, table } from '../commands/fixtures.js';
import { deepDiff } from '../support/deep-diff.js';
import { createRng } from '../support/random-schema.js';

const pk = { primaryKey: true, nullable: false } as const;

/** AC-CORE-020의 원본 문서 D1 */
function d1(): Schema {
  return {
    version: 1,
    tables: [
      table('member', [column('member', 'member_id', 'INT', pk)], { position: { x: 0, y: 0 } }),
      table(
        'orders',
        [
          column('orders', 'order_id', 'INT', pk),
          column('orders', 'member_id', 'INT', { nullable: false }),
        ],
        { position: { x: 300, y: 100 }, groupId: 'order_domain' },
      ),
      table(
        'order_item',
        [column('order_item', 'order_id', 'INT', pk), column('order_item', 'line_no', 'INT', pk)],
        { position: { x: 600, y: 140 }, groupId: 'order_domain' },
      ),
      table('product', [column('product', 'product_id', 'INT', pk)], {
        position: { x: 900, y: 0 },
      }),
    ],
    relationships: [
      rel('member', ['member.member_id'], 'orders', ['orders.member_id']),
      rel('orders', ['orders.order_id'], 'order_item', ['order_item.order_id'], {
        identifying: true,
      }),
    ],
    groups: [{ id: 'order_domain', name: '주문' }],
    subjectAreas: [{ id: 'sales', name: '영업', tableIds: ['member', 'orders'] }],
  };
}

/** AC-CORE-020의 대상 문서 D2 */
function d2(): Schema {
  return {
    version: 1,
    tables: [
      table('orders', [column('orders', 'order_id', 'INT', pk)], {
        position: { x: 0, y: 0 },
        groupId: 'g',
      }),
    ],
    relationships: [],
    groups: [{ id: 'g', name: '그룹' }],
    subjectAreas: [{ id: 'a', name: '영역', tableIds: ['orders'] }],
  };
}

function allIds(s: Schema): string[] {
  return [
    ...s.tables.map((t) => `table:${t.id}`),
    ...s.tables.flatMap((t) => t.columns.map((c) => `column:${c.id}`)),
    ...s.tables.flatMap((t) => (t.indexes ?? []).map((i) => `index:${i.id}`)),
    ...s.relationships.map((r) => `rel:${r.id}`),
    ...s.groups.map((g) => `group:${g.id}`),
    ...s.subjectAreas.map((a) => `area:${a.id}`),
  ];
}

function byName(s: Schema, name: string): Table {
  const found = s.tables.find((t) => t.physicalName === name);
  if (found === undefined) throw new Error(`no table ${name}`);
  return found;
}

describe('AC-CORE-020 붙여넣기 규칙 (REQ-CORE-021)', () => {
  it('D1의 orders·order_item 조각을 D2에 붙이면 §D.2 규칙대로 들어오고, 실행 취소 한 번이면 붙이기 전과 같다', () => {
    const fragment = createClipboardFragment(d1(), ['orders', 'order_item']);
    // 조각의 text/plain 내용은 오류 없이 erd 블록으로 파싱된다.
    expect(parseErd(fragment.text).errors).toEqual([]);

    const store = createStore(d2());
    const before = store.getSchema();
    const beforeIds = new Set(allIds(before));
    const result = pasteClipboard(
      store,
      { json: fragment.json, text: fragment.text },
      { at: { x: 50, y: 60 } },
    );
    if (!result.ok) throw new Error(result.reason.message);
    const after = store.getSchema();

    // 새 테이블은 orders_2, order_item이다.
    const added = after.tables.slice(before.tables.length);
    expect(added.map((t) => t.physicalName)).toEqual(['orders_2', 'order_item']);
    expect(result.tableIds).toEqual(added.map((t) => t.id));
    // 모든 새 ID가 D2의 기존 ID와 겹치지 않는다.
    const newIds = allIds(after).filter((id) => !beforeIds.has(id) || false);
    expect(newIds.length).toBe(allIds(after).length - beforeIds.size);
    const pastedIds = allIds({
      ...after,
      tables: added,
      relationships: after.relationships,
      groups: [],
      subjectAreas: [],
    });
    expect(pastedIds.filter((id) => beforeIds.has(id))).toEqual([]);

    // orders_2 → order_item 식별 관계가 함께 들어오고 order_item.order_id를 소유한다.
    const orders2 = byName(after, 'orders_2');
    const item = byName(after, 'order_item');
    expect(after.relationships).toHaveLength(1);
    const r = after.relationships[0];
    expect(r?.parentTableId).toBe(orders2.id);
    expect(r?.childTableId).toBe(item.id);
    expect(r?.identifying).toBe(true);
    const itemOrderId = item.columns.find((c) => c.physicalName === 'order_id');
    expect(r?.childColumnIds).toEqual([itemOrderId?.id]);
    expect(ownedRelationshipIds(store.getIndex(), itemOrderId?.id ?? '')).toEqual([r?.id]);

    // orders_2.member_id는 일반 컬럼으로 남고, 어느 관계도 그 컬럼을 쓰거나 소유하지 않는다.
    const memberId = orders2.columns.find((c) => c.physicalName === 'member_id');
    expect(memberId).toBeDefined();
    expect(isForeignKey(store.getIndex(), memberId?.id ?? '')).toBe(false);
    expect(ownedRelationshipIds(store.getIndex(), memberId?.id ?? '')).toEqual([]);

    // 새 테이블은 D2의 어느 그룹·주제 영역에도 들어 있지 않다.
    for (const t of added) expect(t.groupId).toBeUndefined();
    for (const area of after.subjectAreas) {
      for (const t of added) expect(area.tableIds).not.toContain(t.id);
    }
    expect(after.groups).toEqual(before.groups);

    // 위치: 기준점(선택 영역 왼쪽 위 = (300, 100)) 기준 상대 위치를 유지해 붙일 위치로 옮긴다.
    expect(orders2.position).toEqual({ x: 50, y: 60 });
    expect(item.position).toEqual({ x: 350, y: 100 });

    // 일관된 원본 + 일관된 대상이면 붙인 뒤 불러오기 검사 결과가 0건이다.
    expect(validateSchema(after)).toEqual([]);

    // 붙여넣기 하나는 실행 취소 한 번이다.
    store.undo();
    expect(deepDiff(store.getSchema(), before)).toEqual([]);
    expect(store.canUndo()).toBe(false);
  });

  it('text/plain(erd)만 있어도 같은 결과를 낸다(보조 형식이 없어도 완전히 동작)', () => {
    const fragment = createClipboardFragment(d1(), ['orders', 'order_item']);
    const viaEnvelope = createStore(d2());
    const viaText = createStore(d2());
    expect(pasteClipboard(viaEnvelope, { json: fragment.json, text: fragment.text }).ok).toBe(true);
    expect(pasteClipboard(viaText, fragment.text).ok).toBe(true);
    expect(deepDiff(viaText.getSchema(), viaEnvelope.getSchema())).toEqual([]);
  });

  it('erd-js JSON 텍스트를 붙여 넣어도 테이블로 들어온다(그룹·주제 영역·보기 설정은 붙이지 않음)', () => {
    const store = createStore(d2());
    const result = pasteClipboard(store, serializeJsonSchema(d1()));
    if (!result.ok) throw new Error(result.reason.message);
    const after = store.getSchema();
    expect(after.tables.map((t) => t.physicalName)).toEqual([
      'orders',
      'member',
      'orders_2',
      'order_item',
      'product',
    ]);
    expect(after.relationships).toHaveLength(2);
    expect(after.groups).toEqual(d2().groups);
    expect(after.subjectAreas).toEqual(d2().subjectAreas);
    expect(validateSchema(after)).toEqual([]);
  });

  it('같은 조각을 같은 붙일 위치로 세 번 붙이면 _2, _3, _4가 붙고, 기준점이 바로 앞보다 (+20, +20) 옮겨진다', () => {
    const fragment = createClipboardFragment(d1(), ['orders']);
    const store = createStore(d2());
    let memo: PasteMemo | null = null;
    const placed: unknown[] = [];
    for (let i = 0; i < 3; i++) {
      const result = pasteClipboard(store, fragment.text, { at: { x: 10, y: 10 }, previous: memo });
      if (!result.ok) throw new Error(result.reason.message);
      memo = result.memo;
      const t = store.getSchema().tables.at(-1);
      placed.push([t?.physicalName, t?.position]);
    }
    expect(placed).toEqual([
      ['orders_2', { x: 10, y: 10 }],
      ['orders_3', { x: 30, y: 30 }],
      ['orders_4', { x: 50, y: 50 }],
    ]);
    // 붙일 위치가 다르면 비켜 놓지 않는다.
    const moved = pasteClipboard(store, fragment.text, { at: { x: 500, y: 500 }, previous: memo });
    expect(moved.ok && store.getSchema().tables.at(-1)?.position).toEqual({ x: 500, y: 500 });
    // 세 번의 붙여넣기는 각각 실행 취소 한 단계다.
    for (let i = 0; i < 4; i++) store.undo();
    expect(deepDiff(store.getSchema(), createStore(d2()).getSchema())).toEqual([]);
  });

  it('물리명 충돌은 비어 있는 가장 작은 번호를 쓴다(_2가 이미 있으면 _3)', () => {
    const target = d2();
    target.tables.push(table('orders_2', [column('orders_2', 'id', 'INT', pk)]));
    const store = createStore(target);
    const fragment = createClipboardFragment(d1(), ['orders']);
    expect(pasteClipboard(store, fragment.text).ok).toBe(true);
    expect(store.getSchema().tables.at(-1)?.physicalName).toBe('orders_3');
    // 논리명은 바꾸지 않는다.
    const named = d1();
    (named.tables[1] as Table).logicalName = '주문';
    const again = createStore(d2());
    expect(pasteClipboard(again, createClipboardFragment(named, ['orders']).text).ok).toBe(true);
    expect(again.getSchema().tables.at(-1)?.logicalName).toBe('주문');
  });

  it('ID는 대상 문서의 모든 ID와 겹치지 않게 다시 정한다: 이름이 같은 ID가 다른 테이블에 있어도 피한다', () => {
    const target: Schema = {
      ...d2(),
      tables: [
        ...d2().tables,
        // ID가 order_item이지만 물리명은 다른 테이블
        table('order_item', [column('order_item', 'order_id', 'INT', pk)], {
          physicalName: 'legacy',
        }),
      ],
    };
    const store = createStore(target);
    const beforeIds = new Set(allIds(store.getSchema()));
    const result = pasteClipboard(
      store,
      createClipboardFragment(d1(), ['orders', 'order_item']).text,
    );
    if (!result.ok) throw new Error(result.reason.message);
    const after = store.getSchema();
    const added = after.tables.slice(target.tables.length);
    expect(added.map((t) => t.physicalName)).toEqual(['orders_2', 'order_item']);
    const pasted = allIds({ ...after, tables: added, groups: [], subjectAreas: [] });
    expect(pasted.filter((id) => beforeIds.has(id))).toEqual([]);
    expect(new Set(allIds(after)).size).toBe(allIds(after).length);
    expect(validateSchema(after)).toEqual([]);
  });

  it('같은 문서에 붙여도 모든 ID가 새것이고 검사 결과가 0건이다', () => {
    const store = createStore(d1());
    const before = new Set(allIds(store.getSchema()));
    const fragment = createClipboardFragment(store.getSchema(), [
      'member',
      'orders',
      'order_item',
      'product',
    ]);
    const result = pasteClipboard(store, fragment);
    if (!result.ok) throw new Error(result.reason.message);
    const after = store.getSchema();
    expect(after.tables.map((t) => t.physicalName).slice(4)).toEqual([
      'member_2',
      'orders_2',
      'order_item_2',
      'product_2',
    ]);
    expect(after.relationships).toHaveLength(4);
    const added = allIds({
      ...after,
      tables: after.tables.slice(4),
      relationships: after.relationships.slice(2),
      groups: [],
      subjectAreas: [],
    });
    expect(added.filter((id) => before.has(id))).toEqual([]);
    expect(validateSchema(after)).toEqual([]);
  });
});

describe('바깥 부모를 가리키던 FK (plan.md §D.2 "일반 컬럼으로 남기고 FK 출처 정보를 지운다")', () => {
  /** c.x를 조각 안 부모 p1(선택 관계)과 바깥 부모 p2(필수 관계, 소유자)가 함께 쓰는 통합 컬럼 */
  function unified(): Schema {
    return schema(
      [
        table('p1', [column('p1', 'x', 'INT', pk)]),
        table('p2', [column('p2', 'x', 'INT', pk)]),
        table('c', [column('c', 'id', 'INT', pk), column('c', 'x', 'INT', { nullable: false })]),
      ],
      [
        rel('p2', ['p2.x'], 'c', ['c.x'], { id: 'outer' }),
        rel('p1', ['p1.x'], 'c', ['c.x'], {
          id: 'inner',
          parentCardinality: 'zeroOrOne',
          ownedChildColumnIds: [],
        }),
      ],
    );
  }

  it('원본은 연결 관계 inner의 NULL 어긋남 경고 하나만 가진다(전제, SPEC-REL-001 결정 D3)', () => {
    // 선택 관계 inner가 연결한 c.x는 소유 관계 outer(필수)를 따라 NOT NULL이다. D3 뒤로는 연결 관계의 규칙과 어긋난
    // 연결 컬럼을 FK_LINKED_NULL_MISMATCH로 알린다(이전에는 통합 컬럼 예외로 0건)
    expect(validateSchema(unified()).map((f) => [f.code, f.elementId])).toEqual([
      ['FK_LINKED_NULL_MISMATCH', 'inner'],
    ]);
  });

  it('바깥 관계만 빠지고, 남은 관계가 그 컬럼의 소유권을 넘겨받으며, 바깥 필수 관계 때문에 NOT NULL이던 컬럼은 NULL 허용이 된다', () => {
    const fragment = createClipboardFragment(unified(), ['p1', 'c']);
    const read = readClipboardFragment(fragment.text);
    if (!read.ok) throw new Error(read.reason.message);
    expect(read.fragment.schema.relationships.map((r) => r.id)).toEqual(['inner']);
    expect('ownedChildColumnIds' in (read.fragment.schema.relationships[0] ?? {})).toBe(false);
    expect(read.fragment.schema.tables[1]?.columns[1]?.nullable).toBe(true);
    expect(validateSchema(read.fragment.schema)).toEqual([]);

    const store = createStore(schema([]));
    expect(pasteClipboard(store, fragment).ok).toBe(true);
    expect(validateSchema(store.getSchema())).toEqual([]);
  });

  it('남는 관계가 없는 바깥 FK는 속성(NULL 여부·PK 여부)을 그대로 둔 일반 컬럼이다', () => {
    const fragment = createClipboardFragment(unified(), ['c']);
    const store = createStore(schema([]));
    expect(pasteClipboard(store, fragment).ok).toBe(true);
    const c = store.getSchema().tables[0];
    expect(c?.columns.map((col) => [col.physicalName, col.nullable, col.primaryKey])).toEqual([
      ['id', false, true],
      ['x', false, false],
    ]);
    expect(store.getSchema().relationships).toEqual([]);
  });

  it('손으로 만든 JSON 조각에 바깥 테이블을 가리키는 관계가 있어도 같은 규칙으로 뺀다', () => {
    const text = serializeJsonSchema({
      ...unified(),
      tables: unified().tables.filter((t) => t.id !== 'p2'),
    });
    const store = createStore(schema([]));
    const result = pasteClipboard(store, text);
    expect(result.ok).toBe(true);
    expect(store.getSchema().relationships.map((r) => r.parentTableId)).toEqual(['p1']);
    expect(validateSchema(store.getSchema())).toEqual([]);
  });
});

describe('조각 만들기 — 결정성과 내용', () => {
  it('같은 선택은 같은 조각(text, json)을 낸다. 테이블 순서는 모델 순서다', () => {
    const a = createClipboardFragment(d1(), ['order_item', 'orders']);
    const b = createClipboardFragment(d1(), ['orders', 'order_item']);
    expect(a).toEqual(b);
    expect(createClipboardFragment(d1(), ['orders', 'order_item'])).toEqual(a);
  });

  it('봉투는 plan.md §D.2 모양이다: format, version, origin, anchor, schema(그룹·주제 영역 빈 목록)', () => {
    const fragment = createClipboardFragment(d1(), ['orders', 'order_item'], {
      instanceId: 'inst-1',
    });
    const envelope = JSON.parse(fragment.json) as Record<string, unknown>;
    expect(Object.keys(envelope)).toEqual(['format', 'version', 'origin', 'anchor', 'schema']);
    expect(envelope['format']).toBe('erd-js/clipboard');
    expect(envelope['version']).toBe(1);
    expect(envelope['origin']).toEqual({ instanceId: 'inst-1' });
    expect(envelope['anchor']).toEqual({ x: 300, y: 100 });
    const s = envelope['schema'] as Schema;
    expect(s.groups).toEqual([]);
    expect(s.subjectAreas).toEqual([]);
    expect(s.tables.map((t) => [t.id, t.groupId])).toEqual([
      ['orders', undefined],
      ['order_item', undefined],
    ]);
    expect(s.relationships.map((r) => r.id)).toEqual([
      'orders(orders.order_id)-order_item(order_item.order_id)',
    ]);
  });

  it('위치가 없는 테이블은 위치 없이 들어온다(자동 배치 대상)', () => {
    const s = d1();
    s.tables.forEach((t) => delete t.position);
    const store = createStore(d2());
    expect(
      pasteClipboard(store, createClipboardFragment(s, ['orders']), { at: { x: 5, y: 5 } }).ok,
    ).toBe(true);
    expect(store.getSchema().tables.at(-1)?.position).toBeUndefined();
  });

  it('planPaste는 저장소를 바꾸지 않고 명령 하나(batch)를 돌려준다', () => {
    const target = d2();
    const read = readClipboardFragment(
      createClipboardFragment(d1(), ['orders', 'order_item']).text,
    );
    if (!read.ok) throw new Error(read.reason.message);
    const plan = planPaste(target, read.fragment, { at: { x: 0, y: 0 } });
    expect(plan.command.type).toBe('batch');
    expect(plan.tableIds).toHaveLength(2);
    expect(deepDiff(target, d2())).toEqual([]);
  });
});

describe('붙여넣기는 전부 아니면 전무 (REQ-CORE-021, design.md §5.1)', () => {
  it('조각 안의 식별 고리처럼 명령이 거부되면 아무것도 바뀌지 않고 이유를 돌려준다', () => {
    const cyclic = schema(
      [
        table('a', [column('a', 'id', 'INT', pk), column('a', 'b_id', 'INT', pk)]),
        table('b', [column('b', 'id', 'INT', pk), column('b', 'a_id', 'INT', pk)]),
      ],
      [
        rel('a', ['a.id'], 'b', ['b.a_id'], { identifying: true }),
        rel('b', ['b.id'], 'a', ['a.b_id'], { identifying: true }),
      ],
    );
    const store = createStore(d2());
    const before = store.getSchema();
    const events: unknown[] = [];
    store.subscribe((e) => events.push(e));
    const result = pasteClipboard(store, serializeJsonSchema(cyclic));
    expect(result.ok).toBe(false);
    expect(!result.ok && result.reason.code).toBe('REJECTED');
    expect(!result.ok && result.reason.rejection?.code).toBe('IDENTIFYING_CYCLE');
    expect(store.getSchema()).toBe(before);
    expect(events).toEqual([]);
    expect(store.canUndo()).toBe(false);
  });

  it('무효 항목이 있는 조각(없는 컬럼을 가리키는 관계)은 붙이지 않는다', () => {
    const broken = schema(
      [table('a', [column('a', 'id', 'INT', pk)]), table('b', [column('b', 'id', 'INT', pk)])],
      [rel('a', ['a.id'], 'b', ['b.ghost'])],
    );
    const store = createStore(d2());
    const before = store.getSchema();
    const result = pasteClipboard(store, serializeJsonSchema(broken));
    expect(!result.ok && result.reason.code).toBe('INVALID_FRAGMENT');
    expect(!result.ok && result.reason.findings?.map((f) => f.code)).toEqual(['REL_MISSING_REF']);
    expect(store.getSchema()).toBe(before);
  });
});

describe('AC-CORE-021 잘못된 붙여넣기 입력 (REQ-CORE-021)', () => {
  function expectUnchanged(input: Parameters<typeof pasteClipboard>[1]): string {
    const store = createStore(d2());
    const before = store.getSchema();
    const events: unknown[] = [];
    store.subscribe((e) => events.push(e));
    let result: ReturnType<typeof pasteClipboard> | undefined;
    expect(() => {
      result = pasteClipboard(store, input);
    }).not.toThrow();
    expect(store.getSchema()).toBe(before);
    expect(events).toEqual([]);
    expect(store.canUndo()).toBe(false);
    if (result === undefined || result.ok) throw new Error('expected a failed paste');
    expect(result.reason.message.length).toBeGreaterThan(0);
    return result.reason.code;
  }

  it('깨진 JSON: 바뀌지 않고 이유가 보고되며 예외가 나가지 않는다', () => {
    const json = createClipboardFragment(d1(), ['orders']).json;
    expect(expectUnchanged(json.slice(0, json.length / 2))).toBe('PARSE_ERROR');
    expect(expectUnchanged({ json: '{"format": "erd-js/clipboard", "version": 1,' })).toBe(
      'PARSE_ERROR',
    );
    expect(
      expectUnchanged({
        json: '{"format":"erd-js/clipboard","version":2,"anchor":{"x":0,"y":0},"schema":{}}',
      }),
    ).toBe('PARSE_ERROR');
  });

  it('문법 오류가 있는 erd 텍스트: 바뀌지 않고 줄 번호가 담긴 이유가 보고된다', () => {
    const text = ['erd 1', 'table a {', '  id INT [pk]', '  ??? broken', '}', ''].join('\n');
    const store = createStore(d2());
    const result = pasteClipboard(store, text);
    expect(!result.ok && result.reason.code).toBe('PARSE_ERROR');
    expect(!result.ok && result.reason.errors?.[0]?.line).toBe(4);
    expect(expectUnchanged(text)).toBe('PARSE_ERROR');
  });

  it('10MB 무작위 텍스트: 바뀌지 않고 이유가 보고되며 예외가 나가지 않는다', () => {
    const rng = createRng(0xc11b0a2d);
    const alphabet = 'abc xyz{}[]()<>"`\\:,.-|o\n\t가나다🙂';
    const chunks: string[] = [];
    let size = 0;
    while (size < 10 * 1024 * 1024) {
      let chunk = '';
      for (let i = 0; i < 4096; i++) chunk += alphabet.charAt(rng.int(0, alphabet.length - 1));
      chunks.push(chunk);
      size += chunk.length;
    }
    expect(expectUnchanged(chunks.join(''))).toBe('PARSE_ERROR');
  }, 60_000);

  it('<script>가 든 이름을 가진 조각: 이름이 문자 그대로 저장된다(코드로 해석되지 않음)', () => {
    const evil = '<script>alert("x")</script>';
    const source = schema([
      table('t', [column('t', 'id', 'INT', pk)], {
        physicalName: evil,
        logicalName: `<img onerror="x">${evil}`,
      }),
    ]);
    for (const input of [
      createClipboardFragment(source, ['t']).text,
      createClipboardFragment(source, ['t']),
      serializeJsonSchema(source),
    ]) {
      const store = createStore(d2());
      const result = pasteClipboard(store, input);
      if (!result.ok) throw new Error(result.reason.message);
      const pasted = store.getSchema().tables.at(-1);
      expect(pasted?.physicalName).toBe(evil);
      expect(pasted?.logicalName).toBe(`<img onerror="x">${evil}`);
    }
  });

  it('읽기는 통과하지만 붙이는 단계에서 터지는 조각(모르는 필드가 5000겹 중첩): 바뀌지 않고 이유가 보고되며 예외가 나가지 않는다', () => {
    const depth = 5000;
    const deep = '['.repeat(depth) + ']'.repeat(depth);
    const fragment = `{"version":1,"tables":[{"id":"t","physicalName":"t","columns":[],"x":${deep}}],"relationships":[],"groups":[],"subjectAreas":[]}`;
    expect(readClipboardFragment(fragment).ok).toBe(true);
    expect(expectUnchanged(fragment)).toBe('REJECTED');
  });

  it('던져진 값이 Error가 아니어도 이유 메시지를 만든다(erd 파서의 attempt()와 같은 규칙)', () => {
    expect(errorMessage(new RangeError('too deep'))).toBe('too deep');
    expect(errorMessage('boom')).toBe('boom');
    expect(errorMessage(undefined)).toBe('undefined');
  });

  it('붙여넣기가 반영된 뒤 호스트 구독자가 던진 예외는 실패로 바꾸지 않는다(저장소의 구독자 오류 규칙, 변경과 실행 취소 한 단계는 남는다)', () => {
    const store = createStore(d2());
    store.subscribe(() => {
      throw new Error('host listener failed');
    });
    expect(() => pasteClipboard(store, createClipboardFragment(d1(), ['orders']))).toThrow(
      'host listener failed',
    );
    expect(store.getSchema().tables.at(-1)?.physicalName).toBe('orders_2');
    expect(store.canUndo()).toBe(true);
  });

  it('문자열이 아닌 입력도 예외 없이 거부한다', () => {
    expect(expectUnchanged(42 as never)).toBe('PARSE_ERROR');
    expect(expectUnchanged({} as never)).toBe('PARSE_ERROR');
  });

  it('보조 형식(봉투)이 깨졌으면 text/plain으로 읽는다', () => {
    const fragment = createClipboardFragment(d1(), ['orders']);
    const store = createStore(d2());
    expect(pasteClipboard(store, { json: '{broken', text: fragment.text }).ok).toBe(true);
    expect(store.getSchema().tables.at(-1)?.physicalName).toBe('orders_2');
  });
});
