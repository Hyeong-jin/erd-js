// 명령 계층 시험용 작은 스키마 조립 도구.
import type { ChangeEvent, Column, Relationship, Schema, Table } from '../../src/model/index.js';

export function column(
  tableId: string,
  name: string,
  dataType: string,
  options: Partial<Omit<Column, 'id' | 'physicalName' | 'dataType'>> = {},
): Column {
  return {
    id: `${tableId}.${name}`,
    physicalName: name,
    dataType,
    nullable: options.primaryKey !== true,
    primaryKey: false,
    ...options,
  };
}

export function table(id: string, columns: Column[], options: Partial<Table> = {}): Table {
  return { id, physicalName: id, columns, ...options };
}

export function rel(
  parentTableId: string,
  parentColumnIds: string[],
  childTableId: string,
  childColumnIds: string[],
  options: Partial<Relationship> = {},
): Relationship {
  return {
    id: `${parentTableId}(${parentColumnIds.join(',')})-${childTableId}(${childColumnIds.join(',')})`,
    parentTableId,
    parentColumnIds,
    childTableId,
    childColumnIds,
    identifying: false,
    parentCardinality: 'one',
    childCardinality: 'zeroOrMany',
    ...options,
  };
}

export function schema(tables: Table[], relationships: Relationship[] = []): Schema {
  return { version: 1, tables, relationships, groups: [], subjectAreas: [] };
}

/** 이벤트의 컬럼 변경 목록을 `테이블ID/컬럼ID` 문자열로 펼친다. */
export function columnKeys(event: ChangeEvent, kind: 'added' | 'updated' | 'removed'): string[] {
  return event.columns[kind].map((ref) => `${ref.tableId}/${ref.id}`);
}

/** 이벤트의 모든 목록이 비어 있는지 */
export function isEmptyEvent(event: ChangeEvent): boolean {
  const lists = [
    event.tables,
    event.columns,
    event.indexes,
    event.relationships,
    event.groups,
    event.subjectAreas,
  ];
  return (
    lists.every((l) => l.added.length + l.updated.length + l.removed.length === 0) &&
    !event.view &&
    !event.schema
  );
}
