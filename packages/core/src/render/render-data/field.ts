// 렌더링 데이터 필드 (SPEC-ENGINE-001 T-009, design.md §2, REQ-ENG-002).
// 구조체 배열이 아니라 필드마다 타입 배열 하나를 둔다. GPU에서도 필드마다 버퍼 하나라서
// 위치만 바뀐 테이블은 x·y 필드의 그 칸만 올리면 된다(REQ-ENG-007).

import { createDirtyRanges, type DirtyRanges } from './dirty.js';

/** 숨긴 칸 표시 비트(상태·종류·모양 필드 공통). 셰이더는 이 비트가 켜진 인스턴스를 화면 밖으로 보낸다 */
export const HIDDEN_BIT = 0x8000_0000;

/** 숨김 비트가 켜졌는가(비트 연산 결과는 부호 있는 정수라 0과 비교한다) */
export const isHidden = (bits: number): boolean => (bits & HIDDEN_BIT) !== 0;

export type FieldArray = Float32Array | Uint32Array;

export interface Field<A extends FieldArray = FieldArray> {
  readonly type: 'f32' | 'u32';
  /** 인스턴스 하나의 값 개수 */
  readonly components: number;
  /** 용량 × 성분 수 길이. 용량이 커지면 새 배열로 바뀐다 */
  readonly array: A;
  /** 인스턴스 단위 용량 */
  readonly capacity: number;
  /** 바뀐 인스턴스 구간 */
  readonly dirty: DirtyRanges;
  /** 버퍼 전체를 다시 올려야 하는가(처음, 용량 증가, 압축) */
  readonly reallocated: boolean;
  /** 인스턴스 수가 용량을 넘으면 두 배씩 키운다. 기존 값은 지킨다 */
  ensure(instances: number): void;
  markDirty(start: number, end: number): void;
  /** 전체를 다시 올리게 표시한다 */
  markReallocated(): void;
  /** 업로드가 끝났음을 표시한다 */
  markClean(): void;
  /** 배열을 비우고 용량을 0으로 */
  release(): void;
}

function createField<A extends FieldArray>(
  type: 'f32' | 'u32',
  make: (length: number) => A,
  components: number,
  initialCapacity: number,
): Field<A> {
  let capacity = Math.max(0, Math.floor(initialCapacity));
  let array = make(capacity * components);
  let reallocated = true;
  const dirty = createDirtyRanges();
  return {
    type,
    components,
    get array() {
      return array;
    },
    get capacity() {
      return capacity;
    },
    dirty,
    get reallocated() {
      return reallocated;
    },
    ensure(instances) {
      if (instances <= capacity) return;
      let next = Math.max(4, capacity);
      while (next < instances) next *= 2;
      const grown = make(next * components);
      grown.set(array);
      array = grown;
      capacity = next;
      reallocated = true;
    },
    markDirty(start, end) {
      if (!reallocated) dirty.add(start, end);
    },
    markReallocated() {
      reallocated = true;
      dirty.clear();
    },
    markClean() {
      reallocated = false;
      dirty.clear();
    },
    release() {
      capacity = 0;
      array = make(0);
      reallocated = true;
      dirty.clear();
    },
  };
}

export const createF32Field = (components: number, capacity = 0): Field<Float32Array> =>
  createField('f32', (n) => new Float32Array(n), components, capacity);

export const createU32Field = (components: number, capacity = 0): Field<Uint32Array> =>
  createField('u32', (n) => new Uint32Array(n), components, capacity);
