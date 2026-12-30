// DDL 생성기 (SPEC-DB-001 REQ-DB-020·021, design.md §7.2~§7.4). 외부 SQL 라이브러리 없이 손으로 쓴다(결정 11).
// 스키마를 고치지 않고 읽기만 한다. 같은 스키마와 DB는 늘 같은 텍스트가 된다(모델 배열 순서와 고정 규칙만 따른다).
import { interpretColumnType } from '@erd-js/core/model';
import type { Column, DatabaseId, Relationship, Schema, Table } from '@erd-js/core/model';
import {
  DATABASE_NAMES,
  REFERENTIAL_ACTIONS,
  TYPE_LIMITS,
  convertDefault,
  normalizeAction,
  physicalTypeText,
} from '@erd-js/core/dialects';
import { AUTO_INCREMENT, identifier, oracleNeedsStrip, stringLiteral } from './dialect.js';
import { isIntegerType } from './reverse.js';
import { uniqueNameForms, writtenName } from './unique-name.js';

/** 경고 하나. key = [요소가 속한 테이블 순번(관계는 테이블 뒤), 요소 순위(테이블 0, 컬럼 1+, 색인 그 뒤), W 번호] */
interface Warning {
  readonly key: readonly [number, number, number];
  readonly text: string;
}

/** lines의 glue가 참이면 앞 문과 빈 줄 없이 잇는다(합성 UNIQUE 바로 뒤의 FK 문, SPEC-REL-001 design.md §8.2) */
type Item =
  { readonly warning: Warning } | { readonly lines: readonly string[]; readonly glue?: boolean };

const INDEX_RANK = 1_000_000;

/** 경고 줄의 요소 이름. 제어 문자(줄바꿈 등)는 공백으로 바꿔 주석 한 줄을 벗어나지 않게 한다 */
const label = (text: string): string => text.replace(/\p{Cc}+/gu, ' ');

const compareKey = (a: Warning, b: Warning): number =>
  a.key[0] - b.key[0] || a.key[1] - b.key[1] || a.key[2] - b.key[2];

// @MX:ANCHOR: [AUTO] DDL 생성기 진입점 — 어댑터 다섯 개(adapter.ts)와 확장 어댑터(extend.ts)의 serialize, 골든·경고 기대 출력 시험, 가져오기 왕복 시험(M5)이 부른다.
// @MX:REASON: REQ-DB-020·021의 유일한 구현이다. 문 순서·빈 줄·경고 줄 배치 규칙을 바꾸면 골든 파일 41개의 바이트와 AC-DB-023 왕복 비교가 함께 바뀐다
/**
 * 확장 배관(`@erd-js/ddl/extend`, SPEC-PLUGIN-001 design.md §8). 확장 실행·순서·검사는 extend.ts가 미리 끝내고 결과만 넘긴다.
 * 넘기지 않으면 지금 경로 그대로다(골든 41개)
 */
export interface DdlHooks {
  /** 머리 줄 다음 첫 테이블 앞 문장(차례대로) */
  readonly before: readonly string[];
  /** 마지막 문장 다음 문장(차례대로) */
  readonly after: readonly string[];
  /** `-- erd-js: ` 뒤에 올 경고 글. 머리 줄 다음 첫 문 바로 앞(문이 없으면 마지막 줄) */
  readonly notes: readonly string[];
  /** 바꾼 물리 타입 글과 그 타입을 낸 플러그인 id(id 차례, 첫 것이 쓰임). 둘 이상이면 경고 줄 하나 */
  columnType(
    table: Table,
    column: Column,
  ): { readonly text: string; readonly by: readonly string[] } | undefined;
  /** 컬럼 정의 끝에 덧붙일 제약 */
  columnConstraints(table: Table, column: Column): readonly string[];
}

