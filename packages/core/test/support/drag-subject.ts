// AC-ENG-007 시험 데이터: "관계 5개가 연결된 테이블 하나와 벤치마크 데이터" (SPEC-ENGINE-001 T-015).
// mixed 벤치마크에는 1,000개 묶음과 1만 개 묶음에서 모두 관계가 정확히 5개인 테이블이 없다(2026-11-07 확인: 0개).
// 그래서 두 묶음에 모두 있는 앞쪽 테이블 다섯 개를 부모로 하는 자식 테이블 하나를 더한다. 두 묶음에서 이 테이블과 관계는 같다.
// 브라우저 시험 페이지(e2e/support/harness-entry.ts)도 쓰므로 벤치마크 생성기를 import하지 않는다.
import type { Column, Relationship, Schema, Table } from '../../src/model/types.js';

export const DRAG_SUBJECT_ID = 'ac007_subject';
export const DRAG_SUBJECT_RELATIONSHIPS = 5;

/** 앞쪽 테이블 중 PK 컬럼이 하나인 다섯 개를 부모로, 관계 5개가 붙은 자식 테이블을 더한 모델을 돌려준다 */
export function withDragSubject(schema: Schema): Schema {
  const parents = schema.tables
    .filter((t) => t.columns.filter((c) => c.primaryKey).length === 1)
    .slice(0, DRAG_SUBJECT_RELATIONSHIPS);
  if (parents.length < DRAG_SUBJECT_RELATIONSHIPS) throw new Error('not enough parent tables');
  const anchor = parents[0]?.position ?? { x: 0, y: 0 };
  const columns: Column[] = [
    {
      id: `${DRAG_SUBJECT_ID}.id`,
      physicalName: 'id',
      dataType: 'BIGINT',
      nullable: false,
      primaryKey: true,
    },
    ...parents.map((p, k) => ({
      id: `${DRAG_SUBJECT_ID}.fk_${k + 1}`,
      physicalName: `${p.physicalName}_id`,
      logicalName: `참조 ${k + 1}`,
      dataType: 'BIGINT',
      nullable: true,
      primaryKey: false,
    })),
  ];
  const subject: Table = {
    id: DRAG_SUBJECT_ID,
    physicalName: DRAG_SUBJECT_ID,
    logicalName: '끌기 대상',
    position: { x: anchor.x, y: anchor.y - 400 },
    columns,
  };
  const relationships: Relationship[] = parents.map((p, k) => ({
    id: `${DRAG_SUBJECT_ID}.rel_${k + 1}`,
    parentTableId: p.id,
    parentColumnIds: [p.columns.find((c) => c.primaryKey)?.id ?? ''],
    childTableId: DRAG_SUBJECT_ID,
    childColumnIds: [`${DRAG_SUBJECT_ID}.fk_${k + 1}`],
    identifying: false,
    parentCardinality: 'one',
    childCardinality: 'zeroOrMany',
  }));
  return {
    ...schema,
    tables: [...schema.tables, subject],
    relationships: [...schema.relationships, ...relationships],
  };
}
