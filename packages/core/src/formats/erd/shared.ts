// erd 파서와 직렬화기가 함께 쓰는 규칙: 관계 기호, 기본 ID 규칙, 참조 이름, 끝 구역 대상 키, 속성 목록 (design.md §4).
// 두 쪽이 같은 함수를 써야 "기본 규칙과 다른 ID만 @id에 쓴다"(D-5)가 어긋나지 않는다.
import type { ChildCardinality, ParentCardinality, Table } from '../../model/types.js';
import type { LineReader } from './text.js';
import { writeName } from './text.js';

// ── 관계 기호 (plan.md §C.1, Mermaid erDiagram 모양) ──────────────────────────

const PARENT_SYMBOL: Record<ParentCardinality, string> = {
  one: '||',
  zeroOrOne: '|o',
  zeroOrMany: '}o',
  oneOrMany: '}|',
};
const CHILD_SYMBOL: Record<ChildCardinality, string> = {
  zeroOrMany: 'o{',
  oneOrMany: '|{',
  one: '||',
  zeroOrOne: 'o|',
};

export function relationshipSymbol(
  parent: ParentCardinality,
  identifying: boolean,
  child: ChildCardinality,
): string {
  return `${PARENT_SYMBOL[parent]}${identifying ? '--' : '..'}${CHILD_SYMBOL[child]}`;
}

/** 기호 6글자를 읽는다. 모르는 기호는 null(모르는 열거값은 거부한다 — 사용자 결정, progress.md). */
export function readRelationshipSymbol(
  symbol: string,
): { parent: ParentCardinality; identifying: boolean; child: ChildCardinality } | null {
  const parent = lookup(PARENT_SYMBOL, symbol.slice(0, 2));
  const line = symbol.slice(2, 4);
  const child = lookup(CHILD_SYMBOL, symbol.slice(4, 6));
  if (parent === null || child === null || (line !== '--' && line !== '..')) return null;
  return { parent, identifying: line === '--', child };
}

function lookup<K extends string>(table: Record<K, string>, symbol: string): K | null {
  for (const key of Object.keys(table) as K[]) if (table[key] === symbol) return key;
  return null;
}

// ── 기본 ID 규칙 (design.md §4.3) ──────────────────────────────────────────

export function defaultTableId(physicalName: string): string {
  return physicalName;
}

export function defaultColumnId(tableId: string, physicalName: string): string {
  return `${tableId}.${physicalName}`;
}

export function defaultIndexId(tableId: string, indexName: string): string {
  return `${tableId}:ix:${indexName}`;
}

/**
 * 관계의 기본 ID 목록. `부모ID(컬럼ID,…)-자식ID(컬럼ID,…)`이고, 같은 끝점이 두 번째부터 나오면 `#2`, `#3`을 붙인다.
 * 번호는 실제 ID와 관계없이 끝점이 같은 관계의 모델 배열 순서로 매긴다.
 */
export function defaultRelationshipIds(
  rels: readonly {
    parentTableId: string;
    parentColumnIds: readonly string[];
    childTableId: string;
    childColumnIds: readonly string[];
  }[],
): string[] {
  const bases = rels.map(
    (r) =>
      `${r.parentTableId}(${r.parentColumnIds.join(',')})-${r.childTableId}(${r.childColumnIds.join(',')})`,
  );
  return withOccurrence(bases).map(([base, n]) => (n === 1 ? base : `${base}#${n}`));
}

/** 같은 값이 몇 번째로 나왔는지(1부터)를 붙인다. */
export function withOccurrence(keys: readonly string[]): [string, number][] {
  const seen = new Map<string, number>();
  return keys.map((key) => {
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    return [key, n];
  });
}

// ── 테이블 참조 이름 (design.md §4.4) ───────────────────────────────────────

// @MX:NOTE: [AUTO] 테이블 참조 이름 규칙 — 처음 나온 물리명은 그대로, 같은 물리명의 두 번째부터는 `이름#N`
// (N은 2부터, 어느 테이블의 실제 물리명과도 겹치지 않고 아직 쓰지 않은 가장 작은 수). 실제 물리명은 `[name: "…"]`로 보존한다.
// 참조 이름이 테이블 순서에 기대므로, 중복 물리명 묶음 안에서 이름을 바꾸면 같은 묶음의 다른 테이블 참조 이름도 바뀐다.
export function tableReferenceNames(tables: readonly Table[]): string[] {
  const physical = new Set(tables.map((t) => t.physicalName));
  const used = new Set<string>();
  return tables.map((t) => {
    if (!used.has(t.physicalName)) {
      used.add(t.physicalName);
      return t.physicalName;
    }
    for (let n = 2; ; n++) {
      const candidate = `${t.physicalName}#${n}`;
      if (!physical.has(candidate) && !used.has(candidate)) {
        used.add(candidate);
        return candidate;
      }
    }
  });
}