/** 스키마를 한 DB의 DDL 텍스트로 쓴다. 스키마의 대상(`target`)은 보지 않는다(design.md §7.1) */
export function generateDdl(input: Schema, db: DatabaseId, hooks?: DdlHooks): string {
  const items: Item[] = [];
  // 컬럼 쌍 없는 관계(다대다, 논리 관계)는 외래 키로 쓸 수 없다: 빼고 경고(W16)만 남긴다
  const bare = input.relationships.filter((r) => r.parentColumnIds.length === 0);
  const schema =
    bare.length === 0
      ? input
      : {
          ...input,
          relationships: input.relationships.filter((r) => r.parentColumnIds.length > 0),
        };
  const nameOf = (id: string): string => input.tables.find((t) => t.id === id)?.physicalName ?? id;
  bare.forEach((r, i) =>
    warn(
      items,
      [input.tables.length + input.relationships.length, i, 16],
      `relationship ${nameOf(r.parentTableId)} - ${nameOf(r.childTableId)}`,
      'no column pairs (many-to-many or logical); FOREIGN KEY omitted',
    ),
  );
  const tables = schema.tables;
  const uniques = planUniques(schema, db);
  hooks?.notes.forEach((text, i) =>
    items.push({ warning: { key: [-1, 0, i], text: `-- erd-js: ${label(text)}` } }),
  );
  hooks?.before.forEach((sql) => items.push({ lines: [sql] }));
  tables.forEach((table, ti) => writeTable(items, schema, table, ti, db, uniques, hooks));
  if (db !== 'sqlite') {
    schema.relationships.forEach((rel, ri) =>
      writeForeignKey(items, tables, rel, tables.length + ri, db, uniques.get(rel)),
    );
  }
  hooks?.after.forEach((sql) => items.push({ lines: [sql] }));
  return assemble(items, db);
}

/** 묶음 하나에 쓰는 합성 UNIQUE */
interface SyntheticUnique {
  readonly name: string;
  /** UNIQUE 컬럼 목록(쓰기 규칙을 거친 이름, 정렬 순서 F) */
  readonly columns: readonly string[];
  /** MSSQL에서 NULL 허용 FK 컬럼이 있으면 IS NOT NULL 필터 고유 인덱스 */
  readonly filtered: boolean;
}

// @MX:NOTE: [AUTO] 1:1 합성 UNIQUE 계획(SPEC-REL-001 REQ-REL-025, 결정 D2·D5, design.md §8.2). 관계를 (자식 테이블, FK 컬럼 집합)으로 묶고
// (카디널리티는 묶는 데 쓰지 않는다), 묶음 안에 자식 카디널리티 one·zeroOrOne이 있고 FK 컬럼 집합이 자식 PK·고유 인덱스·unique 컬럼 하나와
// 같지 않으면 묶음의 첫 관계 FK 문 앞에 하나 쓴다. 이름은 기본 꼴이 한도 안이고 스키마 전체의 다른 이름(다른 합성 UNIQUE의 기본 꼴, 모든 인덱스
// 이름, 모든 관계 제약 이름, 테이블 물리명 — 모두 쓰기 규칙을 거친 이름, 대소문자 무시)과 겹치지 않으면 기본 꼴, 아니면 해시 꼴.
// 모델의 unique 플래그·인덱스는 바꾸지 않는다(결정 D2). 결과 키는 묶음의 첫 관계
function planUniques(schema: Schema, db: DatabaseId): Map<Relationship, SyntheticUnique> {
  const groups = new Map<
    string,
    { first: Relationship; child: Table; ids: string[]; one: boolean }
  >();
  for (const rel of schema.relationships) {
    const child = schema.tables.find((t) => t.id === rel.childTableId);
    if (child === undefined) continue;
    const ids = [...new Set(rel.childColumnIds)].sort();
    const key = JSON.stringify([child.id, ids]);
    const group = groups.get(key) ?? { first: rel, child, ids, one: false };
    group.one ||= rel.childCardinality === 'one' || rel.childCardinality === 'zeroOrOne';
    groups.set(key, group);
  }
  const same = (a: readonly string[], b: readonly string[]): boolean =>
    a.length === b.length && b.every((id) => a.includes(id));
  const planned = [...groups.values()].flatMap(({ first, child, ids, one }) => {
    const keys = child.columns.filter((c) => c.primaryKey).map((c) => c.id);
    const covered =
      same([...new Set(keys)], ids) ||
      (child.indexes ?? []).some(
        (ix) => ix.unique === true && same([...new Set(ix.columnIds)], ids),
      ) ||
      (ids.length === 1 && child.columns.find((c) => c.id === ids[0])?.unique === true);
    if (!one || covered) return [];
    const forms = uniqueNameForms(
      db,
      writtenName(db, child.physicalName),
      ids.map((id) => writtenName(db, columnName(child, id))),
    );
    const nullable = ids.some((id) => child.columns.find((c) => c.id === id)?.nullable === true);
    return [{ first, forms, filtered: db === 'mssql' && nullable }];
  });
  const count = new Map<string, number>();
  const take = (name: string | undefined): void => {
    if (name === undefined) return;
    const key = writtenName(db, name).toLowerCase();
    count.set(key, (count.get(key) ?? 0) + 1);
  };
  for (const t of schema.tables) {
    take(t.physicalName);
    for (const ix of t.indexes ?? []) take(ix.name);
  }
  for (const rel of schema.relationships) take(rel.constraintName);
  for (const p of planned) take(p.forms.base);
  return new Map(
    planned.map(({ first, forms, filtered }) => [
      first,
      {
        name: forms.fits && count.get(forms.base.toLowerCase()) === 1 ? forms.base : forms.hashed,
        columns: forms.sorted,
        filtered,
      },
    ]),
  );
}

