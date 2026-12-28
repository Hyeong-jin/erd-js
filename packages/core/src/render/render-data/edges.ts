// 관계선 렌더링 데이터 (SPEC-ENGINE-001 T-010·T-072, design.md §2·§3.4).
// 관계 하나 = 선분 5칸 고정 구간(가까이·중간 단계의 직교 꺾은선) + 멀리 단계의 중심 잇는 선분 1칸.
// 선분마다 끝 실선 구간 판정 값(경로 오프셋, 경로 전체 길이, 부모 쪽·자식 쪽 실선 길이)을 싣는다(design.md §3.4 "끝 실선 구간 그리기").
// 관계 칸 번호가 바뀌지 않으므로, 테이블을 옮기면 연결된 관계의 칸만 다시 쓰고 올린다(REQ-ENG-007).
import { createF32Field, createU32Field, HIDDEN_BIT, type Field } from './field.js';

// @MX:NOTE: [AUTO] 관계당 선분 최대 5개 고정 구간(design.md §2). 경로 계산(M5 T-024)이 5개를 넘기면 안 된다
export const SEGMENTS_PER_EDGE = 5;
/** 모양 비트: 비식별 관계 = 점선 */
export const EDGE_STYLE_DASHED = 1;
/** 모양 비트: 계보 조명 강조(rel.active 색, REQ-ENG-018) */
export const EDGE_STYLE_ACTIVE = 2;
/** 모양 비트: 계보 밖으로 흐리게(불투명도 40%, REQ-ENG-018) */
export const EDGE_STYLE_DIM = 4;
/** 모양 비트: 고른 테이블에 자식으로 붙은 관계(색은 보통 선 그대로, 흐리지 않고 표 위에도 덧그린다, 2026-12-22) */
export const EDGE_STYLE_LINKED = 256;
/** 계보 비트 묶음 */
export const EDGE_STYLE_LINEAGE = EDGE_STYLE_ACTIVE | EDGE_STYLE_DIM | EDGE_STYLE_LINKED;
/** 모양 비트: 선택된 관계(강조색, 계보 흐림보다 이김, 굵게 한 번 더 그림 — SPEC-REL-001 REQ-REL-014) */
export const EDGE_STYLE_SELECTED = 8;
/** 모양 비트: 마우스 아래 관계(강조색, 계보 흐림보다 이김) */
export const EDGE_STYLE_HOVER = 16;
/** 선택·호버 비트 묶음 */
export const EDGE_STYLE_EMPHASIS = EDGE_STYLE_SELECTED | EDGE_STYLE_HOVER;
/** 표 위에 한 번 더 그리는 관계: 선택·호버·계보 강조·고른 테이블에 붙은 관계 */
export const EDGE_STYLE_OVER = EDGE_STYLE_EMPHASIS | EDGE_STYLE_ACTIVE | EDGE_STYLE_LINKED;
/**
 * 끝 기호 안 비우기 비트(2026-11-21): 끝 기호를 그리는 단계에서 관계선이 고리·빈 마름모 안을 지나지 않게 그 구간을 비운다.
 * 부모 끝 고리, 부모 끝 빈 마름모, 자식 끝 고리. 비울 구간은 끝 실선 길이(= 끝 기호 끝 거리 + 4)에서 계산한다(pipelines/edge.ts)
 */
export const EDGE_GAP_HEAD_RING = 32;
export const EDGE_GAP_HEAD_DIAMOND = 64;
export const EDGE_GAP_TAIL_RING = 128;
export const EDGE_GAPS = EDGE_GAP_HEAD_RING | EDGE_GAP_HEAD_DIAMOND | EDGE_GAP_TAIL_RING;

/** 선분 [x0, y0, x1, y1] (월드 좌표) */
export type Segment = readonly [number, number, number, number];

/** 가까이·중간 선분 필드 수(x0, y0, x1, y1, 모양, 경로 오프셋, 경로 길이, 부모 쪽 실선, 자식 쪽 실선). fields의 앞쪽, 뒤 5개는 멀리 선분 */
export const NEAR_EDGE_FIELDS = 9;

/** 양 끝 실선 구간 길이(월드 px, 옆면부터 선을 따라 잰 길이 = 끝 기호 끝 거리 + 4) */
export interface SolidEnds {
  readonly head: number;
  readonly tail: number;
}

