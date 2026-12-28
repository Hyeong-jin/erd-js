// 주제 영역 넣기 규칙(SPEC-AREA-001 REQ-AREA-008, design.md §3.3 A4·C6). 명령 하나만 만들고 모델은 바꾸지 않는다.
// - 이미 소속인 테이블은 건드리지 않는다. 새로 드는 테이블이 없으면 null(명령 없음).
// - 자리 복사(A4): 새로 드는 테이블마다 바탕 자리가 있으면 positions[id] = 바탕 자리. 없으면 키를 두지 않는다(자동 자리).
// - 한 단계(C6): neighbours면 넣는 집합의 관계 상대 테이블을 한 번만 더한다. 자기 참조는 더할 테이블이 없다.
// 메뉴·툴바(M3·M4)와 붙여넣기 밖의 넣기 동작이 이 함수 하나를 쓴다.
import type { Command } from '../model/commands/types.js';
import { setOwn } from '../model/own-property.js';
import type { Position, Schema } from '../model/types.js';

export interface InsertOptions {
  /** 관계로 이어진 테이블까지 한 단계 넓힌다(C6) */
  readonly neighbours?: boolean;
}

/** 영역에 테이블을 넣는 updateSubjectArea 명령. 영역이 없거나 새로 드는 테이블이 없으면 null */
export function insertIntoAreaCommand(
  schema: Schema,
  areaId: string,
  tableIds: readonly string[],
  options: InsertOptions = {},
): Command | null {
  const area = schema.subjectAreas.find((a) => a.id === areaId);
  if (!area) return null;
  const known = new Map(schema.tables.map((t) => [t.id, t]));
  const picked = new Set(tableIds.filter((id) => known.has(id)));
  if (options.neighbours) {
    const first = new Set(picked);
    for (const r of schema.relationships) {
      if (first.has(r.parentTableId)) picked.add(r.childTableId);
      if (first.has(r.childTableId)) picked.add(r.parentTableId);
    }
  }
  const members = new Set(area.tableIds);
  const added = [...picked].filter((id) => !members.has(id));
  if (added.length === 0) return null;
  const positions: Record<string, Position> = { ...area.positions };
  for (const id of added) {
    const position = known.get(id)?.position;
    // 자기 속성으로 쓴다(테이블 이름이 __proto__여도, SPEC-AREA-001 감사 F1)
    if (position) setOwn(positions, id, { x: position.x, y: position.y });
  }
  return {
    type: 'updateSubjectArea',
    subjectAreaId: area.id,
    set: { tableIds: [...area.tableIds, ...added], positions },
  };
}
