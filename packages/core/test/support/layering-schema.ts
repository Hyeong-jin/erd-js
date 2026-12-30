// M9 층 판정 시험 데이터 (SPEC-ENGINE-001 T-086, acceptance.md AC-ENG-001 층 판정, AC-ENG-004 층 판정, AC-ENG-011, AC-ENG-013 쌓기 순서).
// 단위 시험과 브라우저 시험 페이지(e2e/support/harness-entry.ts)가 함께 쓴다. 위치는 (ox, oy)를 기준으로 둔다.
//  - L·U: 사각형 일부가 겹친다. U가 모델 순서상 뒤라 처음에는 U가 위이고, U의 아래 가장자리가 L 사각형 안에 있다.
//    L은 PK·FK·UQ·NN 컬럼을 가져 겹친 영역에 L의 행 글자·아이콘·PK 영역 바탕·구분선이 든다. L과 U 사이에는 관계가 없다(L의 FK는 K에서 온다).
//  - A → B 관계(식별, 같은 행 높이라 곧은 가로선)가 그 관계의 끝이 아닌 테이블 M의 사각형을 가로지른다.
//  - 그룹 G에 Q·P(P가 Q 위로 겹침), 그 둘과 겹치고 둘보다 위인 R(G 밖).
// 대조용 데이터(lOnTop)는 L이 모델 순서 맨 끝이다(처음부터 L이 U를 포함한 모든 테이블 위).
import type { Column, Relationship, Schema, Table } from '../../src/model/types.js';
import { columnRows } from './column-rows.js';

export const LAYER = {
  K: 'lay_K',
  L: 'lay_L',
  U: 'lay_U',
  A: 'lay_A',
  M: 'lay_M',
  B: 'lay_B',
  Q: 'lay_Q',
  P: 'lay_P',
  R: 'lay_R',
} as const;
export const LAYER_GROUP_ID = 'lay_G';
/** A → B 관계(M을 가로지름) */
export const LAYER_CROSSING_REL = 'lay_rel_AB';
/** K → L 관계(L의 FK 컬럼) */
export const LAYER_FK_REL = 'lay_rel_KL';

export interface LayeringOptions {
  /** 기준 위치. 기본 (0, 0) */
  readonly ox?: number;
  readonly oy?: number;
  /** 대조용: L을 모델 순서상 U 뒤에 둔다(처음부터 L이 위) */
  readonly lOnTop?: boolean;
}

const col = (
  table: string,
  name: string,
  set: Partial<Column> & Pick<Column, 'primaryKey' | 'nullable'>,
): Column => ({
  id: `${table}.${name}`,
  physicalName: name,
  dataType: set.dataType ?? 'VARCHAR(40)',
  ...set,
});

const table = (id: string, name: string, x: number, y: number, columns: Column[]): Table => ({
  id,
  physicalName: id,
  logicalName: name,
  position: { x, y },
  columns,
});

