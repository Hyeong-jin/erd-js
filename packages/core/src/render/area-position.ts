// 영역 탭의 보이는 자리 한 곳(SPEC-AREA-001 design.md §3.2, REQ-AREA-005).
// 영역 탭에서는 area.positions?.[id] ?? table.position, "전체"에서는 table.position을 읽는다. 둘 다 없으면 부르는 쪽이 자동 자리를 쓴다.
// 그리기·끌기·다시 배치·복사 조각·붙여넣기·툴바가 모두 이 두 함수만 읽는다. 순수 계산만 둔다(index 묶음, model 묶음 여유를 쓰지 않음).
import { getOwn } from '../model/own-property.js';
import type { Position, Schema, SubjectArea, Table } from '../model/types.js';

/** 지금 탭(활성 주제 영역). "전체"이거나 그 ID의 영역이 모델에 없으면 undefined */
export function activeArea(schema: Schema): SubjectArea | undefined {
  const id = schema.view?.subjectAreaId;
  return id === undefined ? undefined : schema.subjectAreas.find((a) => a.id === id);
}

// @MX:ANCHOR: [AUTO] 보이는 자리 규칙 — 그리기 데이터(syncTable·refreshView), 끌기 시작, 다시 배치 입력·결과 비교, 복사 조각 기준점, 붙여넣기가 부른다.
// @MX:REASON: SPEC-AREA-001 design.md §3.2의 하나뿐인 규칙이다. 한 곳이라도 table.position을 바로 읽으면 탭 그림과 편집 결과가 어긋난다(B1 목록)
export function visiblePosition(table: Table, area: SubjectArea | undefined): Position | undefined {
  // 자기 속성만 읽는다(테이블 이름이 constructor 같은 상속 속성이어도, SPEC-AREA-001 감사 F1)
  return getOwn(area?.positions, table.id) ?? table.position;
}
