// headless 문서 배치 (SPEC-LAYOUT-001 design.md §5.1, REQ-LAY-013).
// 스키마를 받아 바탕 탭 자리와 영역 탭 자리를 채운 새 스키마를 돌려준다. 입력은 바꾸지 않는다.
// 편집기는 이 함수를 부르지 않는다(지금 경로 유지). 같은 배치 함수(layoutPending·layoutTables)를 쓰므로 결과 규칙은 같다.
import type { Position, Schema, SubjectArea, Table } from '../model/types.js';
import { foldedAs } from '../model/fold.js';
import { getOwn, setOwn } from '../model/own-property.js';
import type { LayoutBudgets } from './budget.js';
import { buildLayoutInput } from './input.js';
import type { TableSizeProvider } from './input.js';
import type { TextMeasure } from '../render/table-metrics.js';
import { headlessTextMeasure } from './text-advance.js';
import { layoutPending, layoutTables } from './layout.js';

export interface LayoutDocumentOptions {
  /** 'pending' = 자리 없는 테이블·소속만, 'all' = 모두 */
  readonly scope: 'pending' | 'all';
  readonly budgets?: Partial<LayoutBudgets> | undefined;
  /** 테이블 크기. 없으면 추정 크기(estimateTableSize) */
  readonly sizeOf?: TableSizeProvider | undefined;
  /**
   * 추정 크기의 글자 폭(SPEC-LAYOUT-001 REQ-LAY-025·026, L24). 없으면 Pretendard 폭 표(headlessTextMeasure):
   * 측정 함수 없이 부른 결과가 erd layout --all과 같고 erd check 겹침 사각형과 같은 크기다
   */
  readonly measure?: TextMeasure | undefined;
}

export interface LayoutDocumentResult {
  readonly schema: Schema;
  /** 새 바탕 자리를 얻은 테이블 수 */
  readonly placedTables: number;
  /** 새 탭 자리를 얻은 영역 소속 수(영역마다 셈) */
  readonly placedAreaPositions: number;
}

/**
 * 스키마의 테이블을 배치한다. `current(table)`이 그 테이블의 지금 자리(없으면 undefined)이고,
 * 돌려주는 배열은 새 자리를 얻은 테이블 번호와 그 자리다. 'all'이면 모두, 'pending'이면 자리 없는 테이블만.
 */
function place(
  schema: Schema,
  current: (table: Table) => Position | undefined,
  options: LayoutDocumentOptions,
): [number, Position][] {
  const all = options.scope === 'all';
  const positions = new Float64Array(2 * schema.tables.length);
  const targets: number[] = [];
  schema.tables.forEach((table, i) => {
    const at = current(table);
    positions[2 * i] = at?.x ?? NaN;
    positions[2 * i + 1] = at?.y ?? NaN;
    if (all || at === undefined) targets.push(i);
  });
  if (targets.length === 0) return [];
  const input = buildLayoutInput(schema, {
    sizeOf: options.sizeOf,
    measure: options.measure ?? headlessTextMeasure,
  });
  const layoutOptions = { budgets: options.budgets };
  const out = (
    all
      ? layoutTables(input, layoutOptions)
      : layoutPending(input, targets, positions, layoutOptions)
  ).positions;
  return targets.map((i) => [i, { x: out[2 * i] as number, y: out[2 * i + 1] as number }]);
}

// @MX:ANCHOR: [AUTO] headless 배치 진입점 — erd layout(CLI, SPEC-LAYOUT-001 M5)과 이후 호스트가 부른다.
// @MX:REASON: 바탕 탭 먼저, 영역은 모델 차례로 소속 사이 관계만 넣어 배치하는 규칙(design.md §5.1)과 "자리 밖 필드는 그대로" 계약을 여기서 지킨다.
// 탭 자리는 자기 속성(getOwn·setOwn)으로만 읽고 쓴다(__proto__ 같은 테이블 ID, SPEC-AREA-001 감사 F1).
// @MX:SPEC: SPEC-LAYOUT-001
/** 스키마의 바탕 자리와 영역 탭 자리를 배치한 새 스키마를 돌려준다. 입력 스키마는 바꾸지 않는다. */
export function layoutDocument(
  schema: Schema,
  options: LayoutDocumentOptions,
): LayoutDocumentResult {
  // 1. 바탕 탭
  const base = place(schema, (t) => t.position, options);
  const tables = schema.tables.slice();
  for (const [i, position] of base) tables[i] = { ...(tables[i] as Table), position };

  // 2. 영역마다(모델 차례): 소속만 남긴 부분 스키마로 배치하고 결과를 탭 자리로 쓴다
  let placedAreaPositions = 0;
  const subjectAreas = schema.subjectAreas.map((area): SubjectArea => {
    const members = new Set(area.tableIds);
    const scoped: Schema = {
      ...schema,
      tables: schema.tables.filter((t) => members.has(t.id)).map((t) => foldedAs('table', t, area)),
    };
    const placed = place(scoped, (t) => getOwn(area.positions, t.id), options);
    if (placed.length === 0) return area;
    const positions: Record<string, Position> = { ...area.positions };
    for (const [i, at] of placed) setOwn(positions, (scoped.tables[i] as Table).id, at);
    placedAreaPositions += placed.length;
    return { ...area, positions };
  });

  return {
    schema: { ...schema, tables, subjectAreas },
    placedTables: base.length,
    placedAreaPositions,
  };
}
