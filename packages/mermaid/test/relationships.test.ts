// AC-MMD-006 관계 기호·방향·라벨 (REQ-MMD-006, design.md §4.1·§4.2·§4.3).
// 기호 꼴 64조합과 낱말 꼴(표의 낱말 전부)을 표로 돌린다. 둘 다 다수인 조합은 AC-MMD-007(junction.test.ts)이 본다.
import { describe, expect, it } from 'vitest';
import type { ChildCardinality, ParentCardinality } from '@erd-js/core/model';
import { read, must } from './support.js';

type Card = 'zeroOrOne' | 'one' | 'zeroOrMany' | 'oneOrMany';
const many = (c: Card): boolean => c === 'zeroOrMany' || c === 'oneOrMany';

const LEFT: Record<string, Card> = {
  '|o': 'zeroOrOne',
  '||': 'one',
  '}o': 'zeroOrMany',
  '}|': 'oneOrMany',
};
const RIGHT: Record<string, Card> = {
  'o|': 'zeroOrOne',
  '||': 'one',
  'o{': 'zeroOrMany',
  '|{': 'oneOrMany',
};
const REL: Record<string, boolean> = { '--': true, '..': false, '.-': false, '-.': false };

const mmd = (...lines: string[]): string =>
  ['erDiagram', ...lines.map((l) => '    ' + l)].join('\n') + '\n';

describe('AC-MMD-006 기호 꼴 64조합', () => {
  const cases: [string, Card, string, boolean, string, Card][] = [];
  for (const [l, cl] of Object.entries(LEFT))
    for (const [r, identifying] of Object.entries(REL))
      for (const [rr, cr] of Object.entries(RIGHT)) cases.push([l, cl, r, identifying, rr, cr]);

  it('조합이 64개다', () => expect(cases).toHaveLength(64));

  it.each(cases)('A %s%s%s B : "label"', (l, cl, r, identifying, rr, cr) => {
    const { schema, errors } = read(mmd(`A ${l}${r}${rr} B : "label"`));
    expect(errors).toEqual([]);
    expect(schema.relationships).toHaveLength(1);
    const rel = must(schema.relationships[0]);
    expect(rel.identifying).toBe(identifying);
    expect(rel.name).toBe('label');
    if (many(cl) && !many(cr)) {
      // 왼쪽만 다수: 뒤집는다
      expect([rel.parentTableId, rel.childTableId]).toEqual(['B', 'A']);
      expect(rel.parentCardinality).toBe(cr);
      expect(rel.childCardinality).toBe(cl);
    } else {
      expect([rel.parentTableId, rel.childTableId]).toEqual(['A', 'B']);
      expect(rel.parentCardinality).toBe(cl);
      expect(rel.childCardinality).toBe(cr);
    }
  });
});

describe('AC-MMD-006 낱말 꼴', () => {
  const cases: [string, string, string, ParentCardinality, ChildCardinality, boolean][] = [
    ['A only one to zero or more B : x', 'A', 'B', 'one', 'zeroOrMany', true],
    ['A one or zero optionally to many(1) B : x', 'A', 'B', 'zeroOrOne', 'oneOrMany', false],
    ['A 1 to 1+ B : x', 'A', 'B', 'one', 'oneOrMany', true],
    ['A zero or one to one or more B : x', 'A', 'B', 'zeroOrOne', 'oneOrMany', true],
    ['A one to one or many B : x', 'A', 'B', 'one', 'oneOrMany', true],
    ['A many to only one B : x', 'B', 'A', 'one', 'zeroOrMany', true],
    ['A many(0) optionally to one B : x', 'B', 'A', 'one', 'zeroOrMany', false],
    ['A 0+ to zero or one B : x', 'B', 'A', 'zeroOrOne', 'zeroOrMany', true],
    ['A one or more to 1 B : x', 'B', 'A', 'one', 'oneOrMany', true],
    ['A zero or many optionally to one or zero B : x', 'B', 'A', 'zeroOrOne', 'zeroOrMany', false],
    ['A ONLY ONE TO ZERO OR MORE B : x', 'A', 'B', 'one', 'zeroOrMany', true],
    ['A || to o{ B : x', 'A', 'B', 'one', 'zeroOrMany', true],
    ['A |o .. |{ B : x', 'A', 'B', 'zeroOrOne', 'oneOrMany', false],
  ];

  it.each(cases)('%s', (line, parent, child, pc, cc, identifying) => {
    const { schema, errors } = read(mmd(line));
    expect(errors).toEqual([]);
    expect(schema.relationships).toHaveLength(1);
    const rel = must(schema.relationships[0]);
    expect([rel.parentTableId, rel.childTableId]).toEqual([parent, child]);
    expect(rel.parentCardinality).toBe(pc);
    expect(rel.childCardinality).toBe(cc);
    expect(rel.identifying).toBe(identifying);
  });

  it('양쪽 다수 낱말(zero or many to 0+)은 연결 테이블 없이 다대다 관계 하나다', () => {
    const { schema } = read(mmd('A zero or many to 0+ B : x'));
    expect(schema.tables.map((t) => t.id)).toEqual(['A', 'B']);
    expect(schema.relationships).toEqual([
      {
        id: 'r1',
        name: 'x',
        parentTableId: 'A',
        parentColumnIds: [],
        childTableId: 'B',
        childColumnIds: [],
        identifying: true,
        parentCardinality: 'zeroOrMany',
        childCardinality: 'zeroOrMany',
      },
    ]);
  });
});

describe('AC-MMD-006 라벨', () => {
  it('빈 라벨은 name 키가 없다', () => {
    const rel = must(read(mmd('A ||--o{ B : ""')).schema.relationships[0]);
    expect('name' in rel).toBe(false);
  });

  it('따옴표 없는 라벨은 한 낱말이고 뒤 낱말은 새 엔티티다(Mermaid와 같다)', () => {
    const { schema } = read(mmd('A ||--o{ B : places order'));
    expect(schema.relationships[0]?.name).toBe('places');
    expect(schema.tables.map((t) => t.id)).toEqual(['A', 'B', 'order']);
    expect(read(mmd('A ||--o{ B : "a: b"')).schema.relationships[0]?.name).toBe('a: b');
  });

  it('문장 끝 ; 하나는 무시하고 따옴표 안의 ;는 라벨의 일부다', () => {
    expect(read(mmd('A ||--o{ B : x;')).schema.relationships[0]?.name).toBe('x');
    expect(read(mmd('A ||--o{ B : "buys;"')).schema.relationships[0]?.name).toBe('buys;');
    expect(read(mmd('A ||--o{ B : "buys;";')).schema.relationships[0]?.name).toBe('buys;');
  });

  it('자기 참조는 같은 방향 표를 따른다', () => {
    const rel = must(read(mmd('A ||--o{ A : parent')).schema.relationships[0]);
    expect([rel.parentTableId, rel.childTableId]).toEqual(['A', 'A']);
  });
});
