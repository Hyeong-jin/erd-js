// 시험용 무작위 스키마 생성기 (acceptance.md 공통 조건).
// 시드를 받아 유효한 스키마를 만든다. 같은 시드는 항상 같은 스키마를 만든다.
// - 모든 선택 필드, 위치, view, meta, 모든 단계의 모르는 필드
// - 한글·이모지·따옴표·백틱이 든 이름
// - 일부 관계의 연결 컬럼(ownedChildColumnIds가 자식 컬럼의 진부분집합), 정규화된 모양으로 출력
// - 요소 종류마다 기본 규칙과 다른 ID
// "유효한 스키마"(spec.md §2): 관계 참조 누락, 소유 컬럼 불일치, 같은 테이블 안 컬럼 물리명 중복이 없다.
import type {
  ChildCardinality,
  Column,
  Group,
  Index,
  JsonValue,
  Relationship,
  Schema,
  SubjectArea,
  Table,
  UnknownFields,
  ViewSettings,
} from '../../src/model/index.js';

export interface Rng {
  /** [0, 1) 구간의 수 */
  next(): number;
  int(minInclusive: number, maxInclusive: number): number;
  bool(probability?: number): boolean;
  pick<T>(items: readonly T[]): T;
}

/** 32비트 시드 의사 난수(mulberry32). 언어 내장 난수는 쓰지 않는다. */
export function createRng(seed: number): Rng {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    bool: (probability = 0.5) => next() < probability,
    pick: (items) => {
      const item = items[Math.floor(next() * items.length)];
      if (item === undefined) throw new Error('pick from empty list');
      return item;
    },
  };
}

// 까다로운 문자가 든 이름 조각. 한글, 이모지, 큰따옴표, 작은따옴표, 백틱, 역슬래시, 줄바꿈, 탭을 포함한다.
const TRICKY_TEXT = [
  '회원',
  '주문 상세',
  '🍣 초밥',
  '👩‍💻 개발자',
  'say "hi"',
  "it's",
  '`tick`',
  'back\\slash',
  'line\nbreak',
  'tab\there',
  'mixed 한글 `a` "b" 🎉',
  '',
] as const;

const IDENTS = ['member', 'orders', 'product', 'item', 'code', 'name', 'amount', 'created_at'];

// 이름 자체도 까다로운 물리명. 백틱·따옴표·한글·이모지를 넣는다.
const TRICKY_PHYSICAL = ['회원', 'order`s', 'quote"d', 'emoji_🍣', 'with space', 'a.b'];

// 모르는 필드 키. 프로토타입 오염 시험용 키(__proto__, constructor, prototype)를 포함한다.
const UNKNOWN_KEYS = [
  'x-note',
  'x-owner',
  'vendor',
  '한글키',
  '__proto__',
  'constructor',
  'prototype',
  'extra',
  'z',
];

const DATA_TYPES = ['BIGINT', 'INT', 'VARCHAR', 'DECIMAL', 'DATE', 'TIMESTAMP', 'TEXT', 'BOOLEAN'];

// SPEC-DB-001 선택(acceptance.md 공통 조건). 모두 끄면 아래 값은 쓰이지 않고 난수 소비도 이 SPEC 전과 같다.
// sqlSafe: 식별자 모양 원문 타입(필드 인자만), 왕복 가능한 기본값, `"` 없는 물리명
const SQL_SAFE_TYPES = [...DATA_TYPES, 'TINYINT', 'MONEY_X'];
const SQL_SAFE_DEFAULTS = ['0', '1', '-1', "'abc'", 'CURRENT_TIMESTAMP'];
const SQL_SAFE_PHYSICAL = TRICKY_PHYSICAL.filter((name) => !name.includes('"'));
// 재정의: sqlSafe면 DB별 목록(그 DB에서 한 타입으로 읽히는 값), 아니면 까다로운 글자를 섞은 목록. 빈 글자는 만들지 않는다
const SQL_SAFE_OVERRIDES: Record<string, string> = {
  mssql: 'nvarchar(max)',
  mysql: 'MEDIUMTEXT',
  oracle: 'VARCHAR2(100 CHAR)',
  postgresql: 'VARCHAR(255)',
  sqlite: 'NUMERIC',
};
const DATABASE_KEYS = Object.keys(SQL_SAFE_OVERRIDES);
const OVERRIDE_TEXT = [
  'VARCHAR2(255 CHAR)',
  'nvarchar(max)',
  'TINYINT(1)',
  'NUMBER(12)',
  '한글 타입',
  'say "hi"',
  'back`tick',
];
const CHILD_CARDINALITIES: readonly ChildCardinality[] = [
  'zeroOrMany',
  'oneOrMany',
  'one',
  'zeroOrOne',
];

