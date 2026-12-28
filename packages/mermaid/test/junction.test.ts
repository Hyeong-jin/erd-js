// AC-MMD-007 다대다 연결 테이블 (REQ-MMD-007, design.md §5.1·§5.2).
import { describe, expect, it } from 'vitest';
import { validateSchema } from '@erd-js/core/model';
import type { Column, Schema } from '@erd-js/core/model';
import { read as readResult, must, write } from './support.js';

const mmd = (...lines: string[]): string =>
  ['erDiagram', ...lines.map((l) => '    ' + l)].join('\n') + '\n';
const read = (text: string): Schema => readResult(text).schema;
const invalid = (s: Schema) => validateSchema(s).filter((f) => f.severity === 'invalid');
const table = (s: Schema, id: string) => must(s.tables.find((t) => t.id === id));

describe('AC-MMD-007 다대다 → 연결 테이블', () => {
  it('(가) STUDENT }o--o{ COURSE: 연결 테이블, 합성 PK, 관계 둘, 표시', () => {
    const s = read(
      mmd(
        'STUDENT {',
        '    int id PK',
        '}',
        'COURSE {',
        '    int code PK',
        '}',
        'STUDENT }o--o{ COURSE : enrolls',
      ),
    );
    expect(s.tables.map((t) => t.id)).toEqual(['STUDENT', 'COURSE', 'STUDENT_COURSE']);
    const j = table(s, 'STUDENT_COURSE');
    expect(j.physicalName).toBe('STUDENT_COURSE');
    expect(j.columns.map((c) => [c.physicalName, c.primaryKey, c.nullable])).toEqual([
      ['STUDENT_id', true, false],
      ['COURSE_code', true, false],
    ]);
    expect(s.relationships.map((r) => [r.id, r.parentTableId, r.childTableId])).toEqual([
      ['r1', 'STUDENT', 'STUDENT_COURSE'],
      ['r2', 'COURSE', 'STUDENT_COURSE'],
    ]);
    for (const r of s.relationships) {
      expect(r.identifying).toBe(true);
      expect(r.parentCardinality).toBe('one');
      expect('name' in r).toBe(false);
    }
    expect(s.relationships.map((r) => r.childCardinality)).toEqual(['zeroOrMany', 'zeroOrMany']);
    expect(j.extra?.['erd-js:mermaid']).toEqual({
      junction: { left: 'STUDENT', right: 'COURSE', identifying: true, label: 'enrolls' },
    });
    // 연결 테이블의 컬럼에는 지은 표시를 달지 않는다(design.md §6.3)
    expect(j.columns.every((c) => c.extra === undefined)).toBe(true);
    expect(invalid(s)).toEqual([]);
  });

  it('childCardinality는 반대쪽 끝에서 온다(}|..o{)', () => {
    const s = read(mmd('L {', '    int id PK', '}', 'R {', '    int id PK', '}', 'L }|..o{ R : x'));
    // L → J는 R 끝(o{), R → J는 L 끝(}|)
    expect(s.relationships.map((r) => r.childCardinality)).toEqual(['zeroOrMany', 'oneOrMany']);
  });

  it('(나) 이름이 겹치면 _2', () => {
    const s = read(
      mmd(
        'STUDENT {',
        '    int id PK',
        '}',
        'COURSE {',
        '    int code PK',
        '}',
        'STUDENT_COURSE',
        'STUDENT }o--o{ COURSE : enrolls',
      ),
    );
    expect(s.tables.map((t) => t.id)).toEqual([
      'STUDENT',
      'COURSE',
      'STUDENT_COURSE',
      'STUDENT_COURSE_2',
    ]);
    expect(table(s, 'STUDENT_COURSE_2').columns).toHaveLength(2);
    expect(table(s, 'STUDENT_COURSE').columns).toHaveLength(0);
    expect(invalid(s)).toEqual([]);
  });

  it('뒤에 나오는 엔티티 이름과도 겹치지 않게 고른다', () => {
    const s = read(mmd('A }o--o{ B : x', 'A_B'));
    expect(s.tables.map((t) => t.id)).toEqual(['A', 'B', 'A_B', 'A_B_2']);
  });

  it('(다) PK 없는 두 엔티티의 }|..|{: 지은 id, 비식별 표시, oneOrMany', () => {
    const s = read(mmd('A }|..|{ B : x'));
    expect(
      table(s, 'A').columns.map((c) => [c.physicalName, c.dataType, c.primaryKey, c.nullable]),
    ).toEqual([['id', 'int', true, false]]);
    expect(table(s, 'A').columns[0]?.extra).toEqual({ 'erd-js:mermaid': { synthetic: true } });
    expect(table(s, 'B').columns.map((c) => c.physicalName)).toEqual(['id']);
    const j = table(s, 'A_B');
    expect(j.extra?.['erd-js:mermaid']).toEqual({
      junction: { left: 'A', right: 'B', identifying: false, label: 'x' },
    });
    expect(s.relationships.map((r) => [r.childCardinality, r.identifying])).toEqual([
      ['oneOrMany', true],
      ['oneOrMany', true],
    ]);
    expect(invalid(s)).toEqual([]);
  });

  it('(라) 자기 다대다: 서로 다른 이름 둘', () => {
    const s = read(mmd('PERSON {', '    int id PK', '}', 'PERSON }o--o{ PERSON : knows'));
    const j = table(s, 'PERSON_PERSON');
    expect(j.columns.map((c) => c.physicalName)).toEqual(['PERSON_id', 'PERSON_id_2']);
    expect(new Set(j.columns.map((c) => c.id)).size).toBe(2);
    expect(s.relationships.map((r) => r.childColumnIds)).toEqual([
      [j.columns[0]?.id],
      [j.columns[1]?.id],
    ]);
    expect(invalid(s)).toEqual([]);
  });

  it('빈 라벨은 표시의 label이 빈 문자열이다', () => {
    const s = read(mmd('A }o--o{ B : ""'));
    expect(table(s, 'A_B').extra?.['erd-js:mermaid']).toMatchObject({ junction: { label: '' } });
  });

  it('연결 테이블은 모든 엔티티 뒤에 다대다 줄 순서로 붙고 관계는 줄 자리에 들어간다', () => {
    const s = read(mmd('A }o--o{ B : x', 'C ||--o{ D : y', 'C }o--o{ D : z', 'E'));
    expect(s.tables.map((t) => t.id)).toEqual(['A', 'B', 'C', 'D', 'E', 'A_B', 'C_D']);
    expect(s.relationships.map((r) => `${r.parentTableId}>${r.childTableId}`)).toEqual([
      'A>A_B',
      'B>A_B',
      'C>D',
      'C>C_D',
      'D>C_D',
    ]);
    expect(s.relationships.map((r) => r.id)).toEqual(['r1', 'r2', 'r3', 'r4', 'r5']);
  });
});

