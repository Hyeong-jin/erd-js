// 과제 단정 함수 모음(SPEC-CLI-001 design.md §8.1·§8.2). 모두 부분 스키마에 대한 순수 함수다.
// 문맥 `ctx` = { schema: loadSchema(...).schema, diagnostics: erd check --json의 진단 배열 }.
// 이름은 모두 물리 이름(physicalName)으로 찾는다. case.json의 단정 하나는 `[이름, ...인자]`이다.

const tablesNamed = (ctx, name) => ctx.schema.tables.filter((t) => t.physicalName === name);
/** 이름이 같은 테이블이 정확히 하나일 때만 그 테이블, 아니면 undefined */
const table = (ctx, name) => {
  const found = tablesNamed(ctx, name);
  return found.length === 1 ? found[0] : undefined;
};
const column = (ctx, tableName, columnName) =>
  table(ctx, tableName)?.columns.find((c) => c.physicalName === columnName);
const columnNames = (t, ids) =>
  ids.map((id) => t.columns.find((c) => c.id === id)?.physicalName ?? null);
/** 부모 → 자식 관계(테이블 이름으로) */
const relationships = (ctx, parent, child) => {
  const p = table(ctx, parent);
  const c = table(ctx, child);
  if (p === undefined || c === undefined) return [];
  return ctx.schema.relationships.filter(
    (r) => r.parentTableId === p.id && r.childTableId === c.id,
  );
};
const sameList = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

/** 이름 → 단정 함수 */
export const CHECKS = {
  /** 그 이름의 테이블이 정확히 하나 있다 */
  table: (ctx, name) => table(ctx, name) !== undefined,
  /** 그 이름의 테이블이 없다 */
  noTable: (ctx, name) => tablesNamed(ctx, name).length === 0,
  tableCount: (ctx, n) => ctx.schema.tables.length === n,
  /** 테이블 이름이 서로 다르다 */
  distinctTableNames: (ctx) =>
    new Set(ctx.schema.tables.map((t) => t.physicalName)).size === ctx.schema.tables.length,
  /** 테이블에 그 컬럼들이 모두 있다(보존 단정) */
  columns: (ctx, tableName, names) => names.every((n) => column(ctx, tableName, n) !== undefined),
  columnCount: (ctx, tableName, n) => table(ctx, tableName)?.columns.length === n,
  /** 어느 한 테이블이 그 컬럼들을 모두 가진다(이름이 바뀐 테이블의 보존 단정) */
  someTableHas: (ctx, names) =>
    ctx.schema.tables.some((t) => names.every((n) => t.columns.some((c) => c.physicalName === n))),
  primaryKey: (ctx, tableName, columnName) =>
    column(ctx, tableName, columnName)?.primaryKey === true,
  notNull: (ctx, tableName, columnName) => column(ctx, tableName, columnName)?.nullable === false,
  nullable: (ctx, tableName, columnName) => column(ctx, tableName, columnName)?.nullable === true,
  defaultValue: (ctx, tableName, columnName, value) =>
    column(ctx, tableName, columnName)?.defaultValue === value,
  /** 컬럼 메모가 비어 있지 않다 */
  columnNote: (ctx, tableName, columnName) => {
    const note = column(ctx, tableName, columnName)?.comment;
    return typeof note === 'string' && note.trim() !== '';
  },
  /** 그 컬럼 목록(순서대로)의 고유 인덱스가 있다 */
  uniqueIndex: (ctx, tableName, names) => {
    const t = table(ctx, tableName);
    if (t === undefined) return false;
    return (t.indexes ?? []).some(
      (ix) => ix.unique === true && sameList(columnNames(t, ix.columnIds), names),
    );
  },
  relationshipCount: (ctx, n) => ctx.schema.relationships.length === n,
  /** 부모 → 자식 관계가 하나 이상 있다 */
  relationship: (ctx, parent, child) => relationships(ctx, parent, child).length > 0,
  /** 부모 → 자식 일대다 관계(자식 쪽이 여럿)가 있다 */
  oneToMany: (ctx, parent, child) =>
    relationships(ctx, parent, child).some(
      (r) => r.childCardinality === 'zeroOrMany' || r.childCardinality === 'oneOrMany',
    ),
  /** 부모 → 자식 관계의 삭제 규칙(대소문자 무시) */
  onDelete: (ctx, parent, child, rule) =>
    relationships(ctx, parent, child).some(
      (r) => typeof r.onDelete === 'string' && r.onDelete.toUpperCase() === rule.toUpperCase(),
    ),
  /** 테이블에 저장된 위치가 있다 */
  positioned: (ctx, tableName) => table(ctx, tableName)?.position !== undefined,
  /** 테이블 위치가 그 좌표 그대로다 */
  positionAt: (ctx, tableName, x, y) => {
    const pos = table(ctx, tableName)?.position;
    return pos !== undefined && pos.x === x && pos.y === y;
  },
  /** 그 코드(앞부분 일치)의 진단이 없다 */
  noDiagnostic: (ctx, prefix) => !ctx.diagnostics.some((d) => d.code.startsWith(prefix)),
};

/**
 * case.json의 단정 목록을 돌린다. 모르는 단정 이름은 거짓이다.
 * @returns {{ label: string, ok: boolean }[]}
 */
export function runAssertions(list, ctx) {
  return list.map(([name, ...args]) => {
    const check = CHECKS[name];
    const label = `${name}(${args.map((a) => JSON.stringify(a)).join(', ')})`;
    return { label, ok: check === undefined ? false : check(ctx, ...args) === true };
  });
}
