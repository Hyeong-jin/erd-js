// DDL 가져오기 단위 시험 (SPEC-DB-001 REQ-DB-022·023, design.md §8.1~§8.4, §7.1).
// 토큰 분리기·문 나누기·문 해석기·타입 역대응과 재정의 기록, 건너뛴 문 보고와 줄 번호, CREATE TABLE이 없는 입력을 본다.
import { ErdError, loadSchema } from '@erd-js/core/model';
import type { Column, DatabaseId, FormatAdapter, Schema } from '@erd-js/core/model';
import { describe, expect, it } from 'vitest';
import * as adapters from '../src/index.js';

const adapterOf = (db: DatabaseId): FormatAdapter => {
  const adapter = Object.values(adapters).find((a) => a.name === `${db}.sql`);
  if (adapter === undefined) throw new Error(`no adapter for ${db}`);
  return adapter;
};
const read = (db: DatabaseId, text: string) => {
  const result = adapterOf(db).read?.(text);
  if (result === undefined) throw new Error('read missing');
  return result;
};
const columns = (schema: Schema, table: string): Column[] =>
  schema.tables.find((t) => t.physicalName === table)?.columns ?? [];
const column = (schema: Schema, table: string, name: string): Column | undefined =>
  columns(schema, table).find((c) => c.physicalName === name);

describe('CREATE TABLE이 없는 입력 (design.md §7.1, plan-audit D5)', () => {
  const Z = 'CREATE VIEW v AS SELECT 1;\nGRANT SELECT ON t TO u;\n';
  it.each(['oracle', 'mssql', 'postgresql', 'mysql', 'sqlite'] as const)(
    '%s: read와 parse가 둘 다 ErdError를 던진다',
    (db) => {
      const adapter = adapterOf(db);
      expect(() => adapter.parse(Z)).toThrow(ErdError);
      expect(() => adapter.read?.(Z)).toThrow(ErdError);
      expect(() => adapter.parse('')).toThrow(/no CREATE TABLE/);
      // loadSchema(메뉴 가져오기 경로)도 던진다
      expect(() => loadSchema(Z, adapter)).toThrow(ErdError);
    },
  );

  it('CREATE TABLE이 모두 깨져 하나도 인식하지 못해도 던진다', () => {
    expect(() => adapterOf('postgresql').parse('CREATE TABLE t (id integer NOT, x int);')).toThrow(
      ErdError,
    );
  });
});

