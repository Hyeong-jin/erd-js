// 관계를 적힌 그대로 넣는 명령 `insertRelationship` (붙여넣기용, plan.md §D.2, design.md §8).
// `addRelationship`과 달리 관계 만들기 규칙(REQ-CORE-013)·NULL 동기화(REQ-CORE-018)·PK 추가 연쇄(REQ-CORE-015)를 돌리지 않는다.
// 일관성 규칙 가운데 식별 고리·식별 자기 참조 검사(REQ-CORE-019)만 한다. 입력의 참조는 적용 전에 확인한다.
import { describe, expect, it } from 'vitest';
import { createStore, ownedRelationshipIds, validateSchema } from '../../src/model/index.js';
import type { CommandResult, Relationship } from '../../src/model/index.js';
import { deepDiff } from '../support/deep-diff.js';
import { column, rel, schema, table } from './fixtures.js';

const pk = { primaryKey: true, nullable: false } as const;

function base() {
  return schema([
    table('member', [column('member', 'id', 'INT', pk)]),
    table('orders', [
      column('orders', 'id', 'INT', pk),
      column('orders', 'buyer', 'INT', { nullable: false }),
      column('orders', 'member_id', 'INT'),
    ]),
  ]);
}

function reason(result: CommandResult): string {
  return result.ok ? 'ok' : result.reason.code;
}

describe('insertRelationship — 적힌 자식 컬럼과 소유 목록을 그대로 넣는다', () => {
  it('롤네임 자식 컬럼과 연결 컬럼(소유 아님)을 그대로 쓰고, 컬럼을 새로 만들거나 바꾸지 않는다', () => {
    const store = createStore(base());
    const before = store.getSchema();
    const relationship: Relationship = rel('member', ['member.id'], 'orders', ['orders.buyer'], {
      id: 'buyer-rel',
      ownedChildColumnIds: [],
    });
    const result = store.execute({ type: 'insertRelationship', relationship });
    expect(reason(result)).toBe('ok');

    const after = store.getSchema();
    // 테이블은 한 글자도 바뀌지 않는다(관계 만들기 규칙이면 orders에 `id` 이름 충돌로 새 컬럼이 생겼을 것).
    expect(deepDiff(after.tables, before.tables)).toEqual([]);
    expect(deepDiff(after.relationships, [relationship])).toEqual([]);
    expect(ownedRelationshipIds(store.getIndex(), 'orders.buyer')).toEqual([]);
    expect(result.ok && result.event?.relationships.added).toEqual(['buyer-rel']);
    expect(result.ok && result.event?.columns.updated).toEqual([]);
    // 실행 취소 한 번이면 처음 상태다.
    store.undo();
    expect(deepDiff(store.getSchema(), before)).toEqual([]);
  });

  it('NULL 동기화를 하지 않는다: 선택 관계의 NOT NULL 자식 컬럼도 그대로다', () => {
    const store = createStore(base());
    const relationship = rel('member', ['member.id'], 'orders', ['orders.buyer'], {
      id: 'r',
      parentCardinality: 'zeroOrOne',
    });
    expect(reason(store.execute({ type: 'insertRelationship', relationship }))).toBe('ok');
    const buyer = store.getSchema().tables[1]?.columns[1];
    expect(buyer?.nullable).toBe(false);
  });

  it('식별 관계도 PK 추가 연쇄 없이 그대로 넣는다(자식 컬럼의 PK 여부는 입력이 정한다)', () => {
    const s = base();
    s.tables.push(
      table('line', [column('line', 'order_id', 'INT', pk), column('line', 'no', 'INT', pk)]),
    );
    s.relationships.push(
      rel('orders', ['orders.id'], 'line', ['line.order_id'], { id: 'o-l', identifying: true }),
    );
    const store = createStore(s);
    const before = store.getSchema();
    const relationship = rel('member', ['member.id'], 'orders', ['orders.member_id'], {
      id: 'm-o',
      identifying: true,
    });
    expect(reason(store.execute({ type: 'insertRelationship', relationship }))).toBe('ok');
    // addRelationship이었다면 orders.member_id가 PK가 되고 line에 member_id가 연쇄로 생겼을 것이다.
    expect(deepDiff(store.getSchema().tables, before.tables)).toEqual([]);
  });

  it('소유 목록을 정규화한다: 자식 컬럼 전부를 담은 목록은 필드를 생략한다', () => {
    const store = createStore(base());
    const relationship = rel('member', ['member.id'], 'orders', ['orders.member_id'], {
      id: 'r',
      ownedChildColumnIds: ['orders.member_id'],
    });
    expect(reason(store.execute({ type: 'insertRelationship', relationship }))).toBe('ok');
    expect('ownedChildColumnIds' in (store.getSchema().relationships[0] ?? {})).toBe(false);
    expect(ownedRelationshipIds(store.getIndex(), 'orders.member_id')).toEqual(['r']);
  });

  it('일관된 입력이면 넣은 뒤 불러오기 검사 결과가 0건이다', () => {
    const store = createStore(base());
    const relationship = rel('member', ['member.id'], 'orders', ['orders.member_id'], {
      id: 'r',
      parentCardinality: 'zeroOrOne',
    });
    expect(reason(store.execute({ type: 'insertRelationship', relationship }))).toBe('ok');
    expect(validateSchema(store.getSchema())).toEqual([]);
  });
});

