// 경고 주석 W1~W14와 배치 규칙 (SPEC-DB-001 REQ-DB-021, design.md §7.4. W14는 FK 참조 동작 검사로 이 표 밖에서 더함). 기대 텍스트는 design.md 규칙을 손으로 옮긴 것이다.
// O4 결정(사용자 승인, sync에서 design.md에 적는다): (1) 한 자리의 경고 순서는 테이블 → 그 테이블 컬럼 → 그 테이블 색인(같은 요소 안에서는 W 번호 순)
// (2) W12·W13으로 생략된 요소에는 W11을 내지 않는다.
import { describe, expect, it } from 'vitest';
import type { DatabaseId } from '@erd-js/core/model';
import { identifier } from '../src/dialect.js';
import { generateDdl } from '../src/generate.js';
import { col, pk, rel, schema, table } from './support/build.js';

const WARN = '-- erd-js: ';
const warnings = (ddl: string): string[] => ddl.split('\n').filter((l) => l.startsWith(WARN));
/** 경고 줄을 줄바꿈까지 지운 텍스트 */
const strip = (ddl: string): string =>
  ddl
    .split('\n')
    .filter((l) => !l.startsWith(WARN))
    .join('\n');

describe('배치 규칙 (design.md §7.4 경고 줄 배치 규칙)', () => {
  it('W12: 생략된 테이블의 경고는 다음에 출력되는 문 바로 앞(빈 줄 없음)', () => {
    const s = schema([table('e', []), table('t', [pk('id', 'INTEGER')])]);
    expect(generateDdl(s, 'postgresql')).toBe(
      [
        '-- erd-js ddl: postgresql',
        '',
        '-- erd-js: table e — table has no columns; CREATE TABLE omitted',
        'CREATE TABLE t (',
        '  id integer NOT NULL,',
        '  PRIMARY KEY (id)',
        ');',
        '',
      ].join('\n'),
    );
  });

  it('뒤에 출력되는 문이 없으면 마지막 문 끝 줄 바로 다음 줄이 경고이고 파일의 마지막 줄이다', () => {
    const s = schema([table('t', [pk('id', 'INTEGER')]), table('e', [])]);
    expect(generateDdl(s, 'sqlite')).toBe(
      [
        '-- erd-js ddl: sqlite',
        '',
        'CREATE TABLE t (',
        '  id INTEGER NOT NULL,',
        '  PRIMARY KEY (id)',
        ');',
        '-- erd-js: table e — table has no columns; CREATE TABLE omitted',
        '',
      ].join('\n'),
    );
  });

  it('출력되는 문이 하나도 없으면 경고는 머리 주석 바로 다음 줄', () => {
    expect(generateDdl(schema([table('e', [])]), 'mysql')).toBe(
      '-- erd-js ddl: mysql\n-- erd-js: table e — table has no columns; CREATE TABLE omitted\n',
    );
  });

  it('W13: 빈 색인은 생략하고 경고는 다음 문 앞. 컬럼 있는 색인은 그대로', () => {
    const s = schema([
      table('t', [pk('id', 'INTEGER'), col('a', 'INTEGER')], {
        indexes: [
          { name: 'ix_empty', columnIds: [] },
          { name: 'ix_a', columnIds: ['a'] },
        ],
      }),
    ]);
    const out = generateDdl(s, 'oracle');
    expect(out).toContain(
      ');\n\n-- erd-js: index t.ix_empty — index has no columns; CREATE INDEX omitted\nCREATE INDEX ix_a ON t (a);\n',
    );
    expect(out).not.toContain('ix_empty ON');
  });

  it('O4 (1): 한 자리의 경고는 테이블 → 컬럼 → 색인 순서(생성 순서가 색인 먼저여도)', () => {
    const s = schema([
      table('a', [pk('id', 'INTEGER'), col('x', 'INTEGER', { comment: 'cx' })], {
        comment: 'ca',
        indexes: [{ name: 'ix', columnIds: [] }],
      }),
      table('b', [pk('id', 'INTEGER')]),
    ]);
    expect(warnings(generateDdl(s, 'sqlite'))).toEqual([
      '-- erd-js: table a — comments are not supported by SQLite; omitted',
      '-- erd-js: column a.x — comments are not supported by SQLite; omitted',
      '-- erd-js: index a.ix — index has no columns; CREATE INDEX omitted',
    ]);
    expect(generateDdl(s, 'sqlite')).toContain(
      ');\n\n-- erd-js: table a — comments are not supported by SQLite; omitted\n-- erd-js: column a.x — comments are not supported by SQLite; omitted\n-- erd-js: index a.ix — index has no columns; CREATE INDEX omitted\nCREATE TABLE b (\n',
    );
  });

  it('경고 줄을 지우면 빈 줄 수가 경고 없을 때 모양과 같다(빈 줄 두 개 연속 없음, 끝 줄바꿈 하나)', () => {
    const s = schema([
      table('e', []),
      table('t', [pk('id', 'INTEGER', { comment: 'c' }), col('v', 'VARCHAR')], {
        indexes: [{ name: 'ix', columnIds: [] }],
      }),
      table('e2', []),
    ]);
    for (const db of ['postgresql', 'oracle', 'mssql', 'mysql', 'sqlite'] as DatabaseId[]) {
      const stripped = strip(generateDdl(s, db));
      expect(stripped).not.toMatch(/\n\n\n/);
      expect(stripped.endsWith(';\n')).toBe(true);
      expect(stripped.startsWith(`-- erd-js ddl: ${db}\n\nCREATE TABLE t (`)).toBe(true);
    }
  });
});

