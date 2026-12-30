// 컬럼 쌍 없는 관계: 다대다(양쪽 끝이 여럿)와 PK 없는 부모의 관계. 연결 테이블 없이 관계선 하나다.
import { describe, expect, it } from 'vitest';
import { parseErd, serializeErd } from '../../src/formats/erd/index.js';
import type { Command, Schema } from '../../src/model/index.js';
import { createStore, validateSchema } from '../../src/model/index.js';

const schema = (text: string): Schema => {
  const { schema: read, errors } = parseErd(text);
  expect(errors).toEqual([]);
  return read;
};
const base = `erd 1

table student "학생" {
  id int [pk]
  name text
}
table course {
  id int [pk]
}
table memo {
  body text
}
`;
const many = {
  identifying: false,
  parentCardinality: 'zeroOrMany',
  childCardinality: 'oneOrMany',
} as const;
const open = (...commands: Command[]) => {
  const store = createStore(schema(base));
  for (const c of commands) expect(store.execute(c).ok).toBe(true);
  return store;
};
const add = (set: object = {}): Command => ({
  type: 'addRelationship',
  relationship: { id: 'r', parentTableId: 'student', childTableId: 'course', ...many, ...set },
});
const rel = (s: Schema) => s.relationships[0];

describe('다대다 관계', () => {
  it('만들면 컬럼도 테이블도 생기지 않고 검사에 걸리지 않는다', () => {
    const before = schema(base);
    const next = open(add()).getSchema();
    expect(next.tables).toEqual(before.tables);
    expect(rel(next)).toMatchObject({ ...many, parentColumnIds: [], childColumnIds: [] });
    expect(validateSchema(next)).toEqual([]);
  });

  it('.erd로 쓰고 다시 읽으면 같다. 기호는 여덟 가지를 모두 쓴다', () => {
    for (const parentCardinality of ['zeroOrMany', 'oneOrMany'] as const)
      for (const childCardinality of ['one', 'zeroOrOne', 'zeroOrMany', 'oneOrMany'] as const) {
        const next = open(add({ parentCardinality, childCardinality })).getSchema();
        const text = serializeErd(next);
        expect(text).toMatch(/^rel student \S+ course$/m);
        expect(schema(text)).toEqual(schema(serializeErd(schema(text))));
        expect(rel(schema(text))).toMatchObject({ parentCardinality, childCardinality });
      }
  });

  it('1 : N을 다대다로 바꾸면 관계가 만든 FK 컬럼이 사라지고, 실행 취소로 돌아온다', () => {
    const store = open(add({ parentCardinality: 'one' }));
    expect(store.getSchema().tables[1]?.columns).toHaveLength(2);
    const before = store.getSchema();
    store.execute({
      type: 'updateRelationship',
      relationshipId: 'r',
      set: { parentCardinality: 'zeroOrMany' },
    });
    expect(store.getSchema().tables[1]?.columns).toHaveLength(1);
    expect(rel(store.getSchema())?.childColumnIds).toEqual([]);
    store.undo();
    expect(store.getSchema()).toEqual(before);
  });

  it('부모 PK를 더하거나 지워도 자식 컬럼이 따라 바뀌지 않는다', () => {
    const store = open(add());
    const child = store.getSchema().tables[1];
    store.execute({
      type: 'updateColumn',
      tableId: 'student',
      columnId: store.getSchema().tables[0]?.columns[1]?.id as string,
      set: { primaryKey: true, nullable: false },
    });
    store.execute({
      type: 'removeColumn',
      tableId: 'student',
      columnId: store.getSchema().tables[0]?.columns[0]?.id as string,
    });
    expect(store.getSchema().tables[1]).toEqual(child);
    expect(store.getSchema().relationships).toHaveLength(1);
  });

  it('컬럼을 적은 다대다 줄은 그 관계만 버리고 알린다', () => {
    const { errors, schema: read } = parseErd(`${base}\nrel student(id) }o--o{ course(id)\n`);
    expect(errors).toMatchObject([{ code: 81, drop: 'element' }]);
    expect(read.relationships).toEqual([]);
  });
});

describe('PK 없는 부모의 관계', () => {
  it('컬럼 쌍 없이 만들고 빈 괄호로 적는다', () => {
    const next = open(add({ parentTableId: 'memo', parentCardinality: 'one' })).getSchema();
    expect(rel(next)?.parentColumnIds).toEqual([]);
    const text = serializeErd(next);
    expect(text).toContain('memo()');
    expect(rel(schema(text))).toMatchObject({ parentTableId: 'memo', childColumnIds: [] });
  });
});

describe('위치를 담지 못하는 형식의 다시 읽기', () => {
  it('setSchema(…, true)는 손으로 옮긴 자리를 지키고, 보통은 지운다', () => {
    const moved: Command = {
      type: 'updateTable',
      tableId: 'memo',
      set: { position: { x: 7, y: 8 } },
    };
    const text = schema(base.replace('body', 'text'));
    const kept = open(moved);
    kept.setSchema(text, true);
    expect(kept.getSchema().tables[2]?.position).toEqual({ x: 7, y: 8 });
    const cleared = open(moved);
    cleared.setSchema(text);
    expect(cleared.getSchema().tables[2]?.position).toBeUndefined();
  });
});
