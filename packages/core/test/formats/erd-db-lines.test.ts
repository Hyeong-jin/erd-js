// SPEC-DB-001 M2: erd의 `@target`·`@dbtype` (REQ-DB-006·007·009, design.md §4).
// AC-DB-006(문법·표준 순서·오류), AC-DB-007의 erd 부분(세 형식 왕복), AC-DB-003·AC-DB-009의 형식 부분.
// 표시 글자(물리 보기) 부분은 M3, `postgresql.sql` 내보내기 부분은 M4 몫이다(plan.md §F).
import { describe, expect, it } from 'vitest';
import {
  parseErd,
  parseJsonSchema,
  serializeErd,
  serializeJsonSchema,
} from '../../src/model/index.js';
import type { Schema } from '../../src/model/index.js';
import { parseYamlSchema, serializeYamlSchema } from '../../src/yaml/index.js';
import { column, schema, table } from '../commands/fixtures.js';
import { deepDiff } from '../support/deep-diff.js';
import { randomSchema } from '../support/random-schema.js';

const SEEDS = 1000;
const DATABASES = ['oracle', 'mssql', 'postgresql', 'mysql', 'sqlite'] as const;

/** 줄 배열을 erd 텍스트로(마지막 줄 뒤 줄바꿈 하나) */
function text(lines: readonly string[]): string {
  return `${lines.join('\n')}\n`;
}

/** 오류가 없어야 하는 블록을 읽는다 */
function read(source: string): Schema {
  const result = parseErd(source);
  expect(result.errors).toEqual([]);
  return result.schema;
}

const TABLE_LINES = [
  'table member "회원" {',
  '  member_id "회원번호" BIGINT [pk, auto]',
  '  email "이메일" VARCHAR(255) [nn, unique]',
  '  nick "별명" VARCHAR(40)',
  '}',
  'table orders "주문" {',
  '  order_id BIGINT [pk]',
  '  member_id BIGINT [nn]',
  '  memo TEXT',
  '}',
  'rel member(member_id) ||..o{ orders(member_id)',
];

// 표준 블록 B: 테이블마다 재정의 컬럼 둘, member.email에는 DB 키 셋
const CANONICAL_B = text([
  'erd 1',
  '@target oracle',
  ...TABLE_LINES,
  '---',
  '@pos member 40 40',
  '@pos orders 400 40',
  '@id orders tbl_orders',
  '@dbtype member.email mssql `nvarchar(255)`',
  '@dbtype member.email oracle `VARCHAR2(255 CHAR)`',
  '@dbtype member.email postgresql `varchar(255)`',
  '@dbtype member.nick oracle `NVARCHAR2(40)`',
  '@dbtype orders.order_id oracle `NUMBER(19)`',
  '@dbtype orders.memo mysql MEDIUMTEXT',
  '@view names=physical notation=ie',
  '@meta {"author":"kim"}',
]);

// 같은 모델, 메타 줄 순서만 섞음(acceptance.md AC-DB-006): `@target`은 `---` 뒤, `@dbtype` 묶음은 `@view` 뒤,
// orders 줄이 member 줄보다 먼저, 같은 테이블은 컬럼 역순, 같은 컬럼은 DB 키 역순
const SHUFFLED_B = text([
  'erd 1',
  ...TABLE_LINES,
  '---',
  '@pos member 40 40',
  '@pos orders 400 40',
  '@id orders tbl_orders',
  '@view names=physical notation=ie',
  '@dbtype orders.memo mysql MEDIUMTEXT',
  '@dbtype orders.order_id oracle `NUMBER(19)`',
  '@dbtype member.nick oracle `NVARCHAR2(40)`',
  '@dbtype member.email postgresql `varchar(255)`',
  '@dbtype member.email oracle `VARCHAR2(255 CHAR)`',
  '@dbtype member.email mssql `nvarchar(255)`',
  '@meta {"author":"kim"}',
  '@target oracle',
]);

// design.md §4.4 예시 블록(코드 울타리 안쪽)
const DESIGN_EXAMPLE = text([
  'erd 1',
  '@target oracle',
  'table member "회원" {',
  '  member_id "회원번호" BIGINT [pk, auto]',
  '  email "이메일" VARCHAR(255) [nn, unique]',
  '  memo "메모" `VARCHAR(40)`',
  '  grade "등급" CLOB_X',
  '}',
  '---',
  '@pos member 40 40',
  '@dbtype member.email mssql `nvarchar(255)`',
  '@dbtype member.email oracle `VARCHAR2(255 CHAR)`',
  '@view names=physical notation=ie',
]);

