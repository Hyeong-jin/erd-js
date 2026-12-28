// 공개 API 검색과 이동 (SPEC-ENGINE-001 T-055, design.md §8.1 "검색과 이동", REQ-ENG-021).
// search(query): 테이블·컬럼을 논리명과 물리명 모두로 찾는다(대소문자 무시, 부분 일치). 모델 순서로, 테이블 다음에 그 테이블의 컬럼.
// focusElement(id)의 대상 해석: 테이블·컬럼·관계 ID → 단독 선택할 요소와 중심을 맞출 테이블(관계는 자식 테이블, §6.3 setFocus와 같은 규칙).
// 주제 영역 필터로 숨긴 테이블과 그 컬럼은 찾지도 옮기지도 않는다(전체 선택 "보이는 것만" 사용자 결정 2026-11-09과 같은 기준).
// 순수 계산만 둔다(REQ-ENG-024).
import { resolveFocus, selectedOfFocus } from '../interaction/focus.js';
import type { SelectedElement } from '../interaction/selection.js';
import type { CanvasObject, Schema, Table } from '../model/types.js';
import { visibleInTab } from '../render/render-data/canvas-objects.js';
import { resolveView } from '../render/view-settings.js';

/** 검색 결과 하나. logicalName은 있을 때만. 캔버스 물건(note·shape·text)은 physicalName이 글의 첫 줄이다(SPEC-CANVAS-001 REQ-CAN-021) */
export interface SearchResult {
  readonly kind: 'table' | 'column' | 'group' | 'note' | 'shape' | 'text';
  readonly id: string;
  /** 테이블·그룹·물건이면 자기 ID, 컬럼이면 소속 테이블 ID(SPEC-EDIT-001 DE13) */
  readonly tableId: string;
  readonly physicalName: string;
  readonly logicalName?: string;
}

/** 주제 영역 필터로 보이는 테이블인가 */
function visibleTableFilter(schema: Schema): (table: Table) => boolean {
  const area = resolveView(schema).areaTables;
  return area === null ? () => true : (t) => area.has(t.id);
}

const matches = (
  item: { readonly logicalName?: string | undefined; readonly physicalName: string },
  q: string,
): boolean =>
  item.physicalName.toLocaleLowerCase().includes(q) ||
  (item.logicalName?.toLocaleLowerCase().includes(q) ?? false);

const resultOf = (
  kind: SearchResult['kind'],
  tableId: string,
  item: {
    readonly id: string;
    readonly logicalName?: string | undefined;
    readonly physicalName: string;
  },
): SearchResult => ({
  kind,
  id: item.id,
  tableId,
  physicalName: item.physicalName,
  ...(item.logicalName === undefined ? {} : { logicalName: item.logicalName }),
});

/**
 * 테이블·컬럼 검색, 그 뒤에 그려진 그룹(필터를 지난 소속이 있는 그룹)을 이름으로 모델 순서대로(SPEC-EDIT-001 REQ-EDIT-012).
 * 앞뒤 공백을 뺀 질의가 비면 결과 없음
 */
export function searchSchema(schema: Schema, query: string): SearchResult[] {
  const q = (typeof query === 'string' ? query : '').trim().toLocaleLowerCase();
  if (q === '') return [];
  const visible = visibleTableFilter(schema);
  const out: SearchResult[] = [];
  const drawn = new Set<string | undefined>();
  for (const table of schema.tables) {
    if (!visible(table)) continue;
    drawn.add(table.groupId);
    if (matches(table, q)) out.push(resultOf('table', table.id, table));
    for (const column of table.columns) {
      if (matches(column, q)) out.push(resultOf('column', table.id, column));
    }
  }
  for (const group of schema.groups) {
    if (drawn.has(group.id) && matches({ physicalName: group.name }, q))
      out.push(resultOf('group', group.id, { id: group.id, physicalName: group.name }));
  }
  // 캔버스 물건: 지금 탭에 보이는 메모·도형·글자의 글(배열 차례). 결과 이름은 글의 첫 줄
  if (schema.canvasObjects && schema.canvasObjects.length > 0) {
    const areaId = resolveView(schema).subjectAreaId;
    for (const o of schema.canvasObjects) {
      // 선은 글이 없어 찾기 대상이 아니다(M6)
      if (o.kind === 'line' || o.text === undefined || !visibleInTab(o, areaId)) continue;
      if (!o.text.toLocaleLowerCase().includes(q)) continue;
      const first = o.text.split('\n').find((line) => line.trim() !== '') ?? o.text;
      out.push(resultOf(o.kind, o.id, { id: o.id, physicalName: first.trim() }));
    }
  }
  return out;
}

/** 지금 탭에 보이는 캔버스 물건(focusElement 대상). 없거나 숨었으면 null */
export function focusObject(schema: Schema, id: string): CanvasObject | null {
  if (typeof id !== 'string') return null;
  const o = schema.canvasObjects?.find((c) => c.id === id);
  return o && visibleInTab(o, resolveView(schema).subjectAreaId) ? o : null;
}

/** focusElement 대상: 단독 선택할 요소와 중심을 맞출 테이블 */
export interface FocusTarget {
  readonly element: SelectedElement;
  readonly tableId: string;
}

/** 요소 ID → focusElement 대상. 모르는 ID·그룹·숨긴 테이블의 요소면 null */
export function focusTarget(schema: Schema, id: string): FocusTarget | null {
  if (typeof id !== 'string') return null;
  const focus = resolveFocus(schema, id);
  if (!focus) return null;
  const tableId = focus.tableId ?? focus.id;
  const table = schema.tables.find((t) => t.id === tableId);
  if (!table || !visibleTableFilter(schema)(table)) return null;
  return { element: selectedOfFocus(focus), tableId };
}
