// 관계선 보조 인덱스 (SPEC-ENGINE-001 T-019, design.md §5).
// 가까이·중간 단계의 직교 선분(관계 칸 × 5)과 멀리 단계의 중심 잇는 선분(관계 칸 × 1)을 각각 작은 인덱스에 담는다.
// 마우스 아래 관계선 찾기와 관계선 화면 밖 생략에 쓴다. 테이블 인덱스와 같은 규칙(움직인 항목은 별도 목록)으로 유지한다.
import { isHidden } from '../render-data/field.js';
import { SEGMENTS_PER_EDGE, type EdgeData } from '../render-data/edges.js';
import type { ViewRect } from './culling.js';
import { createDynamicIndex, type DynamicIndex, type IndexSource } from './dynamic-index.js';

export interface EdgeIndexes {
  /** 항목 = 관계 칸 × 5 + 선분 번호 */
  readonly segments: DynamicIndex;
  /** 항목 = 관계 칸 */
  readonly lines: DynamicIndex;
}

/**
 * 관계 칸의 변경 기록을 두 인덱스가 함께 받도록 나눈다. 한쪽이 꺼낼 때 원본에서 모두 꺼내 양쪽에 쌓는다.
 */
function fanout(edges: EdgeData): [IndexSource['drainChanged'], IndexSource['drainChanged']] {
  const queues = [new Set<number>(), new Set<number>()] as const;
  const resets = [false, false];
  const pull = (): void => {
    const reset = edges.drainChanged((s) => {
      queues[0].add(s);
      queues[1].add(s);
    });
    if (reset) {
      resets[0] = true;
      resets[1] = true;
      queues[0].clear();
      queues[1].clear();
    }
  };
  const drain =
    (k: 0 | 1, expand: number): IndexSource['drainChanged'] =>
    (visit) => {
      pull();
      const reset = resets[k] as boolean;
      resets[k] = false;
      for (const s of queues[k]) for (let j = 0; j < expand; j++) visit(s * expand + j);
      queues[k].clear();
      return reset;
    };
  return [drain(0, SEGMENTS_PER_EDGE), drain(1, 1)];
}

/** 선분 k(관계 칸 × 5 + 선분 번호)의 경계. 숨긴 선분·지운 관계면 false */
export function segmentBounds(edges: EdgeData, k: number, out: Float64Array): boolean {
  if (isHidden(edges.style.array[k] as number)) return false;
  if (edges.idAt(Math.floor(k / SEGMENTS_PER_EDGE)) === undefined) return false;
  const x0 = edges.x0.array[k] as number;
  const y0 = edges.y0.array[k] as number;
  const x1 = edges.x1.array[k] as number;
  const y1 = edges.y1.array[k] as number;
  out[0] = Math.min(x0, x1);
  out[1] = Math.min(y0, y1);
  out[2] = Math.max(x0, x1);
  out[3] = Math.max(y0, y1);
  return true;
}

/** 관계 칸 s의 멀리 단계 선분 경계 */
export function lineBounds(edges: EdgeData, s: number, out: Float64Array): boolean {
  if (isHidden(edges.farStyle.array[s] as number)) return false;
  if (edges.idAt(s) === undefined) return false;
  const x0 = edges.farX0.array[s] as number;
  const y0 = edges.farY0.array[s] as number;
  const x1 = edges.farX1.array[s] as number;
  const y1 = edges.farY1.array[s] as number;
  out[0] = Math.min(x0, x1);
  out[1] = Math.min(y0, y1);
  out[2] = Math.max(x0, x1);
  out[3] = Math.max(y0, y1);
  return true;
}

export function createEdgeIndexes(edges: EdgeData): EdgeIndexes {
  const [drainSegments, drainLines] = fanout(edges);
  return {
    segments: createDynamicIndex({
      get count() {
        return edges.slots * SEGMENTS_PER_EDGE;
      },
      bounds: (k, out) => segmentBounds(edges, k, out),
      drainChanged: drainSegments,
    }),
    lines: createDynamicIndex({
      get count() {
        return edges.slots;
      },
      bounds: (s, out) => lineBounds(edges, s, out),
      drainChanged: drainLines,
    }),
  };
}

const box = new Float64Array(4);

/** 경계를 margin만큼 넓힌 사각형이 v와 넓이 있게 겹치는가 */
const strictOverlap = (b: Float64Array, m: number, v: ViewRect): boolean =>
  (b[0] as number) - m < v.maxX &&
  (b[2] as number) + m > v.minX &&
  (b[1] as number) - m < v.maxY &&
  (b[3] as number) + m > v.minY;

/**
 * 화면에 걸치는 관계 칸(오름차순). 선분(멀리 단계면 중심 잇는 선분)의 경계를 선 굵기 절반(margin, 월드)만큼 넓혀
 * 화면 사각형과 넓이 있게 겹치면 보인다.
 */
export function visibleEdges(
  indexes: EdgeIndexes,
  edges: EdgeData,
  view: ViewRect,
  far: boolean,
  margin: number,
  out: number[] = [],
  scratch: number[] = [],
): number[] {
  const q = [
    view.minX - margin,
    view.minY - margin,
    view.maxX + margin,
    view.maxY + margin,
  ] as const;
  scratch.length = 0;
  if (far) {
    // 질의 결과는 모두 lineBounds가 참인 칸이다(숨김·지움은 변경 기록으로 별도 목록에 와 질의가 현재 경계로 다시 판정한다).
    // 그래서 여기서는 좌표만 읽어 lineBounds와 같은 경계를 만들고 같은 넓이 있는 겹침 판정을 한다
    // @MX:NOTE: [AUTO] 숨김·지움·다시 쓰기가 반드시 changed에 남는다는 EdgeData 계약(dynamic-index.ts IndexSource)에 기댄다(M4 성능 조사 2)
    const x0s = edges.farX0.array;
    const y0s = edges.farY0.array;
    const x1s = edges.farX1.array;
    const y1s = edges.farY1.array;
    const found = indexes.lines.query(q[0], q[1], q[2], q[3], scratch);
    for (let k = 0; k < found.length; k++) {
      const s = found[k] as number;
      const x0 = x0s[s] as number;
      const y0 = y0s[s] as number;
      const x1 = x1s[s] as number;
      const y1 = y1s[s] as number;
      box[0] = Math.min(x0, x1);
      box[1] = Math.min(y0, y1);
      box[2] = Math.max(x0, x1);
      box[3] = Math.max(y0, y1);
      if (strictOverlap(box, margin, view)) out.push(s);
    }
    return out;
  }
  let last = -1;
  for (const k of indexes.segments.query(q[0], q[1], q[2], q[3], scratch)) {
    const s = Math.floor(k / SEGMENTS_PER_EDGE);
    if (s === last) continue;
    if (segmentBounds(edges, k, box) && strictOverlap(box, margin, view)) {
      out.push(s);
      last = s;
    }
  }
  return out;
}

/** 점 (x, y)에서 선분 [x0, y0]–[x1, y1]까지 거리 */
export function distanceToSegment(
  x: number,
  y: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): number {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / len2));
  return Math.hypot(x - (x0 + t * dx), y - (y0 + t * dy));
}
