// erd 직렬화기 — 표준 모양 (plan.md §C.1 "표준 모양 규칙", design.md §4.2~§4.4, REQ-CORE-006·007).
//
// 순서: 머리줄 → @target → 테이블 → 관계 → 그룹 → 주제 영역 → 물건 선언 → `---` → @pos → @apos → @box → @id → @dbtype → @view → @meta → @ext
// (`@ext` 안 차례: schema → view → viewport → 테이블마다 → 관계 → 그룹 → 영역 → 물건. 물건 줄은 SPEC-CANVAS-001 design.md §2.3, 물건이 없으면 하나도 쓰지 않는다).
// (`@target`·`@dbtype`은 SPEC-DB-001 design.md §4.3. 대상·재정의가 없으면 두 줄 종류를 하나도 쓰지 않는다).
// 토큰 사이는 공백 하나, 들여쓰기 두 칸, LF, 마지막 줄 뒤에 줄바꿈 하나(빈 줄 없음). 손으로 쓴 공백·주석·순서는 보존하지 않는다.
import { getOwn } from '../../model/own-property.js';
import { isManyEnd } from '../../model/relationship-columns.js';
import type {
  CanvasLineEnd,
  CanvasObject,
  Column,
  Index,
  JsonValue,
  Relationship,
  Schema,
  Table,
  UnknownFields,
} from '../../model/types.js';
import { canonicalJson, encodePromotedFields, encodeSchemaObject } from '../object-codec.js';
import type { ObjectKind } from '../object-codec.js';
import {
  defaultColumnId,
  defaultIndexId,
  defaultRelationshipIds,
  defaultTableId,
  relationshipSymbol,
  tableReferenceNames,
  withOccurrence,
  writeColumnRef,
  writeOccurrence,
  writeRelationshipKey,
} from './shared.js';
import type { RelationshipKey } from './shared.js';
import { aposLine, posLine, writeName, writeNumber, writeString } from './text.js';

/** 직렬화 중 테이블 하나에 대해 미리 계산한 값 */
interface TableInfo {
  table: Table;
  ref: string;
  /** 컬럼 ID → 컬럼(처음 나온 것) */
  columnsById: Map<string, Column>;
  /** 인덱스마다 끝 구역에서 가리키는 키(`참조.이름#N`) */
  indexKeys: string[];
  /** 이 테이블에서만 나오는 줄들. 구역마다 줄바꿈으로 이은 글이고, 줄이 없으면 빈 글 */
  lines: { body: string; pos: string; ids: string; indexIds: string; dbTypes: string; ext: string };
}

/** 관계 하나에서 나오는 줄과, 그 줄을 만들 때 쓴 두 테이블 */
interface RelationshipText {
  parent: TableInfo;
  child: TableInfo;
  line: string;
  /** 끝 구역에서 이 관계를 가리키는 키(`#N` 앞까지). 테이블·컬럼 이름이 같은 관계끼리만 같다 */
  key: string;
  /** 기본 관계 ID(`#N` 앞까지) */
  defaultId: string;
}

// @MX:ANCHOR: [AUTO] erd 직렬화기 진입점 — erd 어댑터, 호스트의 블록 다시 쓰기, 클립보드 조각(M6), 속성 테스트가 모두 이 함수를 쓴다.
// @MX:REASON: REQ-CORE-006 바이트 결정성과 REQ-CORE-007 줄 단위 변경의 유일한 구현이다. 줄 순서·속성 순서·기본값 생략 규칙을 바꾸면 이미 저장된 모든 블록의 표준 모양이 바뀐다.
// SPEC-DB-001(REQ-DB-006·008)로 `@target`(머리줄 바로 다음)과 `@dbtype`(@id 뒤·@view 앞, 테이블 모델 순서 → 컬럼 순서 → DB 키 사전 순)이 더해졌다.
// 대상·재정의가 없는 스키마는 새 줄을 하나도 만들지 않아야 예전 블록의 바이트가 그대로다(AC-DB-008 비교 묶음).
// @MX:NOTE: [AUTO] 결정성 계약 — 출력은 모델 배열 순서와 고정 키 순서만 따른다. 해시·시각·Map 반복 순서에 기대지 않는다.
// 줄 단위 계약 — 한 요소의 정보는 그 요소의 줄(또는 그 요소를 대상으로 하는 @pos·@id·@dbtype·@ext 줄)에만 쓴다. 다른 요소의 줄은 이름으로만 가리킨다.
// 그래서 줄 맞춤 공백을 쓰지 않고(D-4), 끝 구역 대상은 순번이 아니라 이름 키로 가리킨다.
export function serializeErd(schema: Schema): string {
  return createErdWriter()(schema);
}