describe('AC-DB-006 erd 문법 — 표준 블록과 예시', () => {
  it('표준 블록 B를 읽고 다시 쓰면 바이트 단위로 같다', () => {
    expect(serializeErd(read(CANONICAL_B))).toBe(CANONICAL_B);
  });

  it('design.md §4.4 예시 블록을 읽고 다시 쓰면 바이트 단위로 같다', () => {
    expect(serializeErd(read(DESIGN_EXAMPLE))).toBe(DESIGN_EXAMPLE);
  });

  it('읽은 모델: target은 스키마 필드, 재정의는 컬럼의 physicalTypes(DB 키 → 글자)', () => {
    const s = read(CANONICAL_B);
    expect(s.target).toBe('oracle');
    const member = s.tables.find((t) => t.id === 'member');
    const orders = s.tables.find((t) => t.id === 'tbl_orders');
    expect(member?.columns.map((c) => c.physicalTypes)).toEqual([
      undefined,
      { mssql: 'nvarchar(255)', oracle: 'VARCHAR2(255 CHAR)', postgresql: 'varchar(255)' },
      { oracle: 'NVARCHAR2(40)' },
    ]);
    expect(orders?.columns.map((c) => c.physicalTypes)).toEqual([
      { oracle: 'NUMBER(19)' },
      undefined,
      { mysql: 'MEDIUMTEXT' },
    ]);
    // 해석 결과를 모델에 쓰지 않는다(REQ-DB-002): 저장 타입은 읽은 글자 그대로
    expect(member?.columns.map((c) => c.dataType)).toEqual(['BIGINT', 'VARCHAR', 'VARCHAR']);
    // 재정의가 없는 컬럼에는 키 자체가 없다
    expect(Object.hasOwn(member?.columns[0] ?? {}, 'physicalTypes')).toBe(false);
  });
});

describe('AC-DB-006 erd 문법 — 섞은 순서를 표준 순서로', () => {
  it('메타 줄 순서만 섞은 블록은 B와 같은 텍스트로 다시 쓰인다', () => {
    expect(serializeErd(read(SHUFFLED_B))).toBe(CANONICAL_B);
  });

  it('@target은 머리줄 바로 다음, @dbtype은 @id 뒤·@view 앞, 테이블은 모델 순서·컬럼은 테이블 안 순서·DB 키는 사전 순', () => {
    const lines = serializeErd(read(SHUFFLED_B)).split('\n');
    expect(lines[1]).toBe('@target oracle');
    const dbtype = lines.flatMap((l, i) => (l.startsWith('@dbtype ') ? [i] : []));
    const lastId = lines.reduce((last, l, i) => (l.startsWith('@id ') ? i : last), -1);
    const view = lines.findIndex((l) => l.startsWith('@view '));
    expect(Math.min(...dbtype)).toBeGreaterThan(lastId);
    expect(Math.max(...dbtype)).toBeLessThan(view);
    expect(dbtype.map((i) => (lines[i] as string).split(' ').slice(1, 3).join(' '))).toEqual([
      'member.email mssql',
      'member.email oracle',
      'member.email postgresql',
      'member.nick oracle',
      'orders.order_id oracle',
      'orders.memo mysql',
    ]);
  });

  it('모르는 DB 키도 같은 사전 순에 섞는다(design.md §4.3)', () => {
    const s = schema([
      table('t', [
        column('t', 'c', 'X', {
          physicalTypes: { sqlite: 'TEXT', duckdb: 'VARCHAR', oracle: 'CLOB', mariadb: 'TEXT' },
        }),
      ]),
    ]);
    const lines = serializeErd(s)
      .split('\n')
      .filter((l) => l.startsWith('@dbtype '));
    expect(lines).toEqual([
      '@dbtype t.c duckdb VARCHAR',
      '@dbtype t.c mariadb TEXT',
      '@dbtype t.c oracle CLOB',
      '@dbtype t.c sqlite TEXT',
    ]);
  });

  it('대상·재정의가 없는 스키마의 출력에는 @target·@dbtype 줄이 0개다', () => {
    for (let seed = 0; seed < 200; seed++) {
      const out = serializeErd(randomSchema(seed, { duplicateTableNames: true }));
      expect(out, `seed ${seed}`).not.toMatch(/^@(?:target|dbtype) /m);
    }
  });
});

