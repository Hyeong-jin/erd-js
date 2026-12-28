// DDL 문 해석기 (SPEC-DB-001 REQ-DB-022·023, design.md §8.1 3단계, §8.2~§8.4). 문 첫 낱말들로 종류를 가리고 아는 종류만 읽는다.
// 모르는 문·식 색인·깨진 문은 그 문만 버리고 줄 번호가 든 보고를 남긴다(REQ-CORE-008과 같은 부분 결과 원칙).
// 따옴표 없는 식별자는 적힌 글자 그대로 둔다(대소문자 접기 없음): 내보내기 → 가져오기 → 내보내기가 같은 글자를 내게 한다(§8.2).
import { ErdError } from '@erd-js/core/model';
import type {
  Column,
  DatabaseId,
  ErdSyntaxIssue,
  FormatReadResult,
  Index,
  Relationship,
  Table,
} from '@erd-js/core/model';
import { importType } from './reverse.js';
import { uniqueNameForms } from './unique-name.js';
import { splitStatements, tokenize } from './tokenize.js';
import type { Token } from './tokenize.js';

/** 문 하나를 읽다가 멈춘 자리. at이 없으면 문 첫 토큰으로 보고한다 */
class Fail {
  constructor(
    readonly at: Token | undefined,
    readonly detail: string,
  ) {}
}

// 컬럼 정의에서 타입·기본값 식이 끝나는 제약 낱말(design.md §8.2 "다음 제약 낱말 전까지")
const STOP = new Set(
  'NOT NULL DEFAULT PRIMARY UNIQUE REFERENCES CHECK CONSTRAINT COMMENT GENERATED IDENTITY AUTO_INCREMENT AUTOINCREMENT COLLATE ON'.split(
    ' ',
  ),
);
const SERIAL: Readonly<Record<string, string>> = {
  SMALLSERIAL: 'SMALLINT',
  SERIAL: 'INTEGER',
  BIGSERIAL: 'BIGINT',
};
// sp_addextendedproperty 위치 인자 순서
const PROPERTY_ARGS =
  'NAME VALUE LEVEL0TYPE LEVEL0NAME LEVEL1TYPE LEVEL1NAME LEVEL2TYPE LEVEL2NAME'.split(' ');

const upper = (t: Token | undefined): string => (t?.kind === 'word' ? t.value.toUpperCase() : '');
const isName = (t: Token | undefined): t is Token => t?.kind === 'word' || t?.kind === 'quoted';
const isSymbol = (t: Token | undefined, s: string): boolean =>
  t?.kind === 'symbol' && t.value === s;

// 한 문(또는 괄호 안 구간)의 토큰을 앞으로만 읽는 커서. after = 구간 바로 뒤 토큰(구간 끝에서 멈춘 오류의 위치).
// dotted: 스키마 접두가 붙을 수 있는 이름의 모든 부분(마지막이 그 요소의 이름), group: `( … )` 안의 토큰(커서는 닫는 괄호 뒤로),
// string: 다음 토큰이 문자열이면 그 값, 아니면 오류. 클래스 안에는 주석을 두지 않는다(빌드 결과물에 남는다)
class Cursor {
  i = 0;
  constructor(
    readonly tokens: readonly Token[],
    readonly source: string,
    readonly after?: Token,
  ) {}

