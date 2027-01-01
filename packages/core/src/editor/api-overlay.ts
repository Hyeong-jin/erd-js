// 공개 API 오버레이 지원 (SPEC-ENGINE-001 T-056, design.md §8.1 "오버레이 지원", REQ-ENG-021).
// 내장 UI(SPEC-UI-001)의 인라인 편집기·툴팁·aria-live 알림이 쓰는 읽기 전용 계산이다. 순수 계산만 둔다(REQ-ENG-024).
//  - nameRectWorld: 편집할 수 있는 이름(테이블 헤더 이름, 컬럼 이름)을 그린 자리. 글리프 배치(glyph-atlas/instances.ts)와 같은
//    열 위치·글자 폭(TextMeasure — 브라우저는 아틀라스와 같은 Canvas2D 진행 폭)으로 계산한다. 세로는 글자 크기 높이(줄 가운데).
//  - hoverInfo: 컬럼(설명·타입·NULL 여부)과 관계(이름·카디널리티·식별 여부)의 마우스 올림 정보.
//  - describeSelectionText: 지금 선택을 한 문장으로(예: "회원(member) 테이블, 컬럼 12개, 관계 3개").
import { describeCanvasObject } from '../interaction/canvas-object.js';
import { elementRect } from '../interaction/element-rect.js';
import type { SelectedElement } from '../interaction/selection.js';
import type { ChildCardinality, Column, ParentCardinality, Schema, Table } from '../model/types.js';
import { relationshipLabel, type LabelSearch } from '../render/edges/label.js';
import { headerTextSize, lodBand } from '../render/lod.js';
import { isHidden } from '../render/render-data/field.js';
import { HEADER_HEIGHT, ROW_HEIGHT, type RenderData } from '../render/render-data/index.js';
import type { Rect } from '../render/render-data/tables.js';
import { ROW_LAYOUT, TEXT_SIZE, cellLimits, type TextMeasure } from '../render/table-size.js';
import { columnTypeText, displayNames, resolveView } from '../render/view-settings.js';

/** 화면 사각형(캔버스 왼쪽 위 기준 CSS px) */
export interface ScreenRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * 칸 사각형(getCellRect, SPEC-UI-003 design.md §3.1). virtual이면 그 테이블에 자리가 없는 기본값·설명 칸(가상 칸)이다:
 * 테이블 밖에 있고 엔진이 그리지 않는다
 */
export interface CellRect extends ScreenRect {
  readonly virtual: boolean;
}

/**
 * 월드 사각형. drawOverview가 돌려주는 값(SPEC-UI-001 결정 D1): 등록한 영역(캔버스로 자른 뒤) 전체에 대응하는 월드 범위.
 * 영역의 점 (px, py)(영역 왼쪽 위 기준 CSS px)는 월드 (x + px / 영역 너비 × width, y + py / 영역 높이 × height)다
 */
export interface WorldRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** 마우스 올림 정보 (design.md §8.1 getHoverInfo, SPEC-UI-001 §4.5 툴팁 문구의 재료). 값이 없는 선택 필드는 빠진다 */
export type HoverInfo =
  | {
      readonly kind: 'column';
      readonly id: string;
      readonly tableId: string;
      readonly physicalName: string;
      readonly logicalName?: string;
      /** 설명(주석) */
      readonly comment?: string;
      /** 저장 타입 그대로(ENGINE design.md:452 호환) */
      readonly dataType: string;
      /**
       * 지금 보기·대상에서 캔버스 타입 칸에 그린 글자(SPEC-DB-001 design.md §6.3). 대상 지정 안 함·논리 보기면 dataType과 같다.
       * 선택 필드로 더했다(공개 함수 이름·개수는 그대로)
       */
      readonly displayType?: string;
      readonly nullable: boolean;
      /** 플러그인 장식 글(플러그인 id 차례, SPEC-PLUGIN-002 design.md §6.3). 글이 있을 때만 있다 */
      readonly notes?: readonly string[];
    }
  | {
      readonly kind: 'relationship';
      readonly id: string;
      readonly name?: string;
      readonly parentTableId: string;
      readonly childTableId: string;
      /** 캔버스 헤더에 그린 부모·자식 테이블의 앞 이름(이름 표시를 따름). 선택 필드로 더했다 */
      readonly parentName?: string;
      readonly childName?: string;
      readonly parentCardinality: ParentCardinality;
      readonly childCardinality: ChildCardinality;
      readonly identifying: boolean;
    };

