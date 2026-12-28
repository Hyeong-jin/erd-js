// 새 요소 이름·ID와 새 테이블 명령 (SPEC-CANVAS-001 DC17). 툴바 "테이블 추가"와 엔진 테이블 도구가 같은 함수를 쓴다.
// 예전 자리: freeId·freeNumber는 ui/model.ts, addTableCommand는 ui/toolbar.ts(동작은 그대로 옮겼다).
// 모듈 최상위에는 함수 정의만 둔다(REQ-ENG-024).
import type { Command } from './commands/types.js';
import type { Schema } from './types.js';

// @MX:NOTE: [AUTO] 새 요소 ID는 테이블·컬럼·관계·그룹·주제 영역 ID를 모두 피한다(엔진 ID 공간이 하나다). 이름 번호는 freeNumber가 따로 정한다(M3 가정 8)
/** 모델에 없는 ID: base, base_2, base_3 … 중 처음 비어 있는 것 */
export function freeId(schema: Schema, base: string): string {
  const used = new Set<string>();
  for (const t of schema.tables) {
    used.add(t.id);
    for (const c of t.columns) used.add(c.id);
  }
  for (const r of schema.relationships) used.add(r.id);
  for (const g of schema.groups) used.add(g.id);
  for (const a of schema.subjectAreas) used.add(a.id);
  // 캔버스 물건 ID도 같은 ID 공간이다(SPEC-CANVAS-001 design.md §2.1)
  for (const o of schema.canvasObjects ?? []) used.add(o.id);
  if (!used.has(base)) return base;
  for (let n = 2; ; n++) if (!used.has(`${base}_${n}`)) return `${base}_${n}`;
}

// @MX:NOTE: [AUTO] 새 이름 번호 N은 1부터 비어 있는 가장 작은 값이다("주제 영역 N", "그룹 N", table_N, column_N). 지운 번호를 다시 쓴다
/** 이름 목록에서 비어 있는 가장 작은 번호 N(prefix + N) */
export function freeNumber(names: readonly string[], prefix: string): number {
  const used = new Set(names);
  for (let n = 1; ; n++) if (!used.has(`${prefix}${n}`)) return n;
}

// @MX:ANCHOR: [AUTO] 새 테이블 명령 한 곳 — 툴바 테이블 추가(U-01), 엔진 테이블 도구(SPEC-CANVAS-001 §4.1)가 부른다
// @MX:REASON: 자리 규칙(받은 점 − (100, 40))과 영역 탭 소속 넣기를 두 길이 똑같이 따라야 한다. 테이블 도구는 at = 왼쪽 위 + (100, 40)으로 부른다
/**
 * 새 테이블(U-01): table_N(비어 있는 가장 작은 N), PK 컬럼 id 하나, at − (100, 40) 자리.
 * 영역 탭(areaId)이면 같은 batch에서 그 영역 소속으로 넣고 탭 자리 = 바탕 자리(한 단계, SPEC-AREA-001 REQ-AREA-009)
 */
export function addTableCommand(
  schema: Schema,
  at: { x: number; y: number },
  areaId: string | null,
): Command {
  const n = freeNumber(
    schema.tables.map((t) => t.physicalName),
    'table_',
  );
  const id = freeId(schema, `table_${n}`);
  const position = { x: Math.round(at.x - 100), y: Math.round(at.y - 40) };
  const add: Command = {
    type: 'addTable',
    table: {
      id,
      physicalName: `table_${n}`,
      columns: [
        { id: `${id}.id`, physicalName: 'id', dataType: 'INT', nullable: false, primaryKey: true },
      ],
      position,
    },
  };
  const area = schema.subjectAreas.find((a) => a.id === areaId);
  if (!area) return add;
  return {
    type: 'batch',
    commands: [
      add,
      {
        type: 'updateSubjectArea',
        subjectAreaId: area.id,
        set: {
          tableIds: [...area.tableIds, id],
          positions: { ...area.positions, [id]: { ...position } },
        },
      },
    ],
  };
}