  peek(k = 0): Token | undefined {
    return this.tokens[this.i + k];
  }
  next(): Token | undefined {
    return this.tokens[this.i++];
  }
  last(): Token {
    return this.tokens[this.i - 1] as Token;
  }
  done(): boolean {
    return this.i >= this.tokens.length;
  }
  is(...words: string[]): boolean {
    return words.includes(upper(this.peek()));
  }
  accept(...words: string[]): boolean {
    const ok = this.is(...words);
    if (ok) this.i++;
    return ok;
  }
  at(s: string, k = 0): boolean {
    return isSymbol(this.peek(k), s);
  }
  fail(what: string): never {
    const t = this.peek() ?? this.after;
    const found = t === undefined ? 'end of statement' : `"${this.text(t, t)}"`;
    throw new Fail(t, `expected ${what}, found ${found}`);
  }
  expect(word: string): void {
    if (!this.accept(word)) this.fail(word);
  }
  name(): Token {
    const t = this.peek();
    if (!isName(t)) this.fail('a name');
    this.i++;
    return t;
  }
  dotted(): Token[] {
    const parts = [this.name()];
    while (this.at('.')) {
      this.i++;
      parts.push(this.name());
    }
    return parts;
  }
  group(): Token[] {
    if (!this.at('(')) this.fail('"("');
    const from = ++this.i;
    for (let depth = 1; depth > 0;) {
      const t = this.next();
      if (t === undefined) {
        this.i = this.tokens.length;
        this.fail('")"');
      }
      if (t.kind === 'symbol') depth += t.value === '(' ? 1 : t.value === ')' ? -1 : 0;
    }
    return this.tokens.slice(from, this.i - 1);
  }
  string(): string {
    const t = this.peek();
    if (t?.kind !== 'string') this.fail('a string');
    this.i++;
    return t.value;
  }
  text(first: Token, last: Token): string {
    return this.source.slice(first.start, last.end);
  }
}

/** 깊이 0의 `,`로 나눈다 */
function commaParts(tokens: readonly Token[]): Token[][] {
  const parts: Token[][] = [[]];
  let depth = 0;
  for (const t of tokens) {
    if (isSymbol(t, ',') && depth === 0) parts.push([]);
    else {
      if (t.kind === 'symbol') depth += t.value === '(' ? 1 : t.value === ')' ? -1 : 0;
      (parts[parts.length - 1] as Token[]).push(t);
    }
  }
  return parts;
}

/** 컬럼 목록 `(a, b DESC)`의 이름 토큰. 이름 하나[+ ASC|DESC]가 아닌 항목이 있으면 null(식) */
function columnList(c: Cursor): Token[] | null {
  const names: Token[] = [];
  for (const [name, order, ...rest] of commaParts(c.group())) {
    if (
      !isName(name) ||
      rest.length > 0 ||
      (order !== undefined && !/^(ASC|DESC)$/.test(upper(order)))
    ) {
      return null;
    }
    names.push(name);
  }
  return names;
}

interface Build {
  readonly table: Table;
  readonly byName: Map<string, Column>;
}

function columnOf(build: Build, t: Token): Column {
  const column = build.byName.get(t.value);
  if (column === undefined) throw new Fail(t, `unknown column "${t.value}"`);
  return column;
}

/** 두 컬럼 목록이 같은 집합인가(순서 무관) */
function sameColumns(a: readonly Column[], b: readonly Column[]): boolean {
  const set = new Set(a);
  return set.size === new Set(b).size && b.every((x) => set.has(x));
}

function requireColumns(c: Cursor, build: Build): Column[] {
  const at = c.peek();
  const names = columnList(c);
  if (names === null) throw new Fail(at, 'expected a column list');
  return names.map((t) => columnOf(build, t));
}

function addIndex(build: Build, columns: readonly Column[], unique: boolean, name?: string): Index {
  const { table } = build;
  const ixName =
    name ??
    `${table.physicalName}_${columns.map((x) => x.physicalName).join('_')}_${unique ? 'key' : 'idx'}`;
  const index: Index = {
    id: `${table.id}:ix:${ixName}`,
    name: ixName,
    columnIds: columns.map((x) => x.id),
    ...(unique ? { unique: true } : {}),
  };
  (table.indexes ??= []).push(index);
  return index;
}

/**
 * 이름 있는 UNIQUE 제약·고유 인덱스(SPEC-REL-001 design.md §8.2 흡수 후보). index가 있으면 이미 넣은 고유 인덱스이고 흡수되면 뺀다.
 * 없으면 컬럼 하나짜리 UNIQUE 제약이며 unique 플래그는 흡수 판정 뒤에, 흡수되지 않았을 때만 단다
 */
