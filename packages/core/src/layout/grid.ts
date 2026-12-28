// 격자 배치 두 가지.
// - 경로 C(plan.md §C.2): 배치 알고리즘의 대체 경로. 묶음 안을 연결 수 순으로 정렬한 격자
// - 기준 격자 배치(design.md §9.4): 품질·시간 비교용 고정 정의. 배치 알고리즘의 일부가 아니다
import type { Box } from './layered.js';
import type { LayoutInput } from './input.js';

const GRID_GAP = 40;

/**
 * 경로 C: 묶음 안 테이블을 연결 수 내림차순(같으면 번호 순)으로 ⌈√k⌉개씩 행으로 채운다.
 * 행 높이는 그 행의 가장 높은 테이블, 테이블 사이는 40px. 좌표는 묶음 기준(0, 0)이다.
 */
export function degreeGrid(
  nodes: Int32Array,
  degree: (table: number) => number,
  input: LayoutInput,
  x: Float64Array,
  y: Float64Array,
): Box {
  const order = Array.from(nodes).sort((a, b) => degree(b) - degree(a) || a - b);
  const columns = Math.ceil(Math.sqrt(order.length));
  let top = 0;
  let right = 0;
  for (let start = 0; start < order.length; start += columns) {
    let left = 0;
    let rowHeight = 0;
    for (let i = start; i < Math.min(order.length, start + columns); i++) {
      const v = order[i] as number;
      x[v] = left;
      y[v] = top;
      left += (input.width[v] as number) + GRID_GAP;
      rowHeight = Math.max(rowHeight, input.height[v] as number);
    }
    right = Math.max(right, left - GRID_GAP);
    top += rowHeight + GRID_GAP;
  }
  return { width: right, height: top - GRID_GAP };
}

/**
 * 기준 격자 배치 (design.md §9.4): ID 사전 순, 열 수 ⌈√n⌉, 행 우선,
 * 칸 = (가장 넓은 테이블 너비 + 40, 가장 높은 테이블 높이 + 40), 테이블은 칸 왼쪽 위.
 * 결과는 배치 결과와 같은 모양([x0, y0, x1, y1, …])이다.
 */
export function baselineGridLayout(input: LayoutInput): Float32Array {
  const { ids, width, height } = input;
  const n = ids.length;
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => {
    const left = ids[a] as string;
    const right = ids[b] as string;
    return left < right ? -1 : left > right ? 1 : a - b;
  });
  let cellWidth = 0;
  let cellHeight = 0;
  for (let i = 0; i < n; i++) {
    cellWidth = Math.max(cellWidth, width[i] as number);
    cellHeight = Math.max(cellHeight, height[i] as number);
  }
  cellWidth += GRID_GAP;
  cellHeight += GRID_GAP;
  const columns = Math.ceil(Math.sqrt(n));
  const positions = new Float32Array(2 * n);
  order.forEach((table, k) => {
    positions[2 * table] = (k % columns) * cellWidth;
    positions[2 * table + 1] = Math.floor(k / columns) * cellHeight;
  });
  return positions;
}
