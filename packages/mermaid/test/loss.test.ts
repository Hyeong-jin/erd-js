// AC-MMD-014 경로 분류표 (REQ-MMD-014, design.md §10.2·§10.4).
// 분류표의 경로 집합을 core types.ts에서 뽑은 `인터페이스.필드` 집합과 맞추고, 모든 선택 필드를 채운 스키마 S로 경로마다 분류의 규칙을 확인한다.
// 모델에 필드가 늘면 집합 시험이 실패해 이 표(와 design.md §10.2)를 고치게 한다.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { validateSchema } from '@erd-js/core/model';
import type { Column, Relationship, Schema, Table } from '@erd-js/core/model';
import { read, write, must } from './support.js';
import { a0 as areaA0 } from '../../core/test/support/area-schema.js';

const S: Schema = {
  version: 1,
  target: 'postgresql',
  tables: [
    {
      id: 'CUSTOMER',
      logicalName: '고객',
      physicalName: 'CUSTOMER',
      comment: '손님',
      columns: [
        {
          id: 'CUSTOMER.id',
          logicalName: '번호',
          physicalName: 'id',
          dataType: 'int',
          physicalTypes: { oracle: 'NUMBER(10)' },
          nullable: false,
          primaryKey: true,
          unique: true,
          autoIncrement: true,
          defaultValue: '0',
          comment: '키',
          style: {
            bold: true,
            italic: true,
            underline: true,
            strike: true,
            color: 'blue',
            fill: 'yellow',
            extra: { zz: 1 },
          },
          extra: { 'x-note': 1 },
        },
        {
          id: 'CUSTOMER.name',
          physicalName: 'name',
          dataType: 'varchar',
          length: 40,
          precision: 10,
          scale: 2,
          nullable: false,
          primaryKey: false,
          unique: false,
          autoIncrement: false,
        },
      ],
      indexes: [
        { id: 'ix1', name: 'ix_name', columnIds: ['CUSTOMER.name'], unique: true, extra: { a: 1 } },
      ],
      position: { x: -0, y: 2.5, extra: { p: 1 } },
      color: '#ff0000',
      collapsed: true,
      groupId: 'g1',
      extra: { k: 'v' },
    },
    {
      id: 'ord-1',
      physicalName: 'ORDER',
      columns: [
        {
          id: 'col-x',
          physicalName: 'customer_id',
          dataType: 'int',
          nullable: true,
          primaryKey: false,
        },
      ],
      position: { x: 1e21, y: 3 },
    },
  ],
  relationships: [
    {
      id: 'rel-a',
      name: 'places',
      parentTableId: 'CUSTOMER',
      parentColumnIds: ['CUSTOMER.id'],
      childTableId: 'ord-1',
      childColumnIds: ['col-x'],
      ownedChildColumnIds: [],
      identifying: false,
      parentCardinality: 'one',
      childCardinality: 'zeroOrMany',
      onDelete: 'CASCADE',
      onUpdate: 'NO ACTION',
      constraintName: 'fk_order_customer',
      phrase: { parent: '가진다', child: '속한다', extra: { q: 1 } },
      route: {
        parentSide: 'left',
        childSide: 'right',
        laneOffset: 12,
        crossOffset: 30,
        childLaneOffset: 14,
        sides: {
          parentSide: 'top',
          parentAt: 20,
          childSide: 'left',
          childAt: 30,
          bends: [10, 20],
          extra: { v: 1 },
        },
        extra: { w: 1 },
      },
      extra: { r: 1 },
    },
  ],
  groups: [
    { id: 'g1', name: 'G', color: '#000000', fill: '#ffffff', collapsed: false, extra: { g: 1 } },
  ],
  subjectAreas: [{ id: 'sa', name: 'SA', tableIds: ['CUSTOMER'], extra: { s: 1 } }],
  // SPEC-CANVAS-001 AC-CAN-025 (3): 캔버스 물건은 Mermaid에 쓰지 않는다. 모든 선택 필드를 채운 상자 하나와 선 하나
  canvasObjects: [
    {
      id: 'n1',
      kind: 'shape',
      shape: 'ellipse',
      area: 'sa',
      layer: 'back',
      locked: true,
      x: 10,
      y: 20,
      w: 120,
      h: 80,
      text: '메모',
      fill: 'yellow',
      color: 'blue',
      borderWidth: 2,
      dashed: true,
      fontSize: 20,
      textColor: 'red',
      bold: true,
      italic: true,
      align: 'right',
      extra: { o: 1 },
    },
    {
      id: 'l1',
      kind: 'line',
      area: 'sa',
      layer: 'front',
      locked: true,
      from: { ref: 'n1' },
      to: { x: 300, y: 40 },
      color: 'green',
      borderWidth: 4,
      dashed: true,
      arrow: 'both',
      route: 'curve',
      extra: { l: 1 },
    },
  ],
  view: {
    names: 'both',
    notation: 'ie',
    visibleFields: ['type'],
    viewport: { x: 1, y: 2, zoom: 1, extra: { z: 1 } },
    subjectAreaId: 'sa',
    tableShadow: true,
    relationshipLabels: true,
    relationshipSides: true,
    extra: { v: 1 },
  },
  meta: { host: 1 },
  extra: { top: 1 },
};