interface UniqueCandidate {
  readonly build: Build;
  readonly columns: readonly Column[];
  readonly name: string;
  readonly index?: Index;
}

/** 모든 문을 읽은 뒤 잇는 FK(부모 테이블이 뒤에 나올 수 있다) */
interface PendingForeignKey {
  readonly child: Build;
  readonly columns: readonly Column[];
  readonly parent: Token;
  readonly parentColumns: readonly Token[] | null;
  readonly onDelete?: string;
  readonly onUpdate?: string;
  /** `CONSTRAINT <이름>`으로 이름을 붙인 FK 제약의 이름(SPEC-REL-001 REQ-REL-024) */
  readonly name?: string;
  readonly words: string;
}

/** 한 문을 읽는 동안의 공용 상태 */
interface Context {
  readonly db: DatabaseId;
  readonly tableOf: (t: Token) => Build;
  readonly words: string;
  readonly uniques: UniqueCandidate[];
}

// @MX:ANCHOR: [AUTO] DDL 가져오기 진입점 — 어댑터 다섯 개(index.ts)의 read·parse, ERwin식 표본 시험, 왕복 시험(AC-DB-023)이 부른다.
// @MX:REASON: REQ-DB-022·023의 유일한 구현이다. 인식 범위·보고 줄 번호·재정의 기록 규칙을 바꾸면 합성 표본의 기대 스키마와 내보내기 왕복이 함께 바뀐다
/** DDL 텍스트를 한 DB의 문법으로 읽는다. 인식한 CREATE TABLE이 하나도 없으면 ErdError를 던진다(design.md §7.1, plan-audit D5) */
export function readDdl(source: string, db: DatabaseId): FormatReadResult {
  const errors: ErdSyntaxIssue[] = [];
  const builds = new Map<string, Build>();
  const tables: Table[] = [];
  const foreignKeys: PendingForeignKey[] = [];
  const uniques: UniqueCandidate[] = [];
  const report = (t: Token, message: string): void => {
    errors.push({ line: t.line, column: t.column, message });
  };
  const tableOf = (t: Token): Build => {
    const build = builds.get(t.value);
    if (build === undefined) throw new Fail(t, `unknown table "${t.value}"`);
    return build;
  };

  for (const statement of splitStatements(tokenize(source, db), db)) {
    const first = statement[0] as Token;
    // 보고에 쓰는 첫 낱말들: 앞에서부터 이어진 낱말 토큰 둘까지(예: "CREATE VIEW", "GRANT SELECT", "USE")
    let label = '';
    for (const t of statement.slice(0, 2)) {
      if (t.kind !== 'word') break;
      label += `${label === '' ? '' : ' '}${t.value}`;
    }
    const c = new Cursor(statement, source);
    const ctx: Context = { db, tableOf, words: label, uniques };
    try {
      const bad = statement.find((t) => t.kind === 'bad');
      if (bad !== undefined) throw new Fail(bad, bad.value);
      const kind = classify(c, db);
      if (kind === 'table') {
        const { build, foreignKeys: local } = readTable(c, ctx);
        const name = build.table.physicalName;
        if (builds.has(name)) report(first, `skipped duplicate table "${name}"`);
        else {
          builds.set(name, build);
          tables.push(build.table);
          foreignKeys.push(...local);
        }
      } else if (kind === 'index') {
        if (!readIndex(c, ctx)) report(first, `skipped expression index "${indexName(statement)}"`);
      } else if (kind === 'alter') {
        c.i = 2;
        c.accept('ONLY');
        if (c.accept('IF')) c.expect('EXISTS');
        const build = tableOf(c.dotted().pop() as Token);
        c.expect('ADD');
        constraint(c, ctx, build, foreignKeys);
      } else if (kind === 'comment') {
        readComment(c, ctx);
      } else if (kind === 'skip' || !readProperty(c, ctx)) {
        report(first, `skipped statement "${label}"`);
      }
    } catch (error) {
      if (!(error instanceof Fail)) throw error;
      report(
        error.at ?? first,
        `invalid statement${label === '' ? '' : ` "${label}"`}: ${error.detail}`,
      );
    }
  }

  if (tables.length === 0) {
    throw new ErdError('INVALID_SCHEMA', `${db}.sql: no CREATE TABLE statement found`, {
      cause: errors,
    });
  }
  // SQL에서 PK 컬럼은 NULL을 받지 않는다(NOT NULL을 적지 않은 PK, ALTER TABLE로 더한 PK 포함)
  for (const t of tables) for (const col of t.columns) if (col.primaryKey) col.nullable = false;

  const relationships: Relationship[] = [];
  const seen = new Map<string, number>();
  const absorbed = new Set<UniqueCandidate>();
  for (const fk of foreignKeys) {
    try {
      const parent = tableOf(fk.parent);
      const parentColumns =
        fk.parentColumns === null
          ? parent.table.columns.filter((x) => x.primaryKey)
          : fk.parentColumns.map((t) => columnOf(parent, t));
      if (parentColumns.length !== fk.columns.length) {
        throw new Fail(fk.parent, `foreign key needs ${fk.columns.length} parent column(s)`);
      }
      const child = fk.child.table;
      const ids = (cols: readonly Column[]): string[] => cols.map((x) => x.id);
      const base = `${parent.table.id}(${ids(parentColumns).join(',')})-${child.id}(${ids(fk.columns).join(',')})`;
      const n = (seen.get(base) ?? 0) + 1;
      seen.set(base, n);
      // @MX:NOTE: [AUTO] 자식 카디널리티(SPEC-REL-001 결정 D2·D6, design.md §8.2, SPEC-DB-001 design.md §8.4) — 같은 테이블에 이름이 합성 UNIQUE
      // 두 꼴 중 하나(대소문자 무시)이고 컬럼 집합이 FK 컬럼 집합과 같은 UNIQUE가 있으면 흡수해 zeroOrOne, FK 컬럼 집합이 자식 PK 컬럼 집합과
      // 같아도 zeroOrOne(하위 유형 1:1), 그 밖은 zeroOrMany. 흡수한 UNIQUE로는 unique 플래그도 인덱스도 남기지 않는다
      const forms = uniqueNameForms(
        db,
        child.physicalName,
        fk.columns.map((x) => x.physicalName),
      );
      const names = [forms.base.toLowerCase(), forms.hashed.toLowerCase()];
      const hit = uniques.find(
        (u) =>
          u.build === fk.child &&
          names.includes(u.name.toLowerCase()) &&
          sameColumns(u.columns, fk.columns),
      );
      if (hit !== undefined) absorbed.add(hit);
      const one =
        hit !== undefined ||
        sameColumns(
          child.columns.filter((x) => x.primaryKey),
          fk.columns,
        );
      relationships.push({
        id: n === 1 ? base : `${base}#${n}`,
        parentTableId: parent.table.id,
        parentColumnIds: ids(parentColumns),
        childTableId: child.id,
        childColumnIds: ids(fk.columns),
        identifying: fk.columns.every((x) => x.primaryKey),
        parentCardinality: fk.columns.every((x) => !x.nullable) ? 'one' : 'zeroOrOne',
        childCardinality: one ? 'zeroOrOne' : 'zeroOrMany',
        ...(fk.name === undefined ? {} : { constraintName: fk.name }),
        ...(fk.onDelete === undefined ? {} : { onDelete: fk.onDelete }),
        ...(fk.onUpdate === undefined ? {} : { onUpdate: fk.onUpdate }),
      });
    } catch (error) {
      if (!(error instanceof Fail)) throw error;
      report(error.at ?? fk.parent, `invalid statement "${fk.words}": ${error.detail}`);
    }
  }

  for (const u of uniques) {
    const { table } = u.build;
    if (absorbed.has(u)) {
      if (u.index !== undefined) {
        const rest = (table.indexes ?? []).filter((ix) => ix !== u.index);
        if (rest.length > 0) table.indexes = rest;
        else delete table.indexes;
      }
    } else if (u.index === undefined) (u.columns[0] as Column).unique = true;
  }

  errors.sort((a, b) => a.line - b.line || a.column - b.column);
  return {
    schema: { version: 1, target: db, tables, relationships, groups: [], subjectAreas: [] },
    errors,
  };
}

