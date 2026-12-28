// 키보드 초점 (SPEC-ENGINE-001 T-044, design.md §6.3, REQ-ENG-015. 칸 수준은 SPEC-UI-003 design.md §2).
// 순수 계산이다: 초점 값과 모델·화면 순서 → 다음 초점. 키보드 초점은 엔진 상태이며 DOM 요소가 아니다.
// 테이블 수준: Tab·Shift+Tab으로 화면 순서의 다음·이전 테이블, 마지막·첫 테이블에서는 밖으로(키보드 함정 방지, WCAG 2.1.2).
// 테이블 안 수준: 들어간 테이블의 컬럼(표시 순서) → 그 테이블이 부모나 자식인 관계(모델 순서)를 끝에서 처음으로 돈다.
// 칸 수준: 컬럼 줄의 칸 하나(field). 추가 자리: 마지막 컬럼 다음의 키보드 위치(kind 'addRow').
// 선택은 호출하는 쪽(controller.ts)이 초점 요소로 바꾼다. setFocus(공개 API)는 선택을 바꾸지 않는다(resolveFocus만 쓴다).
import type { Schema } from '../model/types.js';
import { displayOrder } from '../render/display-order.js';
import { lodBand } from '../render/lod.js';
import { isHidden } from '../render/render-data/field.js';
import { HEADER_HEIGHT, ROW_HEIGHT, type RenderData } from '../render/render-data/index.js';
import type { Rect } from '../render/render-data/tables.js';
import { cellSpans, type CellField, type TableLayout } from '../render/table-size.js';
import type { SelectedElement } from './selection.js';

export type { CellField } from '../render/table-size.js';
export type FocusLevel = 'table' | 'inner' | 'cell';

/**
 * 초점 값 (design.md §6.3 getFocus): 요소 종류, ID, 수준, 들어간 테이블 ID(테이블 수준이면 null).
 * 칸 수준이면 field가 있다. 추가 자리는 kind 'addRow'이고 id가 테이블 ID다(SPEC-UI-003 design.md §3.1)
 */
export interface FocusValue {
  /** 'group'은 접힌 그룹 초점(SPEC-EDIT-001 design.md §2.3, 모양은 { kind: 'group', id, level: 'table', tableId: null }뿐) */
  readonly kind: 'table' | 'column' | 'relationship' | 'addRow' | 'group' | 'canvasObject';
  readonly id: string;
  readonly level: FocusLevel;
  readonly tableId: string | null;
  /** 칸 수준일 때만 있다 */
  readonly field?: CellField;
}

export type FocusMove =
  | { readonly type: 'move'; readonly focus: FocusValue }
  /** 초점을 컨테이너 밖으로 내보낸다(기본 동작을 막지 않는다) */
  | { readonly type: 'exit' }
  | { readonly type: 'none' };

export interface CycleItem {
  readonly kind: 'column' | 'relationship';
  readonly id: string;
}

/** 방향키 방향 */
export type ArrowDirection = 'up' | 'down' | 'left' | 'right';

/** 칸 수준 계산이 렌더링 데이터에서 읽는 값 */
export interface CellScope {
  /** 그 테이블의 보이는 행 컬럼 ID(표시 순서) */
  rowsOf(tableId: string): readonly string[];
  /** 그 컬럼의 이동 칸(진짜 칸 + 가상 칸). 칸을 그리지 않으면(가까운 단계 밖, 숨긴 테이블, 안 보이는 행) 빈 목록 */
  cellsOf(tableId: string, columnId: string): readonly CellField[];
  /** 그 테이블에 추가 자리가 있는가(읽기 전용·접힌 테이블에는 없다) */
  hasAddRow(tableId: string): boolean;
}

