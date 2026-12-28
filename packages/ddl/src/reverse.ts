// 물리 타입 글자 → 논리 타입 역대응 (SPEC-DB-001 design.md §8.3 1단계). 내보내기의 W10 판정(§7.4)이 쓰고, 가져오기(M5)가 이어 쓴다.
// 같은 물리 글자에서 같은 논리 타입을 다시 얻으므로 내보내기 → 가져오기 → 내보내기의 두 번째 내보내기도 같은 W10 판정을 받는다.
import { interpretColumnType } from '@erd-js/core/model';
import type { Column, DatabaseId, LogicalType } from '@erd-js/core/model';
import { physicalTypeText } from '@erd-js/core/dialects';

const ORACLE_NUMBER = /^NUMBER\s*\(\s*(\d+)\s*(?:,\s*\d+\s*)?\)$/;
const ORACLE_INTEGERS: Readonly<Record<string, LogicalType>> = {
  '1': 'BOOLEAN',
  '5': 'SMALLINT',
  '10': 'INTEGER',
  '19': 'BIGINT',
};

// @MX:NOTE: [AUTO] DB별 규칙을 별칭(§2.2)보다 먼저 본다. oracle NUMBER(1/5/10/19)는 BOOLEAN/정수, 그 밖 NUMBER(p[,s])는 DECIMAL,
// VARCHAR2(n CHAR|BYTE)는 VARCHAR. mssql bit·(n)varchar(max)·varbinary(max), mysql TINYINT(1). SQLite 친화성 이름 다섯 개는 별칭과 같다
/** 그 DB의 물리 타입 글자가 뜻하는 논리 타입. 어느 논리 타입에도 맞지 않으면 null(원문 타입) */
export function reverseLogicalType(text: string, db: DatabaseId): LogicalType | null {
  const upper = text.trim().replace(/\s+/g, ' ').toUpperCase();
  if (db === 'oracle') {
    const number = ORACLE_NUMBER.exec(upper);
    if (number !== null) {
      return /,/.test(upper) ? 'DECIMAL' : (ORACLE_INTEGERS[number[1] as string] ?? 'DECIMAL');
    }
    if (/^VARCHAR2 ?\( ?\d+ (?:CHAR|BYTE) ?\)$/.test(upper)) return 'VARCHAR';
  } else if (db === 'mssql') {
    if (upper === 'BIT') return 'BOOLEAN';
    if (/^N?VARCHAR ?\( ?MAX ?\)$/.test(upper)) return 'TEXT';
    if (/^VARBINARY ?\( ?MAX ?\)$/.test(upper)) return 'BINARY';
  } else if (db === 'mysql' && /^TINYINT ?\( ?1 ?\)$/.test(upper)) {
    return 'BOOLEAN';
  }
  const interpreted = interpretColumnType({ dataType: text });
  return interpreted.kind === 'logical' ? interpreted.type : null;
}

/** 자동 증가를 쓸 수 있는 정수 논리 타입인지(W10) */
export function isIntegerType(text: string, db: DatabaseId): boolean {
  const type = reverseLogicalType(text, db);
  return type === 'SMALLINT' || type === 'INTEGER' || type === 'BIGINT';
}

/** 가져온 컬럼의 타입 필드(design.md §8.3 2~4단계) */
export type ImportedType = Pick<
  Column,
  'dataType' | 'length' | 'precision' | 'scale' | 'physicalTypes'
>;

// 원문 타입의 단순 `이름(n[,m])` 모양(이름은 식별자 낱말, 낱말 사이 공백 하나)
const RAW_WITH_ARGS = /^([A-Za-z_]\w*(?: [A-Za-z_]\w*)*) *\( *(\d+) *(?:, *(\d+) *)?\)$/;
// oracle VARCHAR2(n CHAR|BYTE) 같은 길이 단위 표기
const LENGTH_UNIT = /\( *(\d+) +(?:CHAR|BYTE) *\)$/i;

// @MX:ANCHOR: [AUTO] 물리 타입 글자 → 가져온 컬럼 타입 필드. 문 해석기(parse.ts)가 컬럼마다 부르고, 왕복(AC-DB-023)과 ERwin식 표본 기대 스키마가 이 결과에 기댄다.
// @MX:REASON: 재정의 기록은 소스 구간 글자와 기본 대응 글자의 바이트 비교다(plan-audit D6). 대소문자·공백을 고쳐 비교하면 serialize(parse(e1))이 e1과 달라진다
/**
 * 논리 타입을 고르고(§8.3 1단계) 그 DB 기본 대응 글자를 원래 글자와 바이트 그대로 비교해, 다르면 그 DB 재정의에 원래 글자를 넣는다(2단계).
 * 어느 논리 타입에도 맞지 않으면 원문 타입이다: 단순 `이름(n[,m])`은 이름과 필드, 아니면 글자 전체(3단계)
 */
export function importType(text: string, db: DatabaseId): ImportedType {
  const logical = reverseLogicalType(text, db);
  if (logical === null) {
    const raw = RAW_WITH_ARGS.exec(text);
    if (raw === null) return { dataType: text };
    const [, name, first, second] = raw as unknown as [string, string, string, string | undefined];
    return second === undefined
      ? { dataType: name, length: Number(first) }
      : { dataType: name, precision: Number(first), scale: Number(second) };
  }
  const interpreted = interpretColumnType({ dataType: text });
  const unit = LENGTH_UNIT.exec(text);
  const args =
    interpreted.kind === 'logical' && interpreted.type === logical
      ? interpreted.args
      : unit === null
        ? {}
        : { length: Number(unit[1]) };
  const fields: ImportedType = { dataType: logical, ...args };
  const column: Column = { id: '', physicalName: '', nullable: true, primaryKey: false, ...fields };
  return physicalTypeText(column, db) === text
    ? fields
    : { ...fields, physicalTypes: { [db]: text } };
}
