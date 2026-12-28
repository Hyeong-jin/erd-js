// 논리 타입 어휘와 해석 (SPEC-DB-001 design.md §2, REQ-DB-001·003·012).
// 저장 타입(`Column.dataType`)은 받은 그대로 두고, 읽을 때만 논리 타입과 인자로 해석한다. 해석 결과는 모델에 쓰지 않는다(REQ-DB-002).
// 모듈 최상위에는 상수와 함수 정의만 둔다. window, document, navigator를 참조하지 않는다 (REQ-CORE-024).
// dialects도 이 모듈을 import한다(순환). 양쪽 모두 함수 안에서만 상대를 부르므로 모듈 평가 차례와 상관없다
import { physicalTypeText } from '../dialects/index.js';
import type { Column, Schema } from './types.js';

// @MX:NOTE: [AUTO] 닫힌 어휘 17개(design.md §2.1, 결정 10·16) — ERwin r8 기본 목록 중 다섯 DB가 모두 표현하는 것과 UUID·JSON.
// 순서는 표 순서이며 UI 논리 타입 선택기의 목록 순서다. 값을 더하거나 빼면 dialects 대응표와 FK 타입 같음이 함께 바뀐다
export const LOGICAL_TYPES = [
  'CHAR',
  'NCHAR',
  'VARCHAR',
  'NVARCHAR',
  'TEXT',
  'SMALLINT',
  'INTEGER',
  'BIGINT',
  'DECIMAL',
  'FLOAT',
  'BOOLEAN',
  'DATE',
  'TIME',
  'TIMESTAMP',
  'BINARY',
  'UUID',
  'JSON',
] as const;

export type LogicalType = (typeof LOGICAL_TYPES)[number];

/** 지원 대상 DB 다섯 개(REQ-DB-003). 이 밖의 값은 읽고 보존하지만 지정 안 함으로 본다(REQ-DB-009) */
export const DATABASES = ['oracle', 'mssql', 'postgresql', 'mysql', 'sqlite'] as const;

export type DatabaseId = (typeof DATABASES)[number];

export function isDatabaseId(value: unknown): value is DatabaseId {
  return (DATABASES as readonly unknown[]).includes(value);
}

// design.md §2.2 별칭. 키는 대문자·낱말 사이 공백 하나로 정규화한 이름이다
const ALIASES: Readonly<Record<string, LogicalType>> = {
  CHARACTER: 'CHAR',
  'NATIONAL CHAR': 'NCHAR',
  'NATIONAL CHARACTER': 'NCHAR',
  'CHARACTER VARYING': 'VARCHAR',
  VARCHAR2: 'VARCHAR',
  'NATIONAL VARCHAR': 'NVARCHAR',
  NVARCHAR2: 'NVARCHAR',
  CLOB: 'TEXT',
  LONGTEXT: 'TEXT',
  MEDIUMTEXT: 'TEXT',
  'LONG TEXT': 'TEXT',
  INT2: 'SMALLINT',
  INT: 'INTEGER',
  INT4: 'INTEGER',
  INT8: 'BIGINT',
  NUMERIC: 'DECIMAL',
  NUMBER: 'DECIMAL',
  DOUBLE: 'FLOAT',
  'DOUBLE PRECISION': 'FLOAT',
  FLOAT8: 'FLOAT',
  REAL: 'FLOAT',
  BINARY_DOUBLE: 'FLOAT',
  BOOL: 'BOOLEAN',
  DATETIME: 'TIMESTAMP',
  DATETIME2: 'TIMESTAMP',
  VARBINARY: 'BINARY',
  BLOB: 'BINARY',
  LONGBLOB: 'BINARY',
  BYTEA: 'BINARY',
  RAW: 'BINARY',
  'LARGE BINARY': 'BINARY',
  UNIQUEIDENTIFIER: 'UUID',
  JSONB: 'JSON',
};