describe('경우별 처리 (design.md §7.4 표)', () => {
  it('W1: VARCHAR·NVARCHAR 길이 없음 → 대체값과 경고(oracle, mssql, mysql), postgresql·sqlite는 경고 없음', () => {
    const s = schema([table('t', [col('v', 'VARCHAR'), col('n', 'NVARCHAR')])]);
    expect(warnings(generateDdl(s, 'oracle'))).toEqual([
      '-- erd-js: column t.v — length missing; wrote VARCHAR2(4000)',
      '-- erd-js: column t.n — length missing; wrote NVARCHAR2(2000)',
    ]);
    expect(generateDdl(s, 'oracle')).toContain('  v VARCHAR2(4000),\n  n NVARCHAR2(2000)\n');
    expect(warnings(generateDdl(s, 'mssql'))).toHaveLength(2);
    expect(warnings(generateDdl(s, 'mysql'))).toHaveLength(2);
    expect(warnings(generateDdl(s, 'postgresql'))).toEqual([]);
    expect(warnings(generateDdl(s, 'sqlite'))).toEqual([]);
  });

  it('W1·W2는 재정의가 있으면 내지 않는다(받은 글자 그대로)', () => {
    const s = schema([
      table('t', [
        col('v', 'VARCHAR', { physicalTypes: { oracle: 'VARCHAR2(10)' } }),
        col('d', 'DECIMAL', { precision: 99, physicalTypes: { oracle: 'NUMBER' } }),
      ]),
    ]);
    expect(warnings(generateDdl(s, 'oracle'))).toEqual([]);
  });

  it('W2: 상한 밖, 정수 아닌 값, 소수 자릿수만 — 값은 그대로 쓰고 한 컬럼에 경고 한 줄', () => {
    const s = schema([
      table('t', [
        col('v', 'VARCHAR', { length: 5000 }),
        col('d', 'DECIMAL', { precision: 40, scale: 2 }),
        col('s', 'DECIMAL', { scale: 2 }),
        col('ts', 'TIMESTAMP', { length: 10 }),
        col('f', 'CHAR', { length: 1.5 }),
        col('ok', 'INTEGER', { length: 1.5 }),
      ]),
    ]);
    const out = generateDdl(s, 'oracle');
    expect(warnings(out)).toEqual([
      '-- erd-js: column t.v — length 5000 exceeds the Oracle limit 4000',
      '-- erd-js: column t.d — precision 40 exceeds the Oracle limit 38',
      '-- erd-js: column t.s — scale without precision; wrote NUMBER',
      '-- erd-js: column t.ts — fractional seconds 10 exceeds the Oracle limit 9',
      '-- erd-js: column t.f — length 1.5 is not a non-negative integer',
    ]);
    expect(out).toContain(
      '  v VARCHAR2(5000),\n  d NUMBER(40,2),\n  s NUMBER,\n  ts TIMESTAMP(10),\n  f CHAR(1.5),\n  ok NUMBER(10)\n',
    );
    // sqlite는 인자를 쓰지 않으므로 W2가 없다
    expect(warnings(generateDdl(s, 'sqlite'))).toEqual([]);
  });

  it('W2: 소수 자릿수 범위(mssql은 0..정밀도), mysql은 길이 상한 없음', () => {
    const s = schema([
      table('t', [
        col('a', 'DECIMAL', { precision: 5, scale: 7 }),
        col('b', 'DECIMAL', { precision: 5, scale: -1 }),
        col('v', 'VARCHAR', { length: 70000 }),
      ]),
    ]);
    expect(warnings(generateDdl(s, 'mssql'))).toEqual([
      '-- erd-js: column t.a — scale 7 is outside 0..5',
      '-- erd-js: column t.b — scale -1 is outside 0..5',
      '-- erd-js: column t.v — length 70000 exceeds the SQL Server limit 8000',
    ]);
    expect(warnings(generateDdl(s, 'postgresql'))).toEqual([]);
    expect(warnings(generateDdl(s, 'mysql'))).toEqual([
      '-- erd-js: column t.a — scale 7 is outside 0..5',
      '-- erd-js: column t.b — scale -1 is outside 0..5',
    ]);
  });

  it('W3: Oracle TIME → DATE와 경고. 다른 DB는 경고 없음', () => {
    const s = schema([table('t', [col('at', 'TIME')])]);
    expect(generateDdl(s, 'oracle')).toContain(
      '-- erd-js: column t.at — TIME is not supported by Oracle 19c; wrote DATE\nCREATE TABLE t (\n  at DATE\n);',
    );
    expect(warnings(generateDdl(s, 'postgresql'))).toEqual([]);
  });

  it('W4·W5: Oracle ON UPDATE와 ON DELETE restrict·no action·set default는 빼고 경고(대소문자·공백 무시)', () => {
    const s = schema(
      [table('p', [pk('id', 'INTEGER')]), table('c', [pk('id', 'INTEGER'), col('pid', 'INTEGER')])],
      [
        rel('p', ['id'], 'c', ['pid'], { onDelete: 'No  Action', onUpdate: 'cascade' }),
        rel('p', ['id'], 'c', ['id'], { onDelete: 'SET NULL' }),
      ],
    );
    const out = generateDdl(s, 'oracle');
    expect(out).toContain(
      [
        '-- erd-js: foreign key c(pid) -> p(id) — ON UPDATE cascade is not supported by Oracle; omitted',
        '-- erd-js: foreign key c(pid) -> p(id) — ON DELETE No  Action is not supported by Oracle; omitted',
        'ALTER TABLE c ADD FOREIGN KEY (pid) REFERENCES p (id);',
        '',
        'ALTER TABLE c ADD FOREIGN KEY (id) REFERENCES p (id) ON DELETE SET NULL;',
      ].join('\n'),
    );
    expect(generateDdl(s, 'postgresql')).toContain('ON DELETE No  Action ON UPDATE cascade;');
  });

  it('W6: SQLite 자동 증가는 단일 INTEGER PK에서만, 아니면 빼고 경고', () => {
    const s = schema([
      table('a', [pk('x', 'INTEGER', { autoIncrement: true }), pk('y', 'INTEGER')]),
      table('b', [pk('x', 'INTEGER'), col('n', 'INTEGER', { autoIncrement: true })]),
    ]);
    const out = generateDdl(s, 'sqlite');
    expect(warnings(out)).toEqual([
      '-- erd-js: column a.x — AUTOINCREMENT needs a single INTEGER PRIMARY KEY; auto-increment omitted',
      '-- erd-js: column b.n — AUTOINCREMENT needs a single INTEGER PRIMARY KEY; auto-increment omitted',
    ]);
    expect(out).toContain('  x INTEGER NOT NULL,\n  y INTEGER NOT NULL,\n  PRIMARY KEY (x, y)\n');
    // 같은 스키마가 다른 DB에서는 자동 증가를 쓴다
    expect(generateDdl(s, 'mysql')).toContain('  x INT AUTO_INCREMENT NOT NULL,');
  });

  it('적용 순서 W10 → W7 → W9: VARCHAR가 먼저 빠지고 INTEGER 둘 가운데 첫 컬럼만 남는다. 남은 컬럼만 DEFAULT 생략', () => {
    const s = schema([
      table('t', [
        pk('id', 'INTEGER'),
        col('v', 'VARCHAR', { length: 10, autoIncrement: true, defaultValue: "'x'" }),
        col('a', 'INTEGER', { autoIncrement: true, defaultValue: '1' }),
        col('b', 'INTEGER', { autoIncrement: true, defaultValue: '2' }),
      ]),
    ]);
    const out = generateDdl(s, 'mssql');
    expect(warnings(out)).toEqual([
      '-- erd-js: column t.v — auto-increment needs an integer type, not varchar(10); auto-increment omitted',
      '-- erd-js: column t.a — DEFAULT cannot be used with auto-increment; DEFAULT omitted',
      '-- erd-js: column t.b — only one auto-increment column per table; auto-increment omitted',
    ]);
    expect(out).toContain(
      "  v varchar(10) DEFAULT 'x',\n  a int IDENTITY(1,1),\n  b int DEFAULT 2,\n",
    );
    // postgresql은 W7이 없다(여러 identity 컬럼 허용)
    expect(generateDdl(s, 'postgresql')).toContain(
      '  a integer GENERATED BY DEFAULT AS IDENTITY,\n  b integer GENERATED BY DEFAULT AS IDENTITY,\n',
    );
  });

  it('W10은 그 DB 물리 글자 기준: BIGINT + mssql 재정의 nvarchar(max)는 mssql에서만 자동 증가가 빠진다', () => {
    const s = schema([
      table('t', [
        pk('id', 'BIGINT', { autoIncrement: true, physicalTypes: { mssql: 'nvarchar(max)' } }),
      ]),
    ]);
    expect(warnings(generateDdl(s, 'mssql'))).toEqual([
      '-- erd-js: column t.id — auto-increment needs an integer type, not nvarchar(max); auto-increment omitted',
    ]);
    expect(generateDdl(s, 'mssql')).not.toContain('IDENTITY');
    for (const db of ['postgresql', 'oracle', 'mysql', 'sqlite'] as DatabaseId[]) {
      expect(warnings(generateDdl(s, db))).toEqual([]);
    }
    expect(generateDdl(s, 'sqlite')).toContain('  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL\n');
  });

  it('W10: Oracle BOOLEAN(NUMBER(1))·DECIMAL(NUMBER(p,s))은 정수로 되돌려지지 않는다. NUMBER(10)은 물리 글자 기준이라 정수다', () => {
    const s = schema([
      table('t', [
        col('b', 'BOOLEAN', { autoIncrement: true }),
        col('d', 'DECIMAL', { precision: 12, scale: 2, autoIncrement: true }),
        col('n', 'DECIMAL', { precision: 10, autoIncrement: true }),
      ]),
    ]);
    const out = generateDdl(s, 'oracle');
    expect(warnings(out)).toEqual([
      '-- erd-js: column t.b — auto-increment needs an integer type, not NUMBER(1); auto-increment omitted',
      '-- erd-js: column t.d — auto-increment needs an integer type, not NUMBER(12,2); auto-increment omitted',
    ]);
    expect(out).toContain('  n NUMBER(10) GENERATED BY DEFAULT AS IDENTITY\n');
  });

  it('W11: Oracle 식별자의 "는 빼고 §7.2 9항으로 쓴다. 요소마다 한 번, 처음 나오는 문 앞', () => {
    const s = schema(
      [
        table('p"x', [pk('i"d', 'INTEGER')], { indexes: [{ name: 'i"x', columnIds: ['i"d'] }] }),
        table('c', [pk('id', 'INTEGER'), col('pid', 'INTEGER')]),
      ],
      [rel('p"x', ['i"d'], 'c', ['pid'])],
    );
    const out = generateDdl(s, 'oracle');
    expect(warnings(out)).toEqual([
      `-- erd-js: table p"x — Oracle identifiers cannot contain '"'; removed`,
      `-- erd-js: column p"x.i"d — Oracle identifiers cannot contain '"'; removed`,
      `-- erd-js: index p"x.i"x — Oracle identifiers cannot contain '"'; removed`,
    ]);
    expect(out).toContain('CREATE TABLE px (\n  id NUMBER(10) NOT NULL,\n  PRIMARY KEY (id)\n);');
    expect(out).toContain(
      `-- erd-js: index p"x.i"x — Oracle identifiers cannot contain '"'; removed\nCREATE INDEX ix ON px (id);`,
    );
    expect(out).toContain('ALTER TABLE c ADD FOREIGN KEY (pid) REFERENCES px (id);');
  });

  // SPEC-gap G1 해소안 (가)(design.md §7.4 W11, spec 0.1.6): '"'를 뺀 이름은 식별자 모양이고 예약어가 아니면 따옴표 없이,
  // 아니면 따옴표로 쓴다. 경고 줄 글자는 그대로다
  it.each([
    ['p"x', 'px'],
    ['or"der', '"order"'],
    ['1"x', '"1x"'],
    ['상"품', '"상품"'],
  ])('W11: "를 뺀 %s는 §7.2 9항대로 %s로 쓴다', (name, expected) => {
    expect(identifier(name, 'oracle')).toBe(expected);
    const out = generateDdl(schema([table(name, [pk('id', 'INTEGER')])]), 'oracle');
    expect(warnings(out)).toEqual([
      `-- erd-js: table ${name} — Oracle identifiers cannot contain '"'; removed`,
    ]);
    expect(out).toContain(`CREATE TABLE ${expected} (\n`);
  });

  it('O4 (2): W12·W13으로 생략된 요소에는 W11을 내지 않는다', () => {
    const s = schema([
      table('e"x', []),
      table('t', [pk('id', 'INTEGER')], { indexes: [{ name: 'i"x', columnIds: [] }] }),
    ]);
    expect(warnings(generateDdl(s, 'oracle'))).toEqual([
      '-- erd-js: table e"x — table has no columns; CREATE TABLE omitted',
      '-- erd-js: index t.i"x — index has no columns; CREATE INDEX omitted',
    ]);
  });

  it('W8: SQLite 테이블·컬럼 주석은 빼고 경고. 다른 DB는 주석 문을 쓴다', () => {
    const s = schema([table('t', [pk('id', 'INTEGER', { comment: 'k' })], { comment: 'x' })]);
    expect(warnings(generateDdl(s, 'sqlite'))).toEqual([
      '-- erd-js: table t — comments are not supported by SQLite; omitted',
      '-- erd-js: column t.id — comments are not supported by SQLite; omitted',
    ]);
    expect(warnings(generateDdl(s, 'postgresql'))).toEqual([]);
  });

  it('경고 줄의 요소 이름에 든 줄바꿈 같은 제어 문자는 공백으로 바꿔 주석 한 줄을 벗어나지 않는다', () => {
    const s = schema([table('t', [col('a\nDROP TABLE x;', 'VARCHAR')])]);
    const out = generateDdl(s, 'oracle');
    expect(warnings(out)).toEqual([
      '-- erd-js: column t.a DROP TABLE x; — length missing; wrote VARCHAR2(4000)',
    ]);
    // 식별자 자체는 따옴표 안에 그대로 둔다(따옴표 식별자 안의 줄바꿈은 SQL 문법상 식별자의 일부다)
    expect(out).toContain('  "a\nDROP TABLE x;" VARCHAR2(4000)\n');
  });
});

