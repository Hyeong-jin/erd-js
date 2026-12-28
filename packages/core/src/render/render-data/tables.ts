// 상자 렌더링 데이터 — 테이블과 그룹 (SPEC-ENGINE-001 T-009, design.md §2).
// 칸 하나 = 고정 크기 레코드(위치, 크기, 헤더색, 상태 비트). 필드마다 타입 배열 하나, 테이블 인덱스로 바로 접근한다.
// 지운 칸은 숨김 비트를 켜 두고 다음 추가에 다시 쓴다(인덱스가 바뀌지 않아 다른 칸을 다시 올릴 일이 없다).
import type { Rgb } from '../colors.js';
import { createF32Field, createU32Field, HIDDEN_BIT, type Field } from './field.js';

/** 상태 비트: PK 컬럼이 있음(멀리 단계 금색 키 띠) */
export const TABLE_FLAG_HAS_PK = 1;
/** 상태 비트: 선택됨(테이블·그룹 상자 공통, 선택 테두리 — design-direction.md §3 selection) */
export const BOX_FLAG_SELECTED = 2;
// @MX:NOTE: [AUTO] 비트 4 = 키보드 포커스 표시(SPEC-VIEW-001 design.md §7.5). 이미 쓰는 비트는 1·2·16(미니맵 LOW, 셰이더 안)·최상위(숨김)뿐이다.
// 컨트롤러가 "키보드 방식 ∧ DOM 초점"일 때만 켠다. 미니맵(overview) 그리기는 이 비트를 무시한다 — 지도에는 선택만 보인다(§7.1)
/** 상태 비트: 키보드 포커스 표시(테이블 상자 바깥 고리) */
export const BOX_FLAG_FOCUSED = 4;
// @MX:NOTE: [AUTO] 그룹 상자 칸에서 비트 16은 놓기 대상 강조다(SPEC-EDIT-001 design.md §3). 16은 테이블 상자에서만 미니맵 LOW로 쓰므로 그룹 칸과 겹치지 않는다
/** 상태 비트(그룹 상자): 끄는 테이블을 놓으면 들어갈 그룹(놓기 강조, REQ-EDIT-007) */
export const GROUP_FLAG_DROP_TARGET = 16;
// @MX:NOTE: [AUTO] 그룹 상자 칸의 비트 8 = 접힌 그룹(제목 상자, SPEC-EDIT-001 design.md §2.1). 테이블 칸은 8을 쓰지 않는다.
// 셰이더(group-box.ts)가 이 비트로 둥근 모서리 상자·탭 선 없음을 고른다
/** 상태 비트(그룹 상자): 접혀서 제목 상자로 그린다(REQ-EDIT-001) */
export const GROUP_FLAG_COLLAPSED = 8;

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** 0~1 RGB → 0xRRGGBB */
export const packRgb = (rgb: Rgb): number =>
  ((Math.round(rgb[0] * 255) << 16) |
    (Math.round(rgb[1] * 255) << 8) |
    Math.round(rgb[2] * 255)) >>>
  0;

export interface BoxData {
  readonly x: Field<Float32Array>;
  readonly y: Field<Float32Array>;
  readonly w: Field<Float32Array>;
  readonly h: Field<Float32Array>;
  /** 0xRRGGBB */
  readonly color: Field<Uint32Array>;
  /** 상태 비트(TABLE_FLAG_*, HIDDEN_BIT) */
  readonly flags: Field<Uint32Array>;
  /**
   * 테이블 칸 번호(M9 design.md §2 "표 층 인스턴스의 테이블 칸 번호"). 테이블 상자만 가진다(그룹 상자는 선 층이라 없음).
   * 값은 그 칸 번호 그대로라 칸을 잡을 때 한 번 쓰고 바뀌지 않는다. 정점 셰이더가 이 번호로 순위 텍스처를 읽는다
   */
  readonly slot: Field<Float32Array> | undefined;
  /** 바탕색 0xRRGGBB. 그룹 상자만 가진다(테이블 상자는 없음) */
  readonly fill: Field<Uint32Array> | undefined;
  /** 제목을 월드 GROUP_TITLE_TEXT px로 잰 글자 너비(제목 탭 선). 그룹 상자만 가진다 */
  readonly label: Field<Float32Array> | undefined;
  readonly fields: readonly Field[];
  /** 칸 수(지운 칸 포함). 그리기 인스턴스 수다 */
  readonly count: number;
  /** 살아 있는 칸 수 */
  readonly live: number;
  /** 없으면 -1 */
  indexOf(id: string): number;
  idAt(index: number): string | undefined;
  /** 칸을 하나 잡는다(빈 칸 우선). 이미 있으면 그 칸 */
  add(id: string): number;
  /** 칸을 숨기고 비운다. 비운 인덱스, 없으면 -1 */
  remove(id: string): number;
  /** fill: 바탕색, label: 제목 글자 너비(그룹 상자만 쓴다) */
  write(
    index: number,
    rect: Rect,
    color: number,
    flags: number,
    fill?: number,
    label?: number,
  ): void;
  /** 위치만 바꾼다(x·y 필드만 더러워짐) */
  setPosition(index: number, x: number, y: number): void;
  /** 상태 비트 하나를 켜거나 끈다(상태 비트 필드의 그 칸만 더러워짐). 바뀌었으면 true */
  setFlag(index: number, bit: number, on: boolean): boolean;
  rect(index: number): Rect;
  /**
   * 마지막 호출 뒤 경계가 바뀐(더함·지움·씀·이동) 칸 번호를 visit에 넘기고 비운다. 공간 인덱스(spatial-index)가 쓴다.
   * clear() 뒤 첫 호출은 true를 돌려준다(모두 바뀜).
   */
  drainChanged(visit: (index: number) => void): boolean;
  clear(): void;
}

