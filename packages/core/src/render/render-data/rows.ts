// 행 배경 렌더링 데이터 (SPEC-ENGINE-001 T-010, design.md §2).
// 테이블당 컬럼 수만큼의 연속 구간. 길이가 줄면 같은 구간에 쓰고 남는 칸을 숨긴다.
// 길이가 늘어 구간 용량을 넘으면 끝으로 옮기고 옛 구간은 숨긴 빈 구간으로 남긴다. 빈 구간이 살아 있는 행보다 많아지면 압축한다.
import { NOTATION } from '../notation.config.js';
import { createF32Field, createU32Field, HIDDEN_BIT, type Field } from './field.js';
import type { Rect } from './tables.js';

/**
 * 테이블 헤더 높이·컬럼 행 높이(월드 px). 표기 토큰(notation.ts)에서 읽는다(헤더 30, 행 24 — 표기 개정 T-068).
 * SPEC-CORE-001 배치의 크기 추정(layout/input.ts, 28·22)은 PRESERVE라 그대로이며, 엔진은 배치 워커에 이 값으로 맞춘 내용 맞춤 크기를 넘긴다(design.md §7)
 */
export const HEADER_HEIGHT = NOTATION.headerHeight;
export const ROW_HEIGHT = NOTATION.rowHeight;

/** 행 종류 비트 */
export const ROW_KIND_PK = 1;
export const ROW_KIND_FK = 2;
/** 행 종류 비트: 계보 조명의 도킹 행(REQ-ENG-018) */
export const ROW_KIND_ACTIVE = 4;
/** 행 종류 비트: PK 영역의 마지막 행(그 아래에 PK 영역 구분선을 긋는다, design.md §3.3.1, T-069) */
export const ROW_KIND_PK_AREA_END = 8;
/**
 * 행 종류 비트: 테이블의 마지막 보이는 행(T-083, AC-ENG-017 (6)). 그 행의 아래쪽은 테이블 아래 테두리와 겹치므로
 * 행 파이프라인이 아래 2 CSS px(선택 테두리 굵기)를 칠하지 않는다 — 행 구분선·PK 영역 바탕이 테두리를 덮지 않게
 */
export const ROW_KIND_TABLE_END = 16;
/** 행 종류 비트: 연결 드래그에서 놓을 수 있는 행(왼쪽 막대, SPEC-REL-001 REQ-REL-013 design.md §9.4) */
export const ROW_KIND_DROP_OK = 32;
/** 행 종류 비트: 연결 드래그에서 놓을 수 없는 행(빗금 — 색만으로 가르지 않음, WCAG 1.4.1) */
export const ROW_KIND_DROP_NO = 64;
/** 행 종류 비트: 선택·호버한 관계의 부모 키 행과 자식 FK 행 강조(계보 도킹 행과 같은 모양, SPEC-REL-001 REQ-REL-014) */
export const ROW_KIND_HIGHLIGHT = 128;
// @MX:NOTE: [AUTO] 줄 강조 비트의 우선순위(SPEC-UI-003 DD7): 놓기 표시(DROP_OK·DROP_NO) > 칸 위치(CURSOR) > 고른 줄(SELECTED) > 계보·관계 강조
// (HIGHLIGHT·ACTIVE) > PK 영역 바탕. 계보 강조는 고르지 않은 줄에서만 보인다. 순서를 바꾸면 AC-TED-007 줄 색·글자색 판정이 깨진다
/** 행 종류 비트: 고른 컬럼의 줄(rowSelected, SPEC-UI-003 design.md §4.1) */
export const ROW_KIND_SELECTED = 256;
/** 행 종류 비트: 칸 위치 줄(rowCursor). 우선순위는 놓기 표시 > 칸 위치 > 고른 줄 > 계보·관계 강조 > PK 영역 바탕 */
export const ROW_KIND_CURSOR = 512;
// @MX:NOTE: [AUTO] 비트 10~13은 꾸밈 바탕의 팔레트 번호(0 없음, 1~8, render/palette.ts, SPEC-STYLE-001 design.md §6.3). 우선순위(DS8)는
// 놓기 > 칸 위치 > 고른 줄 > 계보·관계 강조 > 꾸밈 바탕 > PK 영역·몸통 — 놓기·계보·강조는 꾸밈 바탕 위에 섞이고 고른·칸 위치 줄은 덮는다
/** 행 종류 비트 10~13의 자리: 꾸밈 바탕 팔레트 번호(SPEC-STYLE-001 REQ-STY-008) */
export const ROW_KIND_FILL_SHIFT = 10;

export interface RowRange {
  readonly start: number;
  readonly length: number;
  readonly capacity: number;
}