const NONE: FocusMove = { type: 'none' };
export const tableFocus = (id: string): FocusValue => ({
  kind: 'table',
  id,
  level: 'table',
  tableId: null,
});
const innerFocus = (item: CycleItem, tableId: string): FocusValue => ({
  kind: item.kind,
  id: item.id,
  level: 'inner',
  tableId,
});
export const cellFocus = (id: string, tableId: string, field: CellField): FocusValue => ({
  kind: 'column',
  id,
  level: 'cell',
  tableId,
  field,
});
const addRowFocus = (tableId: string): FocusValue => ({
  kind: 'addRow',
  id: tableId,
  level: 'inner',
  tableId,
});
const move = (focus: FocusValue): FocusMove => ({ type: 'move', focus });

/**
 * 이동 칸 목록(SPEC-UI-003 design.md §2.2): 그 테이블이 자리를 만든 칸(그림 순서), 그다음 읽기 전용이 아니면
 * 보기 설정으로 켜졌지만 자리가 없는 기본값·설명 칸(가상 칸, 기본값 → 설명 순서)
 */
export function navigableCells(
  layout: TableLayout,
  fields: { readonly default: boolean; readonly comment: boolean },
  readOnly: boolean,
): CellField[] {
  const out = cellSpans(layout).map((s) => s.field);
  if (!readOnly) {
    for (const f of ['default', 'comment'] as const) {
      if (fields[f] && !out.includes(f)) out.push(f);
    }
  }
  return out;
}

/** 렌더링 데이터를 읽는 칸 범위. near는 지금 가까운 단계인가(칸 수준은 그 단계에서만 있다) */
export function cellScope(data: RenderData, readOnly: boolean, near: () => boolean): CellScope {
  const layoutOf = (tableId: string): TableLayout | undefined => {
    const i = data.tables.indexOf(tableId);
    return i < 0 || isHidden(data.tables.flags.array[i] as number) ? undefined : data.layoutAt(i);
  };
  return {
    rowsOf: (tableId) => layoutOf(tableId)?.columns.map((c) => c.id) ?? [],
    cellsOf(tableId, columnId) {
      const layout = layoutOf(tableId);
      if (!layout || !near() || !layout.columns.some((c) => c.id === columnId)) return [];
      return navigableCells(layout, data.view.fields, readOnly);
    },
    hasAddRow(tableId) {
      const i = data.tables.indexOf(tableId);
      const table = i < 0 ? undefined : data.tableAt(i);
      return !readOnly && table !== undefined && table.collapsed !== true;
    },
  };
}

/** 가상 칸(SPEC-UI-003 DD17): 행 오른쪽 끝에서 띄우는 거리·폭·최소 높이(화면 CSS px, 배율과 무관) */
const VIRTUAL_CELL_GAP_PX = 16;
const VIRTUAL_CELL_WIDTH_PX = 120;
const VIRTUAL_CELL_MIN_HEIGHT_PX = 24;

// @MX:ANCHOR: [AUTO] 칸 사각형 — 공개 API getCellRect, 칸 테두리(controller 오버레이), 칸 초점을 화면 안으로 옮기기가 같은 값을 쓴다
// @MX:REASON: 그린 칸 테두리와 내장 UI 칸 편집기가 같은 자리에 놓여야 한다(SPEC-UI-003 design.md §3.1, §4.3)
/**
 * 칸의 월드 사각형. 진짜 칸은 행 띠를 빈틈없이 나눈 칸(table-size.ts cellSpans), 가상 칸은 행 오른쪽 끝 16px 밖 폭 120px, 높이 최소 24px
 * (화면 값, 세로 가운데 = 행 가운데). 그 칸을 그리지 않거나 이동 칸이 아니면 null
 */