describe('인식하는 문 (design.md §8.2)', () => {
  it('스키마 접두를 떼고, 따옴표 없는 식별자는 대소문자를 접지 않으며, 대상이 그 DB다', () => {
    const { schema, errors } = read(
      'postgresql',
      'CREATE TABLE IF NOT EXISTS public.Member (Id integer NOT NULL, "Nick Name" text);',
    );
    expect(errors).toEqual([]);
    expect(schema.target).toBe('postgresql');
    expect(schema.tables.map((t) => [t.id, t.physicalName])).toEqual([['Member', 'Member']]);
    expect(columns(schema, 'Member').map((c) => [c.id, c.physicalName])).toEqual([
      ['Member.Id', 'Id'],
      ['Member.Nick Name', 'Nick Name'],
    ]);
    expect(schema.groups).toEqual([]);
    expect(schema.subjectAreas).toEqual([]);
  });

  it('NULL·NOT NULL, DEFAULT 원문(다음 제약 낱말 전까지), 컬럼 PK·UNIQUE, 이름 붙은 컬럼 제약', () => {
    const { schema } = read(
      'mssql',
      [
        'CREATE TABLE [dbo].[t] (',
        '  a int CONSTRAINT pk_t PRIMARY KEY,',
        "  b varchar(10) CONSTRAINT df_b DEFAULT ('x' + 'y') NULL,",
        '  c int DEFAULT -1 NOT NULL UNIQUE,',
        '  d int DEFAULT NULL,',
        '  e int CHECK (e > 0) COLLATE Latin1_General_CI_AS',
        ')',
      ].join('\n'),
    );
    expect(column(schema, 't', 'a')).toEqual({
      id: 't.a',
      physicalName: 'a',
      dataType: 'INTEGER',
      nullable: false,
      primaryKey: true,
    });
    expect(column(schema, 't', 'b')).toMatchObject({ defaultValue: "('x' + 'y')", nullable: true });
    expect(column(schema, 't', 'c')).toMatchObject({
      defaultValue: '-1',
      nullable: false,
      unique: true,
    });
    expect(column(schema, 't', 'd')).toMatchObject({ defaultValue: 'NULL', nullable: true });
    expect(column(schema, 't', 'e')).toMatchObject({ nullable: true });
    expect(column(schema, 't', 'e')?.defaultValue).toBeUndefined();
  });

  it('테이블 수준과 ALTER TABLE의 PK·UNIQUE·FK, 여러 컬럼 UNIQUE는 UNIQUE 색인', () => {
    const { schema, errors } = read(
      'postgresql',
      [
        'CREATE TABLE p (id integer, code char(2), CONSTRAINT p_pk PRIMARY KEY (id));',
        'CREATE TABLE c (id integer NOT NULL, pid integer NOT NULL, a int, b int, UNIQUE (a, b));',
        'ALTER TABLE c ADD CONSTRAINT c_pk PRIMARY KEY (id, pid);',
        'ALTER TABLE ONLY public.c ADD UNIQUE (a);',
        'ALTER TABLE c ADD CONSTRAINT c_fk FOREIGN KEY (pid) REFERENCES p (id) ON DELETE CASCADE ON UPDATE SET DEFAULT;',
        'ALTER TABLE c ADD FOREIGN KEY (b) REFERENCES p;',
      ].join('\n'),
    );
    expect(errors).toEqual([]);
    expect(column(schema, 'p', 'id')).toMatchObject({ primaryKey: true, nullable: false });
    expect(columns(schema, 'c').map((c) => c.primaryKey)).toEqual([true, true, false, false]);
    expect(column(schema, 'c', 'a')?.unique).toBe(true);
    expect(schema.tables[1]?.indexes).toEqual([
      { id: 'c:ix:c_a_b_key', name: 'c_a_b_key', columnIds: ['c.a', 'c.b'], unique: true },
    ]);
    expect(schema.relationships).toEqual([
      {
        id: 'p(p.id)-c(c.pid)',
        parentTableId: 'p',
        parentColumnIds: ['p.id'],
        childTableId: 'c',
        childColumnIds: ['c.pid'],
        identifying: true,
        parentCardinality: 'one',
        childCardinality: 'zeroOrMany',
        // SPEC-REL-001 REQ-REL-024: 이름 있는 FK 제약의 이름(plan.md B-5)
        constraintName: 'c_fk',
        onDelete: 'CASCADE',
        onUpdate: 'SET DEFAULT',
      },
      // 부모 컬럼을 적지 않으면 부모의 PK, NULL 허용 FK 컬럼이면 선택(|o), PK 밖이면 비식별
      {
        id: 'p(p.id)-c(c.b)',
        parentTableId: 'p',
        parentColumnIds: ['p.id'],
        childTableId: 'c',
        childColumnIds: ['c.b'],
        identifying: false,
        parentCardinality: 'zeroOrOne',
        childCardinality: 'zeroOrMany',
      },
    ]);
  });

  it('같은 끝점의 두 번째 관계 ID에는 #2를 붙인다', () => {
    const { schema } = read(
      'oracle',
      [
        'CREATE TABLE p (id NUMBER(10) PRIMARY KEY);',
        'CREATE TABLE c (pid NUMBER(10));',
        'ALTER TABLE c ADD FOREIGN KEY (pid) REFERENCES p (id);',
        'ALTER TABLE c ADD FOREIGN KEY (pid) REFERENCES p (id);',
      ].join('\n'),
    );
    expect(schema.relationships.map((r) => r.id)).toEqual([
      'p(p.id)-c(c.pid)',
      'p(p.id)-c(c.pid)#2',
    ]);
  });

  it('CREATE [UNIQUE] INDEX, 스키마 접두 색인 이름, ASC/DESC, 뒤 옵션 무시', () => {
    const { schema, errors } = read(
      'oracle',
      [
        'CREATE TABLE HR.T (A NUMBER(10), B NUMBER(10));',
        'CREATE UNIQUE INDEX HR.UX_T ON HR.T (A DESC, B ASC) TABLESPACE USERS;',
        'CREATE INDEX IX_T ON T (B);',
      ].join('\n'),
    );
    expect(errors).toEqual([]);
    expect(schema.tables[0]?.indexes).toEqual([
      { id: 'T:ix:UX_T', name: 'UX_T', columnIds: ['T.A', 'T.B'], unique: true },
      { id: 'T:ix:IX_T', name: 'IX_T', columnIds: ['T.B'] },
    ]);
  });

  it('MySQL 테이블 안 KEY·INDEX·UNIQUE KEY와 테이블 옵션 COMMENT', () => {
    const { schema, errors } = read(
      'mysql',
      [
        'CREATE TABLE t (',
        "  a INT COMMENT 'it\\'s \\\\ ok',",
        '  b INT,',
        '  KEY ix_a (a),',
        '  INDEX (b),',
        '  UNIQUE KEY ux_ab (a, b)',
        ") ENGINE=InnoDB COMMENT='tbl';",
      ].join('\n'),
    );
    expect(errors).toEqual([]);
    expect(schema.tables[0]?.comment).toBe('tbl');
    expect(column(schema, 't', 'a')?.comment).toBe("it's \\ ok");
    expect(schema.tables[0]?.indexes).toEqual([
      { id: 't:ix:ix_a', name: 'ix_a', columnIds: ['t.a'] },
      { id: 't:ix:t_b_idx', name: 't_b_idx', columnIds: ['t.b'] },
      { id: 't:ix:ux_ab', name: 'ux_ab', columnIds: ['t.a', 't.b'], unique: true },
    ]);
  });

  it('MySQL은 컬럼 안 REFERENCES를 무시하고, 다른 DB는 관계로 읽는다', () => {
    const text =
      'CREATE TABLE p (id INT PRIMARY KEY);\nCREATE TABLE c (pid INT REFERENCES p (id));';
    expect(read('mysql', text).schema.relationships).toEqual([]);
    expect(read('sqlite', text).schema.relationships.map((r) => r.id)).toEqual([
      'p(p.id)-c(c.pid)',
    ]);
  });

  it('주석: COMMENT ON(postgresql·oracle), sp_addextendedproperty 이름·위치 인자(mssql)', () => {
    const pg = read(
      'postgresql',
      [
        'CREATE TABLE s.t (a int);',
        "COMMENT ON TABLE s.t IS 'tab''le';",
        "COMMENT ON COLUMN s.t.a IS 'col';",
      ].join('\n'),
    ).schema;
    expect(pg.tables[0]?.comment).toBe("tab'le");
    expect(column(pg, 't', 'a')?.comment).toBe('col');
    const ms = read(
      'mssql',
      [
        'CREATE TABLE t (a int)',
        'GO',
        "EXEC sp_addextendedproperty 'MS_Description', 'T', 'SCHEMA', 'dbo', 'TABLE', 't'",
        'GO',
        "EXEC sys.sp_addextendedproperty @name = N'MS_Description', @value = N'A', @level0type = N'SCHEMA', @level0name = N'dbo', @level1type = N'TABLE', @level1name = N't', @level2type = N'COLUMN', @level2name = N'a';",
      ].join('\n'),
    ).schema;
    expect(ms.tables[0]?.comment).toBe('T');
    expect(column(ms, 't', 'a')?.comment).toBe('A');
  });
});