describe('W14: ON DELETE·ON UPDATE 값 검사 (E3)', () => {
  const fk = (actions: { onDelete?: string; onUpdate?: string }) =>
    schema(
      [table('p', [pk('id', 'INTEGER')]), table('c', [pk('id', 'INTEGER'), col('pid', 'INTEGER')])],
      [rel('p', ['id'], 'c', ['pid'], actions)],
    );

  it('알 수 없는 글자는 내보내지 않고 경고한다(문 끝에 다른 문을 붙이는 값 포함)', () => {
    const out = generateDdl(fk({ onDelete: 'CASCADE; DROP TABLE x' }), 'postgresql');
    expect(strip(out)).not.toContain('DROP TABLE x');
    expect(out).toContain(
      [
        '-- erd-js: foreign key c(pid) -> p(id) — ON DELETE CASCADE; DROP TABLE x is not a supported referential action for postgresql; omitted',
        'ALTER TABLE c ADD FOREIGN KEY (pid) REFERENCES p (id);',
      ].join('\n'),
    );
  });

  it('DB가 받지 않는 동작은 빼고 경고한다: mysql SET DEFAULT, mssql RESTRICT', () => {
    const mysql = generateDdl(fk({ onDelete: 'set default' }), 'mysql');
    expect(mysql).toContain(
      [
        '-- erd-js: foreign key c(pid) -> p(id) — ON DELETE set default is not a supported referential action for mysql; omitted',
        'ALTER TABLE c ADD FOREIGN KEY (pid) REFERENCES p (id);',
      ].join('\n'),
    );
    const mssql = generateDdl(fk({ onUpdate: 'RESTRICT' }), 'mssql');
    expect(warnings(mssql)).toEqual([
      '-- erd-js: foreign key c(pid) -> p(id) — ON UPDATE RESTRICT is not a supported referential action for mssql; omitted',
    ]);
    expect(mssql).toContain('ALTER TABLE c ADD FOREIGN KEY (pid) REFERENCES p (id);');
  });

  it('표준 동작 다섯 개는 postgresql·sqlite에서 그대로 나간다(대소문자·공백 무시로 판정)', () => {
    for (const action of ['NO ACTION', 'restrict', 'Cascade', 'SET  NULL', 'set default']) {
      for (const db of ['postgresql', 'sqlite'] as const) {
        const out = generateDdl(fk({ onDelete: action, onUpdate: action }), db);
        expect(warnings(out)).toEqual([]);
        expect(out).toContain('ON DELETE ' + action + ' ON UPDATE ' + action);
      }
    }
  });

  it('sqlite는 테이블 안 FK 절에서 빼고, 경고는 그 CREATE TABLE 바로 앞에 붙는다', () => {
    const out = generateDdl(fk({ onUpdate: 'CASCADE; DROP TABLE x' }), 'sqlite');
    expect(strip(out)).not.toContain('DROP TABLE x');
    expect(out).toContain(
      [
        '-- erd-js: foreign key c(pid) -> p(id) — ON UPDATE CASCADE; DROP TABLE x is not a supported referential action for sqlite; omitted',
        'CREATE TABLE c (',
      ].join('\n'),
    );
    expect(out).toContain('  FOREIGN KEY (pid) REFERENCES p (id)\n');
  });

  it('경고 줄의 값에 든 줄바꿈은 공백으로 바꿔 주석 밖으로 나가지 않는다(Oracle W4 포함)', () => {
    const attack = 'CASCADE\nDROP TABLE x;';
    for (const db of ['postgresql', 'oracle'] as const) {
      const out = generateDdl(fk({ onDelete: attack, onUpdate: attack }), db);
      expect(out.split('\n').some((line) => line.startsWith('DROP TABLE'))).toBe(false);
      expect(warnings(out)).toHaveLength(2);
    }
  });
});