// ── 끝 구역 대상 키 ─────────────────────────────────────────────────────────

/**
 * 관계를 가리키는 키. `부모참조(컬럼, …)-자식참조(컬럼, …)`이고 같은 키의 두 번째부터 `#N`을 붙인다.
 * `matchKey`는 파서가 `@id rel`·`@ext rel` 줄과 관계를 맞출 때 쓰는 비교용 문자열이다.
 */
export interface RelationshipKey {
  parentRef: string;
  parentColumns: string[];
  childRef: string;
  childColumns: string[];
  occurrence: number;
}

export function writeRelationshipKey(key: RelationshipKey): string {
  const end = (ref: string, cols: readonly string[]): string =>
    `${writeName(ref)}(${cols.map(writeName).join(', ')})`;
  const suffix = key.occurrence === 1 ? '' : `#${key.occurrence}`;
  return `${end(key.parentRef, key.parentColumns)}-${end(key.childRef, key.childColumns)}${suffix}`;
}

export function relationshipMatchKey(key: RelationshipKey): string {
  return JSON.stringify([
    key.parentRef,
    key.parentColumns,
    key.childRef,
    key.childColumns,
    key.occurrence,
  ]);
}

/** 관계 키를 읽는다. 끝의 `#N`은 생략하면 1이다. */
export function readRelationshipKey(reader: LineReader): RelationshipKey {
  const parentRef = reader.readName('parent table');
  const parentColumns = readNameList(reader, '(', ')');
  reader.expectChar('-');
  const childRef = reader.readName('child table');
  const childColumns = readNameList(reader, '(', ')');
  return { parentRef, parentColumns, childRef, childColumns, occurrence: readOccurrence(reader) };
}

/** 이름 뒤에 바로 붙은 `#N`을 읽는다. 없으면 1. */
export function readOccurrence(reader: LineReader): number {
  if (reader.peekRaw() !== '#') return 1;
  reader.position = reader.position + 1;
  const start = reader.position;
  const word = reader.tryWord();
  if (word === null || !/^\d+$/.test(word) || Number(word) < 2) {
    reader.fail('expected an occurrence number after "#"', 29, start);
  }
  return Number(word);
}

export function writeOccurrence(name: string, occurrence: number): string {
  return occurrence === 1 ? writeName(name) : `${writeName(name)}#${occurrence}`;
}

// ── 컬럼 참조 `<테이블 참조>.<컬럼 물리명>` (@ext 컬럼 대상, @dbtype — SPEC-DB-001 design.md §4.2) ──────
// 테이블 참조는 tableReferenceNames 규칙(겹치는 물리명은 `이름#N`), 컬럼은 그 테이블에서 물리명이 같은 첫 컬럼이다.
// 두 줄 종류가 같은 함수를 써야 같은 컬럼을 같은 글자로 가리킨다.

export function writeColumnRef(tableRef: string, columnName: string): string {
  return `${writeName(tableRef)}.${writeName(columnName)}`;
}

export function readColumnRef(reader: LineReader): { ref: string; column: string } {
  const ref = reader.readName('table name');
  if (reader.peekRaw() !== '.') reader.fail('expected "."', 21, undefined, ['.']);
  reader.position = reader.position + 1;
  return { ref, column: reader.readName('column name') };
}

export function findColumnByName<T extends { physicalName: string }>(
  columns: readonly T[] | undefined,
  name: string,
): T | undefined {
  return columns?.find((c) => c.physicalName === name);
}

/** `open 이름, 이름, … close` 목록. 빈 목록도 된다. */
export function readNameList(reader: LineReader, open: string, close: string): string[] {
  reader.expectChar(open);
  const names: string[] = [];
  if (reader.tryChar(close)) return names;
  do names.push(reader.readName());
  while (reader.tryChar(','));
  reader.expectChar(close);
  return names;
}