/**
 * 이름을 그린 자리(월드). 테이블 ID면 헤더의 앞 이름(논리명, 이름 표시가 물리명이면 물리명), 컬럼 ID면 그 행의 앞 이름,
 * 관계 ID면 그린 라벨(SPEC-REL-001 REQ-REL-021, 라벨을 그리지 않으면 null).
 * 그 이름을 그리지 않는 경우(멀리 단계, 중간 단계의 컬럼, 주제 영역 필터로 숨긴 테이블, 접혀 보이지 않는 컬럼)와 모르는 ID는 null
 */
export function nameRectWorld(
  data: RenderData,
  measure: TextMeasure,
  zoom: number,
  elementId: string,
  /** 관계 라벨 자리를 고를 때 쓴다. 없으면 관계는 null */
  index?: LabelSearch,
): Rect | null {
  if (typeof elementId !== 'string') return null;
  // 그룹: 제목 띠의 제목 글자 사각형(모든 단계, 글리프 배치 glyph-atlas/instances.ts와 같은 자리·크기)
  const g = data.groups.indexOf(elementId);
  const group = g >= 0 ? data.groupAt(g) : undefined;
  if (group) {
    const at = data.titleLayout(g, zoom);
    if (!at) return null;
    const box = data.groups.rect(g);
    // 접힌 그룹은 "이름 · N"(SPEC-EDIT-001 DE14)
    const w = Math.min(measure(data.groupTitle(g), at.size), at.room);
    return {
      x: box.x + at.left,
      y: box.y + at.centerY - at.size / 2,
      w: Math.max(0, w),
      h: at.size,
    };
  }
  const band = lodBand(zoom);
  if (band === 'far') return null;
  // 관계: 라벨을 그렸으면 그 라벨 사각형(가까이 단계만, SPEC-REL-001 REQ-REL-021, 개정 A9), 아니면 null
  const slot = data.edges.slotOf(elementId);
  if (slot >= 0) {
    const label = band === 'near' && index ? relationshipLabel(data, slot, measure, index) : null;
    return label && { x: label.x, y: label.y, w: label.w, h: label.h };
  }
  const schema = data.schema;
  const { names } = data.view;
  let i = data.tables.indexOf(elementId);
  let table: Table | undefined = i >= 0 ? data.tableAt(i) : undefined;
  let row = -1;
  if (!table) {
    if (band !== 'near') return null;
    const owner = schema.tables.find((t) => t.columns.some((c) => c.id === elementId));
    i = owner ? data.tables.indexOf(owner.id) : -1;
    table = i >= 0 ? data.tableAt(i) : undefined;
    row = table ? data.rowColumns(i).findIndex((c) => c.id === elementId) : -1;
    if (row < 0) return null;
  }
  if (!table || isHidden(data.tables.flags.array[i] as number)) return null;
  const layout = data.layoutAt(i);
  if (!layout) return null;
  const box = data.tables.rect(i);
  const right = box.x + box.w - ROW_LAYOUT.rightPadding / 2;
  if (row < 0) {
    const size = headerTextSize(zoom);
    const x = box.x + ROW_LAYOUT.headerLeft;
    const text = displayNames(table, names).primary;
    const w = Math.min(measure(text, size), right - x);
    return { x, y: box.y + HEADER_HEIGHT / 2 - size / 2, w: Math.max(0, w), h: size };
  }
  const column = data.rowColumns(i)[row];
  if (!column) return null;
  const size = TEXT_SIZE.column;
  const x = box.x + layout.nameX;
  // 오른쪽 한계: 글리프 배치와 같은 칸 경계(cellLimits — 둘 다 보기면 물리명 칸 앞, 아니면 다음 칸 경계)
  const limit = box.x + cellLimits(layout).primary;
  const w = Math.min(measure(displayNames(column, names).primary, size), limit - x);
  const cy = box.y + HEADER_HEIGHT + row * ROW_HEIGHT + ROW_HEIGHT / 2;
  return { x, y: cy - size / 2, w: Math.max(0, w), h: size };
}