// @MX:WARN: [AUTO] 되풀이해 쓰는 직렬화기 — 테이블·관계 객체마다 만든 줄을 기억해, 다음에 같은 객체가 오면 다시 만들지 않는다
// @MX:REASON: 넘긴 테이블·관계 객체를 그 자리에서 고치는 호출자가 쓰면 옛 글이 나온다. 바뀐 객체만 새로 만드는 저장소의 스키마에만 쓴다
// (에디터의 serialize). 결과는 serializeErd와 늘 바이트까지 같다
/** 앞에서 쓴 줄을 기억하는 직렬화 함수를 만든다 */
export function createErdWriter(): (schema: Schema) => string {
  const tables = new WeakMap<Table, TableInfo>();
  const relationships = new WeakMap<Relationship, RelationshipText>();
  return (schema) => writeSchema(schema, tables, relationships);
}

function writeSchema(
  schema: Schema,
  knownTables: WeakMap<Table, TableInfo>,
  knownRelationships: WeakMap<Relationship, RelationshipText>,
): string {
  // JSON 직렬화기와 같은 입력 검사(구조, 유한수, JSON 값, 알려진 필드와 겹치는 모르는 필드)를 먼저 한다.
  // 앞에서 검사한 테이블·관계는 건너뛴다. 걸리면 전체를 다시 검사해 오류의 자리 번호를 맞춘다
  try {
    encodeSchemaObject({
      ...schema,
      tables: schema.tables.filter((t) => !knownTables.has(t)),
      relationships: schema.relationships.filter((r) => !knownRelationships.has(r)),
    });
  } catch {
    encodeSchemaObject(schema);
  }

  const refs = tableReferenceNames(schema.tables);
  const tables: TableInfo[] = schema.tables.map((table, i) => {
    const ref = refs[i] as string;
    const known = knownTables.get(table);
    if (known?.ref === ref) return known;
    const info = tableInfo(table, ref);
    knownTables.set(table, info);
    return info;
  });
  const tableById = new Map<string, TableInfo>();
  for (const info of tables) if (!tableById.has(info.table.id)) tableById.set(info.table.id, info);

  const ref = (tableId: string): string => writeName(tableById.get(tableId)?.ref ?? tableId);
  const columnName = (tableId: string, columnId: string): string =>
    writeName(tableById.get(tableId)?.columnsById.get(columnId)?.physicalName ?? columnId);
  const relTexts = schema.relationships.map((rel) => {
    const parent = tableById.get(rel.parentTableId);
    const child = tableById.get(rel.childTableId);
    const known = knownRelationships.get(rel);
    if (known && known.parent === parent && known.child === child) return known;
    const text = {
      line: relationshipLine(rel, ref, columnName),
      key: writeRelationshipKey({ ...relationshipKey(rel, parent, child), occurrence: 1 }),
      defaultId: defaultRelationshipIds([rel])[0] as string,
    };
    if (parent && child) knownRelationships.set(rel, { ...text, parent, child });
    return text;
  });
  const relKeys = withOccurrence(relTexts.map((r) => r.key)).map(numbered);

  const out: string[] = [`erd ${schema.version}`];
  if (schema.target !== undefined) out.push(`@target ${writeName(schema.target)}`);
  const pushLines = (name: keyof TableInfo['lines']): void => {
    for (const { lines } of tables) if (lines[name] !== '') out.push(lines[name]);
  };
  pushLines('body');
  for (const { line } of relTexts) out.push(line);
  for (const group of schema.groups) {
    const members = tables.filter((t) => t.table.groupId === group.id).map((t) => writeName(t.ref));
    const attrs = attrList([
      group.color === undefined ? null : `color: ${writeString(group.color)}`,
      group.fill === undefined ? null : `fill: ${writeString(group.fill)}`,
      boolAttr('collapsed', group.collapsed),
    ]);
    out.push(
      `group ${writeName(group.id)} ${writeString(group.name)}${attrs} ${braceList(members)}`,
    );
  }
  for (const area of schema.subjectAreas) {
    out.push(
      `area ${writeName(area.id)} ${writeString(area.name)} ${braceList(area.tableIds.map(ref))}`,
    );
  }
  const objects = schema.canvasObjects ?? [];
  for (const object of objects) out.push(objectLine(object));

  out.push('---');
  pushLines('pos');
  // @MX:NOTE: [AUTO] @apos 줄 차례(SPEC-AREA-001 design.md §2.2) — 마지막 @pos 다음, 첫 @id 앞. 영역 모델 차례, 그 안에서 tableIds 차례.
  // 탭 자리가 없는 영역은 줄이 없으므로 탭 자리 없는 문서는 이 SPEC 전 빌드와 바이트까지 같다(REQ-AREA-002, AC-AREA-002 (2)(3))
  for (const area of schema.subjectAreas) {
    for (const id of area.tableIds) {
      const at = getOwn(area.positions, id);
      if (at === undefined) continue;
      out.push(aposLine(area.id, tableById.get(id)?.ref ?? id, at));
    }
  }
  // 물건 자리(SPEC-CANVAS-001 design.md §2.3): 마지막 @apos 다음, 첫 @id 앞, 물건 배열 차례. text는 높이가 없다.
  // 선은 `@line <ID> <끝> <끝>`(M6): 붙은 끝은 물건 ID 또는 테이블 참조 이름, 자유 끝은 `(x y)`
  const objectIds = new Set(objects.map((o) => o.id));
  const lineEnd = (end: CanvasLineEnd): string => {
    if ('ref' in end) return objectIds.has(end.ref) ? writeName(end.ref) : ref(end.ref);
    return `(${writeNumber(end.x)} ${writeNumber(end.y)})`;
  };
  for (const object of objects) {
    if (object.kind === 'line') {
      out.push(`@line ${writeName(object.id)} ${lineEnd(object.from)} ${lineEnd(object.to)}`);
      continue;
    }
    const { id, x, y, w, h } = object;
    const size = h === undefined ? writeNumber(w) : `${writeNumber(w)} ${writeNumber(h)}`;
    out.push(`@box ${writeName(id)} ${writeNumber(x)} ${writeNumber(y)} ${size}`);
  }
  pushLines('ids');
  pushLines('indexIds');
  const defaults = withOccurrence(relTexts.map((r) => r.defaultId)).map(numbered);
  schema.relationships.forEach((rel, i) => {
    if (rel.id !== defaults[i]) out.push(`@id rel ${relKeys[i] as string} ${writeName(rel.id)}`);
  });
  pushLines('dbTypes');
  if (schema.view !== undefined) out.push(viewLine(schema.view));
  if (schema.meta !== undefined) out.push(`@meta ${json(schema.meta, '$.meta')}`);
  writeExtras(out, schema, tables, relKeys);

  return `${out.join('\n')}\n`;
}