describe('자동 증가 모든 모양 (design.md §8.2)', () => {
  it.each<[DatabaseId, string, string]>([
    ['postgresql', 'id integer GENERATED ALWAYS AS IDENTITY', 'INTEGER'],
    ['postgresql', 'id bigint GENERATED BY DEFAULT AS IDENTITY (START WITH 5)', 'BIGINT'],
    ['postgresql', 'id serial', 'INTEGER'],
    ['postgresql', 'id bigserial', 'BIGINT'],
    ['postgresql', 'id smallserial', 'SMALLINT'],
    ['oracle', 'id NUMBER(10) GENERATED BY DEFAULT ON NULL AS IDENTITY', 'INTEGER'],
    ['mssql', 'id int IDENTITY(1,1)', 'INTEGER'],
    ['mssql', 'id int IDENTITY', 'INTEGER'],
    ['mysql', 'id INT NOT NULL AUTO_INCREMENT', 'INTEGER'],
    ['sqlite', 'id INTEGER PRIMARY KEY AUTOINCREMENT', 'INTEGER'],
  ])('%s: %s', (db, definition, dataType) => {
    const { schema, errors } = read(db, `CREATE TABLE t (${definition});`);
    expect(errors).toEqual([]);
    const c = column(schema, 't', 'id');
    expect(c?.autoIncrement).toBe(true);
    expect(c?.dataType).toBe(dataType);
    expect(c?.physicalTypes).toBeUndefined();
  });

  it('계산 컬럼(GENERATED ALWAYS AS (식))은 자동 증가가 아니다', () => {
    const { schema, errors } = read(
      'postgresql',
      'CREATE TABLE t (a int, b int GENERATED ALWAYS AS (a * 2) STORED);',
    );
    expect(errors).toEqual([]);
    expect(column(schema, 't', 'b')?.autoIncrement).toBeUndefined();
  });
});