type Kind = 'table' | 'index' | 'alter' | 'comment' | 'property' | 'skip';

/** 문 첫 낱말들로 종류를 가린다. 커서를 움직이지 않는다 */
function classify(c: Cursor, db: DatabaseId): Kind {
  const w = (k: number): string => upper(c.peek(k));
  if (w(0) === 'CREATE') {
    if (w(1) === 'TABLE') return 'table';
    let k = w(1) === 'UNIQUE' ? 2 : 1;
    if (w(k) === 'CLUSTERED' || w(k) === 'NONCLUSTERED') k++;
    return w(k) === 'INDEX' ? 'index' : 'skip';
  }
  if (w(0) === 'ALTER' && w(1) === 'TABLE') {
    const add = c.tokens.findIndex((t) => upper(t) === 'ADD');
    const k = w(add + 1) === 'CONSTRAINT' ? add + 3 : add + 1;
    return add > 0 && /^(PRIMARY|UNIQUE|FOREIGN)$/.test(w(k)) ? 'alter' : 'skip';
  }
  if (w(0) === 'COMMENT' && w(1) === 'ON' && (db === 'postgresql' || db === 'oracle')) {
    return 'comment';
  }
  const property = c.tokens.some((t) => upper(t) === 'SP_ADDEXTENDEDPROPERTY');
  return db === 'mssql' && /^EXEC(UTE)?$/.test(w(0)) && property ? 'property' : 'skip';
}