/** 객체에 키를 "자기 속성"으로 정의한다. __proto__ 키도 프로토타입을 바꾸지 않고 보통 속성이 된다. */
function setOwn(target: Record<string, unknown>, key: string, value: unknown): void {
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

function text(rng: Rng): string {
  return rng.bool(0.5) ? rng.pick(TRICKY_TEXT) : `${rng.pick(IDENTS)}_${rng.int(0, 999)}`;
}

/** 0이 아닌 유한한 수(-0, NaN, Infinity는 JSON으로 표현할 수 없으므로 만들지 않는다). */
function finiteNumber(rng: Rng): number {
  const value = rng.bool() ? rng.int(-100000, 100000) : (rng.next() - 0.5) * 1e6;
  return Object.is(value, -0) ? 0 : value;
}

function jsonValue(rng: Rng, depth: number): JsonValue {
  const kind = rng.int(0, depth > 1 ? 4 : 6);
  switch (kind) {
    case 0:
      return text(rng);
    case 1:
      return finiteNumber(rng);
    case 2:
      return rng.bool();
    case 3:
    case 4:
      return null;
    case 5:
      return Array.from({ length: rng.int(0, 3) }, () => jsonValue(rng, depth + 1));
    default:
      return jsonObject(rng, depth + 1, IDENTS.concat(UNKNOWN_KEYS));
  }
}

function jsonObject(
  rng: Rng,
  depth: number,
  keys: readonly string[],
): { [key: string]: JsonValue } {
  const out: Record<string, JsonValue> = {};
  const count = rng.int(1, 3);
  for (let i = 0; i < count; i++) setOwn(out, rng.pick(keys), jsonValue(rng, depth));
  return out;
}

function maybeExtra(rng: Rng): { extra?: UnknownFields } {
  return rng.bool(0.4) ? { extra: jsonObject(rng, 0, UNKNOWN_KEYS) } : {};
}

function maybe<K extends string, V>(rng: Rng, key: K, make: () => V): { [P in K]?: V } {
  return (rng.bool() ? { [key]: make() } : {}) as { [P in K]?: V };
}

/** 기본 규칙(테이블ID = 물리명 등)과 다른 ID를 섞어 만든다. */
function elementId(rng: Rng, defaultId: string, prefix: string, serial: number): string {
  return rng.bool(0.5) ? defaultId : `${prefix}-${serial}-${rng.int(0, 99999).toString(36)}`;
}

function makeColumn(
  rng: Rng,
  tableId: string,
  physicalName: string,
  serial: number,
  options: RandomSchemaOptions,
): Column {
  const safe = options.sqlSafe === true;
  const primaryKey = rng.bool(0.3);
  const column: Column = {
    id: elementId(rng, `${tableId}.${physicalName}`, 'col', serial),
    ...maybe(rng, 'logicalName', () => text(rng)),
    physicalName,
    dataType: rng.pick(safe ? SQL_SAFE_TYPES : DATA_TYPES),
    ...maybe(rng, 'length', () => rng.int(1, 4000)),
    ...maybe(rng, 'precision', () => rng.int(1, 38)),
    ...maybe(rng, 'scale', () => rng.int(0, 10)),
    nullable: primaryKey ? false : rng.bool(),
    primaryKey,
    ...maybe(rng, 'unique', () => rng.bool()),
    ...maybe(rng, 'autoIncrement', () => rng.bool()),
    ...maybe(rng, 'defaultValue', () => (safe ? rng.pick(SQL_SAFE_DEFAULTS) : text(rng))),
    ...maybe(rng, 'comment', () => text(rng)),
    ...maybeExtra(rng),
  };
  // 재정의는 기존 난수를 다 쓴 뒤에만 뽑는다(선택을 끄면 소비가 그대로다). 다섯 DB 키 하나 이상, 빈 묶음 없음
  if (options.overrides === true && rng.bool(0.5)) {
    const keys = shuffled(rng, DATABASE_KEYS).slice(0, rng.int(1, 3));
    column.physicalTypes = Object.fromEntries(
      keys.map((key) => [
        key,
        safe ? (SQL_SAFE_OVERRIDES[key] as string) : rng.pick(OVERRIDE_TEXT),
      ]),
    );
  }
  return column;
}

function physicalName(rng: Rng, used: Set<string>, safe = false): string {
  // 같은 범위 안에서 겹치지 않는 물리명. sqlSafe면 `"`가 든 이름을 뺀 목록에서 고른다(난수 소비는 같다).
  for (;;) {
    const base = rng.bool(0.2)
      ? rng.pick(safe ? SQL_SAFE_PHYSICAL : TRICKY_PHYSICAL)
      : rng.pick(IDENTS);
    const name = rng.bool(0.5) ? base : `${base}_${rng.int(1, 99)}`;
    if (!used.has(name)) {
      used.add(name);
      return name;
    }
  }
}

function makeTable(
  rng: Rng,
  serial: number,
  tableNames: Set<string>,
  groups: Group[],
  options: RandomSchemaOptions,
): Table {
  // 테이블 물리명 중복(design.md §4.4)은 선택 사항이다. 끄면 난수 소비가 M1과 같아 기존 스키마가 그대로 나온다.
  // sqlSafe는 중복을 늘 끈다(SPEC-DB-001 design.md §8.5 이름 유일성 조건).
  const safe = options.sqlSafe === true;
  const duplicate =
    options.duplicateTableNames === true && !safe && tableNames.size > 0 && rng.bool(0.3);
  const tablePhysical = duplicate
    ? duplicateName(rng, tableNames)
    : physicalName(rng, tableNames, safe);
  // 중복 이름 테이블은 ID가 겹치지 않게 항상 기본 규칙과 다른 ID를 준다(ID 중복은 다른 종류의 이상이다).
  const id = duplicate
    ? `tbl-dup-${serial}-${rng.int(0, 99999).toString(36)}`
    : elementId(rng, tablePhysical, 'tbl', serial);
  const columnNames = new Set<string>();
  // sqlSafe: 테이블마다 컬럼 1개 이상(난수 호출 수는 같다)
  const columns = Array.from({ length: rng.int(safe ? 1 : 0, 6) }, (_, i) =>
    makeColumn(rng, id, physicalName(rng, columnNames, safe), serial * 100 + i, options),
  );
  const indexes: Index[] | undefined =
    columns.length > 0 && rng.bool(0.5)
      ? Array.from({ length: rng.int(0, 2) }, (_, i) => {
          const name = `ix_${i}_${rng.int(0, 99)}`;
          // 난수 순서를 지킨다: ID → 컬럼 부분집합 (이 SPEC 전 생성기와 같은 순서)
          const ixId = elementId(rng, `${id}:ix:${name}`, 'ix', serial * 10 + i);
          const picked = subset(rng, columns);
          return {
            id: ixId,
            name,
            // sqlSafe: 색인마다 컬럼 1개 이상. 비면 첫 컬럼을 쓴다(난수를 더 쓰지 않는다)
            columnIds: (safe && picked.length === 0 ? columns.slice(0, 1) : picked).map(
              (c) => c.id,
            ),
            ...maybe(rng, 'unique', () => rng.bool()),
            ...maybeExtra(rng),
          };
        })
      : undefined;
  return {
    id,
    ...maybe(rng, 'logicalName', () => text(rng)),
    physicalName: tablePhysical,
    ...maybe(rng, 'comment', () => text(rng)),
    columns,
    ...(indexes === undefined ? {} : { indexes }),
    ...maybe(rng, 'position', () => ({
      x: finiteNumber(rng),
      y: finiteNumber(rng),
      ...maybeExtra(rng),
    })),
    ...maybe(rng, 'color', () => `#${rng.int(0, 0xffffff).toString(16).padStart(6, '0')}`),
    ...maybe(rng, 'collapsed', () => rng.bool()),
    ...(groups.length > 0 && rng.bool() ? { groupId: rng.pick(groups).id } : {}),
    ...maybeExtra(rng),
  };
}

/** 배열 순서를 지킨 무작위 부분집합(빈 집합 포함). */
function subset<T>(rng: Rng, items: readonly T[]): T[] {
  return items.filter(() => rng.bool());
}

/** 순서를 섞은 사본 */
function shuffled<T>(rng: Rng, items: readonly T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [copy[i], copy[j]] = [copy[j] as T, copy[i] as T];
  }
  return copy;
}

