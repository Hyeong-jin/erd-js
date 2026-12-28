// @erd-js/core/dialects — 다섯 DB의 논리→물리 기본 대응표와 물리 타입 글자 유도 (SPEC-DB-001 design.md §1.1·§3, REQ-DB-005),
// FK 참조 동작 허용 표(SPEC-REL-001 REQ-REL-004, design.md §6).
// 대응표는 화면 표시에 필요하므로 core에 두되(결정 12), /model 번들을 키우지 않게 별도 서브패스로 둔다(design.md D-7).
// 모듈 최상위에는 상수와 함수 정의만 둔다. window, document, navigator를 참조하지 않는다 (REQ-CORE-024).
import { DATABASES, interpretColumnType } from '../model/data-types.js';
import type { DatabaseId, LogicalType, TypeArgs } from '../model/data-types.js';
import type { Column } from '../model/types.js';

// 기본값 바꾸기 표와 남는 기본값(SPEC-AGENT-002 design.md §4, REQ-AG2-015)
export {
  convertDefault,
  DEFAULT_CONVERSIONS,
  defaultKey,
  RESIDUAL_DEFAULTS,
  unsupportedDefault,
} from './defaults.js';

/** DB 표시 이름(영어 고유명사, design.md §6.4) */
export const DATABASE_NAMES: Readonly<Record<DatabaseId, string>> = {
  oracle: 'Oracle',
  mssql: 'SQL Server',
  postgresql: 'PostgreSQL',
  mysql: 'MySQL',
  sqlite: 'SQLite',
};

// @MX:NOTE: [AUTO] 기본 대응표 단일 위치(design.md §3.1, plan.md B-11). 칸 순서는 DATABASES 순서(oracle, mssql, postgresql, mysql, sqlite)다.
// Oracle 기준 19c(결정 15: BOOLEAN → NUMBER(1), TIME → DATE, JSON → CLOB), MSSQL VARCHAR → varchar(결정 16, 유니코드는 NVARCHAR 논리 타입).
// 칸 표기: `이름?` 길이가 있으면 `(n)`을 붙임 / `이름!X` 길이 필수, 없으면 X가 빈 글자면 이름만, 아니면 `이름(X)`(§3.3 대체 글자) /
// `이름#` DECIMAL 인자 `(p)`·`(p,s)` / `A/B` 길이가 있으면 `A(n)`, 없으면 B / 그 밖은 글자 그대로.
// 한국어 글자를 넣지 않는다(번들의 \u 이스케이프 증가, research.md §9)
const TABLE: Readonly<Record<LogicalType, string>> = {
  CHAR: 'CHAR?,char?,char?,CHAR?,TEXT',
  NCHAR: 'NCHAR?,nchar?,char?,NCHAR?,TEXT',
  VARCHAR: 'VARCHAR2!4000,varchar!max,varchar!,VARCHAR!255,TEXT',
  NVARCHAR: 'NVARCHAR2!2000,nvarchar!max,varchar!,NVARCHAR!255,TEXT',
  TEXT: 'CLOB,varchar(max),text,LONGTEXT,TEXT',
  SMALLINT: 'NUMBER(5),smallint,smallint,SMALLINT,INTEGER',
  INTEGER: 'NUMBER(10),int,integer,INT,INTEGER',
  BIGINT: 'NUMBER(19),bigint,bigint,BIGINT,INTEGER',
  DECIMAL: 'NUMBER#,decimal#,numeric#,DECIMAL#,NUMERIC',
  FLOAT: 'BINARY_DOUBLE,float,double precision,DOUBLE,REAL',
  BOOLEAN: 'NUMBER(1),bit,boolean,TINYINT(1),INTEGER',
  DATE: 'DATE,date,date,DATE,TEXT',
  TIME: 'DATE,time,time,TIME,TEXT',
  TIMESTAMP: 'TIMESTAMP?,datetime2?,timestamp?,DATETIME?,TEXT',
  BINARY: 'RAW/BLOB,varbinary/varbinary(max),bytea,VARBINARY/LONGBLOB,BLOB',
  UUID: 'RAW(16),uniqueidentifier,uuid,CHAR(36),TEXT',
  JSON: 'CLOB,nvarchar(max),jsonb,JSON,TEXT',
};

/** 한 DB의 인자 상한(design.md §3.3). 기본 대응으로 쓴 글자에만 적용한다(재정의·원문 타입은 받은 그대로) */
export interface TypeLimits {
  /** 논리 타입별 길이 상한. 없는 논리 타입은 상한을 두지 않는다 */
  readonly length: Readonly<Partial<Record<LogicalType, number>>>;
  /** DECIMAL 정밀도 상한 */
  readonly precision: number;
  /** DECIMAL 소수 자릿수 범위 [최소, 최대] */
  readonly scale: readonly [number, number];
  /** 소수 자릿수가 정밀도보다 클 수 없는지 */
  readonly scaleUpToPrecision: boolean;
  /** TIMESTAMP 소수 초 자릿수 상한 */
  readonly fraction: number;
}