describe('AC-DB-006 erd 문법 — 오류 줄', () => {
  const ERROR_BLOCK = text([
    'erd 1', // 1
    '@target oracle', // 2
    'table member {', // 3
    '  email VARCHAR(255)', // 4
    '  nick VARCHAR(40)', // 5
    '}', // 6
    '---', // 7
    '@target mysql', // 8: 두 번째 @target
    '@dbtype member.nope oracle CLOB', // 9: 없는 컬럼
    '@dbtype member.email oracle `VARCHAR2(255 CHAR)`', // 10
    '@dbtype member.email oracle CLOB', // 11: 같은 (컬럼, DB)의 두 번째 줄
    '@dbtype member.nick mssql', // 12: 값 없음
    '@dbtype member.nick mysql ``', // 13: 빈 값
    '@dbtype ghost.email oracle CLOB', // 14: 없는 테이블
    '@dbtype member.nick postgresql `varchar(40)`', // 15
  ]);

  it('오류 줄마다 줄 번호가 든 오류가 하나씩 나오고, 나머지 내용은 읽힌다', () => {
    const { schema: s, errors } = parseErd(ERROR_BLOCK);
    expect(errors.map((e) => e.line)).toEqual([8, 9, 11, 12, 13, 14]);
    expect(errors.find((e) => e.line === 8)?.message).toMatch(/duplicate @target/);
    expect(errors.find((e) => e.line === 9)?.message).toMatch(/unknown column "nope"/);
    expect(errors.find((e) => e.line === 11)?.message).toMatch(/duplicate @dbtype/);
    expect(errors.find((e) => e.line === 13)?.message).toMatch(/empty/);
    expect(errors.find((e) => e.line === 14)?.message).toMatch(/unknown table "ghost"/);
    // 첫 @target 값을 쓰고, 오류 줄이 아닌 재정의는 읽힌다
    expect(s.target).toBe('oracle');
    const [email, nick] = s.tables[0]?.columns ?? [];
    expect(email?.physicalTypes).toEqual({ oracle: 'VARCHAR2(255 CHAR)' });
    expect(nick?.physicalTypes).toEqual({ postgresql: 'varchar(40)' });
  });

  it('@target 뒤에 값이 없거나 남는 토큰이 있으면 그 줄의 오류다', () => {
    const { schema: s, errors } = parseErd(
      text(['erd 1', '@target', '@target oracle mysql', 'table t {', '  c X', '}']),
    );
    expect(errors.map((e) => e.line)).toEqual([2, 3]);
    expect(Object.hasOwn(s, 'target')).toBe(false);
  });

  it('@dbtype 컬럼 참조에 `.`이 없거나 남는 토큰이 있으면 그 줄의 오류다', () => {
    const { schema: s, errors } = parseErd(
      text([
        'erd 1',
        'table t {',
        '  c X',
        '}',
        '---',
        '@dbtype t oracle CLOB',
        '@dbtype t.c oracle CLOB extra',
      ]),
    );
    expect(errors.map((e) => e.line)).toEqual([6, 7]);
    expect(Object.hasOwn(s.tables[0]?.columns[0] ?? {}, 'physicalTypes')).toBe(false);
  });
});

describe('@dbtype 컬럼 참조는 @ext 컬럼 대상과 같은 규칙 (design.md §4.2)', () => {
  it('테이블 물리명이 겹치면 두 번째 테이블은 `이름#2` 참조로 가리킨다', () => {
    const s = schema([
      table('a', [column('a', 'c', 'INT', { physicalTypes: { oracle: 'NUMBER(10)' } })], {
        physicalName: 'dup',
      }),
      table('b', [column('b', 'c', 'INT', { physicalTypes: { oracle: 'NUMBER(5)' } })], {
        physicalName: 'dup',
      }),
    ]);
    const out = serializeErd(s);
    expect(out).toContain(
      '@dbtype dup.c oracle `NUMBER(10)`\n@dbtype `dup#2`.c oracle `NUMBER(5)`\n',
    );
    expect(deepDiff(read(out), s)).toEqual([]);
  });

  it('예약어·식별자가 아닌 이름은 백틱으로 감싸고, 까다로운 글자도 그대로 돌아온다', () => {
    const s = {
      ...schema([
        table(
          'pos',
          [
            column('pos', 'my col', 'X', {
              physicalTypes: { oracle: 'say "hi"', mssql: 'back`tick', mysql: '한글 타입' },
            }),
          ],
          {},
        ),
      ]),
      target: 'Not Lowercase',
    };
    const out = serializeErd(s);
    expect(out).toContain('@target `Not Lowercase`\n');
    expect(out).toContain('@dbtype `pos`.`my col` mssql `back\\`tick`\n');
    expect(deepDiff(read(out), s)).toEqual([]);
  });

  it('모르는 필드와 섞이지 않는다: 컬럼 @ext와 @dbtype이 함께 있어도 각자 자리로 돌아온다', () => {
    const s = schema([
      table('t', [
        column('t', 'c', 'X', { physicalTypes: { oracle: 'CLOB' }, extra: { future: 1 } }),
      ]),
    ]);
    const out = serializeErd(s);
    expect(out).toContain('@dbtype t.c oracle CLOB\n');
    expect(out).toContain('@ext t.c {"future":1}\n');
    expect(deepDiff(read(out), s)).toEqual([]);
  });

  it('@ext로 알려진 필드 이름(physicalTypes, target)을 넣으면 충돌 오류다', () => {
    const { errors } = parseErd(
      text([
        'erd 1',
        'table t {',
        '  c X',
        '}',
        '---',
        '@ext schema {"target":"oracle"}',
        '@ext t.c {"physicalTypes":{"oracle":"CLOB"}}',
      ]),
    );
    expect(errors.map((e) => [e.line, e.message])).toEqual([
      [6, 'unknown field "target" collides with a known field'],
      [7, 'unknown field "physicalTypes" collides with a known field'],
    ]);
  });
});

