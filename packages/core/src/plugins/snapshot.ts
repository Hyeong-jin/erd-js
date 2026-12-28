// 스키마 스냅숏과 요소 조회(SPEC-PLUGIN-001 REQ-PLG-011, design.md S-6·§3.3).
// 스냅숏은 저장소의 지금 스키마 객체 그대로이고 타입만 깊은 읽기 전용이다: 같은 판이면 같은 객체, 알린 변경 뒤에는 다른 객체.
// 복사·얼리기(Object.freeze)를 하지 않는다(spec.md §1.5 하지 않는 것).
import type { Column, Relationship, Schema, Table } from '../model/types.js';

/** 깊은 읽기 전용(배열·객체를 끝까지). 함수는 그대로 둔다 */
export type DeepReadonly<T> = T extends (...args: never[]) => unknown
  ? T
  : T extends readonly (infer U)[]
    ? readonly DeepReadonly<U>[]
    : T extends object
      ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
      : T;

/** 플러그인에 주는 스키마 스냅숏 */
export type SchemaSnapshot = DeepReadonly<Schema>;

/** 조회 결과: 테이블·컬럼(든 테이블과 함께)·관계 */
export type FoundElement =
  | { readonly kind: 'table'; readonly table: DeepReadonly<Table> }
  | {
      readonly kind: 'column';
      readonly table: DeepReadonly<Table>;
      readonly column: DeepReadonly<Column>;
    }
  | { readonly kind: 'relationship'; readonly relationship: DeepReadonly<Relationship> };

/** 스키마 객체 → ID 색인. 스키마가 사라지면 색인도 사라진다(모듈 최상위는 WeakMap 하나, REQ-ENG-024) */
const indexes = new WeakMap<object, Map<string, FoundElement>>();

/** ID로 테이블·컬럼·관계를 찾는다. 색인은 스키마 객체마다 처음 찾을 때 한 번 만든다. 없으면 undefined */
export function findElement(schema: SchemaSnapshot, id: string): FoundElement | undefined {
  let index = indexes.get(schema);
  if (index === undefined) {
    const made = new Map<string, FoundElement>();
    index = made;
    // 같은 ID가 둘이면 먼저 만난 것(모델 차례: 테이블과 그 컬럼, 그다음 관계)을 둔다
    const add = (key: string, found: FoundElement): void => {
      if (!made.has(key)) made.set(key, found);
    };
    for (const table of schema.tables) {
      add(table.id, { kind: 'table', table });
      for (const column of table.columns) add(column.id, { kind: 'column', table, column });
    }
    for (const relationship of schema.relationships) {
      add(relationship.id, { kind: 'relationship', relationship });
    }
    indexes.set(schema, made);
  }
  return index.get(id);
}