function makeRelationship(rng: Rng, tables: readonly Table[], serial: number): Relationship | null {
  const parents = tables.filter((t) => t.columns.length > 0);
  const children = tables.filter((t) => t.columns.length > 0);
  if (parents.length === 0) return null;
  const parent = rng.pick(parents);
  // 자기 참조도 만든다.
  const child = rng.bool(0.15) ? parent : rng.pick(children);
  const k = rng.int(1, Math.min(2, parent.columns.length, child.columns.length));
  const parentColumnIds = shuffled(rng, parent.columns)
    .slice(0, k)
    .map((c) => c.id);
  const childColumnIds = shuffled(rng, child.columns)
    .slice(0, k)
    .map((c) => c.id);

  // 소유 목록: 없음(전부 소유) / 진부분집합(연결 컬럼 있음) — 정규화된 모양으로만 만든다.
  const owned = rng.bool(0.5) ? childColumnIds.filter(() => rng.bool()) : childColumnIds;
  const ownedField = owned.length === childColumnIds.length ? {} : { ownedChildColumnIds: owned };

  const defaultId = `${parent.id}(${parentColumnIds.join(',')})-${child.id}(${childColumnIds.join(',')})`;
  return {
    id: elementId(rng, defaultId, 'rel', serial),
    ...maybe(rng, 'name', () => text(rng)),
    parentTableId: parent.id,
    parentColumnIds,
    childTableId: child.id,
    childColumnIds,
    ...ownedField,
    identifying: rng.bool(0.3),
    parentCardinality: rng.bool() ? 'one' : 'zeroOrOne',
    childCardinality: rng.pick(CHILD_CARDINALITIES),
    ...maybe(rng, 'onDelete', () => rng.pick(['CASCADE', 'SET NULL', 'RESTRICT'])),
    ...maybe(rng, 'onUpdate', () => rng.pick(['CASCADE', 'NO ACTION'])),
    ...maybeExtra(rng),
  };
}

