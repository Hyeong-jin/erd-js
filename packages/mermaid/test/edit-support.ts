// 고쳐 쓰기 시험 도우미: 두 스키마를 그림으로 견주는 모양과 무작위 편집 명령.
import type { Command, Relationship, Schema, Table } from '@erd-js/core/model';

export { createStore } from '@erd-js/core/model';
export type { Command, Schema };
export type Cardinality = Relationship['childCardinality'];

const isMany = (c: string): boolean => c.endsWith('Many');

/** ID·순서·위치를 뺀 그림. 한쪽만 여럿인 관계는 여럿인 쪽을 자식으로 놓는다 */
export function diagram(schema: Schema, nullable = false): unknown {
  const groups = new Map(schema.groups.map((g) => [g.id, g.name]));
  const names = new Map(schema.tables.map((t) => [t.id, t.physicalName]));
  return {
    tables: Object.fromEntries(
      schema.tables.map((t) => [
        t.physicalName,
        {
          alias: t.logicalName ?? '',
          color: t.color?.toLowerCase(),
          group: t.groupId === undefined ? undefined : groups.get(t.groupId),
          columns: t.columns.map((c) => [
            c.physicalName,
            c.dataType,
            c.primaryKey,
            c.unique === true,
            c.comment ?? '',
            nullable && c.nullable,
          ]),
        },
      ]),
    ),
    relationships: schema.relationships
      .map((r) => {
        const ends = [
          [names.get(r.parentTableId), r.parentCardinality],
          [names.get(r.childTableId), r.childCardinality],
        ];
        if (isMany(r.parentCardinality) && !isMany(r.childCardinality)) ends.reverse();
        return [...ends.flat(), r.identifying, r.name ?? ''].join(' ');
      })
      .sort(),
    groups: schema.groups
      .map((g) => [g.name, g.fill?.toLowerCase(), g.color?.toLowerCase()].join(' '))
      .sort(),
  };
}

/** 씨앗을 고정한 의사 난수(mulberry32) */
export function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CARDINALITIES: readonly Cardinality[] = ['one', 'zeroOrOne', 'zeroOrMany', 'oneOrMany'];

/** 지금 스키마에 할 수 있는 편집 하나 */
export function randomCommand(schema: Schema, next: () => number): Command {
  const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)] as T;
  const uid = (): string => Math.floor(next() * 1e9).toString(36);
  const name = (): string => pick(['foo', '고객', 'Order-Line', 'bar_x']) + uid();
  const column = (): Table['columns'][number] => ({
    id: uid(),
    physicalName: name(),
    dataType: pick(['int', 'varchar(40)', 'decimal(10,2)']),
    nullable: next() < 0.5,
    primaryKey: false,
    ...(next() < 0.3 ? { comment: '설명 ' + uid() } : {}),
  });
  const newTable = (): Command => ({
    type: 'addTable',
    table: {
      id: uid(),
      physicalName: name(),
      ...(next() < 0.5 ? { logicalName: '별칭 ' + uid() } : {}),
      ...(schema.groups.length > 0 && next() < 0.5 ? { groupId: pick(schema.groups).id } : {}),
      columns: next() < 0.2 ? [] : [{ ...column(), primaryKey: true, nullable: false }, column()],
    },
  });
  if (schema.tables.length === 0) return newTable();
  const table = pick(schema.tables);
  const tableId = table.id;
  const actions: (() => Command)[] = [
    newTable,
    () => ({
      type: 'addRelationship',
      relationship: {
        parentTableId: tableId,
        childTableId: pick(schema.tables).id,
        identifying: false,
        parentCardinality: pick(CARDINALITIES),
        childCardinality: pick(CARDINALITIES),
      },
    }),
    () => ({ type: 'addGroup', group: { id: uid(), name: '그룹 ' + uid() } }),
    () => ({
      type: 'updateTable',
      tableId,
      set: pick<object>([
        { physicalName: name() },
        { logicalName: undefined },
        { logicalName: '논리 ' + uid() },
        { color: undefined },
        { color: '#112233' },
      ]),
    }),
    () => ({
      type: 'addColumn',
      tableId,
      column: column(),
      index: Math.floor(next() * (table.columns.length + 1)),
    }),
  ];
  if (schema.tables.length > 2) actions.push(() => ({ type: 'removeTable', tableId }));
  if (table.columns.length > 0) {
    const { id: columnId, unique, primaryKey } = pick(table.columns);
    actions.push(
      () => ({ type: 'removeColumn', tableId, columnId }),
      () => ({ type: 'moveColumn', tableId, columnId, index: 0 }),
      () => ({
        type: 'updateColumn',
        tableId,
        columnId,
        set: pick<object>([
          { physicalName: name() },
          { dataType: 'text' },
          { comment: undefined },
          { comment: '새 설명' },
          { unique: unique !== true },
          { primaryKey: !primaryKey },
          { nullable: false },
        ]),
      }),
    );
  }
  if (schema.groups.length > 0) {
    const { id: groupId } = pick(schema.groups);
    actions.push(
      () => ({ type: 'updateTable', tableId, set: { groupId } }),
      () => ({ type: 'updateTable', tableId, set: { groupId: undefined } }),
      () => ({ type: 'removeGroup', groupId }),
      () => ({
        type: 'updateGroup',
        groupId,
        set: pick<object>([{ name: '새 ' + uid() }, { fill: '#123456' }, { color: '#654321' }]),
      }),
    );
  }
  if (schema.relationships.length > 0) {
    const { id: relationshipId, identifying } = pick(schema.relationships);
    actions.push(
      () => ({ type: 'removeRelationship', relationshipId }),
      () => ({
        type: 'updateRelationship',
        relationshipId,
        set: pick<object>([
          { name: '이름 ' + uid() },
          { parentCardinality: pick(CARDINALITIES) },
          { childCardinality: pick(CARDINALITIES) },
          { identifying: !identifying },
        ]),
      }),
    );
  }
  return pick(actions)();
}
