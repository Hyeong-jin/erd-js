import { parseErd, type Schema } from '@erd-js/core/model';
import { describe, expect, it } from 'vitest';
import { DETAIL_LIMIT, readStatements, viewDiagram, WHOLE_LIMIT } from '../src/view.ts';

/** 테이블 n개가 사슬로 이어진 다이어그램 */
function chain(n: number, group = ''): Schema {
  const tables = Array.from(
    { length: n },
    (_, i) =>
      `table t${i} "표${i}호" {\n  id "번호" BIGINT [pk]\n  prev_id "앞" BIGINT\n  memo "메모" TEXT\n}`,
  );
  const rels = Array.from({ length: n - 1 }, (_, i) => `rel t${i}(id) |o..o{ t${i + 1}(prev_id)`);
  const { schema, errors } = parseErd(['erd 1', ...tables, ...rels, group, ''].join('\n'));
  expect(errors).toEqual([]);
  return schema;
}
const id = (schema: Schema, name: string): string =>
  schema.tables.find((t) => t.physicalName === name)?.id ?? '';
const tablesIn = (seen: readonly string[]): string[] =>
  seen.filter((key) => key.startsWith('table ')).map((key) => key.slice(6));

describe('viewDiagram', () => {
  it('sends a small diagram whole', () => {
    const { text, seen } = viewDiagram(chain(3), [], '고쳐 줘');
    expect(text).not.toContain('Partial view');
    expect(tablesIn(seen)).toEqual(['t0', 't1', 't2']);
  });

  it('sends the selected table in full and the ones next to it by name', () => {
    const schema = chain(100);
    const { text, seen } = viewDiagram(schema, [id(schema, 't50')], '표7호도');
    expect(tablesIn(seen)).toEqual(['t50']);
    expect(text).toContain('// t49 "표49호"(id BIGINT)');
    expect(text).toContain('// t51 "표51호"(id BIGINT)');
    expect(text).toContain('rel t49(id)');
    expect(text).not.toContain('rel t10(id)');
    expect(text).toMatch(/Not shown: \d+ more tables, 97 more rel lines/);
    expect(text.length).toBeLessThan(WHOLE_LIMIT);
  });

  it('takes the tables of a selected column, relationship or group', () => {
    const schema = chain(100, 'group g "묶음" { t1, t2 }');
    const column = schema.tables[9]?.columns[1]?.id ?? '';
    const rel = schema.relationships[20]?.id ?? '';
    expect(tablesIn(viewDiagram(schema, [column, rel, 'g'], '').seen)).toEqual([
      't1',
      't2',
      't9',
      't20',
      't21',
    ]);
  });

  it('without a selection takes the tables named in the request and the last few changed', () => {
    const schema = chain(100);
    const recent = [id(schema, 't3')];
    expect(tablesIn(viewDiagram(schema, [], 'T60에 표41호를 이어 줘', recent).seen)).toEqual([
      't3',
      't41',
      't60',
    ]);
    const draft = schema.tables.map((t) => t.id);
    const { text, seen } = viewDiagram(schema, [], '알림 기능을 넣어 줘', draft);
    expect(tablesIn(seen)).toEqual([]);
    expect(text).toContain('// t99 ');
  });

  it('stays within its limits for ten thousand tables, all selected or none', () => {
    const schema = chain(10_000);
    const every = schema.tables.map((t) => t.id);
    for (const selection of [every, []]) {
      const { text } = viewDiagram(schema, selection, '정리해 줘');
      expect(text.length).toBeLessThan(DETAIL_LIMIT * 1.8);
      expect(text).toContain('Partial view of 10000 tables');
    }
  });
});

describe('readStatements', () => {
  it('reads tables and groups, and suggests similar names for the others', () => {
    const schema = chain(30, 'group g "묶음" { t1, t2 }');
    const { text, seen } = readStatements(schema, ['table t4', 'group g', '표2', 'zzz']);
    expect(seen).toEqual([
      'table t4',
      'group g',
      'rel t3(id)>t4(prev_id)',
      'rel t4(id)>t5(prev_id)',
    ]);
    expect(text).toContain('memo "메모" TEXT');
    expect(text).toContain('// No "표2". Similar: t2 "표2호"(id BIGINT); t20');
    expect(text).toContain('// No "zzz". Similar: none');
  });

  it('says which ones did not fit', () => {
    const schema = chain(400);
    const names = schema.tables.map((t) => t.physicalName);
    expect(readStatements(schema, names).text).toContain('// Too long, read separately: table t');
  });
});