export function cellRect(
  data: RenderData,
  zoom: number,
  tableId: string,
  columnId: string,
  field: CellField,
  readOnly: boolean,
): (Rect & { readonly virtual: boolean }) | null {
  if (lodBand(zoom) !== 'near') return null;
  const i = data.tables.indexOf(tableId);
  const layout = i < 0 || isHidden(data.tables.flags.array[i] as number) ? null : data.layoutAt(i);
  const row = layout ? layout.columns.findIndex((c) => c.id === columnId) : -1;
  if (!layout || row < 0) return null;
  const box = data.tables.rect(i);
  const y = box.y + HEADER_HEIGHT + row * ROW_HEIGHT;
  const span = cellSpans(layout).find((s) => s.field === field);
  if (span) {
    return { x: box.x + span.start, y, w: span.end - span.start, h: ROW_HEIGHT, virtual: false };
  }
  if (!navigableCells(layout, data.view.fields, readOnly).includes(field)) return null;
  const h = Math.max(ROW_HEIGHT, VIRTUAL_CELL_MIN_HEIGHT_PX / zoom);
  return {
    x: box.x + box.w + VIRTUAL_CELL_GAP_PX / zoom,
    y: y + (ROW_HEIGHT - h) / 2,
    w: VIRTUAL_CELL_WIDTH_PX / zoom,
    h,
    virtual: true,
  };
}

/** 사각형이 있는 것만 위쪽 좌표 오름차순, 같으면 왼쪽 좌표 오름차순으로 */
const byPosition = <T>(items: readonly T[], rectOf: (item: T) => Rect | null): T[] =>
  items
    .map((item) => ({ item, r: rectOf(item) }))
    .filter((p): p is { item: T; r: Rect } => p.r !== null)
    .sort((a, b) => a.r.y - b.r.y || a.r.x - b.r.x)
    .map((p) => p.item);

/** 화면 순서: 테이블 위치의 위쪽 좌표 오름차순, 같으면 왼쪽 좌표 오름차순. 사각형이 없는 테이블은 뺀다 */
export function screenOrder(schema: Schema, rectOf: (tableId: string) => Rect | null): string[] {
  return byPosition(
    schema.tables.map((t) => t.id),
    rectOf,
  );
}

// @MX:ANCHOR: [AUTO] 테이블 수준 Tab 정지점 — 키보드 Tab(controller), Tab 시험이 이 순서를 거친다. 숨은 소속은 사각형이 없어 빠진다
// @MX:REASON: 그리기(그룹 상자·숨김 비트)와 같은 사각형으로 정해야 Tab이 보이지 않는 요소로 가지 않는다(SPEC-EDIT-001 REQ-EDIT-009, U6)
/**
 * Tab 정지점(SPEC-EDIT-001 REQ-EDIT-009): 그려진 그룹에 들지 않은 그려진 테이블과 그려진 그룹 상자를 왼쪽 위 (y, x) 순으로,
 * 그룹 바로 뒤에 그 그룹의 그려진 소속 테이블을 같은 순으로. rectOf·groupRectOf는 그리지 않으면 null(접힌 그룹 소속은 null)
 */
export function tabStops(
  schema: Schema,
  rectOf: (tableId: string) => Rect | null,
  groupRectOf: (groupId: string) => Rect | null,
): FocusValue[] {
  const tables = screenOrder(schema, rectOf);
  const groupOf = new Map(schema.tables.map((t) => [t.id, t.groupId ?? '']));
  const drawn = (id: string): boolean =>
    schema.groups.some((g) => g.id === id) && !!groupRectOf(id);
  const top = byPosition<FocusValue>(
    [
      ...tables.filter((id) => !drawn(groupOf.get(id) as string)).map(tableFocus),
      ...schema.groups.map((g) => groupFocus(g.id)),
    ],
    (f) => (f.kind === 'group' ? groupRectOf(f.id) : rectOf(f.id)),
  );
  return top.flatMap((f) =>
    f.kind === 'group'
      ? [f, ...tables.filter((id) => groupOf.get(id) === f.id).map(tableFocus)]
      : [f],
  );
}