describe('타입 역대응과 재정의 기록 (design.md §8.3, plan-audit D6)', () => {
  it.each<[DatabaseId, string, Partial<Column>]>([
    // 기본 대응과 바이트가 같으면 재정의 없음
    ['postgresql', 'varchar(255)', { dataType: 'VARCHAR', length: 255 }],
    ['oracle', 'NUMBER(10)', { dataType: 'INTEGER' }],
    ['oracle', 'NUMBER(12,2)', { dataType: 'DECIMAL', precision: 12, scale: 2 }],
    ['oracle', 'NUMBER(1)', { dataType: 'BOOLEAN' }],
    ['mssql', 'datetime2(3)', { dataType: 'TIMESTAMP', length: 3 }],
    ['mysql', 'TINYINT(1)', { dataType: 'BOOLEAN' }],
    ['sqlite', 'REAL', { dataType: 'FLOAT' }],
    // 재정의 세 사례(AC-DB-023)와 대소문자만 다른 경우
    ['mssql', 'nvarchar(max)', { dataType: 'TEXT', physicalTypes: { mssql: 'nvarchar(max)' } }],
    [
      'oracle',
      'VARCHAR2(100 CHAR)',
      { dataType: 'VARCHAR', length: 100, physicalTypes: { oracle: 'VARCHAR2(100 CHAR)' } },
    ],
    [
      'postgresql',
      'VARCHAR(255)',
      { dataType: 'VARCHAR', length: 255, physicalTypes: { postgresql: 'VARCHAR(255)' } },
    ],
    // 소스 구간 그대로(공백·대소문자를 고치지 않음)
    [
      'postgresql',
      'numeric( 10 , 2 )',
      {
        dataType: 'DECIMAL',
        precision: 10,
        scale: 2,
        physicalTypes: { postgresql: 'numeric( 10 , 2 )' },
      },
    ],
    [
      'postgresql',
      'double   precision',
      { dataType: 'FLOAT', physicalTypes: { postgresql: 'double   precision' } },
    ],
    // 원문 타입: 단순 이름(n[,m])은 필드로, 아니면 글자 전체
    ['mysql', 'TINYINT', { dataType: 'TINYINT' }],
    ['mysql', 'TINYINT(4)', { dataType: 'TINYINT', length: 4 }],
    ['postgresql', 'MONEY_X(9,2)', { dataType: 'MONEY_X', precision: 9, scale: 2 }],
    ['mysql', 'INT(11) UNSIGNED', { dataType: 'INT(11) UNSIGNED' }],
    ['postgresql', 'timestamp with time zone', { dataType: 'timestamp with time zone' }],
  ])('%s %s', (db, type, expected) => {
    const { schema, errors } = read(db, `CREATE TABLE t (c ${type});`);
    expect(errors).toEqual([]);
    const c = column(schema, 't', 'c');
    expect(c).toEqual({
      id: 't.c',
      physicalName: 'c',
      nullable: true,
      primaryKey: false,
      ...expected,
    });
  });
});