describe('insertRelationship — 거부 (상태·기록·이벤트 그대로)', () => {
  const cases: [string, Relationship, string][] = [
    [
      '같은 ID',
      rel('member', ['member.id'], 'orders', ['orders.member_id'], { id: 'dup' }),
      'DUPLICATE_ID',
    ],
    [
      '없는 부모 테이블',
      rel('ghost', ['ghost.id'], 'orders', ['orders.member_id'], { id: 'x' }),
      'NOT_FOUND',
    ],
    [
      '없는 자식 컬럼',
      rel('member', ['member.id'], 'orders', ['orders.ghost'], { id: 'x' }),
      'NOT_FOUND',
    ],
    [
      '부모 컬럼이 다른 테이블 것',
      rel('member', ['orders.id'], 'orders', ['orders.member_id'], { id: 'x' }),
      'NOT_FOUND',
    ],
    [
      '컬럼 쌍 수가 다름',
      rel('member', ['member.id'], 'orders', ['orders.member_id', 'orders.buyer'], { id: 'x' }),
      'INVALID_VALUE',
    ],
    [
      '한쪽만 컬럼이 있음',
      rel('member', ['member.id'], 'orders', [], { id: 'x' }),
      'INVALID_VALUE',
    ],
    [
      '같은 자식 컬럼 두 번',
      rel('orders', ['orders.id', 'orders.id'], 'orders', ['orders.buyer', 'orders.buyer'], {
        id: 'x',
      }),
      'INVALID_VALUE',
    ],
    [
      '소유 목록에 자식 컬럼이 아닌 것',
      rel('member', ['member.id'], 'orders', ['orders.member_id'], {
        id: 'x',
        ownedChildColumnIds: ['orders.buyer'],
      }),
      'INVALID_VALUE',
    ],
    [
      '모르는 열거값',
      {
        ...rel('member', ['member.id'], 'orders', ['orders.member_id'], { id: 'x' }),
        parentCardinality: 'many' as never,
      },
      'INVALID_VALUE',
    ],
    [
      '식별 자기 참조',
      rel('orders', ['orders.id'], 'orders', ['orders.buyer'], { id: 'x', identifying: true }),
      'IDENTIFYING_SELF_REFERENCE',
    ],
  ];

  it.each(cases)('%s → 거부', (_label, relationship, code) => {
    const s = base();
    s.relationships.push(
      rel('member', ['member.id'], 'orders', ['orders.member_id'], { id: 'dup' }),
    );
    const store = createStore(s);
    const before = store.getSchema();
    const events: unknown[] = [];
    store.subscribe((e) => events.push(e));
    expect(reason(store.execute({ type: 'insertRelationship', relationship }))).toBe(code);
    expect(store.getSchema()).toBe(before);
    expect(events).toEqual([]);
    expect(store.canUndo()).toBe(false);
  });

  it('식별 고리를 닫는 관계는 IDENTIFYING_CYCLE로 거부한다(유일하게 돌리는 일관성 규칙)', () => {
    const s = schema([
      table('a', [column('a', 'id', 'INT', pk), column('a', 'b_id', 'INT', pk)]),
      table('b', [column('b', 'id', 'INT', pk), column('b', 'a_id', 'INT', pk)]),
    ]);
    s.relationships.push(rel('a', ['a.id'], 'b', ['b.a_id'], { id: 'a-b', identifying: true }));
    const store = createStore(s);
    const closing = rel('b', ['b.id'], 'a', ['a.b_id'], { id: 'b-a', identifying: true });
    expect(reason(store.execute({ type: 'insertRelationship', relationship: closing }))).toBe(
      'IDENTIFYING_CYCLE',
    );
    // 비식별이면 고리가 아니므로 들어간다.
    const nonIdentifying = { ...closing, identifying: false };
    expect(
      reason(store.execute({ type: 'insertRelationship', relationship: nonIdentifying })),
    ).toBe('ok');
  });

  it('batch 안에서 하나라도 거부되면 batch 전체가 적용되지 않는다', () => {
    const store = createStore(base());
    const before = store.getSchema();
    const result = store.execute({
      type: 'batch',
      commands: [
        { type: 'addTable', table: table('extra', [column('extra', 'id', 'INT', pk)]) },
        {
          type: 'insertRelationship',
          relationship: rel('extra', ['extra.id'], 'orders', ['orders.ghost'], { id: 'bad' }),
        },
      ],
    });
    expect(reason(result)).toBe('NOT_FOUND');
    expect(store.getSchema()).toBe(before);
  });
});