/** withSlot: 테이블 상자면 true(칸 번호 필드를 둔다), 그룹 상자면 false(바탕색·제목 너비 필드를 둔다) */
export function createBoxData(capacity = 0, withSlot = false): BoxData {
  const x = createF32Field(1, capacity);
  const y = createF32Field(1, capacity);
  const w = createF32Field(1, capacity);
  const h = createF32Field(1, capacity);
  const color = createU32Field(1, capacity);
  const flags = createU32Field(1, capacity);
  const slot = withSlot ? createF32Field(1, capacity) : undefined;
  const fill = withSlot ? undefined : createU32Field(1, capacity);
  const label = withSlot ? undefined : createF32Field(1, capacity);
  const fields: Field[] = slot
    ? [x, y, w, h, color, flags, slot]
    : [x, y, w, h, color, flags, fill as Field, label as Field];
  const index = new Map<string, number>();
  let ids: (string | undefined)[] = [];
  let free: number[] = [];
  let count = 0;
  const changed = new Set<number>();
  let reset = false;

  const mark = (i: number): void => {
    for (const f of fields) f.markDirty(i, i + 1);
    changed.add(i);
  };

  return {
    x,
    y,
    w,
    h,
    color,
    flags,
    slot,
    fill,
    label,
    fields,
    get count() {
      return count;
    },
    get live() {
      return index.size;
    },
    indexOf: (id) => index.get(id) ?? -1,
    idAt: (i) => ids[i],
    add(id) {
      const found = index.get(id);
      if (found !== undefined) return found;
      const i = free.pop() ?? count++;
      for (const f of fields) f.ensure(count);
      index.set(id, i);
      ids[i] = id;
      flags.array[i] = 0;
      if (slot) slot.array[i] = i;
      mark(i);
      return i;
    },
    remove(id) {
      const i = index.get(id);
      if (i === undefined) return -1;
      index.delete(id);
      ids[i] = undefined;
      flags.array[i] = HIDDEN_BIT;
      flags.markDirty(i, i + 1);
      changed.add(i);
      free.push(i);
      return i;
    },
    write(i, rect, rgb, bits, bg = 0, labelWidth = 0) {
      x.array[i] = rect.x;
      y.array[i] = rect.y;
      w.array[i] = rect.w;
      h.array[i] = rect.h;
      color.array[i] = rgb;
      flags.array[i] = bits;
      if (fill) fill.array[i] = bg;
      if (label) label.array[i] = labelWidth;
      mark(i);
    },
    setPosition(i, px, py) {
      x.array[i] = px;
      y.array[i] = py;
      x.markDirty(i, i + 1);
      y.markDirty(i, i + 1);
      changed.add(i);
    },
    setFlag(i, bit, on) {
      const before = flags.array[i] as number;
      const after = (on ? before | bit : before & ~bit) >>> 0;
      if (after === before) return false;
      flags.array[i] = after;
      flags.markDirty(i, i + 1);
      return true;
    },
    rect: (i) => ({
      x: x.array[i] as number,
      y: y.array[i] as number,
      w: w.array[i] as number,
      h: h.array[i] as number,
    }),
    drainChanged(visit) {
      const wasReset = reset;
      reset = false;
      for (const i of changed) visit(i);
      changed.clear();
      return wasReset;
    },
    clear() {
      for (const f of fields) f.release();
      index.clear();
      ids = [];
      free = [];
      count = 0;
      changed.clear();
      reset = true;
    },
  };
}