/** 해석에 쓰는 길이·정밀도·소수 자릿수. 없는 값은 키가 없다 */
export interface TypeArgs {
  length?: number;
  precision?: number;
  scale?: number;
}

/** 해석 결과. 논리 타입이면 유효 인자, 원문 타입이면 저장 문자열 전체와 필드 인자다(design.md §2.3) */
export type InterpretedType =
  | { kind: 'logical'; type: LogicalType; args: TypeArgs }
  | { kind: 'raw'; text: string; args: TypeArgs };

type TypeFields = Pick<Column, 'dataType' | 'length' | 'precision' | 'scale'>;

// 맨 끝의 `( 정수 [, 정수] )` 하나만 문자열 인자로 본다. 다른 괄호 모양(`(100 CHAR)`, `(max)`)이면 전체가 타입 이름이다
const TRAILING_ARGS = /^(.*?)\s*\(\s*(\d+)\s*(?:,\s*(\d+)\s*)?\)$/s;

// @MX:ANCHOR: [AUTO] 저장 타입 해석 — 공용 타입 같음(검사·관계 만들기), dialects 물리 타입 글자, 그리기 표시, UI 선택기, DDL 내보내기·가져오기가 부른다.
// @MX:REASON: REQ-DB-001 해석 규칙(design.md §2.3)의 유일한 구현이다. 규칙을 바꾸면 화면 표시·FK 판정·DDL 출력이 함께 바뀐다. 타입 연쇄 시작 판정은 이 함수를 쓰지 않는다(저장 필드 비교, design.md §2.4)
export function interpretColumnType(column: TypeFields): InterpretedType {
  const trimmed = column.dataType.trim();
  const match = TRAILING_ARGS.exec(trimmed);
  const name = (match === null ? trimmed : (match[1] as string)).replace(/\s+/g, ' ').toUpperCase();
  // 자기 속성만 본다: 저장 타입 `constructor`·`toString` 같은 글자가 프로토타입 값을 집지 않게 한다
  const type = (LOGICAL_TYPES as readonly string[]).includes(name)
    ? (name as LogicalType)
    : Object.hasOwn(ALIASES, name)
      ? ALIASES[name]
      : undefined;
  if (type === undefined) {
    return { kind: 'raw', text: column.dataType, args: fieldArgs(column) };
  }
  // 문자열 인자: 둘이면 정밀도·소수 자릿수, 하나면 DECIMAL은 정밀도, 그 밖에는 길이
  const first = match === null ? undefined : Number(match[2]);
  const second = match?.[3] === undefined ? undefined : Number(match[3]);
  const fromText: TypeArgs =
    first === undefined
      ? {}
      : second !== undefined
        ? { precision: first, scale: second }
        : type === 'DECIMAL'
          ? { precision: first }
          : { length: first };
  const length = column.length ?? fromText.length;
  // DECIMAL에 정밀도 없이 길이만 있으면 길이를 정밀도로 쓴다(design.md §2.3 규칙 3)
  const precision =
    column.precision ?? fromText.precision ?? (type === 'DECIMAL' ? length : undefined);
  const scale = column.scale ?? fromText.scale;
  return { kind: 'logical', type, args: compact({ length, precision, scale }) };
}

/** 컬럼의 length·precision·scale 필드에서만 만든 인자(spec.md §2 "필드 인자"의 값) */
function fieldArgs(column: TypeFields): TypeArgs {
  return compact({ length: column.length, precision: column.precision, scale: column.scale });
}

function compact(args: { [K in keyof TypeArgs]-?: number | undefined }): TypeArgs {
  const out: TypeArgs = {};
  if (args.length !== undefined) out.length = args.length;
  if (args.precision !== undefined) out.precision = args.precision;
  if (args.scale !== undefined) out.scale = args.scale;
  return out;
}