// @MX:NOTE: [AUTO] DB별 인자 상한(design.md §3.3, research.md §11). DDL 내보내기 W2 경고만 쓰고 화면 표시는 값을 그대로 보인다.
// 길이 상한은 §3.3이 적은 것뿐이다(oracle VARCHAR2, mssql varchar·nvarchar, postgresql varchar — NVARCHAR도 varchar로 나간다).
// SQLite는 인자를 쓰지 않으므로 칸이 없다
export const TYPE_LIMITS: Readonly<Partial<Record<DatabaseId, TypeLimits>>> = {
  oracle: {
    length: { VARCHAR: 4000 },
    precision: 38,
    scale: [-84, 127],
    scaleUpToPrecision: false,
    fraction: 9,
  },
  mssql: {
    length: { VARCHAR: 8000, NVARCHAR: 4000 },
    precision: 38,
    scale: [0, 38],
    scaleUpToPrecision: true,
    fraction: 7,
  },
  postgresql: {
    length: { VARCHAR: 10_485_760, NVARCHAR: 10_485_760 },
    precision: 1000,
    scale: [-1000, 1000],
    scaleUpToPrecision: false,
    fraction: 6,
  },
  mysql: { length: {}, precision: 65, scale: [0, 30], scaleUpToPrecision: true, fraction: 6 },
};

// @MX:ANCHOR: [AUTO] 물리 타입 글자 유도 — 그리기 표시·툴팁·접근성 문구, UI 재정의 입력칸 자리표시, DDL 내보내기와 가져오기 비교가 부른다.
// @MX:REASON: REQ-DB-005 유도 순서(재정의 → 기본 대응 → 원문 + 필드 인자)의 유일한 구현이다. 바꾸면 화면 글자와 DDL 출력이 함께 바뀐다
/** 컬럼을 한 DB에서 쓸 때의 완전한 물리 타입 글자. 결과는 계산값이며 모델에 쓰지 않는다(REQ-DB-002) */
export function physicalTypeText(column: Column, db: DatabaseId): string {
  const override = column.physicalTypes?.[db];
  if (override !== undefined) return override;
  const t = interpretColumnType(column);
  if (t.kind === 'raw') return t.text + fieldArgsText(t.args);
  return fromCell(TABLE[t.type].split(',')[DATABASES.indexOf(db)] as string, t.args);
}

function fromCell(cell: string, { length: n, precision: p, scale: s }: TypeArgs): string {
  const len = n === undefined ? '' : `(${n})`;
  const tail = cell.at(-1);
  if (tail === '?') return cell.slice(0, -1) + len;
  if (tail === '#') {
    const base = cell.slice(0, -1);
    return p === undefined ? base : `${base}(${p}${s === undefined ? '' : `,${s}`})`;
  }
  const slash = cell.indexOf('/');
  if (slash >= 0) return n === undefined ? cell.slice(slash + 1) : cell.slice(0, slash) + len;
  const bang = cell.indexOf('!');
  if (bang >= 0) {
    const name = cell.slice(0, bang);
    const fallback = cell.slice(bang + 1);
    return n !== undefined ? name + len : fallback === '' ? name : `${name}(${fallback})`;
  }
  return cell;
}

/** 원문 타입에 붙이는 필드 인자: 길이 → (n), 아니면 정밀도·소수 자릿수 → (p,s), 정밀도만 → (p), 그 밖은 없음(spec.md §2) */
function fieldArgsText({ length, precision, scale }: TypeArgs): string {
  if (length !== undefined) return `(${length})`;
  if (precision === undefined) return '';
  return scale === undefined ? `(${precision})` : `(${precision},${scale})`;
}

/** 표준 참조 동작 다섯. 대상이 지정 안 함(또는 다섯 밖)일 때의 허용 목록이고 속성 패널 선택 목록의 순서다(SPEC-REL-001 design.md §5·§6) */
export const STANDARD_ACTIONS: readonly string[] = [
  'NO ACTION',
  'RESTRICT',
  'CASCADE',
  'SET NULL',
  'SET DEFAULT',
];

