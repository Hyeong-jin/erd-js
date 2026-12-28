// React 제어 모드 데모의 부모 상태 (SPEC-SITE-001 REQ-SITE-009, AC-SITE-009).
// 부모가 스키마를 쥐고 ErdEditor의 schema 속성으로 넘긴다. 편집이 올 때마다 새 스키마를 받고, Reset은 처음 스키마를 다시 넘긴다.
import type { Command, Schema } from '@erd-js/core/model';

/** addTable 명령이 받는 테이블(core는 Table 타입을 루트에서 내보내지 않아 명령 타입에서 꺼낸다) */
export type NewTable = Extract<Command, { type: 'addTable' }>['table'];

/** 두 데모의 "테이블 추가" 단추가 더하는 테이블: 키 컬럼 하나. 위치가 없어 자동 배치가 놓는다 */
export function noteTable(n: number): NewTable {
  const id = `note_${n}`;
  return {
    id,
    physicalName: id,
    columns: [
      { id: `${id}.id`, physicalName: 'id', dataType: 'BIGINT', nullable: false, primaryKey: true },
    ],
  };
}

export interface ControlledState {
  /** ErdEditor schema 속성으로 넘길 값 */
  readonly schema: Schema;
  /** 마지막 Reset 뒤 편집기에서 받은 변경 수(제어 모드가 눈에 보이도록) */
  readonly changes: number;
}

export type ControlledAction =
  | { readonly type: 'change'; readonly schema: Schema }
  | { readonly type: 'reset'; readonly schema: Schema };

export function initControlled(schema: Schema): ControlledState {
  return { schema, changes: 0 };
}

export function controlledReducer(
  state: ControlledState,
  action: ControlledAction,
): ControlledState {
  // Reset은 처음 객체를 그대로 넘긴다. ErdEditor는 schema 참조가 바뀌면 load로 교체한다
  if (action.type === 'reset') return initControlled(action.schema);
  return { schema: action.schema, changes: state.changes + 1 };
}