// @MX:NOTE: [AUTO] 경고 줄 배치 규칙(design.md §7.4, plan-audit R1·O1, O4 결정): 경고는 빈 줄 없이 다음에 출력되는 문 바로 앞에 붙고,
// 뒤에 문이 없으면 마지막 문 끝 줄 바로 다음(파일 마지막 줄)이다. 한 자리의 경고는 테이블 → 그 테이블 컬럼 → 그 테이블 색인 순(같은 요소 안 W 번호 순).
// 경고 줄을 지우면 경고가 없을 때와 같은 빈 줄 수가 된다(AC-DB-023 비교 조건)
function assemble(items: readonly Item[], db: DatabaseId): string {
  const out: string[] = [`-- erd-js ddl: ${db}`];
  let pending: Warning[] = [];
  const flush = (): string[] => {
    const lines = pending.sort(compareKey).map((w) => w.text);
    pending = [];
    return lines;
  };
  for (const item of items) {
    if ('warning' in item) pending.push(item.warning);
    else out.push(...(item.glue === true ? [] : ['']), ...flush(), ...item.lines);
  }
  out.push(...flush());
  return `${out.join('\n')}\n`;
}

function warn(
  items: Item[],
  key: readonly [number, number, number],
  element: string,
  reason: string,
): void {
  items.push({ warning: { key, text: `-- erd-js: ${label(element)} — ${reason}` } });
}

/** 컬럼마다 쓰기 전에 정한 값 */
interface ColumnPlan {
  readonly column: Column;
  readonly type: string;
  auto: boolean;
  omitDefault: boolean;
  /** DEFAULT 뒤에 쓸 글(바꾸기 표를 거친 값, SPEC-AGENT-002 design.md §4.5) */
  defaultText?: string;
}

