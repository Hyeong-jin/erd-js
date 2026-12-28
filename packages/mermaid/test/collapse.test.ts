// AC-MMD-013 연결 테이블 접기 (REQ-MMD-013, design.md §5.4).
import { describe, expect, it } from 'vitest';
import { parseErd, serializeErd } from '@erd-js/core/model';
import type { Relationship, Schema, Table } from '@erd-js/core/model';
import { read, write, mmd, must } from './support.js';

const R = (text: string): Schema => read(text).schema;
const STUDENTS = mmd(
  'STUDENT {',
  '    int id PK',
  '}',
  'COURSE {',
  '    int code PK',
  '}',
  'STUDENT }o--o{ COURSE : enrolls',
);
const PK_LESS = mmd('A }|..|{ B : x');
const SELF = mmd('PERSON {', '    int id PK', '}', 'PERSON }o--o{ PERSON : knows');
const J = 'STUDENT_COURSE';

const copy = (s: Schema): Schema => structuredClone(s);
const junction = (s: Schema): Table => must(s.tables.find((t) => t.id === J));
const rel = (s: Schema, i: number): Relationship => must(s.relationships[i]);

/** 접혔는가: 다대다 줄과 junction 줄이 있고 연결 테이블 엔티티 문장이 없다 */
function collapsed(text: string, line: string, name: string): void {
  expect(text).toContain(`    ${line}\n`);
  expect(text).toMatch(new RegExp(`%% erd-js:junction \\d+ "${name}"\\n`));
  expect(text).not.toMatch(new RegExp(`^    ${name}( |$)`, 'm'));
}

/** 풀렸는가: 연결 테이블이 엔티티 문장과 PK, FK 속성으로 쓰이고 다대다 줄·junction 줄이 없다 */
function expanded(text: string): void {
  expect(text).toMatch(new RegExp(`^    ${J} \\{$`, 'm'));
  expect(text).toMatch(/PK, FK/);
  expect(text).not.toMatch(/\}[o|]--|\}[o|]\.\./);
  expect(text).not.toContain('erd-js:junction');
}

describe('AC-MMD-013 접히는 연결 테이블', () => {
  it('(가) STUDENT }o--o{ COURSE 한 줄, 다시 읽으면 깊은 비교로 같다', () => {
    const s = R(STUDENTS);
    const text = write(s);
    collapsed(text, 'STUDENT }o--o{ COURSE : "enrolls"', J);
    expect(text).toContain('    %% erd-js:junction 1 "STUDENT_COURSE"\n');
    expect(R(text)).toEqual(s);
  });

  it('(다) PK 없는 }|..|{, 다시 읽으면 같다', () => {
    const s = R(PK_LESS);
    const text = write(s);
    collapsed(text, 'A }|..|{ B : "x"', 'A_B');
    expect(R(text)).toEqual(s);
  });

  it('(라) 자기 다대다 PERSON }o--o{ PERSON, 다시 읽으면 같다', () => {
    const s = R(SELF);
    const text = write(s);
    collapsed(text, 'PERSON }o--o{ PERSON : "knows"', 'PERSON_PERSON');
    expect(R(text)).toEqual(s);
  });

  it('.erd를 한 번 거친 (가)·(라)도 접혀 같은 글이 되고, 다시 읽은 소유 목록은 정규형(키 없음)', () => {
    for (const source of [STUDENTS, SELF]) {
      const s = R(source);
      const viaErd = parseErd(serializeErd(s));
      expect(viaErd.errors).toEqual([]);
      const text = write(viaErd.schema);
      expect(text).toBe(write(s));
      const back = R(text);
      for (const r of back.relationships) expect('ownedChildColumnIds' in r).toBe(false);
    }
  });
});

describe('AC-MMD-013 접지 않는 경우(일반 엔티티와 관계로 쓴다)', () => {
  const base = R(STUDENTS);
  const variants: [string, (s: Schema) => void, (back: Schema) => void][] = [
    [
      '① 연결 테이블에 컬럼 하나 더함',
      (s) => {
        junction(s).columns.push({
          id: `${J}.note`,
          physicalName: 'note',
          dataType: 'string',
          nullable: true,
          primaryKey: false,
        });
      },
      (b) => expect(junction(b).columns.map((c) => c.physicalName)).toContain('note'),
    ],
    [
      '② STUDENT_id 이름을 sid로',
      (s) => {
        must(junction(s).columns[0]).physicalName = 'sid';
      },
      (b) => expect(must(junction(b).columns[0]).physicalName).toBe('sid'),
    ],
    [
      '③ 그 컬럼의 타입을 bigint로',
      (s) => {
        must(junction(s).columns[0]).dataType = 'bigint';
      },
      (b) => expect(must(junction(b).columns[0]).dataType).toBe('bigint'),
    ],
    [
      '④ 관계 하나의 identifying을 false로',
      (s) => {
        rel(s, 0).identifying = false;
      },
      (b) => expect(rel(b, 0).identifying).toBe(false),
    ],
    [
      '⑤ parentCardinality를 zeroOrOne으로',
      (s) => {
        rel(s, 0).parentCardinality = 'zeroOrOne';
      },
      (b) => expect(rel(b, 0).parentCardinality).toBe('zeroOrOne'),
    ],
    [
      '⑥ childCardinality를 one으로',
      (s) => {
        rel(s, 0).childCardinality = 'one';
      },
      (b) => expect(rel(b, 0).childCardinality).toBe('one'),
    ],
    [
      "⑦ 관계 하나에 name: 'x'",
      (s) => {
        rel(s, 0).name = 'x';
      },
      (b) => expect(rel(b, 0).name).toBe('x'),
    ],
    [
      "⑧ 연결 테이블에 comment: '메모'(Table.comment는 손실 L)",
      (s) => {
        junction(s).comment = '메모';
      },
      (b) => expect(junction(b).comment).toBeUndefined(),
    ],
    [
      '⑨ 연결 테이블을 부모로 하는 관계 하나 더함',
      (s) => {
        s.tables.push({
          id: 'GRADE',
          physicalName: 'GRADE',
          columns: [
            {
              id: 'GRADE.sid',
              physicalName: 'sid',
              dataType: 'int',
              nullable: false,
              primaryKey: false,
            },
            {
              id: 'GRADE.cid',
              physicalName: 'cid',
              dataType: 'int',
              nullable: false,
              primaryKey: false,
            },
          ],
        });
        s.relationships.push({
          id: 'r3',
          parentTableId: J,
          parentColumnIds: junction(s).columns.map((c) => c.id),
          childTableId: 'GRADE',
          childColumnIds: ['GRADE.sid', 'GRADE.cid'],
          ownedChildColumnIds: [],
          identifying: false,
          parentCardinality: 'one',
          childCardinality: 'zeroOrMany',
        });
      },
      (b) => expect(b.relationships.map((r) => r.parentTableId)).toContain(J),
    ],
    [
      '관계 하나를 지움',
      (s) => {
        s.relationships.pop();
      },
      (b) => expect(b.relationships).toHaveLength(1),
    ],
    [
      '표시 없는 같은 모양의 테이블',
      (s) => {
        delete junction(s).extra;
      },
      (b) => expect(junction(b).extra).toBeUndefined(),
    ],
  ];
  it.each(variants)('%s', (_, change, check) => {
    const s = copy(base);
    change(s);
    const text = write(s);
    expanded(text);
    const back = R(text);
    check(back);
    // 두 번째 쓰기도 같다(손으로 바꾼 값이 남은 글이 고정점)
    expect(write(back)).toBe(text);
  });
});
