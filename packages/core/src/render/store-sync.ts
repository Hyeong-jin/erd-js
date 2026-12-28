// 저장소 변경 이벤트 → 렌더링 데이터 부분 갱신 (SPEC-ENGINE-001 T-012, design.md §1, REQ-ENG-002·007).
// 엔진은 Store를 구독만 하고 직접 바꾸지 않는다. 이벤트에 적힌 요소의 칸만 다시 쓴다(실행 취소·외부 교체 포함).
import type { ChangeEvent, Schema, Store } from '../model/index.js';
import type { RenderData } from './render-data/index.js';

/** 변경 이벤트 하나를 렌더링 데이터에 반영한다 */
export function applyChange(rd: RenderData, schema: Schema, event: ChangeEvent): void {
  rd.setSchema(schema);
  const tableById = new Map(schema.tables.map((t) => [t.id, t]));
  const relById = new Map(schema.relationships.map((r) => [r.id, r]));

  // 1. 지운 것부터: 관계 → 테이블 → 그룹
  for (const id of event.relationships.removed) rd.removeRelationship(id);
  for (const id of event.tables.removed) rd.removeTable(id);
  for (const id of event.groups.removed) rd.removeGroup(id);

  // 2. 그룹을 먼저 맞춰야 소속 테이블이 그룹 상자를 고칠 수 있다
  for (const id of [...event.groups.added, ...event.groups.updated]) {
    const group = schema.groups.find((g) => g.id === id);
    if (group) rd.syncGroup(group);
  }

  // 3. 테이블과, 컬럼이 바뀐 테이블. 새로 들어온 테이블은 모델 순서대로 맨 위에 쌓이므로(M9 design.md §3.7) 모델 순서로 먼저 반영한다
  const order = new Map(schema.tables.map((t, k) => [t.id, k]));
  const added = [...event.tables.added].sort(
    (a, b) => (order.get(a) ?? Infinity) - (order.get(b) ?? Infinity),
  );
  const touched = new Set<string>([...added, ...event.tables.updated]);
  for (const ref of [...event.columns.added, ...event.columns.updated, ...event.columns.removed]) {
    touched.add(ref.tableId);
  }
  for (const id of touched) {
    const table = tableById.get(id);
    if (table) rd.syncTable(table);
  }

  // 4. 관계(자식 행의 FK 표시 포함)
  for (const id of [...event.relationships.added, ...event.relationships.updated]) {
    const rel = relById.get(id);
    if (rel) rd.syncRelationship(rel);
  }
  // 5. 보기 설정·주제 영역(이름 표시·항목·표기법·필터, M6a T-049·T-051)과 스키마 필드(대상 DB, SPEC-DB-001):
  //    그리기용 보기 설정이 바뀌었으면 모두 다시 맞춘다
  // @MX:WARN: [AUTO] 대상 변경(updateSchema target)은 events.ts에서 view가 아닌 schema 표시만 세운다. event.schema를 빼면 대상을 바꿔도 다시 그리지 않는다
  // @MX:REASON: SPEC-DB-001 plan.md B-12(AC-DB-010). 대상이 그대로인 스키마 변경(meta 등)은 refreshView()가 false를 돌려 비용이 거의 없다
  const areas = event.subjectAreas;
  if (
    event.view ||
    event.schema ||
    areas.added.length + areas.updated.length + areas.removed.length > 0
  ) {
    rd.refreshView();
  }
  rd.compact();
}

/** 저장소를 구독한다. 반영할 때마다 onChange(그리기 일정의 dataDirty)를 부른다. 구독 해제 함수를 돌려준다 */
export function syncStore(store: Store, rd: RenderData, onChange: () => void): () => void {
  return store.subscribe((event) => {
    applyChange(rd, store.getSchema(), event);
    onChange();
  });
}
