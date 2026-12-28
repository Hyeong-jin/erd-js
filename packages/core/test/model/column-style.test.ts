// SPEC-STYLE-001 M1 — 컬럼 꾸밈 모델 필드·정규형·명령 (REQ-STY-001·002, design.md §3, AC-STY-001·002).
import { describe, expect, it } from 'vitest';
import {
  canonicalColumnStyle,
  COLUMN_STYLE_COLORS,
  createStore,
  loadSchema,
  serializeJsonSchema,
} from '../../src/model/index.js';
import type { Command, Schema } from '../../src/model/index.js';
import { columnOf, s0 } from '../support/style-schema.js';

const memoStyle = (schema: Schema) => columnOf(schema, 'orders', 'orders.memo').style;

function update(
  set: Record<string, unknown>,
  columnId = 'orders.memo',
  tableId = 'orders',
): Command {
  return { type: 'updateColumn', tableId, columnId, set } as Command;
}

/** JSON 문서 하나에서 orders.memo의 꾸밈만 바꾼 텍스트 */
function jsonWithMemoStyle(style: unknown): string {
  const doc = JSON.parse(serializeJsonSchema(s0())) as {
    tables: { columns: Record<string, unknown>[] }[];
  };
  const memo = doc.tables[1]?.columns[1] as Record<string, unknown>;
  memo['style'] = style;
  return JSON.stringify(doc);
}

describe('정규형 함수 canonicalColumnStyle (design.md §3.2)', () => {
  it('false 플래그·빈 문자열 색을 지우고 남은 키가 없으면 undefined', () => {
    expect(canonicalColumnStyle({ bold: true, italic: false, color: '' })).toEqual({ bold: true });
    expect(canonicalColumnStyle({ bold: false, fill: '' })).toBeUndefined();
    expect(canonicalColumnStyle({})).toBeUndefined();
    expect(canonicalColumnStyle(undefined)).toBeUndefined();
  });

  it('모르는 이름과 중첩 extra는 그대로, 빈 extra는 지운다', () => {
    expect(canonicalColumnStyle({ color: 'orange', extra: { zz: 1 } })).toEqual({
      color: 'orange',
      extra: { zz: 1 },
    });
    expect(canonicalColumnStyle({ extra: {} })).toBeUndefined();
  });

  it('바뀐 것이 없으면 같은 객체를 돌려준다', () => {
    const style = { underline: true, fill: 'teal' };
    expect(canonicalColumnStyle(style)).toBe(style);
  });

  it('팔레트 이름 여덟(차례 = 번호 1~8)', () => {
    expect(COLUMN_STYLE_COLORS).toEqual([
      'red',
      'yellow',
      'green',
      'teal',
      'blue',
      'purple',
      'pink',
      'gray',
    ]);
  });
});

describe('AC-STY-001 모델 필드와 정규형 (REQ-STY-001)', () => {
  const plain = serializeJsonSchema(s0());

  it('(1) updateColumn으로 bold·color를 두면 JSON 컬럼 객체에 "style":{"bold":true,"color":"blue"}', () => {
    const store = createStore(s0());
    expect(store.execute(update({ style: { bold: true, color: 'blue' } })).ok).toBe(true);
    const text = serializeJsonSchema(store.getSchema());
    expect(text).toContain('"style": {\n');
    const memo = (JSON.parse(text) as { tables: { columns: Record<string, unknown>[] }[] })
      .tables[1]?.columns[1];
    expect(memo?.['style']).toEqual({ bold: true, color: 'blue' });
    expect(Object.keys(memo ?? {}).at(-1)).toBe('style');
  });

  it.each([
    ['(2) bold: false', { bold: false }],
    ['(3) 빈 style', {}],
    ['(4) 빈 문자열 color', { color: '' }],
  ])('%s → style 키 없음, 꾸밈 없는 S0와 바이트 같음', (_, style) => {
    const store = createStore(s0());
    expect(store.execute(update({ style })).ok).toBe(true);
    expect(memoStyle(store.getSchema())).toBeUndefined();
    expect(serializeJsonSchema(store.getSchema())).toBe(plain);
  });

  it('(5) 팔레트 밖 이름 orange는 그대로, 경고 없음(다시 loadSchema하면 findings 0)', () => {
    const store = createStore(s0());
    expect(store.execute(update({ style: { color: 'orange' } })).ok).toBe(true);
    expect(memoStyle(store.getSchema())).toEqual({ color: 'orange' });
    const reloaded = loadSchema(serializeJsonSchema(store.getSchema()));
    expect(reloaded.findings).toHaveLength(0);
    expect(memoStyle(reloaded.schema)).toEqual({ color: 'orange' });
  });

  it('(6) {bold:false, fill:red, color:""}를 불러오면 {"fill":"red"}', () => {
    const read = loadSchema(jsonWithMemoStyle({ bold: false, fill: 'red', color: '' }));
    expect(memoStyle(read.schema)).toEqual({ fill: 'red' });
    expect(serializeJsonSchema(read.schema)).toContain('"style": {\n');
  });

  it('(7) 빈 style을 불러오면 style 키 없음(꾸밈 없는 S0와 바이트 같음)', () => {
    const read = loadSchema(jsonWithMemoStyle({}));
    expect('style' in columnOf(read.schema, 'orders', 'orders.memo')).toBe(false);
    expect(serializeJsonSchema(read.schema)).toBe(plain);
  });
});

