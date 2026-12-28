// AC-MMD-005 엔티티·속성·ID (REQ-MMD-005, design.md §3.1~§3.4)와 문장 읽기의 오류 갈래.
import { describe, expect, it } from 'vitest';
import type { Schema } from '@erd-js/core/model';
import { read, must } from './support.js';

const mmd = (...lines: string[]): string =>
  ['erDiagram', ...lines.map((l) => '    ' + l)].join('\n') + '\n';
const table = (s: Schema, id: string) => must(s.tables.find((t) => t.id === id));
const column = (s: Schema, tableId: string, name: string) =>
  must(table(s, tableId).columns.find((c) => c.physicalName === name));
const kinds = (text: string) => read(text).errors.map((e) => [e.detail?.[0], e.line]);

describe('AC-MMD-005 (가) 엔티티·속성·ID', () => {
  const text = mmd(
    'CUSTOMER["고객"] {',
    '    string name "이름"',
    '    int *id',
    '    varchar(255) email UK',
    '    decimal(10,2) credit',
    '    string? memo',
    '    *int legacy',
    '}',
    'CUSTOMER ||--o{ "LINE ITEM" : has',
    '주문 }o--|| CUSTOMER : places',
  );

  it('두 번 읽으면 깊은 비교로 같다', () => {
    expect(read(text)).toEqual(read(text));
  });

  it('테이블 순서·별칭·이름', () => {
    const s = read(text).schema;
    expect(s.tables.map((t) => t.id)).toEqual(['CUSTOMER', 'LINE ITEM', '주문']);
    expect(table(s, 'CUSTOMER').logicalName).toBe('고객');
    expect(table(s, 'LINE ITEM').physicalName).toBe('LINE ITEM');
    expect(table(s, '주문').physicalName).toBe('주문');
    expect('logicalName' in table(s, '주문')).toBe(false);
  });

  it('속성 → 컬럼(타입 글자, PK·UK·NULL·설명, 타입 앞 *는 PK 아님)', () => {
    const s = read(text).schema;
    expect(column(s, 'CUSTOMER', 'id')).toMatchObject({
      id: 'CUSTOMER.id',
      primaryKey: true,
      nullable: false,
      dataType: 'int',
    });
    expect(column(s, 'CUSTOMER', 'email')).toMatchObject({
      unique: true,
      dataType: 'varchar(255)',
      nullable: true,
    });
    expect(column(s, 'CUSTOMER', 'credit')).toMatchObject({ dataType: 'decimal(10,2)' });
    expect(column(s, 'CUSTOMER', 'memo')).toMatchObject({ dataType: 'string', nullable: true });
    expect(column(s, 'CUSTOMER', 'name')).toMatchObject({
      comment: '이름',
      nullable: true,
      primaryKey: false,
    });
    expect(column(s, 'CUSTOMER', 'legacy')).toMatchObject({ dataType: '*int', primaryKey: false });
    expect('unique' in column(s, 'CUSTOMER', 'name')).toBe(false);
    expect('comment' in column(s, 'CUSTOMER', 'id')).toBe(false);
    expect(table(s, 'CUSTOMER').columns.map((c) => c.id)).toEqual([
      'CUSTOMER.name',
      'CUSTOMER.id',
      'CUSTOMER.email',
      'CUSTOMER.credit',
      'CUSTOMER.memo',
      'CUSTOMER.legacy',
    ]);
    expect(s.relationships.map((r) => r.id)).toEqual(['r1', 'r2']);
    expect(s.relationships.map((r) => r.parentTableId)).toEqual(['CUSTOMER', 'CUSTOMER']);
  });

  it('? 가 있으면 PK여도 NULL 허용(DD9)', () => {
    expect(column(read(mmd('A {', '    int? id PK', '}')).schema, 'A', 'id')).toMatchObject({
      primaryKey: true,
      nullable: true,
    });
  });
});

describe('AC-MMD-005 (나)~(라) 한 줄에 속성 하나', () => {
  it('(나) 한 줄에 속성 둘은 mermaid.syntax 1건', () => {
    expect(kinds(mmd('CUSTOMER {', '    int id PK string name', '}'))).toEqual([
      ['mermaid.syntax', 3],
    ]);
  });
  it('(다) 블록 안 따옴표 밖 ;는 mermaid.syntax 1건', () => {
    expect(kinds(mmd('CUSTOMER {', '    int id PK; string name', '}'))).toEqual([
      ['mermaid.syntax', 3],
    ]);
  });
  it('(라) 이름 끝 ?는 mermaid.syntax 1건', () => {
    expect(kinds(mmd('CUSTOMER {', '    string memo?', '}'))).toEqual([['mermaid.syntax', 3]]);
  });
  it('따옴표 안의 ; } :는 그냥 글자다', () => {
    const { schema, errors } = read(
      mmd('A {', '    string memo "a; b"', '    string note "x } y: z"', '}'),
    );
    expect(errors).toEqual([]);
    expect(table(schema, 'A').columns.map((c) => c.comment)).toEqual(['a; b', 'x } y: z']);
  });
});

describe('AC-MMD-005 (마) 컬럼 ID 겹침', () => {
  it('테이블 a의 b.c와 테이블 a.b의 c는 a.b.c와 a.b.c#2', () => {
    const s = read(mmd('a {', '    string b.c', '}', 'a.b {', '    string c', '}')).schema;
    expect(table(s, 'a').columns[0]?.id).toBe('a.b.c');
    expect(table(s, 'a.b').columns[0]?.id).toBe('a.b.c#2');
  });
});