// ── 속성 목록 `[키, 키: 값, …]` ──────────────────────────────────────────────

export type AttrValue =
  | { kind: 'flag' }
  | { kind: 'string'; value: string }
  | { kind: 'number'; value: number }
  | { kind: 'word'; value: string }
  | { kind: 'names'; value: string[] };

export interface Attr {
  key: string;
  value: AttrValue;
  column: number;
}

/**
 * `[ … ]` 속성 목록을 읽는다. `listKeys`에 든 키(예: `linked`)는 쉼표로 이어진 이름 목록을 값으로 받는다.
 * 목록 값은 다음 항목이 `키:` 모양일 때 끝난다. 같은 키가 두 번 나오면 오류다.
 */
export function readAttrs(reader: LineReader, listKeys: ReadonlySet<string> = EMPTY): Attr[] {
  reader.expectChar('[');
  const attrs: Attr[] = [];
  const seen = new Set<string>();
  if (reader.tryChar(']')) return attrs;
  for (;;) {
    reader.skipSpaces();
    const column = reader.position + 1;
    const key = reader.tryWord();
    if (key === null) reader.fail('expected an attribute name', 30);
    if (seen.has(key)) reader.fail(`duplicate attribute "${key}"`, 31, column - 1, [key]);
    seen.add(key);
    let value: AttrValue = { kind: 'flag' };
    if (reader.tryChar(':')) {
      value = listKeys.has(key)
        ? { kind: 'names', value: readListValue(reader) }
        : readValue(reader);
    }
    attrs.push({ key, value, column });
    if (reader.tryChar(',')) continue;
    reader.expectChar(']');
    return attrs;
  }
}

const EMPTY: ReadonlySet<string> = new Set();

function readListValue(reader: LineReader): string[] {
  const names = [reader.readName()];
  for (;;) {
    const save = reader.position;
    if (!reader.tryChar(',')) return names;
    const name = reader.tryName();
    // 다음 항목이 `키:`이면 목록이 끝난 것이다.
    if (name === null || reader.peek() === ':') {
      reader.position = save;
      return names;
    }
    names.push(name);
  }
}

function readValue(reader: LineReader): AttrValue {
  const next = reader.peek();
  if (next === '"') return { kind: 'string', value: reader.readString() };
  const number = reader.tryNumber();
  if (number !== null) return { kind: 'number', value: number };
  const name = reader.tryName();
  if (name === null) reader.fail('expected an attribute value', 32);
  return { kind: 'word', value: name };
}

/** 속성 해석 규칙. 키마다 값 종류를 정하고, 모르는 키는 오류로 거부한다. */
export type AttrType = 'bool' | 'string' | 'number' | 'names';

// @MX:NOTE: [AUTO] 모르는 속성(코드 33)의 세부 정보 둘째 칸은 받는 키 목록이다. 파서가 쓰는 속성 표(parse.ts)의
// 키를 표 순서대로 공백으로 이어 그대로 꺼낸다. CLI는 사본을 두지 않고 이 값을 쓴다(SPEC-CLI-001 DD5).
export function interpretAttrs(
  reader: LineReader,
  attrs: readonly Attr[],
  types: Readonly<Record<string, AttrType>>,
): Map<string, boolean | string | number | string[]> {
  const out = new Map<string, boolean | string | number | string[]>();
  for (const { key, value, column } of attrs) {
    const type = Object.prototype.hasOwnProperty.call(types, key) ? types[key] : undefined;
    if (type === undefined) {
      reader.fail(`unknown attribute "${key}"`, 33, column - 1, [
        key,
        Object.keys(types).join(' '),
      ]);
    }
    out.set(key, convert(reader, key, value, type, column));
  }
  return out;
}

function convert(
  reader: LineReader,
  key: string,
  value: AttrValue,
  type: AttrType,
  column: number,
): boolean | string | number | string[] {
  switch (type) {
    case 'bool':
      if (value.kind === 'flag') return true;
      if (value.kind === 'word' && (value.value === 'true' || value.value === 'false')) {
        return value.value === 'true';
      }
      break;
    case 'string':
      if (value.kind === 'string' || value.kind === 'word') return value.value;
      break;
    case 'number':
      if (value.kind === 'number') return value.value;
      break;
    case 'names':
      if (value.kind === 'names') return value.value;
      break;
  }
  return reader.fail(`invalid value for "${key}"`, 34, column - 1, [key, type]);
}