function firstById<T extends { id: string }>(items: readonly T[]): Map<string, T> {
  const map = new Map<string, T>();
  for (const item of items) if (!map.has(item.id)) map.set(item.id, item);
  return map;
}

/** 두 번째부터 `#N`을 붙인다 */
const numbered = ([text, n]: readonly [string, number]): string =>
  n === 1 ? text : `${text}#${n}`;

function tableInfo(table: Table, ref: string): TableInfo {
  const columnsById = firstById(table.columns);
  const indexKeys = withOccurrence((table.indexes ?? []).map((ix) => ix.name)).map(
    ([name, n]) => `${writeName(ref)}.${writeOccurrence(name, n)}`,
  );
  return {
    table,
    ref,
    columnsById,
    indexKeys,
    lines: {
      body: tableLines(table, ref, columnsById).join('\n'),
      pos: table.position === undefined ? '' : posLine(ref, table.position),
      ids: idLine(table, ref),
      indexIds: indexIdLines(table, indexKeys).join('\n'),
      dbTypes: dbTypeLines(table, ref).join('\n'),
      ext: tableExtLines(table, ref, indexKeys).join('\n'),
    },
  };
}

function tableLines(table: Table, ref: string, columnsById: ReadonlyMap<string, Column>): string[] {
  const attrs = attrList([
    ref === table.physicalName ? null : `name: ${writeString(table.physicalName)}`,
    table.color === undefined ? null : `color: ${writeString(table.color)}`,
    boolAttr('collapsed', table.collapsed),
    table.comment === undefined ? null : `note: ${writeString(table.comment)}`,
    // 빈 인덱스 목록(`indexes: []`)과 인덱스 없음(필드 없음)을 가르는 표시. 인덱스 줄이 없을 때만 쓴다.
    table.indexes?.length === 0 ? 'indexes: 0' : null,
  ]);
  const out = [`table ${writeName(ref)}${optionalString(table.logicalName)}${attrs} {`];
  for (const column of table.columns) out.push(`  ${columnLine(column)}`);
  for (const index of table.indexes ?? []) {
    const columns = index.columnIds
      .map((id) => writeName(columnsById.get(id)?.physicalName ?? id))
      .join(', ');
    out.push(
      `  index ${writeName(index.name)} (${columns})${attrList([boolAttr('unique', index.unique)])}`,
    );
  }
  out.push('}');
  return out;
}