describe('엔티티 문장의 그 밖의 꼴', () => {
  it('같은 엔티티 문장 두 번: 별칭은 처음 것, 속성은 이어 붙임', () => {
    const s = read(
      mmd('A["첫"] {', '    int id PK', '}', 'A["둘"] {', '    string name', '}'),
    ).schema;
    expect(table(s, 'A').logicalName).toBe('첫');
    expect(table(s, 'A').columns.map((c) => c.physicalName)).toEqual(['id', 'name']);
  });
  it('따옴표 없는 별칭, 빈 별칭은 키 없음', () => {
    const s = read(mmd('A[고객 정보]', 'B[""]', 'C[]')).schema;
    expect(table(s, 'A').logicalName).toBe('고객 정보');
    expect('logicalName' in table(s, 'B')).toBe(false);
    expect('logicalName' in table(s, 'C')).toBe(false);
  });
  it('한 줄 블록, 빈 블록, 줄 끝 } 로 닫기', () => {
    const s = read(mmd('A { int id PK }', 'B {}', 'C {', '    string name }', 'D')).schema;
    expect(s.tables.map((t) => [t.id, t.columns.length])).toEqual([
      ['A', 1],
      ['B', 0],
      ['C', 1],
      ['D', 0],
    ]);
  });
  it('키 꼴: PK,FK와 PK, FK와 소문자', () => {
    const s = read(mmd('A {', '    int a PK,FK', '    int b pk, uk', '}')).schema;
    expect(column(s, 'A', 'a').primaryKey).toBe(true);
    expect(column(s, 'A', 'b')).toMatchObject({ primaryKey: true, unique: true });
  });
  it('문장 끝 ; 하나는 무시한다', () => {
    const { schema, errors } = read(mmd('A;', '"B C";'));
    expect(errors).toEqual([]);
    expect(schema.tables.map((t) => t.id)).toEqual(['A', 'B C']);
  });
  it('빈 설명은 키가 없다', () => {
    expect('comment' in column(read(mmd('A {', '    int id ""', '}')).schema, 'A', 'id')).toBe(
      false,
    );
  });
  it('블록 안 주석과 빈 줄은 건너뛴다', () => {
    const { schema, errors } = read(mmd('A {', '    %% 주석', '', '    int id PK', '}'));
    expect(errors).toEqual([]);
    expect(table(schema, 'A').columns).toHaveLength(1);
  });
  it('본문의 지시문은 건너뛰고 닫지 않은 지시문은 글 끝까지 건너뛴다', () => {
    expect(read(mmd('%%{init: {}}%%', 'A')).schema.tables).toHaveLength(1);
    expect(read(mmd('A', '%%{init: {', 'B')).schema.tables.map((t) => t.id)).toEqual(['A']);
  });
});

describe('문장 오류 갈래 (mermaid.syntax, 그 줄만 버림)', () => {
  const cases: [string, string][] = [
    ['빈 따옴표 이름', '"" ||--o{ B : x'],
    ['닫지 않은 따옴표 이름', '"A ||--o{ B : x'],
    ['엔티티 이름이 아닌 글자', '@A'],
    ['닫지 않은 별칭', 'A["x" '],
    ['닫지 않은 따옴표 없는 별칭', 'A[x'],
    ['관계 기호가 아닌 글', 'A xx B : y'],
    ['오른쪽 엔티티 없음', 'A ||--o{ : y'],
    ['콜론 없음', 'A ||--o{ B'],
    ['라벨 없음', 'A ||--o{ B :'],
    ['닫지 않은 라벨', 'A ||--o{ B : "x'],
    ['라벨 뒤 글', 'A ||--o{ B : "x" y'],
    ['subgraph 밖 end', 'end'],
    ['title 문장', 'title Orders'],
    ['본문의 erDiagram', 'erDiagram'],
  ];
  it.each(cases)('%s', (_, line) => {
    const { schema, errors } = read(mmd(line));
    expect(errors.map((e) => [e.detail?.[0], e.line])).toEqual([['mermaid.syntax', 2]]);
    expect(schema.relationships).toEqual([]);
  });

  const attributeCases: [string, string][] = [
    ['따옴표 타입', '"int" id'],
    ['? 만 있는 타입', '? id'],
    ['이름 없음', 'int'],
    ['따옴표 이름', 'int "id"'],
    ['* 만 있는 이름', 'int *'],
    ['설명 뒤 글', 'int id "c" PK'],
    ['블록 안 {', 'int id {'],
    ['닫는 } 뒤 글', 'int id } x'],
    ['닫지 않은 설명', 'int id "c'],
  ];
  it.each(attributeCases)('속성 줄: %s', (_, line) => {
    const { errors } = read(mmd('A {', '    ' + line, '}'));
    // 닫는 } 뒤 글은 블록을 닫으므로 다음 줄의 }도 오류가 된다. 첫 오류가 그 줄이다
    expect(errors.find((e) => e.detail?.[0] === 'mermaid.syntax')?.line).toBe(3);
  });

  it('오류 줄의 열은 문제 낱말의 첫 글자다', () => {
    expect(read(mmd('CUSTOMER {', '    int id PK string name', '}')).errors[0]).toMatchObject({
      line: 3,
      column: 19,
    });
    expect(read(mmd('CUSTOMER {', '    int id PK; string name', '}')).errors[0]).toMatchObject({
      line: 3,
      column: 18,
    });
    expect(read(mmd('CUSTOMER {', '    string memo?', '}')).errors[0]).toMatchObject({
      line: 3,
      column: 16,
    });
  });
});