describe('토큰 분리기와 문 나누기 (design.md §8.1)', () => {
  it('주석(--, /* */)·문자열 안의 ;·따옴표 이스케이프를 다룬다', () => {
    const { schema, errors } = read(
      'postgresql',
      [
        '/* header; not a statement */',
        'CREATE TABLE "a""b" ( -- trailing ; comment',
        "  c text DEFAULT 'x;y', /* inline */ d int",
        ');',
      ].join('\n'),
    );
    expect(errors).toEqual([]);
    expect(schema.tables[0]?.physicalName).toBe('a"b');
    expect(column(schema, 'a"b', 'c')?.defaultValue).toBe("'x;y'");
    expect(columns(schema, 'a"b')).toHaveLength(2);
  });

  it('식별자 따옴표: mssql [..]·"..", mysql 백틱, sqlite 세 가지', () => {
    expect(read('mssql', 'CREATE TABLE [a]]b] ("c d" int)').schema.tables[0]?.physicalName).toBe(
      'a]b',
    );
    expect(read('mysql', 'CREATE TABLE `a``b` (c INT);').schema.tables[0]?.physicalName).toBe(
      'a`b',
    );
    const lite = read('sqlite', 'CREATE TABLE [x] (`y` INTEGER, "z" TEXT);').schema;
    expect(lite.tables[0]?.physicalName).toBe('x');
    expect(columns(lite, 'x').map((c) => c.physicalName)).toEqual(['y', 'z']);
  });

  it('SQL Server는 줄 하나가 GO인 줄에서도 나눈다(대소문자 무시)', () => {
    const { schema, errors } = read(
      'mssql',
      'CREATE TABLE a (x int)\ngo\nCREATE TABLE b (y int)\nGO',
    );
    expect(errors).toEqual([]);
    expect(schema.tables.map((t) => t.physicalName)).toEqual(['a', 'b']);
  });

  it('CRLF 줄바꿈도 줄 번호를 맞게 센다', () => {
    const { errors } = read(
      'postgresql',
      'CREATE TABLE a (x int);\r\n\r\nCREATE VIEW v AS SELECT 1;',
    );
    expect(errors).toEqual([{ line: 3, column: 1, message: 'skipped statement "CREATE VIEW"' }]);
  });

  it('닫히지 않은 문자열·블록 주석은 그 문을 깨진 문으로 보고한다', () => {
    const { schema, errors } = read(
      'postgresql',
      "CREATE TABLE a (x int);\nCOMMENT ON TABLE a IS 'open",
    );
    expect(schema.tables).toHaveLength(1);
    expect(errors).toEqual([
      { line: 2, column: 23, message: 'invalid statement "COMMENT ON": unterminated string' },
    ]);
    expect(
      read('postgresql', 'CREATE TABLE a (x int);\n/* open').errors.map((e) => e.message),
    ).toEqual(['invalid statement: unterminated comment']);
  });
});