describe('AC-STY-005 컬럼 꾸밈은 Mermaid에서 버린다 (SPEC-STYLE-001 REQ-STY-005, DS18)', () => {
  /** 꾸밈만 뺀 깊은 사본 */
  const unstyled = (s: Schema): Schema => {
    const copy = structuredClone(s);
    for (const t of copy.tables) for (const c of t.columns) delete c.style;
    return copy;
  };

  it('(2) 꾸밈 든 스키마의 Mermaid 글은 꾸밈 없는 스키마의 글과 바이트 같다', () => {
    const s = read(
      mmd('member {', '    int member_id PK', '    varchar email', '}', 'member ||--o{ orders : x'),
    );
    const styled = structuredClone(s);
    const columns = table(styled, 'member').columns;
    (columns[0] as Column).style = { bold: true, color: 'blue', fill: 'yellow' };
    (columns[1] as Column).style = { fill: 'red', strike: true };
    expect(write(styled)).toBe(write(unstyled(styled)));
    expect(write(styled)).toBe(write(s));
  });

  it('(3) 연결 테이블 컬럼에 꾸밈이 있어도 접혀 다대다 한 줄이 되고, 꾸밈만 뺀 스키마의 글과 바이트 같다', () => {
    const s = read(
      mmd(
        'STUDENT {',
        '    int id PK',
        '}',
        'COURSE {',
        '    int code PK',
        '}',
        'STUDENT }o--o{ COURSE : enrolls',
      ),
    );
    const styled = structuredClone(s);
    (table(styled, 'STUDENT_COURSE').columns[0] as Column).style = { bold: true };
    const text = write(styled);
    expect(text).toBe(write(unstyled(styled)));
    expect(text).toContain('    STUDENT }o--o{ COURSE : "enrolls"\n');
    expect(text).not.toMatch(/^ {4}STUDENT_COURSE \{$/m);
  });
});
