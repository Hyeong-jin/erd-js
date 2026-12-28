// 기본값 바꾸기 표와 남는 기본값 목록(SPEC-AGENT-002 REQ-AG2-013~015, design.md §4).
// DDL 내보내기(@erd-js/ddl, M4)와 `erd check`(@erd-js/cli lint.ts의 DEFAULT_UNSUPPORTED)가 이 자료 하나를 읽는다(D4).
// 근거는 공급사 문서 지식이며 실제 DB로 돌려 보지 않았다(research.md §13). 주소는 항목마다 `// source:` 줄에 단다.
// 문자열 값에 한국어 글자를 넣지 않는다(번들의 \u 이스케이프 증가, dialects/index.ts와 같은 규칙).
import { DATABASES } from '../model/data-types.js';
import type { DatabaseId } from '../model/data-types.js';

// @MX:ANCHOR: [AUTO] 기본값 바꾸기 표의 단일 위치 — DDL 내보내기의 W15 바꾸기(M4)와 erd check의 DEFAULT_UNSUPPORTED 판정이 함께 읽는다.
// @MX:REASON: REQ-AG2-015 "표 하나". 두 소비자가 다른 표를 보면 경고 없는 값이 내보내기에서 깨지거나, 바뀌는 값에 경고가 난다.
// 칸 순서는 DATABASES 순서(oracle, mssql, postgresql, mysql, sqlite), null은 "그대로"(원문을 바꾸지 않음).
// 키는 defaultKey로 맞춘 모양(앞뒤 공백 제거, 대문자, 빈 괄호 안 공백 제거)이다.
/** 기본값 바꾸기 표(design.md §4.2): 맞춘 값 → DB별로 쓸 글(null이면 원문 그대로) */
export const DEFAULT_CONVERSIONS: Readonly<Record<string, readonly (string | null)[]>> = {
  // source: Oracle 19c는 NOW()가 없고 SYSTIMESTAMP를 쓴다 https://docs.oracle.com/en/database/oracle/oracle-database/19/sqlrf/SYSTIMESTAMP.html , SQL Server https://learn.microsoft.com/en-us/sql/t-sql/functions/current-timestamp-transact-sql , SQLite는 키워드만 받음 https://www.sqlite.org/lang_createtable.html
  'NOW()': ['SYSTIMESTAMP', 'CURRENT_TIMESTAMP', null, null, 'CURRENT_TIMESTAMP'],
  // source: SYSTIMESTAMP는 Oracle 함수 https://docs.oracle.com/en/database/oracle/oracle-database/19/sqlrf/SYSTIMESTAMP.html , 다른 DB는 표준 CURRENT_TIMESTAMP https://www.postgresql.org/docs/current/functions-datetime.html
  SYSTIMESTAMP: [
    null,
    'CURRENT_TIMESTAMP',
    'CURRENT_TIMESTAMP',
    'CURRENT_TIMESTAMP',
    'CURRENT_TIMESTAMP',
  ],
  // source: GETDATE()는 T-SQL 함수 https://learn.microsoft.com/en-us/sql/t-sql/functions/getdate-transact-sql , MySQL https://dev.mysql.com/doc/refman/8.0/en/date-and-time-functions.html
  'GETDATE()': [
    'SYSTIMESTAMP',
    null,
    'CURRENT_TIMESTAMP',
    'CURRENT_TIMESTAMP',
    'CURRENT_TIMESTAMP',
  ],
  // source: 다섯 DB 모두 받는다 https://docs.oracle.com/en/database/oracle/oracle-database/19/sqlrf/CURRENT_TIMESTAMP.html , https://dev.mysql.com/doc/refman/8.0/en/data-type-defaults.html
  CURRENT_TIMESTAMP: [null, null, null, null, null],
  // source: SQL Server 2022 이하는 CURRENT_DATE가 없음 https://learn.microsoft.com/en-us/sql/t-sql/functions/current-date-transact-sql , MySQL은 리터럴 아닌 기본값을 괄호 식으로 https://dev.mysql.com/doc/refman/8.0/en/data-type-defaults.html
  CURRENT_DATE: [null, 'CAST(GETDATE() AS date)', null, '(CURRENT_DATE)', null],
  // source: Oracle 19c는 SQL BOOLEAN이 없음(기본 대응 NUMBER(1)) https://docs.oracle.com/en/database/oracle/oracle-database/19/sqlrf/Data-Types.html , T-SQL bit는 1/0 https://learn.microsoft.com/en-us/sql/t-sql/data-types/bit-transact-sql
  TRUE: ['1', '1', null, null, null],
  // source: TRUE와 같다 https://learn.microsoft.com/en-us/sql/t-sql/data-types/bit-transact-sql , SQLite 3.23+ TRUE/FALSE https://www.sqlite.org/lang_expr.html
  FALSE: ['0', '0', null, null, null],
  // source: MySQL 8.0.13+ 식 기본값은 괄호로 https://dev.mysql.com/doc/refman/8.0/en/data-type-defaults.html , UUID() https://dev.mysql.com/doc/refman/8.0/en/miscellaneous-functions.html
  'UUID()': [null, null, null, '(UUID())', null],
};