function columnLine(column: Column): string {
  const { length, precision, scale } = column;
  // 괄호 안 값 하나 = length, 둘 = precision, scale. 괄호로 못 쓰는 값은 속성으로 쓴다(plan.md §C.1).
  const typeArgs =
    length !== undefined
      ? `(${writeNumber(length)})`
      : precision !== undefined && scale !== undefined
        ? `(${writeNumber(precision)},${writeNumber(scale)})`
        : '';
  const argsHoldPrecision = length === undefined && typeArgs !== '';
  const attrs = attrList([
    column.primaryKey ? 'pk' : null,
    // pk는 NOT NULL을 포함한다. pk인데 NULL 허용이면 `nn: false`로 기본값과 다름을 적는다.
    !column.nullable && !column.primaryKey
      ? 'nn'
      : column.nullable && column.primaryKey
        ? 'nn: false'
        : null,
    boolAttr('unique', column.unique),
    boolAttr('auto', column.autoIncrement),
    column.defaultValue === undefined ? null : `default: ${writeString(column.defaultValue)}`,
    precision === undefined || argsHoldPrecision ? null : `precision: ${writeNumber(precision)}`,
    scale === undefined || argsHoldPrecision ? null : `scale: ${writeNumber(scale)}`,
    column.comment === undefined ? null : `note: ${writeString(column.comment)}`,
  ]);
  return `${writeName(column.physicalName)}${optionalString(column.logicalName)} ${writeName(column.dataType)}${typeArgs}${attrs}`;
}