/** CREATE TABLE. 테이블과 그 문이 선언한 FK를 돌려준다(같은 이름 테이블 확인과 등록은 호출자가 한다) */
function readTable(c: Cursor, ctx: Context): { build: Build; foreignKeys: PendingForeignKey[] } {
  c.i = 2;
  if (c.accept('IF')) {
    c.expect('NOT');
    c.expect('EXISTS');
  }
  const name = c.dotted().pop() as Token;
  const build: Build = {
    table: { id: name.value, physicalName: name.value, columns: [] },
    byName: new Map(),
  };
  const { table } = build;
  const local: PendingForeignKey[] = [];
  const constraints: Cursor[] = [];
  for (const part of commaParts(c.group())) {
    // 요소 뒤 토큰(구분 `,` 또는 닫는 괄호): 요소 끝에서 멈춘 오류를 그 자리로 보고한다
    const e = new Cursor(
      part,
      c.source,
      c.tokens[c.tokens.indexOf(part[part.length - 1] as Token) + 1],
    );
    if (
      e.is(
        'CONSTRAINT',
        'PRIMARY',
        'UNIQUE',
        'FOREIGN',
        'CHECK',
        'KEY',
        'INDEX',
        'FULLTEXT',
        'SPATIAL',
      )
    ) {
      constraints.push(e);
    } else {
      const column = readColumn(e, ctx, build, local);
      table.columns.push(column);
      build.byName.set(column.physicalName, column);
    }
  }
  for (const e of constraints) constraint(e, ctx, build, local);
  // MySQL 테이블 옵션 COMMENT [=] '…'. 그 밖의 옵션(TABLESPACE, ENGINE, ON [PRIMARY], WITHOUT ROWID)은 무시한다
  while (!c.done()) {
    if (ctx.db === 'mysql' && c.accept('COMMENT')) {
      if (c.at('=')) c.i++;
      table.comment = c.string();
    } else c.i++;
  }
  return { build, foreignKeys: local };
}