// @MX:NOTE: [AUTO] 남는 기본값(design.md §4.3): 표가 바꾸지 않고 받는 DB 밖에서는 erd check가 경고한다.
// UUID 함수끼리 바꾸지 않는 까닭: 대상 타입이 DB마다 다르다. SYSDATE는 초 단위 DATE라 CURRENT_TIMESTAMP와 뜻이 다르다.
/** 남는 기본값: 맞춘 값 → 그 값을 받는 DB */
export const RESIDUAL_DEFAULTS: Readonly<Record<string, readonly DatabaseId[]>> = {
  // source: Oracle 함수, MySQL은 SYSDATE()로만 있어 괄호 없는 SYSDATE는 이름으로 읽힘 https://docs.oracle.com/en/database/oracle/oracle-database/19/sqlrf/SYSDATE.html , https://dev.mysql.com/doc/refman/8.0/en/date-and-time-functions.html
  SYSDATE: ['oracle'],
  // source: PostgreSQL 13+ https://www.postgresql.org/docs/current/functions-uuid.html
  'GEN_RANDOM_UUID()': ['postgresql'],
  // source: MySQL 함수(표가 mysql에서 (UUID())로 바꾸므로 받는 DB는 없음) https://dev.mysql.com/doc/refman/8.0/en/miscellaneous-functions.html
  'UUID()': [],
  // source: T-SQL https://learn.microsoft.com/en-us/sql/t-sql/functions/newid-transact-sql
  'NEWID()': ['mssql'],
  // source: T-SQL, DEFAULT 제약에서만 https://learn.microsoft.com/en-us/sql/t-sql/functions/newsequentialid-transact-sql
  'NEWSEQUENTIALID()': ['mssql'],
  // source: Oracle https://docs.oracle.com/en/database/oracle/oracle-database/19/sqlrf/SYS_GUID.html
  'SYS_GUID()': ['oracle'],
};

/** 표를 찾는 모양(design.md §4.1): 앞뒤 공백 제거, 대문자, 빈 괄호 안 공백 제거 */
export const defaultKey = (value: string): string =>
  value
    .trim()
    .toUpperCase()
    .replace(/\(\s+\)/g, '()');

/** 대상 DB에서 쓸 기본값 글. 표에 없거나 "그대로" 칸이면 원문 그대로이고 converted는 거짓 */
export function convertDefault(
  value: string,
  db: DatabaseId,
): { text: string; converted: boolean } {
  const cell = DEFAULT_CONVERSIONS[defaultKey(value)]?.[DATABASES.indexOf(db)] ?? null;
  return cell === null ? { text: value, converted: false } : { text: cell, converted: true };
}

/** 남는 기본값이 대상 DB에서 받아지지 않고 표도 바꾸지 않는가(design.md §4.3 residual) */
export function unsupportedDefault(value: string, db: DatabaseId): boolean {
  const accepted = RESIDUAL_DEFAULTS[defaultKey(value)];
  return accepted !== undefined && !accepted.includes(db) && !convertDefault(value, db).converted;
}