describe('건너뛴 문과 깨진 문 보고 (REQ-DB-022)', () => {
  it('모르는 문·식 색인·깨진 문·중복 테이블·없는 참조마다 줄 번호가 든 보고가 하나씩', () => {
    const text = [
      'CREATE TABLE a (x int PRIMARY KEY);', // 1
      'CREATE SEQUENCE s;', // 2
      'CREATE INDEX ix_e ON a (lower(x));', // 3
      'CREATE TABLE b (x int NOT, y int);', // 4
      'CREATE TABLE a (z int);', // 5
      'CREATE INDEX ix_m ON missing (x);', // 6
      'ALTER TABLE a ADD FOREIGN KEY (x) REFERENCES nowhere (id);', // 7
      'ALTER TABLE a DROP COLUMN x;', // 8
      "COMMENT ON COLUMN a.nope IS 'c';", // 9
      'CREATE INDEX ix_n ON a (nope);', // 10
    ].join('\n');
    const { schema, errors } = read('postgresql', text);
    expect(schema.tables.map((t) => t.physicalName)).toEqual(['a']);
    expect(columns(schema, 'a').map((c) => c.physicalName)).toEqual(['x']);
    expect(errors).toEqual([
      { line: 2, column: 1, message: 'skipped statement "CREATE SEQUENCE"' },
      { line: 3, column: 1, message: 'skipped expression index "ix_e"' },
      {
        line: 4,
        column: 26,
        message: 'invalid statement "CREATE TABLE": expected NULL, found ","',
      },
      { line: 5, column: 1, message: 'skipped duplicate table "a"' },
      { line: 6, column: 22, message: 'invalid statement "CREATE INDEX": unknown table "missing"' },
      // FK는 모든 문을 읽은 뒤 잇지만 보고는 줄 순서로 놓인다
      {
        line: 7,
        column: 46,
        message: 'invalid statement "ALTER TABLE": unknown table "nowhere"',
      },
      { line: 8, column: 1, message: 'skipped statement "ALTER TABLE"' },
      { line: 9, column: 21, message: 'invalid statement "COMMENT ON": unknown column "a.nope"' },
      { line: 10, column: 25, message: 'invalid statement "CREATE INDEX": unknown column "nope"' },
    ]);
  });

  it.each<[DatabaseId, string, string]>([
    ['postgresql', 'CREATE TABLE b (x int, x int);', 'duplicate column "x"'],
    ['postgresql', 'CREATE TABLE b (x int DEFAULT);', 'expected a default value, found ")"'],
    ['postgresql', 'CREATE TABLE b (x NOT NULL);', 'expected a type, found "NOT"'],
    // 제약 낱말 앞의 낱말은 타입의 일부(`timestamp with time zone`)이므로, 제약 뒤에 온 모르는 낱말이 깨진 문이다
    [
      'postgresql',
      'CREATE TABLE b (x int NOT NULL FOO);',
      'expected a column constraint, found "FOO"',
    ],
    ['postgresql', 'CREATE TABLE b (x int = 1);', 'expected a type, found "="'],
    ['postgresql', 'CREATE TABLE b (x int, PRIMARY KEY (lower(x)));', 'expected a column list'],
    [
      'postgresql',
      'CREATE TABLE b (x int, CONSTRAINT k FOO (x));',
      'expected a table constraint, found "FOO"',
    ],
    ['postgresql', 'CREATE TABLE b x int;', 'expected "(", found "x"'],
    ['postgresql', 'CREATE TABLE b (x int CHECK (x > 0;', 'expected ")", found end of statement'],
    ['mysql', 'CREATE TABLE b (x INT COMMENT 1);', 'expected a string, found "1"'],
    ['postgresql', 'COMMENT ON TABLE a IS NULL;', 'expected a string, found "NULL"'],
    ['postgresql', "COMMENT ON COLUMN x IS 'c';", 'expected table.column'],
    [
      'postgresql',
      'ALTER TABLE a ADD FOREIGN KEY (x) REFERENCES a (x, x);',
      'foreign key needs 1 parent column(s)',
    ],
    [
      'postgresql',
      'ALTER TABLE a ADD FOREIGN KEY (x) REFERENCES a (lower(x));',
      'expected a column list',
    ],
    [
      'postgresql',
      'ALTER TABLE a ADD FOREIGN KEY (x) REFERENCES c;',
      'foreign key needs 1 parent column(s)',
    ],
    [
      'mssql',
      "EXEC sp_addextendedproperty @name = N'MS_Description', @level1type = N'TABLE'",
      'missing @level1name',
    ],
  ])('%s 깨진 문: %s', (db, text, detail) => {
    const { errors } = read(
      db,
      `CREATE TABLE a (x int PRIMARY KEY);\nCREATE TABLE c (y int);\n${text}`,
    );
    expect(errors).toHaveLength(1);
    expect(errors[0]?.line).toBe(3);
    expect(errors[0]?.message).toContain(detail);
  });

  it('그 밖에 읽는 모양: IF NOT EXISTS·이름 없는 색인·USING, ON UPDATE·ON CONFLICT·COLLATE, 다른 확장 속성은 건너뜀', () => {
    const pg = read(
      'postgresql',
      [
        'CREATE TABLE a (x int, y text COLLATE "C");',
        'CREATE INDEX IF NOT EXISTS ix_x ON ONLY a USING btree (x);',
        'CREATE INDEX ON a (y);',
      ].join('\n'),
    );
    expect(pg.errors).toEqual([]);
    expect(pg.schema.tables[0]?.indexes?.map((ix) => ix.name)).toEqual(['ix_x', 'a_y_idx']);
    const my = read(
      'mysql',
      'CREATE TABLE t (at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP(3) NOT NULL);',
    );
    expect(my.errors).toEqual([]);
    expect(column(my.schema, 't', 'at')).toMatchObject({
      defaultValue: 'CURRENT_TIMESTAMP',
      nullable: false,
    });
    const lite = read(
      'sqlite',
      'CREATE TABLE t (x INTEGER PRIMARY KEY ON CONFLICT REPLACE, y TEXT UNIQUE ON CONFLICT IGNORE);',
    );
    expect(lite.errors).toEqual([]);
    expect(column(lite.schema, 't', 'y')?.unique).toBe(true);
    const ms = read(
      'mssql',
      [
        'CREATE TABLE t (a int)',
        'GO',
        "EXEC sp_addextendedproperty 'Other', 'v', 'SCHEMA', 'dbo', 'TABLE', 't'",
        'GO',
        "EXEC sp_addextendedproperty 'MS_Description', 'v', 'SCHEMA', 'dbo', 'TABLE', 't', 'INDEX', 'ix'",
        'GO',
        'EXEC sp_who',
      ].join('\n'),
    );
    expect(ms.errors.map((e) => [e.line, e.message])).toEqual([
      [3, 'skipped statement "EXEC sp_addextendedproperty"'],
      [5, 'skipped statement "EXEC sp_addextendedproperty"'],
      [7, 'skipped statement "EXEC sp_who"'],
    ]);
    expect(ms.schema.tables[0]?.comment).toBeUndefined();
  });

  it('parse는 보고를 던지지 않고 read의 스키마를 돌려준다', () => {
    const text = 'CREATE TABLE a (x int);\nGRANT SELECT ON a TO u;';
    expect(adapterOf('postgresql').parse(text)).toEqual(read('postgresql', text).schema);
  });

  it('가져온 스키마는 불러오기 검사를 무효 항목 없이 지난다', () => {
    const text = [
      'CREATE TABLE p (id integer PRIMARY KEY);',
      'CREATE TABLE c (id integer PRIMARY KEY, pid integer REFERENCES p (id));',
    ].join('\n');
    const loaded = loadSchema(text, adapterOf('postgresql'));
    expect(loaded.errors).toEqual([]);
    expect(loaded.findings.filter((f) => f.severity === 'invalid')).toEqual([]);
  });
});
