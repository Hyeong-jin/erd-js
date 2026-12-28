// DB별 식별자·문자열 표기 (SPEC-DB-001 design.md §7.2 9·10항, §7.3). DDL 텍스트에 들어가는 이름과 글자는 신뢰할 수 없는 입력이므로
// 식별자는 모양과 예약어로 따옴표 여부를 정하고, 따옴표 안의 따옴표 글자는 DB 규칙대로 이스케이프한다.
import type { DatabaseId } from '@erd-js/core/model';

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;

// @MX:NOTE: [AUTO] 예약어 목록(design.md §7.2 9항 "방언별 수십 개"). 공통 SQL 낱말 + DB별 낱말이며 대문자로 비교한다.
// 목록을 바꾸면 그 낱말을 물리명으로 쓴 스키마의 DDL 바이트(따옴표 유무)가 바뀐다 — 골든 파일을 다시 확인한다
const COMMON =
  'ADD ALL ALTER AND ANY AS ASC BETWEEN BY CASE CHECK COLUMN CONSTRAINT CREATE CROSS CURRENT_DATE CURRENT_TIME ' +
  'CURRENT_TIMESTAMP DEFAULT DELETE DESC DISTINCT DROP ELSE END EXISTS FALSE FOREIGN FROM FULL GRANT GROUP ' +
  'HAVING IN INDEX INNER INSERT INTERSECT INTO IS JOIN KEY LEFT LIKE LIMIT NOT NULL ON OR ORDER OUTER PRIMARY ' +
  'REFERENCES RIGHT SELECT SET TABLE THEN TO TRUE UNION UNIQUE UPDATE USER USING VALUES VIEW WHEN WHERE WITH';

const EXTRA: Readonly<Record<DatabaseId, string>> = {
  oracle:
    'ACCESS AUDIT CHAR CLUSTER COMMENT COMPRESS DATE DECIMAL EXCLUSIVE FILE FLOAT IDENTIFIED IMMEDIATE INCREMENT ' +
    'INITIAL INTEGER LEVEL LOCK LONG MAXEXTENTS MINUS MODE MODIFY NOAUDIT NOCOMPRESS NOWAIT NUMBER OF OFFLINE ' +
    'ONLINE OPTION PCTFREE PRIOR PUBLIC RAW RENAME RESOURCE ROW ROWID ROWNUM ROWS SESSION SHARE SIZE SMALLINT ' +
    'START SYNONYM SYSDATE TRIGGER UID VALIDATE VARCHAR VARCHAR2 WHENEVER',
  mssql:
    'BACKUP BEGIN BREAK BROWSE BULK CASCADE CLUSTERED COMPUTE CONTAINS CONTINUE CURSOR DATABASE DBCC DECLARE ' +
    'DENY DISK DUMP ERRLVL ESCAPE EXEC EXECUTE EXIT FETCH FILE FILLFACTOR FOR FUNCTION GOTO HOLDLOCK IDENTITY ' +
    'IF KILL LINENO LOAD MERGE NOCHECK NONCLUSTERED OFF OFFSETS OPEN OVER PERCENT PIVOT PLAN PRINT PROC ' +
    'PROCEDURE PUBLIC RAISERROR READ RECONFIGURE REPLICATION RESTORE RESTRICT RETURN REVERT REVOKE ROLLBACK ' +
    'ROWCOUNT RULE SAVE SCHEMA SHUTDOWN SOME STATISTICS TOP TRAN TRANSACTION TRIGGER TRUNCATE UNPIVOT USE ' +
    'VARYING WAITFOR WHILE',
  postgresql:
    'ANALYSE ANALYZE ARRAY ASYMMETRIC BOTH CAST COLLATE CURRENT_ROLE CURRENT_USER DEFERRABLE DO FETCH FOR ' +
    'INITIALLY LATERAL LEADING LOCALTIME LOCALTIMESTAMP OFFSET ONLY PLACING RETURNING SESSION_USER SOME ' +
    'SYMMETRIC TRAILING VARIADIC WINDOW',
  mysql:
    'ACCESSIBLE BEFORE BIGINT BINARY BLOB BOTH CALL CASCADE CHANGE CHAR CHARACTER CONDITION CONTINUE CONVERT ' +
    'CURSOR DATABASE DATABASES DEC DECIMAL DECLARE DELAYED DESCRIBE DIV DOUBLE DUAL EACH ELSEIF ENCLOSED ' +
    'ESCAPED EXIT EXPLAIN FETCH FLOAT FOR FORCE FULLTEXT GENERATED GROUPS HIGH_PRIORITY IF IGNORE INFILE INOUT ' +
    'INT INTEGER INTERVAL ITERATE KEYS KILL LEADING LEAVE LINES LOAD LOCK LONG LOOP MATCH MOD NATURAL NUMERIC ' +
    'OUT OUTFILE PRECISION PROCEDURE PURGE RANGE RANK READ REAL RENAME REPEAT REPLACE REQUIRE RESTRICT RETURN ' +
    'REVOKE RLIKE ROW ROWS SCHEMA SEPARATOR SHOW SMALLINT SPATIAL SQL STARTING STRAIGHT_JOIN TERMINATED ' +
    'TINYINT TRIGGER UNDO UNLOCK UNSIGNED USAGE USE VARCHAR VARYING WHILE WRITE XOR ZEROFILL',
  sqlite:
    'ABORT ACTION AFTER ANALYZE ATTACH AUTOINCREMENT BEFORE BEGIN CASCADE CAST COLLATE COMMIT CONFLICT ' +
    'DATABASE DEFERRABLE DEFERRED DETACH EACH ESCAPE EXCEPT EXCLUSIVE EXPLAIN FAIL FOR GLOB IF IGNORE ' +
    'IMMEDIATE INDEXED INITIALLY INSTEAD ISNULL MATCH NATURAL NO NOTNULL OF OFFSET PLAN PRAGMA QUERY RAISE ' +
    'RECURSIVE REGEXP REINDEX RELEASE RENAME REPLACE RESTRICT ROLLBACK ROW SAVEPOINT TEMP TEMPORARY ' +
    'TRANSACTION TRIGGER VACUUM VIRTUAL WITHOUT',
};