describe('AC-STY-002 명령 (REQ-STY-002)', () => {
  it('(1) updateColumn 뒤 undo 한 번이면 꾸밈 없는 상태', () => {
    const store = createStore(s0());
    const before = serializeJsonSchema(store.getSchema());
    expect(store.execute(update({ style: { bold: true } })).ok).toBe(true);
    expect(memoStyle(store.getSchema())).toEqual({ bold: true });
    store.undo();
    expect(serializeJsonSchema(store.getSchema())).toBe(before);
  });

  it('(2) batch로 두 컬럼에 fill green, undo 한 번이면 둘 다 원래대로', () => {
    const store = createStore(s0());
    const before = serializeJsonSchema(store.getSchema());
    const result = store.execute({
      type: 'batch',
      commands: [
        update({ style: { fill: 'green' } }),
        update({ style: { fill: 'green' } }, 'member.email', 'member'),
      ],
    });
    expect(result.ok).toBe(true);
    const after = store.getSchema();
    expect(memoStyle(after)).toEqual({ fill: 'green' });
    expect(columnOf(after, 'member', 'member.email').style).toEqual({ fill: 'green' });
    store.undo();
    expect(serializeJsonSchema(store.getSchema())).toBe(before);
  });

  it.each([
    ['(3) bold가 문자열', { bold: 'yes' }],
    ['(4) color가 숫자', { color: 3 }],
    ['style이 객체가 아님', 7],
  ])('%s → ok:false, INVALID_VALUE, 모델 그대로', (_, style) => {
    const store = createStore(s0());
    const before = store.getSchema();
    const result = store.execute(update({ style }));
    expect(result.ok).toBe(false);
    expect(result.ok ? '' : result.reason.code).toBe('INVALID_VALUE');
    expect(store.getSchema()).toBe(before);
  });

  it('(5) 부모 PK에 꾸밈을 두어도 FK 자식 컬럼에 꾸밈이 생기지 않는다', () => {
    const store = createStore(s0());
    expect(store.execute(update({ style: { bold: true } }, 'member.member_id', 'member')).ok).toBe(
      true,
    );
    expect(columnOf(store.getSchema(), 'member', 'member.member_id').style).toEqual({ bold: true });
    expect('style' in columnOf(store.getSchema(), 'orders', 'orders.member_id')).toBe(false);
  });

  it('(6) addColumn으로 만든 새 컬럼에는 꾸밈이 없다', () => {
    const store = createStore(s0());
    const result = store.execute({
      type: 'addColumn',
      tableId: 'orders',
      column: {
        id: 'orders.note',
        physicalName: 'note',
        dataType: 'TEXT',
        nullable: true,
        primaryKey: false,
      },
    });
    expect(result.ok).toBe(true);
    expect('style' in columnOf(store.getSchema(), 'orders', 'orders.note')).toBe(false);
  });

  it('(7) 꾸밈 있는 memo가 있을 때 r1을 지우고 다시 만든 FK 컬럼에는 꾸밈이 없다', () => {
    const store = createStore(s0());
    expect(store.execute(update({ style: { bold: true, fill: 'pink' } })).ok).toBe(true);
    expect(store.execute({ type: 'removeRelationship', relationshipId: 'r1' }).ok).toBe(true);
    const result = store.execute({
      type: 'addRelationship',
      relationship: {
        id: 'r1',
        parentTableId: 'member',
        childTableId: 'orders',
        identifying: false,
        parentCardinality: 'one',
        childCardinality: 'zeroOrMany',
      },
    });
    expect(result.ok).toBe(true);
    const after = store.getSchema();
    const rel = after.relationships.find((r) => r.id === 'r1');
    const fk = columnOf(after, 'orders', rel?.childColumnIds[0] ?? '');
    expect('style' in fk).toBe(false);
    expect(memoStyle(after)).toEqual({ bold: true, fill: 'pink' });
  });

  it('style: undefined는 꾸밈을 지운다', () => {
    const store = createStore(s0());
    store.execute(update({ style: { strike: true } }));
    expect(store.execute(update({ style: undefined })).ok).toBe(true);
    expect('style' in columnOf(store.getSchema(), 'orders', 'orders.memo')).toBe(false);
  });
});