// @MX:ANCHOR: [AUTO] FK 참조 동작 허용 표의 단일 위치(SPEC-REL-001 REQ-REL-004, design.md §6) — 검증 경고(validate.ts REL_ACTION_UNSUPPORTED),
// 속성 패널 선택 목록(ui/inspector.ts), DDL 생성기(@erd-js/ddl generate.ts W14)가 이 표만 읽는다.
// @MX:REASON: 표를 바꾸면 세 곳의 결과(경고, 비활성 항목, 내보낸 ON DELETE·ON UPDATE)가 함께 바뀐다(AC-REL-004 DB × 동작 일치 시험).
// 표에 없는 값은 모델에 그대로 남는다. oracle은 ON DELETE CASCADE·SET NULL만 받고 ON UPDATE는 없다(W4·W5는 DDL 생성기가 먼저 처리).
// 확인 필요: 실제 DB 실행 미검증 — mysql(InnoDB)은 SET DEFAULT를, mssql은 RESTRICT를 거부한다는 문서 지식으로 정했다(P0 E3에서 옮김)
export const REFERENTIAL_ACTIONS: Readonly<Record<DatabaseId, readonly string[]>> = {
  oracle: ['CASCADE', 'SET NULL'],
  mssql: ['NO ACTION', 'CASCADE', 'SET NULL', 'SET DEFAULT'],
  postgresql: ['NO ACTION', 'RESTRICT', 'CASCADE', 'SET NULL', 'SET DEFAULT'],
  mysql: ['NO ACTION', 'RESTRICT', 'CASCADE', 'SET NULL'],
  sqlite: ['NO ACTION', 'RESTRICT', 'CASCADE', 'SET NULL', 'SET DEFAULT'],
};

// @MX:ANCHOR: [AUTO] 참조 동작 비교 모양의 단일 정의 — actionSupported(이 파일), 검증 경고 REL_SET_NULL_NOT_NULL(validate.ts),
// DDL 생성기의 동작 판정(@erd-js/ddl generate.ts)이 함께 부른다.
// @MX:REASON: 세 곳이 다른 모양으로 비교하면 같은 값이 경고·비활성 항목·내보내기에서 서로 다르게 판정된다(AC-REL-004).
/** 참조 동작 판정용 모양: 앞뒤 공백 제거, 공백 묶음을 하나로, 대문자 */
export const normalizeAction = (value: string): string =>
  value.trim().replace(/\s+/g, ' ').toUpperCase();

/** 대상 DB가 받는 참조 동작인가. 대상이 없으면(null) 표준 다섯 동작으로 판정한다 */
export const actionSupported = (target: DatabaseId | null, value: string): boolean =>
  (target === null ? STANDARD_ACTIONS : REFERENTIAL_ACTIONS[target]).includes(
    normalizeAction(value),
  );

// @MX:NOTE: [AUTO] DB 식별자 이름 길이 한도(SPEC-REL-001 design.md §5·§8.2) — 검증 경고 REL_CONSTRAINT_LENGTH와 DDL 합성 UNIQUE 이름(결정 D5)이
// 같은 표를 쓴다. 공급사 문서 지식이며 실제 DB에서 확인하지 않았다(research.md §6). sqlite는 한도를 두지 않는다
/** 식별자 길이 한도와 단위. bytes = UTF-8 바이트, chars = 코드 포인트 */
export const NAME_LIMITS: Readonly<
  Partial<Record<DatabaseId, { readonly max: number; readonly unit: 'bytes' | 'chars' }>>
> = {
  oracle: { max: 128, unit: 'bytes' }, // 19c (SPEC-DB-001 결정 15)
  postgresql: { max: 63, unit: 'bytes' },
  mysql: { max: 64, unit: 'chars' },
  mssql: { max: 128, unit: 'chars' },
};

// @MX:NOTE: [AUTO] 이름 길이 측정의 단일 정의 — 검증 경고 REL_CONSTRAINT_LENGTH(validate.ts)와 합성 UNIQUE 이름의 한도 판정·자르기
// (@erd-js/ddl unique-name.ts 두 곳)가 함께 부른다(호출 셋, 파일당 ANCHOR 한도 3이라 NOTE로 둠). 경고와 DDL이 다른 단위로 재면
// 경고 없는 이름이 내보내기에서 잘리거나 그 반대가 된다. mssql은 코드 포인트로 세며 UTF-16 단위와 다를 수 있다.
/** 한도 단위로 잰 이름 길이 */
export function nameLength(name: string, unit: 'bytes' | 'chars'): number {
  let length = 0;
  for (const ch of name) {
    const cp = ch.codePointAt(0) as number;
    length += unit === 'chars' ? 1 : cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
  }
  return length;
}

/**
 * 관계 제약 이름의 겹침 범위가 자식 테이블인 DB(SPEC-REL-001 design.md §5). 나머지 DB와 지정 안 함은 스키마 전체다.
 * 검증 경고 REL_CONSTRAINT_DUPLICATE와 붙여넣기의 제약 이름 바꾸기(REQ-REL-024)가 같은 범위를 쓴다
 */
export const TABLE_SCOPED_NAMES: readonly DatabaseId[] = ['postgresql', 'sqlite'];