function relationshipLine(
  rel: Relationship,
  ref: (tableId: string) => string,
  columnName: (tableId: string, columnId: string) => string,
): string {
  // 다대다는 컬럼 쌍이 있을 수 없으므로 괄호도 쓰지 않는다
  const bare = isManyEnd(rel.parentCardinality) && rel.parentColumnIds.length === 0;
  const end = (tableId: string, columnIds: readonly string[]): string =>
    bare
      ? ref(tableId)
      : `${ref(tableId)}(${columnIds.map((id) => columnName(tableId, id)).join(', ')})`;
  let linked: string | null = null;
  if (rel.ownedChildColumnIds !== undefined) {
    const owned = new Set(rel.ownedChildColumnIds);
    const names = rel.childColumnIds
      .filter((id) => !owned.has(id))
      .map((id) => columnName(rel.childTableId, id));
    if (names.length > 0) linked = `linked: ${names.join(', ')}`;
  }
  const attrs = attrList([
    linked,
    rel.onDelete === undefined ? null : `on_delete: ${writeString(rel.onDelete)}`,
    rel.onUpdate === undefined ? null : `on_update: ${writeString(rel.onUpdate)}`,
  ]);
  const symbol = relationshipSymbol(rel.parentCardinality, rel.identifying, rel.childCardinality);
  return `rel ${end(rel.parentTableId, rel.parentColumnIds)} ${symbol} ${end(rel.childTableId, rel.childColumnIds)}${optionalString(rel.name)}${attrs}`;
}

function relationshipKey(
  rel: Relationship,
  parent: TableInfo | undefined,
  child: TableInfo | undefined,
): Omit<RelationshipKey, 'occurrence'> {
  const names = (info: TableInfo | undefined, ids: readonly string[]): string[] =>
    ids.map((id) => info?.columnsById.get(id)?.physicalName ?? id);
  return {
    parentRef: parent?.ref ?? rel.parentTableId,
    parentColumns: names(parent, rel.parentColumnIds),
    childRef: child?.ref ?? rel.childTableId,
    childColumns: names(child, rel.childColumnIds),
  };
}

/** `@id` 줄. 모든 ID가 기본값이면 빈 글 */
function idLine(table: Table, ref: string): string {
  const columnIds = table.columns.map((c) =>
    c.id === defaultColumnId(table.id, c.physicalName) ? '-' : writeName(c.id),
  );
  while (columnIds.at(-1) === '-') columnIds.pop();
  const tableId = table.id === defaultTableId(table.physicalName) ? '-' : writeName(table.id);
  if (tableId === '-' && columnIds.length === 0) return '';
  return ['@id', writeName(ref), tableId, ...columnIds].join(' ');
}

function indexIdLines(table: Table, indexKeys: readonly string[]): string[] {
  return (table.indexes ?? []).flatMap((index: Index, i) =>
    index.id === defaultIndexId(table.id, index.name)
      ? []
      : [`@id ix ${indexKeys[i] as string} ${writeName(index.id)}`],
  );
}

// @MX:NOTE: [AUTO] `@dbtype` 줄 순서(SPEC-DB-001 design.md §4.3) — 테이블은 모델 순서, 컬럼은 테이블 안 순서, 같은 컬럼 안에서는
// DB 키의 사전 순(모르는 키도 섞음, JSON 인코더의 키 정렬과 같은 비교). 줄 하나 = (컬럼, DB) 하나라 재정의 하나를 바꾸면 그 줄만 바뀐다.
function dbTypeLines(table: Table, ref: string): string[] {
  return table.columns.flatMap((column) => {
    const types = column.physicalTypes ?? {};
    return Object.keys(types)
      .sort()
      .map(
        (db) =>
          `@dbtype ${writeColumnRef(ref, column.physicalName)} ${writeName(db)} ${writeName(types[db] as string)}`,
      );
  });
}