const B = read(write(S)).schema;
const t = (s: Schema, i: number): Table => must(s.tables[i]);
const c = (s: Schema, ti: number, ci: number): Column => must(t(s, ti).columns[ci]);
const r = (s: Schema): Relationship => must(s.relationships[0]);
const columns = (s: Schema): Column[] => s.tables.flatMap((x) => x.columns);

type Check = () => void;
/** 손실(L): 다시 읽은 값이 늘 그 값(대부분 키 없음) */
const absent =
  (get: (s: Schema) => unknown[]): Check =>
  () => {
    for (const v of get(B)) expect(v).toBeUndefined();
  };
/** 부모가 손실이라 그 아래 경로도 손실("부모가 없음") */
const noParent =
  (get: (s: Schema) => unknown): Check =>
  () => {
    const v = get(B);
    expect(v === undefined || (Array.isArray(v) && v.length === 0)).toBe(true);
  };
const kept =
  (get: (s: Schema) => unknown): Check =>
  () =>
    expect(get(B)).toEqual(get(S));

/** design.md §10.2를 옮긴 분류표: 경로 → [분류, 확인] */
const TABLE: Record<string, ['K' | 'C' | 'L', Check]> = {
  'Schema.version': ['K', () => expect(B.version).toBe(1)],
  'Schema.target': ['L', absent((s) => [s.target])],
  'Schema.tables': [
    'C',
    () => expect(B.tables.map((x) => x.physicalName)).toEqual(['CUSTOMER', 'ORDER']),
  ],
  'Schema.relationships': ['C', () => expect(B.relationships).toHaveLength(1)],
  'Schema.groups': ['L', () => expect(B.groups).toEqual([])],
  'Schema.subjectAreas': ['L', () => expect(B.subjectAreas).toEqual([])],
  // SPEC-CANVAS-001 AC-CAN-025 (3): 캔버스 물건은 모두 잃는다(그 아래 경로는 부모가 없음)
  'Schema.canvasObjects': ['L', noParent((s) => s.canvasObjects)],
  ...Object.fromEntries(
    [
      ...['id', 'kind', 'shape', 'area', 'layer', 'locked', 'x', 'y', 'w', 'h', 'text'].map(
        (f) => `CanvasBoxObject.${f}`,
      ),
      ...['fill', 'color', 'borderWidth', 'dashed', 'fontSize', 'textColor', 'bold', 'italic'].map(
        (f) => `CanvasBoxObject.${f}`,
      ),
      'CanvasBoxObject.align',
      'CanvasBoxObject.extra',
      ...['id', 'kind', 'area', 'layer', 'locked', 'from', 'to', 'color', 'borderWidth'].map(
        (f) => `CanvasLineObject.${f}`,
      ),
      ...['dashed', 'arrow', 'route', 'extra'].map((f) => `CanvasLineObject.${f}`),
    ].map((p) => [p, ['L', noParent((s) => s.canvasObjects)] as ['L', Check]]),
  ),
  'Schema.view': ['L', absent((s) => [s.view])],
  'Schema.meta': ['L', absent((s) => [s.meta])],
  'Schema.extra': ['L', absent((s) => [s.extra])],
  // 규칙 값(= 바꾼 이름)이면 유지, 아니면 규칙 값
  'Table.id': ['C', () => expect(B.tables.map((x) => x.id)).toEqual(['CUSTOMER', 'ORDER'])],
  'Table.logicalName': [
    'C',
    () => expect(B.tables.map((x) => x.logicalName)).toEqual(['고객', undefined]),
  ],
  'Table.physicalName': ['C', kept((s) => s.tables.map((x) => x.physicalName))],
  'Table.comment': ['L', absent((s) => s.tables.map((x) => x.comment))],
  'Table.columns': ['C', kept((s) => s.tables.map((x) => x.columns.map((y) => y.physicalName)))],
  'Table.indexes': ['L', absent((s) => s.tables.map((x) => x.indexes))],
  'Table.position': ['C', () => expect(B.tables.every((x) => x.position !== undefined)).toBe(true)],
  'Table.color': ['L', absent((s) => s.tables.map((x) => x.color))],
  'Table.collapsed': ['L', absent((s) => s.tables.map((x) => x.collapsed))],
  'Table.groupId': ['L', absent((s) => s.tables.map((x) => x.groupId))],
  'Table.extra': ['C', absent((s) => s.tables.map((x) => x.extra))],
  // -0이면 0, 아니면 ===로 유지
  'Position.x': [
    'C',
    () => {
      expect(Object.is(t(B, 0).position?.x, 0)).toBe(true);
      expect(t(B, 1).position?.x).toBe(1e21);
    },
  ],
  'Position.y': ['C', kept((s) => s.tables.map((x) => x.position?.y))],
  'Position.extra': ['L', absent((s) => s.tables.map((x) => x.position?.extra))],
  'Column.id': [
    'C',
    () =>
      expect(columns(B).map((x) => x.id)).toEqual([
        'CUSTOMER.id',
        'CUSTOMER.name',
        'ORDER.customer_id',
      ]),
  ],
  'Column.logicalName': ['L', absent((s) => columns(s).map((x) => x.logicalName))],
  'Column.physicalName': ['C', kept((s) => columns(s).map((x) => x.physicalName))],
  // 길이·정밀도가 글자 안으로(design.md §9.2.5: `(`가 없으면 길이, 길이가 없으면 정밀도)
  'Column.dataType': [
    'C',
    () => expect(columns(B).map((x) => x.dataType)).toEqual(['int', 'varchar(40)', 'int']),
  ],
  'Column.length': ['L', absent((s) => columns(s).map((x) => x.length))],
  'Column.precision': ['L', absent((s) => columns(s).map((x) => x.precision))],
  'Column.scale': ['L', absent((s) => columns(s).map((x) => x.scale))],
  'Column.physicalTypes': ['L', absent((s) => columns(s).map((x) => x.physicalTypes))],
  // 글에 적힌 컬럼: PK면 false, 아니면 true(원래 값이 그와 같으면 유지)
  'Column.nullable': [
    'C',
    () => expect(columns(B).map((x) => x.nullable)).toEqual([false, true, true]),
  ],
  'Column.primaryKey': ['K', kept((s) => columns(s).map((x) => x.primaryKey))],
  // true면 유지, false면 키 없음
  'Column.unique': [
    'C',
    () => expect(columns(B).map((x) => x.unique)).toEqual([true, undefined, undefined]),
  ],
  'Column.autoIncrement': ['L', absent((s) => columns(s).map((x) => x.autoIncrement))],
  'Column.defaultValue': ['L', absent((s) => columns(s).map((x) => x.defaultValue))],
  'Column.comment': ['C', () => expect(c(B, 0, 0).comment).toBe('키')],
  'Column.extra': ['C', absent((s) => columns(s).map((x) => x.extra))],
  // SPEC-STYLE-001 컬럼 꾸밈: 쓰지 않음(버림, SPEC-MERMAID-001 개정 MM2)
  'Column.style': ['L', absent((s) => columns(s).map((x) => x.style))],
  'ColumnStyle.bold': [
    'L',
    noParent((s) =>
      columns(s)
        .map((x) => x.style)
        .filter(Boolean),
    ),
  ],
  'ColumnStyle.italic': [
    'L',
    noParent((s) =>
      columns(s)
        .map((x) => x.style)
        .filter(Boolean),
    ),
  ],
  'ColumnStyle.underline': [
    'L',
    noParent((s) =>
      columns(s)
        .map((x) => x.style)
        .filter(Boolean),
    ),
  ],
  'ColumnStyle.strike': [
    'L',
    noParent((s) =>
      columns(s)
        .map((x) => x.style)
        .filter(Boolean),
    ),
  ],
  'ColumnStyle.color': [
    'L',
    noParent((s) =>
      columns(s)
        .map((x) => x.style)
        .filter(Boolean),
    ),
  ],
  'ColumnStyle.fill': [
    'L',
    noParent((s) =>
      columns(s)
        .map((x) => x.style)
        .filter(Boolean),
    ),
  ],
  'ColumnStyle.extra': [
    'L',
    noParent((s) =>
      columns(s)
        .map((x) => x.style)
        .filter(Boolean),
    ),
  ],
  'Index.id': ['L', noParent((s) => s.tables.flatMap((x) => x.indexes ?? []))],
  'Index.name': ['L', noParent((s) => s.tables.flatMap((x) => x.indexes ?? []))],
  'Index.columnIds': ['L', noParent((s) => s.tables.flatMap((x) => x.indexes ?? []))],
  'Index.unique': ['L', noParent((s) => s.tables.flatMap((x) => x.indexes ?? []))],
  'Index.extra': ['L', noParent((s) => s.tables.flatMap((x) => x.indexes ?? []))],
  'Relationship.id': ['C', () => expect(r(B).id).toBe('r1')],
  'Relationship.name': ['C', () => expect(r(B).name).toBe('places')],
  'Relationship.parentTableId': ['C', () => expect(r(B).parentTableId).toBe('CUSTOMER')],
  'Relationship.parentColumnIds': [
    'C',
    () => expect(r(B).parentColumnIds).toEqual(['CUSTOMER.id']),
  ],
  'Relationship.childTableId': ['C', () => expect(r(B).childTableId).toBe('ORDER')],
  'Relationship.childColumnIds': [
    'C',
    () => expect(r(B).childColumnIds).toEqual(['ORDER.customer_id']),
  ],
  // rel 줄에 자식 쪽 +가 없으면 키 없음. 원래 []는 정규형 []라 키 없음과 달라 다시 읽은 값(키 없음)이 된다
  'Relationship.ownedChildColumnIds': [
    'C',
    () => expect('ownedChildColumnIds' in r(B)).toBe(false),
  ],
  'Relationship.identifying': ['K', kept((s) => r(s).identifying)],
  'Relationship.parentCardinality': ['K', kept((s) => r(s).parentCardinality)],
  'Relationship.childCardinality': ['K', kept((s) => r(s).childCardinality)],
  'Relationship.onDelete': ['L', absent((s) => [r(s).onDelete])],
  'Relationship.onUpdate': ['L', absent((s) => [r(s).onUpdate])],
  'Relationship.constraintName': ['L', absent((s) => [r(s).constraintName])],
  'Relationship.phrase': ['L', absent((s) => [r(s).phrase])],
  'Relationship.route': ['L', absent((s) => [r(s).route])],
  'Relationship.extra': ['L', absent((s) => [r(s).extra])],
  'RelationshipPhrase.parent': ['L', noParent((s) => r(s).phrase)],
  'RelationshipPhrase.child': ['L', noParent((s) => r(s).phrase)],
  'RelationshipPhrase.extra': ['L', noParent((s) => r(s).phrase)],
  'RelationshipRoute.parentSide': ['L', noParent((s) => r(s).route)],
  'RelationshipRoute.childSide': ['L', noParent((s) => r(s).route)],
  'RelationshipRoute.laneOffset': ['L', noParent((s) => r(s).route)],
  'RelationshipRoute.crossOffset': ['L', noParent((s) => r(s).route)],
  'RelationshipRoute.childLaneOffset': ['L', noParent((s) => r(s).route)],
  'RelationshipRoute.sides': ['L', noParent((s) => r(s).route)],
  'RelationshipRoute.extra': ['L', noParent((s) => r(s).route)],
  'RelationshipSidePins.parentSide': ['L', noParent((s) => r(s).route)],
  'RelationshipSidePins.parentAt': ['L', noParent((s) => r(s).route)],
  'RelationshipSidePins.childSide': ['L', noParent((s) => r(s).route)],
  'RelationshipSidePins.childAt': ['L', noParent((s) => r(s).route)],
  'RelationshipSidePins.bends': ['L', noParent((s) => r(s).route)],
  'RelationshipSidePins.extra': ['L', noParent((s) => r(s).route)],
  'Group.id': ['L', noParent((s) => s.groups)],
  'Group.name': ['L', noParent((s) => s.groups)],
  'Group.color': ['L', noParent((s) => s.groups)],
  'Group.fill': ['L', noParent((s) => s.groups)],
  'Group.collapsed': ['L', noParent((s) => s.groups)],
  'Group.extra': ['L', noParent((s) => s.groups)],
  'SubjectArea.id': ['L', noParent((s) => s.subjectAreas)],
  'SubjectArea.name': ['L', noParent((s) => s.subjectAreas)],
  'SubjectArea.tableIds': ['L', noParent((s) => s.subjectAreas)],
  // SPEC-AREA-001 REQ-AREA-022(M1에서 M5 몫을 앞당김): 탭 자리는 Mermaid에 쓰지 않는다
  'SubjectArea.positions': ['L', noParent((s) => s.subjectAreas)],
  // 탭의 접힘도 Mermaid에 쓰지 않는다
  'SubjectArea.collapsedTables': ['L', noParent((s) => s.subjectAreas)],
  'SubjectArea.collapsedGroups': ['L', noParent((s) => s.subjectAreas)],
  'SubjectArea.extra': ['L', noParent((s) => s.subjectAreas)],
  'ViewSettings.names': ['L', noParent((s) => s.view)],
  'ViewSettings.notation': ['L', noParent((s) => s.view)],
  'ViewSettings.visibleFields': ['L', noParent((s) => s.view)],
  'ViewSettings.viewport': ['L', noParent((s) => s.view)],
  'ViewSettings.subjectAreaId': ['L', noParent((s) => s.view)],
  'ViewSettings.tableShadow': ['L', noParent((s) => s.view)],
  'ViewSettings.relationshipLabels': ['L', noParent((s) => s.view)],
  'ViewSettings.relationshipSides': ['L', noParent((s) => s.view)],
  'ViewSettings.extra': ['L', noParent((s) => s.view)],
  'Viewport.x': ['L', noParent((s) => s.view?.viewport)],
  'Viewport.y': ['L', noParent((s) => s.view?.viewport)],
  'Viewport.zoom': ['L', noParent((s) => s.view?.viewport)],
  'Viewport.extra': ['L', noParent((s) => s.view?.viewport)],
};

