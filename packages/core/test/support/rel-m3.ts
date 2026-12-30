// SPEC-REL-001 M3 시험 도우미: 재연결 손잡이·메뉴·키보드 목록 장면(acceptance.md AC-REL-015·016·017).
// 단위 시험과 브라우저 시험 페이지가 같은 장면을 쓴다.
import type { Column, Schema, Table } from '../../src/model/types.js';
import { s0Schema } from './rel-m2.js';
import { columnRows } from './column-rows.js';

const col = (tableId: string, name: string, dataType: string, primaryKey = false): Column => ({
  id: `${tableId}.${name}`,
  physicalName: name,
  dataType,
  nullable: !primaryKey,
  primaryKey,
});

const table = (id: string, x: number, y: number, columns: Column[]): Table => ({
  id,
  physicalName: id,
  position: { x, y },
  columns,
});

/**
 * AC-REL-015 장면: S0에 c2(cid PK, ref INT, label VARCHAR(10))와 p3(id PK, x INT)를 더하고 비식별 p1 → c를 규칙으로 만든 관계 r
 * (자식 컬럼 c.id 연결). 관계 r은 p1·c가 위아래로 놓여 ㄷ자로 그려진다
 */
export function rel015Schema(): Schema {
  const s0 = s0Schema();
  return columnRows({
    ...s0,
    tables: [
      ...s0.tables,
      table('c2', 800, 300, [
        col('c2', 'cid', 'INT', true),
        col('c2', 'ref', 'INT'),
        col('c2', 'label', 'VARCHAR(10)'),
      ]),
      table('p3', 800, 0, [col('p3', 'id', 'INT', true), col('p3', 'x', 'INT')]),
    ],
    relationships: [
      {
        id: 'r',
        parentTableId: 'p1',
        parentColumnIds: ['p1.id'],
        childTableId: 'c',
        childColumnIds: ['c.id'],
        ownedChildColumnIds: [],
        identifying: false,
        parentCardinality: 'one',
        childCardinality: 'zeroOrMany',
      },
    ],
  });
}

/** AC-REL-017 장면: rel015Schema에서 주제 영역 필터로 g를 숨긴 장면 */
export function rel017Schema(): Schema {
  const s = rel015Schema();
  return {
    ...s,
    subjectAreas: [{ id: 'sa', name: 'sa', tableIds: ['p1', 'p2', 'c', 'c2', 'p3'] }],
    view: { names: 'physical', notation: 'ie', subjectAreaId: 'sa', relationshipSides: false },
  };
}

/** AC-REL-018 장면: 대상 mssql, 연결 cc.a와 소유 cc.b를 함께 가진 관계 cpcc(부모 cp(a, b)) */
export function rel018Schema(): Schema {
  return columnRows({
    version: 1,
    target: 'mssql',
    tables: [
      table('cp', 0, 0, [col('cp', 'a', 'INT', true), col('cp', 'b', 'INT', true)]),
      table('cc', 360, 0, [
        col('cc', 'ccid', 'INT', true),
        col('cc', 'a', 'INT'),
        col('cc', 'b', 'INT'),
        col('cc', 'z', 'INT'),
      ]),
    ],
    relationships: [
      {
        id: 'cpcc',
        parentTableId: 'cp',
        parentColumnIds: ['cp.a', 'cp.b'],
        childTableId: 'cc',
        childColumnIds: ['cc.a', 'cc.b'],
        ownedChildColumnIds: ['cc.b'],
        identifying: false,
        parentCardinality: 'zeroOrOne',
        childCardinality: 'zeroOrMany',
      },
    ],
    groups: [],
    subjectAreas: [],
  });
}
