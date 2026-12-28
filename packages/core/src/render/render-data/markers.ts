// 끝 기호 선 인스턴스 렌더링 데이터 (SPEC-ENGINE-001 T-092, design.md §2·§3.1 파이프라인 3·§3.4 "끝 기호 그리기", D-25).
// 인스턴스 하나가 부품 하나다: 도형 4값, 종류 1값, 색 3값. 종류 0은 빈 칸(넓이 0, 정점 셰이더가 화면 밖으로 보냄).
// 선분은 (x0, y0, x1, y1), 고리·원판은 (중심 x, y, 반지름, 반지름), 빈 마름모는 (중심 x, y, 반폭, 반높이)다.
// 관계마다 고정 12칸(부모 끝 3, 자식 끝 7, 갈림점 2)을 두므로(symbol-layout.ts) 갈림점이 생기고 없어져도 뒤 칸이 밀리지 않는다.
// 기호처럼 보이는 관계만 담고, 다시 만들 때 바뀐 자리만 더러운 구간으로 둔다(REQ-ENG-007).
import type { Rgb } from '../colors.js';
import type { Field } from './field.js';
import { createStagedInstances } from './symbols.js';

export const MARKER_STRIDE = 8;
/** 빈 칸의 종류 값 */
export const MARKER_EMPTY = 0;
/** 종류 값(pipelines/marker.ts 조각 셰이더와 같음) */
const KIND = { line: 1, ring: 2, disc: 3, diamond: 4 } as const;
/** 굵게(선택된 관계의 끝 기호, 획 두 배): 종류 값에 더한다(pipelines/marker.ts 정점 셰이더가 빼서 읽음) */
export const MARKER_BOLD = 8;
/** 흐리게(계보 밖 관계의 끝 기호, 불투명도 40% — 관계선과 같음): 종류 값에 더한다 */
export const MARKER_DIM = 16;
/** 계보 강조(선택이 아닌 강조 관계의 끝 기호, 획 × LINEAGE_ACTIVE_WIDTH — 관계선과 같음): 종류 값에 더한다 */
export const MARKER_LIT = 32;

/** 부품 도형(월드). 획 굵기는 관계선과 같은 유니폼이라 기록하지 않는다 */
export type MarkerShape =
  | {
      readonly type: 'line';
      readonly x0: number;
      readonly y0: number;
      readonly x1: number;
      readonly y1: number;
    }
  | { readonly type: 'ring' | 'disc'; readonly cx: number; readonly cy: number; readonly r: number }
  | { readonly type: 'diamond'; readonly points: readonly (readonly [number, number])[] };

/** 끝 기호 선 부품 기록(시험·계측용, AC-ENG-008 (6)·(9)~(12)) */
export interface MarkerRecord {
  readonly relationshipId: string;
  readonly role: 'parent' | 'child' | 'junction';
  /** 'bar' | 'crow' | 'ring' | 'disc' | 'diamond' | 'letter-P' | 'letter-Z' | 'letter-1' | 'junction' */
  readonly part: string;
  readonly shape: MarkerShape;
  /** 획 색(관계선 색, 강조된 관계면 강조색, 갈림점은 계보 조명 규칙 색) */
  readonly color: Rgb;
  /** 획 두 배(선택된 관계의 끝 기호, 선택선과 같은 굵기) */
  readonly bold?: boolean;
  /** 흐리게(계보 밖 관계의 끝 기호, 관계선과 같은 불투명도) */
  readonly dim?: boolean;
  /** 계보 강조 굵기(선택이 아닌 계보 강조 관계의 끝 기호) */
  readonly lit?: boolean;
}

export interface MarkerData {
  readonly field: Field<Float32Array>;
  readonly count: number;
  /** 마지막으로 만든 열쇠(기호 배치와 같은 열쇠) */
  readonly key: string;
  /** 빈 칸을 뺀 부품 기록 */
  parts(): readonly MarkerRecord[];
  begin(): void;
  push(record: MarkerRecord): void;
  /** 빈 칸(넓이 0, 기록 없음) */
  pushEmpty(): void;
  finish(key: string): void;
  clear(): void;
}

export function createMarkerData(): MarkerData {
  const staged = createStagedInstances(MARKER_STRIDE);
  let records: MarkerRecord[] = [];
  let next: MarkerRecord[] = [];
  return {
    field: staged.field,
    get count() {
      return staged.count;
    },
    get key() {
      return staged.key;
    },
    parts: () => records,
    begin() {
      staged.begin();
      next = [];
    },
    pushEmpty: () => staged.put(),
    push(record) {
      const s = record.shape;
      let shape: number[];
      if (s.type === 'line') shape = [s.x0, s.y0, s.x1, s.y1];
      else if (s.type === 'diamond') {
        const xs = s.points.map((p) => p[0]);
        const ys = s.points.map((p) => p[1]);
        const [x0, x1, y0, y1] = [
          Math.min(...xs),
          Math.max(...xs),
          Math.min(...ys),
          Math.max(...ys),
        ];
        shape = [(x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2, (y1 - y0) / 2];
      } else shape = [s.cx, s.cy, s.r, s.r];
      staged.put([
        ...shape,
        KIND[s.type] +
          (record.bold ? MARKER_BOLD : 0) +
          (record.dim ? MARKER_DIM : 0) +
          (record.lit ? MARKER_LIT : 0),
        ...record.color,
      ]);
      next.push(record);
    },
    finish(key) {
      staged.finish(key);
      records = next;
    },
    clear() {
      staged.clear();
      records = [];
      next = [];
    },
  };
}
