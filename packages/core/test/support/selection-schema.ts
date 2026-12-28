// AC-ENG-013 시험 데이터: "테이블 10개(그룹 하나에 3개 포함)" (SPEC-ENGINE-001 T-037~T-039).
// t1~t10을 5열 2행 격자(가로 320, 세로 300 간격)에 둔다. 그룹 g1에는 둘째 행의 t6·t7·t8이 든다.
// 단위 시험과 브라우저 시험 페이지(e2e/support/harness-entry.ts)가 함께 쓴다.
import type { Schema, Table } from '../../src/model/types.js';

export const SELECTION_GROUP_ID = 'g1';
export const SELECTION_GROUP_MEMBERS = ['t6', 't7', 't8'] as const;
export const SELECTION_GRID = { columns: 5, dx: 320, dy: 300 } as const;

const table = (n: number): Table => {
  const id = `t${n}`;
  const k = n - 1;
  return {
    id,
    physicalName: id,
    logicalName: `테이블 ${n}`,
    position: {
      x: (k % SELECTION_GRID.columns) * SELECTION_GRID.dx,
      y: Math.floor(k / SELECTION_GRID.columns) * SELECTION_GRID.dy,
    },
    ...((SELECTION_GROUP_MEMBERS as readonly string[]).includes(id)
      ? { groupId: SELECTION_GROUP_ID }
      : {}),
    columns: [
      { id: `${id}.id`, physicalName: 'id', dataType: 'BIGINT', nullable: false, primaryKey: true },
      {
        id: `${id}.name`,
        physicalName: 'name',
        dataType: 'VARCHAR(40)',
        nullable: true,
        primaryKey: false,
      },
    ],
  };
};

export function selectionSchema(): Schema {
  return {
    version: 1,
    tables: Array.from({ length: 10 }, (_, k) => table(k + 1)),
    relationships: [],
    groups: [{ id: SELECTION_GROUP_ID, name: '묶음' }],
    subjectAreas: [],
  };
}