/**
 * 테이블 안 순환 목록: 컬럼(표시 순서, PK 영역 먼저 — display-order.ts) → 그 테이블이 부모나 자식인 관계(모델 순서, 자기 참조는 한 번).
 * drawn이 있으면 다른 끝 테이블이 그려지지 않은 관계(접힌 그룹에 숨은 끝, 따로 선을 그리지 않음)는 뺀다(SPEC-EDIT-001 REQ-EDIT-009)
 */
export function innerCycle(
  schema: Schema,
  tableId: string,
  drawn: (tableId: string) => boolean = () => true,
): CycleItem[] {
  const table = schema.tables.find((t) => t.id === tableId);
  if (!table) return [];
  const items: CycleItem[] = displayOrder(table).map((c) => ({ kind: 'column', id: c.id }));
  for (const r of schema.relationships) {
    if (
      (r.parentTableId === tableId || r.childTableId === tableId) &&
      drawn(r.parentTableId) &&
      drawn(r.childTableId)
    ) {
      items.push({ kind: 'relationship', id: r.id });
    }
  }
  return items;
}

const hasTable = (schema: Schema, id: string | null): boolean =>
  id !== null && schema.tables.some((t) => t.id === id);
const hasGroup = (schema: Schema, id: string): boolean => schema.groups.some((g) => g.id === id);
const hasObject = (schema: Schema, id: string): boolean =>
  schema.canvasObjects?.some((o) => o.id === id) ?? false;

/** 캔버스 물건 초점(SPEC-CANVAS-001 §4.6, 모양은 { kind: 'canvasObject', id, level: 'table', tableId: null }뿐) */
export const objectFocus = (id: string): FocusValue => ({
  kind: 'canvasObject',
  id,
  level: 'table',
  tableId: null,
});

/** 접힌 그룹 초점 F(g)(SPEC-EDIT-001 design.md §2.3) */
export const groupFocus = (id: string): FocusValue => ({
  kind: 'group',
  id,
  level: 'table',
  tableId: null,
});

/**
 * 초점이 접힌 그룹의 숨은 소속(테이블·그 컬럼·그 테이블에서 들어간 관계·추가 자리)이면 그 그룹 초점, 아니면 그대로.
 * hiddenIn: 테이블 ID → 숨긴 접힌 그룹 ID(렌더링 데이터 collapsedGroupOf)
 */
export function concealedFocus(
  focus: FocusValue | null,
  hiddenIn: (tableId: string) => string | null,
): FocusValue | null {
  if (focus === null || focus.kind === 'group' || focus.kind === 'canvasObject') return focus;
  const g = hiddenIn(focus.tableId ?? focus.id);
  return g === null ? focus : groupFocus(g);
}

// @MX:ANCHOR: [AUTO] Tab 이동 규칙 — 키보드 Tab·Shift+Tab(controller), AC-ENG-015 (3)·(6), 시험이 이 함수를 거친다
// @MX:REASON: 테이블 수준 경계에서 'exit'를 돌려줘야 기본 동작을 막지 않아 초점이 컨테이너 밖으로 나간다(키보드 함정 방지). 순서가 바뀌면 내장 UI의 F6 구역 이동 경로도 달라진다
/**
 * Tab(backwards = Shift+Tab). order는 정지점(tabStops) 또는 화면 순서의 테이블 ID. 칸 수준은 줄처럼 움직이고 결과는 줄 수준이다.
 * drawn은 테이블 안 순환에서 뺄 관계를 가린다(innerCycle)
 */