describe('자식 컬럼을 생략한 관계 줄과 공용 타입 같음 (M1 이어짐, AC-DB-008 확인 항목)', () => {
  // 특성 시험: M1(REQ-DB-012)부터 손으로 쓴 `rel`이 자식 컬럼을 생략하면 해석상 같은 타입의 같은 이름 컬럼에 연결한다.
  // 직렬화기는 자식 컬럼을 늘 쓰므로 표준 모양 텍스트(AC-DB-008 비교 묶음)에는 영향이 없다.
  // 새 FK 이름은 <부모 테이블>_<부모 컬럼>(REQ-CORE-013 개정)이라 자식의 같은 이름 컬럼은 p_id다
  it('INT 부모와 INTEGER 자식 컬럼은 연결되어 p_id_2를 만들지 않는다', () => {
    const s = read(
      text([
        'erd 1',
        'table p {',
        '  id INT [pk]',
        '}',
        'table c {',
        '  p_id INTEGER',
        '}',
        'rel p ||..o{ c',
      ]),
    );
    const c = s.tables[1];
    expect(c?.columns.map((x) => x.physicalName)).toEqual(['p_id']);
    expect(c?.columns[0]?.dataType).toBe('INTEGER');
    expect(serializeErd(s)).toContain('\nrel p(id) ||..o{ c(p_id) [linked: p_id]\n');
  });

  it('재정의가 다르면 이름이 같아도 연결하지 않고 새 컬럼을 만든다', () => {
    const s = read(
      text([
        'erd 1',
        'table p {',
        '  id INT [pk]',
        '}',
        'table c {',
        '  p_id INT',
        '}',
        'rel p ||..o{ c',
        '---',
        '@dbtype c.p_id oracle `NUMBER(5)`',
      ]),
    );
    expect(s.tables[1]?.columns.map((x) => x.physicalName)).toEqual(['p_id', 'p_id_2']);
  });

  it('부모 재정의는 관계 만들기 규칙이 새로 만든 FK 컬럼에 복사본으로 들어가고, 그 컬럼은 @dbtype으로 가리킬 수 없다', () => {
    const { schema: s, errors } = parseErd(
      text([
        'erd 1',
        'table p {',
        '  id INT [pk]',
        '}',
        'table c {',
        '}',
        'rel p ||..o{ c',
        '---',
        '@dbtype p.id oracle `NUMBER(12)`',
        '@dbtype c.id mssql bigint',
      ]),
    );
    expect(errors.map((e) => [e.line, e.message])).toEqual([[10, 'unknown column "id"']]);
    const parent = s.tables[0]?.columns[0];
    const fk = s.tables[1]?.columns[0];
    expect(fk?.physicalTypes).toEqual({ oracle: 'NUMBER(12)' });
    expect(fk?.physicalTypes).not.toBe(parent?.physicalTypes);
  });
});

describe('AC-DB-003 대상 DB와 지정 안 함 (형식 부분)', () => {
  const base = (): Schema => schema([table('t', [column('t', 'c', 'VARCHAR', { length: 40 })])]);

  it('다섯 DB 각각을 대상으로 둔 스키마는 JSON·erd로 쓰고 읽으면 그 값을 그대로 돌려받는다', () => {
    for (const db of DATABASES) {
      const s = { ...base(), target: db };
      expect(parseJsonSchema(serializeJsonSchema(s)).target).toBe(db);
      expect(read(serializeErd(s)).target).toBe(db);
      expect(serializeErd(s).split('\n')[1]).toBe(`@target ${db}`);
    }
  });

  it('대상이 없는 스키마는 읽은 뒤에도 대상 키가 없다', () => {
    const s = base();
    expect(Object.hasOwn(parseJsonSchema(serializeJsonSchema(s)), 'target')).toBe(false);
    expect(Object.hasOwn(read(serializeErd(s)), 'target')).toBe(false);
  });
});