/** types.ts의 `interface 이름 { … }` 블록마다 필드 이름을 뽑는다 */
function modelPaths(): string[] {
  const source = readFileSync(new URL('../../core/src/model/types.ts', import.meta.url), 'utf8');
  const out: string[] = [];
  for (const m of source.matchAll(/^export interface (\w+) \{\n([\s\S]*?)^\}/gm)) {
    for (const f of (m[2] as string).matchAll(/^ {2}(\w+)\??:/gm)) out.push(`${m[1]}.${f[1]}`);
  }
  return out;
}

// SPEC-AREA-001 AC-AREA-022 (1): 탭 자리는 Mermaid에 쓰지 않는다(분류표 SubjectArea.positions = L, §12.1)
describe('AC-AREA-022 탭 자리', () => {
  it('A0(영역 a1의 탭 자리, area=a1)를 Mermaid로 썼다 읽으면 영역·탭 자리·탭이 없다', () => {
    const a0 = {
      ...areaA0(),
      view: { names: 'logical', notation: 'ie', subjectAreaId: 'a1' },
    } as const;
    const text = write(a0);
    expect(text).not.toContain('a1');
    const back = read(text).schema;
    expect(back.subjectAreas).toEqual([]);
    expect(back.view).toBeUndefined();
    expect(TABLE['SubjectArea.positions']?.[0]).toBe('L');
  });
});

describe('AC-MMD-014 경로 분류표', () => {
  it('분류표의 경로 집합이 types.ts의 경로 집합과 같다(빠진 것·표에만 있는 것·겹친 것 0개)', () => {
    const paths = modelPaths();
    expect(new Set(paths).size).toBe(paths.length);
    expect(paths.length).toBeGreaterThan(80);
    const table = Object.keys(TABLE);
    expect(paths.filter((p) => !Object.hasOwn(TABLE, p))).toEqual([]);
    expect(table.filter((p) => !paths.includes(p))).toEqual([]);
  });

  it('S는 유효하고 어댑터 표시가 없다', () => {
    expect(validateSchema(S).filter((f) => f.severity === 'invalid')).toEqual([]);
    expect(JSON.stringify(S)).not.toContain('erd-js:mermaid');
  });

  it.each(Object.entries(TABLE))('%s', (_, [cls, check]) => {
    expect(['K', 'C', 'L']).toContain(cls);
    check();
  });
});