function makeView(rng: Rng, areas: readonly SubjectArea[]): ViewSettings {
  return {
    names: rng.pick(['logical', 'physical', 'both'] as const),
    notation: rng.pick(['ie', 'idef1x'] as const),
    // 항목 목록: 키 없음(정하지 않음)과 값(빈 목록 포함)을 모두 만든다(AC-CORE-001, SPEC-CORE-001 0.7.0)
    ...maybe(rng, 'visibleFields', () => subset(rng, ['type', 'pk', 'nn', 'comment', 'default'])),
    ...maybe(rng, 'viewport', () => ({
      x: finiteNumber(rng),
      y: finiteNumber(rng),
      zoom: rng.int(1, 400) / 100,
      ...maybeExtra(rng),
    })),
    ...(areas.length > 0 && rng.bool() ? { subjectAreaId: rng.pick(areas).id } : {}),
    // 테이블 그림자: 키 없음·참·거짓 세 상태(SPEC-ENGINE-001 T-080)
    ...maybe(rng, 'tableShadow', () => rng.bool()),
    ...maybeExtra(rng),
  };
}

/**
 * 이미 쓴 테이블 물리명을 다시 쓰거나, `이름#2`처럼 erd 참조 이름과 겹칠 수 있는 이름을 만든다.
 * 후자는 직렬화기가 중복 참조 이름을 고를 때 실제 물리명과 부딪히지 않는지 시험한다.
 */