function writeTable(
  items: Item[],
  schema: Schema,
  table: Table,
  ti: number,
  db: DatabaseId,
  uniques: ReadonlyMap<Relationship, SyntheticUnique>,
  hooks: DdlHooks | undefined,
): void {
  const tableName = identifier(table.physicalName, db);
  const tableLabel = `table ${table.physicalName}`;
  if (table.columns.length === 0) {
    warn(items, [ti, 0, 12], tableLabel, 'table has no columns; CREATE TABLE omitted');
    return;
  }
  if (oracleNeedsStrip(db, table.physicalName)) {
    warn(items, [ti, 0, 11], tableLabel, `Oracle identifiers cannot contain '"'; removed`);
  }
  const columnLabel = (c: Column): string => `column ${table.physicalName}.${c.physicalName}`;
  const plans: ColumnPlan[] = table.columns.map((column, ci) => {
    // 확장이 바꾼 타입은 받은 글자라 W1~W3을 달지 않는다. 둘 이상이 바꾸면 경고 하나(SPEC-PLUGIN-001 design.md §8)
    const hooked = hooks?.columnType(table, column);
    const type = hooked?.text ?? physicalTypeText(column, db);
    if (hooked === undefined)
      typeWarnings(items, column, type, [ti, 1 + ci], columnLabel(column), db);
    else if (hooked.by.length > 1) {
      const by = hooked.by.join(', ');
      warn(
        items,
        [ti, 1 + ci, 16],
        columnLabel(column),
        `type set by plugins ${by}; used ${hooked.by[0]}`,
      );
    }
    if (oracleNeedsStrip(db, column.physicalName)) {
      warn(
        items,
        [ti, 1 + ci, 11],
        columnLabel(column),
        `Oracle identifiers cannot contain '"'; removed`,
      );
    }
    return { column, type, auto: column.autoIncrement === true, omitDefault: false };
  });
  planAutoIncrement(items, plans, ti, columnLabel, db);
  planDefaults(items, plans, ti, columnLabel, db);

  const keys = plans.filter((p) => p.column.primaryKey);
  const sqliteKey = db === 'sqlite' && plans.some((p) => p.auto);
  const body = plans.map((p) =>
    [columnDefinition(p, db), ...(hooks?.columnConstraints(table, p.column) ?? [])].join(' '),
  );
  if (keys.length > 0 && !sqliteKey) {
    body.push(`PRIMARY KEY (${keys.map((p) => identifier(p.column.physicalName, db)).join(', ')})`);
  }
  for (const p of plans) {
    if (p.column.unique === true) body.push(`UNIQUE (${identifier(p.column.physicalName, db)})`);
  }
  if (db === 'sqlite') {
    for (const rel of schema.relationships) {
      if (rel.childTableId !== table.id) continue;
      // 합성 UNIQUE는 그 묶음 첫 관계의 FK 절 바로 앞(SPEC-REL-001 design.md §8.2)
      const unique = uniques.get(rel);
      if (unique !== undefined) {
        body.push(`CONSTRAINT ${identifier(unique.name, db)} UNIQUE (${columnList(unique, db)})`);
      }
      body.push(foreignKeyClause(schema.tables, rel, db, { items, rank: ti }));
    }
  }
  const comment = commentOf(table);
  const close =
    db === 'mysql' && comment !== undefined ? `) COMMENT=${stringLiteral(comment, db)};` : ');';
  items.push({
    lines: [
      `CREATE TABLE ${tableName} (`,
      ...body.map((line, i) => `  ${line}${i < body.length - 1 ? ',' : ''}`),
      close,
    ],
  });

  (table.indexes ?? []).forEach((index, ii) => {
    const indexLabel = `index ${table.physicalName}.${index.name}`;
    const rank = INDEX_RANK + ii;
    if (index.columnIds.length === 0) {
      warn(items, [ti, rank, 13], indexLabel, 'index has no columns; CREATE INDEX omitted');
      return;
    }
    if (oracleNeedsStrip(db, index.name)) {
      warn(items, [ti, rank, 11], indexLabel, `Oracle identifiers cannot contain '"'; removed`);
    }
    const columns = index.columnIds.map((id) => identifier(columnName(table, id), db)).join(', ');
    items.push({
      lines: [
        `CREATE ${index.unique === true ? 'UNIQUE ' : ''}INDEX ${identifier(index.name, db)} ON ${tableName} (${columns});`,
      ],
    });
  });

  writeComments(items, table, tableName, ti, db);
}

/** W1(길이 없음 대체값)·W2(상한·정수 아닌 값·소수 자릿수만)·W3(Oracle TIME). 재정의·원문 타입은 받은 글자라 경고하지 않는다 */
function typeWarnings(
  items: Item[],
  column: Column,
  type: string,
  at: readonly [number, number],
  element: string,
  db: DatabaseId,
): void {
  if (column.physicalTypes?.[db] !== undefined) return;
  const interpreted = interpretColumnType(column);
  if (interpreted.kind === 'raw') return;
  const { type: logical, args } = interpreted;
  const key = (w: number): [number, number, number] => [at[0], at[1], w];
  if (
    (logical === 'VARCHAR' || logical === 'NVARCHAR') &&
    args.length === undefined &&
    (db === 'oracle' || db === 'mssql' || db === 'mysql')
  ) {
    warn(items, key(1), element, `length missing; wrote ${type}`);
  }
  const limits = TYPE_LIMITS[db];
  if (limits !== undefined) {
    const issues: string[] = [];
    const dbName = DATABASE_NAMES[db];
    const usesLength =
      ['CHAR', 'NCHAR', 'VARCHAR', 'NVARCHAR', 'TIMESTAMP', 'BINARY'].includes(logical) &&
      !(logical === 'BINARY' && db === 'postgresql');
    if (usesLength && args.length !== undefined) {
      const n = args.length;
      const what = logical === 'TIMESTAMP' ? 'fractional seconds' : 'length';
      const max = logical === 'TIMESTAMP' ? limits.fraction : limits.length[logical];
      if (!isCount(n)) issues.push(`${what} ${n} is not a non-negative integer`);
      else if (max !== undefined && n > max) {
        issues.push(`${what} ${n} exceeds the ${dbName} limit ${max}`);
      }
    }
    if (logical === 'DECIMAL') {
      const { precision: p, scale: s } = args;
      if (p === undefined) {
        if (s !== undefined) issues.push(`scale without precision; wrote ${type}`);
      } else {
        if (!isCount(p)) issues.push(`precision ${p} is not a non-negative integer`);
        else if (p > limits.precision) {
          issues.push(`precision ${p} exceeds the ${dbName} limit ${limits.precision}`);
        }
        if (s !== undefined) {
          const [low, high] = limits.scale;
          const top = limits.scaleUpToPrecision ? Math.min(high, p) : high;
          if (!Number.isInteger(s)) issues.push(`scale ${s} is not an integer`);
          else if (s < low || s > top) issues.push(`scale ${s} is outside ${low}..${top}`);
        }
      }
    }
    if (issues.length > 0) warn(items, key(2), element, issues.join('; '));
  }
  if (db === 'oracle' && logical === 'TIME') {
    warn(items, key(3), element, 'TIME is not supported by Oracle 19c; wrote DATE');
  }
}

