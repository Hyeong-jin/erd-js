// AC-ENG-008 (10)~(12) 끝 기호 선 굵기 시험 데이터 (SPEC-ENGINE-001 T-086, M9 D-25).
// 부모(왼쪽)와 자식(오른쪽) 쌍 셋. 자식 FK 컬럼이 자식의 첫 행(PK)이라 관계선이 같은 높이의 곧은 가로선이고, 자식 끝은 자식 왼쪽 옆면에 붙는다.
// 잴 부품이 붙은 관계는 모두 식별 관계(실선)다 — 잴 열이 점선(6-4)의 빈 칸에 걸리지 않게.
//  - mk_many: 자식 카디널리티 하나 이상(IE 막대 x = 17, IDEF1X 글자 P)
//  - mk_zero_one: 없거나 하나(IE 원 가운데 x = 16.5, 지름 9)
//  - mk_one: 정확히 하나(IDEF1X 글자 1)
// 쌍 사이 세로 간격 300, 틈 300으로 다른 끝 기호·테이블이 적분 창에 들지 않는다.
import type {
  ChildCardinality,
  Notation,
  Relationship,
  Schema,
  Table,
} from '../../src/model/types.js';

export const MARKER_RELS = {
  many: 'mk_many',
  zeroOrOne: 'mk_zero_one',
  one: 'mk_one',
  /** IDEF1X 빈 마름모(부모 없거나 하나, 비식별) — 크기 기록과 채움 판정만(굵기는 재지 않음) */
  diamond: 'mk_diamond',
} as const;

const pair = (
  key: string,
  y: number,
  child: ChildCardinality,
): { tables: Table[]; rel: Relationship } => {
  const parent = `mk_p_${key}`;
  const kid = `mk_c_${key}`;
  return {
    tables: [
      {
        id: parent,
        physicalName: parent,
        position: { x: 0, y },
        columns: [
          {
            id: `${parent}.id`,
            physicalName: 'id',
            dataType: 'BIGINT',
            nullable: false,
            primaryKey: true,
          },
        ],
      },
      {
        id: kid,
        physicalName: kid,
        position: { x: 500, y },
        columns: [
          {
            id: `${kid}.p_id`,
            physicalName: 'p_id',
            dataType: 'BIGINT',
            nullable: false,
            primaryKey: true,
          },
        ],
      },
    ],
    rel: {
      id: `mk_${key}`,
      parentTableId: parent,
      parentColumnIds: [`${parent}.id`],
      childTableId: kid,
      childColumnIds: [`${kid}.p_id`],
      identifying: true,
      parentCardinality: 'one',
      childCardinality: child,
    },
  };
};

export function markerSchema(notation: Notation): Schema {
  const parts = [
    pair('many', 0, 'oneOrMany'),
    pair('zero_one', 300, 'zeroOrOne'),
    pair('one', 600, 'one'),
  ];
  const dp = 'mk_p_diamond';
  const dc = 'mk_c_diamond';
  const diamondTables: Table[] = [
    {
      id: dp,
      physicalName: dp,
      position: { x: 0, y: 900 },
      columns: [
        {
          id: `${dp}.id`,
          physicalName: 'id',
          dataType: 'BIGINT',
          nullable: false,
          primaryKey: true,
        },
      ],
    },
    {
      id: dc,
      physicalName: dc,
      position: { x: 500, y: 900 },
      columns: [
        {
          id: `${dc}.id`,
          physicalName: 'id',
          dataType: 'BIGINT',
          nullable: false,
          primaryKey: true,
        },
        {
          id: `${dc}.p_id`,
          physicalName: 'p_id',
          dataType: 'BIGINT',
          nullable: true,
          primaryKey: false,
        },
      ],
    },
  ];
  const diamond: Relationship = {
    id: MARKER_RELS.diamond,
    parentTableId: dp,
    parentColumnIds: [`${dp}.id`],
    childTableId: dc,
    childColumnIds: [`${dc}.p_id`],
    identifying: false,
    parentCardinality: 'zeroOrOne',
    childCardinality: 'zeroOrMany',
  };
  return {
    version: 1,
    tables: [...parts.flatMap((p) => p.tables), ...diamondTables],
    relationships: [...parts.map((p) => p.rel), diamond],
    groups: [],
    subjectAreas: [],
    view: { names: 'physical', notation },
  };
}