// @MX:WARN: [AUTO] 컬럼 제약 분기가 많다(else if 여러 개) — 낱말 하나를 더하거나 빼면 컬럼 경계가 달라진다
// @MX:REASON: 모르는 제약 낱말은 깨진 문으로 보고되어 테이블 전체가 버려진다(G6). 분기를 더할 때 STOP 집합과 함께 고쳐야 타입 글자 경계가 맞는다
function readColumn(
  e: Cursor,
  ctx: Context,
  build: Build,
  foreignKeys: PendingForeignKey[],
): Column {
  const name = e.name();
  if (build.byName.has(name.value)) throw new Fail(name, `duplicate column "${name.value}"`);
  const from = e.peek();
  while (!e.done() && !STOP.has(upper(e.peek()))) {
    if (e.peek()?.kind === 'word') e.i++;
    else if (e.at('(') && e.peek(-1) !== name) e.group();
    else e.fail('a type');
  }
  if (from === undefined || e.peek(-1) === name) e.fail('a type');
  const text = e.text(from, e.last());
  const serial = ctx.db === 'postgresql' ? SERIAL[text.toUpperCase()] : undefined;
  const column: Column = {
    id: `${build.table.id}.${name.value}`,
    physicalName: name.value,
    ...(serial === undefined ? importType(text, ctx.db) : { dataType: serial }),
    nullable: true,
    primaryKey: false,
  };
  if (serial !== undefined) column.autoIncrement = true;
  // 바로 앞의 `CONSTRAINT <이름>`(다음 제약 하나에만 붙는다). REFERENCES면 FK 제약 이름으로 쓴다(SPEC-REL-001 REQ-REL-024)
  let named: string | undefined;
  while (!e.done()) {
    const name = named;
    named = undefined;
    if (e.accept('CONSTRAINT')) named = e.name().value;
    else if (e.accept('NOT')) {
      e.expect('NULL');
      column.nullable = false;
    } else if (e.accept('NULL')) column.nullable = true;
    else if (e.accept('DEFAULT')) {
      const first = e.peek();
      if (first === undefined) e.fail('a default value');
      do {
        if (e.at('(')) e.group();
        else e.i++;
      } while (!e.done() && !STOP.has(upper(e.peek())));
      column.defaultValue = e.text(first, e.last());
    } else if (e.accept('PRIMARY')) {
      e.expect('KEY');
      e.accept('ASC', 'DESC');
      column.primaryKey = true;
    } else if (e.accept('UNIQUE')) {
      e.accept('KEY');
      column.unique = true;
    } else if (e.accept('REFERENCES')) {
      const fk = references(e, ctx, build, [column], name);
      // MySQL은 컬럼 안 REFERENCES를 읽지만 무시한다(research.md §12)
      if (ctx.db !== 'mysql') foreignKeys.push(fk);
    } else if (e.accept('CHECK')) e.group();
    else if (e.accept('GENERATED')) {
      while (!e.done() && !e.is('AS')) e.i++;
      e.expect('AS');
      if (e.accept('IDENTITY')) {
        column.autoIncrement = true;
        if (e.at('(')) e.group();
      } else {
        // 계산 컬럼 GENERATED ALWAYS AS (식) [STORED|VIRTUAL]은 자동 증가가 아니다
        e.group();
        e.accept('STORED', 'VIRTUAL');
      }
    } else if (e.accept('IDENTITY')) {
      column.autoIncrement = true;
      if (e.at('(')) e.group();
    } else if (e.accept('AUTO_INCREMENT', 'AUTOINCREMENT')) column.autoIncrement = true;
    else if (e.accept('COMMENT')) column.comment = e.string();
    else if (e.accept('COLLATE')) e.name();
    else if (e.accept('ON')) {
      // MySQL ON UPDATE CURRENT_TIMESTAMP[(n)], SQLite ON CONFLICT 동작
      if (!e.accept('UPDATE')) e.expect('CONFLICT');
      e.name();
      if (e.at('(')) e.group();
    } else e.fail('a column constraint');
  }
  return column;
}

