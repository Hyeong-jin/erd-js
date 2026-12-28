// 시험용 스키마 만들기 도우미. ID 규칙: 테이블 ID = 물리명, 컬럼 ID = `테이블.컬럼`, 색인 ID = `테이블.색인`.
import type { Column, Index, Relationship, Schema, Table } from '@erd-js/core/model';

type ColumnOptions = Partial<Omit<Column, 'id' | 'physicalName' | 'dataType'>>;

/** 컬럼 하나. 기본은 NULL 허용, PK 아님 */
export function col(name: string, dataType: string, options: ColumnOptions = {}): Column {
  return { id: name, physicalName: name, dataType, nullable: true, primaryKey: false, ...options };
}

/** PK 컬럼(NOT NULL) */
export function pk(name: string, dataType: string, options: ColumnOptions = {}): Column {
  return col(name, dataType, { primaryKey: true, nullable: false, ...options });
}

/** 테이블 하나. 컬럼 ID는 `테이블.컬럼`으로 바꾼다. 색인의 columnIds는 컬럼 물리명으로 받는다 */
export function table(
  name: string,
  columns: readonly Column[],
  options: Partial<Omit<Table, 'id' | 'physicalName' | 'columns' | 'indexes'>> & {
    indexes?: readonly (Omit<Index, 'id'> & { id?: string })[];
  } = {},
): Table {
  const { indexes, ...rest } = options;
  const t: Table = {
    id: name,
    physicalName: name,
    columns: columns.map((c) => ({ ...c, id: `${name}.${c.physicalName}` })),
    ...rest,
  };
  if (indexes !== undefined) {
    t.indexes = indexes.map((ix) => ({
      ...ix,
      id: ix.id ?? `${name}.${ix.name}`,
      columnIds: ix.columnIds.map((c) => `${name}.${c}`),
    }));
  }
  return t;
}

/** 관계 하나. 부모·자식 컬럼은 물리명으로 받는다 */
export function rel(
  parent: string,
  parentColumns: readonly string[],
  child: string,
  childColumns: readonly string[],
  options: Partial<Omit<Relationship, 'id' | 'parentTableId' | 'childTableId'>> = {},
): Relationship {
  return {
    id: `${child}->${parent}:${childColumns.join(',')}`,
    parentTableId: parent,
    parentColumnIds: parentColumns.map((c) => `${parent}.${c}`),
    childTableId: child,
    childColumnIds: childColumns.map((c) => `${child}.${c}`),
    identifying: false,
    parentCardinality: 'one',
    childCardinality: 'zeroOrMany',
    ...options,
  };
}

export function schema(
  tables: readonly Table[],
  relationships: readonly Relationship[] = [],
  extra: Partial<Schema> = {},
): Schema {
  return {
    version: 1,
    tables: [...tables],
    relationships: [...relationships],
    groups: [],
    subjectAreas: [],
    ...extra,
  };
}