const isCount = (n: number): boolean => Number.isInteger(n) && n >= 0;

// @MX:WARN: [AUTO] 자동 증가 적용 순서 W10 → W6(SQLite) → W7(oracle·mssql·mysql) → W9(design.md §7.4, plan-audit N4).
// @MX:REASON: 순서를 바꾸면 남는 자동 증가 컬럼이 달라진다(예: VARCHAR·INT 순이면 W10이 먼저 VARCHAR를 빼야 INT가 남는다). SQLite AUTOINCREMENT는
// 단일 컬럼 PK이고 물리 타입이 INTEGER일 때만 성립한다(rowid 별칭). W10은 모델 논리 타입이 아니라 그 DB 물리 글자의 역대응으로 판정한다
function planAutoIncrement(
  items: Item[],
  plans: ColumnPlan[],
  ti: number,
  columnLabel: (c: Column) => string,
  db: DatabaseId,
): void {
  const at = (p: ColumnPlan, w: number): [number, number, number] => [ti, 1 + plans.indexOf(p), w];
  for (const p of plans) {
    if (p.auto && !isIntegerType(p.type, db)) {
      p.auto = false;
      warn(
        items,
        at(p, 10),
        columnLabel(p.column),
        `auto-increment needs an integer type, not ${p.type}; auto-increment omitted`,
      );
    }
  }
  if (db === 'sqlite') {
    const singleKey = plans.filter((p) => p.column.primaryKey).length === 1;
    for (const p of plans) {
      if (p.auto && !(singleKey && p.column.primaryKey && p.type.toUpperCase() === 'INTEGER')) {
        p.auto = false;
        warn(
          items,
          at(p, 6),
          columnLabel(p.column),
          'AUTOINCREMENT needs a single INTEGER PRIMARY KEY; auto-increment omitted',
        );
      }
    }
  }
  if (db === 'oracle' || db === 'mssql' || db === 'mysql') {
    for (const p of plans.filter((q) => q.auto).slice(1)) {
      p.auto = false;
      warn(
        items,
        at(p, 7),
        columnLabel(p.column),
        'only one auto-increment column per table; auto-increment omitted',
      );
    }
  }
  for (const p of plans) {
    if (p.auto && p.column.defaultValue !== undefined) {
      p.omitDefault = true;
      warn(
        items,
        at(p, 9),
        columnLabel(p.column),
        'DEFAULT cannot be used with auto-increment; DEFAULT omitted',
      );
    }
  }
}

// @MX:NOTE: [AUTO] W15와 W9의 차례(SPEC-AGENT-002 design.md §4.5): planAutoIncrement가 먼저 돌아 W9로 DEFAULT를 뺀 컬럼은
// 바꾸기도 W15도 없다. 남은 기본값만 @erd-js/core/dialects의 바꾸기 표(REQ-AG2-015, 표는 core에만)로 대상 DB 꼴로 바꾸고,
// 바꿨을 때만 W15를 단다. 표 밖 값과 "그대로" 칸은 원문 그대로다(REQ-AG2-014)
function planDefaults(
  items: Item[],
  plans: ColumnPlan[],
  ti: number,
  columnLabel: (c: Column) => string,
  db: DatabaseId,
): void {
  plans.forEach((p, i) => {
    const value = p.column.defaultValue;
    if (value === undefined || p.omitDefault) return;
    const { text, converted } = convertDefault(value, db);
    p.defaultText = text;
    if (converted) {
      warn(
        items,
        [ti, 1 + i, 15],
        columnLabel(p.column),
        `default ${label(value)} written as ${text} for ${db}`,
      );
    }
  });
}

