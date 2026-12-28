// 표 층 기호 인스턴스 렌더링 데이터 (SPEC-ENGINE-001 T-025·T-093, design.md §2·§3.1 파이프라인 6).
// 도킹 노치·행 막대 끝 표시·열쇠·사슬. 글리프처럼 화면에 보이는 것만 담는다(보이는 관계·보이는 테이블).
// M9(T-093)부터 끝 기호·덮개·갈림점은 여기가 아니라 끝 기호 선(markers.ts)이다.
// 다시 만들 때마다 직전 내용과 자리별로 비교해 바뀐 자리만 더러운 구간으로 둔다. 그래서 같은 화면은 업로드 0,
// 테이블 하나를 옮기면 그 테이블의 관계·행 기호만 올라간다(REQ-ENG-007).
import type { Rgb } from '../colors.js';
import type { SymbolKind } from '../edges/symbol-atlas.js';
import { createF32Field, type Field } from './field.js';

/** 기호 인스턴스: 사각형 x, y, w, h(월드), UV u0, v0, u1, v1, 색 r, g, b, 붙은 테이블 칸 번호(M9 design.md §2) */
export const SYMBOL_STRIDE = 12;
/** 인스턴스 안 테이블 칸 번호 위치 */
export const SYMBOL_SLOT = 11;

/** 기호 인스턴스 기록(시험·계측용, GPU에는 올리지 않는다) */
export interface SymbolInstance {
  readonly kind: SymbolKind;
  /** 노치·막대 끝 표시는 관계 ID, 열쇠·사슬은 컬럼 ID */
  readonly owner: string;
  readonly role: 'parent' | 'child' | 'column';
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly color: Rgb;
}

export interface SymbolData {
  readonly field: Field<Float32Array>;
  readonly count: number;
  /** 마지막으로 만든 열쇠(화면·데이터 판·표기법) */
  readonly key: string;
  instances(): readonly SymbolInstance[];
  begin(): void;
  /** 기호 하나를 더한다. slot은 붙은 테이블 칸(그 테이블의 깊이로 그림) */
  push(
    instance: SymbolInstance,
    u0: number,
    v0: number,
    u1: number,
    v1: number,
    slot: number,
  ): void;
  /** 다시 만들기를 끝내고 직전 내용과 다른 자리만 더럽힌다 */
  finish(key: string): void;
  clear(): void;
}

/**
 * 화면에 보이는 것만 담는 인스턴스 목록(기호·끝 기호 선 공용): 다시 만들 때마다 직전 내용과 자리별로 비교해 바뀐 자리만 더럽힌다.
 * put은 인스턴스 하나(값 stride개)를 덧붙이고, 값이 없으면 빈 자리(모두 0, 넓이 0)를 덧붙인다
 */
export interface StagedInstances {
  readonly field: Field<Float32Array>;
  readonly count: number;
  readonly key: string;
  begin(): void;
  put(values?: ArrayLike<number>): void;
  finish(key: string): void;
  clear(): void;
}

export function createStagedInstances(stride: number): StagedInstances {
  const field = createF32Field(stride);
  let staged = new Float32Array(0);
  let count = 0;
  let pending = 0;
  let key = '';
  return {
    field,
    get count() {
      return count;
    },
    get key() {
      return key;
    },
    begin() {
      pending = 0;
    },
    put(values) {
      if (staged.length < (pending + 1) * stride) {
        const grown = new Float32Array(Math.max(16, (pending + 1) * 2) * stride);
        grown.set(staged);
        staged = grown;
      }
      const at = pending++ * stride;
      staged.fill(0, at, at + stride);
      if (values) staged.set(values, at);
    },
    finish(nextKey) {
      field.ensure(pending);
      const out = field.array;
      let run = -1;
      for (let k = 0; k < pending; k++) {
        let same = true;
        for (let j = k * stride; j < (k + 1) * stride; j++) {
          if (out[j] !== staged[j]) {
            out[j] = staged[j] as number;
            same = false;
          }
        }
        if (!same) {
          if (run < 0) run = k;
        } else if (run >= 0) {
          field.markDirty(run, k);
          run = -1;
        }
      }
      if (run >= 0) field.markDirty(run, pending);
      count = pending;
      key = nextKey;
    },
    clear() {
      field.release();
      staged = new Float32Array(0);
      count = 0;
      pending = 0;
      key = '';
    },
  };
}

export function createSymbolData(): SymbolData {
  const staged = createStagedInstances(SYMBOL_STRIDE);
  let records: SymbolInstance[] = [];
  let next: SymbolInstance[] = [];
  return {
    field: staged.field,
    get count() {
      return staged.count;
    },
    get key() {
      return staged.key;
    },
    instances: () => records,
    begin() {
      staged.begin();
      next = [];
    },
    push(r, u0, v0, u1, v1, slot) {
      staged.put([r.x, r.y, r.w, r.h, u0, v0, u1, v1, ...r.color, slot]);
      next.push(r);
    },
    finish(nextKey) {
      staged.finish(nextKey);
      records = next;
    },
    clear() {
      staged.clear();
      records = [];
      next = [];
    },
  };
}