export interface EdgeData {
  readonly x0: Field<Float32Array>;
  readonly y0: Field<Float32Array>;
  readonly x1: Field<Float32Array>;
  readonly y1: Field<Float32Array>;
  /** 선분마다 모양 비트(EDGE_STYLE_DASHED, HIDDEN_BIT) */
  readonly style: Field<Uint32Array>;
  /** 선분마다 경로 오프셋: 부모 옆면에서 그 선분 시작점까지 선을 따라 잰 누적 거리(월드 px) */
  readonly along: Field<Float32Array>;
  /** 선분마다 그 관계 경로 전체 길이(월드 px) */
  readonly total: Field<Float32Array>;
  /** 선분마다 그 관계의 부모 쪽 끝 실선 길이 */
  readonly solidHead: Field<Float32Array>;
  /** 선분마다 그 관계의 자식 쪽 끝 실선 길이 */
  readonly solidTail: Field<Float32Array>;
  readonly farX0: Field<Float32Array>;
  readonly farY0: Field<Float32Array>;
  readonly farX1: Field<Float32Array>;
  readonly farY1: Field<Float32Array>;
  readonly farStyle: Field<Uint32Array>;
  readonly fields: readonly Field[];
  /** 관계 칸 수(지운 칸 포함). 선분 인스턴스 수 = slots × 5, 멀리 선분 인스턴스 수 = slots */
  readonly slots: number;
  readonly live: number;
  slotOf(id: string): number;
  idAt(slot: number): string | undefined;
  add(id: string): number;
  remove(id: string): number;
  /**
   * 관계 칸 하나를 쓴다. 선분은 5개 이하. extraBits는 계보 비트(EDGE_STYLE_ACTIVE·DIM).
   * solid는 양 끝 실선 길이(없으면 0). 경로 오프셋과 경로 전체 길이는 선분에서 계산한다.
   * extraBits에는 선택·호버 비트(EDGE_STYLE_SELECTED·HOVER)도 실을 수 있다
   */
  write(
    slot: number,
    segments: readonly Segment[],
    far: Segment,
    dashed: boolean,
    extraBits?: number,
    solid?: SolidEnds,
  ): void;
  /**
   * 숨기지 않은 선분의 계보 비트만 바꾼다(모양 필드만 더러워짐, 경계는 그대로라 인덱스 변경 기록에 넣지 않는다). 바뀌었으면 true
   */
  setLineageBits(slot: number, bits: number): boolean;
  /** 숨기지 않은 선분의 선택·호버 비트만 바꾼다(setLineageBits와 같은 방식). 바뀌었으면 true */
  setEmphasisBits(slot: number, bits: number): boolean;
  /** 마지막 호출 뒤 바뀐 관계 칸 번호를 visit에 넘기고 비운다. clear() 뒤 첫 호출은 true(모두 바뀜) */
  drainChanged(visit: (slot: number) => void): boolean;
  clear(): void;
}