function columnDefinition(p: ColumnPlan, db: DatabaseId): string {
  const { column } = p;
  const parts = [identifier(column.physicalName, db), p.type];
  if (p.auto) parts.push(AUTO_INCREMENT[db]);
  if (p.defaultText !== undefined) parts.push(`DEFAULT ${p.defaultText}`);
  if (!column.nullable) parts.push('NOT NULL');
  const comment = commentOf(column);
  if (db === 'mysql' && comment !== undefined) {
    parts.push(`COMMENT ${stringLiteral(comment, db)}`);
  }
  return parts.join(' ');
}

/**
 * DDL 주석 글자: 논리명을 쓰고 설명이 있으면 `논리명: 설명`으로 잇는다(2026-12-23 사용자 결정). 하나만 있으면 그것만 쓴다.
 * 물리명과 같은 논리명, 설명과 같은 논리명은 되풀이하지 않는다. SQLite는 논리명을 경고 없이 뺀다(W8은 설명에만 단다)
 */
function commentOf({ logicalName, physicalName, comment }: Table | Column): string | undefined {
  const name = logicalName?.trim();
  if (!name || name === physicalName || name === comment) return comment;
  return comment === undefined ? name : `${name}: ${comment}`;
}

function writeComments(
  items: Item[],
  table: Table,
  tableName: string,
  ti: number,
  db: DatabaseId,
): void {
  if (db === 'mysql') return;
  if (db === 'sqlite') {
    const reason = 'comments are not supported by SQLite; omitted';
    if (table.comment !== undefined) warn(items, [ti, 0, 8], `table ${table.physicalName}`, reason);
    table.columns.forEach((column, ci) => {
      if (column.comment === undefined) return;
      warn(items, [ti, 1 + ci, 8], `column ${table.physicalName}.${column.physicalName}`, reason);
    });
    return;
  }
  const tableComment = commentOf(table);
  const commented = table.columns.flatMap((column) => {
    const comment = commentOf(column);
    return comment === undefined ? [] : [{ column, comment }];
  });
  if (db === 'mssql') {
    const property = (comment: string, levels: string): string =>
      `EXEC sp_addextendedproperty @name = N'MS_Description', @value = ${stringLiteral(comment, db)}, ` +
      `@level0type = N'SCHEMA', @level0name = N'dbo', @level1type = N'TABLE', @level1name = ${stringLiteral(table.physicalName, db)}${levels};`;
    if (tableComment !== undefined) items.push({ lines: [property(tableComment, '')] });
    for (const { column, comment } of commented) {
      items.push({
        lines: [
          property(
            comment,
            `, @level2type = N'COLUMN', @level2name = ${stringLiteral(column.physicalName, db)}`,
          ),
        ],
      });
    }
    return;
  }
  if (tableComment !== undefined) {
    items.push({
      lines: [`COMMENT ON TABLE ${tableName} IS ${stringLiteral(tableComment, db)};`],
    });
  }
  for (const { column, comment } of commented) {
    items.push({
      lines: [
        `COMMENT ON COLUMN ${tableName}.${identifier(column.physicalName, db)} IS ${stringLiteral(comment, db)};`,
      ],
    });
  }
}

function columnName(table: Table | undefined, id: string): string {
  return table?.columns.find((c) => c.id === id)?.physicalName ?? id;
}