/** 공개 getElementRect의 월드 사각형: 테이블(모든 단계)과 컬럼 행 띠(가까운 단계). 숨긴 테이블·그 밖의 ID는 null */
export function tableOrColumnRect(data: RenderData, zoom: number, id: string): Rect | null {
  const owner =
    data.tables.indexOf(id) < 0
      ? data.schema.tables.find((x) => x.columns.some((c) => c.id === id))
      : undefined;
  const i = data.tables.indexOf(owner?.id ?? id);
  if (i < 0 || isHidden(data.tables.flags.array[i] as number)) return null;
  if (!owner) return data.tables.rect(i);
  return lodBand(zoom) === 'near'
    ? elementRect(data, { kind: 'column', id, tableId: owner.id })
    : null;
}

/** 컬럼·관계의 마우스 올림 정보. 테이블·그룹·모르는 ID는 null */
export function hoverInfo(schema: Schema, elementId: string): HoverInfo | null {
  if (typeof elementId !== 'string') return null;
  const rel = schema.relationships.find((r) => r.id === elementId);
  if (rel) {
    const { names } = resolveView(schema);
    const nameOf = (id: string): string => {
      const table = schema.tables.find((t) => t.id === id);
      return table ? displayNames(table, names).primary : id;
    };
    return {
      kind: 'relationship',
      id: rel.id,
      ...(rel.name === undefined ? {} : { name: rel.name }),
      parentTableId: rel.parentTableId,
      childTableId: rel.childTableId,
      parentName: nameOf(rel.parentTableId),
      childName: nameOf(rel.childTableId),
      parentCardinality: rel.parentCardinality,
      childCardinality: rel.childCardinality,
      identifying: rel.identifying,
    };
  }
  if (schema.tables.some((t) => t.id === elementId)) return null;
  const typeText = typeTextFor(schema);
  for (const table of schema.tables) {
    const c = table.columns.find((x) => x.id === elementId);
    if (!c) continue;
    return {
      kind: 'column',
      id: c.id,
      tableId: table.id,
      physicalName: c.physicalName,
      ...(c.logicalName === undefined ? {} : { logicalName: c.logicalName }),
      ...(c.comment === undefined ? {} : { comment: c.comment }),
      dataType: c.dataType,
      displayType: typeText(c),
      nullable: c.nullable,
    };
  }
  return null;
}

/** 스키마의 보기(이름 표시)와 실효 대상으로 그린 타입 칸 글자(캔버스·칸 너비와 같은 함수, design.md §6.2) */
function typeTextFor(schema: Schema): (c: Column) => string {
  const { names, target } = resolveView(schema);
  return (c) => columnTypeText(c, names, target);
}

/** 이름 표기: 논리명이 있으면 "논리명(물리명)", 없으면 물리명 */
const label = (item: {
  readonly logicalName?: string | undefined;
  readonly physicalName: string;
}) =>
  item.logicalName === undefined || item.logicalName === ''
    ? item.physicalName
    : `${item.logicalName}(${item.physicalName})`;

const KIND_WORD: Readonly<Record<SelectedElement['kind'], string>> = {
  table: '테이블',
  column: '컬럼',
  relationship: '관계',
  group: '그룹',
  canvasObject: '물건',
};