const reservedCache = new Map<DatabaseId, ReadonlySet<string>>();
function reserved(db: DatabaseId): ReadonlySet<string> {
  let set = reservedCache.get(db);
  if (set === undefined) {
    set = new Set(`${COMMON} ${EXTRA[db]}`.split(' '));
    reservedCache.set(db, set);
  }
  return set;
}

/** Oracle 식별자에 `"`가 들었는지(W11). 들었으면 `"`를 뺀 이름을 §7.2 9항(아래 `identifier`)으로 쓴다(design.md §7.4 W11) */
export const oracleNeedsStrip = (db: DatabaseId, name: string): boolean =>
  db === 'oracle' && name.includes('"');

// @MX:ANCHOR: [AUTO] 식별자 따옴표 규칙의 진입점 — generate.ts의 writeTable·columnDefinition·writeComments·foreignKeyClause·writeForeignKey가 모두 이 함수로 이름을 쓴다
// @MX:REASON: 따옴표·예약어·이스케이프 규칙이 골든 출력 41개와 가져오기 왕복(AC-DB-023)의 바이트를 정한다. 규칙을 바꾸면 골든 파일과 왕복 시험이 함께 바뀐다
/** DB 표기의 식별자. 식별자 모양이고 예약어가 아니면 그대로, 아니면 그 DB의 따옴표로 감싼다 */
export function identifier(rawName: string, db: DatabaseId): string {
  // W11: Oracle은 `"`를 뺀 이름을 같은 규칙에 넣는다. 뺀 뒤에는 `"`가 없어 따옴표 안 이스케이프도 일어나지 않는다
  const name = oracleNeedsStrip(db, rawName) ? rawName.replaceAll('"', '') : rawName;
  if (IDENT.test(name) && !reserved(db).has(name.toUpperCase())) return name;
  switch (db) {
    case 'mssql':
      return `[${name.replaceAll(']', ']]')}]`;
    case 'mysql':
      return `\`${name.replaceAll('`', '``')}\``;
    default:
      return `"${name.replaceAll('"', '""')}"`;
  }
}

// @MX:ANCHOR: [AUTO] 문자열 리터럴 이스케이프 규칙의 진입점 — generate.ts의 writeTable·columnDefinition·writeComments가 주석·기본값 글자에 쓴다
// @MX:REASON: 작은따옴표·MySQL 역슬래시·SQL Server N'…' 규칙이 골든 출력 41개와 가져오기 왕복(AC-DB-023)의 바이트를 정한다
/** DB 표기의 문자열. 작은따옴표는 두 번, MySQL은 역슬래시도 두 번, SQL Server는 N'…' */
export function stringLiteral(value: string, db: DatabaseId): string {
  const escaped = (db === 'mysql' ? value.replaceAll('\\', '\\\\') : value).replaceAll("'", "''");
  return db === 'mssql' ? `N'${escaped}'` : `'${escaped}'`;
}

/** 자동 증가 표기(design.md §7.3). SQLite는 단일 INTEGER PK 컬럼 정의에만 쓴다 */
export const AUTO_INCREMENT: Readonly<Record<DatabaseId, string>> = {
  oracle: 'GENERATED BY DEFAULT AS IDENTITY',
  mssql: 'IDENTITY(1,1)',
  postgresql: 'GENERATED BY DEFAULT AS IDENTITY',
  mysql: 'AUTO_INCREMENT',
  sqlite: 'PRIMARY KEY AUTOINCREMENT',
};

// FK 참조 동작 허용 표와 판정 모양 함수는 core `@erd-js/core/dialects`로 옮겼다(SPEC-REL-001 REQ-REL-004, design.md §6).
// DDL 생성기(generate.ts)는 그 표만 읽는다
