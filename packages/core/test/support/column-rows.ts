// 관계선을 컬럼 행에 붙이는 방식(relationshipSides: false)으로 고정한 시험 모델.
// 기본값은 네 변에 나눠 붙이기(2026-12-31 사용자 결정)라, 컬럼 행 방식의 좌표·줄기·통로를 재는 시험은 이 함수로 방식을 적어 둔다.
import type { Schema } from '../../src/model/types.js';

export const columnRows = (schema: Schema): Schema => ({
  ...schema,
  view: { names: 'logical', notation: 'ie', ...schema.view, relationshipSides: false },
});