function duplicateName(rng: Rng, tableNames: Set<string>): string {
  const existing = rng.pick([...tableNames]);
  if (rng.bool(0.8)) return existing;
  const name = `${existing}#${rng.int(2, 3)}`;
  tableNames.add(name);
  return name;
}

export interface RandomSchemaOptions {
  /** 테이블 물리명 중복을 섞는다(design.md §4.4, spec.md §2 "유효한 스키마"에 들어가는 경고). 기본은 끔 */
  duplicateTableNames?: boolean;
  /** SPEC-DB-001: 스키마에 다섯 DB 중 하나를 대상으로 넣는다. 기본은 끔 */
  target?: boolean;
  /** SPEC-DB-001: 컬럼 일부에 다섯 DB 키의 재정의를 하나 이상 넣는다. 빈 묶음은 만들지 않는다. 기본은 끔 */
  overrides?: boolean;
  /**
   * SPEC-DB-001: design.md §8.5 "왕복 가능한 스키마"만 만든다. 기본은 끔.
   * 구조: 테이블 1개 이상, 테이블마다 컬럼 1개 이상, 색인마다 컬럼 1개 이상, 물리명에 `"` 없음, 테이블 물리명 중복 끔.
   * 값: 기본값·재정의는 목록에서, 원문 타입은 식별자 모양 이름과 필드 인자만, 길이·정밀도·소수 자릿수는 정수만
   */
  sqlSafe?: boolean;
  /**
   * SPEC-REL-001: 관계 일부에 constraintName·phrase·route(빈 값 없이, 뜻이 틀린 값 포함)를 넣는다. 기본은 끔.
   * 시드에서 따로 만든 난수열로 뽑으므로 끄면 기존 출력과 같다
   */
  relationshipFields?: boolean;
  /**
   * SPEC-REL-001 M1b: 관계 절반에 DDL로 왕복할 수 있는 제약 이름(식별자 모양, 한글, 예약어, 대소문자만 다른 겹침)을 넣는다. 기본은 끔.
   * relationshipFields와 같이 시드에서 따로 만든 난수열로 뽑으므로 끄면 기존 출력과 같다(DDL 왕복 시험용)
   */
  constraintNames?: boolean;
  /**
   * SPEC-STYLE-001: 컬럼 일부에 정규형 꾸밈(`true` 플래그, 팔레트 이름과 팔레트 밖 이름, 중첩 모르는 키)을 넣는다. 기본은 끔.
   * 시드에서 따로 만든 난수열로 뽑으므로 끄면 기존 출력과 같다
   */
  columnStyles?: boolean;
}