// @MX:ANCHOR: [AUTO] 공용 타입 같음 판정 — 불러오기 검사의 FK 타입 확인(validate.ts)과 관계 만들기의 기존 컬럼 확인(relationship-columns.ts)이 부른다.
// @MX:REASON: REQ-DB-012의 유일한 구현이다. 두 소비자가 이 함수 하나를 써야 판정이 어긋나지 않는다. 지원 DB 재정의는 '재정의 ?? 기본 대응'을
// 정규화해 비교한다(앞뒤·연속 공백, 괄호·쉼표 옆 공백, 대소문자 무시, SPEC-AGENT-002 REQ-AG2-001). 타입 연쇄 시작(handlers.ts)은 이 함수를 쓰지 않는다(REQ-CORE-015 유지)
export function sameColumnType(
  a: TypeFields & Pick<Column, 'physicalTypes'>,
  b: TypeFields & Pick<Column, 'physicalTypes'>,
): boolean {
  const x = interpretColumnType(a);
  const y = interpretColumnType(b);
  const keyX = x.kind === 'logical' ? x.type : `raw:${x.text}`;
  const keyY = y.kind === 'logical' ? y.type : `raw:${y.text}`;
  return (
    keyX === keyY &&
    x.args.length === y.args.length &&
    x.args.precision === y.args.precision &&
    x.args.scale === y.args.scale &&
    sameOverrides(a, b)
  );
}

/**
 * 두 쪽 재정의 키 합집합의 각 키가 같은지(SPEC-AGENT-002 design.md §2.2). 없음 = 빈 묶음.
 * 지원 DB 키는 유효 글자(재정의, 없으면 기본 대응)를 정규화해 비교하고, 모르는 DB 키는 두 쪽에 있고 글자가 정확히 같아야 한다.
 * 논리 타입과 인자가 같을 때만 불리므로, 기본 대응과 대소문자·공백만 다른 재정의는 재정의 없음과 같다
 */
function sameOverrides(
  a: TypeFields & Pick<Column, 'physicalTypes'>,
  b: TypeFields & Pick<Column, 'physicalTypes'>,
): boolean {
  const x = a.physicalTypes ?? {};
  const y = b.physicalTypes ?? {};
  const keys = new Set([...Object.keys(x), ...Object.keys(y)]);
  for (const k of keys) {
    // physicalTypeText는 재정의와 타입 필드만 읽는다(dialects/index.ts)
    const same = isDatabaseId(k)
      ? normType(physicalTypeText(a as Column, k)) === normType(physicalTypeText(b as Column, k))
      : Object.hasOwn(x, k) && Object.hasOwn(y, k) && x[k] === y[k];
    if (!same) return false;
  }
  return true;
}

/** 앞뒤 공백 지움, 연속 공백은 하나로, 괄호·쉼표 옆 공백 지움, 대문자로(design.md §2.2 `norm`) */
function normType(text: string): string {
  return text
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/ ?([(),]) ?/g, '$1')
    .toUpperCase();
}

// @MX:NOTE: [AUTO] 빈 재정의 묶음(`physicalTypes: {}`)은 재정의 없음과 같다(REQ-DB-007, design.md §5.1). 저장소에 들어가는 두 경로가
// 이 함수를 쓴다: 읽기·생성·외부 교체는 normalizeSchema, 편집 명령은 context.ts sanitized(). 바뀐 것이 없으면 같은 스키마 객체를 돌려준다
export function dropEmptyPhysicalTypes(schema: Schema): Schema {
  let changed = false;
  const tables = schema.tables.map((table) => {
    if (!table.columns.some(isEmptyBundle)) return table;
    changed = true;
    return {
      ...table,
      columns: table.columns.map((column) => {
        if (!isEmptyBundle(column)) return column;
        const rest = { ...column };
        delete rest.physicalTypes;
        return rest;
      }),
    };
  });
  return changed ? { ...schema, tables } : schema;
}

function isEmptyBundle(column: Column): boolean {
  return column.physicalTypes !== undefined && Object.keys(column.physicalTypes).length === 0;
}
