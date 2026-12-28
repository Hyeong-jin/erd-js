// 배치 입력 준비: 테이블 크기 추정과 관계 끝점 배열 (design.md §9.1).
// 입력은 문자열 배열과 형식 배열만 담으므로 Web Worker로 그대로 넘길 수 있다.
import type { Column, Schema, Table } from '../model/types.js';
import {
  DEFAULT_SIZE_VIEW,
  estimateTextWidth,
  measureTable,
  sizeViewOf,
  type SizeView,
  type TextMeasure,
} from '../render/table-metrics.js';

export interface TableSize {
  readonly width: number;
  readonly height: number;
}

/** 배치 입력. 테이블 번호 = 스키마 `tables` 배열 순서 */
export interface LayoutInput {
  readonly ids: readonly string[];
  readonly width: Float64Array;
  readonly height: Float64Array;
  /** 관계마다 부모 테이블 번호 (자기 참조 포함, 두 끝이 모두 있는 관계만) */
  readonly edgeParent: Int32Array;
  /** 관계마다 자식 테이블 번호 */
  readonly edgeChild: Int32Array;
  /**
   * 테이블마다 그룹 덩어리 번호(스키마 `groups` 순서), -1 = 그룹 없음(SPEC-LAYOUT-001 design.md §4).
   * 없으면 모든 테이블이 그룹 없음이다.
   */
  readonly cluster?: Int32Array | undefined;
}

/**
 * 테이블 크기 공급자. SPEC-ENGINE-001이 측정한 크기를 넘기는 자리다.
 * undefined를 돌려주면 그 테이블은 추정값을 쓴다.
 */
export type TableSizeProvider = (table: Table, index: number) => TableSize | undefined;

export interface LayoutInputOptions {
  readonly sizeOf?: TableSizeProvider | undefined;
  /**
   * 추정 크기의 글자 폭(SPEC-LAYOUT-001 design.md §10.3). 없으면 렌더러와 같은 글꼴 없는 글자 폭(estimateTextWidth).
   * CLI·headless 배치는 Pretendard 폭 표(headlessTextMeasure)를 넘긴다
   */
  readonly measure?: TextMeasure | undefined;
}

/** estimateTableSize의 둘째 인자(design.md §10.3) */
export interface TableSizeOptions {
  /** 글자 폭. 없으면 작은 기본 글자 폭 */
  readonly measure?: TextMeasure | undefined;
  /** 크기를 정하는 보기 설정(sizeViewOf(schema)). 없으면 보기 설정이 없는 스키마의 값(논리명, 모든 항목) */
  readonly view?: SizeView | undefined;
  /** 타입 칸 글자. 없으면 저장된 dataType */
  readonly typeText?: ((column: Column) => string) | undefined;
}

// @MX:NOTE: [AUTO] 크기 규칙과 수는 공유 표 크기 모듈(render/table-metrics.ts measureTable, 수는 NOTATION) 하나에 있다(REQ-LAY-025).
// 렌더러와 같은 규칙이라 같은 글자 폭이면 그림 크기와 정확히 같다. 이 파일은 폭 표(text-advance.ts)를 가져오지 않는다(루트 번들, R11)
/** 테이블 크기(design.md §10.3): 렌더러 표 크기 규칙(머리·행 높이, 칸, 최소 폭, 상한 없음), 보기 설정·접힌 표를 따른다 */
export function estimateTableSize(table: Table, options: TableSizeOptions = {}): TableSize {
  const { width, height } = measureTable(
    table,
    options.view ?? DEFAULT_SIZE_VIEW,
    options.measure ?? estimateTextWidth,
    options.typeText,
  );
  return { width, height };
}

function checkedSize(size: TableSize, id: string): TableSize {
  const ok = (v: number): boolean => typeof v === 'number' && Number.isFinite(v) && v > 0;
  if (!ok(size.width) || !ok(size.height)) {
    throw new RangeError(`table ${id}: size must be finite and positive`);
  }
  return size;
}

/** 스키마를 배치 입력으로 바꾼다. 두 끝 테이블이 모두 스키마에 있는 관계만 끝점 배열에 넣는다. */
export function buildLayoutInput(schema: Schema, options: LayoutInputOptions = {}): LayoutInput {
  const { tables, relationships } = schema;
  const n = tables.length;
  const width = new Float64Array(n);
  const height = new Float64Array(n);
  const ids: string[] = [];
  const index = new Map<string, number>();
  // 모델에 있는 그룹 ID만 덩어리 번호가 된다. 없는 그룹을 가리키는 테이블은 그룹 없음(-1)
  const groupOf = new Map(schema.groups.map((group, g) => [group.id, g]));
  const cluster = new Int32Array(n);
  // 추정 크기는 스키마 보기 설정(@view 이름 표시·항목)과 넘긴 글자 폭으로 잰다(REQ-LAY-025)
  const sizeOptions: TableSizeOptions = { measure: options.measure, view: sizeViewOf(schema) };
  for (let i = 0; i < n; i++) {
    const table = tables[i] as Table;
    cluster[i] = groupOf.get(table.groupId as string) ?? -1;
    ids.push(table.id);
    if (!index.has(table.id)) index.set(table.id, i);
    const measured = options.sizeOf?.(table, i);
    const size =
      measured === undefined
        ? estimateTableSize(table, sizeOptions)
        : checkedSize(measured, table.id);
    width[i] = size.width;
    height[i] = size.height;
  }
  const parents: number[] = [];
  const children: number[] = [];
  for (const relationship of relationships) {
    const parent = index.get(relationship.parentTableId);
    const child = index.get(relationship.childTableId);
    if (parent === undefined || child === undefined) continue;
    parents.push(parent);
    children.push(child);
  }
  return {
    ids,
    width,
    height,
    edgeParent: Int32Array.from(parents),
    edgeChild: Int32Array.from(children),
    cluster,
  };
}