function viewLine(view: NonNullable<Schema['view']>): string {
  const parts = [`@view names=${view.names}`, `notation=${view.notation}`];
  // 목록이 없으면 fields=를 쓰지 않고, 빈 목록은 fields=()로 쓴다(SPEC-ENGINE-001 M6c)
  if (view.visibleFields !== undefined) {
    parts.push(`fields=(${view.visibleFields.map(writeName).join(', ')})`);
  }
  if (view.viewport !== undefined) {
    const { x, y, zoom } = view.viewport;
    parts.push(`viewport=(${writeNumber(x)}, ${writeNumber(y)}, ${writeNumber(zoom)})`);
  }
  if (view.subjectAreaId !== undefined) parts.push(`area=${writeName(view.subjectAreaId)}`);
  // 키 순서의 마지막. 키가 없으면 쓰지 않는다(SPEC-ENGINE-001 T-080, SPEC-CORE-001 design.md §4.1)
  if (view.tableShadow !== undefined) parts.push(`shadow=${view.tableShadow ? 'on' : 'off'}`);
  return parts.join(' ');
}

type WriteExt = (target: string, extra: UnknownFields | undefined, path: string) => void;

const extWriter =
  (out: string[]): WriteExt =>
  (target, extra, path) => {
    // 빈 보관함은 쓰지 않는다. JSON 형식도 빈 보관함을 남기지 않으므로 두 형식의 결과가 같다.
    if (extra !== undefined && Object.keys(extra).length > 0) {
      out.push(`@ext ${target} ${json(extra, path)}`);
    }
  };

// SPEC-REL-001 결정 D1: 승격 대상 필드(PROMOTED_FIELDS — 관계 새 필드, 보기 relationshipLabels, SPEC-STYLE-001 결정 9의 컬럼
// `style`)는 그 요소 줄의 속성이 아니라 `@ext` 줄에 모르는 필드와 합쳐 쓴다. 옛 빌드는 이 키를 모르는 필드로 보존하고, 새 빌드는
// 읽을 때 필드로 올린다(design.md §7.1). 승격 필드도 모르는 필드도 없으면 줄을 쓰지 않는다
function promoted(
  kind: ObjectKind,
  element: { extra?: UnknownFields } | undefined,
  path: string,
): UnknownFields | undefined {
  if (element === undefined) return undefined;
  const fields = encodePromotedFields(kind, element as Record<string, unknown>, path);
  return (
    Object.keys(fields).length === 0 ? element.extra : { ...element.extra, ...fields }
  ) as UnknownFields;
}

/** 테이블 하나의 `@ext` 줄. 값은 앞에서 검사했으므로 경로에 순번을 넣지 않는다 */
function tableExtLines(table: Table, ref: string, indexKeys: readonly string[]): string[] {
  const out: string[] = [];
  const ext = extWriter(out);
  ext(writeName(ref), table.extra, 'table');
  ext(`pos ${writeName(ref)}`, table.position?.extra, 'position');
  for (const c of table.columns) {
    ext(writeColumnRef(ref, c.physicalName), promoted('column', c, 'column'), 'column');
  }
  (table.indexes ?? []).forEach((ix, i) => ext(`ix ${indexKeys[i] as string}`, ix.extra, 'index'));
  return out;
}

function writeExtras(
  out: string[],
  schema: Schema,
  tables: readonly TableInfo[],
  relKeys: readonly string[],
): void {
  const ext = extWriter(out);
  ext('schema', schema.extra, '$.extra');
  ext('view', promoted('view', schema.view, '$.view'), '$.view.extra');
  ext('viewport', schema.view?.viewport?.extra, '$.view.viewport.extra');
  for (const { lines } of tables) if (lines.ext !== '') out.push(lines.ext);
  schema.relationships.forEach((rel, i) => {
    const path = `$.relationships[${i}]`;
    ext(`rel ${relKeys[i] as string}`, promoted('relationship', rel, path), `${path}.extra`);
  });
  withOccurrence(schema.groups.map((g) => g.id)).forEach(([id, n], i) => {
    ext(`group ${writeOccurrence(id, n)}`, schema.groups[i]?.extra, `$.groups[${i}].extra`);
  });
  withOccurrence(schema.subjectAreas.map((a) => a.id)).forEach(([id, n], i) => {
    ext(
      `area ${writeOccurrence(id, n)}`,
      promoted('subjectArea', schema.subjectAreas[i], `$.subjectAreas[${i}]`),
      `$.subjectAreas[${i}].extra`,
    );
  });
  // 물건의 모르는 필드는 @ext 무리 맨 끝, 물건 배열 차례(SPEC-CANVAS-001 design.md §2.3 N6). `obj` 다음 낱말이 물건 ID다
  (schema.canvasObjects ?? []).forEach((object, i) => {
    ext(`obj ${writeName(object.id)}`, object.extra, `$.canvasObjects[${i}].extra`);
  });
}