const STYLE_COLORS = ['red', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink', 'gray', 'orange'];
const STYLE_FLAGS = ['bold', 'italic', 'underline', 'strike'] as const;

/** SPEC-STYLE-001 컬럼 꾸밈 하나. 빈 꾸밈은 만들지 않는다(정규형) */
function columnStyle(rng: Rng): NonNullable<Column['style']> {
  const style: NonNullable<Column['style']> = {};
  for (const flag of STYLE_FLAGS) if (rng.bool(0.4)) style[flag] = true;
  if (rng.bool(0.4)) style.color = rng.pick(STYLE_COLORS);
  if (rng.bool(0.4)) style.fill = rng.pick(STYLE_COLORS);
  if (rng.bool(0.15)) style.extra = jsonObject(rng, 0, UNKNOWN_KEYS);
  if (Object.keys(style).length === 0) style.bold = true;
  return style;
}

const CONSTRAINT_NAMES = ['fk_a', 'FK_A', 'fk_member', '제약', 'check', 'uq_x'];

const SIDES = ['left', 'right', 'top'];

/** SPEC-REL-001 새 관계 필드. 각 필드는 절반 확률로 넣고, 칸도 하나 이상 고른다 */
function relationshipFields(rng: Rng): Partial<Relationship> {
  const out: Partial<Relationship> = {};
  if (rng.bool()) out.constraintName = rng.bool(0.8) ? `fk_${rng.int(0, 99)}` : text(rng) || 'fk';
  if (rng.bool()) {
    out.phrase = rng.bool() ? { parent: text(rng) || '가진다' } : { child: text(rng) || '속한다' };
    if (rng.bool()) out.phrase = { parent: '가진다', child: '속한다' };
  }
  if (rng.bool()) {
    const route: NonNullable<Relationship['route']> = {};
    if (rng.bool()) route.parentSide = rng.pick(SIDES);
    if (rng.bool()) route.childSide = rng.pick(SIDES);
    if (rng.bool() || Object.keys(route).length === 0) {
      route.laneOffset = rng.bool(0.8) ? rng.int(1, 400) / 4 : -rng.int(0, 10);
    }
    out.route = route;
  }
  return out;
}

/** 시드 하나로 유효한 무작위 스키마를 만든다. */
export function randomSchema(seed: number, options: RandomSchemaOptions = {}): Schema {
  const rng = createRng(seed);
  const groups: Group[] = Array.from({ length: rng.int(0, 2) }, (_, i) => ({
    id: elementId(rng, `g${i}`, 'grp', i),
    name: text(rng),
    ...maybe(rng, 'color', () => `#${rng.int(0, 0xffffff).toString(16).padStart(6, '0')}`),
    ...maybe(rng, 'collapsed', () => rng.bool()),
    ...maybeExtra(rng),
  }));

  const tableNames = new Set<string>();
  // sqlSafe: 테이블 1개 이상(난수 호출 수는 같다)
  const tables = Array.from({ length: rng.int(options.sqlSafe === true ? 1 : 0, 6) }, (_, i) =>
    makeTable(rng, i, tableNames, groups, options),
  );

  const relationships: Relationship[] = [];
  const relationshipIds = new Set<string>();
  const relationshipCount = rng.int(0, tables.length + 1);
  for (let i = 0; i < relationshipCount; i++) {
    const rel = makeRelationship(rng, tables, i);
    if (rel === null) continue;
    // sqlSafe(유효한 스키마)는 관계 ID를 유일하게 둔다(같은 ID는 불러오기 검사 REL_ID_DUPLICATE 무효). 겹치면 난수를 더 쓰지 않고
    // 순번 ID로 바꾼다. 기본 동작은 그대로 둔다(시드별 출력 지문 고정, random-schema.test.ts)
    const clash = options.sqlSafe === true && relationshipIds.has(rel.id);
    const unique = clash ? { ...rel, id: `rel-${i}_dup` } : rel;
    relationshipIds.add(unique.id);
    relationships.push(unique);
  }

  const subjectAreas: SubjectArea[] = Array.from({ length: rng.int(0, 2) }, (_, i) => ({
    id: elementId(rng, `area${i}`, 'area', i),
    name: text(rng),
    tableIds: subset(rng, tables).map((t) => t.id),
    ...maybeExtra(rng),
  }));

  const result: Schema = {
    version: 1,
    tables,
    relationships,
    groups,
    subjectAreas,
    ...maybe(rng, 'view', () => makeView(rng, subjectAreas)),
    ...maybe(rng, 'meta', () => jsonObject(rng, 0, IDENTS.concat(UNKNOWN_KEYS))),
    ...maybeExtra(rng),
  };
  // 대상은 기존 난수를 다 쓴 뒤에 뽑는다(선택을 끄면 소비가 그대로다)
  if (options.target === true) result.target = rng.pick(DATABASE_KEYS);
  if (options.relationshipFields === true) {
    const fieldRng = createRng(seed ^ 0x2e1f);
    result.relationships = relationships.map((r) => ({ ...r, ...relationshipFields(fieldRng) }));
  }
  if (options.constraintNames === true) {
    const nameRng = createRng(seed ^ 0x5a17);
    result.relationships = result.relationships.map((r) =>
      nameRng.bool() ? { ...r, constraintName: nameRng.pick(CONSTRAINT_NAMES) } : r,
    );
  }
  if (options.columnStyles === true) {
    const styleRng = createRng(seed ^ 0x57e1);
    result.tables = result.tables.map((t) => ({
      ...t,
      columns: t.columns.map((c) =>
        styleRng.bool(0.4) ? { ...c, style: columnStyle(styleRng) } : c,
      ),
    }));
  }
  return result;
}