/** `[CONSTRAINT 이름] FOREIGN KEY (…) REFERENCES 부모 (…) [ON DELETE …] [ON UPDATE …]`. 쓰지 못하는 동작은 빼고 경고(W4·W5·W14)를, Oracle 제약 이름의 `"`는 W11을 `sink`에 남긴다 */
function foreignKeyClause(
  tables: readonly Table[],
  rel: Relationship,
  db: DatabaseId,
  sink: { items: Item[]; rank: number },
): string {
  const parent = tables.find((t) => t.id === rel.parentTableId);
  const child = tables.find((t) => t.id === rel.childTableId);
  const names = (t: Table | undefined, ids: readonly string[]): string[] =>
    ids.map((id) => columnName(t, id));
  const childColumns = names(child, rel.childColumnIds);
  const parentColumns = names(parent, rel.parentColumnIds);
  const parentName = parent?.physicalName ?? rel.parentTableId;
  const list = (cols: readonly string[]): string => cols.map((c) => identifier(c, db)).join(', ');
  const element = `foreign key ${child?.physicalName ?? rel.childTableId}(${childColumns.join(', ')}) -> ${parentName}(${parentColumns.join(', ')})`;
  // @MX:NOTE: [AUTO] 참조 동작 거르기(E3) — 모델 값은 신뢰할 수 없는 글자다. 허용 표(core dialects REFERENTIAL_ACTIONS, SPEC-REL-001 REQ-REL-004)에 든 값만
  // 받은 글자 그대로 쓰고(SPEC-DB-001 "받은 글자 그대로"), 그 밖은 빼고 경고한다. 경고 줄의 값도 제어 문자를 공백으로 바꿔 주석 한 줄에 가둔다.
  const action = (kind: 'DELETE' | 'UPDATE', value: string | undefined): string => {
    if (value === undefined) return '';
    const omit = (w: number, reason: string): string => {
      warn(sink.items, [sink.rank, 0, w], element, `ON ${kind} ${label(value)} ${reason}; omitted`);
      return '';
    };
    const normalized = normalizeAction(value);
    if (db === 'oracle' && kind === 'UPDATE') return omit(4, 'is not supported by Oracle');
    if (db === 'oracle' && ['RESTRICT', 'NO ACTION', 'SET DEFAULT'].includes(normalized))
      return omit(5, 'is not supported by Oracle');
    if (!REFERENTIAL_ACTIONS[db].includes(normalized))
      return omit(14, `is not a supported referential action for ${db}`);
    return ` ON ${kind} ${value}`;
  };
  const actions = action('DELETE', rel.onDelete) + action('UPDATE', rel.onUpdate);
  // SPEC-REL-001 REQ-REL-024: 제약 이름이 있으면 `CONSTRAINT <이름>`을 앞에 쓴다(§7.2 식별자 규칙, Oracle `"`는 W11). 없으면 지금 출력 그대로
  const name = rel.constraintName;
  if (name !== undefined && oracleNeedsStrip(db, name)) {
    warn(sink.items, [sink.rank, 0, 11], element, `Oracle identifiers cannot contain '"'; removed`);
  }
  const prefix = name === undefined ? '' : `CONSTRAINT ${identifier(name, db)} `;
  return `${prefix}FOREIGN KEY (${list(childColumns)}) REFERENCES ${identifier(parentName, db)} (${list(parentColumns)})${actions}`;
}

const columnList = (unique: SyntheticUnique, db: DatabaseId): string =>
  unique.columns.map((c) => identifier(c, db)).join(', ');

function writeForeignKey(
  items: Item[],
  tables: readonly Table[],
  rel: Relationship,
  rank: number,
  db: DatabaseId,
  unique: SyntheticUnique | undefined,
): void {
  const child = identifier(
    tables.find((t) => t.id === rel.childTableId)?.physicalName ?? rel.childTableId,
    db,
  );
  // 합성 UNIQUE(SPEC-REL-001 design.md §8.2)는 그 FK 문 바로 앞 줄에 빈 줄 없이 쓴다. MSSQL NULL 허용 FK는 필터 고유 인덱스
  if (unique !== undefined) {
    const name = identifier(unique.name, db);
    const columns = columnList(unique, db);
    const filter = unique.columns.map((c) => `${identifier(c, db)} IS NOT NULL`).join(' AND ');
    items.push({
      lines: [
        unique.filtered
          ? `CREATE UNIQUE INDEX ${name} ON ${child} (${columns}) WHERE ${filter};`
          : `ALTER TABLE ${child} ADD CONSTRAINT ${name} UNIQUE (${columns});`,
      ],
    });
  }
  const clause = foreignKeyClause(tables, rel, db, { items, rank });
  items.push({ lines: [`ALTER TABLE ${child} ADD ${clause};`], glue: unique !== undefined });
}