/** 요소 하나의 문장. 모델에 없으면 null */
function describeOne(schema: Schema, e: SelectedElement): string | null {
  if (e.kind === 'table') {
    const t = schema.tables.find((x) => x.id === e.id);
    if (!t) return null;
    const rels = schema.relationships.filter(
      (r) => r.parentTableId === t.id || r.childTableId === t.id,
    ).length;
    return `${label(t)} 테이블, 컬럼 ${t.columns.length}개, 관계 ${rels}개`;
  }
  if (e.kind === 'column') {
    const t = schema.tables.find((x) => x.id === e.tableId);
    const c = t?.columns.find((x) => x.id === e.id);
    if (!t || !c) return null;
    // 타입은 캔버스에 그린 표시 글자(SPEC-DB-001 REQ-DB-015 다섯 곳 일관성)
    return `${label(t)} 테이블의 ${label(c)} 컬럼, ${typeTextFor(schema)(c)}, ${c.nullable ? 'NULL 허용' : 'NOT NULL'}`;
  }
  if (e.kind === 'relationship') {
    const r = schema.relationships.find((x) => x.id === e.id);
    const parent = schema.tables.find((x) => x.id === r?.parentTableId);
    const child = schema.tables.find((x) => x.id === r?.childTableId);
    if (!r || !parent || !child) return null;
    const name = r.name === undefined || r.name === '' ? '' : `${r.name}: `;
    return `${name}${label(parent)} → ${label(child)} 관계, ${r.identifying ? '식별' : '비식별'}`;
  }
  if (e.kind === 'canvasObject') {
    // 캔버스 물건 이름(SPEC-CANVAS-001 design.md §7.2)
    const o = schema.canvasObjects?.find((x) => x.id === e.id);
    // 선 끝 이름(M6): 테이블은 보이는 이름, 물건은 그 물건 이름
    const nameOf = (ref: string): string => {
      const t = schema.tables.find((x) => x.id === ref);
      if (t) return t.logicalName ?? t.physicalName;
      const target = schema.canvasObjects?.find((x) => x.id === ref);
      return target ? describeCanvasObject(target) : ref;
    };
    return o ? describeCanvasObject(o, nameOf) : null;
  }
  const g = schema.groups.find((x) => x.id === e.id);
  if (!g) return null;
  const members = schema.tables.filter((t) => t.groupId === g.id).length;
  return `${g.name} 그룹, 테이블 ${members}개`;
}

// @MX:NOTE: [AUTO] 선택 설명 문구 규칙(SPEC-UI-001 aria-live 알림 영역이 그대로 쓴다): 없음 "선택 없음", 하나는 종류별 문장
// (테이블 "논리명(물리명) 테이블, 컬럼 N개, 관계 M개" — AC-ENG-021 형식), 여럿은 "요소 N개 선택: 테이블 a개, …"(0개 종류는 뺌)
/** 지금 선택의 한 문장 설명 */
export function describeSelectionText(
  schema: Schema,
  items: readonly SelectedElement[],
  /** 요소의 플러그인 장식 글(SPEC-PLUGIN-002 design.md §6.3). 단독 선택에 글이 있으면 ". 장식: a; b"를 붙인다 */
  notes?: (id: string) => readonly string[],
): string {
  if (items.length === 0) return '선택 없음';
  if (items.length === 1) {
    const item = items[0] as SelectedElement;
    const one = describeOne(schema, item);
    const texts = notes?.(item.id) ?? [];
    if (one !== null) return texts.length > 0 ? `${one}. 장식: ${texts.join('; ')}` : one;
  }
  const counts = new Map<SelectedElement['kind'], number>();
  for (const e of items) counts.set(e.kind, (counts.get(e.kind) ?? 0) + 1);
  const parts = (['table', 'column', 'relationship', 'group', 'canvasObject'] as const)
    .filter((k) => (counts.get(k) ?? 0) > 0)
    .map((k) => `${KIND_WORD[k]} ${counts.get(k)}개`);
  return `요소 ${items.length}개 선택: ${parts.join(', ')}`;
}