describe('AC-DB-009 모르는 대상·DB 키 (erd 부분)', () => {
  const BLOCK = text([
    'erd 1',
    '@target mariadb',
    'table member {',
    '  email VARCHAR',
    '}',
    '---',
    '@dbtype member.email duckdb VARCHAR',
  ]);

  it('오류 0건으로 읽고, 다시 쓴 텍스트에 mariadb·duckdb가 원래 자리에 그대로 있다', () => {
    const s = read(BLOCK);
    expect(s.target).toBe('mariadb');
    expect(s.tables[0]?.columns[0]?.physicalTypes).toEqual({ duckdb: 'VARCHAR' });
    expect(serializeErd(s)).toBe(BLOCK);
  });

  it('JSON 문서의 같은 값도 erd로 옮겼다가 돌아오면 그대로다', () => {
    const json = serializeJsonSchema(read(BLOCK));
    expect(serializeJsonSchema(read(serializeErd(parseJsonSchema(json))))).toBe(json);
  });
});

describe('AC-DB-007 세 형식 왕복 (erd 부분, 무작위 스키마 target·overrides 선택)', () => {
  it(`시드 ${SEEDS}개: erd로 쓰고 읽으면 오류 0·깊은 비교로 같고, JSON → YAML → erd → JSON 한 바퀴 뒤 JSON 텍스트가 바이트 단위로 같다`, () => {
    let withTarget = 0;
    let withOverrides = 0;
    let duplicateRefs = 0;
    for (let seed = 0; seed < SEEDS; seed++) {
      const s = randomSchema(seed, { target: true, overrides: true, duplicateTableNames: true });
      if (s.target !== undefined) withTarget++;
      if (s.tables.some((t) => t.columns.some((c) => c.physicalTypes !== undefined))) {
        withOverrides++;
      }
      const erd = serializeErd(s);
      if (/^@dbtype `[^`]*#\d+`\./m.test(erd)) duplicateRefs++;
      const result = parseErd(erd);
      expect(result.errors, `erd errors seed ${seed}`).toEqual([]);
      expect(deepDiff(result.schema, s), `erd seed ${seed}`).toEqual([]);
      expect(serializeErd(result.schema), `erd bytes seed ${seed}`).toBe(erd);

      const json = serializeJsonSchema(s);
      const yamlText = serializeYamlSchema(parseJsonSchema(json));
      const lap = serializeErd(parseYamlSchema(yamlText));
      const back = parseErd(lap);
      expect(back.errors, `lap errors seed ${seed}`).toEqual([]);
      expect(serializeJsonSchema(back.schema), `lap seed ${seed}`).toBe(json);
    }
    // 생성기가 실제로 두 필드와 `이름#N` 참조를 만들었는지(빈 시험 방지)
    expect(withTarget).toBe(SEEDS);
    expect(withOverrides).toBeGreaterThan(SEEDS / 2);
    expect(duplicateRefs).toBeGreaterThan(0);
  });

  it('빈 재정의 묶음 JSON 문서: 읽은 뒤 키가 없고, 다시 쓴 JSON에 physicalTypes가, erd에 @dbtype 줄이 없다', () => {
    const doc = JSON.stringify({
      version: 1,
      tables: [
        {
          id: 't',
          physicalName: 't',
          columns: [
            {
              id: 't.c',
              physicalName: 'c',
              dataType: 'VARCHAR',
              physicalTypes: {},
              nullable: true,
              primaryKey: false,
            },
          ],
        },
      ],
      relationships: [],
      groups: [],
      subjectAreas: [],
    });
    const s = parseJsonSchema(doc);
    expect(Object.hasOwn(s.tables[0]?.columns[0] ?? {}, 'physicalTypes')).toBe(false);
    expect(serializeJsonSchema(s)).not.toContain('physicalTypes');
    expect(serializeErd(s)).not.toContain('@dbtype');
    // 직렬화기에 빈 묶음이 그대로 들어와도 줄을 쓰지 않는다
    expect(serializeErd(JSON.parse(doc) as Schema)).not.toContain('@dbtype');
  });
});
