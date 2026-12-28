// SPEC-REL-001 M4 시험 도우미: 경로 고정값·라벨·계보 장면(acceptance.md AC-REL-020~022). 단위 시험과 브라우저 시험 페이지가 같은 장면을 쓴다.
import type {
  Column,
  Relationship,
  RelationshipRoute,
  Schema,
  Table,
} from '../../src/model/types.js';
import { rel015Schema } from './rel-m3.js';

const col = (tableId: string, name: string, primaryKey = false): Column => ({
  id: `${tableId}.${name}`,
  physicalName: name,
  dataType: 'INT',
  nullable: !primaryKey,
  primaryKey,
});

/** 테이블: PK id + 일반 컬럼 c0, c1 */
export const m4Table = (id: string, x: number, y: number): Table => ({
  id,
  physicalName: id,
  position: { x, y },
  columns: [col(id, 'id', true), col(id, 'c0'), col(id, 'c1')],
});

/** 비식별 관계 parent.id → child.c0 */
export const m4Rel = (
  id: string,
  parent: string,
  child: string,
  route?: RelationshipRoute,
): Relationship => ({
  id,
  parentTableId: parent,
  parentColumnIds: [`${parent}.id`],
  childTableId: child,
  childColumnIds: [`${child}.c0`],
  ownedChildColumnIds: [],
  identifying: false,
  parentCardinality: 'one',
  childCardinality: 'zeroOrMany',
  ...(route ? { route } : {}),
});

export const m4Schema = (tables: Table[], relationships: Relationship[]): Schema => ({
  version: 1,
  tables,
  relationships,
  groups: [],
  subjectAreas: [],
});

/** AC-REL-020 (가): 가로 범위가 겹친 두 테이블(P 위, C 아래)의 관계 r */
export const overlapScene = (route?: RelationshipRoute): Schema =>
  m4Schema([m4Table('P', 0, 0), m4Table('C', 30, 300)], [m4Rel('r', 'P', 'C', route)]);

/** AC-REL-020 (나)·(다): 마주 보는 두 테이블. cx = C의 x(틈을 정하려고 시험이 고른다) */
export const facingScene = (cx: number, route?: RelationshipRoute): Schema =>
  m4Schema([m4Table('P', 0, 0), m4Table('C', cx, 250)], [m4Rel('r', 'P', 'C', route)]);

/**
 * AC-REL-020 (마)·(바): 같은 부모 행 P.id·같은 옆면(오른쪽)·같은 선 모양(점선)으로 나가 줄기 하나를 이루는 R1~R3(자식 C1 위, C2 가운데, C3 아래).
 * R2에만 route를 준다
 */
export const trunkScene = (r2Route?: RelationshipRoute): Schema =>
  m4Schema(
    [
      m4Table('P', 0, 0),
      m4Table('C1', 400, -250),
      m4Table('C2', 400, 150),
      m4Table('C3', 400, 450),
    ],
    [m4Rel('R1', 'P', 'C1'), m4Rel('R2', 'P', 'C2', r2Route), m4Rel('R3', 'P', 'C3')],
  );

/** AC-REL-016 (7) 장면: AC-REL-015 장면(rel015)의 관계 r에 route { parentSide: left, laneOffset: 40 }을 둔 장면 */
export const rel016RouteSchema = (): Schema => {
  const s = rel015Schema();
  return {
    ...s,
    relationships: s.relationships.map((r) => ({
      ...r,
      route: { parentSide: 'left', laneOffset: 40 },
    })),
  };
};

/** AC-REL-020 손잡이 장면: 줄기 장면에서 R2의 통로 거리를 120으로 고정한 장면 */
export const rel020Schema = (): Schema => trunkScene({ laneOffset: 120 });

/**
 * AC-REL-021 장면: 동사구가 있는 관계 ph(P1 → A, 동사구 has), 이름만 있는 관계 nm(P2 → B, 이름 owns), 둘 다 없는 관계 no(P3 → C),
 * 줄기를 함께 쓰는 관계 tr1·tr2(P4 → D1·D2, 동사구 x·y), 자식 쪽 가로선이 짧은 관계 sh(P5 → E, 자식이 더 바깥인 ㄷ자, 동사구 z)
 */
export const labelScene = (relationshipLabels?: boolean): Schema => {
  const withText = (r: Relationship, extra: Partial<Relationship>): Relationship => ({
    ...r,
    ...extra,
  });
  return {
    ...m4Schema(
      [
        m4Table('P1', 0, 0),
        m4Table('A', 500, 100),
        m4Table('P2', 0, 400),
        m4Table('B', 500, 500),
        m4Table('P3', 0, 800),
        m4Table('C', 500, 900),
        m4Table('P4', 0, 1200),
        m4Table('D1', 500, 1100),
        m4Table('D2', 500, 1450),
        m4Table('P5', 0, 1800),
        m4Table('E', 60, 1950),
      ],
      [
        withText(m4Rel('ph', 'P1', 'A'), { phrase: { parent: 'has', child: 'of' } }),
        withText(m4Rel('nm', 'P2', 'B'), { name: 'owns' }),
        m4Rel('no', 'P3', 'C'),
        withText(m4Rel('tr1', 'P4', 'D1'), { phrase: { parent: 'x' } }),
        withText(m4Rel('tr2', 'P4', 'D2'), { phrase: { parent: 'y' } }),
        withText(m4Rel('sh', 'P5', 'E'), { phrase: { parent: 'z' } }),
      ],
    ),
    ...(relationshipLabels === undefined
      ? {}
      : { view: { names: 'logical' as const, notation: 'ie' as const, relationshipLabels } }),
  };
};