export function createEdgeData(capacity = 0): EdgeData {
  const seg = capacity * SEGMENTS_PER_EDGE;
  const x0 = createF32Field(1, seg);
  const y0 = createF32Field(1, seg);
  const x1 = createF32Field(1, seg);
  const y1 = createF32Field(1, seg);
  const style = createU32Field(1, seg);
  const along = createF32Field(1, seg);
  const total = createF32Field(1, seg);
  const solidHead = createF32Field(1, seg);
  const solidTail = createF32Field(1, seg);
  const farX0 = createF32Field(1, capacity);
  const farY0 = createF32Field(1, capacity);
  const farX1 = createF32Field(1, capacity);
  const farY1 = createF32Field(1, capacity);
  const farStyle = createU32Field(1, capacity);
  const near: Field[] = [x0, y0, x1, y1, style, along, total, solidHead, solidTail];
  const far: Field[] = [farX0, farY0, farX1, farY1, farStyle];
  const index = new Map<string, number>();
  let ids: (string | undefined)[] = [];
  let free: number[] = [];
  let slots = 0;
  const changed = new Set<number>();
  let reset = false;

  const hideSlot = (s: number): void => {
    changed.add(s);
    const base = s * SEGMENTS_PER_EDGE;
    for (let k = 0; k < SEGMENTS_PER_EDGE; k++) style.array[base + k] = HIDDEN_BIT;
    style.markDirty(base, base + SEGMENTS_PER_EDGE);
    farStyle.array[s] = HIDDEN_BIT;
    farStyle.markDirty(s, s + 1);
  };

  /** 숨기지 않은 선분(가까이·멀리)에서 mask 비트만 bits로 바꾼다(모양 필드만 더러워짐). 바뀌었으면 true */
  const setBits = (s: number, bits: number, mask: number): boolean => {
    const want = bits & mask;
    let dirty = false;
    const base = s * SEGMENTS_PER_EDGE;
    for (let k = base; k < base + SEGMENTS_PER_EDGE; k++) {
      const v = style.array[k] as number;
      if ((v & HIDDEN_BIT) !== 0 || (v & mask) === want) continue;
      style.array[k] = ((v & ~mask) | want) >>> 0;
      style.markDirty(k, k + 1);
      dirty = true;
    }
    const f = farStyle.array[s] as number;
    if ((f & HIDDEN_BIT) === 0 && (f & mask) !== want) {
      farStyle.array[s] = ((f & ~mask) | want) >>> 0;
      farStyle.markDirty(s, s + 1);
      dirty = true;
    }
    return dirty;
  };

  return {
    x0,
    y0,
    x1,
    y1,
    style,
    along,
    total,
    solidHead,
    solidTail,
    farX0,
    farY0,
    farX1,
    farY1,
    farStyle,
    fields: [...near, ...far],
    get slots() {
      return slots;
    },
    get live() {
      return index.size;
    },
    slotOf: (id) => index.get(id) ?? -1,
    idAt: (s) => ids[s],
    add(id) {
      const found = index.get(id);
      if (found !== undefined) return found;
      const s = free.pop() ?? slots++;
      for (const f of near) f.ensure(slots * SEGMENTS_PER_EDGE);
      for (const f of far) f.ensure(slots);
      index.set(id, s);
      ids[s] = id;
      hideSlot(s);
      return s;
    },
    remove(id) {
      const s = index.get(id);
      if (s === undefined) return -1;
      index.delete(id);
      ids[s] = undefined;
      hideSlot(s);
      free.push(s);
      return s;
    },
    write(s, segments, line, dashed, extraBits = 0, solid) {
      if (segments.length > SEGMENTS_PER_EDGE) {
        throw new RangeError(`edge has ${segments.length} segments (max ${SEGMENTS_PER_EDGE})`);
      }
      // 쓰기 마스크: 계보 비트와 선택·호버 비트, 끝 기호 안 비우기 비트를 함께 남긴다(design.md §10.1)
      const bits =
        (dashed ? EDGE_STYLE_DASHED : 0) |
        (extraBits & (EDGE_STYLE_LINEAGE | EDGE_STYLE_EMPHASIS | EDGE_GAPS));
      const base = s * SEGMENTS_PER_EDGE;
      let length = 0;
      for (const sg of segments) length += Math.hypot(sg[2] - sg[0], sg[3] - sg[1]);
      let acc = 0;
      for (let k = 0; k < SEGMENTS_PER_EDGE; k++) {
        const at = base + k;
        const sg = segments[k];
        if (sg) {
          x0.array[at] = sg[0];
          y0.array[at] = sg[1];
          x1.array[at] = sg[2];
          y1.array[at] = sg[3];
          style.array[at] = bits;
          along.array[at] = acc;
          total.array[at] = length;
          solidHead.array[at] = solid?.head ?? 0;
          solidTail.array[at] = solid?.tail ?? 0;
          acc += Math.hypot(sg[2] - sg[0], sg[3] - sg[1]);
        } else {
          style.array[at] = HIDDEN_BIT;
        }
      }
      for (const f of near) f.markDirty(base, base + SEGMENTS_PER_EDGE);
      farX0.array[s] = line[0];
      farY0.array[s] = line[1];
      farX1.array[s] = line[2];
      farY1.array[s] = line[3];
      farStyle.array[s] = bits;
      for (const f of far) f.markDirty(s, s + 1);
      changed.add(s);
    },
    setLineageBits(s, bits) {
      return setBits(s, bits, EDGE_STYLE_LINEAGE);
    },
    setEmphasisBits(s, bits) {
      return setBits(s, bits, EDGE_STYLE_EMPHASIS);
    },
    drainChanged(visit) {
      const wasReset = reset;
      reset = false;
      for (const s of changed) visit(s);
      changed.clear();
      return wasReset;
    },
    clear() {
      for (const f of [...near, ...far]) f.release();
      index.clear();
      ids = [];
      free = [];
      slots = 0;
      changed.clear();
      reset = true;
    },
  };
}