// @MX:NOTE: [AUTO] 물건 선언 줄(SPEC-CANVAS-001 design.md §2.3·§2.3.2) — 글 자리는 늘 쓴다(빈 글은 ""). 속성 차례는 area, back/front, locked,
// fill, color, border, dashed, size, textcolor, bold, italic, align. 깃발은 참일 때만(바른 꼴 모델에는 거짓 깃발 키가 없다), 다른 값은 있으면 쓴다
function objectLine(object: CanvasObject): string {
  const string = (key: string, value: string | undefined): string | null =>
    value === undefined ? null : `${key}: ${writeString(value)}`;
  const number = (key: string, value: number | undefined): string | null =>
    value === undefined ? null : `${key}: ${writeNumber(value)}`;
  // 선(M6): `line <ID> [area, back/front, locked, color, border, dashed, arrow, route]`. 글 자리가 없다. arrow는 있으면 쓴다(없음 = end).
  // route(K30)는 꺾은선·곡선만 있다(직선 = 키 없음이 바른 꼴)
  if (object.kind === 'line') {
    const lineAttrs = attrList([
      string('area', object.area),
      object.layer ?? null,
      object.locked === true ? 'locked' : null,
      string('color', object.color),
      number('border', object.borderWidth),
      object.dashed === true ? 'dashed' : null,
      string('arrow', object.arrow),
      string('route', object.route === 'straight' ? undefined : object.route),
    ]);
    return `line ${writeName(object.id)}${lineAttrs}`;
  }
  const attrs = attrList([
    string('area', object.area),
    object.layer ?? null,
    object.locked === true ? 'locked' : null,
    string('fill', object.fill),
    string('color', object.color),
    number('border', object.borderWidth),
    object.dashed === true ? 'dashed' : null,
    number('size', object.fontSize),
    string('textcolor', object.textColor),
    object.bold === true ? 'bold' : null,
    object.italic === true ? 'italic' : null,
    string('align', object.align),
  ]);
  const shape = object.kind === 'shape' ? ` ${object.shape ?? 'rect'}` : '';
  return `${object.kind} ${writeName(object.id)}${shape} ${writeString(object.text ?? '')}${attrs}`;
}

/** 키가 사전 순인 한 줄 JSON. JSON.stringify는 문자열 안의 줄바꿈을 이스케이프하므로 줄이 나뉘지 않는다. */
function json(value: Record<string, JsonValue>, path: string): string {
  return JSON.stringify(canonicalJson(value, path));
}

function optionalString(value: string | undefined): string {
  return value === undefined ? '' : ` ${writeString(value)}`;
}

/** 참·거짓 속성. 참이면 키만, 명시적 거짓이면 `키: false`, 없으면 쓰지 않는다. */
function boolAttr(key: string, value: boolean | undefined): string | null {
  if (value === undefined) return null;
  return value ? key : `${key}: false`;
}

function attrList(items: readonly (string | null)[]): string {
  const present = items.filter((item): item is string => item !== null);
  return present.length === 0 ? '' : ` [${present.join(', ')}]`;
}

function braceList(items: readonly string[]): string {
  return items.length === 0 ? '{}' : `{ ${items.join(', ')} }`;
}