/** 층 판정 시험 테이블·관계·그룹(벤치마크 데이터에 더할 수 있게 조각으로) */
export function layeringParts(options: LayeringOptions = {}): {
  tables: Table[];
  relationships: Relationship[];
  groups: Schema['groups'];
} {
  const ox = options.ox ?? 0;
  const oy = options.oy ?? 0;
  const { K, L, U, A, M, B, Q, P, R } = LAYER;
  const k = table(K, '참조 원본 K', ox - 300, oy + 100, [
    col(K, 'id', { primaryKey: true, nullable: false, dataType: 'BIGINT' }),
  ]);
  // L: PK(PK 영역), FK(사슬 아이콘), UQ, NN, 그 밖 두 행 = 6행(높이 30 + 6 × 24 = 174)
  const l = table(L, '아래 테이블 L', ox, oy, [
    col(L, 'id', { primaryKey: true, nullable: false, dataType: 'BIGINT' }),
    col(L, 'k_id', { primaryKey: false, nullable: true, dataType: 'BIGINT' }),
    col(L, 'code', { primaryKey: false, nullable: false, unique: true }),
    col(L, 'title', { primaryKey: false, nullable: false }),
    col(L, 'memo', { primaryKey: false, nullable: true }),
    col(L, 'note', { primaryKey: false, nullable: true }),
  ]);
  // U: L 오른쪽 위에서 L 위로 겹친다(아래 가장자리 = oy + 106, L 안). 컬럼 이름을 길게 해 L보다 넓다
  const u = table(U, '위 테이블 U (넓은 이름)', ox + 20, oy - 20, [
    col(U, 'id', { primaryKey: true, nullable: false, dataType: 'BIGINT' }),
    col(U, 'upper_long_column_name_one', { primaryKey: false, nullable: true }),
    col(U, 'upper_long_column_name_two', { primaryKey: false, nullable: true }),
    col(U, 'upper_long_column_name_three', { primaryKey: false, nullable: true }),
  ]);
  // B보다 8px 위: 관계선이 꺾여야 통로 고정값이 적용된다
  const a = table(A, '부모 A', ox, oy + 392, [
    col(A, 'id', { primaryKey: true, nullable: false, dataType: 'BIGINT' }),
  ]);
  const m = table(M, '가운데 M', ox + 300, oy + 370, [
    col(M, 'id', { primaryKey: true, nullable: false, dataType: 'BIGINT' }),
    col(M, 'name', { primaryKey: false, nullable: true }),
    col(M, 'memo', { primaryKey: false, nullable: true }),
  ]);
  const b = table(B, '자식 B', ox + 620, oy + 400, [
    col(B, 'a_id', { primaryKey: true, nullable: false, dataType: 'BIGINT' }),
  ]);
  // 그룹 G의 Q·P(P가 Q 위)와 G 밖의 R(둘보다 위). 이름을 길게 해 폭을 넉넉히 둔다
  const q: Table = {
    ...table(Q, '그룹 안 아래 테이블 Q 넉넉한 폭', ox + 900, oy, [
      col(Q, 'id', { primaryKey: true, nullable: false, dataType: 'BIGINT' }),
      col(Q, 'group_member_column_q', { primaryKey: false, nullable: true }),
      col(Q, 'group_member_column_q2', { primaryKey: false, nullable: true }),
    ]),
    groupId: LAYER_GROUP_ID,
  };
  const p: Table = {
    ...table(P, '그룹 안 위 테이블 P 넉넉한 폭', ox + 940, oy + 40, [
      col(P, 'id', { primaryKey: true, nullable: false, dataType: 'BIGINT' }),
      col(P, 'group_member_column_p', { primaryKey: false, nullable: true }),
      col(P, 'group_member_column_p2', { primaryKey: false, nullable: true }),
    ]),
    groupId: LAYER_GROUP_ID,
  };
  const r = table(R, '그룹 밖 맨 위 테이블 R', ox + 1060, oy + 70, [
    col(R, 'id', { primaryKey: true, nullable: false, dataType: 'BIGINT' }),
    col(R, 'outside_column_r', { primaryKey: false, nullable: true }),
    col(R, 'outside_column_r2', { primaryKey: false, nullable: true }),
  ]);
  // 대조용은 L을 모델 순서 맨 끝에 둔다: L이 처음부터 모든 테이블 위라 L 클릭의 올리기 업로드가 0 B다(AC-ENG-013 (6) 차이 4 B)
  const tables = options.lOnTop ? [k, u, a, m, b, q, p, r, l] : [k, l, u, a, m, b, q, p, r];
  const relationships: Relationship[] = [
    {
      id: LAYER_FK_REL,
      parentTableId: K,
      parentColumnIds: [`${K}.id`],
      childTableId: L,
      childColumnIds: [`${L}.k_id`],
      identifying: false,
      parentCardinality: 'one',
      childCardinality: 'zeroOrMany',
    },
    {
      id: LAYER_CROSSING_REL,
      parentTableId: A,
      parentColumnIds: [`${A}.id`],
      childTableId: B,
      childColumnIds: [`${B}.a_id`],
      identifying: true,
      parentCardinality: 'one',
      childCardinality: 'oneOrMany',
      // 통로를 고정한 선은 우회하지 않아 M 밑을 지난다(SPEC-REL-001 design.md §10.6). 33 = 자동 통로 거리
      route: { laneOffset: 33 },
    },
  ];
  return { tables, relationships, groups: [{ id: LAYER_GROUP_ID, name: '층 그룹 G' }] };
}

/** 층 판정 시험 데이터만 든 모델 */
export function layeringSchema(options: LayeringOptions = {}): Schema {
  return columnRows({ version: 1, ...layeringParts(options), subjectAreas: [] });
}

/** 벤치마크 데이터에 층 판정 테이블을 더한다(AC-ENG-013 (6) 테이블 1,000·10,000개 두 벌). 벤치마크 위치와 겹치지 않게 음수 쪽에 둔다 */
export const LAYER_BENCH_ORIGIN = { ox: -6_000, oy: -6_000 } as const;

export function withLayering(
  schema: Schema,
  options: Pick<LayeringOptions, 'lOnTop'> = {},
): Schema {
  const parts = layeringParts({ ...LAYER_BENCH_ORIGIN, ...options });
  return {
    ...schema,
    tables: [...schema.tables, ...parts.tables],
    relationships: [...schema.relationships, ...parts.relationships],
    groups: [...schema.groups, ...parts.groups],
  };
}

/** 모델에서 테이블(과 그 테이블에 붙은 관계)·관계를 뺀 사본(비교용 장면) */
export function schemaWithout(
  schema: Schema,
  remove: { tables?: readonly string[]; relationships?: readonly string[] },
): Schema {
  const tables = new Set(remove.tables ?? []);
  const rels = new Set(remove.relationships ?? []);
  const keptRels = schema.relationships.filter(
    (r) => !rels.has(r.id) && !tables.has(r.parentTableId) && !tables.has(r.childTableId),
  );
  // 지운 관계가 만든 자식 FK 컬럼은 그대로 둔다(행 모양만 달라지면 비교가 깨지므로 K → L 관계는 빼지 않는다)
  return {
    ...schema,
    tables: schema.tables.filter((t) => !tables.has(t.id)),
    relationships: keptRels,
  };
}