/** 테이블 수준·ALTER TABLE 제약 하나. 제약 뒤의 옵션 낱말(USING INDEX …, NOT VALID 등)은 무시한다 */
function constraint(c: Cursor, ctx: Context, build: Build, foreignKeys: PendingForeignKey[]): void {
  const named = c.accept('CONSTRAINT') ? c.name().value : undefined;
  /** CLUSTERED 등을 건너뛰고, `(` 앞에 이름이 있으면 그 이름(MySQL `UNIQUE KEY 이름 (…)`), 없으면 제약 이름 */
  const optionalName = (): string | undefined => {
    c.accept('CLUSTERED', 'NONCLUSTERED');
    return isName(c.peek()) && c.at('(', 1) ? c.name().value : named;
  };
  if (c.accept('PRIMARY')) {
    c.expect('KEY');
    optionalName();
    for (const column of requireColumns(c, build)) column.primaryKey = true;
  } else if (c.accept('UNIQUE')) {
    c.accept('KEY', 'INDEX');
    const name = optionalName();
    const columns = requireColumns(c, build);
    // 컬럼 하나면 컬럼 unique, 여럿이면 UNIQUE 색인(모델에 여러 컬럼 UNIQUE 제약이 없다).
    // 이름 있는 UNIQUE는 합성 UNIQUE 흡수 후보다(SPEC-REL-001 design.md §8.2): 컬럼 하나면 플래그를 흡수 판정 뒤로 미룬다
    if (columns.length === 1 && name === undefined) (columns[0] as Column).unique = true;
    else if (columns.length === 1) ctx.uniques.push({ build, columns, name: name as string });
    else {
      const index = addIndex(build, columns, true, name);
      if (name !== undefined) ctx.uniques.push({ build, columns, name, index });
    }
  } else if (c.accept('FOREIGN')) {
    c.expect('KEY');
    optionalName();
    const columns = requireColumns(c, build);
    c.expect('REFERENCES');
    foreignKeys.push(references(c, ctx, build, columns, named));
  } else if (c.accept('KEY', 'INDEX')) {
    const name = optionalName();
    addIndex(build, requireColumns(c, build), false, name);
  } else if (!c.accept('CHECK', 'FULLTEXT', 'SPATIAL')) {
    c.fail('a table constraint');
  }
}

/** `REFERENCES 부모 [(컬럼, …)] [ON DELETE 동작] [ON UPDATE 동작]` — 동작은 받은 글자 그대로. name = FK 제약 이름(있으면) */
function references(
  c: Cursor,
  ctx: Context,
  child: Build,
  columns: readonly Column[],
  name?: string,
): PendingForeignKey {
  const parent = c.dotted().pop() as Token;
  let parentColumns: Token[] | null = null;
  if (c.at('(')) {
    const at = c.peek();
    parentColumns = columnList(c);
    if (parentColumns === null) throw new Fail(at, 'expected a column list');
  }
  const actions: { onDelete?: string; onUpdate?: string } = {};
  while (c.is('ON') && /^(DELETE|UPDATE)$/.test(upper(c.peek(1)))) {
    c.i++;
    const key = upper(c.next()) === 'DELETE' ? 'onDelete' : 'onUpdate';
    const from = c.peek() as Token;
    if (c.accept('SET')) c.name();
    else if (c.accept('NO')) c.expect('ACTION');
    else c.name();
    actions[key] = c.text(from, c.last());
  }
  return {
    child,
    columns,
    parent,
    parentColumns,
    ...actions,
    ...(name === undefined ? {} : { name }),
    words: ctx.words,
  };
}