export interface RowData {
  readonly x: Field<Float32Array>;
  readonly y: Field<Float32Array>;
  readonly w: Field<Float32Array>;
  /** 종류 비트(ROW_KIND_*, HIDDEN_BIT) */
  readonly kind: Field<Uint32Array>;
  /** 그 행이 속한 테이블 칸 번호(M9 design.md §2, 정점 셰이더가 순위 텍스처를 읽는다) */
  readonly slot: Field<Float32Array>;
  readonly fields: readonly Field[];
  /** 칸 수(빈 구간 포함). 그리기 인스턴스 수다 */
  readonly count: number;
  /** 살아 있는 행 수 */
  readonly live: number;
  /** 빈 구간 칸 수 */
  readonly wasted: number;
  rangeOf(tableIndex: number): RowRange | undefined;
  /** 테이블의 행 전체를 쓴다. 행 j의 y = 테이블 y + 헤더 + j × 행 높이 */
  setRows(tableIndex: number, rect: Rect, kinds: ArrayLike<number>): void;
  /** 테이블의 행 종류만 다시 쓴다(행 수가 같을 때, 종류 필드만 더러워짐). 바뀌었으면 true */
  setKinds(tableIndex: number, kinds: ArrayLike<number>): boolean;
  /** 테이블 구간을 옮긴다(x·y 필드만 더러워짐) */
  translate(tableIndex: number, dx: number, dy: number): void;
  remove(tableIndex: number): void;
  /** 빈 구간이 살아 있는 행보다 많으면 압축하고 true */
  compactIfSparse(): boolean;
  clear(): void;
}

interface MutableRange {
  start: number;
  length: number;
  capacity: number;
}

export function createRowData(capacity = 0): RowData {
  const x = createF32Field(1, capacity);
  const y = createF32Field(1, capacity);
  const w = createF32Field(1, capacity);
  const kind = createU32Field(1, capacity);
  const slot = createF32Field(1, capacity);
  const fields: Field[] = [x, y, w, kind, slot];
  let ranges = new Map<number, MutableRange>();
  let count = 0;
  let live = 0;
  let wasted = 0;

  const hide = (start: number, end: number): void => {
    for (let k = start; k < end; k++) kind.array[k] = HIDDEN_BIT;
    kind.markDirty(start, end);
  };

  return {
    x,
    y,
    w,
    kind,
    slot,
    fields,
    get count() {
      return count;
    },
    get live() {
      return live;
    },
    get wasted() {
      return wasted;
    },
    rangeOf(t) {
      const r = ranges.get(t);
      return r ? { start: r.start, length: r.length, capacity: r.capacity } : undefined;
    },
    setRows(t, rect, kinds) {
      const n = kinds.length;
      let r = ranges.get(t);
      if (r && n > r.capacity) {
        // 여유가 없으면 끝으로 옮긴다. 옛 구간은 빈 구간이 된다
        hide(r.start, r.start + r.capacity);
        wasted += r.capacity;
        live -= r.length;
        ranges.delete(t);
        r = undefined;
      }
      if (!r) {
        r = { start: count, length: 0, capacity: n };
        count += n;
        for (const f of fields) f.ensure(count);
        ranges.set(t, r);
      } else {
        wasted -= r.capacity - r.length;
      }
      live += n - r.length;
      r.length = n;
      wasted += r.capacity - n;
      for (let j = 0; j < n; j++) {
        const k = r.start + j;
        x.array[k] = rect.x;
        y.array[k] = rect.y + HEADER_HEIGHT + j * ROW_HEIGHT;
        w.array[k] = rect.w;
        kind.array[k] = kinds[j] as number;
        slot.array[k] = t;
      }
      for (const f of [x, y, w, slot]) f.markDirty(r.start, r.start + n);
      kind.markDirty(r.start, r.start + n);
      hide(r.start + n, r.start + r.capacity);
    },
    setKinds(t, kinds) {
      const r = ranges.get(t);
      if (!r) return false;
      let changed = false;
      const n = Math.min(r.length, kinds.length);
      for (let j = 0; j < n; j++) {
        const k = r.start + j;
        const v = (kinds[j] as number) >>> 0;
        if (kind.array[k] === v) continue;
        kind.array[k] = v;
        kind.markDirty(k, k + 1);
        changed = true;
      }
      return changed;
    },
    translate(t, dx, dy) {
      const r = ranges.get(t);
      if (!r || r.length === 0) return;
      for (let k = r.start; k < r.start + r.length; k++) {
        x.array[k] = (x.array[k] as number) + dx;
        y.array[k] = (y.array[k] as number) + dy;
      }
      x.markDirty(r.start, r.start + r.length);
      y.markDirty(r.start, r.start + r.length);
    },
    remove(t) {
      const r = ranges.get(t);
      if (!r) return;
      hide(r.start, r.start + r.capacity);
      wasted += r.length;
      live -= r.length;
      ranges.delete(t);
    },
    compactIfSparse() {
      if (wasted === 0 || wasted <= live) return false;
      // 살아 있는 구간을 시작 순서대로 앞으로 모은다. 압축 뒤에는 버퍼 전체를 다시 올린다
      const ordered = [...ranges.entries()].sort((a, b) => a[1].start - b[1].start);
      const next = new Map<number, MutableRange>();
      let at = 0;
      for (const [t, r] of ordered) {
        if (r.start !== at) {
          for (const f of fields) f.array.copyWithin(at, r.start, r.start + r.length);
        }
        next.set(t, { start: at, length: r.length, capacity: r.length });
        at += r.length;
      }
      ranges = next;
      count = at;
      wasted = 0;
      for (const f of fields) f.markReallocated();
      return true;
    },
    clear() {
      for (const f of fields) f.release();
      ranges = new Map();
      count = 0;
      live = 0;
      wasted = 0;
    },
  };
}
