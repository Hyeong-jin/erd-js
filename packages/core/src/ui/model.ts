// 부품이 읽는 모델. 엔진 공개 API에는 모델 조회 함수가 없으므로 내부 통로(editor/plugin-host.ts)의 지금 스키마를 읽는다.
// 타입은 모델 타입을 빌려 쓰지만(컴파일 시점 전용) 모델 코드는 새 이름 모듈(new-names)만 import한다.
import { pluginHost } from '../editor/plugin-host.js';
import type { ErdEditor } from '../editor/types.js';
import type { CanvasObject, Column, Group, Relationship, Schema, Table } from '../model/types.js';

export type { CanvasObject, Column, Group, Relationship, Schema, Table };

// @MX:WARN: [AUTO] 복사본이 아니라 저장소의 스키마 그 자체다. 부품은 읽기만 한다
// @MX:REASON: 저장소는 고칠 때 바뀐 객체만 새로 만들어(Draft) 바뀌지 않은 객체를 실행 취소 기록과 함께 쓴다. 여기서 고치면 기록이 깨진다.
// 전에는 부를 때마다 serialize('json')을 다시 읽어, 테이블 10,000개에서 컬럼 하나를 더할 때 약 1.4초가 걸렸다
/** 지금 모델(읽기 전용). createErd로 만든 에디터가 아니면 JSON 형식을 다시 읽은 사본 */
export function readModel(editor: ErdEditor): Schema {
  return pluginHost(editor)?.getSchema() ?? (JSON.parse(editor.serialize('json')) as Schema);
}

/** 선택 요소 하나의 종류와 값 */
export type ElementRef =
  | { readonly kind: 'table'; readonly table: Table }
  | { readonly kind: 'column'; readonly table: Table; readonly column: Column }
  | { readonly kind: 'relationship'; readonly relationship: Relationship }
  | { readonly kind: 'group'; readonly group: Group }
  | { readonly kind: 'canvasObject'; readonly object: CanvasObject };

// @MX:ANCHOR: [AUTO] 요소 ID → 종류 판정의 한 곳 — 찾는 순서는 테이블, 관계, 컬럼, 그룹이다
// @MX:REASON: 속성 패널·구역 이동·인라인 편집기가 선택 요소의 종류를 이 함수로 정한다. 순서를 바꾸면 같은 ID 공간에서 다른 종류로 읽혀 패널 내용과 초점 복귀가 달라진다
/** 요소 ID → 종류와 값. 모르면 null */
export function findElement(schema: Schema, id: string): ElementRef | null {
  for (const table of schema.tables) {
    if (table.id === id) return { kind: 'table', table };
  }
  for (const relationship of schema.relationships) {
    if (relationship.id === id) return { kind: 'relationship', relationship };
  }
  for (const table of schema.tables) {
    const column = table.columns.find((c) => c.id === id);
    if (column) return { kind: 'column', table, column };
  }
  const group = schema.groups.find((g) => g.id === id);
  if (group) return { kind: 'group', group };
  // 캔버스 물건(SPEC-CANVAS-001): 그룹 다음. 물건 없는 문서는 배열이 없다
  const object = schema.canvasObjects?.find((o) => o.id === id);
  if (object) return { kind: 'canvasObject', object };
  return null;
}

// @MX:NOTE: [AUTO] 표시 순서(결정 D5) — 엔진이 그리는 순서와 같다: PK 컬럼(모델 순서) 다음 나머지(모델 순서).
// 엔진 render/display-order.ts와 같은 규칙을 UI 쪽에 다시 적는다(부품은 엔진 내부를 import하지 않는다)
/** 테이블 컬럼의 표시 순서 */
export function displayColumns(table: Table): Column[] {
  return [
    ...table.columns.filter((c) => c.primaryKey),
    ...table.columns.filter((c) => !c.primaryKey),
  ];
}

/** 선택 ID 가운데 테이블 ID(선택 순서) */
export function selectedTableIds(schema: Schema, ids: readonly string[]): string[] {
  const tables = new Set(schema.tables.map((t) => t.id));
  return ids.filter((id) => tables.has(id));
}

// 새 ID·이름 번호는 엔진 테이블 도구와 같은 공유 모듈을 쓴다(SPEC-CANVAS-001 DC17)
export { freeId, freeNumber } from '../model/new-names.js';