/** 식 색인 보고에 쓰는 색인 이름(스키마 접두를 뗀 이름) */
function indexName(statement: readonly Token[]): string {
  let k = statement.findIndex((t) => upper(t) === 'INDEX') + 1;
  while (isSymbol(statement[k + 1], '.')) k += 2;
  return statement[k]?.value ?? '';
}

/** CREATE [UNIQUE] INDEX. 식 색인이면 false(건너뛰고 보고) */
function readIndex(c: Cursor, ctx: Context): boolean {
  c.i = 1;
  const unique = c.accept('UNIQUE');
  c.accept('CLUSTERED', 'NONCLUSTERED');
  c.expect('INDEX');
  if (c.accept('IF')) {
    c.expect('NOT');
    c.expect('EXISTS');
  }
  const name = c.is('ON') ? undefined : c.dotted().pop()?.value;
  c.expect('ON');
  c.accept('ONLY');
  const build = ctx.tableOf(c.dotted().pop() as Token);
  if (c.accept('USING')) c.name();
  const names = columnList(c);
  if (names === null) return false;
  const columns = names.map((t) => columnOf(build, t));
  // MSSQL 필터 인덱스의 WHERE 절은 읽지 않는다. 이름 있는 고유 인덱스는 합성 UNIQUE 흡수 후보다(SPEC-REL-001 design.md §8.2)
  const index = addIndex(build, columns, unique, name);
  if (unique && name !== undefined) ctx.uniques.push({ build, columns, name, index });
  return true;
}

/** COMMENT ON TABLE|COLUMN 이름 IS '…' (postgresql, oracle) */
function readComment(c: Cursor, ctx: Context): void {
  c.i = 2;
  const onColumn = c.accept('COLUMN');
  if (!onColumn) c.expect('TABLE');
  const parts = c.dotted();
  c.expect('IS');
  const value = c.string();
  const last = parts[parts.length - 1] as Token;
  if (!onColumn) {
    ctx.tableOf(last).table.comment = value;
    return;
  }
  const tableToken = parts[parts.length - 2];
  if (tableToken === undefined) throw new Fail(last, 'expected table.column');
  const column = ctx.tableOf(tableToken).byName.get(last.value);
  if (column === undefined)
    throw new Fail(last, `unknown column "${tableToken.value}.${last.value}"`);
  column.comment = value;
}

/** EXEC sp_addextendedproperty (mssql). MS_Description의 TABLE·COLUMN 수준만 읽고, 아니면 false(건너뛴 문) */
function readProperty(c: Cursor, ctx: Context): boolean {
  const at = c.tokens.findIndex((t) => upper(t) === 'SP_ADDEXTENDEDPROPERTY');
  const args = new Map<string, Token>();
  commaParts(c.tokens.slice(at + 1)).forEach((part, k) => {
    const named = part[0]?.value.startsWith('@') === true && isSymbol(part[1], '=');
    const key = named ? (part[0] as Token).value.slice(1).toUpperCase() : PROPERTY_ARGS[k];
    const value = part[named ? 2 : 0];
    if (key !== undefined && value !== undefined) args.set(key, value);
  });
  const arg = (key: string): string => args.get(key)?.value.toUpperCase() ?? '';
  const token = (key: string): Token => {
    const t = args.get(key);
    if (t === undefined) throw new Fail(undefined, `missing @${key.toLowerCase()}`);
    return t;
  };
  if (arg('NAME') !== 'MS_DESCRIPTION' || arg('LEVEL1TYPE') !== 'TABLE') return false;
  const build = ctx.tableOf(token('LEVEL1NAME'));
  const value = token('VALUE').value;
  if (arg('LEVEL2TYPE') === '') build.table.comment = value;
  else if (arg('LEVEL2TYPE') === 'COLUMN') columnOf(build, token('LEVEL2NAME')).comment = value;
  else return false;
  return true;
}