export function tabMove(
  schema: Schema,
  order: readonly (string | FocusValue)[],
  focus: FocusValue | null,
  backwards: boolean,
  drawn?: (tableId: string) => boolean,
): FocusMove {
  if (focus !== null && focus.level !== 'table' && hasTable(schema, focus.tableId)) {
    const tableId = focus.tableId as string;
    const items = innerCycle(schema, tableId, drawn);
    if (items.length === 0) return NONE;
    // 추가 자리는 마지막 컬럼 바로 다음이다: 다음 = 첫 관계(없으면 첫 컬럼), 이전 = 마지막 컬럼
    const row = focus.kind === 'addRow';
    const at = row
      ? items.filter((e) => e.kind === 'column').length - (backwards ? 0 : 1)
      : items.findIndex((e) => e.kind === focus.kind && e.id === focus.id);
    const next = !row && at < 0 ? 0 : (at + (backwards ? -1 : 1) + items.length) % items.length;
    return move(innerFocus(items[next] as CycleItem, tableId));
  }
  const stops = order.map((s) => (typeof s === 'string' ? tableFocus(s) : s));
  const at =
    focus !== null && focus.level === 'table'
      ? stops.findIndex((s) => s.kind === focus.kind && s.id === focus.id)
      : -1;
  if (stops.length === 0) return { type: 'exit' };
  const next = at < 0 ? (backwards ? stops.length - 1 : 0) : at + (backwards ? -1 : 1);
  const to = stops[next];
  return to ? move(to) : { type: 'exit' };
}

/**
 * Enter: 테이블 수준이면 첫 항목(보통 첫 컬럼, 컬럼이 없고 추가 자리가 있으면 추가 자리),
 * 줄 수준의 컬럼이면 그 컬럼의 이름 칸
 */
export function enterMove(schema: Schema, focus: FocusValue | null, scope?: CellScope): FocusMove {
  if (focus === null) return NONE;
  if (focus.level === 'table') {
    const table = schema.tables.find((t) => t.id === focus.id);
    if (table?.columns.length === 0 && scope?.hasAddRow(focus.id)) {
      return move(addRowFocus(focus.id));
    }
    const first = innerCycle(schema, focus.id)[0];
    return first ? move(innerFocus(first, focus.id)) : NONE;
  }
  if (focus.level === 'inner' && focus.kind === 'column' && focus.tableId !== null) {
    return scope?.cellsOf(focus.tableId, focus.id).includes('name')
      ? move(cellFocus(focus.id, focus.tableId, 'name'))
      : NONE;
  }
  return NONE;
}

/** Escape: 칸 수준이면 그 컬럼의 줄 수준, 줄 수준·추가 자리면 들어간 테이블(테이블 수준)로 돌아간다 */
export function escapeMove(schema: Schema, focus: FocusValue | null): FocusMove {
  if (focus === null || focus.level === 'table' || !hasTable(schema, focus.tableId)) return NONE;
  const tableId = focus.tableId as string;
  if (focus.level === 'cell') return move(innerFocus({ kind: 'column', id: focus.id }, tableId));
  return move(tableFocus(tableId));
}

/**
 * 테이블 안 방향키(SPEC-UI-003 design.md §2.3). from은 추가 자리에 들어오기 전의 칸(없으면 줄 수준으로 돌아간다).
 * 움직일 곳이 없으면(끝, 관계 초점) none이다. 처리 여부는 호출하는 쪽이 정한다
 */
export function arrowMove(
  focus: FocusValue,
  direction: ArrowDirection,
  scope: CellScope,
  from: CellField | null = null,
): FocusMove {
  const tableId = focus.tableId;
  if (tableId === null || focus.kind === 'relationship' || focus.kind === 'table') return NONE;
  const rows = scope.rowsOf(tableId);
  if (focus.kind === 'addRow') {
    const last = rows[rows.length - 1];
    if (direction !== 'up' || last === undefined) return NONE;
    return move(
      from !== null && scope.cellsOf(tableId, last).includes(from)
        ? cellFocus(last, tableId, from)
        : innerFocus({ kind: 'column', id: last }, tableId),
    );
  }
  const cells = scope.cellsOf(tableId, focus.id);
  if (direction === 'left' || direction === 'right') {
    if (focus.level !== 'cell') {
      return cells.includes('name') ? move(cellFocus(focus.id, tableId, 'name')) : NONE;
    }
    const next = cells[cells.indexOf(focus.field as CellField) + (direction === 'left' ? -1 : 1)];
    return next ? move(cellFocus(focus.id, tableId, next)) : NONE;
  }
  const at = rows.indexOf(focus.id);
  if (at < 0) return NONE;
  const to = at + (direction === 'up' ? -1 : 1);
  if (to < 0) return NONE;
  if (to >= rows.length) return scope.hasAddRow(tableId) ? move(addRowFocus(tableId)) : NONE;
  const id = rows[to] as string;
  if (focus.level !== 'cell') return move(innerFocus({ kind: 'column', id }, tableId));
  const field = focus.field as CellField;
  return move(cellFocus(id, tableId, scope.cellsOf(tableId, id).includes(field) ? field : 'name'));
}

