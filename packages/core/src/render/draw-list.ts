// 그리기 목록 — 보이는 칸만 모은 압축 필드 (SPEC-ENGINE-001 T-018, design.md §2·§5, REQ-ENG-002·004·007).
// 렌더링 데이터(원본 필드)는 CPU에만 두고, GPU에는 이번 프레임에 그릴 칸만 원본 순서대로 모은 필드를 올린다.
// 다시 맞출 때 자리마다 값을 비교해 바뀐 자리만 더러운 구간으로 표시한다. 그래서
//  - 같은 화면을 다시 그리면 업로드가 0이고(AC-ENG-002·003),
//  - 보이는 테이블 하나를 옮기면 그 자리의 바뀐 필드(x·y)만 올라간다(AC-ENG-007).
import { createF32Field, createU32Field, type Field } from './render-data/field.js';

export interface DrawList {
  /** 원본 필드와 같은 종류·성분 수의 압축 필드. GPU 버퍼는 이것을 올린다 */
  readonly fields: readonly Field[];
  /** 그릴 칸 수(인스턴스 수) */
  readonly count: number;
  /** 자리별 원본 칸 번호(길이 count) */
  indices(): Uint32Array;
  /** 원본 칸 번호 목록의 앞 length개로 다시 맞춘다 */
  sync(source: ArrayLike<number>, length: number): void;
}

export function createDrawList(sources: readonly Field[]): DrawList {
  const fields: Field[] = sources.map((f) =>
    f.type === 'f32' ? createF32Field(f.components) : createU32Field(f.components),
  );
  let order = new Uint32Array(0);
  let count = 0;

  return {
    fields,
    get count() {
      return count;
    },
    indices: () => order.subarray(0, count),
    sync(source, length) {
      if (order.length < length) {
        const grown = new Uint32Array(Math.max(length, order.length * 2, 16));
        grown.set(order);
        order = grown;
      }
      for (const f of fields) f.ensure(length);
      for (let k = 0; k < length; k++) order[k] = source[k] as number;
      for (let n = 0; n < fields.length; n++) {
        const dst = fields[n] as Field;
        const src = (sources[n] as Field).array;
        const out = dst.array;
        const c = dst.components;
        let run = -1;
        if (c === 1) {
          // 성분 1개(그리기 목록의 모든 필드): 안쪽 반복 없이 같은 비교·같은 구간 표시
          for (let k = 0; k < length; k++) {
            const v = src[order[k] as number] as number;
            if (out[k] !== v) {
              out[k] = v;
              if (run < 0) run = k;
            } else if (run >= 0) {
              dst.markDirty(run, k);
              run = -1;
            }
          }
          if (run >= 0) dst.markDirty(run, length);
          continue;
        }
        for (let k = 0; k < length; k++) {
          const s = (order[k] as number) * c;
          const d = k * c;
          let same = true;
          for (let j = 0; j < c; j++) {
            if (out[d + j] !== src[s + j]) {
              out[d + j] = src[s + j] as number;
              same = false;
            }
          }
          if (!same) {
            if (run < 0) run = k;
          } else if (run >= 0) {
            dst.markDirty(run, k);
            run = -1;
          }
        }
        if (run >= 0) dst.markDirty(run, length);
      }
      count = length;
    },
  };
}
