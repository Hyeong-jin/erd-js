// AC-MMD-011 라벨·키·지은 컬럼·글자 바꾸기 (REQ-MMD-011, design.md §9.1, §9.2).
import { describe, expect, it } from 'vitest';
import type { Column, Relationship, Schema, Table } from '@erd-js/core/model';
import { read, write, must } from './support.js';

const col = (tableId: string, name: string, extra: Partial<Column> = {}): Column => ({
  id: `${tableId}.${name}`,
  physicalName: name,
  dataType: 'int',
  nullable: true,
  primaryKey: false,
  ...extra,
});
const tbl = (
  id: string,
  physicalName: string,
  columns: Column[],
  extra: Partial<Table> = {},
): Table => ({
  id,
  physicalName,
  columns,
  ...extra,
});
const link = (
  childTableId: string,
  child: string,
  extra: Partial<Relationship> = {},
): Relationship => ({
  id: `to-${childTableId}-${child}`,
  parentTableId: 't8',
  parentColumnIds: ['t8.id'],
  childTableId,
  childColumnIds: [`${childTableId}.${child}`],
  identifying: false,
  parentCardinality: 'one',
  childCardinality: 'zeroOrMany',
  ...extra,
});

const COLUMN_NAMES = ['order "x"', '50%', '*star', 'a b', 'PK', 'pk', 'end', '이름'];
const schema: Schema = {
  version: 1,
  tables: [
    tbl(
      't1',
      'order "x"',
      COLUMN_NAMES.map((n, i) => col('t1', `c${i}`, { physicalName: n })),
      {
        logicalName: '고객',
      },
    ),
    tbl(
      't2',
      '50%',
      [
        col('t2', 'a', { dataType: '' }),
        col('t2', 'b', { dataType: 'varchar', length: 40 }),
        col('t2', 'c', { dataType: 'numeric', precision: 10, scale: 2 }),
        col('t2', 'd', { dataType: '2D' }),
        col('t2', 'e', { dataType: 'double precision' }),
        col('t2', 'f', { dataType: 'List~int~' }),
        col('t2', 'g', { dataType: 'int?' }),
      ],
      { logicalName: 'quote"d' },
    ),
    tbl(
      't3',
      '*star',
      [
        col('t3', 'a', { comment: 'say "hi"' }),
        col('t3', 'b', { comment: '두 줄\n설명' }),
        col('t3', 'c', { comment: 'a; b' }),
        col('t3', 'd', { comment: 'x } y' }),
      ],
      { logicalName: 'a]b' },
    ),
    tbl('t4', 'a b', [], { logicalName: '' }),
    tbl('t5', 'a.b', [col('t5', 'x')]),
    tbl('t6', 'class', [col('t6', 'y')]),
    tbl('t7', 'CLASS', [col('t7', 'z')]),
    tbl('t8', '회원', [col('t8', 'id', { primaryKey: true, nullable: false })]),
    tbl('t9', 'LINE-ITEM', [
      col('t9', 'a'),
      col('t9', 'b', { unique: true }),
      col('t9', 'k', { primaryKey: true, nullable: false, unique: true }),
      col('t9', 's', { extra: { 'erd-js:mermaid': { synthetic: true } } }),
    ]),
  ],
  relationships: [
    link('t9', 'a', { name: 'n1' }),
    link('t9', 's', { phrase: { parent: '가진다' } }),
    link('t5', 'x', { phrase: { child: '속한다' } }),
    link('t6', 'y'),
    link('t7', 'z', { name: 'buys;' }),
    link('t9', 'k'),
  ],
  groups: [],
  subjectAreas: [],
};

const text = write(schema);
const lines = text.split('\n');
const entityLines = lines.filter(
  (l) =>
    /^ {4}\S/.test(l) &&
    !l.includes('--') &&
    !l.includes('..') &&
    l !== '    }' &&
    !l.startsWith('    %%'),
);
const block = (head: string): string[] => {
  const start = lines.findIndex((l) => l.startsWith(`    ${head}`));
  const end = lines.indexOf('    }', start);
  return lines.slice(start + 1, end).map((l) => l.trim());
};

describe('AC-MMD-011 쓰기 규칙', () => {
  it('라벨: name → phrase.parent → phrase.child → ""', () => {
    const labels = lines
      .filter((l) => l.includes('||..'))
      .map((l) => l.slice(l.indexOf(' : ') + 3));
    expect(labels).toEqual(['"n1"', '"가진다"', '"속한다"', '""', '"buys;"', '""']);
  });

  it('엔티티 이름 바꾸기와 따옴표, 별칭', () => {
    expect(entityLines.map((l) => l.trim().replace(/ \{$/, ''))).toEqual([
      '"order _x_"["고객"]',
      '"50_"["quote_d"]',
      '"*star"["a_b"]',
      '"a b"',
      '"a.b"',
      '"class"',
      '"CLASS"',
      '회원',
      'LINE-ITEM',
    ]);
  });

  it('속성 이름 바꾸기', () => {
    expect(block('"order _x_"').map((l) => l.split(' ')[1])).toEqual([
      'order__x_',
      '_50_',
      '_star',
      'a_b',
      '_PK',
      '_pk',
      '_end',
      '이름',
    ]);
  });

  it('타입 바꾸기', () => {
    expect(block('"50_"').map((l) => l.split(' ')[0])).toEqual([
      'unknown',
      'varchar(40)',
      'numeric(10,2)',
      '_2D',
      'double_precision',
      'List~int~',
      'int_',
    ]);
  });

  it('설명 바꾸기(따옴표 안의 ;·}는 그대로)', () => {
    expect(block('"*star"').map((l) => l.slice(l.indexOf('"')))).toEqual([
      `"say 'hi'"`,
      '"두 줄 설명"',
      '"a; b"',
      '"x } y"',
    ]);
  });

  it('키: FK로 쓰이는 컬럼에만 FK, 순서 PK, FK, UK. 지은 컬럼은 쓰지 않는다', () => {
    expect(block('LINE-ITEM')).toEqual(['int a FK', 'int b UK', 'int k PK, FK, UK']);
    expect(text).not.toMatch(/^ {8}int s\b/m);
    expect(text).toContain('%% erd-js:rel 2 "회원"("id") "LINE-ITEM"(+"s")');
  });

  it('다시 읽으면 이슈 0건, 테이블 아홉, _PK·_pk는 키 아님, 설명·라벨이 돌아오고 두 번째 쓰기가 같다', () => {
    const back = read(text);
    expect(back.errors).toEqual([]);
    expect(back.schema.tables.map((t) => t.physicalName)).toEqual([
      'order _x_',
      '50_',
      '*star',
      'a b',
      'a.b',
      'class',
      'CLASS',
      '회원',
      'LINE-ITEM',
    ]);
    const t1 = must(back.schema.tables[0]);
    for (const name of ['_PK', '_pk'])
      expect(must(t1.columns.find((c) => c.physicalName === name)).primaryKey).toBe(false);
    expect(must(back.schema.tables[2]).columns.map((c) => c.comment)).toEqual([
      "say 'hi'",
      '두 줄 설명',
      'a; b',
      'x } y',
    ]);
    expect(back.schema.relationships.map((r) => r.name)).toEqual([
      'n1',
      '가진다',
      '속한다',
      undefined,
      'buys;',
      undefined,
    ]);
    expect(write(back.schema)).toBe(text);
  });
});