/**
 * setFocus 대상 해석(design.md §6.3). 요소 ID면 테이블은 테이블 수준, 컬럼은 그 테이블 안, 관계는 자식 테이블 안, 그룹은 F(g).
 * 초점 값이면 수준과 들어간 테이블을 되살린다. 칸 값의 field가 이동 칸이 아니면 줄 수준, 추가 자리가 없는 테이블이면 테이블 수준이다.
 * 모델에 맞지 않으면 null.
 */
export function resolveFocus(
  schema: Schema,
  target: string | FocusValue,
  scope?: CellScope,
): FocusValue | null {
  if (typeof target === 'string') {
    if (schema.tables.some((t) => t.id === target)) return tableFocus(target);
    const rel = schema.relationships.find((r) => r.id === target);
    if (rel) return innerFocus({ kind: 'relationship', id: rel.id }, rel.childTableId);
    const owner = schema.tables.find((t) => t.columns.some((c) => c.id === target));
    if (owner) return innerFocus({ kind: 'column', id: target }, owner.id);
    if (hasGroup(schema, target)) return groupFocus(target);
    return hasObject(schema, target) ? objectFocus(target) : null;
  }
  const { kind, id, level, tableId, field } = target;
  if (kind === 'canvasObject') {
    return level === 'table' && tableId === null && field === undefined && hasObject(schema, id)
      ? objectFocus(id)
      : null;
  }
  if (kind === 'table') {
    return level === 'table' && hasTable(schema, id) ? tableFocus(id) : null;
  }
  if (kind === 'group') {
    // 그룹 초점 모양은 하나뿐(SPEC-EDIT-001 design.md E3): 테이블 수준, 들어간 테이블 없음, 칸 없음
    return level === 'table' && tableId === null && field === undefined && hasGroup(schema, id)
      ? groupFocus(id)
      : null;
  }
  if (kind === 'addRow') {
    if (level !== 'inner' || tableId !== id || !hasTable(schema, id)) return null;
    return scope?.hasAddRow(id) ? addRowFocus(id) : tableFocus(id);
  }
  if ((level !== 'inner' && level !== 'cell') || tableId === null) return null;
  if (kind === 'column') {
    const table = schema.tables.find((t) => t.id === tableId);
    if (!table?.columns.some((c) => c.id === id)) return null;
    return level === 'cell' && field !== undefined && scope?.cellsOf(tableId, id).includes(field)
      ? cellFocus(id, tableId, field)
      : innerFocus({ kind, id }, tableId);
  }
  if (kind === 'relationship' && level === 'inner') {
    const rel = schema.relationships.find((r) => r.id === id);
    return rel && (rel.parentTableId === tableId || rel.childTableId === tableId)
      ? innerFocus({ kind, id }, tableId)
      : null;
  }
  return null;
}

/** 초점 요소를 선택 요소로. 추가 자리는 그 테이블이다 */
export function selectedOfFocus(focus: FocusValue): SelectedElement {
  if (focus.kind === 'column') {
    return { kind: 'column', id: focus.id, tableId: focus.tableId as string };
  }
  if (focus.kind === 'addRow') return { kind: 'table', id: focus.id };
  return { kind: focus.kind, id: focus.id };
}
